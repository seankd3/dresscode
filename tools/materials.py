#!/usr/bin/env python3
"""A theme's settings with its material under them (SPEC.md, "Materials"):
the same rule as plugin/materials.hpp and materials.lua, which
tools/check-materials holds them to.

Each file is colors.toml's flat `key = "value"` lines, or a bare number or
word as Omarchy's materials write them (`rounding_power = 3.5`). Later layers win:
1. the engine's materials/<name>.toml,
2. the user's ~/.config/omarchy/materials/<name>.toml,
3. the theme's own material.toml,
4. the theme's colors.toml.
<name> is colors.toml's `material`, else material.toml's `base`, and only
[a-z0-9-]+, so a name is never a path. grain, sheen and dispersion are the
older names of tooth, specular and refract, and surface_alpha Omarchy's name
for glass.

    tools/materials.py <theme-dir>   prints the settings as JSON
"""

import json
import os
import re
import sys
import tempfile
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent / "materials"
LINE = re.compile(r'^\s*([a-z0-9_]+)\s*=\s*(?:"([^"]*)"|([A-Za-z0-9_.+-]+)\s*(?:#|$))')
NAME = re.compile(r"[a-z0-9-]+")
ALIASES = {"grain": "tooth", "sheen": "specular", "dispersion": "refract", "surface_alpha": "glass"}


def parse(text):
    """A file's text as its settings in order, by their current names."""
    out = {}
    for line in text.splitlines():
        if m := LINE.match(line):
            key = ALIASES.get(m.group(1), m.group(1))
            out.pop(key, None)
            out[key] = (m.group(2) if m.group(2) is not None else m.group(3)).strip()
    return out


def serialize(existing_text, colors, groups=()):
    """colors.toml's text with colors' settings: each line it has kept in
    place under the name it uses, a setting it lacks added in groups' order
    (name, keys) and then by name, and one cleared to none or "" taken out."""
    remaining = {k: str(v) for k, v in colors.items() if v is not None and str(v) != ""}
    out = []
    if existing_text:
        for line in existing_text.splitlines():
            m = re.match(r'^(\s*)([a-zA-Z0-9_]+)(\s*=\s*)(?:"([^"]*)"|[A-Za-z0-9_.+-]+(?=\s*(?:#|$)))(.*)$', line)
            if m:
                indent, key, eq, _old, tail = m.groups()
                name = ALIASES.get(key, key)
                if name in remaining:
                    val = remaining.pop(name).replace('"', '\\"')
                    out.append(f'{indent}{key}{eq}"{val}"{tail}')
                # If key was cleared (e.g. frost removed when glass=1), drop the line.
                continue
            out.append(line)
        if remaining:
            if out and out[-1].strip() != "":
                out.append("")
            for _, keys in groups:
                for key in keys:
                    if key in remaining:
                        val = remaining.pop(key).replace('"', '\\"')
                        out.append(f'{key} = "{val}"')
            for key, val in sorted(remaining.items()):
                out.append(f'{key} = "{val.replace(chr(34), chr(92) + chr(34))}"')
        return "\n".join(out).rstrip() + "\n"

    # Fresh canonical colors.toml for newly created themes.
    for _, keys in groups:
        section = []
        for key in keys:
            if key in remaining:
                val = remaining.pop(key).replace('"', '\\"')
                section.append(f'{key} = "{val}"')
        if section:
            if out:
                out.append("")
            out.extend(section)
    for key, val in sorted(remaining.items()):
        out.append(f'{key} = "{val.replace(chr(34), chr(92) + chr(34))}"')
    return "\n".join(out) + "\n"


def write_atomic(path, content):
    """path's text made content in one step: a reader sees the old or the new."""
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
        os.chmod(tmp_name, 0o644)
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def read(path):
    """A file's settings in order, by their current names; none for no file."""
    try:
        return parse(Path(path).read_text())
    except OSError:
        return {}


def user_materials():
    config = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.environ.get("HOME", ""), ".config")
    return Path(config) / "omarchy/materials"


def name_of(colors, own):
    """The material a theme rests on: colors.toml's, else material.toml's base;
    none for a name that is not [a-z0-9-]+."""
    name = colors.get("material", own.get("base", ""))
    return name if NAME.fullmatch(name) else ""


def material(name, engine=ENGINE):
    """A material's own settings: the engine's file under the user's."""
    return read(Path(engine) / f"{name}.toml") | read(user_materials() / f"{name}.toml") if NAME.fullmatch(name) else {}


def merge(colors, own, engine=ENGINE):
    """colors.toml's settings over material.toml's (own) over their material's."""
    return material(name_of(colors, own), engine) | {k: v for k, v in own.items() if k != "base"} | colors


def settings(theme, engine=ENGINE):
    """(settings, named): the theme's settings over its material's, and
    whether it names a material at all (a film, as film.lua reads it)."""
    theme = Path(theme)
    colors = read(theme / "colors.toml")
    own = read(theme / "material.toml")
    return merge(colors, own, engine), "material" in colors or (theme / "material.toml").is_file()


def is_film(theme, settings, named):
    return bool(named or NAME.fullmatch(settings.get("lens", "")) or
                any((Path(theme) / name).is_file() for name in ("backdrop.frag", "frame.glsl")))


def text(theme):
    """The settings as colors.toml lines, for readers of colors.toml's text."""
    return "".join(f'{k} = "{v}"\n' for k, v in settings(theme)[0].items())


if __name__ == "__main__":
    merged, named = settings(sys.argv[1], *sys.argv[2:3])
    print(json.dumps({"named": named, "settings": dict(sorted(merged.items()))}, sort_keys=True))
