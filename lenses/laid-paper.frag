// omarchy-cinema contract 19
// A wall in raking light. The print stays put as the sheets slide across it.
// Pale stock flexes at the corners. Charcoal board exposes a pale cut core.
// The key light is 50 degrees above the right, as on the paper's face.
const vec2 SUN = vec2(0.642788, -0.766044);

float cotton() {
    return smoothstep(0.35, 0.75, dot(background, vec3(0.2126, 0.7152, 0.0722)));
}

// The projected distance between a sheet and the wall in logical pixels.
// The leading edge lifts and the trailing edge lags. Follow the sheet's
// centre so resizing works too, without repainting on pointer motion alone.
float standOff(vec2 px, Window w) {
    vec2 travel = w.velocity + 0.5 * w.sizeVelocity;
    float speed = length(travel) + 0.45 * length(w.sizeVelocity);
    float moving = smoothstep(0.0, 1050.0, speed);
    float focus = clamp(w.lift, 0.0, 1.0);
    vec2 size = max(w.rect.zw, vec2(1.0));
    vec2 uv = clamp((px - w.rect.xy) / size, 0.0, 1.0);
    vec2 tip = abs(2.0 * uv - 1.0);
    float curl = tip.x * tip.x * tip.y * tip.y;
    float lead = dot(uv - 0.5, travel) / max(120.0, abs(travel.x) + abs(travel.y));
    float flex = cotton() * (2.0 * curl + 10.0 * moving * lead * focus);
    float rise = 5.0 + 7.0 * focus + moving * mix(9.0, 13.0, cotton());
    return clamp(rise + flex - (7.0 + 8.0 * curl * cotton()) * w.impact, 2.0, 29.0);
}

vec4 backdrop(vec2 px) {
    // A strip of the same stock backs the bar even over the brightest arch.
    // Its bottom edge casts just a little shade on the wall.
    if (spread == 0.0) {
        vec3 wall = wallpaperAt(px);
        float below;
        if (atBar(px, below)) {
            vec3 strip = mix(background, wall, 0.08);
            strip += (hash(floor(px)) - 0.5) * 0.016;
            float contact = 0.12 * exp(-0.42 * max(0.0, below));
            vec3 edge = mix(wall * (1.0 - contact), accent, 0.20 * (1.0 - smoothstep(0.0, 1.0, abs(below))));
            wall = mix(strip, edge, smoothstep(-0.5, 0.5, below));
        }
        return vec4(wall, 1.0);
    }
    // Follow the ray past the raised sheet to the spot it lights on the wall.
    Seen seen = UNSEEN;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) see(seen, window(px, i));
    float height = seen.over < 0 ? 0.0 : standOff(px, window(px, seen.over));
    vec3 light = wallpaperAt(px - SUN * height);
    return vec4(mix(light, background, 0.28), 1.0);
}

// Only a sheet farther down the stack can catch this window's shadow.
// Make the transition soft across a fading or rounded edge.
float receiver(vec2 px, Window w) {
    float covered = 0.0;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) {
        if (i == w.i) continue;
        Window other = window(px, i);
        if (other.depth > w.depth)
            covered = max(covered, other.alpha * (1.0 - smoothstep(-1.0, 1.0, edgeDistance(other))));
    }
    return covered;
}

// Draw the shadow in the window's own pass so it falls across the edge of
// a lower sheet. Its penumbra widens with separation, inside the 48 px band.
vec4 frame(vec2 px, Window w) {
    float d = edgeDistance(w);
    if (d < -2.0) return vec4(0.0);
    float height = standOff(px, w);
    if (d > height * 1.50 + 4.0) return vec4(0.0);
    float below = receiver(px, w);
    float gap = max(1.0, height - 5.0 * below);
    float soft = 2.0 + 0.48 * gap;
    float projected = rectDistance(px + SUN * gap, w.rect, w.rounding);
    float shade = (1.0 - smoothstep(-soft, soft, projected)) * (0.38 - 0.004 * gap);
    shade += 0.18 * exp(-0.30 * max(0.0, d) - 0.10 * gap);
    shade *= (1.0 - 0.30 * below) * smoothstep(0.0, 1.0, d);
    vec4 shadow = vec4(vec3(0.085, 0.052, 0.035) * shade, shade);
    if (d > 4.25) return shadow;

    float facing = dot(edgeNormal(px, w.rect, w.rounding), SUN);
    float thickness = mix(2.8, 1.3, cotton()) * max(-facing, 0.0);
    float edge = smoothstep(-1.35, -0.15, d) * (1.0 - smoothstep(0.55, 1.45, d - thickness));
    vec3 core = mix(vec3(0.72, 0.62, 0.47), vec3(0.86, 0.79, 0.66), cotton());
    vec3 fibre = mix(core, vec3(1.0, 0.97, 0.89), smoothstep(-0.8, 0.8, facing));
    fibre += (hash(floor(px - w.rect.xy)) - 0.5) * 0.036;
    // The active edge must change on the first frame, even without animation.
    vec3 ink = w.i == focusedIndex ? accent : mix(background, accent, 0.16);
    float lip = smoothstep(0.0, 1.45, d);
    vec3 colour = mix(ink, min(fibre, vec3(1.0)), max(lip, 0.23 + 0.20 * facing));
    return mix(shadow, vec4(colour, 1.0), edge);
}
