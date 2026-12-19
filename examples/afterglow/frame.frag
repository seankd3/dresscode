vec4 frame(vec2 px, Window w) {
    float a = stroke(w.d, 1.0) * (0.3 + 0.7 * w.lift);
    return vec4(accent * a, a);
}
