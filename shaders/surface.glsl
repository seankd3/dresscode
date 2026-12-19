vec4 backdrop(vec2 px) {
    vec4 base = cinemaWorld(px);
    Seen seen = UNSEEN;
    uint left = windowsAt(px);
    for (int i = -1; next(left, i);) see(seen, window(px, i));
    if (seen.over >= 0) {
        Window w = window(px, seen.over);
        base.rgb = mix(base.rgb, surface(px, w, base.rgb), w.alpha);
    }
    return base;
}
