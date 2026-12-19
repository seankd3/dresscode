# /// script
# dependencies = ["moderngl", "numpy", "pillow", "quickjs"]
# ///
"""Choose a palette and wallpaper independently from the shader."""
import argparse
import curses
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import materials
from thumbnails import thumbnail
from framework import ROOT, HEADER, STOCK, backgrounds, shaders, stage, themes, user_backgrounds, validate_inputs

TOOLS = ROOT / "tools"


def desktop_themes():
    bases = themes()
    for name in list(bases):
        if (STOCK / name / "hardware").exists() and shutil.which("omarchy-theme-available"):
            env = os.environ | {"OMARCHY_PATH": str(STOCK.parent)}
            if subprocess.run(["omarchy-theme-available", name], env=env).returncode:
                del bases[name]
                continue
        override = Path.home() / ".config/omarchy/themes" / name
        if (override / "colors.toml").is_file():
            bases[name] = override
    return bases


def selection():
    current = Path.home() / ".local/state/omarchy/current/theme.name"
    active = current.read_text().strip() if current.is_file() else ""
    saved = Path.home() / ".local/state/omarchy/current/theme/cinema.json"
    choice = {}
    if saved.is_file():
        try:
            value = json.loads(saved.read_text())
            if isinstance(value, dict):
                choice = value
        except (ValueError, OSError):
            pass
    active = choice.get("theme", active)
    return active, choice.get("shader", "original"), choice.get("wallpaper")


def wallpaper_for(theme):
    state = Path.home() / ".local/state/omarchy"
    active, _, base_image = selection()
    images = backgrounds(theme)
    current = state / "current/background"
    remembered = state / "theme-backgrounds" / theme.name
    custom = user_backgrounds(theme)
    picked = None
    if active == theme.name and current.is_file():
        picked = current.resolve()
        if isinstance(base_image, str) and (base_image in custom or base_image in images):
            return base_image
    elif remembered.is_file():
        picked = Path(remembered.read_text().strip())
    if picked:
        user_key = "user/" + picked.name
        if user_key in custom and custom[user_key].resolve() == picked:
            return user_key
        if picked.name in images:
            return picked.name
    return next(iter(custom), None) or next(iter(images), None)


def live_backend():
    if shutil.which("hyprctl") and "Plugin backdrop " in subprocess.run(
            ["hyprctl", "plugin", "list"], capture_output=True, text=True).stdout:
        return "Live Cinema effects"
    if shutil.which("systemctl") and not subprocess.run(
            ["systemctl", "--user", "is-active", "--quiet", "omarchy-cinema-wallpaper.service"],
            capture_output=True).returncode:
        return "Live wallpaper"
    return None


def select(screen, bases, live):
    """Navigation never triggers a write or a theme switch."""
    curses.curs_set(0)
    rows, cols = list(bases), list(shaders())
    active, effect, _ = selection()
    row = rows.index(active) if active in rows else 0
    col = cols.index(effect) if effect in cols else 0
    confirm = False
    while True:
        h, w = screen.getmaxyx()
        screen.erase()
        if h < 10 or w < 60:
            raise ValueError("the selector needs a terminal at least 60 columns by 10 rows")
        def line(y, x, text, style=0):
            if y < h-1 and x < w-1:
                screen.addnstr(y, x, text, w-x-1, style)
        line(0, 1, "THEME  ↑ ↓                    SHADER  ← →", curses.A_BOLD)
        for y in range(2, h-4):
            offset = y - (h-3)//2
            style = curses.A_REVERSE if offset == 0 else curses.A_DIM
            line(y, 1, f" {rows[(row+offset)%len(rows)]:26} ", style)
            line(y, 31, f" {cols[(col+offset)%len(cols)]:26} ", style)
        line(h-4, 1, live or "Cinema is off. Effects will render as a still.")
        line(h-3, 1, "Trust this pair and apply?  y / n" if confirm else "Enter review    Esc cancel", curses.A_BOLD)
        screen.refresh()
        key = screen.getch()
        if key in (27, ord("q")):
            return
        if confirm and key == ord("y"):
            return rows[row], cols[col]
        confirm = key in (10, 13, curses.KEY_ENTER)
        row = (row + (key == curses.KEY_DOWN) - (key == curses.KEY_UP)) % len(rows)
        col = (col + (key == curses.KEY_RIGHT) - (key == curses.KEY_LEFT)) % len(cols)


def run(*command):
    proc = subprocess.run(command, capture_output=True, text=True)
    if proc.returncode:
        raise ValueError((proc.stderr or proc.stdout).strip() or f"{command[0]} failed")


def verify(path):
    run(TOOLS / "check-film", path)
    run(sys.executable, TOOLS / "theme-build.py", "--check", path)


def apply(folder):
    """Register an immutable copy. An existing theme or a hand edit wins."""
    import hashlib
    digest = hashlib.sha256()
    for path in sorted(folder.rglob("*")):
        if path.is_file():
            digest.update(str(path.relative_to(folder)).encode() + b"\0")
            with path.open("rb") as stream:
                digest.update(hashlib.file_digest(stream, "sha256").digest())
    name = "cinema-" + folder.name + "-" + digest.hexdigest()[:12]
    parent = Path.home() / ".config/omarchy/themes"
    parent.mkdir(parents=True, exist_ok=True)
    target = parent / name
    if target.is_symlink():
        raise ValueError(f"refusing linked destination {target}")
    if target.exists():
        import filecmp
        expected = {p.relative_to(folder) for p in folder.rglob("*")}
        actual = {p.relative_to(target) for p in target.rglob("*")}
        if (expected != actual or
            any((target / p).is_symlink() or (folder / p).is_dir() != (target / p).is_dir() or
                ((folder / p).is_file() and not filecmp.cmp(folder / p, target / p, shallow=False)) for p in expected)):
            raise ValueError(f"preserving changed theme {target}")
    else:
        with tempfile.TemporaryDirectory(dir=parent) as temp:
            shutil.copytree(folder, Path(temp) / name)
            (Path(temp) / name).rename(target)
    run("omarchy-theme-set", name)
    return target


def include_popup(theme, folder):
    # QML executes code. Only include popups from the trusted
    # project, never from an imported theme or effect.
    bundled = themes().get(theme.name)
    if bundled and bundled.resolve() == theme.resolve():
        osd = "osd-" + theme.name
        popup = bundled / osd / "VoxtypeOsd.qml"
        config = bundled / "voxtype-osd.toml"
        if popup.is_file() and config.is_file() and not any(p.is_symlink() for p in (bundled, popup.parent, popup, config)):
            (folder / osd).mkdir()
            shutil.copyfile(config, folder / config.name)
            shutil.copyfile(popup, folder / osd / popup.name)
            shutil.copyfile(ROOT / "osd/FilmOsd.qml", folder / osd / "FilmOsd.qml")


def activate(folder, opts):
    (folder / "cinema.json").write_text(json.dumps({"theme": folder.name, "shader": Path(opts.shader).name, "wallpaper": opts.wallpaper}))
    return apply(folder)


def bake(theme, opts):
    # Only the renderer can enter the queue. A late completion can never
    # change the user's desktop. Give the queued export a durable destination.
    cache = Path.home() / ".cache/omarchy-cinema/renders"
    cache.mkdir(parents=True, exist_ok=True)
    directory = Path(tempfile.mkdtemp(dir=cache))
    folder = directory / theme.name
    args = [TOOLS / "live-theme", "package", theme, folder, "--shader", opts.shader, "--mode", opts.mode, "--json"]
    if opts.wallpaper:
        args += ["--wallpaper", opts.wallpaper]
    result = subprocess.run(args, text=True, capture_output=True)
    if result.returncode == 75:
        raise ValueError(f"desktop unchanged. Render queued at {folder}")
    try:
        if result.returncode:
            raise ValueError(result.stdout.strip() or result.stderr.strip())
        return activate(folder, opts)
    finally:
        shutil.rmtree(directory)


def package(folder, opts, gpu):
    bg = folder / "backgrounds"
    off = opts.shader == "off"
    if opts.mode != "live" or (not off and not any(p.suffix != ".frag" for p in bg.iterdir()) and gpu):
        if opts.mode == "video":
            gpu.motion(folder, folder / "0-motion.mp4", opts.seconds)
        else:
            gpu.render(folder, 12, [], 0)[0].save(folder / "0-wallpaper.png")
        if opts.mode != "live":
            shutil.rmtree(bg)
            bg.mkdir()
        for artifact in folder.glob("0-*"):
            artifact.rename(bg / artifact.name)
    if opts.mode != "live" or off:
        (folder / "backdrop.frag").unlink()
        (folder / "glyphs.png").unlink(missing_ok=True)
    if opts.gallery:
        thumbnail(folder, folder / "preview.jpg")
    builder = [sys.executable, TOOLS / "theme-build.py", "--standalone"]
    if opts.action == "package":
        builder.append("--portable")
    run(*builder, folder)
    run(sys.executable, TOOLS / "folders.py", folder)
    shutil.rmtree(folder / "overrides", ignore_errors=True)
    if opts.action == "apply":
        return activate(folder, opts)
    dest = Path(opts.output)
    if dest.exists() or dest.is_symlink():
        raise ValueError(f"destination already exists: {dest}")
    folder.rename(dest)
    return dest


def render(folder, opts, gpu):
    if opts.action == "benchmark":
        return {"pixels": gpu.PIXELS, "gpu": gpu.benchmark(folder)}
    out = Path(opts.out)
    if opts.shader != "original":
        import hashlib
        name = Path(opts.shader)
        label = name.stem if name.suffix != ".frag" else f"{name.stem}-{hashlib.sha256(str(name.resolve()).encode()).hexdigest()[:8]}"
        out /= label
    if opts.wallpaper:
        out /= Path(opts.wallpaper).name
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    for t in opts.times or [12.0]:
        if opts.answers:
            paths.append(gpu.answers(folder, t, out))
            continue
        paths.append(out / f"{folder.name}-empty-{t:g}.png")
        gpu.render(folder, t, [], 0)[0].save(paths[-1])
        if not opts.empty:
            with tempfile.TemporaryDirectory() as temp:
                media = Path(temp) / "backgrounds"
                media.mkdir()
                shutil.copyfile(paths[-1], media / "wallpaper.png")
                preview = out / f"{folder.name}-preview-{t:g}.jpg"
                thumbnail(media.parent, Path(temp) / "preview.jpg")
                shutil.move(Path(temp) / "preview.jpg", preview)
                paths.append(preview)
    if opts.loop:
        paths.append(out / f"{folder.name}.mp4")
        gpu.motion(folder, paths[-1], opts.seconds)
    return {"files": list(map(str, paths))}


def size(text):
    w, h = map(int, text.split("x"))
    if not (320 <= w <= 7680 and 200 <= h <= 4320 and not (w % 2 or h % 2)):
        raise argparse.ArgumentTypeError("use even dimensions from 320x200 to 7680x4320")
    return w, h


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    actions = cli.add_subparsers(dest="action", required=True)
    for name in ("list", "select", "check", "preview", "benchmark", "package", "apply"):
        p = actions.add_parser(name)
        p.add_argument("--json", action="store_true")
        if name in ("list", "select"):
            continue
        p.add_argument("theme", nargs="*" if name == "check" else None)
        p.add_argument("--shader", default="original", help="original, off, a lens, a theme shader or a .frag file")
        p.add_argument("--wallpaper", help="filename in the base theme's backgrounds/")
        if name == "apply":
            p.add_argument("--mode", choices=("live", "static", "video"), default="live")
            p.add_argument("--trust", action="store_true", required=True, help="allow the installed engine to run this shader")
        if name == "package":
            p.add_argument("output", help="new directory")
            p.add_argument("--mode", choices=("live", "static", "video"), default="live")
            p.add_argument("--gallery", action="store_true", help="use Omarchy’s built-in switcher to create preview.jpg")
        if name == "preview":
            p.add_argument("times", type=float, nargs="*")
            mode = p.add_mutually_exclusive_group()
            mode.add_argument("--answers", action="store_true")
            mode.add_argument("--empty", action="store_true")
            p.add_argument("--loop", action="store_true")
            p.add_argument("--out", default=ROOT / "scratch/preview")
        if name in ("preview", "benchmark", "package"):
            p.add_argument("--size", type=size, default="1280x800")
            p.add_argument("--seconds", type=int, choices=range(1, 61), default=6, metavar="1..60")
    cli.set_defaults(mode="live", gallery=False)
    opts = cli.parse_args()
    bases = themes()
    if opts.action == "select":
        bases = desktop_themes()
        live = live_backend()
        try:
            pair = curses.wrapper(select, bases, live)
        except (curses.error, ValueError) as e:
            cli.error(str(e))
        if not pair:
            return
        opts.theme, opts.shader = pair
        opts.action, opts.wallpaper = "apply", None
        if not live and opts.shader != "off":
            opts.mode = "static"
    def report(result):
        if opts.json:
            print(json.dumps(result))
        else:
            for key, value in result.items():
                print(key, ", ".join(value) if isinstance(value, list) else value)
    if opts.action == "list":
        return report({"contract": HEADER.split()[-1], "themes": list(themes()), "shaders": list(shaders()),
                       "modes": ["static", "video", "live"], "includes": ["motion", "paint"],
                       "field_scales": ["1/4", "1/8", "1/16"]})
    names = (opts.theme or list(themes())) if opts.action == "check" else [opts.theme]
    results = []
    for name in names:
        try:
            theme = bases.get(name, Path(name).absolute())
            if not (theme / "colors.toml").is_file():
                raise ValueError(f"{theme}: missing colors.toml")
            if opts.action == "apply" and not re.fullmatch("[a-z0-9][a-z0-9-]*", theme.name):
                raise ValueError("apply needs a lowercase theme slug")
            if opts.action == "apply":
                validate_inputs(theme)
                if opts.shader == "original" and not (theme / "backdrop.frag").exists():
                    settings, named = materials.settings(theme)
                    if not named and not settings.get("lens"):
                        opts.shader, opts.mode = "off", "live"
                opts.wallpaper = opts.wallpaper or wallpaper_for(theme)
                if opts.mode != "live":
                    output = bake(theme, opts)
                    results.append({"theme": theme.name, "shader": opts.shader, "ok": True, "output": str(output)})
                    continue
            parent = None
            gpu = None
            if opts.action == "package":
                output = Path(opts.output)
                if output.exists() or output.is_symlink():
                    raise ValueError(f"destination already exists: {output}")
                parent = output.parent
                parent.mkdir(parents=True, exist_ok=True)
            if opts.action in ("preview", "benchmark") or (opts.action == "package" and
                    (opts.mode != "live" or (opts.shader != "off" and not backgrounds(theme)))):
                # Enter yield before staging. A queued job must have durable
                # inputs and must never run an apply after its caller exits.
                if not all(importlib.util.find_spec(dep) for dep in ("moderngl", "numpy", "PIL", "quickjs")):
                    os.execvp("uv", ["uv", "run", "--script", *sys.argv])
                import preview as gpu
                gpu.fits(opts.size)
                gpu.PIXELS = opts.size
                gpu.LOGICAL = (round(1440 * opts.size[0] / opts.size[1]), 1440)
            with tempfile.TemporaryDirectory(dir=parent) as tmp:
                folder = Path(tmp) / theme.name
                stage(theme, opts.shader, folder, opts.wallpaper)
                if opts.action in ("package", "apply"):
                    include_popup(theme, folder)
                verify(folder)
                result = {"theme": theme.name, "shader": opts.shader, "ok": True}
                if opts.action in ("package", "apply"):
                    result["output"] = str(package(folder, opts, gpu))
                elif gpu:
                    result.update(render(folder, opts, gpu))
                results.append(result)
        except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError, ImportError) as e:
            results.append({"theme": name, "ok": False, "error": str(e)})
    if opts.json:
        report({"results": results, "ok": all(item["ok"] for item in results)})
    else:
        for item in results:
            if opts.action == "check":
                print(item["theme"], item.get("error", "OK"))
            else:
                report(item)
    return int(any(not item["ok"] for item in results))


if __name__ == "__main__":
    sys.exit(main())
