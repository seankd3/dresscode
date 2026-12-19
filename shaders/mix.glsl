// Keep the selected wallpaper legible, even for an opaque procedural scene.
vec4 backdrop(vec2 px) {
    vec4 art = cinemaEffect(px);
    if (wallpaperSize.x <= 0.0) return art;
    return vec4(mix(wallpaperAt(px), art.rgb, 0.55), art.a);
}
