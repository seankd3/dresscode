"""Shared GLSL renderer for offscreen tools and the Wayland wallpaper."""
import json
import re
from pathlib import Path

import moderngl
import numpy as np
import quickjs
from PIL import Image

import materials

ROOT = Path(__file__).resolve().parent.parent
VERTEX = """#version 330 core
uniform vec2 resolution;
in vec2 pos;
out vec2 v_px;
out vec2 v_uv;
void main() {
    gl_Position = vec4(pos.x * 2.0 - 1.0, 1.0 - pos.y * 2.0, 0.0, 1.0);
    v_px = pos * resolution;
    v_uv = gl_Position.xy * 0.5 + 0.5;
}
"""
# The plugin links one of these after the film's shader (plugin/main-*.glsl).
DITHER = (ROOT / "plugin/dither.glsl").read_text()
BACKDROP_MAIN = DITHER + (ROOT / "plugin/main-backdrop.glsl").read_text()
FIELD_MAIN = (ROOT / "plugin/main-field.glsl").read_text()
FRAME_MAIN = (ROOT / "plugin/main-frame.glsl").read_text()
# The scene model is tools/scene.js: what the
# engine gives a film, worked out from a scene. Called with JSON both ways.
JS = quickjs.Context()
JS.eval((ROOT / "tools/scene.js").read_text() + """
function given(scene, colors) {
  const g = Scene.uniforms(JSON.parse(scene), Scene.reach(colors));
  return JSON.stringify(g, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
}
function call(name, args) {
  return JSON.stringify(Scene[name](...JSON.parse(args)), (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
}""")


def model(name, *args):
    return json.loads(JS.get("call")(name, json.dumps(args)))


def colors_toml(theme):
    """The theme's settings over its material's, as colors.toml text."""
    return materials.text(theme)


def palette(theme):
    return {k: tuple(v) for k, v in model("palette", colors_toml(theme)).items()}


def setting(theme, name, default):
    return model("setting", colors_toml(theme), name, default)


def scene(ctx, theme, film, image, logical, pixels, bar, t, windows, focused, velocity=None, impulses=(), frame=None, voice=0.0, world=None, stepping=False, check_size=None):
    """The film's program in `ctx` with everything the plugin would give it,
    as a function that draws it over the bound framebuffer. velocity: (vx, vy)
    per window; impulses: (x, y, age, strength, kind,
    window), newest last, window -1 for none. With `frame` set to a window's
    index, it draws that window's frame (premultiplied) instead of the
    backdrop, reading `world`, the backdrop drawn at half size, as the
    plugin's frames do."""
    contract = (ROOT / "plugin/contract.glsl").read_text().replace("#version 300 es", "#version 330 core")
    shader = film
    edge = theme / "frame.glsl"
    if frame is not None and edge.is_file():
        shader = edge.read_text()
        if shader.partition("\n")[0].rstrip() != contract.splitlines()[1]:
            raise ValueError(f"{edge} needs {contract.splitlines()[1]}")
    source = contract + "\n#line 1\n" + shader + "\n" + (FIELD_MAIN if stepping else BACKDROP_MAIN if frame is None else FRAME_MAIN)
    program = ctx.program(vertex_shader=VERTEX, fragment_shader=source)
    if frame is not None:
        if "frameWindow" in program:
            program["frameWindow"].value = frame
        if "frameAlpha" in program:
            program["frameAlpha"].value = 1.0
        if "frameBorder" in program:
            program["frameBorder"].value = 2.0

    colors = palette(theme)
    for name in ("accent", "background"):
        if name in program:
            program[name].value = colors.get(name, (1, 1, 1))
    # Each window whole and still unless dragged, the first focused, on top
    # of the ones after it.
    radius = float(setting(theme, "radius", 0.0)) * (logical[1] / 1440.0)
    shapes = [dict(rect=rect, alpha=1.0, rounding=radius, lift=1.0 if i == focused else 0.0, depth=float(len(windows) - 1 - i),
                   velocity=velocity[i] if velocity else (0.0, 0.0)) for i, rect in enumerate(windows)]
    told = dict(time=float(t), size=logical, reserved=(bar, 0.0, 0.0, 0.0), roundingPower=float(setting(theme, "rounding_power", 2.0)), windows=shapes, focused=focused if windows else -1,
                focusAlpha=1.0 if windows else 0.0, voice=voice,
                impulses=[dict(at=(x, y), age=age, strength=strength, kind=kind, window=owner) for x, y, age, strength, kind, owner in impulses])
    given = JS.get("given")(json.dumps(told), colors_toml(theme))
    given = json.loads(given)
    for name, value in given["values"].items():
        if name not in program:
            continue
        if name in ("impulses", "impulseKinds", "impulseWindows"):
            program[name].write(np.array(value, dtype="f4" if name == "impulses" else "i4").tobytes())
        else:
            program[name].value = tuple(value) if isinstance(value, list) else value
    window_data = ctx.buffer(np.array(given["windows"]["texels"], dtype="f4").tobytes() + np.array(given["windows"]["tiles"], dtype="u4").tobytes())
    if "Windows" in program:
        program["Windows"].binding = 0
    textures = []

    # A theme's lettering, and the text it writes: its own film's source, as
    # the plugin cuts it (theme.hpp, loadShader()).
    glyphs_png = theme / "glyphs.png"
    count = 0
    if glyphs_png.exists():
        atlas = Image.open(glyphs_png).convert("RGBA").getchannel("A")
        glyphs = ctx.texture(atlas.size, 1, atlas.tobytes())
        glyphs.filter = (moderngl.LINEAR, moderngl.LINEAR)
        text = model("words", film)
        count = len(text)
        letters = ctx.texture((128, 128), 1, text.ljust(16384).encode("ascii"))
        letters.filter = (moderngl.NEAREST, moderngl.NEAREST)
        textures += [glyphs, letters]
        for name, value in {"glyphs": 0, "feed": 1}.items():
            if name in program:
                program[name].value = value
    for name, value in {"feedCount": count, "feedPos": count % 16384}.items():
        if name in program:
            program[name].value = value

    # Without one, wallpaperSize stays (0, 0) and wallpaperAt() reads none.
    if image and "wallpaper" in program:
        wallpaper = ctx.texture(image.size, 4, image.tobytes())
        wallpaper.repeat_x = wallpaper.repeat_y = False
        wallpaper.build_mipmaps()
        wallpaper.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR)
        textures.append(wallpaper)
        program["wallpaper"].value = len(textures) - 1
        program["wallpaperSize"].value = image.size

    if world is not None and "drawnWorld" in program:
        textures.append(world)
        program["drawnWorld"].value = len(textures) - 1
        # The plugin's projection of the screen in this VERTEX's terms.
        program["worldProj"].write(np.array([2, 0, 0, 0, -2, 0, -1, 1, 1], dtype="f4").tobytes())

    quad = ctx.buffer(np.array([0, 0, 1, 0, 0, 1, 1, 1], dtype="f4").tobytes())
    vao = ctx.vertex_array(program, [(quad, "2f", "pos")])

    # A draw owns its field, so frames in a video share history, while a
    # different selection or another snapshot always starts with clean state.
    step = None
    if not stepping and re.search(r"\bvec4\s+stepField\s*\(", film):
        size = tuple(max(1, n // 4) for n in pixels)
        buffers = [ctx.texture(size, 4, dtype="f2") for _ in range(2)]
        for texture in buffers:
            texture.repeat_x = texture.repeat_y = False
        targets = [ctx.framebuffer([texture]) for texture in buffers]
        step = scene(ctx, theme, film, image, logical, pixels, bar, t, windows, focused, velocity, impulses, voice=voice, stepping=True, check_size=check_size)
    index = 0
    last_time = None

    def draw(now=t, previous=None, warm=False):
        nonlocal index, last_time
        if check_size:
            check_size(ctx.viewport[2:])
        elapsed = 0 if last_time is None else now - last_time
        if step:
            target = ctx.fbo
            if last_time is None:
                targets[index].clear()
            steps = 1 if last_time is None else min(4, max(0, round(now * 120) - round(last_time * 120)))
            if warm and last_time is None:
                steps = 25
            for n in range(steps-1, -1, -1):
                targets[1-index].use()
                step(now - n / 120, buffers[index])
                index = 1-index
            target.use()
            previous = buffers[index]
        last_time = now
        if "time" in program:
            program["time"].value = now % 3600 if now >= 3600 else now
        if "dt" in program:
            program["dt"].value = 1 / 120 if stepping else elapsed
        if previous is not None:
            if "field" in program:
                previous.use(len(textures))
                program["field"].value = len(textures)
            if "fieldSize" in program:
                program["fieldSize"].value = previous.size
        # Drawn coarser than the screen, a pixel takes the mean over its
        # width (contract.glsl's spread).
        if "spread" in program:
            program["spread"].value = 0.0 if stepping or ctx.viewport[2] >= pixels[0] else logical[0] / ctx.viewport[2]
        window_data.bind_to_uniform_block(0)
        for unit, texture in enumerate(textures):
            texture.use(unit)
        vao.render(moderngl.TRIANGLE_STRIP)
    return draw
