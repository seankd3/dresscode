# /// script
# dependencies = ["moderngl==5.13.0", "numpy==2.5.5", "pillow==13.0.0", "quickjs-ng==0.18.0.2"]
# ///
"""Run Cinema as a click-through Wayland wallpaper, outside Hyprland."""
import filecmp
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

import framework

STATE = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "omarchy"
CURRENT = STATE / "current"
THEME = CURRENT / "theme"


def inputs():
    """Resolve the applied copy, including the exact background Omarchy selected."""
    if (STATE / "toggles/hypr/no-animations.lua").exists():
        return
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    if runtime:
        session = Path(runtime) / "hypr" / os.environ.get("HYPRLAND_INSTANCE_SIGNATURE", "")
        if (session / "omarchy-software-rendering").exists() and not (STATE / "toggles/animations-without-gpu").exists():
            return
    image = (CURRENT / "background").resolve(strict=True)
    if image.suffix.lower() not in framework.IMAGES:
        return
    try:
        shader = framework.original(THEME)
    except ValueError:
        return  # Plain Omarchy themes and Off have no film.
    sibling = image.with_suffix(".frag")
    if sibling.parent == (THEME / "backgrounds").resolve() and sibling.is_file():
        shader = sibling
    # The selector also distributes this lens as a standalone backdrop.
    if filecmp.cmp(shader, framework.ROOT / "lenses/still.frag", shallow=False):
        return
    paths = [image, shader, THEME / "colors.toml", THEME / "material.toml", THEME / "glyphs.png"]
    signature = tuple((p.stat().st_ino, p.stat().st_mtime_ns) if p.exists() else None for p in paths)
    return image, shader, signature


def visible(monitors, workspaces):
    full = {w["id"] for w in workspaces if w["hasfullscreen"]}
    if any("LOCK" in m.get("solitaryBlockedBy", []) for m in monitors):
        return {}
    return {m["name"]: (m["width"], m["height"], m["scale"], m["transform"])
            for m in monitors if m["dpmsStatus"] and not m["disabled"]
            and m["activeWorkspace"]["id"] not in full}


def hypr(*args):
    return subprocess.check_output(["hyprctl", *args], timeout=2, text=True, stderr=subprocess.DEVNULL)


def desired():
    try:
        source = inputs()
        if not source or "Plugin backdrop " in hypr("plugin", "list"):
            return {}
        screens = visible(json.loads(hypr("-j", "monitors")), json.loads(hypr("-j", "workspaces")))
        return {name: (source, geometry) for name, geometry in screens.items()}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(2)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def notify(message):
    address = os.environ.get("NOTIFY_SOCKET")
    if address:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.sendto(message.encode(), address.replace("@", "\0", 1) if address.startswith("@") else address)


def supervise():
    # Changing a theme replaces a process, including its GL context and field
    # history. A broken shader must not create a crash/restart loop.
    workers = {}
    failed = {}
    last_status = None
    try:
        while True:
            wanted = desired()
            for name, (key, proc) in list(workers.items()):
                if proc.poll() is not None:
                    failed[name] = key
                    print(f"{name}: renderer exited ({proc.returncode}), restoring Omarchy", flush=True)
                elif key == wanted.get(name):
                    continue
                stop(proc)
                del workers[name]
            for name, key in wanted.items():
                if name not in workers and failed.get(name) != key:
                    image, shader, _ = key[0]
                    env = os.environ | {"LD_PRELOAD": "libgtk4-layer-shell.so.0", "GDK_BACKEND": "wayland"}
                    # A global toolkit scale can differ from this output.
                    env.pop("GDK_SCALE", None)
                    env.pop("NOTIFY_SOCKET", None)
                    proc = subprocess.Popen([sys.executable, __file__, name, image, shader], env=env)
                    workers[name] = key, proc
            failed = {n: k for n, k in failed.items() if wanted.get(n) == k}
            status = "Watching for a visible Cinema theme"
            if workers:
                status = "Wallpaper outputs: " + ", ".join(workers)
            if failed:
                status += " (renderer failed on " + ", ".join(failed) + ")"
            if last_status != status:
                notify(("READY=1\n" if last_status is None else "") + "STATUS=" + status)
                last_status = status
            time.sleep(1)
    finally:
        for _, proc in workers.values():
            stop(proc)


def bindings():
    # GTK, cairo and the layer-shell bindings must match the system Python.
    import sysconfig
    sys.path.append(sysconfig.get_path("platlib", vars={"platbase": sys.base_prefix}))
    import gi
    gi.require_version("Gtk4LayerShell", "1.0")
    gi.require_version("Gtk", "4.0")
    from gi.repository import Gtk4LayerShell as Layer, Gtk, Gdk, GLib
    import cairo
    return Layer, Gtk, Gdk, GLib, cairo


def display(name, image, shader):
    Layer, Gtk, Gdk, GLib, cairo = bindings()
    import canvas
    import moderngl
    from PIL import Image

    Gtk.init()
    monitor = next(m for m in Gdk.Display.get_default().get_monitors() if m.get_connector() == name)
    geometry = monitor.get_geometry()
    logical = geometry.width, geometry.height
    scale = min(monitor.get_scale(), 1920 / max(logical), 1200 / min(logical))
    pixels = tuple(max(1, round(n * scale)) for n in logical)
    # The selector already compiled this copy. Never invoke an asset
    # converter or run any code from the theme on the user's desktop.
    film = Path(shader).read_text()
    if film.partition("\n")[0].rstrip() != framework.HEADER:
        raise ValueError("incompatible Cinema contract")
    with Image.open(image) as source:
        source.thumbnail(tuple(2 * n for n in pixels))
        picture = source.convert("RGBA")
    window = Gtk.Window()
    Layer.init_for_window(window)
    if not Layer.is_layer_window(window):
        raise RuntimeError("Wayland layer-shell unavailable")
    Layer.set_namespace(window, "cinema-wallpaper")
    Layer.set_monitor(window, monitor)
    Layer.set_layer(window, Layer.Layer.BOTTOM)
    Layer.set_keyboard_mode(window, Layer.KeyboardMode.NONE)
    Layer.set_exclusive_zone(window, -1)
    for edge in (Layer.Edge.LEFT, Layer.Edge.RIGHT, Layer.Edge.TOP, Layer.Edge.BOTTOM):
        Layer.set_anchor(window, edge, True)
    window.connect("realize", lambda w: w.get_surface().set_input_region(cairo.Region()))
    area = Gtk.GLArea()
    area.set_allowed_apis(Gdk.GLAPI.GL)
    area.set_required_version(3, 3)
    area.set_auto_render(False)
    window.set_child(area)
    loop = GLib.MainLoop()
    deadline = start = count = 0
    interval = 33333
    draw = None
    texture = target = quad = None
    failure = None

    def render(area, context):
        nonlocal draw, start, count, failure, texture, target, quad
        try:
            if draw is None:
                moderngl.init_context()
                ctx = moderngl.get_context()
                draw = canvas.scene(ctx, THEME, film, picture, logical, pixels, 0, 0, [], 0)
                texture = ctx.texture(pixels, 4)
                target = ctx.framebuffer([texture])
                blit = ctx.program(vertex_shader="""#version 330
out vec2 uv;
void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
}""", fragment_shader="""#version 330
in vec2 uv;
uniform sampler2D frame;
out vec4 color;
void main() { color = vec4(texture(frame, uv).rgb, 1); }""")
                quad = ctx.vertex_array(blit, [])
                start = time.monotonic()
                print(name, ctx.info["GL_RENDERER"], pixels, flush=True)
            else:
                ctx = moderngl.get_context()
            screen = ctx.detect_framebuffer()
            ctx.enable_only(0)
            target.use()
            draw(time.monotonic() - start)
            screen.use()
            texture.use(0)
            quad.render(vertices=3)
            count += 1
            if count == 1:
                print(f"{name}: first frame", flush=True)
            elif count == 60:
                print(f"{name}: 60 frames rendered in {time.monotonic() - start:.2f}s", flush=True)
            return True
        except Exception as error:
            failure = error
            loop.quit()
            return False

    def power():
        nonlocal interval
        try:
            battery = any(p.read_text().strip() == "Discharging" for p in Path("/sys/class/power_supply").glob("BAT*/status"))
            interval = 66667 if battery else 33333
        except OSError:
            pass
        return True

    def tick(widget, clock):
        nonlocal deadline
        if area.get_error():
            loop.quit()
            return False
        now = clock.get_frame_time()
        if now >= deadline:
            deadline = max(deadline + interval, now + interval // 2)
            widget.queue_render()
        return True

    power()
    GLib.timeout_add_seconds(10, power)
    area.connect("render", render)
    area.add_tick_callback(tick)
    window.connect("close-request", lambda w: loop.quit())
    window.present()
    loop.run()
    if failure or area.get_error():
        raise failure or area.get_error()


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        bindings()
        import canvas
        print(sys.executable)
    elif len(sys.argv) == 1:
        supervise()
    else:
        display(*sys.argv[1:])
