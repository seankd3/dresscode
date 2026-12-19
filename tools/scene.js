// What the engine gives a film, worked out from a scene: the one model of it
// outside plugin/main.cpp, which it follows. tools/preview.py runs it through
// quickjs. A plain script (not a module): it defines Scene.
//
// A scene: { time, size: [w, h] in logical px, reserved: [top, right, bottom,
// left], roundingPower (the windows' corner curve, 2 without one), windows: [{ rect: [x, y, w, h], alpha, rounding, lift, depth,
// velocity: [x, y] }], focused: index or -1, focus: the eased rect, or none
// for the focused window's own, focusAlpha, impulses: [{ at: [x, y], age,
// strength, kind, window }], newest last, voice, cursor: [x, y, vx, vy] }.
var Scene = (function () {
  const OPEN = 1, CLOSE = 2, LAND = 3, FOCUS = 4;
  const WINDOWS = 192, IMPULSES = 32, RING = 16384;

  // colors.toml's colours, "#rrggbb" as 0 to 1, as main.cpp's readTheme().
  function palette(text) {
    const colors = {};
    for (const line of text.split("\n")) {
      const m = /^\s*([a-z_]+)\s*=\s*"#([0-9a-fA-F]{6})"/.exec(line);
      if (m) colors[m[1]] = [0, 2, 4].map(i => parseInt(m[2].slice(i, i + 2), 16) / 255);
    }
    return colors;
  }

  // colors.toml's background shades, in the order the glass layers them
  // (plugin/glass.glsl's CINEMA_BACKGROUNDS, main.cpp's SHADES), a shade it
  // does not name as its background; none without a background.
  const SHADES = ["background", "lighter_background", "dark_background", "darker_background"];
  function shades(colors) {
    return colors.background ? SHADES.map(n => colors[n] || colors.background) : [];
  }

  // A quoted number the settings give (glass, frost), the last line's, as
  // tools/materials.py reads them (a later line wins), else `otherwise`.
  function setting(text, name, otherwise) {
    const all = [...text.matchAll(new RegExp(`^\\s*${name}\\s*=\\s*"\\s*([^"\\s]*)\\s*"`, "gm"))];
    const v = all.length && all[all.length - 1][1] !== "" ? Number(all[all.length - 1][1]) : NaN;
    return Number.isNaN(v) ? otherwise : v;
  }

  // The film's reach, as main.cpp's amountOf() reads it: the last line's, up
  // to five ASCII digits and three after a point, else every point.
  function reach(text) {
    const all = [...text.matchAll(/^\s*reach\s*=\s*"\s*([^"\s]*)\s*"/gm)];
    const v = all.length ? all[all.length - 1][1] : "";
    return /^[0-9]{1,5}(\.[0-9]{0,3})?$/.test(v) ? parseFloat(v) : Infinity;
  }

  // Narrow/portrait screens cannot fit two columns side by side without
  // crushing the right stack; stack the three windows in one column instead.
  function isNarrow(size) {
    return size[0] <= 768 && (size[0] < size[1] || size[0] < 520);
  }

  // Workspace 1 as Omarchy tiles three windows under the bar: one on the
  // left and two stacked on the right when wide, or three stacked when narrow.
  function layout(size, bar, gap) {
    const [w, h] = size, top = bar + gap;
    const full = Math.max(1, h - top - gap);
    if (isNarrow(size)) {
      const inner = Math.max(1, w - 2 * gap);
      const each = Math.max(1, Math.floor((full - 2 * gap) / 3));
      const last = Math.max(1, full - 2 * (each + gap));
      return [
        [gap, top, inner, each],
        [gap, top + each + gap, inner, each],
        [gap, top + 2 * (each + gap), inner, last],
      ];
    }
    const left = Math.round((w - 3 * gap) * 0.62), right = gap + left + gap;
    const half = (full - gap) / 2;
    return [[gap, top, left, full], [right, top, w - right - gap, half], [right, top + half + gap, w - right - gap, half]];
  }

  // The four moments tools/preview.py --answers shows: at rest, a window
  // dragged, a window just landed while you speak into the focused one, and a
  // window opening, one closing and focus moving. Each is { name, windows,
  // focused, velocity, voice, impulses: [[x, y, age, strength, kind, window]] }.
  function storyboard(size, bar, gap) {
    const windows = layout(size, bar, gap);
    const [[lx, ly, lw, lh], [rx, ry, rw, rh]] = windows;
    const moved = windows.slice();
    moved[1] = [rx - 260, ry + 90, rw, rh];
    return [
      { name: "rest", windows, focused: 0 },
      { name: "drag", windows: moved, focused: 1, velocity: [[0, 0], [-1800, 600], [0, 0]] },
      { name: "land", windows, focused: 0, voice: 0.7, impulses: [[rx + rw / 2, ry + rh / 2, 0.25, 0.8, LAND, 1]] },
      { name: "open", windows: windows.slice(0, 2), focused: 1, impulses: [[rx + rw / 2, ry + rh * 1.5 + gap, 0.3, 1.0, CLOSE, -1],
        [lx + lw / 2, ly + lh / 2, 0.5, 1.0, OPEN, 0], [rx + rw / 2, ry + rh / 2, 0.15, 0.6, FOCUS, 1]] },
    ];
  }

  // Window i's swell and landing in the last second, windowFlare()'s sums.
  function flare(impulses, i) {
    let swell = 0, landing = 0;
    for (const e of impulses) {
      if (e.window !== i || e.age > 1) continue;
      const rise = Math.min(Math.max(e.age / 0.12, 0), 1);
      if (e.kind === LAND) landing += e.strength * Math.exp(-e.age * 4);
      else if (e.kind !== CLOSE) swell += 0.6 * rise * rise * (3 - 2 * rise) * Math.exp(-e.age * 3.5) * (e.kind === OPEN ? 1 : e.strength);
    }
    return [swell, landing];
  }

  // The Windows block as std140 lays it out: four vec4s a window (192 max,
  // 12288 bytes), then 32 by 32 tiles of the screen (4096 bytes) = 16384 bytes.
  function block(scene, far) {
    const texels = new Float32Array(4 * WINDOWS * 4), tiles = new Uint32Array(32 * 32);
    const [W, H] = scene.size;
    const tile = (a, across) => Math.min(Math.max(Math.floor(a / across * 32), 0), 31);
    scene.windows.slice(0, WINDOWS).forEach((s, i) => {
      const sv = s.sizeVelocity || [0, 0];
      texels.set([...s.rect, s.alpha, s.rounding, s.lift, s.depth, ...s.velocity, ...flare(scene.impulses, i), sv[0], sv[1], s.impact || 0, 0], 16 * i);
      if (i >= 32) return;
      const r = far + 0.3 * Math.hypot(...s.velocity), [x, y, w, h] = s.rect;
      for (let ty = tile(y - r, H); ty <= tile(y + h + r, H); ty++)
        for (let tx = tile(x - r, W); tx <= tile(x + w + r, W); tx++) tiles[ty * 32 + tx] |= 1 << i;
    });
    return { texels, tiles };
  }

  // The native engine samples the pointer once per frame in logical pixels.
  // Keep this optional so offline renders and saved wallpapers have no pointer.
  function trackPointer(canvas) {
    let position = null, last = null, stamp = 0, vx = 0, vy = 0;
    const move = e => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x >= 0 && x < r.width && y >= 0 && y < r.height) position = [x, y];
      else clear();
    };
    const clear = () => {
      position = last = null;
      vx = vy = 0;
    };
    for (const event of ["pointerdown", "pointermove"]) canvas.addEventListener(event, move);
    for (const event of ["pointerleave", "pointercancel"]) canvas.addEventListener(event, clear);
    window.addEventListener("blur", clear);
    return t => {
      if (!position) return;
      const dt = t - stamp;
      if (last && dt > 0 && dt <= 0.25) {
        const k = 1 - Math.exp(-dt / 0.08);
        vx += ((position[0] - last[0]) / dt - vx) * k;
        vy += ((position[1] - last[1]) / dt - vy) * k;
        if (position === last && Math.hypot(vx, vy) < 1) vx = vy = 0;
      } else vx = vy = 0;
      last = position;
      stamp = t;
      return [...position, vx, vy];
    };
  }

  // Every uniform a film reads but the textures and spread, by its name in
  // contract.glsl, and the Windows block.
  function uniforms(scene, far) {
    const [W, H] = scene.size, n = scene.windows.length;
    const shown = scene.impulses.slice(-IMPULSES);
    const pad = (rows, empty) => rows.concat(Array(IMPULSES - rows.length).fill(empty));
    const focusedRect = scene.focused >= 0 ? scene.windows[scene.focused].rect : [W * 0.3, H * 0.3, W * 0.4, H * 0.4];
    return {
      values: {
        time: scene.time,
        dt: scene.dt || 0,
        resolution: scene.size,
        parallax: scene.parallax || [0, 0],
        cursor: scene.cursor || [0, 0, 0, 0],
        reserved: scene.reserved,
        roundingPower: scene.roundingPower || 2,
        windowCount: Math.min(n, WINDOWS),
        focusedIndex: scene.focused,
        focused: scene.focus || focusedRect,
        focusAlpha: scene.focusAlpha,
        voice: scene.voice || 0,
        impulseCount: shown.length,
        impulses: pad(shown.map(e => [...e.at, e.age, e.strength]), [0, 0, 0, 0]).flat(),
        impulseKinds: pad(shown.map(e => e.kind), 0),
        impulseWindows: pad(shown.map(e => e.window), -1),
      },
      windows: block(scene, far),
    };
  }

  // How wide Hyprland's blur of `size` and `passes` (film.lua sets the
  // film's frost as its size, with 2 passes) spreads a point: a Gaussian's
  // sigma, in the screen's pixels, within 5% for 2 and 3 passes (its dual
  // Kawase measured).
  function frostWidth(size, passes) {
    return passes > 0 ? 2 ** passes * (0.66 * Math.max(size, 0) + 0.2) : 0;
  }

  // The glass's frosts for Hyprland's blur of `size` and `passes` on a screen
  // `pixels` in size, as main.cpp's frost() makes them (plugin/frost.glsl):
  // "read", as wide as Hyprland's own (frostWidth()) without its steps, and
  // "deep", twice as wide a level coarser, for the dark shades' thicker glass
  // (plugin/glass.glsl). `read` is the level of Hyprland's blur texture the
  // glass reads the first at, which the world is drawn at the size of, at
  // most a quarter, so the frost is at least two of its texels wide.
  // `sizes` are the textures': the world, the levels it is halved to (1, 2,
  // ...), then a temporary one the size of each level a Gaussian runs at;
  // `steps` are in order, { kernel, from, to, sigma, along } between those
  // and the two frosts. Each step spreads the light by a variance (px²) of
  // its source's texel squared times its own: a halving 1.75, a doubling
  // 0.6875, a Gaussian its width squared, the world drawn a point a texel
  // (1/12) and the glass's B-spline read (1/3). Each frost halves the world
  // to its own size and on while that leaves room, and a Gaussian takes the
  // rest; the deep one goes first, so the read one finds the first halving
  // made.
  function frost(size, passes, pixels) {
    const sigma = frostWidth(size, passes);
    const read = Math.min(Math.max(Math.floor(Math.log2(Math.max(sigma / 2, 1))), 1), 2);
    const preUpsample = read >= 2;
    const outLevel = preUpsample ? read - 1 : read;
    const sizes = [pixels.map(p => Math.ceil(p / 2 ** read))];
    const half = s => s.map(p => Math.ceil(p / 2));
    const texel = s => pixels[0] / s[0];
    // A frost `width` wide, read `first` halvings below the world.
    const tier = (out, width, first) => {
      while (sizes.length <= first) sizes.push(half(sizes[sizes.length - 1]));
      let spent = texel(sizes[0]) ** 2 / 12 + texel(sizes[first]) ** 2 / 3 + (preUpsample ? texel(sizes[first]) ** 2 / 24 : 0), depth = first;
      for (let k = 0; k < first; k++) spent += 1.75 * texel(sizes[k]) ** 2;
      for (;;) {
        const next = half(sizes[depth]);
        const cost = 1.75 * texel(sizes[depth]) ** 2 + 0.6875 * texel(next) ** 2;
        if (Math.min(...next) < 2 || spent + cost > width * width) break;
        if (sizes.length === depth + 1) sizes.push(next);
        depth++;
        spent += cost;
      }
      return { out, first, depth, g: Math.max(Math.sqrt(Math.max(width * width - spent, 0)) / texel(sizes[depth]), 0.25) };
    };
    const tiers = [tier("deep", 2 * sigma, 1), tier("read", sigma, 0)];
    // Levels 1 to `halved` hold the world halved; a Gaussian or a doubling
    // over a level leaves it holding a frost instead.
    const temps = {}, steps = [];
    let halved = 0;
    for (const { out, first, depth, g } of tiers) {
      for (let k = halved + 1; k <= depth; k++) steps.push({ kernel: 0, from: k - 1, to: k });
      halved = Math.max(halved, depth);
      if (!(depth in temps)) temps[depth] = sizes.push(sizes[depth]) - 1;
      const dest = preUpsample ? sizes.push(sizes[first]) - 1 : out;
      steps.push({ kernel: 1, from: depth, to: temps[depth], sigma: g, along: [1, 0] });
      steps.push({ kernel: 1, from: temps[depth], to: depth === first ? dest : depth, sigma: g, along: [0, 1] });
      for (let k = depth; k > first; k--) steps.push({ kernel: 2, from: k, to: k === first + 1 ? dest : k - 1 });
      if (preUpsample) steps.push({ kernel: 3, from: dest, to: out });
      if (depth > first) halved = Math.min(halved, first);
    }
    return { read, preUpsample, outLevel, sizes, steps };
  }

  // The text a film draws with no agent's turned on: its own backdrop.frag as
  // printable ASCII, runs of anything else as one space, its last characters.
  function words(source) {
    return source.replace(/[^!-~]+/g, " ").trim().slice(-RING);
  }

  return { OPEN, CLOSE, LAND, FOCUS, palette, shades, setting, reach, isNarrow, layout, storyboard, flare, trackPointer, uniforms, frostWidth, frost, words };
})();
