# /// script
# dependencies = ["moderngl", "numpy", "pillow", "quickjs"]
# ///
"""Renders a film theme's backdrop off screen, so a backdrop can be designed and
checked without a live session. Draw only shader pixels. Omarchy owns thumbnails.

    uv run tools/preview.py <theme-dir> [seconds ...]
    uv run tools/preview.py <theme-dir> --answers [seconds]

Writes <theme-dir>/../../scratch/preview/<theme>-empty-<t>.png at
2880 x 1800 (2304 x 1440 logical at 1.25). With --answers it writes
<theme>-answers-<t>.png instead: the film answering the desktop
(specs/depth.md) in four frames, at rest, a window dragged, a window just
landed while you speak into the focused one, and a window opening, one
closing and focus moving.
"""

import functools
import os
import re
import subprocess
import sys
from pathlib import Path

import moderngl
import numpy as np
from PIL import Image

import framework

ROOT = Path(__file__).resolve().parent.parent
LOGICAL = (2304, 1440)
PIXELS = (2880, 1800)
BAR = 26.0
GAP = 64.0

DOOR = str(ROOT / "tools/yield")


def enter():
    """GPU runs go through tools/yield, which yields them to the person at
    the screen: outside a run this process starts again inside one. The
    run's largest drawing size (w, h), or None."""
    within = subprocess.run([DOOR, "--within"], stdout=subprocess.PIPE, text=True)
    if within.returncode:
        os.execv(DOOR, [DOOR, sys.executable, *sys.orig_argv[1:]])
    return tuple(map(int, within.stdout.split("x"))) if within.stdout.strip() else None


CAP = enter()


def fits(size):
    """Drawing at `size` (w, h) larger than the run allows queues the run
    (exit 75). Checked for every framebuffer made in this process from here
    on, by whatever code, and for the target of every scene() draw."""
    if CAP and (size[0] > CAP[0] or size[1] > CAP[1]):
        sys.exit(subprocess.run([DOOR, "--within", "%dx%d" % tuple(size)]).returncode)


def checked(make):
    def framebuffer(self, *args, **kwargs):
        fb = make(self, *args, **kwargs)
        fits(fb.size)
        return fb
    return framebuffer


moderngl.Context.framebuffer = checked(moderngl.Context.framebuffer)


# gpu-bench can import several checkouts into one process.
import importlib.util
spec = importlib.util.spec_from_file_location("canvas", ROOT / "tools/canvas.py")
canvas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(canvas)
model, setting, palette = canvas.model, canvas.setting, canvas.palette


def layout():
    return [tuple(r) for r in model("layout", LOGICAL, BAR, GAP)]


# Impulse kinds, as contract.glsl names them.
OPEN, CLOSE, LAND, FOCUS = range(1, 5)


@functools.cache
def still(theme):
    """The wallpaper the plugin reads with `theme` applied and a video, or no
    background, chosen: its first still background by name, or, for a stock
    theme's overlay without one, Omarchy's (omarchy.webp is no theme's). As
    RGBA, or None."""
    for backgrounds in (theme / "backgrounds", Path("/usr/share/omarchy/themes") / theme.name / "backgrounds"):
        stills = sorted(p for p in backgrounds.glob("*") if p.suffix.lower() in (".webp", ".jpg", ".jpeg", ".png") and p.name != "omarchy.webp")
        if stills:
            return Image.open(stills[0]).convert("RGBA")
    return None


@functools.cache
def film(theme):
    """The source of the shader the engine draws for a theme (tools/film)."""
    image = next((p for p in sorted((theme / "backgrounds").glob("*"))
                  if p.suffix.lower() in (".webp", ".jpg", ".jpeg", ".png") and p.name != "omarchy.webp"), None)
    if image and image.with_suffix(".frag").is_file():
        return image.with_suffix(".frag").read_text()
    return framework.compile_shader(framework.original(theme))


def framed(theme):
    return re.search(r"\bvec4\s+frame\s*\(", film(theme)) is not None


def scene(ctx, theme, *args, **kwargs):
    return canvas.scene(ctx, theme, film(theme), still(theme), LOGICAL, PIXELS, BAR,
                        *args, check_size=fits, **kwargs)


def plan(theme):
    """The frost's plan at the screen's size, as main.cpp's frost() works it
    out (tools/scene.js), for Hyprland's blur as film.lua sets it: the film's
    frost as its size, with 2 passes."""
    return model("frost", setting(theme, "frost", 3), 2, PIXELS)


def coarse_world(ctx, theme, t, windows, focused, **answers):
    """The world drawn for the frost, as the plugin keeps it (RGB10_A2)."""
    world = ctx.texture(tuple(plan(theme)["sizes"][0]), 4, internal_format=0x8059)
    world.repeat_x = world.repeat_y = False
    ctx.framebuffer([world]).use()
    draw = scene(ctx, theme, t, windows, focused, **answers)
    draw(warm=True)
    return world


def render(theme, t, windows, focused, frame=None, **answers):
    """One scene() drawn off screen: the backdrop as RGB, or a frame as
    premultiplied RGBA."""
    ctx = moderngl.create_standalone_context(backend="egl", require=330)
    world = coarse_world(ctx, theme, t, windows, focused, **answers) if frame is not None else None
    draw = scene(ctx, theme, t, windows, focused, frame=frame, world=world, **answers)
    target = ctx.simple_framebuffer(PIXELS, components=4)
    target.use()
    target.clear(0.0, 0.0, 0.0, 0.0)
    draw(warm=True)
    # GL reads rows from the bottom up.
    mode = "RGB" if frame is None else "RGBA"
    image = Image.frombytes(mode, PIXELS, target.read(components=len(mode))).transpose(Image.FLIP_TOP_BOTTOM)
    ctx.release()
    return image, palette(theme)


def with_frames(theme, image, t, windows, focused, **answers):
    """`image` with each window's frame over it, as the plugin draws them
    above the windows (premultiplied, so added over what is beneath scaled by
    one minus its alpha)."""
    if not framed(theme):
        return image
    out = np.asarray(image.convert("RGB"), dtype="f4") / 255
    for i in range(len(windows)):
        edge, _ = render(theme, t, windows, focused, frame=i, **answers)
        rgba = np.asarray(edge, dtype="f4") / 255
        out = rgba[..., :3] + out * (1 - rgba[..., 3:4])
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype("uint8"))


def storyboard():
    """The four moments --answers shows, as (name, windows, focused, answers),
    from scene.js."""
    return [(m["name"], [tuple(r) for r in m["windows"]], m["focused"],
             {k: [tuple(v) for v in m[k]] if k != "voice" else m[k] for k in ("velocity", "voice", "impulses") if k in m})
            for m in model("storyboard", LOGICAL, BAR, GAP)]


def answers(theme, t, out):
    """The four storyboard frames side by side, two by two, at half size."""
    tiles = []
    for _, wins, f, extra in storyboard():
        backdrop, _ = render(theme, t, wins, f, **extra)
        shown = with_frames(theme, backdrop, t, wins, f, **extra)
        tiles.append(shown.resize((PIXELS[0] // 2, PIXELS[1] // 2)))
    sheet = Image.new("RGB", PIXELS)
    for k, tile in enumerate(tiles):
        sheet.paste(tile, ((k % 2) * PIXELS[0] // 2, (k // 2) * PIXELS[1] // 2))
    path = out / f"{theme.name}-answers-{t:g}.png"
    sheet.save(path)
    return path


def motion(theme, path, seconds, fps=30):
    """Stream frames to the encoder, retaining one program and simulation."""
    ctx = moderngl.create_standalone_context(backend="egl", require=330)
    draw = scene(ctx, theme, 0, [], 0)
    target = ctx.simple_framebuffer(PIXELS, components=4)
    target.use()
    command = ["ffmpeg", "-nostdin", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
               "-s", "%dx%d" % PIXELS, "-r", str(fps), "-i", "-", "-vf", "vflip",
               "-an", "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", path]
    try:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            for n in range(seconds * fps):
                draw(n / fps)
                encoder.stdin.write(target.read(components=3))
        if encoder.returncode:
            raise subprocess.CalledProcessError(encoder.returncode, command)
    finally:
        ctx.release()


def benchmark(theme):
    """Raw GPU timer samples for a backdrop and any field substeps."""
    ctx = moderngl.create_standalone_context(backend="egl", require=330)
    target = ctx.simple_framebuffer(PIXELS, components=4)
    results = {}
    for name, windows, focused, extra in storyboard():
        draw = scene(ctx, theme, 12, windows, focused, **extra)
        target.use()
        draw()
        samples = []
        for n in range(1, 10):
            query = ctx.query(time=True)
            with query:
                draw(12 + n / 60)
            samples.append(query.elapsed / 1e6)
        results[name] = {"median_ms": sorted(samples)[len(samples)//2], "samples_ms": samples}
    ctx.release()
    return results


def main():
    theme = Path(sys.argv[1]).resolve()
    out = ROOT / "scratch/preview"
    out.mkdir(parents=True, exist_ok=True)
    if "--answers" in sys.argv:
        for t in [float(a) for a in sys.argv[2:] if a != "--answers"] or [12.0]:
            print(answers(theme, t, out))
        return
    times = [float(t) for t in sys.argv[2:]] or [12.0]
    for t in times:
        empty, _ = render(theme, t, [], 0)
        empty.save(out / f"{theme.name}-empty-{t:g}.png")
        print(out / f"{theme.name}-empty-{t:g}.png")


if __name__ == "__main__":
    main()
