// scale 1/16
vec4 wakes(vec2 px) {
    vec2 past = advect(px, vec2(28.0, -42.0));
    return trail(wakesAt(past), sparksAt(px), 0.35);
}
