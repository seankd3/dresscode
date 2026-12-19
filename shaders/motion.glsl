// Velocities in logical pixels per second. Integrate at the field's fixed dt.
vec2 spring(vec2 error, vec2 velocity, float rate, float damping) {
    return velocity + (rate * rate * error - 2.0 * damping * rate * velocity) * dt;
}
vec2 advect(vec2 px, vec2 velocity) { return px - velocity * dt; }
vec4 trail(vec4 old, vec4 fresh, float halfLife) {
    return max(fresh, old * exp2(-dt / max(halfLife, 0.0001)));
}
float eventWave(vec2 px, int kind, float speed, float width) {
    float wave = 0.0;
    for (int i = 0; i < impulseCount; ++i) {
        if (impulseKinds[i] != kind) continue;
        vec4 e = impulses[i];
        float d = (distance(px, e.xy) - e.z * speed) / max(width, 0.01);
        wave += e.w * exp(-d*d - 3.0*e.z);
    }
    return wave;
}
