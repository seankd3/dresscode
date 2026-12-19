// omarchy-cinema contract 19
// Drafting Table: a sheet of warm archival vellum, its non-photo-blue grid
// ruled in hairlines inside a double border with ruler ticks and
// registration crosshairs. Every pane is drawn on it as a draftsman would:
// extension lines start a hair off its corners, dimension lines with 45-degree
// architectural ticks run above and left of it with its live size lettered
// in the break, and a chain centre line runs down every gap between two
// panes. A dragged pane leaves a dashed ghost and a vermilion leader;
// opening, closing, landing and focus answer in indigo and vermilion ink.
// The title block in the lower right letters this shader's own text beside
// a vernier that reads your voice, and fades away whenever a pane comes near
// it. Under glass the sheet stays quiet: paper and grid only.

const vec3 VELLUM    = vec3(0.962, 0.950, 0.922);
const vec3 VELLUM_DK = vec3(0.912, 0.893, 0.852);
const vec3 NONPHOTO  = vec3(0.40, 0.60, 0.77);
const vec3 GRAPHITE  = vec3(0.26, 0.29, 0.34);
const vec3 INDIGO    = vec3(0.12, 0.24, 0.54);
const vec3 VERMILION = vec3(0.80, 0.23, 0.14);

// The title block's size, and how far in from the sheet's corner it sits.
const vec2 TB = vec2(320.0, 52.0);
const float TB_IN = 22.0;
// Lettering: the cell one character takes, logical px.
const vec2 CELL = vec2(7.0, 12.0);
// Dimension lines stand this far off a pane's edge.
const float RAIL = 16.0;

// How many logical px one drawn pixel spans: set first by backdrop() and
// frame(), so every line is box-filtered over exactly its pixel, and a line
// drawn for the frost covers each coarse pixel only as much as it covers it.
float F, IF;   // and its inverse

// A line `w` logical px wide, `d` px away.
float line(float d, float w) {
    return clamp((0.5 * (w + F) - abs(d)) * IF, 0.0, min(w * IF, 1.0));
}

// A 45-degree architectural tick through the point q is measured from (y
// down), `reach` px each way.
float tick(vec2 q, float reach) {
    return line(abs(q.x + q.y) * 0.7071, 1.15) * step(abs(q.x - q.y) * 0.7071, reach);
}

// Glyph `code` over uv in a CELL, averaged over four points of the pixel.
float letter(int code, vec2 uv) {
    vec2 o = 0.25 * F / CELL;
    return 0.25 * (glyph(code, uv - o) + glyph(code, uv + o)
                 + glyph(code, uv + vec2(o.x, -o.y)) + glyph(code, uv + vec2(-o.x, o.y)));
}

// The digit of a pane's size `n` lettered centred on a dimension line, at
// `along` px from its middle in reading order and `across` px off it (down
// the letters): its code (32 for none) and the point in its cell.
const int TEN[4] = int[](1, 10, 100, 1000);
int digit(int n, float along, float across, out vec2 uv) {
    int digits = n >= 1000 ? 4 : n >= 100 ? 3 : 2;
    vec2 local = vec2(along + float(digits) * CELL.x * 0.5, across + CELL.y * 0.5);
    uv = fract(local / CELL);
    int c = int(floor(local.x / CELL.x));
    return c < 0 || c >= digits || local.y < 0.0 || local.y >= CELL.y ? 32 : 48 + n / TEN[digits - 1 - c] % 10;
}

// The world as drawn: the frost kept bright, so the glass keeps its text at
// 4.5:1.
vec4 dry(vec3 col) {
    return vec4(spread > 0.0 ? max(col, vec3(0.84, 0.82, 0.78)) : col, 1.0);
}

// Opening, closing, landing and focus, inked.
void answers(vec2 px, inout float indigo, inout float verm) {
    for (int k = impulseCount - 1; k >= 0; k--) {
        vec4 e = impulses[k];
        int kind = impulseKinds[k];
        float age = e.z;
        if (age > 1.8) break;
        if (kind == CLOSE) {
            vec2 q = abs(px - e.xy);
            float front = closingFront(px, e);
            float fade = swell(age, 0.08, 1.3);
            verm += (line(front, 1.2) * 0.75 + line(min(q.x, q.y), 1.0) * step(max(q.x, q.y), 40.0) * 0.45) * fade;
            continue;
        }
        vec4 rect = impulseRect(k);
        float d = rectDistance(px, rect, 4.0);
        if (kind == LAND) {
            float fade = max(1.0 - age * 0.9, 0.0) * e.w;
            fade *= fade;
            verm += line(d - age * 300.0, 1.3) * 0.85 * fade;
            vec2 c = clamp(px, rect.xy, rect.xy + rect.zw);
            if (d > 0.0) verm += tick(px - c, 9.0) * step(length(px - c), 28.0) * 0.9 * fade;
        } else if (kind == OPEN) {
            if (age > 1.0) continue;
            indigo += line(openingFront(d, min(age, 0.7)), 1.2) * 0.75 * swell(age, 0.12, 0.95);
        } else if (kind == FOCUS) {
            float near = max(1.0 - max(d, 0.0) / 40.0, 0.0);
            indigo += near * near * swell(age, 0.2, 0.9) * e.w * 0.35;
        }
    }
}

// The sheet's paper, warmed in the middle by the desk lamp.
vec3 paperAt(vec2 px) {
    vec2 uv = px / resolution - 0.5;
    return mix(VELLUM, VELLUM_DK, min(dot(uv, uv) * 1.15, 1.0));
}

vec4 backdrop(vec2 px) {
    F = max(fwidth(px.x), 1e-3);
    IF = 1.0 / F;

    // The title block in the sheet's lower right, drawn only full size.
    vec4 tb = vec4(resolution - 14.0 - TB_IN - TB, TB);
    vec2 tq = abs(px - tb.xy - TB * 0.5) - TB * 0.5;
    bool atTb = spread == 0.0 && max(tq.x, tq.y) < 3.0;

    // One pass over the panes that reach this point (windowsAt()), counted
    // in order rather than taken from the mask with next(), so every pixel
    // drawn together reads each pane at once: on a small GPU those reads
    // are the loop's cost. Each pane's distance is to its rect, unrounded
    // (its frame covers the corners), pushed away as it fades, as window()
    // does. Under a pane's glass the sheet is bare paper, so a point well
    // inside an opaque pane returns at once. The title block meets every
    // pane, so the whole block fades as one.
    float d1 = FAR, d2 = FAR, clear = FAR;
    int near = -1;
    uint reach = atTb ? ~0u : windowsAt(px);
    for (int i = 0; i < windowCount; i++) {
        if (i < 32 && (reach >> uint(i) & 1u) == 0u) continue;
        vec4 r = windowTexels[3 * i];
        vec2 q = abs(px - r.xy - r.zw * 0.5) - r.zw * 0.5;
        float alpha = windowTexels[3 * i + 1].x;
        float d = max(q.x, q.y);
        d += (1.0 - alpha) * 200.0;
        d2 = max(min(d2, d), min(d1, d2));
        near = d < d1 ? i : near;
        d1 = min(d1, d);
        if (atTb) {
            vec2 g = abs(r.xy + r.zw * 0.5 - tb.xy - TB * 0.5) - (r.zw + TB) * 0.5;
            clear = min(clear, max(g.x, g.y) + (1.0 - alpha) * 200.0);
        }
    }
    float open = clamp(d1 * 0.5 + 0.5, 0.0, 1.0);

    // Ink, as how much of each: graphite, indigo and vermilion.
    vec3 ink = vec3(0.0);

    // The preprinted grid, 20 px squares in 100 px majors, centred on the
    // screen, inside the double border 14 px in below the bar; ruler ticks
    // in the margin, longer every 100 px, and centring marks.
    vec2 g = px - resolution * 0.5;
    vec2 minor = abs(fract(g * 0.05 + 0.5) - 0.5) * 20.0;
    vec2 major = abs(fract(g * 0.01 + 0.5) - 0.5) * 100.0;
    float top = reserved.x + 12.0;
    vec2 sq = abs(px - vec2(resolution.x * 0.5, (top + resolution.y - 14.0) * 0.5)) - vec2(resolution.x * 0.5 - 14.0, (resolution.y - 14.0 - top) * 0.5);
    float dSheet = max(sq.x, sq.y);
    vec2 weight = mix(vec2(0.13), vec2(0.30), step(major, vec2(1.0)));
    float grid = max(line(minor.x, 0.7) * weight.x, line(minor.y, 0.7) * weight.y) * step(dSheet, -1.0);
    float border = max(line(dSheet, 1.3), line(dSheet + 4.0, 0.6) * 0.7);
    if (dSheet > 0.0 && dSheet < 9.0) {
        bool across = sq.y > sq.x;   // the top or bottom margin
        float at = across ? minor.x : minor.y;
        border = max(border, line(at, 0.6) * step(dSheet, (across ? major.x : major.y) < 1.0 ? 7.0 : 3.0) * 0.8);
        border = max(border, line(across ? g.x : g.y, 1.0));
    }
    // Registration crosshairs on the border's corners.
    vec2 corner = abs(sq);
    if (max(corner.x, corner.y) < 12.0) border = max(border, max(line(length(corner) - 6.0, 0.8), line(min(corner.x, corner.y), 0.8)));
    ink.x = border * 0.55;

    // The focused pane's light construction lines along its edges, across
    // the sheet, and a compass arc sweeping slowly round it.
    if (focusAlpha > 0.0) {
        vec2 o = focused.xy - px, e = px - focused.xy - focused.zw;
        vec2 out_ = max(o, e);
        float fade = max(1.0 - max(out_.x, out_.y) / 260.0, 0.0);
        float lines = max(line(min(abs(o.y), abs(e.y)), 0.6) * step(0.0, out_.x),
                          line(min(abs(o.x), abs(e.x)), 0.6) * step(0.0, out_.y));
        ink.x += lines * fade * fade * 0.24 * focusAlpha;
        vec2 fq = px - focused.xy - focused.zw * 0.5;
        float dc = length(fq) - length(focused.zw) * 0.5 - 24.0;
        if (abs(dc) < 2.0) {
            float a = fract(atan(fq.y, fq.x) / TAU + cycle(60.0));
            float arc = step(0.04, a) * step(a, 0.2) + step(0.54, a) * step(a, 0.7);
            ink.y += line(dc, 0.75) * step(fract(a * 240.0), 0.6) * arc * 0.35 * focusAlpha;
        }
    }

    // The chain centre line down every gap between two panes.
    if (d2 < 64.0 && d1 > 0.0) {
        float u = mod(px.x + px.y, 26.0);
        ink.x += line((d2 - d1) * 0.5, 0.75) * (step(u, 15.0) + step(19.0, u) * step(u, 22.0)) * 0.42;
    }

    // Lettering, drawn once below: a character, the point in its cell, and
    // how much of it goes to graphite and to indigo.
    int code = 32;
    vec2 cuv = vec2(0.0), textTo = vec2(0.0);

    // The nearest pane: its soft shadow on the sheet, its extension lines a
    // hair off it, and dimension lines above and left, ticked at the
    // extension lines, its size lettered in a break in the middle.
    float shadow = 0.0;
    if (d1 < 48.0) {
        Window w = window(px, near);
        shadow = windowShadow(px, w, vec2(0.45, 0.85), 8.0 + 12.0 * w.lift, 16.0 + 16.0 * w.lift);
        vec4 r = w.rect;
        vec2 o = r.xy - px, e = px - r.xy - r.zw;   // > 0 past each edge
        float lines = max(max(line(o.x, 0.75), line(e.x, 0.75)) * step(2.0, o.y) * step(o.y, RAIL + 6.0),
                          max(line(o.y, 0.75), line(e.y, 0.75)) * step(2.0, o.x) * step(o.x, RAIL + 6.0));
        float ax = px.x - r.x - r.z * 0.5, ay = px.y - r.y - r.w * 0.5;
        float hy = RAIL - o.y, vx = RAIL - o.x;   // y down off the top rail, x right off the left
        if (abs(hy) < 8.0 && abs(ax) < r.z * 0.5 + 8.0) {
            lines = max(lines, line(hy, 0.75) * step(abs(ax), r.z * 0.5) * step(18.0, abs(ax)));
            lines = max(lines, tick(vec2(px.x - r.x, hy), 5.0) + tick(vec2(e.x, hy), 5.0));
            if (abs(ax) < 18.0) code = digit(int(r.z + 0.5), ax, hy, cuv);
        }
        if (abs(vx) < 8.0 && abs(ay) < r.w * 0.5 + 8.0) {
            lines = max(lines, line(vx, 0.75) * step(abs(ay), r.w * 0.5) * step(18.0, abs(ay)));
            lines = max(lines, tick(vec2(vx, px.y - r.y), 5.0) + tick(vec2(vx, e.y), 5.0));
            if (abs(ay) < 18.0) code = digit(int(r.w + 0.5), -ay, vx, cuv);
        }
        textTo = w.alpha * (w.i == focusedIndex ? vec2(0.0, 0.9) : vec2(0.75, 0.0));
        ink.xy += lines * textTo;
    }

    // The title block: a double rule, the vernier reading your voice, and
    // two lines of this shader's own text.
    if (atTb) {
        float show = smoothstep(10.0, 44.0, clear);
        float edge = max(tq.x, tq.y);
        vec2 l = px - tb.xy;
        float rule = max(max(line(edge, 1.3), line(edge + 3.0, 0.6) * 0.7), line(l.x - 64.0, 0.75) * step(edge, 0.0));
        float level = 0.0;
        if (l.x > 9.0 && l.x < 55.0 && l.y > 14.0 && l.y < 38.0) {
            float k = (l.x - 10.0) / 4.4;   // a tick every 4.4 px, long every fifth
            float tall = mod(floor(k + 0.5), 5.0) < 0.5 ? 9.0 : 5.0;
            rule = max(rule, line(l.y - 33.0, 0.75) * step(0.0, k) * step(k, 10.0));
            rule = max(rule, line((fract(k + 0.5) - 0.5) * 4.4, 0.6) * step(33.0 - tall, l.y) * step(l.y, 33.0) * step(-0.5, k) * step(k, 10.5));
            float fill = max(voice, 0.06 + 0.03 * sin(cycle(6.0) * TAU));
            level = step(k, fill * 10.0) * step(0.0, k) * step(abs(l.y - 21.0), 3.5);
        }
        vec2 t = l - vec2(74.0, 12.0);
        float row = floor(t.y / 16.0);
        if (show > 0.0 && feedCount > 0 && t.x >= 0.0 && row >= 0.0 && row < 2.0) {
            cuv = vec2(fract(t.x / CELL.x), (t.y - row * 16.0) / CELL.y);
            int col = int(t.x / CELL.x);
            code = col < 33 && cuv.y < 1.0 ? feedChar((1 - int(row)) * 33 + 32 - col) : 32;
            textTo = vec2(0.0, 0.95 * show);
        }
        ink.xz += vec2(rule, level) * 0.75 * show;
    }
    if (code > 32) ink.xy += letter(code, cuv) * textTo;

    // A dragged pane (the focused one): a dashed ghost where it was and a
    // vermilion leader from its old corner.
    vec2 v = focusVelocity();
    if (dot(v, v) > 1225.0) {
        Window w = window(px, focusedIndex);
        float s = wakeStrength(w, 1200.0);
        vec4 prev = ago(w, 0.14);
        float dPrev = rectDistance(px, prev, w.rounding);
        if (abs(dPrev) < 2.0) ink.y += line(dPrev, 0.9) * step(fract(around(px, prev) * (prev.z + prev.w) / 7.0), 0.55) * 0.65 * s;
        ink.z += line(segment(px, prev.xy, w.rect.xy), 1.1) * 0.65 * s;
    }
    if (impulseCount > 0) answers(px, ink.y, ink.z);

    // The paper with its tooth, in the panes' shadows, the grid, then the
    // inks over it, all held back where the glass begins.
    vec3 paper = paperAt(px);
    if (spread == 0.0) paper += (hash(floor(px * 1.5)) - 0.5) * 0.012;
    vec3 col = paper * (1.0 - shadow * open * vec3(0.04, 0.044, 0.052));
    col = mix(col, NONPHOTO, min(grid, 0.5) * open);
    ink = min(ink, vec3(0.75, 0.9, 0.9)) * open;
    col = mix(col, GRAPHITE, ink.x);
    col = mix(col, INDIGO, ink.y);
    col = mix(col, VERMILION, ink.z);

    // An indigo rule along the bar's lower edge.
    float below;
    if (atBar(px, below)) col = mix(col, INDIGO, line(below, 1.0) * 0.5);
    return dry(col);
}

// A hairline rim in ink and L-shaped crop marks off each corner.
vec4 frame(vec2 px, Window w) {
    F = max(fwidth(px.x), 1e-3);
    IF = 1.0 / F;
    float d = edgeDistance(w);
    if (d < -2.0 || d > 12.0) return vec4(0.0);
    bool focus = w.i == focusedIndex;
    vec2 rel = px - w.rect.xy;
    vec2 corner = min(rel, w.rect.zw - rel);
    float rim = line(d - 0.5, 1.0) * (focus ? 0.9 : 0.5);
    float crop = line(d - 6.0, 0.9) * step(0.0, d) * step(max(corner.x, corner.y), 16.0) * (focus ? 0.9 : 0.4);
    float flare = focus ? windowFlare(w.i, 0.8) : 0.0;
    vec3 ink = focus ? mix(INDIGO, VERMILION, min(flare * 0.9, 1.0)) : GRAPHITE;
    // Pick out the closest registration mark in red as the pen approaches.
    if (cursor.xy != vec2(0.0) && max(corner.x, corner.y) < 16.0) {
        vec2 at = w.rect.xy + step(w.rect.zw * 0.5, rel) * w.rect.zw;
        float mark = 1.0 - smoothstep(12.0, 76.0, distance(cursor.xy, at));
        ink = mix(ink, VERMILION, mark);
        crop = max(crop, line(d - 6.0, 1.5) * mark);
    }
    float a = max(rim, crop);
    return vec4(ink * a, a);
}
