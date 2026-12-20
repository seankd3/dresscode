// omarchy-cinema contract 19
// Everforest: tree tops in the mist. A spruce-dark mountainside climbs from
// the lower left into the cloud at the upper right, a hill and a far ridge
// beyond it across a valley of slate-sage fog, under a low overcast lit from
// the upper left. The air is one rule: every slope sits behind all the fog of
// the nearer ones, so a nearer tree is always darker and crisper than what
// stands behind it, and the far slopes fade into the mist. The trees are
// spruces and firs of every height, leaning a little, their boughs in ragged
// drooping tiers, larger row by row as the mountainside comes nearer, with
// dark pockets of shade between their crowns. Fog pools in the valleys, lingers
// in the ravines, clings to the crest in wisps and drifts and rises all hour.
// The air is a real field (stepField()): a window moving through it drags
// the mist aside, sheds curling eddies off its trailing corners and leaves a
// clearing where the dark pines show through; a window landing sends a slow
// wave of mist rolling out across the slopes and wakes a few warm motes.
// Windows are panes of slate-moss glass, casting soft misty shadows down and
// to the right from the light upper left.

// Linear light, the palette decoded.
const vec3 PITCH  = vec3(0.0130, 0.0168, 0.0194); // #1e2326
const vec3 SLATE  = vec3(0.0343, 0.0497, 0.0578); // #343f44
const vec3 STONE  = vec3(0.0630, 0.0844, 0.0976); // #475258
const vec3 SKY    = vec3(0.2346, 0.2874, 0.2502); // #859289
const vec3 SAGE   = vec3(0.3864, 0.5271, 0.2159); // #a7c080
const vec3 GOLD   = vec3(0.7084, 0.5029, 0.2122); // #dbbc7f
const vec3 PARCH  = vec3(0.6514, 0.5647, 0.4020); // #d3c6aa
const vec3 LUMA   = vec3(0.2126, 0.7152, 0.0722);

// The light stands upper left; shadows fall along FALL.
const vec2 FALL = vec2(0.6247, 0.7809);

float unit() {
    return resolution.y / 1080.0;
}

const float KNEE = 0.05, CEILING = 0.20;
vec3 underGlass(vec3 col) {
    float l = dot(col, LUMA), over = max(l - KNEE, 0.0);
    float held = l - over + (CEILING - KNEE) * (1.0 - exp(-over / (CEILING - KNEE)));
    return col * held / max(l, 1e-4);
}

vec3 encode(vec3 c) {
    return pow(max(c, 0.0), vec3(1.0 / 2.2));
}

// Value noise repeating every `period` cells.
float tileNoise(vec2 p, vec2 period) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    vec2 a = mod(i, period), b = mod(i + 1.0, period);
    return mix(mix(hash(a), hash(vec2(b.x, a.y)), u.x), mix(hash(vec2(a.x, b.y)), hash(b), u.x), u.y);
}

// Fractal noise blown along `wind` (cells a second). Each octave repeats
// every `period` cells of the first, and the wind carries it a whole number
// of periods an hour, so it meets itself when the hour wraps.
float flow(vec2 p, vec2 wind, vec2 period, int octaves) {
    p -= wind * time;
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) {
        if (i == octaves) break;
        s += a * tileNoise(p, period);
        p = p * 2.0 + 7.3;
        period *= 2.0;
        a *= 0.5;
    }
    return s * 0.9375 / (1.0 - 2.0 * a);
}

// ---------------------------------------------------------------- the air

// The air at a quarter of the screen's pixels:
//   rg = the mist's velocity (px a second), b = how far it is parted (a
//   clearing), a = pale mist a moving pane has peeled off its sides, carried
//   and wound up by the air.
vec4 stepField(vec2 px) {
    float u1 = unit();
    vec2 cell = resolution / fieldSize;
    vec2 back = -fieldAt(px).rg * dt / cell;
    // The air carries itself and its mist; a clearing drifts more slowly, as
    // the mist round it closes in, so a pane leaves its clearing behind.
    vec4 c = fieldOffset(px, back);
    c.b = fieldOffset(px, back * 0.4).b;
    vec4 n4 = fieldOffset(px, vec2(-1.0, 0.0)) + fieldOffset(px, vec2(1.0, 0.0))
            + fieldOffset(px, vec2(0.0, -1.0)) + fieldOffset(px, vec2(0.0, 1.0));
    c = mix(c, n4 * 0.25, vec4(0.14, 0.14, 0.08, 0.05));
    vec2 v = c.rg * exp(-dt * 1.0);
    float clear = c.b * exp(-dt / 2.8);
    float wisp = c.a * exp(-dt / 1.8);

    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        float e = edgeDistance(w);
        float speed = length(w.velocity), grow = length(w.sizeVelocity);
        if (speed + grow < 8.0 || e > 160.0 * u1) continue;
        vec2 n = edgeNormal(px, w.rect, w.rounding);
        float reach = 24.0 * u1 + speed * dt * 2.0;
        float near = exp(-max(e, 0.0) / reach) * w.alpha;
        // The pane carries the air under it and shoulders it aside at its
        // edges, the right and bottom ones too as it grows.
        float grown = max(n.x, 0.0) * w.sizeVelocity.x + max(n.y, 0.0) * w.sizeVelocity.y;
        float push = dot(n, w.velocity) + grown;
        vec2 carry = e < 0.0 ? w.velocity : n * max(push, 0.0) * 0.9 + w.velocity * 0.2;
        v = mix(v, carry, min(near * dt * 12.0, 1.0));
        // The clearing: deepest under the pane and easing out past its edge,
        // so it never draws the pane's outline.
        float body = smoothstep(reach, -2.5 * reach, e) * w.alpha;
        clear = max(clear, body * min((speed + grow) / 600.0, 1.0));
        // Pale mist peels off the sides it slides along and off growing edges.
        float sideways = speed > 1.0 ? 1.0 - abs(dot(n, w.velocity / speed)) : 0.0;
        float sheet = exp(-abs(e - 8.0 * u1) / (9.0 * u1)) * w.alpha;
        wisp = max(wisp, sheet * min(speed / 700.0 * sideways + max(grown, 0.0) / 400.0, 1.0) * 0.75);
        // Eddies shed in turn off the trailing corners, each turning so its
        // inner side follows the pane, and wound up for as long as the
        // corner takes to sweep past, so they spin alike at any speed.
        if (speed > 40.0) {
            vec2 dir = w.velocity / speed, side = vec2(-dir.y, dir.x);
            vec2 half_ = w.rect.zw * 0.5, mid = w.rect.xy + half_;
            float along = dot(half_, abs(dir)), across = dot(half_, abs(side));
            float r = 56.0 * u1;
            for (int s = -1; s <= 1; s += 2) {
                vec2 q = px - (mid - dir * (along + 16.0 * u1) + side * float(s) * (across + 8.0 * u1));
                float turn = fract(cycle(0.25) + (s > 0 ? 0.5 : 0.0));
                float shed = smoothstep(0.0, 0.1, turn) * (1.0 - smoothstep(0.3, 0.45, turn));
                float k = exp(-dot(q, q) / (r * r)) * w.alpha * shed;
                v += float(s) * vec2(-q.y, q.x) / r * k * min(speed, 1400.0) * dt * 1100.0 * u1 / r;
            }
        }
    }

    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        if (e.z > 0.15) break;
        int kind = impulseKinds[k];
        float d = max(impulseDistance(px, k), 0.0);
        vec4 r = impulseRect(k);
        vec2 out_ = px - (r.xy + r.zw * 0.5);
        out_ /= max(length(out_), 1.0);
        float fade = 1.0 - e.z / 0.15;
        if (kind == LAND) {
            float x = exp(-d / (80.0 * u1)) * fade * e.w;
            v += out_ * x * dt * 5200.0;
            clear = max(clear, x * 0.6);
        } else if (kind == OPEN) {
            v += out_ * exp(-d / (40.0 * u1)) * fade * dt * 2000.0;
        } else if (kind == CLOSE) {
            v -= out_ * exp(-length(px - e.xy) / (160.0 * u1)) * fade * dt * 1600.0;
        }
    }

    v *= min(1.0, 1400.0 / max(length(v), 1e-3));
    return vec4(v, clamp(clear, 0.0, 1.0), clamp(wisp, 0.0, 1.0));
}

// The air as the world feels it: the field smoothed over a 2x2 of its
// texels, so no cell of it ever shows.
vec4 air(vec2 px) {
    return 0.25 * (fieldOffset(px, vec2(-0.6, -0.6)) + fieldOffset(px, vec2(0.6, -0.6))
                 + fieldOffset(px, vec2(-0.6, 0.6)) + fieldOffset(px, vec2(0.6, 0.6)));
}

// ---------------------------------------------------------------- the slopes

// Three slopes, back to front: where each one's ground meets the sky, in
// screen heights from the top, along x from 0 to 1. A far ridge deep in the
// cloud, a hill on the left beyond the valley, and the near mountainside that
// climbs from the left edge to the cloud at the upper right.
float ridge(int i, float x) {
    if (i == 0) return 0.40 - 0.05 * exp(-pow((x - 0.22) / 0.16, 2.0)) - 0.10 * smoothstep(0.4, 0.9, x)
        + 0.010 * sin(x * 17.0 + 1.3);
    if (i == 1) return 0.50 - 0.055 * exp(-pow((x - 0.30) / 0.17, 2.0)) - 0.03 * smoothstep(0.45, 0.7, x)
        + 0.010 * sin(x * 23.0 + 4.0) + 0.005 * sin(x * 61.0);
    return 0.605 - 0.045 * smoothstep(0.18, 0.42, x) - 0.31 * smoothstep(0.38, 0.80, x)
        + 0.008 * sin(x * 29.0 + 2.0) + 0.004 * sin(x * 71.0 + 0.5);
}

// How deep each slope stands, 0 nearest, for its parallax; its trees' size
// at the crest (px at 1080 lines), and how fast they grow down the slope as
// it comes nearer (per px below the crest).
const float DEPTH[3] = float[](1.0, 0.7, 0.0);
const float TREE[3] = float[](6.0, 8.5, 11.0);
const float NEARING[3] = float[](0.0, 0.0, 0.0042);
// The clear air between the eye and each slope, as optical depth. Every
// further slope has all the air of the nearer ones and more, so it is always
// paler: a nearer tree is never lighter than what stands behind it.
const float AIR[3] = float[](1.55, 0.60, 0.04);
// The mist lying in the valley behind each slope: how high it climbs above
// the crest (screen heights) and how thick it gets.
const float POOL_RISE[3] = float[](0.0, 0.10, 0.17);
const float POOL[3] = float[](0.0, 1.3, 2.2);

// Four of a tree's own random numbers from one hash.
vec4 hash4(vec2 p) {
    return fract(hash(p) * vec4(1.0, 41.71, 73.37, 117.93));
}

// One conifer: `q` from its apex (y down) and `h` tall, in tree units; `s`
// its own random numbers; its boughs reach at most `reach` to either side. Its signed distance (negative inside), how lit the
// point is, and where in its tier of boughs. It leans a little; a thin
// leader tops it; its boughs hang in tiers, each tier's left and right bough
// its own length, a few torn short, and a fir's tiers barely show.
vec3 conifer(vec2 q, float h, vec4 s, float aa, float reach) {
    if (q.y < -aa) return vec3(length(q), 0.0, 0.0);
    float y = max(q.y, 0.0);
    float x = q.x - (s.z - 0.5) * 0.12 * y;
    float k = y / (h * (0.075 + 0.055 * s.y)) + s.x * 5.3;
    float t = fract(k);
    float bough = hash(vec2(floor(k) + step(0.0, x) * 31.0, s.w * 97.0));
    float fir = step(0.8, s.w);
    float flare = mix((0.2 + 0.8 * bough) * t * t, 0.2 * t, fir) * (bough < 0.1 ? 0.35 : 1.0);
    float leader = 0.3 + 0.7 * smoothstep(0.0, 0.16 * h, y);
    float width = min(y * (0.16 + 0.09 * s.y) * leader * (0.6 + flare), reach) + 0.5 * aa;
    float face = clamp(-x / max(width, 0.01), -1.0, 1.0);
    return vec3(abs(x) - width, 0.45 + 0.15 * face + 0.4 * (1.0 - t) * (1.0 - t), t);
}

// A slope of conifers: rows along its contour half a tree apart, the front
// row's apex on the crest. q is (px across, tree units down the slope from
// the crest); row r's trees are exp(g * r / 2) times the crest's `size`, so
// a slope coming nearer grows its trees row by row and each stays upright.
// The nearest tree's signed distance (tree units), lit side, and how far
// down its crown the point is (1 in the dark between crowns).
vec3 stand(vec2 q, float size, float g, float seed, float aa) {
    float rA = floor(q.y * 2.0 + 2.6);
    float best = FAR, lit = 0.0, deep = 1.0;
    for (int j = 0; j < 4; j++) {
        float r = rA - float(j);
        if (r < 0.0) break;
        float shift = hash(vec2(r, seed)) * 7.0;
        float cellW = r < 2.0 ? 0.62 : 0.9;
        float xr = q.x / (size * exp(g * r * 0.5) * cellW) + shift;
        float c0 = floor(xr);
        float near_ = fract(xr) < 0.5 ? -1.0 : 1.0;
        for (int i = 0; i < 2; i++) {
            float c = c0 + (i == 0 ? 0.0 : near_);
            vec4 s = hash4(vec2(c, r + seed * 13.1));
            // Heights vary widely; gaps in the front row are young trees.
            float tall = (0.8 + 1.8 * pow(s.y, 1.5)) * (r == 0.0 && s.x < 0.12 ? 0.45 : 1.0);
            vec2 at = vec2((xr - c - 0.08 - 0.84 * s.x) * cellW, q.y - r * 0.5 + tall * 0.5 - (s.z - 0.5) * 0.35);
            // A tree is looked for only from its own cell and half of each
            // neighbour, so its boughs reach no further than that.
            vec3 t = conifer(at, tall, s, aa, (0.5 + min(0.08 + 0.84 * s.x, 0.92 - 0.84 * s.x)) * cellW);
            if (t.x < best) {
                best = t.x;
                lit = t.y;
                deep = clamp(at.y / (tall * 1.15), 0.0, 1.0);
            }
        }
        // Trees of a nearer row stand in front: once inside one, stop.
        if (best < -aa) break;
    }
    return vec3(best, lit, deep);
}

// ---------------------------------------------------------------- the mist

vec3 fogInk(vec2 uv) {
    // Backlit from the upper left, pale sage warming toward parchment.
    float glow = exp(-1.6 * length((uv - vec2(0.08, -0.05)) * vec2(0.8, 1.3)));
    return mix(SKY * 0.9, mix(SKY, PARCH, 0.2) * 1.15, glow);
}

// The fog's two fields at p, displaced by the air: long banks lying along the
// slopes, drifting right, and plumes curling down the ravines across them,
// lifting slowly off the trees. Both fold over themselves where the air
// swirls, and a fine grain frays their edges.
vec2 fogFields(vec2 p) {
    vec2 o = orbit(60.0, 0.3);
    vec2 warp = vec2(noise(p * 2.2 + o), noise(p * 2.2 + 5.2 - o)) - 0.5;
    p += warp * 0.32;
    float bank = flow(p * vec2(1.4, 3.2), vec2(80.0, 0.0) / 3600.0, vec2(40.0, 64.0), 2);
    float plume = flow(mat2(0.8, 0.6, -0.6, 0.8) * p * vec2(3.4, 1.9), vec2(32.0, -162.0) / 3600.0, vec2(32.0, 54.0), 3);
    float fray = noise(p * 26.0 - orbit(20.0, 0.6)) - 0.5;
    return 0.47 + (vec2(bank, plume) - 0.47) * 1.45 + fray * vec2(0.10, 0.14);
}

// ---------------------------------------------------------------- the world

vec4 backdrop(vec2 px) {
    float u1 = unit();
    float aa = 0.9 + spread;
    vec2 uv = px / resolution;
    float aspect = resolution.x / resolution.y;

    vec4 a = fieldSize.x > 0.0 ? air(px) : vec4(0.0);

    vec2 sp = vec2(uv.x * aspect, uv.y);
    // The fog moves with the air, and its fine grain frays the edges of a
    // clearing and the mist a pane peels off, so neither is ever smooth.
    vec2 fogP = sp - a.rg * 0.06 / resolution.y;
    float grain = a.b + a.a > 1e-3 || impulseCount > 0
        ? noise(fogP * 16.0 + orbit(30.0, 0.5)) * 0.65 + noise(fogP * 41.0 - orbit(20.0, 0.7)) * 0.35 : 0.5;
    float parted = smoothstep(0.0, 1.0, a.b * (0.7 + 0.6 * grain));
    float peeled = smoothstep(0.12, 0.95, a.a * (0.05 + 1.6 * grain * grain));
    float thin = 1.0 - 0.85 * parted;
    vec3 ink = fogInk(uv);

    // Mist in front of everything: the cloud base resting on the mountain's
    // upper reaches, and wisps clinging to its upper slope, thickest near the
    // crest and gone a third of the screen below it, where the fog need not
    // be drawn at all.
    vec2 lp2 = px - parallax * 0.25;
    float slope = lp2.y / resolution.y - ridge(2, lp2.x / resolution.x);
    vec2 fog = vec2(0.5);
    // Fine streaks combed along the plumes, so no bank is ever a flat veil.
    float streak = 0.5;
    if (slope < 0.32) {
        fog = fogFields(fogP);
        streak = noise(mat2(0.8, 0.6, -0.6, 0.8) * fogP * vec2(26.0, 7.0) + orbit(30.0, 0.5));
    }
    // Fog lingers in the ravines: a diagonal one down the mountain's left
    // shoulder and the high one under the cloud on its right.
    vec2 r1 = mat2(0.8, -0.6, 0.6, 0.8) * (uv - vec2(0.33, 0.56)) / vec2(0.16, 0.06);
    vec2 r2 = (uv - vec2(0.84, 0.34)) / vec2(0.18, 0.07);
    float ravine = max(exp(-dot(r1, r1)), 0.8 * exp(-dot(r2, r2)));
    float f = mix(fog.x, fog.y, 0.6);
    float cloud = smoothstep(0.36, 0.14, uv.y + 0.3 * (fog.x - 0.5) + 0.2 * (fog.y - 0.5));
    float wisp = max(smoothstep(0.48, 0.92, f + 0.22 * exp(-abs(slope) / 0.08) - 1.3 * max(slope, 0.0)),
                     ravine * smoothstep(0.05, 0.6, fog.y + 0.2));
    // `mist` is the optical depth of the fog in front of the slope being
    // drawn: it only grows going back, so every slope sits behind all the
    // fog of the nearer ones.
    float mist = (1.6 * cloud + 1.25 * wisp * wisp * (0.45 + 0.75 * streak)) * thin;

    // The slopes, front to back: the first that covers px is what is seen,
    // the rest are behind it; `through` is how much of the farther world still
    // shows.
    vec3 seen = vec3(0.0);
    float through = 1.0;
    for (int i = 2; i >= 0; i--) {
        float depth = DEPTH[i];
        vec2 lp = px - parallax * (0.25 - 0.22 * depth);
        float ground = ridge(i, lp.x / resolution.x) * resolution.y;
        float size = TREE[i] * u1, k = NEARING[i] / u1;
        float down = lp.y - ground;
        // Tree units down the slope, and the trees' size here.
        float y = k > 0.0 && down > 0.0 ? log(1.0 + k * down) / (k * size) : down / size;
        float here = size * (1.0 + k * max(down, 0.0));
        // The air before this slope: the nearer part of a slope is clearer.
        float air_ = AIR[i] * (1.0 - 0.4 * parted) * (i == 2 ? 0.3 + 4.0 * smoothstep(0.98, 0.2, uv.y) : 1.0) + mist;
        if (y > -3.0) {
            float soft = aa + 0.8 * depth;
            vec3 s = stand(vec2(lp.x, y), size, k * size, float(i) * 1.37 + 0.5, soft / here);
            // Needles fray every edge, at the tree's own scale and finer.
            float needles = noise(lp / (1.2 * u1 + 0.4 * spread) + float(i) * 3.1);
            // (The far slopes, deep in the mist, need neither the coarse fray
            // nor the ground's folds below.)
            float fray = (needles - 0.5) * 1.6 + (i == 2 ? (noise(lp / (0.18 * here)) - 0.5) * 0.11 * here : 0.0);
            float trees = 1.0 - smoothstep(-soft, soft, s.x * here + fray * (1.0 - min(spread, 1.0) * 0.6));
            // Under the crowns the stand is solid: what no crown covers is the
            // shade between trunks.
            float cover = max(trees, smoothstep(0.05, 0.9, y - 0.7 * noise(vec2(lp.x / (here * 0.8), float(i)))));
            if (cover > 0.002) {
                // The ground folds into shallow ravines and spurs.
                float tone = i == 2 ? noise(lp / (0.13 * resolution.y)) : 0.5;
                // Dark crowns, frosted with paler needles on the side facing
                // the bright sky, falling into shadow down each crown and
                // into the dark pockets between them.
                float crown = mix(1.0, s.z, trees);
                float lit = trees * s.y * (1.0 - 0.85 * smoothstep(0.1, 0.9, crown)) * (0.45 + 1.1 * needles);
                vec3 tree = mix(PITCH * 0.85, mix(SLATE, STONE, 0.5 * tone), clamp(lit, 0.0, 1.3)) * vec3(0.92, 1.0, 1.14) * (0.82 + 0.36 * tone);
                vec3 c = mix(tree, ink, 1.0 - exp(-air_));
                seen += through * cover * c;
                through *= 1.0 - cover;
                if (through < 0.01) break;
            }
        }
        // The valley behind this slope: mist pooled in it from just under the
        // crest up to a ragged top, thickest where the banks and plumes meet.
        float h = -down / resolution.y;
        float fv = mix(fog.x, fog.y, 0.3 + 0.15 * float(i));
        float top = POOL_RISE[i] * (0.4 + 1.6 * fv);
        float pool = smoothstep(0.3, 0.68, fv) * exp(-max(h, 0.0) / max(top, 1e-3));
        mist += POOL[i] * pool * (0.65 + 0.5 * streak) * smoothstep(-0.006, 0.03, h) * thin;
    }
    // The sky behind: a low ceiling, brightest upper left, soft cloud turning
    // slowly in it, seen through all the mist in front.
    vec3 col = seen;
    if (through > 0.01) {
        vec3 sky = ink * (1.02 + 0.06 * (1.0 - smoothstep(0.0, 0.5, uv.y)));
        sky *= 0.95 + 0.08 * fog.x;
        sky = mix(sky, ink * 1.03, 1.0 - exp(-mist)) * (1.0 - 0.12 * parted);
        col += through * sky;
    }
    // The mist a pane peeled off, curling in the air behind it.
    col = mix(col, ink * 1.1, peeled * 0.6);

    // Windows: shadows down and to the right, soft in the mist.
    float shade = 0.0, dFocus = FAR;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        Window w = window(px, i);
        if (i == focusedIndex) dFocus = w.d;
        float lift = clamp(w.lift + 0.8 * min(length(w.velocity) / 900.0, 1.0) - 0.4 * w.impact, -0.3, 2.0);
        shade = max(shade, windowShadow(px, w, FALL, (24.0 + 26.0 * lift) * u1, (34.0 + 24.0 * lift) * u1) * 0.55);
        shade = max(shade, 0.2 * w.alpha * exp(-max(w.d, 0.0) / (60.0 * u1)) * smoothstep(-2.0, 3.0, edgeDistance(w)));
    }
    col *= 1.0 - shade;

    // What happened lately.
    vec3 light = vec3(0.0);
    float awake = 0.0;
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        if (e.z > 3.0) break;
        int kind = impulseKinds[k];
        float d = kind == CLOSE ? length(px - e.xy) : max(impulseDistance(px, k), 0.0);
        if (kind == LAND) {
            // A calm swell of mist rolling out over the slopes: a bank of
            // pale air with the thinner air it leaves behind.
            float front = (d + (grain - 0.5) * 90.0 * u1 - 300.0 * u1 * e.z) / (110.0 * u1);
            float x = (exp(-front * front) - 0.45 * exp(-pow(front + 1.3, 2.0))) * swell(e.z, 0.15, 3.0) * e.w;
            col = mix(col, x > 0.0 ? ink * 1.08 : col * 0.8, 0.34 * abs(x));
            awake = max(awake, swell(e.z, 0.3, 3.0) * e.w * exp(-d / (160.0 * u1)));
        } else if (kind == CLOSE) {
            float front = (d - 40.0 * u1 - e.z * 260.0 * u1) / (40.0 * u1);
            col = mix(col, ink, 0.16 * exp(-front * front) * swell(e.z, 0.1, 2.0) * e.w);
        } else if (kind == OPEN) {
            float front = openingFront(d / u1, min(e.z, 0.7)) / 14.0;
            light += mix(SAGE, PARCH, 0.5) * exp(-front * front) * swell(e.z, 0.1, 1.1) * 0.035;
        } else if (kind == FOCUS) {
            light += mix(SAGE, PARCH, 0.3) * focusWarmth(d / u1, e) * 0.04;
        }
    }

    // Warm motes in a clearing, woken by a landing: few, faint, drifting up.
    if (awake > 0.02) {
        vec2 m = px / (34.0 * u1) + vec2(0.0, time * 0.35) + orbit(12.0, 0.6);
        vec2 id = floor(m), f = fract(m) - 0.5;
        float h = hash(id);
        vec2 o = (vec2(h, fract(h * 17.3)) - 0.5) * 0.6;
        float twinkle = 0.6 + 0.4 * sin(TAU * (cycle(4.0) + h));
        float dot_ = exp(-dot(f - o, f - o) * 140.0) * step(0.95, h) * twinkle;
        light += mix(GOLD, SAGE, 0.4) * dot_ * awake * (0.15 + 0.85 * parted) * 0.4;
    }

    if (dFocus > 0.0 && dFocus < 80.0 * u1) {
        float x = 1.0 - dFocus / (80.0 * u1);
        light += SAGE * x * x * x * focusAlpha * (0.03 + 0.03 * voice + 0.06 * windowFlare(focusedIndex, 0.7));
    }
    float below;
    if (atBar(px, below)) {
        // Keep the dark clock above the window shadows in the backlit mist.
        col = mix(col, ink * 1.5, 0.85 * (1.0 - smoothstep(0.0, BAR, below)));
        light += mix(SAGE, PARCH, 0.5) * glowLine(abs(below), 1.1) * 0.05;
    }
    col += light;

    if (spread > 0.0) return vec4(encode(underGlass(col)), 1.0);
    // Fine film grain, a new frame of it 24 times a second.
    uvec2 g = uvec2(ivec2(gl_FragCoord.xy) + int(cycle(60.0) * 1440.0) * ivec2(37, 91)) * uvec2(1597334673u, 3812015801u);
    float film = float((g.x ^ g.y) * 1597334673u) / 4294967295.0 - 0.5;
    return vec4(encode(col) + film * 0.022, 1.0);
}

// ---------------------------------------------------------------- the glass

// A pane of frosted slate-moss glass: its bevel bends the misty slopes
// behind it, a soft parchment-sage catchlight lies along its upper left
// where it faces the light, a cool slate shade on its lower right, and the
// focused pane holds a calm sage aura. A landing breathes along its edge.
vec4 frame(vec2 px, Window w) {
    float u1 = unit();
    float d = edgeDistance(w);
    if (d < -2.0 || d > 30.0 * u1) return vec4(0.0);
    vec2 n = edgeNormal(px, w.rect, w.rounding);
    bool focus = w.i == focusedIndex;
    float width = 8.0 * u1;
    float side = glassSide(d, width);
    float across = clamp(d / width, 0.0, 1.0);
    // Damp matte glass: the world bent through its edge, dulled by a fine
    // bloom of condensation.
    vec3 behind = worldAt(px - n * (4.0 + 8.0 * side) * u1).rgb * (0.92 + 0.12 * noise(px / (1.6 * u1)));

    float key = max(dot(n, -FALL), 0.0), cool = max(dot(n, FALL), 0.0);
    float catchlight = exp(-pow((across - 0.28) / 0.17, 2.0)) * key * key;
    float shadeSide = exp(-pow((across - 0.7) / 0.25, 2.0)) * cool;
    float rim = 1.0 - smoothstep(0.4, 1.5, abs(d - 0.4));
    float impact = clamp(abs(w.impact), 0.0, 1.0);
    float flare = focus ? windowFlare(w.i, 0.7) : 0.0;

    vec3 dSage = vec3(0.655, 0.753, 0.502), dParch = vec3(0.827, 0.776, 0.667);
    vec3 dSlate = vec3(0.278, 0.322, 0.345), dMist = vec3(0.522, 0.573, 0.537);
    vec3 edgeInk = focus ? mix(dSage, dParch, key * 0.6) : mix(dSlate, dMist, key);
    vec3 col = behind * side * (1.08 - 0.25 * shadeSide)
        + mix(dParch, dSage, 0.35) * catchlight * side * (focus ? 0.3 : 0.18);
    col = mix(col, edgeInk * (0.7 + 0.3 * key), rim * (focus ? 0.5 + 0.25 * key : 0.35 + 0.25 * key));
    float a = max(side * 0.85, rim * (focus ? 0.85 : 0.6));

    float out_ = max(d, 0.0);
    float aura = exp(-out_ / (13.0 * u1)) * step(0.0, d)
        * ((focus ? (0.10 + 0.06 * w.lift + 0.18 * flare) * focusAlpha : 0.0) + 0.22 * impact);
    vec3 auraInk = mix(dSage, dParch, 0.25 + 0.4 * impact);
    col += auraInk * aura;
    a = max(a, aura);
    return vec4(col, clamp(a, 0.0, 1.0));
}
