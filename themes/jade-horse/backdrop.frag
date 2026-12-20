// omarchy-cinema contract 19
// Jade Horse: the theme's own wallpaper, the misty mountain horses, the ink
// horse or the carved jade horse, alive. The picture breathes slowly and
// leans a little away from the focused window; pale celadon mist drifts low
// across it. Windows rest on it like panes of polished jade: celadon light
// glows up through the picture round each, breathing, as light glows through
// translucent stone, and a sheen of it travels round their carved bevels.
// The focused window's bevel glows from within. Dictating, the stone breathes.

const vec3 SHADE = vec3(0.020, 0.045, 0.038);
const vec3 CELADON = vec3(0.545, 0.796, 0.694);
const vec3 PALE = vec3(0.780, 0.900, 0.840);
const vec3 INNER = vec3(0.300, 0.620, 0.500);
const vec3 MIST = vec3(0.720, 0.820, 0.780);
// The brightest the picture is under glass: at glass 0.50 over the
// background, muted text (#94b5a7) keeps 4.5:1 on jade up to 0.38, and the
// rest is room for the dither.
const float CEILING = 0.36;
// The studio light falls from the upper left.
const vec2 LIGHT = vec2(-0.45, -0.89);

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int k = 0; k < 3; k++) {
        s += a * noise(p);
        p = p * 2.03 + vec2(17.1, 9.4);
        a *= 0.5;
    }
    return s / 0.875;
}

// Mist drifting steadily `dir` noise units a minute without a seam: two
// layers half a minute apart, each faded out as it wraps.
float driftMist(vec2 p, vec2 dir) {
    float ph = cycle(60.0);
    float a = fbm(p + dir * ph);
    float b = fbm(p + dir * fract(ph + 0.5) + vec2(7.3, 3.1));
    return mix(b, a, 1.0 - abs(2.0 * ph - 1.0));
}

// Where px reads the wallpaper: breathing 1% about the screen's middle over
// 40 s and leaning up to 14 px away from the focused window, held 2% in from
// the picture's edges so the lean never runs off it; `sway` moves it further.
vec2 lens(vec2 px, vec2 sway) {
    vec2 mid = resolution * 0.5;
    float zoom = 1.025 + 0.005 * sin(cycle(40.0) * TAU);
    vec2 lean = (focused.xy + focused.zw * 0.5 - mid) * vec2(0.012, 0.008) * focusAlpha;
    return mid + (px - mid) / zoom + lean + sway;
}

// What the glass shows of the picture: its darks as they are and its light
// folded smoothly toward CEILING, so it never reaches glass.glsl's 4.5:1
// hold and goes flat. The further a pale mist folds, the more it takes the
// stone's own jade instead of reading grey, as light through jade does.
vec3 underGlass(vec3 photo) {
    float l = luma(photo), fold = l / (l + CEILING / (1.0 - CEILING));
    vec3 held = photo * (1.0 - fold);
    return mix(held, INNER * (luma(held) / luma(INNER)), 0.6 * fold);
}

// The stone's breath: slow, deeper while dictating.
float breath() {
    return 0.5 + 0.5 * sin(cycle(8.0) * TAU);
}

// One-shot answers: x = inner light, y = celadon ink, z = a ring of pale
// light; `bend` moves where the picture is read, a tap ringing through it.
vec3 answers(vec2 px, out vec2 bend) {
    vec3 a = vec3(0.0);
    bend = vec2(0.0);
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        int kind = impulseKinds[k];
        float age = e.z;
        if (age > 1.5) break;
        if (age > 1.0 && kind != LAND) continue;
        if (kind == CLOSE) {
            // The lamp goes out: its light sinks back into the stone.
            float front = closingFront(px, e);
            if (front > 160.0) continue;
            float g = swell(age, 0.1, 1.0);
            a.x += exp(-front / 40.0) * 0.6 * g;
            continue;
        }
        float d = impulseDistance(px, k);
        if (d < 0.0 || d > 420.0) continue;
        if (kind == OPEN) {
            // Light wells up through the stone and settles round the window.
            if (age > 0.8) continue;
            float on = openingFront(d, age);
            float g = swell(age, 0.15, 0.8);
            a.x += exp(-on / 26.0) * 0.8 * g;
            a.y += (1.0 - smoothstep(0.6, 2.0, on)) * 0.5 * g;
        } else if (kind == LAND) {
            // A tap on jade: light rings out through the picture.
            float f = d - age * 320.0;
            float g = (1.0 - smoothstep(0.0, 1.5, age)) * exp(-age * 1.3) * e.w;
            bend += normalize(px - e.xy + 1e-3) * sin(clamp(f / 24.0, -3.14159, 3.14159)) * exp(-abs(f) / 50.0) * 3.0 * g;
            a.z += exp(-abs(f) / 50.0) * 1.2 * g;
            a.x += exp(-abs(f) / 30.0) * 0.5 * g;
        } else if (kind == FOCUS) {
            a.x += 0.8 * focusWarmth(d, e);
            a.y += 0.4 * focusWarmth(d, e);
        }
    }
    return a;
}

// A moving window draws its light through the stone behind it.
void wake(vec2 px, Window w, inout float glow) {
    float speed = length(w.velocity);
    if (speed < 40.0) return;
    float k = wakeStrength(w, 1100.0);
    for (int g = 1; g <= 3; g++) {
        float d = rectDistance(px, ago(w, 0.07 * float(g)), w.rounding);
        glow += exp(-max(d, 0.0) / 40.0) * (1.0 - 0.25 * float(g)) * 0.45 * k;
    }
}

vec4 backdrop(vec2 px) {
    Seen seen = UNSEEN;
    float near = 0.0, lamp = 0.0, focusRounding = 0.0, shadow = 0.0, glow = 0.0;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        see(seen, w);
        float d = max(w.d, 0.0);
        near += exp(-d / 60.0) * w.alpha;
        // Each window is a lamp sunk in the stone, the lifted one brighter.
        lamp = max(lamp, exp(-d / (36.0 + 30.0 * w.lift)) * (0.6 + 0.4 * w.lift) * w.alpha);
        if (w.i == focusedIndex) focusRounding = w.rounding;
        shadow = max(shadow, windowShadow(px, w, -LIGHT, 14.0 + 24.0 * w.lift, 20.0 + 28.0 * w.lift));
        wake(px, w, glow);
    }
    float nearest = seen.nearest;
    float inside = 1.0 - smoothstep(-1.0, 1.0, nearest);
    near = clamp(near, 0.0, 1.0);

    vec2 bend;
    vec3 a = answers(px, bend);
    vec3 photo = wallpaperAt(lens(px, bend));

    vec3 col = photo;
    if (nearest > -1.0) {
        vec2 uv = px / resolution;
        float l = luma(photo);
        float b = breath();
        vec3 world = photo;

        // Pale celadon mist drifts low across the picture.
        float mist = driftMist(px * vec2(0.0010, 0.0026), vec2(-0.8, 0.06));
        world = mix(world, MIST, smoothstep(0.50, 0.88, mist) * 0.16 * smoothstep(0.25, 0.85, uv.y));

        // Grounded: the picture dims as a window nears it and lies in its
        // shadow; under that, celadon light glows up round each window
        // through the picture's own shapes, breathing.
        world *= 1.0 - near * 0.10;
        world = mix(world, SHADE, shadow * 0.50);
        float through = lamp * (0.10 + 0.06 * b + 0.12 * voice) + min(glow, 1.0) * 0.25;
        world += CELADON * through * (0.35 + 0.65 * l);

        // The focused window's light reaches furthest.
        float fd = focusAlpha > 0.0 ? rectDistance(px, focused, focusRounding) : FAR;
        if (fd > -1.0 && fd < 70.0) {
            float flare = focusedIndex >= 0 ? windowFlare(focusedIndex, 0.4) : 0.0;
            world = mix(world, CELADON, exp(-max(fd, 0.0) / 20.0) * (0.16 + 0.06 * b + 0.18 * flare + 0.12 * voice) * focusAlpha);
        }

        float clear = smoothstep(4.0, 14.0, nearest);
        world += INNER * min(a.x, 1.5) * 0.30 * clear;
        world = mix(world, CELADON, min(a.y, 1.0) * 0.65 * clear);
        world = mix(world, PALE, min(a.z, 1.0) * 0.35 * clear);
        col = mix(world, col, inside);
    }
    // Under the jade glass the picture shows folded, so text reads. Drawn
    // coarse (spread above 0), the world is the glass's alone, so all of it
    // folds there and the frost never reads unfolded light at a pane's rim;
    // the screen round each pane shows the picture as it is.
    col = mix(col, underGlass(col), spread > 0.0 ? 1.0 : inside);
    int over = seen.over;
    if (over >= 0) {
        Window o = window(px, over);
        vec4 r = o.rect;
        float top = exp(-max(px.y - r.y, 0.0) / 100.0);
        col = mix(col, PALE, (0.05 * glassStreak(px, r) + 0.04 * top) * o.alpha * inside);
    }

    float below;
    if (atBar(px, below)) {
        col = mix(col, CELADON, (1.0 - smoothstep(0.3, 1.1, abs(below))) * 0.45);
        col = mix(col, CELADON, exp(-max(below, 0.0) / 14.0) * step(0.0, below) * 0.06);
    }
    return vec4(col, 1.0);
}

// Each window's edge: a carved jade bevel. The picture outside bends through
// its outer pixels; the side facing the studio light catches a pale celadon
// highlight and the side away falls into shade, as a carved edge does; a
// sheen of celadon light travels slowly round it, as light moves inside
// translucent stone; and the focused window's bevel glows from within.
vec4 frame(vec2 px, Window w) {
    float d = edgeDistance(w);
    if (d < -2.0 || d > 20.0) return vec4(0.0);
    bool focus = w.i == focusedIndex;
    vec2 n = edgeNormal(px, w.rect, w.rounding);
    float flare = windowFlare(w.i, 0.5);
    vec3 outside = worldAt(px + n * 10.0).rgb;
    float facing = dot(n, LIGHT);
    float sheen = pow(0.5 + 0.5 * cos((around(px, w.rect) - cycle(12.0) + float(w.i) * 0.37) * TAU), 6.0);

    float edge = glassSide(d, 5.0);
    vec3 bent = mix(outside, INNER, 0.20 + 0.15 * sheen);
    vec3 rest = mix(vec3(0.20, 0.34, 0.29), PALE, 0.45 * max(facing, 0.0));
    rest = mix(rest, SHADE * 4.0, 0.5 * max(-facing, 0.0));
    rest = mix(rest, CELADON, 0.45 * sheen);
    vec3 tint = focus ? mix(CELADON, PALE, 0.35 * max(facing, 0.0) + 0.3 * sheen) : rest;
    float line = focus
        ? (1.0 - smoothstep(0.8, 1.8, abs(d - 0.9))) * 0.95
        : (1.0 - smoothstep(0.35, 1.2, abs(d - 0.5))) * 0.78;
    float halo = focus ? exp(-max(d, 0.0) / 11.0) * step(0.0, d) * (0.22 + 0.20 * flare + 0.08 * breath()) : 0.0;

    float a = clamp(max(max(edge * (0.65 + 0.15 * sheen), line), halo), 0.0, 1.0);
    vec3 col = bent * edge * 0.65 * (1.0 - line) + tint * line + INNER * halo * 1.4;
    return vec4(min(col, vec3(a)), a);
}
