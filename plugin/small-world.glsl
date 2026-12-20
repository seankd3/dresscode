#version 300 es
// The backdrop once the watchdog has stepped it down (SPEC.md, "The
// governor"): the film as the screen shows it, drawn small and stretched over
// the screen, instead of the film's shader at every pixel.
precision highp float;
uniform sampler2D drawnWorld;
uniform mat3      worldProj;
uniform vec2      resolution;
in vec2           v_px;
layout(location = 0) out vec4 fragColor;
void main() {
    vec3 at   = worldProj * vec3(v_px / resolution, 1.0);
    fragColor = textureLod(drawnWorld, at.xy * 0.5 + 0.5, 0.0);
}
