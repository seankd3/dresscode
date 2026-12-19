// scale 1/8
#include <cinema/motion>
vec4 sparks(vec2 px) {
    float light = particles(px - vec2(0.0, 80.0 * cycle(4.0)), 80.0, 5.0);
    return vec4(light + eventWave(px, LAND, 150.0, 14.0), 0.0, 0.0, 1.0);
}
