// omarchy-cinema contract 19
// Woodblock Sea (lens, from Kanagawa): the wallpaper Omarchy shows, a
// woodblock sea brought alive. Outside the bar and glass each point reads
// the print at full detail. Its motion is smooth enough that every ink line,
// boat and rower travels whole. What kind of
// place a point is comes from the print blurred broad: its Prussian-blue sea
// rolls in an orbital swell along the way its own waves run (the slope of its
// light, read broad), its warm parchment sky drifts slowly with the washi's
// fibre catching the light, and its grey hollow and Fuji hold still. Spray
// motes lift off the bright crests and a paper-gold sheen glides over the
// foam. The water is wet: a dragged window pushes and swirls it in its wake,
// shedding foam and gold leaf off its trailing corners, and the water springs
// back (stepField()); a landed window sends a tidal swell rolling out across
// the sea, glinting gold on the foam it crosses. Behind the glass the print
// stills and rolls off under the 4.5:1 hold (specs/depth.md).

const vec3 ABYSS = vec3(0.035, 0.040, 0.066);
const vec3 INDIGO = vec3(0.106, 0.141, 0.220);
const vec3 SUMI = vec3(0.22, 0.25, 0.40);       // the shadow's indigo multiply
#define IVORY accent                            // the theme's accent: kanagawa's #dcd7ba
const vec3 LEAF = vec3(0.902, 0.765, 0.518);    // #e6c384
const vec3 SPRAY = vec3(0.96, 0.95, 0.90);
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
// The print's light under the glass: its own up to a knee, rolling off
// toward CEILING so muted #a6a69c keeps 4.5:1 over glass = 0.64 of
// lighter_background (#223249) on paper and on Prussian blue alike.
const float CEILING = 0.28;

vec3 underGlass(vec3 c) {
    float y = sqrt(dot(c * c, LUMA)), knee = CEILING * 0.55;
    if (y <= knee) return c;
    float t = (y - knee) / (CEILING - knee);
    return c * ((knee + (CEILING - knee) * t / (1.0 + t)) / y);
}

bool hasPrint() {
    return wallpaperSize.x > 0.0 && wallpaperSize.y > 0.0;
}

// With no wallpaper: dark indigo washi, its fibres catching a little light.
vec3 washi(vec2 px) {
    vec2 uv = px / resolution;
    float n = noise(px * 0.002) * 0.6 + noise(px * 0.0051 + 3.7) * 0.4;
    float fibre = noise(px * vec2(0.012, 0.21)) * 0.5 + noise(px * vec2(0.031, 0.5) + 9.1) * 0.5;
    vec3 c = mix(ABYSS, INDIGO, clamp(0.35 + 0.6 * (1.0 - uv.y) * n, 0.0, 1.0));
    return c * (0.94 + 0.12 * fibre);
}

// The print at px as wallpaperAt() places it, at mip `lod`.
vec3 printLod(vec2 px, float lod) {
    if (!hasPrint()) return washi(px);
    float scale = max(resolution.x / wallpaperSize.x, resolution.y / wallpaperSize.y);
    vec2 drawn = wallpaperSize * scale;
    vec2 uv = (px + (drawn - resolution) * 0.5) / drawn;
    return textureLod(wallpaper, clamp(uv, vec2(0.001), vec2(0.999)), lod).rgb;
}

// The mip that reads the print about `across` screen px wide a texel.
float broad(float across) {
    float scale = max(resolution.x / wallpaperSize.x, resolution.y / wallpaperSize.y);
    return log2(max(across / scale, 1.0));
}

// The print at px, read at the detail the screen's pixels `dx`, `dy` (px a
// pixel, across and down) take of it unmoved, however far px was moved: a
// moved point never reads a blurrier mip.
vec3 printAt(vec2 px, vec2 dx, vec2 dy) {
    if (!hasPrint()) return washi(px);
    float scale = max(resolution.x / wallpaperSize.x, resolution.y / wallpaperSize.y);
    vec2 drawn = wallpaperSize * scale;
    vec2 uv = (px + (drawn - resolution) * 0.5) / drawn;
    return textureGrad(wallpaper, clamp(uv, vec2(0.001), vec2(0.999)), dx / drawn, dy / drawn).rgb;
}

// Where the print is read for px: 1.5% in, so its edges have room to move.
vec2 inset(vec2 px) {
    vec2 c = resolution * 0.5;
    return c + (px - c) / 1.015;
}

// The water and the air over it (RGBA16F at 1/4 res): rg how fast it moves
// (px a second), ba how far it has been pushed (px), springing back.
vec4 stepField(vec2 px) {
    vec2 texel = resolution / max(fieldSize, vec2(1.0));
    vec4 cur = fieldAt(px);
    vec4 from = fieldOffset(px, -cur.rg * dt / texel);
    vec4 around = 0.25 * (fieldOffset(px, vec2(1.0, 0.0)) + fieldOffset(px, vec2(-1.0, 0.0))
                        + fieldOffset(px, vec2(0.0, 1.0)) + fieldOffset(px, vec2(0.0, -1.0)));
    vec4 st = mix(from, around, 0.12);
    vec2 v = st.rg * (1.0 - dt / 0.9);
    vec2 push = st.ba;

    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        float speed = length(w.velocity);
        vec2 c = w.rect.xy + w.rect.zw * 0.5;
        if (speed > 20.0 && w.d > -4.0) {
            // The water it drags behind it, along where it was in the last 0.25 s.
            vec2 ab = -w.velocity * 0.25;
            float t = clamp(dot(px - c, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
            float dd = max(rectDistance(px - ab * t, w.rect, w.rounding), 0.0);
            float drag = exp(-dd / 40.0) * (1.0 - 0.6 * t) * w.alpha;
            v += (w.velocity * 0.5 - v) * min(drag * dt * 8.0, 1.0);
            // Counter-rotating eddies shed off its two trailing corners.
            vec2 dir = w.velocity / speed;
            for (int k = 0; k < 4; k++) {
                vec2 corner = w.rect.xy + w.rect.zw * vec2(float(k & 1), float(k >> 1));
                vec2 out_ = corner - c;
                float trailing = max(-dot(normalize(out_), dir), 0.0);
                vec2 r = px - corner;
                float dist = length(r);
                float spin = sign(dir.x * out_.y - dir.y * out_.x);
                vec2 swirl = vec2(-r.y, r.x) / max(dist, 1.0) * spin * min(speed, 1600.0) * 0.7;
                v += swirl * trailing * exp(-dist / 80.0) * smoothstep(0.0, 18.0, dist) * dt * 7.0 * w.alpha;
            }
        }
        // A resizing window's moving edges push the water before them.
        if (dot(abs(w.sizeVelocity), vec2(1.0)) > 20.0 && w.d > -4.0) {
            vec2 n = edgeNormal(px, w.rect, w.rounding);
            vec2 moving = w.sizeVelocity * step(0.5, n);
            v += n * dot(n, moving) * exp(-max(w.d, 0.0) / 34.0) * dt * 6.0;
        }
    }
    // A landing window heaves the water out; a closing one draws it in.
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        if (e.z > 0.4) break;
        int kind = impulseKinds[k];
        if (kind != LAND && kind != CLOSE && kind != OPEN) continue;
        float d = max(impulseDistance(px, k), 0.0);
        vec4 r = impulseRect(k);
        vec2 n = normalize(px - r.xy - r.zw * 0.5 + 1e-3);
        float pulse = exp(-e.z * 10.0) * e.w;
        float sgn = kind == CLOSE ? -0.6 : (kind == OPEN ? 0.5 : 1.0);
        v += n * sgn * 4800.0 * pulse * exp(-d / 130.0) * dt;
    }
    // The water goes a third of the way the air does, and sloshes back.
    push += v * dt * 0.32;
    push *= 1.0 - dt / 1.5;
    v /= max(1.0, length(v) / 1600.0);
    push /= max(1.0, length(push) / 24.0);
    return vec4(v, push);
}

// The field at px, its quarter-res texels smoothed into each other.
vec4 fieldSmooth(vec2 px) {
    if (fieldSize.x <= 0.0) return vec4(0.0);
    return 0.25 * (fieldOffset(px, vec2(0.6, 0.6)) + fieldOffset(px, vec2(-0.6, 0.6))
                 + fieldOffset(px, vec2(0.6, -0.6)) + fieldOffset(px, vec2(-0.6, -0.6)));
}

// What kind of place q is, from the print read broad: x sea (Prussian blue,
// or white foam low down), y sky (warm parchment), z still (the grey hollow
// and the mountain in it); and the way the waves run there, a unit vector
// facing right.
vec3 place(vec2 q, out vec2 flow) {
    float lod = broad(80.0);
    vec3 b = printLod(q, lod);
    vec3 wide = printLod(q, lod + 1.5);
    float y = dot(b, LUMA);
    float wsat = max(wide.r, max(wide.g, wide.b)) - min(wide.r, min(wide.g, wide.b));
    float low = smoothstep(0.42, 0.7, q.y / resolution.y);
    float blue = smoothstep(-0.04, 0.08, b.b - b.r);
    float foam = smoothstep(0.6, 0.8, y) * low;
    float still = (1.0 - smoothstep(0.04, 0.1, wsat)) * (1.0 - smoothstep(0.45, 0.62, dot(wide, LUMA)));
    float sea = max(blue, foam) * (1.0 - still);
    float sky = smoothstep(0.05, 0.14, b.r - b.b) * (1.0 - sea);

    // Along the edges, from the slope of the print's light read broader
    // still, signed to face right; where the edges stand upright the sea's
    // own swell (east, a little up) takes over, so the sign never flips.
    const float H = 140.0;
    float lw = broad(220.0);
    vec3 c0 = printLod(q - vec2(H, 0.0), lw), c1 = printLod(q + vec2(H, 0.0), lw);
    vec3 c2 = printLod(q - vec2(0.0, H), lw), c3 = printLod(q + vec2(0.0, H), lw);
    vec2 g = vec2(dot(c1 - c0, LUMA), dot(c3 - c2, LUMA));
    vec2 T = normalize(vec2(-g.y, g.x) + vec2(1e-6, 0.0));
    T *= T.x < 0.0 ? -1.0 : 1.0;
    float lean = smoothstep(0.3, 0.7, T.x) * smoothstep(0.02, 0.1, length(g));
    flow = normalize(mix(vec2(0.94, -0.34), T, lean));
    return vec3(sea, sky, still);
}

// The orbital swell at q: each patch of sea turns a slow circle 1 to 5 px
// wide along its flow, the swells rolling east every 10 s, gathering in sets.
vec2 swellAt(vec2 q, vec2 flow, out float phase) {
    vec2 N = vec2(-flow.y, flow.x);
    float set = noise(q * 0.0017 + orbit(60.0, 0.7));
    phase = dot(q, flow) * (TAU / 420.0) + dot(q, N) * (TAU / 1900.0) - cycle(10.0) * TAU + noise(q * 0.0022) * 4.0;
    float a = 1.0 + 3.6 * set * set;
    float chop = sin(dot(q, vec2(0.021, 0.013)) - cycle(6.0) * TAU * 2.0 + set * 5.0);
    return a * (flow * cos(phase) + N * 0.55 * sin(phase)) + flow * 0.6 * chop;
}

// What happened lately, answered at px: light, the tidal swell it sends
// (how far it bends the water, and the glint along its front).
vec3 answers(vec2 px, out vec2 heave, out float front) {
    vec3 light = vec3(0.0);
    heave = vec2(0.0);
    front = 0.0;
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        int kind = impulseKinds[k];
        float age = e.z;
        if (age > 2.6) break;
        if (kind == CLOSE) {
            if (age < 1.4) light += IVORY * glowLine(closingFront(px, e), 1.5) * 0.35 * swell(age, 0.1, 1.2);
            continue;
        }
        float d = impulseDistance(px, k);
        if (d < 0.0) continue;
        if (kind == LAND) {
            // A ring of swell rolling out at 520 px a second, widening.
            float x = (d - age * 520.0) / (60.0 + age * 70.0);
            float fade = (1.0 - smoothstep(0.5, 2.6, age)) * e.w;
            vec4 r = impulseRect(k);
            vec2 n = normalize(px - r.xy - r.zw * 0.5 + 1e-3);
            heave += n * (-2.0 * x * exp(-x * x)) * 9.0 * fade;
            front += exp(-x * x) * fade;
        } else if (age > 1.4) {
            continue;
        } else if (kind == OPEN) {
            light += LEAF * glowLine(openingFront(d, min(age, 0.7)), 1.5) * 0.5 * swell(age, 0.1, 0.7);
        } else if (kind == FOCUS) {
            light += LEAF * 0.4 * focusWarmth(d, e);
        }
    }
    return light;
}

// Spray off the crests: motes 1 to 2 px across in 26 px cells, each lifting
// from a cell that sits on a bright crest and drifting off down and east over
// its 6 s life, two staggered layers so some are always being born.
float spray(vec2 q) {
    float sum = 0.0;
    for (int l = 0; l < 2; l++) {
        float u = fract(cycle(6.0) + 0.5 * float(l));
        vec2 drift = vec2(34.0, 16.0) * u * 6.0;
        vec2 p = q - drift - vec2(float(l) * 13.0, float(l) * 7.0);
        vec2 cell = floor(p / 26.0);
        float seed = hash(cell + float(l) * 17.0);
        if (seed < 0.7) continue;
        vec2 at = (cell + 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7))) * 26.0;
        vec2 born = at + vec2(float(l) * 13.0, float(l) * 7.0);
        vec3 there = printLod(born, broad(6.0)), round_ = printLod(born, broad(24.0));
        float crest = smoothstep(0.55, 0.78, dot(there, LUMA)) * smoothstep(-0.07, 0.0, round_.b - round_.r);
        vec2 wobble = vec2(sin(u * TAU * 1.5 + seed * 30.0), cos(u * TAU + seed * 20.0)) * 4.0;
        float r = 0.6 + 0.9 * fract(seed * 13.7);
        float dot_ = 1.0 - smoothstep(r - 0.5, r + 0.6, length(p - at - wobble));
        sum += dot_ * crest * sin(u * 3.14159) * (0.55 + 0.45 * fract(seed * 5.3));
    }
    return sum;
}

// The print brought alive at px with nothing in front of it, and how much
// its water has been stirred.
vec3 living(vec2 px, vec2 dx, vec2 dy, float calm, vec2 heave, float front, out float stirred) {
    vec4 f = fieldSmooth(px);
    stirred = smoothstep(1.0, 12.0, length(f.ba)) + smoothstep(60.0, 700.0, length(f.rg));
    vec2 q0 = inset(px);

    vec2 flow;
    vec3 kind = place(q0, flow);
    float wet = kind.x;
    // The water takes the whole push, the air above a fifth, the still
    // hollow and mountain almost none.
    vec2 pushed = f.ba * mix(mix(0.2, 1.0, wet), 0.05, kind.z) + heave * wet;

    // Frosted, or still under the glass, it is the plain print, pushed.
    if (spread > 0.0) {
        float lod = log2(max(spread * max(wallpaperSize.x / resolution.x, wallpaperSize.y / resolution.y), 1.0));
        return printLod(q0 - pushed, lod);
    }
    if (calm <= 0.0) return printAt(q0 - pushed, dx, dy);

    float phase;
    vec2 roll = swellAt(q0, flow, phase) * wet;
    vec2 drift = kind.y * vec2(3.0 * sin(cycle(60.0) * TAU + q0.y * 0.003) + 1.2 * (noise(q0 * 0.004 + orbit(30.0, 0.5)) - 0.5),
                               0.8 * sin(cycle(20.0) * TAU + q0.x * 0.002));
    vec2 q = q0 + (roll + drift) * calm - pushed;

    // The print itself, crisp, only moved.
    vec3 col = printAt(q, dx, dy);
    float l0 = dot(col, LUMA);

    // The swell's light: faces turning toward the sky a touch brighter.
    col *= 1.0 + 0.035 * wet * sin(phase) * calm;

    // Foam: the white of the print on the sea.
    float foam = smoothstep(0.6, 0.85, l0) * wet;
    // A quiet paper-gold sheen gliding east over the foam every 20 s.
    float band = 0.5 + 0.5 * sin(dot(q0, vec2(0.0042, 0.0016)) - cycle(20.0) * TAU + noise(q0 * 0.003) * 2.5);
    band = band * band * band * band;
    float gold = foam * (band * 0.8 + 1.6 * front + 1.2 * stirred) * calm;
    col *= 1.0 + vec3(0.07, 0.035, -0.07) * gold;

    // The washi's fibre in the sky, a slow light crossing it.
    if (kind.y > 0.01) {
        float fibre = noise(q * vec2(0.018, 0.22)) * 0.6 + noise(q * vec2(0.05, 0.6) + 4.0) * 0.4;
        float sweep = 0.5 + 0.5 * sin(dot(q0, vec2(0.0024, 0.0011)) - cycle(30.0) * TAU);
        col *= 1.0 + kind.y * calm * (fibre - 0.5) * (0.018 + 0.03 * sweep * sweep);
    }

    // Spray lifting off the crests, more of it where the water is stirred.
    float s = spray(q0) * calm * (1.0 - kind.z * 0.7);
    col = mix(col, SPRAY, clamp(s * (0.55 + 0.6 * stirred + 0.6 * front), 0.0, 0.9));

    // Gold leaf shed off a moving window, flecks a pixel or two wide.
    if (stirred > 0.02) {
        vec2 c = floor(px / 7.0);
        float h = hash(c + floor(time * 8.0) * 0.013);
        vec2 at = (c + 0.15 + 0.7 * vec2(hash(c + 5.3), hash(c + 9.1))) * 7.0;
        float fleck = step(0.9, h) * (1.0 - smoothstep(0.5, 1.4, length(px - at)));
        col = mix(col, mix(LEAF, IVORY, foam), clamp(fleck * stirred * (0.4 + 0.6 * wet), 0.0, 0.8) * calm);
    }
    return col;
}

vec4 backdrop(vec2 px) {
    // How much of the print a screen pixel covers, taken before any branch.
    vec2 dx = dFdx(inset(px)), dy = dFdy(inset(px));
    Seen seen = UNSEEN;
    float shadow = 0.0, focusRounding = 0.0;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        see(seen, w);
        shadow = max(shadow, windowShadow(px, w, vec2(0.35, 1.0), 12.0 + 22.0 * w.lift, 20.0 + 26.0 * w.lift));
        if (w.i == focusedIndex) focusRounding = w.rounding;
    }
    float inside = 1.0 - smoothstep(-1.0, 1.0, seen.nearest);
    float calm = 1.0 - inside;

    vec2 heave;
    float front;
    vec3 light = answers(px, heave, front);
    float stirred;
    vec3 col = living(px, dx, dy, calm, heave, front, stirred);

    if (focusAlpha > 0.0) {
        float fd = rectDistance(px, focused, focusRounding);
        float flare = focusedIndex >= 0 ? windowFlare(focusedIndex, 0.6) : 0.0;
        light += mix(IVORY, LEAF, 0.5) * exp(-max(fd, 0.0) / 22.0) * step(0.0, fd) * (0.1 + 0.3 * flare + 0.1 * voice) * focusAlpha;
    }
    float below;
    if (reserved.x > 0.5 && atBar(px, below)) {
        // Read the paper at the scale of the bar so the print's lettering
        // stays out of the workspace numbers. Keep the exposed print sharp.
        if (below < 0.0 && spread == 0.0 && hasPrint())
            col = mix(printLod(inset(px), broad(reserved.x)), col, smoothstep(-4.0, 0.0, below));
        light += IVORY * glowLine(abs(below), 1.0, vec2(0.15, 4.0)) * 0.05;
    }
    if (seen.over >= 0) {
        Window o = window(px, seen.over);
        light += IVORY * 0.035 * glassStreak(px, o.rect) * o.alpha;
    }

    // Sumi-indigo shadows, and the print's edges a little dimmer.
    vec2 v = px / resolution - 0.5;
    col *= mix(vec3(1.0), SUMI, shadow * 0.85) * (1.0 - 0.22 * dot(v, v));
    col += (1.0 - col) * (1.0 - exp(-light * mix(1.0, 0.6, inside)));
    return vec4(mix(col, underGlass(col), spread > 0.0 ? 1.0 : inside), 1.0);
}

// Each window's edge: a shoji's frame of lacquered glass. The print bends
// dark indigo through its thin side, and a calm paper-gold hairline runs the
// focused one's edge; the others keep a faint indigo line.
vec4 frame(vec2 px, Window w) {
    float d = edgeDistance(w);
    if (d < -2.0 || d > 24.0) return vec4(0.0);
    bool focus = w.i == focusedIndex;
    vec2 n = edgeNormal(px, w.rect, w.rounding);
    float facing = dot(n, normalize(vec2(-0.3, -1.0)));
    vec3 behind = d < 6.0 ? worldAt(px - n * 7.0).rgb : vec3(0.0);
    float side = glassSide(d, 4.0);
    vec3 lacquer = mix(behind, behind * vec3(0.55, 0.62, 0.85), 0.6) * 0.8;
    vec3 tint = focus ? mix(IVORY, LEAF, 0.35) : mix(INDIGO, IVORY, 0.3);
    float rim = (1.0 - smoothstep(0.3, 1.1, abs(d - 0.5))) * (focus ? 0.9 : 0.45);
    float bevel = (1.0 - smoothstep(0.0, 1.4, abs(d + 0.8))) * max(facing, 0.0);
    float glow = focus ? 0.12 * exp(-max(d, 0.0) / 6.0) * step(0.0, d) : 0.0;
    vec3 col = lacquer * side + tint * rim + IVORY * bevel * 0.25 + LEAF * glow;
    float a = clamp(max(max(side * 0.85, rim), bevel * 0.25), 0.0, 1.0);
    return vec4(col, a);
}
