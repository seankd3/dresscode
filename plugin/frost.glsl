#version 300 es
// One step of the frost the glass reads (main.cpp, frost(); tools/scene.js,
// frost()): `source` read into a target `resolution` pixels in size by one of
// four kernels. The frost is the world under a Gaussian as wide as
// Hyprland's blur of the film's `frost` (tools/scene.js, frostWidth()): the
// world halved down to a level as coarse as that allows,
// a Gaussian there for the rest, and doubled back up. Each step spreads the
// light by a known amount and the amounts add (as variances), so the plan
// lands on the frost asked for; every kernel weighs its taps by where they
// fall, so a light moving across the world moves its glow with it, by any
// fraction of a pixel, without it stepping or pulsing.
precision highp float;
uniform sampler2D source;
uniform vec2 resolution;
#ifndef FROST_KERNEL
uniform int kernel; // 0 halves, 1 is a Gaussian along `along`, 2 doubles, 3 cubic B-spline upsamples
#endif
uniform vec2 along;
uniform float sigma; // the Gaussian's width, in source texels
#ifdef FROST_HOISTED
uniform int gaussRadius;
uniform float gaussQ;
#endif
layout(location = 0) out vec4 fragColor;

// Halving: 13 taps over the 4x4 texels round each target pixel
// (Jimenez 2014, Next Generation Post Processing in Call of Duty:
// Advanced Warfare), which every source texel reaches by the same
// total weight, so nothing it covers flickers as it moves.
vec4 frostHalve(vec2 uv) {
    return texture(source, uv) * 0.125 +
        (textureOffset(source, uv, ivec2(-1, -1)) + textureOffset(source, uv, ivec2(1, -1)) +
         textureOffset(source, uv, ivec2(-1, 1)) + textureOffset(source, uv, ivec2(1, 1))) * 0.125 +
        (textureOffset(source, uv, ivec2(-2, 0)) + textureOffset(source, uv, ivec2(2, 0)) +
         textureOffset(source, uv, ivec2(0, -2)) + textureOffset(source, uv, ivec2(0, 2))) * 0.0625 +
        (textureOffset(source, uv, ivec2(-2, -2)) + textureOffset(source, uv, ivec2(2, -2)) +
         textureOffset(source, uv, ivec2(-2, 2)) + textureOffset(source, uv, ivec2(2, 2))) * 0.03125;
}

// Doubling: the tent and bilinear filter give four weights per axis.
// Each pair of adjacent weights is one bilinear read.
vec4 frostDouble(vec2 uv) {
    vec2 size = vec2(textureSize(source, 0)), invSize = 1.0 / size;
    vec2 t = uv * size - 0.5, i = floor(t), f = t - i;
    vec2 a = 0.75 - 0.5 * f, b = 1.0 - a;
    vec2 p = (i + 0.5 - 0.25 * (1.0 - f) / a) * invSize;
    vec2 q = (i + 1.5 + 0.25 * f / b) * invSize;
    return a.y * (a.x * texture(source, p) + b.x * texture(source, vec2(q.x, p.y))) +
           b.y * (a.x * texture(source, vec2(p.x, q.y)) + b.x * texture(source, q));
}

// Cubic B-spline upsample: four bilinear reads matching cinemaFrost(),
// performed once per frost level so glass.glsl reads 1 bilinear tap per pixel.
vec4 frostBspline(vec2 uv) {
    vec2 size = vec2(textureSize(source, 0)), invSize = 1.0 / size;
    vec2 t = uv * size - 0.5, i = floor(t), f = t - i, g = 1.0 - f;
    vec2 w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - f * f * (1.0 - 0.5 * f), w3 = f * f * f / 6.0;
    vec2 a = w0 + w1, b = 1.0 - a;
    vec2 p = (i - 0.5 + w1 / a) * invSize, q = (i + 1.5 + w3 / b) * invSize;
    return a.y * (a.x * texture(source, p) + b.x * texture(source, vec2(q.x, p.y))) +
           b.y * (a.x * texture(source, vec2(p.x, q.y)) + b.x * texture(source, q));
}

// A Gaussian along one axis within three widths. Each weight is
// the last times a ratio that grows by q squared. Read adjacent
// weights together with bilinear filtering.
vec4 frostGaussian(vec2 uv) {
    ivec2 size = textureSize(source, 0), c = ivec2(uv * vec2(size)), last = size - 1, step = ivec2(along);
    vec2 invSize = 1.0 / vec2(size), center = vec2(c) + 0.5;
#ifdef FROST_HOISTED
    int   r = gaussRadius;
    float q = gaussQ, q2 = q * q, w = 1.0, ratio = q;
#else
    int   r = int(ceil(3.0 * sigma));
    float q = exp(-0.5 / (sigma * sigma)), q2 = q * q, w = 1.0, ratio = q;
#endif
    vec4  sum = texelFetch(source, c, 0);
    float total = 1.0;
    for (int k = 1; k < r; k += 2) {
        w *= ratio;
        ratio *= q2;
        float next = w * ratio;
        ratio *= q2;
        float weight = w + next;
        vec2 delta = along * (float(k) + next / weight);
        sum += weight * (texture(source, (center + delta) * invSize) + texture(source, (center - delta) * invSize));
        total += 2.0 * weight;
        w = next;
    }
    if ((r & 1) != 0) {
        w *= ratio;
        sum += w * (texelFetch(source, clamp(c + step * r, ivec2(0), last), 0) + texelFetch(source, clamp(c - step * r, ivec2(0), last), 0));
        total += 2.0 * w;
    }
    return sum / total;
}

void main() {
    vec2 uv = gl_FragCoord.xy / resolution;
#ifdef FROST_KERNEL
#if FROST_KERNEL == 0
    fragColor = frostHalve(uv);
#elif FROST_KERNEL == 2
    fragColor = frostDouble(uv);
#elif FROST_KERNEL == 3
    fragColor = frostBspline(uv);
#else
    fragColor = frostGaussian(uv);
#endif
#else
    if (kernel == 0)
        fragColor = frostHalve(uv);
    else if (kernel == 2)
        fragColor = frostDouble(uv);
    else if (kernel == 3)
        fragColor = frostBspline(uv);
    else
        fragColor = frostGaussian(uv);
#endif
}
