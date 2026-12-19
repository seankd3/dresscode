// omarchy-cinema contract 19
// Afterglow. Falling motes leave a wake in the glass.
#include <cinema/paint>
vec4 backdrop(vec2 px) {
    float fog = fbm(px / 230.0 + orbit(20.0, 0.15));
    float ramp = fog * 3.0;
    vec3 pigment = mix(inkTexture(vec2(floor(ramp) / 4.0, 0.5)).rgb,
                       inkTexture(vec2(ceil(ramp) / 4.0, 0.5)).rgb, fract(ramp));
    vec3 sky = mix(background, pigment, 0.23 * fog);
    return vec4(sky + accent * (sparksAt(px).r + 0.7 * wakesAt(px).r), 1.0);
}
