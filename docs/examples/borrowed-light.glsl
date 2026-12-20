// omarchy-cinema contract 19
// Borrowed Light. Copy as frame.glsl. The scene supplies the light.
vec4 frame(vec2 px, Window w) {
    float d = edgeDistance(w);
    if (d < -2.0 || d > 12.0) return vec4(0.0);
    vec2 n = edgeNormal(px, w.rect, w.rounding);
    vec2 edge = px - d * n;
    vec3 light = mix(worldAt(edge + 6.0 * n).rgb, worldAt(edge + 24.0 * n).rgb, 0.4);
    float lift = clamp(w.lift, 0.0, 1.0);
    vec3 silver = mix(light, accent, 0.18 + 0.20 * lift);
    float glint = max(0.0, dot(n, vec2(-0.6, -0.8)));
    vec3 colour = mix(silver, vec3(1.0), glint * (0.12 + 0.24 * lift));
    float line = 1.0 - smoothstep(0.5, 1.9, abs(d - 0.5));
    float alpha = max(line, 0.24 * lift * exp(-abs(d) * 0.38));
    return vec4(colour * alpha, alpha);
}
