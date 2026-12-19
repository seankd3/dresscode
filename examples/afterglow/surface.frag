vec3 surface(vec2 px, Window w, vec3 sky) {
    return mix(sky, background, 0.45 + 0.2 * w.lift);
}
