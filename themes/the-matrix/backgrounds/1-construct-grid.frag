// omarchy-cinema contract 19
// The Matrix, the operator's view: a deep obsidian room with a vector plane
// of emerald phosphor running to the horizon, a scan sweeping slowly towards
// you across it, and far off, beyond the plane, sparse columns of code
// falling into the dark. Low on the left the operator's console types the
// text of this very shader, a cursor blinking at its end.
// The plane answers the desktop: a landing sends a ring of light across its
// lines, a dragged window leaves a wake on them, an opened or focused window
// lights the lines round it, and the scan brightens as you speak. Behind the
// glass all of it eases toward a ceiling the muted text reads over.

const vec3 HEAD = vec3(0.78, 1.0, 0.84);
// Where the light comes from: above, a little to the right.
const vec2 LIGHT = vec2(0.12, -0.99);
// The horizon, as a share of the screen's height, and the eye's height over
// the plane in plane units.
const float HORIZON = 0.43;
const float EYE = 1.5;
// Behind a window's glass the world is this much brighter, up to the ceiling
// in shown green that keeps the muted text's 4.5:1 (glass.glsl).
const float GLASS_GAIN = 1.7;
const float GLASS_CEILING = 0.26;

// A line `d` world units from px whose pixel covers `foot` units: a crisp
// core fading over a pixel in a phosphor bloom four pixels wide, both fading
// out where a pixel covers more than a third of the gap between lines, so
// the far plane turns to a soft glow and never to moire.
float gridLine(float d, float foot) {
    float w = max(foot, 1e-4);
    float line = (1.0 - smoothstep(0.0, w * 1.2, d)) + 0.22 * exp(-d / (w * 3.5));
    return line * (1.0 - smoothstep(0.12, 0.34, foot)) + 0.2 * smoothstep(0.12, 0.6, foot);
}

// The plane at px: its lines' light (x), the scan's (y) and the fog lying
// on it (z). Nothing above the horizon.
vec3 plane(vec2 px, float sweep) {
    float below = (px.y - resolution.y * HORIZON) / resolution.y;
    if (below <= 0.0) return vec3(0.0);
    float z = EYE / below;
    float x = (px.x - resolution.x * 0.5) / resolution.y * z;
    // A pixel's footprint on the plane, across and along it, widened by the
    // world's coarser draw for the frost.
    float px1 = 1.0 + spread;
    vec2 foot = vec2(z / resolution.y, z * z / (EYE * resolution.y)) * px1;
    float drift = cycle(40.0) * 1.0;
    vec2 at = vec2(x, z + drift);
    vec2 d = abs(fract(at) - 0.5);
    d = 0.5 - d;
    float lines = max(gridLine(d.x, foot.x), gridLine(d.y, foot.y));
    // Every fourth line a little brighter, as a vector display's major axes.
    vec2 d4 = 0.5 - abs(fract(at / 4.0) - 0.5);
    float major = max(gridLine(d4.x * 4.0, foot.x), gridLine(d4.y * 4.0, foot.y));
    float fade = exp(-z / 14.0) * smoothstep(0.0, 0.02, below);
    float scan = exp(-abs(z - sweep) / (0.12 + 0.05 * z)) + 0.3 * exp(-(z - sweep) / 1.5) * step(sweep, z);
    // A low emerald fog lies on the far plane, thinning towards you.
    return vec3((lines * 0.55 + major * 0.45) * fade, scan * fade * (0.25 + 1.6 * lines), exp(-below / 0.09) * 0.22);
}

// Distant code rain above the horizon: sparse columns of small glyphs, each
// led by a pale head, fading into the horizon's haze.
vec3 distantRain(vec2 px) {
    vec2 cell = vec2(10.0, 14.0);
    vec2 at = px / cell;
    float id = floor(at.x);
    float a = hash(vec2(id, 11.0));
    if (a < 0.45) return vec3(0.0);
    float period = 10.0 + 2.0 * floor(hash(vec2(id, 12.0)) * 4.0);
    float span = 1100.0 + 500.0 * hash(vec2(id, 13.0));
    float mid = (floor(at.y) + 0.5) * cell.y;
    float behind = fract(cycle(period) + a * 3.7 - mid / span) * span;
    float tail = 220.0 + 260.0 * fract(a * 7.0);
    float fade = max(1.0 - behind / tail, 0.0);
    if (fade <= 0.0 || feedCount == 0) return vec3(0.0);
    vec2 box = cell * vec2(0.9, 0.94);
    vec2 q = (fract(at) - 0.5) * cell + box * 0.5;
    if (min(q.x, q.y) < 0.0 || max(q.x - box.x, q.y - box.y) > 0.0) return vec3(0.0);
    int ch = feedChar(int(hash(vec2(id, 3.3)) * float(feedCount)) + int(behind / cell.y));
    if (ch <= 32) ch = 48 + int(id) % 42;
    float ink = glyph(ch, q / box);
    float haze = smoothstep(resolution.y * HORIZON - 6.0, resolution.y * HORIZON - 90.0, px.y);
    return vec3(ink * fade * fade, ink * (1.0 - step(cell.y, behind)), 0.0) * haze;
}

// The operator's console, low on the left: three lines of the text, the
// newest typing out a character at a time behind a blinking block cursor.
vec3 console(vec2 px) {
    const vec2 CELL = vec2(10.0, 17.0);
    const float COLUMNS = 56.0;
    vec2 origin = vec2(40.0, resolution.y - 40.0 - 3.0 * CELL.y);
    vec2 at = (px - origin) / CELL;
    if (at.x < 0.0 || at.y < 0.0 || at.x >= COLUMNS || at.y >= 3.0 || feedCount == 0) return vec3(0.0);
    vec2 c = floor(at);
    float typed = floor(cycle(12.0) * 120.0);
    float shown = c.y < 2.0 ? COLUMNS : min(typed, COLUMNS - 1.0);
    vec2 q = fract(at);
    float cursor = c.y == 2.0 && c.x == shown ? step(0.5, fract(time * 1.1)) * step(0.1, q.y) * step(q.y, 0.9) : 0.0;
    if (c.x >= shown) return vec3(0.0, cursor, 0.0);
    // Each line a stretch of the text, older above, moving on as a line fills.
    float line = floor(cycle(12.0 * 40.0) * 40.0) + c.y;
    int ch = feedChar(int(mod(line * 97.0, max(float(feedCount), 1.0))) + int(COLUMNS - 1.0 - c.x));
    float ink = ch > 32 ? glyph(ch, (q - 0.5) / vec2(0.92, 0.96) + 0.5) : 0.0;
    return vec3(ink * (c.y == 2.0 ? 1.0 : 0.55 + 0.2 * c.y), cursor, 1.0);
}

// The plane answering what happened: a ring of light from a landing window
// running out over the lines (x), the lines brightened round a window just
// opened or focused, and a glow where one closed (y).
vec2 answers(vec2 px) {
    vec2 a = vec2(0.0);
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        int kind = impulseKinds[k];
        float age = e.z;
        if (age > 1.4) break;
        if (kind == LAND) {
            float d = rectDistance(px, impulseRect(k), 0.0);
            float reach = age * 850.0;
            if (d < -2.0 || abs(d - reach) > 240.0) continue;
            a.x += exp(-abs(d - reach) / 55.0) * exp(-age * 2.4) * (0.5 + 0.7 * e.w);
        } else if (kind == OPEN || kind == FOCUS) {
            if (age > 1.0) continue;
            float d = rectDistance(px, impulseRect(k), 0.0);
            if (d < -2.0 || d > 220.0) continue;
            a.y += exp(-max(d, 0.0) / 60.0) * swell(age, 0.15, 1.0) * (kind == OPEN ? 1.0 : e.w);
        } else if (kind == CLOSE) {
            if (age > 0.8) continue;
            a.y += 0.7 * exp(-length(px - e.xy) / 260.0) * swell(age, 0.1, 0.8);
        }
    }
    return a;
}

vec4 backdrop(vec2 px) {
    vec3 green = accent;

    // The windows at px: the nearest, the focused, the one whose glass px is
    // behind, the light pooled in the gaps, and the wake a moving one leaves.
    Seen seen = UNSEEN;
    float near = 0.0, wake = 0.0;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        see(seen, w);
        float d = w.d;
        near += exp(-max(d, 0.0) / 70.0);
        float speed = length(w.velocity);
        if (speed < 40.0 || d < 0.0 || edgeDistance(w) > glowReach(0.8, 30.0) + speed * 0.14) continue;
        float pace = min(speed / 1500.0, 1.0) * w.alpha;
        for (int k = 1; k <= 4; k++) {
            wake = max(wake, exp(-max(rectDistance(px, ago(w, 0.035 * float(k)), w.rounding), 0.0) / 30.0) * (1.0 - 0.2 * float(k)) * pace);
        }
    }
    float inside = 1.0 - smoothstep(-1.0, 1.0, seen.nearest);
    float open = 1.0 - inside;
    near = clamp(near, 0.0, 1.0);
    float nearFocus = exp(-max(seen.focus, 0.0) / 160.0);

    // The scan sweeps from the horizon towards you every 14 s, quicker and
    // brighter as you speak.
    float sweep = 26.0 * (1.0 - cycle(14.0));
    vec3 p = plane(px, sweep);
    vec2 answer = answers(px);
    float lit = 1.0 + 0.5 * nearFocus * open + 2.2 * wake + 1.4 * answer.x + 0.9 * answer.y;
    vec3 light = green * p.x * 0.42 * lit + mix(green, HEAD, 0.4) * p.y * (0.22 + 0.25 * voice);
    light += green * answer.x * 0.12;

    // The horizon: a thin phosphor line in a wide haze, where the plane and
    // the dark meet. The haze and the plane's fog are air, not light the
    // glass gathers: they stay as they are behind it.
    float h = (px.y - resolution.y * HORIZON) / resolution.y;
    float centre = 1.0 - 0.6 * smoothstep(0.0, 0.5, abs(px.x / resolution.x - 0.5));
    light += green * exp(-abs(h) / 0.0025) * 0.5 * centre;
    vec3 air = green * (p.z * 0.3 + exp(-abs(h) / 0.05) * 0.06 * centre);

    vec3 rain = distantRain(px);
    light += green * vec3(0.55, 0.85, 0.75) * rain.x * 0.75 + HEAD * rain.y * 1.0;

    vec3 term = console(px);
    light += green * term.x * 0.9 + HEAD * term.y * 0.8;

    // The focused window stands in a phosphor aura, flaring on a landing and
    // swelling as you speak: world light, so another window's glass covers it.
    if (focusedIndex >= 0 && seen.focus > 0.0)
        light += mix(green, HEAD, 0.2) * exp(-seen.focus / 16.0) * (0.18 + 0.25 * windowFlare(focusedIndex, 2.0) + 0.12 * voice) * focusAlpha * open;

    // The gaps between windows glow faintly, a little more as you speak.
    light += green * near * open * (0.05 + 0.03 * voice);

    // The light on the glass: a glow along the upper glass and a soft
    // diagonal streak that slides with the window.
    if (seen.over >= 0) {
        Window o = window(px, seen.over);
        vec2 at = px - o.rect.xy;
        light += HEAD * (0.04 * exp(-at.y / 60.0) + 0.03 * glassStreak(px, o.rect)) * o.alpha;
    }

    // The bar's lower edge: a phosphor line with a pulse running along it,
    // the world dimmed under the bar so its text reads.
    float below;
    if (atBar(px, below)) {
        light *= mix(1.0, 0.3, step(below, 0.0));
        light += green * glowLine(abs(below), 1.0) * (0.4 + 0.15 * voice);
        float run = cycle(11.0) * (resolution.x + 600.0) - 300.0;
        float behind = run - px.x;
        float trail = behind > 0.0 ? exp(-behind / 240.0) : exp(behind / 6.0);
        light += mix(green, HEAD, 0.6) * trail * glowLine(abs(below), 1.6) * 1.2;
    }

    // A CRT's faint scanlines and a lens's falloff to the corners. Drawn
    // coarse, the world is the glass's alone (its frost and the frames'
    // sides), and all of it eases toward the ceiling.
    vec2 lens = px / resolution - 0.5;
    light = (light * mix(1.0, GLASS_GAIN, inside) + air) * (0.95 + 0.05 * cos(px.y * TAU / 3.0)) * (1.0 - 0.7 * dot(lens, lens));
    vec3 shown = 1.0 - exp(-light * 1.3);
    float peak = max(shown.g, 1e-4);
    if (spread > 0.0) shown *= GLASS_CEILING * (1.0 - exp(-peak / GLASS_CEILING)) / peak;
    return vec4(background + shown, 1.0);
}

// Each window's edge: a phosphor line in its own bloom, brightest along the
// top where the light comes from and as focus lifts it, flaring on a
// landing; the glass's outer pixels show the plane bent from behind. Its
// light stays within a few pixels, never over a window beneath.
vec4 frame(vec2 px, Window w) {
    float d = edgeDistance(w);
    if (d < -2.0 || d > 48.0) return vec4(0.0);
    vec2 n = edgeNormal(px, w.rect, w.rounding);
    bool focus = w.i == focusedIndex;
    float lift = w.lift;
    float flare = windowFlare(w.i, 2.0);
    float toward = 0.55 + 0.45 * clamp(dot(n, -LIGHT), 0.0, 1.0);
    float strength = (focus ? 0.9 + 0.6 * lift : 0.4) * toward * (1.0 + flare);
    float x = abs(d - 0.5);
    float line = (1.0 - smoothstep(0.0, 1.0, x)) + 0.35 * exp(-x / 2.6);
    vec3 tint = focus ? mix(accent, HEAD, 0.3 + 0.25 * clamp(dot(n, -LIGHT), 0.0, 1.0)) : accent * 0.55;
    float edge = glassSide(d, 6.0);
    vec3 behind = d < 10.0 ? worldAt(px - n * (max(d, 0.0) + 8.0)).rgb - background : vec3(0.0);
    vec3 glow = 1.0 - exp(-(tint * strength + behind * 4.0) * line * 1.15);
    float a = clamp(max(edge * 0.85, (1.0 - smoothstep(0.0, 1.0, x)) * min(strength, 1.0)), 0.0, 1.0);
    return vec4((background + behind) * edge * 0.85 + glow, a);
}
