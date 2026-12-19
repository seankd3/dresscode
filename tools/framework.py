"""Compile a theme and a separately chosen shader into ordinary Cinema files."""
import os
import re
import shutil
import subprocess
from pathlib import Path

import materials

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "shaders"
HEADER = (ROOT / "plugin/contract.glsl").read_text().splitlines()[1]
STOCK = Path(os.getenv("OMARCHY_PACKAGED_THEMES_PATH") or "/usr/share/omarchy/themes")
IMAGES = {".png", ".webp", ".jpg", ".jpeg"}
INCLUDE = re.compile(r'^\s*#include\s+<cinema/(paint|motion)>\s*$', re.MULTILINE)


def themes():
    return {p.parent.name: p.parent for p in sorted((ROOT / "themes").glob("*/colors.toml"))}


def shaders():
    return {"original": None, "off": LIB / "off.glsl",
            **{p.stem: p for p in sorted((ROOT / "lenses").glob("*.frag"))},
            **{name: folder / "backdrop.frag" for name, folder in themes().items()
               if (folder / "backdrop.frag").is_file()}}


def validate_inputs(folder):
    """Accept linked checkouts as roots, never links or devices below them."""
    for name in ("colors.toml", "material.toml", "backdrop.frag", "surface.frag", "frame.frag", "glyphs.png"):
        path = folder / name
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise ValueError(f"expected regular file: {path}")
    for name in ("backgrounds", "assets", "passes", "overrides"):
        path = folder / name
        if path.is_symlink() or (path.exists() and not path.is_dir()):
            raise ValueError(f"expected local directory: {path}")
        if path.is_dir():
            for item in path.iterdir():
                if item.is_symlink() or not (item.is_dir() or item.is_file()):
                    raise ValueError(f"refusing linked or special input: {item}")


def backgrounds(theme):
    images = {}
    for folder in (STOCK / theme.name, theme):
        if (folder / "backgrounds").is_symlink():
            raise ValueError(f"expected local directory: {folder / 'backgrounds'}")
        for path in sorted((folder / "backgrounds").glob("*")):
            if path.suffix.lower() in IMAGES and path.name != "omarchy.webp" and not path.is_symlink() and path.is_file():
                images[path.name] = path
    return dict(sorted(images.items()))


def user_backgrounds(theme):
    # Only local selection can request one of these. Never merge this
    # directory into a theme export by default.
    folder = Path.home() / ".config/omarchy/backgrounds" / theme.name
    return {"user/" + p.name: p for p in sorted(folder.glob("*"))
            if p.suffix.lower() in IMAGES and not p.is_symlink() and p.is_file()}


def original(theme):
    settings, named = materials.settings(theme)
    if lens := settings.get("lens"):
        if not materials.NAME.fullmatch(lens) or not (path := ROOT / "lenses" / (lens + ".frag")).is_file():
            raise ValueError(f"{theme}: unknown lens {lens!r}")
        return path
    if (theme / "backdrop.frag").is_file():
        return theme / "backdrop.frag"
    if named:
        return ROOT / "lenses/still.frag"
    raise ValueError(f"{theme}: no backdrop.frag, lens or material")


def fields(folder):
    """Pack square regions of a normalized, double buffered field. Integer
    edges and half-texel clamps keep neighbors out on odd framebuffer sizes."""
    passes = []
    for path in sorted((folder / "passes").glob("*.frag")):
        if not re.fullmatch("[a-z][a-zA-Z0-9]*", path.stem):
            raise ValueError(f"{path}: expected a GLSL identifier starting with a lowercase letter")
        body = path.read_text()
        match = re.match(r"// scale 1/(4|8|16)\s*$", body.partition("\n")[0])
        if not match:
            raise ValueError(f"{path}: start with // scale 1/4, // scale 1/8 or // scale 1/16")
        passes.append((16 // int(match[1]), path.stem, body))
    if not passes:
        return ""
    occupied = set()
    reads, bodies, steps = [], [], []
    for width, name, body in sorted(passes, reverse=True):
        for x, y in ((x, y) for y in range(0, 4, width) for x in range(0, 4, width)):
            cells = {(x+i, y+j) for i in range(width) for j in range(width)}
            if not cells & occupied:
                occupied.update(cells)
                break
        else:
            raise ValueError("passes exceed the 1/4-resolution field. Reduce one or more scales")
        reads.append(f"""
vec2 {name}Origin() {{ return floor(vec2({x}.0,{y}.0) * fieldSize / 4.0); }}
vec2 {name}Size() {{ return floor(vec2({x+width}.0,{y+width}.0) * fieldSize / 4.0) - {name}Origin(); }}
vec4 {name}At(vec2 px) {{
    vec2 size = {name}Size();
    if (any(lessThan(size, vec2(1.0)))) return vec4(0.0);
    vec2 cell = clamp(px / resolution * size, vec2(0.5), size - 0.5);
    return fieldAt(({name}Origin() + cell) / fieldSize * resolution);
}}
""")
        bodies.append(body)
        steps.append(f"""    if (all(greaterThanEqual(cell, {name}Origin())) && all(lessThan(cell, {name}Origin()+{name}Size())))
        return {name}((cell - {name}Origin()) / {name}Size() * resolution);""")
    return "\n".join([*reads, *bodies, "vec4 stepField(vec2 px) {", "    vec2 cell = px / resolution * fieldSize;",
                      *steps, "    return vec4(0.0);", "}"])


def modular(folder):
    return (any((folder / asset).exists() for asset in ("frame.frag", "surface.frag", "passes")) or
            any((folder / "assets").glob("*.png")) or
            (folder / "backdrop.frag").is_file() and INCLUDE.search((folder / "backdrop.frag").read_text()))


def compile_shader(path, mix=False):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"expected a regular shader file: {path}")
    if path.name == "backdrop.frag":
        validate_inputs(path.parent)
    if path == LIB / "off.glsl":
        return HEADER + "\n" + path.read_text()
    text = path.read_text()
    if text.partition("\n")[0].rstrip() != HEADER:
        raise ValueError(f"{path}: first line must be {HEADER}")
    if not mix and not (path.name == "backdrop.frag" and modular(path.parent)) and not INCLUDE.search(text):
        return text
    body = text.partition("\n")[2]
    if path.name == "backdrop.frag":
        folder = path.parent
        assets = sorted((folder / "assets").glob("*.png"))
        data = ""
        if assets:
            result = subprocess.run(["uv", "run", ROOT / "tools/texture.py", *assets], text=True, capture_output=True)
            if result.returncode:
                raise ValueError(result.stderr.strip())
            data = result.stdout
        body = "\n".join(part for part in (data, fields(folder), body) if part)
        if (folder / "surface.frag").exists():
            body = "#define backdrop cinemaWorld\n" + body + "\n#undef backdrop\n"
            body += (folder / "surface.frag").read_text() + "\n" + (LIB / "surface.glsl").read_text()
        if (folder / "frame.frag").exists():
            body += "\n" + (folder / "frame.frag").read_text()
    includes = sorted(set(INCLUDE.findall(body)))
    body = INCLUDE.sub("", body)
    if mix:
        # The entry point is last when we composed a surface wrapper.
        matches = list(re.finditer(r"\bvec4\s+backdrop\s*\(", body))
        if not matches:
            raise ValueError(f"{path}: missing backdrop function")
        entry = matches[-1]
        body = body[:entry.start()] + "vec4 cinemaEffect(" + body[entry.end():] + "\n" + (LIB / "mix.glsl").read_text()
    return "\n".join([HEADER, *((LIB / (name + ".glsl")).read_text() for name in includes), body, ""])


def stage(theme, shader, out, wallpaper=None):
    """Only data consumed by the builder and renderer crosses this boundary."""
    validate_inputs(theme)
    if not (theme / "colors.toml").is_file():
        raise ValueError(f"{theme}: missing colors.toml")
    if shader == "original":
        path = original(theme)
    elif shader in shaders():
        path = shaders()[shader]
    else:
        path = Path(shader).absolute()
        if not path.is_file() or path.suffix != ".frag":
            raise ValueError(f"unknown shader {shader!r}. See live-theme list")
    if path.name == "backdrop.frag":
        validate_inputs(path.parent)
    out.mkdir()
    (out / "backgrounds").mkdir()
    settings, _ = materials.settings(theme)
    for key in ("material", "lens"):
        settings.pop(key, None)
    if shader == "off":
        settings["glass"] = "1"
    elif shader != "original":
        # Window culling and rest scheduling belong to the shader.
        donor, _ = materials.settings(path.parent) if path.name == "backdrop.frag" else ({}, False)
        for key in ("reach", "rest_fps"):
            settings.pop(key, None)
            if key in donor:
                settings[key] = donor[key]
    (out / "colors.toml").write_text(materials.serialize("", settings))
    images = backgrounds(theme)
    custom = wallpaper and wallpaper.startswith("user/")
    if custom:
        images = user_backgrounds(theme)
    if wallpaper:
        if wallpaper not in images:
            raise ValueError(f"unknown wallpaper {wallpaper!r} for {theme.name}")
        images = {Path(wallpaper).name: images[wallpaper]}
    for name, image in images.items():
        shutil.copyfile(image, out / "backgrounds" / name)
    if shader == "original" and not custom:
        for sibling in (theme / "backgrounds").glob("*.frag"):
            if not wallpaper or sibling.stem == Path(wallpaper).stem:
                shutil.copyfile(sibling, out / "backgrounds" / sibling.name)
    for override in (theme / "overrides").glob("*"):
        if override.is_file() and not override.is_symlink() and (ROOT / "templates" / (override.name + ".tpl")).is_file():
            (out / "overrides").mkdir(exist_ok=True)
            shutil.copyfile(override, out / "overrides" / override.name)
    glyphs = (theme if shader == "original" else path.parent) / "glyphs.png"
    if glyphs.is_file() and not glyphs.is_symlink():
        shutil.copyfile(glyphs, out / "glyphs.png")
    mixed = shader not in ("off", "original") and path.parent != ROOT / "lenses"
    (out / "backdrop.frag").write_text(compile_shader(path, mixed))


if __name__ == "__main__":
    # Called on a disposable git archive by theme-repo, never in the source.
    import sys
    folder = Path(sys.argv[1])
    validate_inputs(folder)
    path = folder / "backdrop.frag"
    if path.is_file() and modular(folder):
        path.write_text(compile_shader(path))
        for name in ("frame.frag", "surface.frag"):
            (folder / name).unlink(missing_ok=True)
        for name in ("passes", "assets"):
            if (folder / name).is_dir():
                shutil.rmtree(folder / name)
