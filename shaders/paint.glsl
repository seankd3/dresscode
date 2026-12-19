// Small primitives in logical pixels and linear-light shading helpers.
float disc(vec2 p, float radius) { return length(p) - radius; }
float stroke(float d, float width) { return 1.0 - smoothstep(width, width + 1.0, abs(d)); }
float particles(vec2 p, float spacing, float radius) {
    vec2 tile = p / spacing;
    vec2 seed = floor(tile);
    vec2 center = 0.2 + 0.6 * vec2(hash(seed), hash(seed + 17.0));
    return 1.0 - smoothstep(0.0, 1.0, disc((fract(tile) - center) * spacing, radius));
}
float fbm(vec2 p) {
    return noise(p)*0.57 + noise(p*2.1)*0.29 + noise(p*4.3)*0.14;
}
float luminance709(vec3 linearRGB) { return dot(linearRGB, vec3(0.2126, 0.7152, 0.0722)); }
float contrastRatio(vec3 a, vec3 b) {
    float x = luminance709(a), y = luminance709(b);
    return (max(x,y) + 0.05) / (min(x,y) + 0.05);
}
// GGX with Schlick Fresnel and Smith visibility. View points at the viewer.
vec3 materialLight(vec3 n, vec3 light, vec3 view, vec3 base, float metal, float rough) {
    vec3 h = normalize(light + view);
    float v = max(dot(n,view), 0.001), l = max(dot(n,light), 0.0);
    float a = max(rough*rough, 0.01), nh = max(dot(n,h), 0.0);
    float d = nh*nh*(a*a - 1.0) + 1.0;
    float k = (rough+1.0)*(rough+1.0)*0.125;
    vec3 f = mix(vec3(0.04), base, metal);
    f += (1.0-f) * pow(1.0-clamp(dot(view,h), 0.0, 1.0), 5.0);
    return l / 3.141593 * ((1.0-metal)*(1.0-f)*base +
        f*a*a / (4.0*d*d*mix(v,1.0,k)*mix(l,1.0,k)));
}
