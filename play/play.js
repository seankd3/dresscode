// The playground: a film drawn as the engine draws it, in WebGL2, around
// windows you drag, focus, open and close. The film's own GLSL and the
// engine's (../plugin/*.glsl) compile as written; Scene (scene.js) works out
// what they read. What lives here is only what moves: the windows, the
// world's clock and the fades, as plugin/main.cpp moves them.

const $ = id => document.getElementById(id);
const ENGINE = "../plugin/";
const LENSES = "../lenses/";
const MATERIALS = "../materials/";
const REPO = "seankd3/omarchy-live-themes";
const BAR = 26, BORDER = 2, BAND = 48;
const FOCUS_EASE = 0.32, VELOCITY_EASE = 0.08, IMPULSE_LIFE = 3, FADE = 0.2;

const text = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
const engine = Object.fromEntries(await Promise.all(["contract", "dither", "glass", "main-backdrop", "main-frame", "main-field", "frost"].map(async n => [n, await text(ENGINE + n + ".glsl")])));
const version = /^\/\/ omarchy-cinema contract (\d+)/m.exec(engine.contract)[1];

const catalog = JSON.parse(await text("catalog.json"));
const title = slug => slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
const themeBase = slug => `../themes/${slug}/`;
const bundled = new Map(Object.keys(catalog.themes).map(slug => [new URL(themeBase(slug), location.href).href, slug]));
for (const slug of Object.keys(catalog.themes)) $("theme").add(new Option(title(slug), themeBase(slug)));
for (const name of Object.keys(catalog.shaders)) $("shader").add(new Option(title(name), name));

const canvas = $("desk");
const pointer = Scene.trackPointer(canvas);
const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true });
if (!gl) $("status").textContent = "This browser has no WebGL2.";

// ---- Programs

const VERTEX = `#version 300 es
uniform vec2 resolution;
uniform vec4 area;
in vec2 pos;
out vec2 v_px;
out vec2 v_texcoord;
void main() {
    v_px = area.xy + pos * area.zw;
    v_texcoord = pos;
    gl_Position = vec4(v_px.x / resolution.x * 2.0 - 1.0, 1.0 - v_px.y / resolution.y * 2.0, 0.0, 1.0);
}`;

function compile(fragment) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(p, 0, "pos");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  // Each uniform's location and type, so a value is set the way its own
  // declaration takes it.
  const at = {}, type = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) {
    const u = gl.getActiveUniform(p, i), name = u.name.replace(/\[0\]$/, "");
    at[name] = gl.getUniformLocation(p, name);
    type[name] = u.type;
  }
  const block = gl.getUniformBlockIndex(p, "Windows");
  if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
  return { p, at, type };
}

const vec3 = c => `vec3(${c.map(v => v.toFixed(6)).join(", ")})`;

// The glass, as glassShaderSource() adds it to Hyprland's window shader in
// the variant for windows it blurs (its other steps off): the app's pixel
// turned to glass, then the frost under it held to the palette.
function glassSource(colors, glass, preUpsample) {
  const shades = Scene.shades(colors);
  const held = glass < 1 && shades.length;
  return `#version 300 es
#define USE_BLUR 1
#define USE_CM 0
#define USE_TINT 0
precision highp float;
in vec2 v_px;
in vec2 v_texcoord;
uniform sampler2D tex;
uniform sampler2D blurredBG;
uniform vec2 resolution;
uniform float alpha;
layout(location = 0) out vec4 fragColor;
` + (held ? `const vec3 CINEMA_BACKGROUNDS[${shades.length}] = vec3[](${shades.map(vec3).join(", ")});
const float CINEMA_GLASS = ${Math.min(Math.max(glass, 0), 1).toFixed(4)};
const int CINEMA_FROST_LEVEL = 0, CINEMA_FROST_DEEP_LEVEL = 1;
const vec3 CINEMA_BACKGROUND = ${vec3(colors.background)}, CINEMA_MUTED = ${vec3(colors.muted || [0.5, 0.5, 0.5])};
${preUpsample ? "#define CINEMA_BILINEAR_FROST\n" : ""}${engine.dither}${engine.glass}` : "") + `
void main() {
    vec4 pix = texture(tex, v_texcoord);
    vec2 blurUV = vec2(v_px.x / resolution.x, 1.0 - v_px.y / resolution.y);
` + (held ? `    pix = cinemaGlass(pix) * alpha;
    fragColor = cinemaHold(pix, blurUV, 1.0 - pix.a);` : `    pix *= alpha;
    fragColor = pix + texture(blurredBG, blurUV) * (1.0 - pix.a);`) + `
}`;
}

// Hyprland's border, which a frame takes over where it draws.
const RING = `#version 300 es
precision highp float;
in vec2 v_px;
uniform vec4 rect;
uniform vec4 colour;
uniform float width;
layout(location = 0) out vec4 fragColor;
void main() {
    vec2 q = abs(v_px - rect.xy - rect.zw * 0.5) - rect.zw * 0.5;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    fragColor = colour * (d > 0.0 && d <= width ? 1.0 : 0.0);
}`;

// ---- The film

let film = null;   // { base, source, colors: its settings text (settingsOf()), glyphs image }
let picked = 0;    // the newest load asked for; an older one that ends later is dropped
let programs = null;
let glyphTex = null, feedTex = null, feedCount = 0;

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
const ubo = gl.createBuffer();
const ring = compile(RING);
const frost = compile(engine.frost);
let wallpaperTex = texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

function texture(width, height, internal, format, type, data, filter = gl.LINEAR) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// A film's name is its own: its backdrop.frag's second line up to the first
// colon or full stop ("// Tron Legacy: the Grid. ..."), as tools/theme-repo
// reads it for the film's repo.
const nameOf = source => /^\/\/ ([^:.]*)/.exec(source.split("\n")[1] || "")?.[1].trim() || "Untitled film";

// A theme's settings as tools/materials.py layers them, a later line
// winning: its material's (the engine's materials/<name>.toml; a user's own
// is on their machine, not here), its material.toml's own, its colors.toml.
// <name> is colors.toml's material, else material.toml's base. And whether
// it names a material at all, as film.lua reads it.
async function settingsOf(base, colors) {
  const own = await text(base + "material.toml").catch(() => null);
  const named = /^\s*material\s*=\s*"([^"]*)"/m.exec(colors)?.[1] ?? /^\s*base\s*=\s*"([^"]*)"/m.exec(own || "")?.[1] ?? "";
  const material = /^[a-z0-9-]+$/.test(named) ? await text(MATERIALS + named + ".toml").catch(() => "") : "";
  const settings = [material, (own || "").replace(/^\s*base\s*=.*$/gm, ""), colors].join("\n");
  return { settings, named: own !== null || /^\s*material\s*=/m.test(colors) };
}

// The shader the engine draws for a theme (tools/film): the lens its
// settings name, else its own backdrop.frag, else, with a lens or a material
// named, the still lens.
async function filmSource(base, { settings, named }) {
  const all = [...settings.matchAll(/^\s*lens\s*=\s*"([^"]*)"/gm)];
  const lens = /^[a-z0-9-]+$/.test(all.at(-1)?.[1] ?? "") ? all.at(-1)[1] : "";
  const still = lens || named ? [LENSES + "still.frag"] : [];
  for (const url of [...(lens ? [LENSES + lens + ".frag"] : []), base + "backdrop.frag", ...still]) {
    try { return await text(url); } catch {}
  }
  throw new Error("no backdrop.frag, lens or material");
}

function image(url) {
  if (!url) return null;
  return new Promise(done => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = url;
  });
}

async function loadFilm(base) {
  base = base.endsWith("/") ? base : base + "/";
  const ticket = ++picked, shader = $("shader").value;
  $("status").textContent = "Loading the film…";
  try {
    const slug = bundled.get(new URL(base, location.href).href);
    if (slug) base = themeBase(slug);
    const info = catalog.themes[slug];
    const settings = await settingsOf(base, await text(base + "colors.toml"));
    let source, letters = info && !info.glyphs ? null : base + "glyphs.png";
    if (shader === "original") {
      source = info?.sibling ? await text(base + "backgrounds/" + info.sibling) : await filmSource(base, settings);
    } else {
      const path = catalog.shaders[shader];
      source = await text("../" + path);
      letters = catalog.themes[shader]?.glyphs ? themeBase(shader) + "glyphs.png" : null;
      settings.settings = settings.settings.replace(/^\s*(rest_fps|reach)\s*=.*$/gm, "");
      if (shader === "off") {
        source = `// omarchy-cinema contract ${version}\n` + source;
        settings.settings += '\nglass = "1"\n';
      } else if (path.startsWith("themes/")) {
        const donor = await settingsOf(themeBase(shader), await text(themeBase(shader) + "colors.toml"));
        settings.settings += "\n" + (donor.settings.match(/^\s*reach\s*=.*$/gm) || []).join("\n");
        source = source.replace(/\bvec4\s+backdrop\s*\(/, "vec4 cinemaEffect(") + "\n" + await text("../shaders/mix.glsl");
      }
    }
    const [glyphs, wallpaper] = await Promise.all([image(letters), image(info?.image && base + "backgrounds/" + info.image)]);
    if (ticket !== picked) return;
    if (fieldState) {
      fieldState.tex.forEach(t => gl.deleteTexture(t));
      fieldState.fbo.forEach(f => gl.deleteFramebuffer(f));
      fieldState = null;
    }
    gl.deleteTexture(wallpaperTex);
    wallpaperTex = texture(wallpaper?.width || 1, wallpaper?.height || 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (wallpaper) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, wallpaper);
    film = { base, source, colors: settings.settings, glyphs, wallpaper, shader };
    $("source").textContent = source;
    if (![...$("theme").options].some(o => o.value === base)) $("theme").add(new Option("Custom", base));
    $("theme").value = base;
    $("url").value = new URL(base, location.href).href;
    $("pair-note").textContent = wallpaper ? "The wallpaper and colors come from the theme." : "Wallpaper unavailable here. Using the theme’s background color.";
    document.querySelectorAll("#films button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.base === base)));
    history.replaceState(null, "", "?" + new URLSearchParams({film: base, shader}));
    $("share").href = location.href;
    build();
  } catch (e) {
    if (ticket === picked) $("status").textContent = `Could not load ${base}: ${e.message}`;
  }
}

function drop() {
  if (programs) for (const p of [programs.backdrop, programs.frame, programs.field, programs.glass]) if (p) gl.deleteProgram(p.p);
  programs = null;
}

// Everything that follows from the film's files: its programs, its lettering
// and its own text.
function build() {
  const source = film.source;
  const colors = Scene.palette(film.colors);
  const written = (/^\/\/ omarchy-cinema contract (\d+)\s*$/.exec(source.split("\n")[0]) || [])[1];
  $("log").textContent = "";
  try {
    if (written !== version)
      throw new Error(written ? `This film is written for contract ${written}, and this page draws contract ${version}: update its first line and what changed (contract.html).`
                              : `Its first line must say the contract it is written for: // omarchy-cinema contract ${version}`);
    const head = engine.contract + "\n#line 1\n" + source;
    const frostSize = Scene.setting(film.colors, "frost", 3);
    const preUpsample = Scene.frost(frostSize, 2, [1920, 1080]).preUpsample;
    const next = {
      backdrop: compile(head + engine.dither + engine["main-backdrop"]),
      frame: /\bvec4\s+frame\s*\(/.test(source) ? compile(head + engine["main-frame"]) : null,
      field: /\bvec4\s+stepField\s*\(/.test(source) ? compile(head + engine["main-field"]) : null,
      glass: compile(glassSource(colors, Scene.setting(film.colors, "glass", 0.85), preUpsample)),
    };
    drop();
    programs = next;
    $("status").textContent = nameOf(film.source);
  } catch (e) {
    drop();
    $("log").textContent = e.message.replace(/\0/g, "").trim();
    $("status").textContent = `${nameOf(film.source)}: does not compile`;
  }
  $("still").disabled = !programs;
  film.palette = colors;
  film.reach = Scene.reach(film.colors);
  film.frost = Scene.setting(film.colors, "frost", 3);
  if (glyphTex) gl.deleteTexture(glyphTex);
  glyphTex = null;
  if (film.glyphs) {
    const c = new OffscreenCanvas(film.glyphs.width, film.glyphs.height), x = c.getContext("2d");
    x.drawImage(film.glyphs, 0, 0);
    const rgba = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
    for (let i = 0; i < a.length; i++) a[i] = rgba[4 * i + 3];
    glyphTex = texture(c.width, c.height, gl.R8, gl.RED, gl.UNSIGNED_BYTE, a);
  }
  const words = glyphTex ? Scene.words(source) : "";
  feedCount = words.length;
  const chars = new Uint8Array(16384).fill(32);
  for (let i = 0; i < words.length; i++) chars[i] = words.charCodeAt(i);
  if (feedTex) gl.deleteTexture(feedTex);
  feedTex = texture(128, 128, gl.R8, gl.RED, gl.UNSIGNED_BYTE, chars, gl.NEAREST);
  apps.clear();
  wake();
}

// ---- The desktop: windows as Hyprland moves them

let size = [1, 1], scale = 1, tiled = true;
const layoutGap = (s = size) => Math.max(12, Math.round(Math.min(...s) * 64 / 1440));
function clampRect([x, y, rw, rh], s = size, pad = 0) {
  const maxW = Math.max(1, s[0] - 2 * pad);
  const maxH = Math.max(1, s[1] - BAR - 2 * pad);
  const w = Math.min(Math.max(1, Math.round(rw)), maxW);
  const h = Math.min(Math.max(1, Math.round(rh)), maxH);
  const nx = Math.min(Math.max(pad, Math.round(x)), Math.max(pad, s[0] - w - pad));
  const ny = Math.min(Math.max(BAR + pad, Math.round(y)), Math.max(BAR + pad, s[1] - h - pad));
  return [nx, ny, w, h];
}
let windows = [];     // { id, rect, alpha, rounding, lift, velocity, moving, at, opened, closed, title }
let order = [];       // ids, bottom to top
let focusedId = null, focus = { from: null, moved: -1e9, alphaFrom: 0, source: null };
let impulses = [];    // { at, start, strength, kind, id }
let clock = { time: 12, clocked: 0 };
// Time stands still while the page is not seen, as the engine's does while no
// screen shows the world.
document.addEventListener("visibilitychange", () => { clock.clocked = 0; });
let voice = 0, speaking = false, nextId = 1;
const now = () => performance.now() / 1000;

function impulse(w, kind, strength) {
  const [x, y, ww, hh] = w.rect;
  impulses.push({ at: [x + ww / 2, y + hh / 2], start: now(), strength, kind, id: w.id });
  if (impulses.length > 32) impulses.shift();
}

function open(rect, title) {
  const w = { id: nextId++, rect, alpha: 0, rounding: 0, lift: 0, velocity: [0, 0], moving: false, at: rect.slice(0, 2), seen: 0, opened: now(), closed: null, title };
  windows.push(w);
  order.push(w.id);
  impulse(w, Scene.OPEN, 1);
  focusOn(w);
}
function close(w) {
  if (w.closed) return;
  tiled = false;
  w.closed = now();
  impulse(w, Scene.CLOSE, 1);
  const rest = order.filter(id => id !== w.id && !byId(id).closed);
  focusedId = null;
  if (rest.length) focusOn(byId(rest[rest.length - 1]));
}
function focusOn(w) {
  if (focusedId === w.id) return;
  focusedId = w.id;
  order = order.filter(id => id !== w.id).concat(w.id);
  impulse(w, Scene.FOCUS, 0.6);
}
const byId = id => windows.find(w => w.id === id);

function arrange() {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const next = [Math.round(rect.width), Math.round(rect.height)];
  const nextScale = Math.min(window.devicePixelRatio || 1, 2);
  const prev = size, first = !windows.length;
  if (!first && next[0] === prev[0] && next[1] === prev[1] && nextScale === scale) return;
  scale = nextScale;
  canvas.width = Math.round(next[0] * scale);
  canvas.height = Math.round(next[1] * scale);
  size = next;
  const gap = layoutGap(next);
  if (first) {
    Scene.layout(size, BAR, gap).forEach((r, i) => open(r, ["Terminal", "Files", "Editor"][i]));
    focusOn(windows[0]);
    impulses = [];
    tiled = true;
    return;
  }
  if (tiled) {
    const rects = Scene.layout(size, BAR, gap);
    windows.forEach((w, i) => {
      if (!rects[i]) return;
      w.rect = rects[i];
      w.at = rects[i].slice(0, 2);
      w.velocity = [0, 0];
      w.moving = false;
    });
  } else {
    const sx = next[0] / Math.max(1, prev[0]);
    const sy = Math.max(1, next[1] - BAR) / Math.max(1, prev[1] - BAR);
    for (const w of windows) {
      const r = clampRect([w.rect[0] * sx, BAR + (w.rect[1] - BAR) * sy, w.rect[2] * sx, w.rect[3] * sy], next, gap);
      w.rect = r;
      w.at = r.slice(0, 2);
      w.velocity = [0, 0];
      w.moving = false;
    }
  }
  focus.drawn = null;
  focus.from = null;
  focus.source = null;
}

// One frame of motion: velocities ease toward the move, lift toward focus,
// fades run, a window that stops after moving lands; the clock runs on.
function step(t, dt) {
  for (const w of windows) {
    w.alpha = w.closed ? Math.max(0, 1 - (t - w.closed) / FADE) : Math.min(1, (t - w.opened) / FADE);
    const moving = w.rect[0] !== w.at[0] || w.rect[1] !== w.at[1];
    if (dt > 0 && dt < 0.25) {
      const k = 1 - Math.exp(-dt / VELOCITY_EASE);
      w.velocity = w.velocity.map((v, i) => v + ((w.rect[i] - w.at[i]) / dt - v) * k);
      if (!moving && Math.hypot(...w.velocity) < 1) w.velocity = [0, 0];
      const target = w.id === focusedId ? 1 : 0;
      w.lift += (target - w.lift) * (1 - Math.exp(-dt / (FOCUS_EASE / 3)));
      if (Math.abs(target - w.lift) < 0.002) w.lift = target;
    }
    if (w.moving && !moving) impulse(w, Scene.LAND, Math.min(Math.max(Math.hypot(...w.velocity) / 3000, 0.25), 1));
    w.moving = moving;
    w.at = w.rect.slice(0, 2);
  }
  windows = windows.filter(w => !w.closed || w.alpha > 0);
  order = order.filter(id => byId(id));
  impulses = impulses.filter(e => t - e.start <= IMPULSE_LIFE);
  voice += ((speaking ? 0.55 + 0.35 * Math.sin(t * 9) * Math.sin(t * 2.3) : 0) - voice) * Math.min(1, dt * 12);
  if (voice < 0.002) voice = 0;
  // The world's clock, as main.cpp's advance().
  clock.dt = clock.clocked ? Math.min(Math.max(t - clock.clocked, 0), 0.05) : 0;
  if (clock.clocked) clock.time = (clock.time + t - clock.clocked) % 3600;
  clock.clocked = t;
}

// The scene as the engine hands it to the film; `empty`, a desktop with no
// window and nothing happening, for a wallpaper.
function scene(t, empty) {
  if (empty)
    return { time: clock.time, size, reserved: [BAR, 0, 0, 0], focused: -1, focusAlpha: 0, voice: 0, windows: [], impulses: [] };
  const shown = order.map(byId);
  const index = new Map(shown.map((w, i) => [w.id, i]));
  const focused = index.has(focusedId) ? index.get(focusedId) : -1;
  const target = focused >= 0 ? shown[focused].rect : [size[0] * 0.3, size[1] * 0.3, size[0] * 0.4, size[1] * 0.4];
  if (focus.source !== focusedId) {
    focus.from = focus.drawn || target;
    focus.alphaFrom = focus.alpha || 0;
    focus.moved = focus.source === null && !focus.drawn ? t - 1 : t;
    focus.source = focusedId;
  }
  const k = 1 - Math.pow(1 - Math.min(1, (t - focus.moved) / FOCUS_EASE), 3);
  focus.drawn = target.map((v, i) => focus.from[i] + (v - focus.from[i]) * k);
  focus.alpha = focused >= 0 ? shown[focused].alpha : focus.alphaFrom * (1 - k);
  return {
    time: clock.time, dt: clock.dt || 0, size, reserved: [BAR, 0, 0, 0], focused, focus: focus.drawn, focusAlpha: focus.alpha, voice,
    windows: shown.map((w, i) => ({ rect: w.rect, alpha: w.alpha, rounding: w.rounding, lift: w.lift, depth: shown.length - 1 - i, velocity: w.velocity })),
    impulses: impulses.map(e => ({ at: e.at, age: t - e.start, strength: e.strength, kind: e.kind, window: index.has(e.id) ? index.get(e.id) : -1 })),
  };
}

// ---- Drawing

let coarse = null;    // { key, plan, sizes, textures, fbs, texture, frostTex }
const apps = new Map();

function targets(target) {
  // film.lua sets the film's frost as Hyprland's blur size, with 2 passes.
  const plan = Scene.frost(film.frost, 2, [target.width, target.height]);
  // The two frosts the glass reads, in 8 bits as Hyprland keeps them: the
  // levels of its blur texture main.cpp's frost() draws into, here 0 and 1.
  const read = [target.width, target.height].map(p => Math.max(1, p >> plan.outLevel));
  const key = JSON.stringify([plan, read]);
  if (coarse && coarse.key === key) return coarse;
  if (coarse) {
    [...coarse.textures, coarse.frostTex].forEach(t => gl.deleteTexture(t));
    Object.values(coarse.fbs).forEach(f => gl.deleteFramebuffer(f));
  }
  // The textures the plan's steps go through, the world first (which the
  // frames read too), and the frosts' texture.
  const textures = plan.sizes.map(([w, h]) => texture(w, h, gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, null));
  const frostTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, frostTex);
  gl.texStorage2D(gl.TEXTURE_2D, 2, gl.RGBA8, ...read);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbs = {};
  const attach = (name, t, level) => {
    fbs[name] = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[name]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, level);
  };
  textures.forEach((t, k) => attach(k, t, 0));
  attach("read", frostTex, 0);
  attach("deep", frostTex, 1);
  const sizes = { ...plan.sizes, read, deep: read.map(p => Math.max(1, p >> 1)) };
  coarse = { key, plan, sizes, textures, fbs, texture: textures[0], frostTex };
  return coarse;
}

// A window's contents: the theme's background, a sidebar in its
// dark_background, a title and lines of text in its foreground and muted
// colours, as tools/preview.py draws them.
function app(w) {
  const [pw, ph] = [Math.max(1, Math.round(w.rect[2] * scale)), Math.max(1, Math.round(w.rect[3] * scale))];
  const key = `${w.id} ${pw} ${ph}`;
  if (apps.has(key)) return apps.get(key);
  for (const [k, t] of apps) if (k.startsWith(w.id + " ")) { gl.deleteTexture(t); apps.delete(k); }
  const c = new OffscreenCanvas(pw, ph), x = c.getContext("2d");
  const css = n => `rgb(${(film.palette[n] || [1, 1, 1]).map(v => Math.round(v * 255)).join(",")})`;
  x.fillStyle = css("background");
  x.fillRect(0, 0, pw, ph);
  x.scale(scale, scale);
  const side = w.rect[2] >= 180 ? Math.round(w.rect[2] / 4) : 0;
  if (side) {
    x.fillStyle = css(film.palette.dark_background ? "dark_background" : "background");
    x.fillRect(0, 0, side, w.rect[3]);
  }
  x.fillStyle = css("foreground");
  x.font = "600 13px ui-monospace, monospace";
  x.fillText(w.title, side + 18, 26);
  x.fillText("×", w.rect[2] - 24, 26);
  for (let row = 0; row < 6; row++) {
    const y = 48 + row * 30;
    if (y + 18 > w.rect[3]) break;
    if (side > 40) {
      x.fillStyle = css(row % 2 ? "muted" : "foreground");
      x.fillRect(14, y, Math.max(8, side - 28 - 12 * (row % 3)), 9);
    }
    x.fillStyle = css(row % 3 === 2 ? "muted" : "foreground");
    x.fillRect(side + 18, y, Math.max(16, (w.rect[2] - side) * (0.75 - 0.08 * (row % 3)) - 18), 9);
  }
  const t = texture(pw, ph, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
  apps.set(key, t);
  return t;
}

const SETTERS = {
  [gl.FLOAT]: "uniform1fv", [gl.FLOAT_VEC2]: "uniform2fv", [gl.FLOAT_VEC3]: "uniform3fv", [gl.FLOAT_VEC4]: "uniform4fv",
  [gl.INT]: "uniform1iv", [gl.SAMPLER_2D]: "uniform1iv",
};
function set(prog, values) {
  for (const [name, v] of Object.entries(values)) {
    if (!prog.at[name]) continue;
    if (prog.type[name] === gl.FLOAT_MAT3) gl.uniformMatrix3fv(prog.at[name], false, v);
    else gl[SETTERS[prog.type[name]]](prog.at[name], [v].flat());
  }
}

const floatExt = gl && gl.getExtension("EXT_color_buffer_float");
let fieldState = null; // { size, tex: [t0, t1], fbo: [f0, f1], cur: 0, accum: 0 }

function ensureField(target) {
  const want = [Math.max(1, target.width >> 2), Math.max(1, target.height >> 2)];
  if (fieldState && fieldState.size[0] === want[0] && fieldState.size[1] === want[1]) return fieldState;
  if (fieldState) {
    fieldState.tex.forEach(t => gl.deleteTexture(t));
    fieldState.fbo.forEach(f => gl.deleteFramebuffer(f));
  }
  const internal = floatExt ? gl.RGBA16F : gl.RGBA8;
  const type = floatExt ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const tex = [0, 1].map(() => texture(want[0], want[1], internal, gl.RGBA, type, null));
  const fbo = tex.map(t => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, ...want);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return f;
  });
  fieldState = { size: want, tex, fbo, cur: 0, accum: 1 / 120 };
  return fieldState;
}

function filmProgram(prog, u, area, spread, fieldTex = null, fieldSize = [0, 0], stepDt = null) {
  gl.useProgram(prog.p);
  set(prog, {
    ...u.values, dt: stepDt !== null ? stepDt : (u.values.dt || 0), area, spread, feedCount, feedPos: feedCount % 16384,
    accent: film.palette.accent || [1, 1, 1], background: film.palette.background || [1, 1, 1],
    glyphs: 0, feed: 1, drawnWorld: 2, worldProj: [2, 0, 0, 0, -2, 0, -1, 1, 1], wallpaper: 3, wallpaperSize: film.wallpaper ? [film.wallpaper.width, film.wallpaper.height] : [0, 0],
    field: 4, fieldSize,
  });
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, glyphTex);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, feedTex);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, wallpaperTex);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, coarse.texture);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, fieldTex || wallpaperTex);
}

const draw = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

function render(t, target = { fb: null, width: canvas.width, height: canvas.height }, bare = false) {
  const view = scene(t, bare);
  if (!bare) view.cursor = pointer(t);
  const u = Scene.uniforms(view, film.reach);
  const all = [0, 0, ...size];
  const c = targets(target);
  gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
  const data = new Uint8Array(16384);
  data.set(new Uint8Array(u.windows.texels.buffer), 0);
  data.set(new Uint8Array(u.windows.tiles.buffer), 12288);
  gl.bufferData(gl.UNIFORM_BUFFER, data, gl.STREAM_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  gl.disable(gl.BLEND);

  // Step the optional 1/4-res persistent physics field before drawing the world.
  let activeFieldTex = null, activeFieldSize = [0, 0];
  if (programs.field) {
    const fs = ensureField(target);
    fs.accum = Math.min(fs.accum + (u.values.dt || 1 / 60), 4 / 120);
    let steps = 0;
    while (fs.accum >= 1 / 120 && steps < 4) {
      const next = 1 - fs.cur;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fs.fbo[next]);
      gl.viewport(0, 0, ...fs.size);
      filmProgram(programs.field, u, all, 0, fs.tex[fs.cur], fs.size, 1 / 120);
      draw();
      fs.cur = next;
      fs.accum -= 1 / 120;
      steps++;
    }
    activeFieldTex = fs.tex[fs.cur];
    activeFieldSize = fs.size;
  }

  // The world drawn for the frosts, and the frosts the glass reads made from
  // it by the plan's steps (frost.glsl), in 8 bits.
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbs[0]);
  gl.viewport(0, 0, ...c.sizes[0]);
  filmProgram(programs.backdrop, u, all, size[0] / c.sizes[0][0], activeFieldTex, activeFieldSize);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
  draw();
  gl.useProgram(frost.p);
  for (const step of c.plan.steps) {
    gl.bindTexture(gl.TEXTURE_2D, c.textures[step.from]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbs[step.to]);
    gl.viewport(0, 0, ...c.sizes[step.to]);
    set(frost, { resolution: c.sizes[step.to], area: [0, 0, ...c.sizes[step.to]], source: 2, kernel: step.kernel, sigma: step.sigma || 0, along: step.along || [0, 0] });
    draw();
  }

  // The world at the screen's size.
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
  gl.viewport(0, 0, target.width, target.height);
  filmProgram(programs.backdrop, u, all, 0, activeFieldTex, activeFieldSize);
  draw();
  if (bare) return;

  // Each window from the bottom: its glass, its border, its frame.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const shown = order.map(byId);
  shown.forEach((w, i) => {
    const r = w.rect, k = w.closed ? 1 - 0.1 * (1 - w.alpha) : 0.85 + 0.15 * Math.min(1, w.alpha);
    const box = [r[0] + r[2] * (1 - k) / 2, r[1] + r[3] * (1 - k) / 2, r[2] * k, r[3] * k];
    glassBox(app(w), box, 0.999 * w.alpha);
    const lit = w.id === focusedId;
    const accent = film.palette.accent || [1, 1, 1];
    gl.useProgram(ring.p);
    set(ring, { resolution: size, area: [r[0] - BORDER, r[1] - BORDER, r[2] + 2 * BORDER, r[3] + 2 * BORDER], rect: r, width: BORDER,
                colour: accent.map(v => v * (lit ? 1 : 0.5) * w.alpha).concat(w.alpha) });
    draw();
    if (programs.frame) {
      filmProgram(programs.frame, u, [r[0] - BAND, r[1] - BAND, r[2] + 2 * BAND, r[3] + 2 * BAND], 0, activeFieldTex, activeFieldSize);
      set(programs.frame, { frameWindow: i, frameAlpha: w.alpha, frameBorder: BORDER });
      draw();
    }
  });
  // The bar, on the top layer, frosted from the same frost.
  glassBox(bar(), [0, 0, size[0], BAR], 0.999);
}

let barTex = null, barKey = "";
function bar() {
  const minute = new Date().toTimeString().slice(0, 5), key = `${size} ${scale} ${minute} ${film.base}`;
  if (key === barKey) return barTex;
  if (barTex) gl.deleteTexture(barTex);
  const c = new OffscreenCanvas(Math.round(size[0] * scale), Math.round(BAR * scale)), x = c.getContext("2d");
  const css = n => `rgb(${(film.palette[n] || [1, 1, 1]).map(v => Math.round(v * 255)).join(",")})`;
  x.fillStyle = css("background"); x.fillRect(0, 0, c.width, c.height);
  x.scale(scale, scale);
  x.fillStyle = css("foreground"); x.font = "12px ui-monospace, monospace"; x.textAlign = "center";
  x.fillText(minute, size[0] / 2, 17);
  x.textAlign = "left"; x.fillText("1  2  3", 14, 17);
  barTex = texture(c.width, c.height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
  barKey = key;
  return barTex;
}

function glassBox(tex, box, alpha) {
  gl.useProgram(programs.glass.p);
  set(programs.glass, { resolution: size, area: box, alpha, tex: 0, blurredBG: 1 });
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, coarse.frostTex);
  draw();
}

// A frame asks for the next while a film is drawn, as the engine's do.
let frameAsked = false, last = 0;
function wake() { if (!frameAsked) { frameAsked = true; requestAnimationFrame(frame); } }
function frame() {
  frameAsked = false;
  if (!film) return;
  if (!programs) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return;
  }
  const t = now(), dt = last ? t - last : 0;
  last = t;
  step(t, dt);
  render(t);
  wake();
}

// ---- Hands on the desktop

let drag = null;
const capture = (el, id) => { try { el.setPointerCapture?.(id); } catch {} };
const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const hit = ([x, y]) => order.map(byId).reverse().find(w => !w.closed && x >= w.rect[0] && x < w.rect[0] + w.rect[2] && y >= w.rect[1] && y < w.rect[1] + w.rect[3]);
canvas.addEventListener("pointerdown", e => {
  const p = at(e), w = hit(p);
  if (!w) return;
  const closeHit = e.pointerType === "touch" ? 40 : 30;
  if (p[0] > w.rect[0] + w.rect[2] - closeHit && p[1] < w.rect[1] + closeHit) return close(w);
  focusOn(w);
  drag = { w, from: p, rect: w.rect.slice(), moved: false };
  capture(canvas, e.pointerId);
});
canvas.addEventListener("pointermove", e => {
  if (!drag) return;
  const p = at(e), dx = p[0] - drag.from[0], dy = p[1] - drag.from[1];
  if (!drag.moved && Math.hypot(dx, dy) < 3) return;
  drag.moved = true;
  tiled = false;
  drag.w.rect = clampRect([drag.rect[0] + dx, drag.rect[1] + dy, drag.rect[2], drag.rect[3]], size, 0);
});
const endDrag = () => { drag = null; };
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
$("open").onclick = () => {
  tiled = false;
  const gap = layoutGap(), narrow = Scene.isNarrow(size), n = windows.length;
  const w = Math.round(size[0] * (narrow ? 0.82 : 0.36));
  const h = Math.round(size[1] * (narrow ? 0.32 : 0.42));
  const x = narrow ? gap + (n * 19) % Math.max(1, size[0] - w - 2 * gap) : size[0] * 0.2 + (n * 37) % Math.max(1, size[0] * 0.4);
  const y = narrow ? BAR + gap + (n * 29) % Math.max(1, size[1] - BAR - h - 2 * gap) : BAR + 40 + (n * 29) % Math.max(1, size[1] * 0.3);
  open(clampRect([x, y, w, h], size, gap), "Window " + nextId);
};
const hold = on => { speaking = on; };
$("speak").onpointerdown = e => { capture($("speak"), e.pointerId); hold(true); };
$("speak").onpointerup = $("speak").onpointercancel = $("speak").onlostpointercapture = () => hold(false);
addEventListener("keydown", e => {
  if (e.target.tagName === "SELECT" || e.target === $("url")) return;
  if (e.key === "v" && !e.repeat) hold(true);
  if (e.key === "n") $("open").click();
});
addEventListener("keyup", e => { if (e.key === "v") hold(false); });
new ResizeObserver(() => { arrange(); }).observe(canvas);

$("theme").onchange = $("shader").onchange = () => loadFilm($("theme").value);
$("save").onclick = () => {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([$("source").textContent], { type: "text/plain" })), download: "backdrop.frag" });
  a.click();
};
// The empty desktop at this screen's size, for the theme's backgrounds/:
// the world with no windows, drawn into a framebuffer of the screen's pixels.
$("still").onclick = async () => {
  if (!programs) return;
  const kept = { size, scale };
  const density = window.devicePixelRatio || 1;
  const width = Math.round(screen.width * density), height = Math.round(screen.height * density);
  const pixels = new Uint8ClampedArray(width * height * 4);
  const tex = texture(width, height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null), fb = gl.createFramebuffer();
  try {
    scale = density;
    size = [screen.width, screen.height];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    render(now(), { fb, width, height }, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  } finally {
    gl.deleteFramebuffer(fb); gl.deleteTexture(tex);
    ({ size, scale } = kept);
  }
  // GL's rows run from the bottom up.
  const rows = new Uint8ClampedArray(pixels.length), line = width * 4;
  for (let y = 0; y < height; y++) rows.set(pixels.subarray((height - 1 - y) * line, (height - y) * line), y * line);
  for (let i = 3; i < rows.length; i += 4) rows[i] = 255;
  const c = new OffscreenCanvas(width, height);
  c.getContext("2d").putImageData(new ImageData(rows, width, height), 0, 0);
  const blob = await c.convertToBlob({ type: "image/png" });
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `0-${nameOf(film.source).replace(/ /g, "-")}.png` }).click();
};

// ---- Films: this repo's, the others with the topic, or any by URL

function toBase(input) {
  const s = input.trim().replace(/\.git$/, "");
  const gh = /^(?:https?:\/\/)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^/]+)(\/.*)?)?\/?$/.exec(s) || /^([\w.-]+)\/([\w.-]+)$/.exec(s);
  if (gh) return `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3] || "HEAD"}${gh[4] || ""}/`;
  return s;
}

$("load").onsubmit = e => { e.preventDefault(); loadFilm(toBase($("url").value)); };

// A card for each film, in its place at once, named when its film
// (filmSource()) answers: one that does not is no film, and its card goes.
function card(f) {
  const li = document.createElement("li"), b = document.createElement("button"), span = document.createElement("span");
  b.type = "button";
  b.dataset.base = f.base;
  b.onclick = () => {
    $("url").value = f.href ?? new URL(f.base, location.href).href;
    loadFilm(f.base);
  };
  b.append(Object.assign(document.createElement("img"), { src: f.base + "preview.png", alt: "", loading: "lazy" }), span);
  span.textContent = "…";
  li.append(b);
  $("films").append(li);
  return text(f.base + "colors.toml").then(colors => settingsOf(f.base, colors)).then(s => filmSource(f.base, s)).then(source => { span.textContent = nameOf(source); }, () => li.remove());
}

async function lists() {
  // This repo's films first, as the README's table shows them, from the same
  // commit and origin as the page and its contract. A standalone export may
  // lag behind or not exist. Only use its name to skip duplicates by topic.
  const owner = REPO.split("/")[0];
  const ours = Object.keys(catalog.themes).map(slug => ({ slug, repo: `${owner}/omarchy-${slug}-theme` }));
  const shown = ours.filter(f => catalog.themes[f.slug].preview).map(f => card({base: themeBase(f.slug)}));
  try {
    const seen = new Set([REPO, ...ours.map(f => f.repo)]);
    for (const topic of ["omarchy-live-theme", "omarchy-cinema"]) {
      const r = await fetch(`https://api.github.com/search/repositories?q=topic:${topic}&sort=updated&per_page=30`);
      for (const repo of (await r.json()).items || [])
        if (!seen.has(repo.full_name)) {
          seen.add(repo.full_name);
          shown.push(card({ base: `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/`, href: repo.html_url }));
        }
    }
  } catch {}
  await Promise.allSettled(shown);
  if (!$("films").children.length) $("films").textContent = "Load a film by its URL.";
}

arrange();
lists();
const asked = new URLSearchParams(location.search);
if (Object.hasOwn(catalog.shaders, asked.get("shader"))) $("shader").value = asked.get("shader");
loadFilm(asked.get("film") || "../themes/tron-legacy/");
