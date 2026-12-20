#!/usr/bin/env python3
"""Compiles a theme's colors.toml into the universal Dresscode
runtime contract (theme.json, theme.css) and every derived app theme (each
row of TARGETS), enforcing contrast, glass-gap, control, and elevation
invariants.

    tools/theme-build.py <theme-dir>...
    tools/theme-build.py --contract <theme-dir>...
    tools/theme-build.py --check <theme-dir>...
    tools/theme-build.py --check --app <css> --theme <theme-dir>
"""

import argparse
import colorsys
import configparser
import copy
import json
import math
import os
import re
import sys
import tomllib
from pathlib import Path

import materials

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "templates"

ANSI_KEYS = (
    "background", "red", "green", "yellow", "blue", "magenta", "cyan", "foreground",
    "muted", "bright_red", "bright_green", "bright_yellow", "bright_blue",
    "bright_magenta", "bright_cyan", "bright_foreground",
)
MOTION_PRESETS = {
    "glide": (120, 200, 320, "cubic-bezier(0.22, 1, 0.36, 1)", "cubic-bezier(0.16, 1, 0.3, 1)", "cubic-bezier(0.4, 0, 1, 1)"),
    "snap": (80, 140, 220, "cubic-bezier(0.15, 0.9, 0.2, 1)", "cubic-bezier(0.12, 0.95, 0.2, 1)", "cubic-bezier(0.4, 0, 1, 1)"),
    "spring": (140, 240, 360, "cubic-bezier(0.34, 1.36, 0.64, 1)", "cubic-bezier(0.22, 1.28, 0.36, 1)", "cubic-bezier(0.4, 0, 0.85, 1)"),
    "step": (70, 130, 200, "steps(4, end)", "steps(3, end)", "steps(2, end)"),
}
HEX_RE = re.compile(r"#[0-9a-fA-F]{6}\b")
RGBA_RE = re.compile(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)")
BTOP_LINE = re.compile(r'^theme\[(\w+)\]="([^"]*)"', re.M)
BTOP_TEXT = ("main_fg", "title", "hi_fg", "inactive_fg", "graph_text", "proc_misc")
BTOP_BOXES = ("cpu_box", "mem_box", "net_box", "proc_box")
BTOP_GRAPHS = tuple(
    f"{graph}_{stop}"
    for graph in ("temp", "cpu", "free", "cached", "available", "used", "download", "upload", "process")
    for stop in ("start", "mid", "end")
)
# The contrast each btop color keeps on main_bg (selected_fg: on selected_bg),
# on top of the 10/255 gap from every glass shade that all of them keep.
BTOP_FLOORS = {
    "selected_bg": 0, "meter_bg": 0, **{f"gradient_color_{i}": 0 for i in range(8)},
    **dict.fromkeys(BTOP_TEXT, 4.5), "selected_fg": 4.5,
    **dict.fromkeys(BTOP_BOXES, 3.0), "div_line": 2.5,
    **dict.fromkeys(BTOP_GRAPHS, 3.0),
}
SYNTAX_HUES = ("red", "orange", "yellow", "green", "cyan", "blue", "magenta")
# The contrast each colors.toml key keeps on the plain background, where a
# terminal draws it: the theme skill's floors with Omarchy's own checker's.
PALETTE_FLOORS = {
    "foreground": 7.0,
    **dict.fromkeys(("accent", "dark_foreground", *SYNTAX_HUES, "brown",
                     *(f"bright_{h}" for h in SYNTAX_HUES if h != "orange")), 3.0),
}
STOCK_THEMES = Path(os.environ.get("OMARCHY_PACKAGED_THEMES_PATH") or "/usr/share/omarchy/themes")
# Every app theme the builder emits, rendered from templates/<name>.tpl. A row
# marked stock-wins is left out when the stock Omarchy theme of the same name
# ships its own copy: Omarchy stages the stock theme first and a live theme's
# file would replace a hand-made one. None is in omarchy-theme-set's
# INSTALLED_THEME_DENIED list, so a live theme published as a repo keeps them.
TARGETS = (
    ("t3code.json", False),
    ("t3code.css", False),
    ("btop.theme", False),
    ("shell.bar.toml", False),
    ("shell.toml", False),
    ("gtk.css", False),
    ("gtk3.css", False),
    ("folders.json", False),
    ("obsidian.css", True),
    ("vscode-theme.json", True),
    ("qtengine.colors", True),
    ("chromium.theme", True),
    ("helix.toml", True),
    ("claude.json", True),
)
GTK_WINDOW_BGS = {
    "--window-bg-color",
    "--view-bg-color",
    "--headerbar-bg-color",
    "--sidebar-bg-color",
    "--secondary-sidebar-bg-color",
    "--headerbar-backdrop-color",
}


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgb_to_hex(rgb):
    return "#{:02x}{:02x}{:02x}".format(*(max(0, min(255, round(c))) for c in rgb))


def blend(a, b, t):
    ra, rb = hex_to_rgb(a), hex_to_rgb(b)
    return rgb_to_hex(tuple(x + (y - x) * t for x, y in zip(ra, rb)))


def max_channel_diff(a, b):
    return max(abs(x - y) for x, y in zip(hex_to_rgb(a), hex_to_rgb(b)))


def luminance(h):
    lin = []
    for c in hex_to_rgb(h):
        v = c / 255.0
        lin.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def glass_gap(h, glasses):
    return min(max_channel_diff(h, g) for g in glasses)


def ramp_gap(a, b, glasses, steps=32):
    # The nearest a gradient from a to b comes to any glass shade, at every step.
    return min(glass_gap(blend(a, b, i / steps), glasses) for i in range(steps + 1))


def step_until(start, toward, predicate, steps=120):
    for i in range(steps + 1):
        c = blend(start, toward, i / steps)
        if predicate(c):
            return c
    return toward


def normalize_hex(val, fallback):
    if val and re.fullmatch(r"#[0-9a-fA-F]{6}", val.strip()):
        return val.strip().lower()
    return fallback


def number_of(raw, key, default):
    """A setting as a number; one that is none is its default, as each word
    setting falls back to its own."""
    try:
        n = float(raw.get(key, default))
    except ValueError:
        return default
    return n if math.isfinite(n) else default


def resolve_material(raw, slug, portable=False):
    mode = "light" if raw.get("mode", "dark").strip().lower() == "light" else "dark"
    is_light = mode == "light"

    bg = normalize_hex(raw.get("background"), "#f4f5f7" if is_light else "#12151a")
    fg = normalize_hex(raw.get("foreground"), "#12161c" if is_light else "#eaeef4")
    accent_raw = normalize_hex(raw.get("accent"), "#0c7eb3" if is_light else "#39c8ff")
    muted_raw = normalize_hex(raw.get("muted"), blend(bg, fg, 0.62))
    bright_fg = normalize_hex(raw.get("bright_foreground"), "#000000" if is_light else "#ffffff")

    def shade(key, fallback_t):
        return normalize_hex(raw.get(key), blend(bg, fg, fallback_t))

    glass_base = bg
    glass_raised = shade("lighter_background", 0.04 if is_light else 0.06)
    glass_sunken = shade("dark_background", 0.08 if is_light else 0.02)
    glass_deep = shade("darker_background", 0.14 if is_light else 0.01)
    glasses = (glass_base, glass_raised, glass_sunken, glass_deep)
    glass_amount = number_of(raw, "glass", 0.85)

    def color_key(k, default_light, default_dark):
        return normalize_hex(raw.get(k), default_light if is_light else default_dark)

    red = color_key("red", "#b52828", "#ff5a52")
    yellow = color_key("yellow", "#7a5600", "#ffd15c")
    orange = color_key("orange", "#9e4400", "#ff8a26")
    green = color_key("green", "#0f6e40", "#3cffb4")
    cyan = color_key("cyan", "#00698c", "#5ad1e6")
    blue = color_key("blue", "#165ba6", "#4da3ff")
    magenta = color_key("magenta", "#7240ad", "#b98cff")
    brown = color_key("brown", "#6e4a2b", "#b07238")

    # Material tokens (10 optional flat keys in colors.toml)
    radius = max(0, min(24, int(number_of(raw, "radius", 0))))
    control_shape = raw.get("control_shape", "match").strip().lower()
    if control_shape not in ("match", "pill"):
        control_shape = "match"
    line_source = raw.get("line", "foreground").strip().lower()
    if line_source not in ("foreground", "accent"):
        line_source = "foreground"
    line_width = 2 if str(raw.get("line_width", "1")).strip() == "2" else 1
    elevation = raw.get("elevation", "flat").strip().lower()
    if elevation not in ("flat", "bevel", "shadow", "glow"):
        elevation = "flat"
    label_font = raw.get("label_font", "mono").strip().lower()
    if label_font not in ("mono", "sans"):
        label_font = "mono"
    label_case = raw.get("label_case", "none").strip().lower()
    if label_case not in ("none", "upper"):
        label_case = "none"
    label_tracking = max(0.0, min(0.2, number_of(raw, "label_tracking", 0.0)))
    label_weight = max(300, min(800, int(number_of(raw, "label_weight", 400))))
    motion_style = raw.get("motion", "glide").strip().lower()
    if motion_style not in MOTION_PRESETS:
        motion_style = "glide"
    reduced_motion = not portable and (Path.home() / ".local/state/omarchy/toggles/hypr/no-animations.lua").is_file()
    m_fast, m_normal, m_slow, ease_std, ease_enter, ease_exit = MOTION_PRESETS[motion_style]
    if reduced_motion:
        m_fast = m_normal = m_slow = 0
    alert_key = raw.get("alert", "red").strip().lower()
    palette_map = {
        "red": red, "yellow": yellow, "orange": orange, "green": green,
        "cyan": cyan, "blue": blue, "magenta": magenta, "brown": brown,
        "accent": accent_raw, "foreground": fg,
    }
    alert_raw = palette_map.get(alert_key, red)

    # Derive guaranteed solid surfaces (>= 10/255 from all 4 glass shades)
    if is_light:
        surface_base = step_until(glass_base, "#ffffff", lambda c: glass_gap(c, glasses) >= 10)
        if glass_gap(surface_base, glasses) < 10:
            surface_base = step_until(glass_base, "#000000", lambda c: glass_gap(c, glasses) >= 10)
        surface_hover = step_until(blend(surface_base, accent_raw, 0.10), accent_raw, lambda c: glass_gap(c, glasses) >= 10)
        surface_selected = step_until(blend(surface_base, accent_raw, 0.18), accent_raw, lambda c: glass_gap(c, glasses) >= 10)
        surface_muted = step_until(blend(glass_deep, "#000000", 0.08), "#000000", lambda c: glass_gap(c, glasses) >= 10)
        surface_overlay = surface_base
    else:
        surface_base = step_until(glass_raised, fg, lambda c: glass_gap(c, glasses) >= 12)
        surface_hover = step_until(blend(surface_base, fg, 0.07), fg, lambda c: glass_gap(c, glasses) >= 14 and max_channel_diff(c, surface_base) >= 6)
        surface_selected = step_until(blend(surface_base, accent_raw, 0.22), accent_raw, lambda c: glass_gap(c, glasses) >= 12)
        surface_muted = step_until(blend(surface_base, fg, 0.05), fg, lambda c: glass_gap(c, glasses) >= 14)
        surface_overlay = surface_base

    all_planes = (*glasses, surface_base, surface_hover, surface_selected, surface_muted, surface_overlay)
    text_pole = "#000000" if is_light else "#ffffff"
    light_ink = "#ffffff" if glass_gap("#ffffff", glasses) >= 10 else step_until("#f5f5f5", "#000000", lambda c: glass_gap(c, glasses) >= 10)
    dark_ink = "#07090d" if glass_gap("#07090d", glasses) >= 10 else step_until("#10141a", "#ffffff", lambda c: glass_gap(c, glasses) >= 12)

    text_base = step_until(fg, text_pole, lambda c: all(contrast(c, p) >= 7.0 for p in (glass_base, surface_base)) and all(contrast(c, p) >= 4.5 for p in all_planes))
    text_muted = step_until(muted_raw, text_base, lambda c: all(contrast(c, p) >= 4.5 for p in all_planes))
    # Code and status inks sit on glass and on surface.base (code blocks, the
    # current line); holding them to every surface would wash the hues out.
    ink_planes = (*glasses, surface_base)
    syntax = {
        h: step_until(palette_map[h], text_base, lambda c: all(contrast(c, p) >= 4.5 for p in ink_planes))
        for h in SYNTAX_HUES
    }

    # Accent fill & onAccent (>= 4.5:1 and >= 10/255 off glass shades)
    def pick_on_accent(fill):
        cw, cb = contrast(light_ink, fill), contrast(dark_ink, fill)
        if cw >= 4.5 and (is_light or cw >= cb):
            return light_ink
        if cb >= 4.5:
            return dark_ink
        return None

    accent_fill = accent_raw
    text_on_accent = pick_on_accent(accent_fill)
    if text_on_accent is None:
        accent_fill = step_until(accent_raw, "#000000" if is_light else "#ffffff", lambda c: pick_on_accent(c) is not None)
        text_on_accent = pick_on_accent(accent_fill) or (light_ink if is_light else dark_ink)

    # Hover moves the fill away from the ink on it, so the ink only gains.
    hover_pole = max(("#000000", "#ffffff"), key=lambda pole: contrast(text_on_accent, pole))

    accent_soft = step_until(
        blend(surface_base, accent_raw, 0.16 if is_light else 0.20),
        accent_raw if is_light else fg,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(text_base, c) >= 4.5,
    )
    text_accent = step_until(
        accent_raw,
        text_base,
        lambda c: all(contrast(c, p) >= 4.5 for p in (*all_planes, accent_soft)),
    )
    focus = step_until(
        accent_raw,
        text_base,
        lambda c: contrast(c, glass_base) >= 3.0 and contrast(c, surface_base) >= 3.0 and glass_gap(c, glasses) >= 10,
    )
    alert_fg = step_until(
        alert_raw,
        text_base,
        lambda c: all(contrast(c, plane) >= 4.5 for plane in glasses),
    )

    # A foreground line still carries the accent's hue, so a neutral ink never
    # leaves the edges dead grey.
    line_anchor = accent_raw if line_source == "accent" else blend(text_base, accent_raw, 0.4)
    line_base = step_until(
        blend(surface_base, line_anchor, 0.18 if is_light else 0.22),
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, surface_base) >= 1.45,
    )
    line_control = step_until(
        blend(surface_base, line_anchor, 0.36 if is_light else 0.42),
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, glass_base) >= 3.0 and contrast(c, surface_base) >= 3.0,
    )

    def tinted_fill(hue, t):
        return step_until(
            blend(surface_base, hue, t),
            surface_base,
            lambda c: glass_gap(c, glasses) >= 10 and contrast(text_base, c) >= 4.5,
        )

    def make_status(base_col):
        surf = tinted_fill(base_col, 0.12 if is_light else 0.16)
        col = step_until(
            base_col,
            text_base,
            lambda c: all(contrast(c, p) >= 4.5 for p in (*ink_planes, surf)),
        )
        return {"color": col, "surface": surf}

    status_error = make_status(red)
    status_warning = make_status(yellow)
    status_success = make_status(green)

    # The CPU gradient anchors on the accent so the top of the graph never
    # flashes an unrelated hue on load spikes. fit_btop holds every btop color
    # to its BTOP_FLOORS row.
    btop_meter_bg = blend(glass_deep, text_base, 0.14 if is_light else 0.18)
    btop_cpu_start = step_until(
        blend(accent_fill, text_muted, 0.42),
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, glass_base) >= 3.0,
    )
    btop_cpu_mid = step_until(
        accent_fill,
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, glass_base) >= 3.5,
    )
    btop_cpu_end = step_until(
        blend(accent_fill, text_base, 0.36 if not is_light else 0.42),
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, glass_base) >= 4.5,
    )
    btop_grad = [
        surface_base,
        btop_meter_bg,
        blend(btop_meter_bg, text_muted, 0.35),
        blend(btop_meter_bg, text_muted, 0.70),
        text_muted,
        blend(text_muted, text_base, 0.35),
        blend(text_muted, text_base, 0.70),
        text_base,
    ]

    line_selected = step_until(
        blend(surface_selected, accent_raw, 0.45),
        text_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(c, surface_selected) >= 1.6,
    )

    # A bevelled fill is lit from above: its top leans toward white and its
    # bottom deepens toward the accent where the accent is darker, else toward
    # black, so a tinted fill never greys. Each end goes as far as its row's
    # reach while the ink on it keeps 4.5:1 and every step of the ramp stays
    # 10/255 off glass. Any other elevation paints the plain fill.
    def lean(base, pole, reach, inks):
        for i in range(24):
            c = blend(base, pole, reach * (1 - i / 24))
            if ramp_gap(base, c, glasses) >= 10 and all(contrast(ink, c) >= 4.5 for ink in inks):
                return c
        return base

    def sheen(base, lit, inks):
        deep = accent_raw if luminance(accent_raw) < luminance(base) else "#000000"
        top, bottom = lean(base, "#ffffff", lit, inks), lean(base, deep, 0.18, inks)
        if elevation != "bevel" or top == bottom:
            return base
        return f"linear-gradient(to bottom, {top}, {base}, {bottom})"

    lit = 1.0 if is_light else 0.09
    fills = {
        "fill_raised": sheen(surface_base, lit, (text_base, text_muted)),
        "fill_selected": sheen(surface_selected, lit * 0.6, (text_base, text_muted)),
        "fill_soft": sheen(accent_soft, lit * 0.6, (text_base,)),
        "fill_accent": sheen(accent_fill, 0.25, (text_on_accent,)),
    }

    # Elevation tokens: inset edges, zero-blur rings, and hard one-pixel ledges,
    # so glass never gets an outer halo.
    elev_accent = "none"
    if elevation == "bevel":
        hi = "#ffffff" if is_light else blend(surface_base, "#ffffff", 0.22)
        lo = line_base
        elev_raised = f"inset 0 1px 0 {hi}, inset 0 -1px 0 {lo}, 0 1px 0 {lo}"
        elev_overlay = f"inset 0 1px 0 {hi}, 0 0 0 {line_width}px {line_control}"
        rim = step_until(blend(accent_fill, "#ffffff", 0.4), accent_fill, lambda c: glass_gap(c, glasses) >= 10)
        elev_accent = f"inset 0 1px 0 {rim}, 0 1px 0 {lo}"
    elif elevation == "glow":
        elev_raised = f"inset 0 0 0 {line_width}px {line_base}"
        elev_overlay = f"0 0 0 {line_width}px {focus}"
    elif elevation == "shadow":
        elev_raised = f"inset 0 1px 0 {surface_base}, 0 0 0 1px {line_base}"
        elev_overlay = f"0 0 0 {line_width}px {line_control}"
    else:
        elev_raised = f"inset 0 0 0 {line_width}px {line_base}"
        elev_overlay = f"0 0 0 {line_width}px {line_control}"

    control_radius = 9999 if control_shape == "pill" else min(radius, 10)
    palette = palette_map | {"background": bg, "muted": muted_raw}
    ansi = [normalize_hex(raw.get(k), palette[k.removeprefix("bright_")]) for k in ANSI_KEYS]

    # Folder icon defaults (light: neutral silver-slate; dark: glowing accent)
    folder_stroke = line_control if is_light else accent_raw
    folder_fill = surface_muted if is_light else accent_raw
    folder_fill_top = 0.85 if is_light else 0.24
    folder_fill_bot = 0.42 if is_light else 0.04
    folder_glyph = text_base
    folder_glow = line_base if is_light else accent_raw
    folder_accent = focus if is_light else (orange if alert_key == "orange" else accent_raw)
    folder_inherits = "Yaru,Adwaita,hicolor" if is_light else "Yaru-dark,Yaru,hicolor"
    folder_outline = (
        "M6 15a5 5 0 0 1 5-5h11c2.5 0 3.5 1.2 5 3s2.5 3 5 3h21a5 5 0 0 1 5 5v26a7 7 0 0 1-7 7H13a7 7 0 0 1-7-7z"
        if radius >= 8
        else "M6 9h18l5 5h29v34l-6 6H6z"
    )

    display_name = slug.replace("-", " ").title()
    hypr_active = raw.get("hyprland_active_border", f"rgba({accent_raw[1:]}ee)")
    hypr_inactive = raw.get("hyprland_inactive_border", f"rgba({line_control[1:]}aa)")
    selection = step_until(
        normalize_hex(raw.get("selection"), accent_soft),
        accent_soft,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(text_base, c) >= 4.5,
    )
    search_bg = step_until(
        blend(surface_base, yellow, 0.26 if is_light else 0.22),
        surface_base,
        lambda c: glass_gap(c, glasses) >= 10 and contrast(text_base, c) >= 4.5,
    )
    search_active_bg = status_warning["color"]
    search_active_fg = light_ink if contrast(light_ink, search_active_bg) >= 4.5 else dark_ink

    contract = {
        "contract": 1,
        "name": slug,
        "mode": mode,
        "glass": {
            "base": glass_base,
            "raised": glass_raised,
            "sunken": glass_sunken,
            "deep": glass_deep,
            "amount": glass_amount,
        },
        "surface": {
            "base": surface_base,
            "hover": surface_hover,
            "selected": surface_selected,
            "muted": surface_muted,
            "overlay": surface_overlay,
        },
        "text": {
            "base": text_base,
            "muted": text_muted,
            "accent": text_accent,
            "onAccent": text_on_accent,
        },
        "accent": {
            "fill": accent_fill,
            "soft": accent_soft,
        },
        "focus": focus,
        "line": {
            "base": line_base,
            "control": line_control,
            "selected": line_selected,
            "width": line_width,
        },
        "status": {
            "error": status_error["color"],
            "errorSurface": status_error["surface"],
            "warning": status_warning["color"],
            "warningSurface": status_warning["surface"],
            "success": status_success["color"],
            "successSurface": status_success["surface"],
        },
        "syntax": syntax,
        "ansi": ansi,
        "shape": {
            "radius": radius,
            "control": control_radius,
        },
        "elevation": {
            "style": elevation,
            "raised": elev_raised,
            "overlay": elev_overlay,
            "fill": fills["fill_raised"],
        },
        "label": {
            "font": label_font,
            "case": label_case,
            "tracking": label_tracking,
            "weight": label_weight,
        },
        "motion": {
            "style": motion_style,
            "reduced": reduced_motion,
            "fast": m_fast,
            "normal": m_normal,
            "slow": m_slow,
            "easeStandard": ease_std,
            "easeEnter": ease_enter,
            "easeExit": ease_exit,
        },
    }

    flat = {
        "name": slug,
        "display_name": display_name,
        "mode": mode,
        "color_scheme": mode,
        "glass_base": glass_base,
        "glass_raised": glass_raised,
        "glass_sunken": glass_sunken,
        "glass_deep": glass_deep,
        "glass_amount": f"{glass_amount:g}",
        "surface_base": surface_base,
        "surface_hover": surface_hover,
        "surface_selected": surface_selected,
        "surface_muted": surface_muted,
        "surface_overlay": surface_overlay,
        "text_base": text_base,
        "text_bright": bright_fg,
        "text_muted": text_muted,
        "text_accent": text_accent,
        "text_on_accent": text_on_accent,
        "ink_light": light_ink,
        "ink_dark": dark_ink,
        "accent_fill": accent_fill,
        "accent_soft": accent_soft,
        "accent_hover": step_until(blend(accent_fill, hover_pole, 0.14), hover_pole, lambda c: contrast(text_on_accent, c) >= 4.5),
        "focus": focus,
        "line_base": line_base,
        "line_control": line_control,
        "line_selected": line_selected,
        "line_width": str(line_width),
        "status_error": status_error["color"],
        "status_error_surface": status_error["surface"],
        "status_warning": status_warning["color"],
        "status_warning_surface": status_warning["surface"],
        "status_success": status_success["color"],
        "status_success_surface": status_success["surface"],
        "alert": alert_fg,
        "selection": selection,
        "search_bg": search_bg,
        "search_active_bg": search_active_bg,
        "search_active_fg": search_active_fg,
        "radius": str(radius),
        "control_radius": str(control_radius),
        "card_radius": str(max(radius, 0)),
        "elev_style": elevation,
        "elev_raised": elev_raised,
        "elev_overlay": elev_overlay,
        "elev_accent": elev_accent,
        **fills,
        "label_font": '"JetBrainsMono Nerd Font", monospace' if label_font == "mono" else '"Adwaita Sans", sans-serif',
        "label_case": "uppercase" if label_case == "upper" else "none",
        "label_tracking": f"{label_tracking:g}em",
        "label_weight": str(label_weight),
        "motion_style": motion_style,
        "motion_fast": f"{m_fast}ms",
        "motion_normal": f"{m_normal}ms",
        "motion_slow": f"{m_slow}ms",
        "ease_standard": ease_std,
        "ease_enter": ease_enter,
        "ease_exit": ease_exit,
        "dim_opacity": "76%" if is_light else "72%",
        "bar_bg": glass_sunken if is_light else glass_base,
        "hypr_active": hypr_active,
        "hypr_inactive": hypr_inactive,
        "scrim": "#12161c" if is_light else glass_deep,
        "scrim_alpha": "0.28" if is_light else "0.52",
        "shell_selected_alpha": "0.18" if is_light else "0.22",
        "btop_meter_bg": btop_meter_bg,
        "btop_cpu_start": btop_cpu_start,
        "btop_cpu_mid": btop_cpu_mid,
        "btop_cpu_end": btop_cpu_end,
        "btop_g0": btop_grad[0],
        "btop_g1": btop_grad[1],
        "btop_g2": btop_grad[2],
        "btop_g3": btop_grad[3],
        "btop_g4": btop_grad[4],
        "btop_g5": btop_grad[5],
        "btop_g6": btop_grad[6],
        "btop_g7": btop_grad[7],
        **{f"palette_{k}": v for k, v in palette_map.items()},
        **{f"syntax_{k}": v for k, v in syntax.items()},
        **{f"ansi_{i}": v for i, v in enumerate(ansi)},
        "diff_add_dim": tinted_fill(green, 0.07),
        "diff_add_word": tinted_fill(green, 0.32),
        "diff_del_dim": tinted_fill(red, 0.07),
        "diff_del_word": tinted_fill(red, 0.32),
        "palette_muted": muted_raw,
        "folder_stroke": folder_stroke,
        "folder_fill": folder_fill,
        "folder_fill_top": f"{folder_fill_top:g}",
        "folder_fill_bot": f"{folder_fill_bot:g}",
        "folder_glyph": folder_glyph,
        "folder_glow": folder_glow,
        "folder_accent": folder_accent,
        "folder_inherits": folder_inherits,
        "folder_outline": folder_outline,
        "t3_control_radius": f"{control_radius}px" if control_shape == "pill" else f"min(var(--omarchy-radius, {radius}px), 10px)",
        "t3_icon_stroke": "1.9" if is_light else "1.75",
    }
    return contract, flat


def flat_value(flat, key):
    # {{ <color>_rgb }} is any hex token as "r,g,b", as Omarchy's templates have it.
    if key not in flat and key.endswith("_rgb"):
        return ",".join(map(str, hex_to_rgb(flat[key[:-4]])))
    return flat[key]


def render_template(name, flat):
    text = (TEMPLATES / name).read_text()
    return re.sub(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}", lambda m: flat_value(flat, m.group(1)), text)


def deep_merge_json(base, override):
    out = copy.deepcopy(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge_json(out[k], v)
        else:
            out[k] = v
    return out


def merge_sections_text(base_text, override_text):
    # Key-by-key merge inside matching [section] headers, for TOML and the KDE
    # color scheme INI (whose headers nest, as [Colors:View][Inactive]).
    def parse_sections(src):
        sections = {"": []}
        cur = ""
        for line in src.splitlines():
            sm = re.match(r"^\s*\[(.+)\]\s*$", line)
            if sm:
                cur = sm.group(1).strip()
                sections.setdefault(cur, [])
            else:
                sections[cur].append(line)
        return sections

    over = parse_sections(override_text)
    kv_over = {}
    for sec, lines in over.items():
        for line in lines:
            km = re.match(r"^\s*([a-zA-Z0-9_-]+)\s*=", line)
            if km:
                kv_over[(sec, km.group(1))] = line

    out = []
    cur = ""
    seen = set()
    for line in base_text.splitlines():
        sm = re.match(r"^\s*\[(.+)\]\s*$", line)
        if sm:
            cur = sm.group(1).strip()
            out.append(line)
            continue
        km = re.match(r"^\s*([a-zA-Z0-9_-]+)\s*=", line)
        if km and (cur, km.group(1)) in kv_over:
            out.append(kv_over[(cur, km.group(1))])
            seen.add((cur, km.group(1)))
        else:
            out.append(line)
    for (sec, key), line in kv_over.items():
        if (sec, key) not in seen:
            if sec:
                out.append(f"\n[{sec}]")
            out.append(line)
    return "\n".join(out) + "\n"


def merge_btop_text(base_text, override_text):
    over = dict(BTOP_LINE.findall(override_text))
    unknown = over.keys() - dict(BTOP_LINE.findall(base_text)).keys()
    if unknown:
        raise SystemExit(f"overrides/btop.theme: unknown keys {sorted(unknown)}")
    return BTOP_LINE.sub(lambda m: f'theme[{m.group(1)}]="{over.get(m.group(1), m.group(2))}"', base_text)


def fit_btop(text, flat):
    glasses = tuple(flat[f"glass_{k}"] for k in ("base", "raised", "sunken", "deep"))
    colors = {k: v.lower() for k, v in BTOP_LINE.findall(text)}
    colors["main_bg"] = flat["glass_base"]
    for key, floor in BTOP_FLOORS.items():
        ground = colors["selected_bg"] if key == "selected_fg" else colors["main_bg"]
        inks = (flat["ink_light"], flat["ink_dark"])
        toward = max(inks, key=lambda ink: contrast(ink, ground)) if key == "selected_fg" else flat["text_base"]
        colors[key] = step_until(
            colors[key], toward, lambda c: glass_gap(c, glasses) >= 10 and contrast(c, ground) >= floor,
        )
    return BTOP_LINE.sub(lambda m: f'theme[{m.group(1)}]="{colors[m.group(1)]}"', text)


def merge_override(name, content, ov_text):
    # An override merges by its format; one in no mergeable format, such as
    # chromium.theme's single "r,g,b" line, replaces the file.
    suffix = Path(name).suffix
    if name == "btop.theme":
        return merge_btop_text(content, ov_text)
    if suffix == ".json":
        return json.dumps(deep_merge_json(json.loads(content), json.loads(ov_text)), indent=2) + "\n"
    if suffix == ".css":
        return content.rstrip() + "\n\n/* Theme override */\n" + ov_text.lstrip()
    if suffix in (".toml", ".colors"):
        return merge_sections_text(content, ov_text)
    return ov_text


def generate_files(theme_dir, contract_only=False, portable=False):
    theme_dir = Path(theme_dir).resolve()
    slug = theme_dir.name
    name_file = theme_dir.parent / "theme.name"
    if slug == "theme" and name_file.is_file():
        slug = name_file.read_text().strip() or slug
    raw, named = materials.settings(theme_dir)
    contract, flat = resolve_material(raw, slug, portable)
    files = {
        "theme.json": json.dumps(contract, indent=2) + "\n",
        "theme.css": render_template("theme.css.tpl", flat),
    }
    # A locally authored film may have no generated kit styles yet. Fill
    # only Omarchy's empty placeholders, never an author's own stylesheet.
    if contract_only and not materials.is_film(theme_dir, raw, named):
        return contract, files

    # obsidian.css carries the contract itself, the way any Electron app
    # injects theme.css, and maps the app's variables onto it.
    flat = {**flat, "theme_css": files["theme.css"].rstrip()}
    overrides = theme_dir / "overrides"
    for out_name, _ in TARGETS:
        if contract_only:
            if out_name not in ("gtk.css", "gtk3.css"):
                continue
            current = theme_dir / out_name
            if current.exists() and current.read_text().strip() not in ("", "/* Dresscode GTK placeholder */"):
                continue
        content = render_template(f"{out_name}.tpl", flat)
        ov = overrides / out_name
        if ov.is_file():
            content = merge_override(out_name, content, ov.read_text())
        if out_name == "btop.theme":
            content = fit_btop(content, flat)
        files[out_name] = content
    return contract, files


def check_css_against_contract(css_text, contract, label, allow_window_bg_props=False):
    problems = []
    glasses = tuple(contract["glass"][k] for k in ("base", "raised", "sunken", "deep"))
    clean = re.sub(r"/\*.*?\*/", "", css_text, flags=re.S)
    for lineno, line in enumerate(clean.splitlines(), 1):
        prop = line.split(":", 1)[0].strip() if ":" in line else ""
        if allow_window_bg_props and prop in GTK_WINDOW_BGS:
            continue
        if "backdrop-filter" in line and "none" not in line:
            problems.append(f"{label}:{lineno}: backdrop-filter over compositor glass is forbidden")
        if prop == "box-shadow" and "none" not in line:
            # Flag blurred outer box-shadows (non-inset with 3rd length > 0)
            for part in line.split(":", 1)[1].split(","):
                p = part.strip()
                if p.startswith("inset"):
                    continue
                nums = re.findall(r"(-?\d+(?:\.\d+)?)px", p)
                if len(nums) >= 3 and float(nums[2]) > 0:
                    problems.append(f"{label}:{lineno}: blurred outer box-shadow over glass ({p})")
        for grad in re.findall(r"linear-gradient\(([^)]*)\)", line):
            stops = [h.lower() for h in HEX_RE.findall(grad)]
            for a, b in zip(stops, stops[1:]):
                if ramp_gap(a, b, glasses) < 10:
                    problems.append(f"{label}:{lineno}: gradient {a} -> {b} passes {ramp_gap(a, b, glasses)}/255 from a glass shade")
        if prop.startswith("--omarchy-glass"):
            continue
        for m in HEX_RE.finditer(line):
            h = m.group(0).lower()
            if glass_gap(h, glasses) < 10 and prop not in ("background", "--background") and "glass" not in line:
                # For gtk.css / t3code.css solid properties, check exact glass collision (< 10/255)
                if prop in ("color", "border-color", "outline-color"):
                    continue
                problems.append(f"{label}:{lineno}: {h} is {glass_gap(h, glasses)}/255 from a glass shade")
        for m in RGBA_RE.finditer(line):
            r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
            a = float(m.group(4)) if m.group(4) is not None else 1.0
            fg_hex = rgb_to_hex((r, g, b))
            if a >= 0.99:
                if glass_gap(fg_hex, glasses) < 10:
                    problems.append(f"{label}:{lineno}: {m.group(0)} is within 10/255 of a glass shade")
            elif prop in ("background", "background-color"):
                # Composite translucent fills over glass.base and glass.sunken
                for gname in ("base", "sunken"):
                    comp = blend(contract["glass"][gname], fg_hex, a)
                    if glass_gap(comp, glasses) <= 3:
                        problems.append(f"{label}:{lineno}: {m.group(0)} over glass.{gname} composites to {comp} (within 3/255 of glass)")
    return problems


def verify_theme(theme_dir):
    theme_dir = Path(theme_dir).resolve()
    contract, files = generate_files(theme_dir)
    problems = []
    glasses = tuple(contract["glass"][k] for k in ("base", "raised", "sunken", "deep"))
    surfaces = tuple(contract["surface"][k] for k in ("base", "hover", "selected", "muted", "overlay"))
    planes = (*glasses, *surfaces)

    raw, _ = materials.settings(theme_dir)
    bg = contract["glass"]["base"]
    for key, floor in PALETTE_FLOORS.items():
        ink = normalize_hex(raw.get(key), None)
        if ink and contrast(ink, bg) < floor:
            problems.append(f"{theme_dir.name}/colors.toml: {key} ({ink}) on background {bg} = {contrast(ink, bg):.4f} < {floor}")

    # Guarantee 1: Glass gap >= 10/255
    for k, v in contract["surface"].items():
        if glass_gap(v, glasses) < 10:
            problems.append(f"{theme_dir.name}: surface.{k} ({v}) gap {glass_gap(v, glasses)} < 10")
    for k in ("base", "control", "selected"):
        v = contract["line"][k]
        if glass_gap(v, glasses) < 10:
            problems.append(f"{theme_dir.name}: line.{k} ({v}) gap {glass_gap(v, glasses)} < 10")
    for k in ("soft",):
        v = contract["accent"][k]
        if glass_gap(v, glasses) < 10:
            problems.append(f"{theme_dir.name}: accent.{k} ({v}) gap {glass_gap(v, glasses)} < 10")
    for k, v in contract["status"].items():
        if glass_gap(v, glasses) < 10:
            problems.append(f"{theme_dir.name}: status.{k} ({v}) gap {glass_gap(v, glasses)} < 10")

    # Guarantee 2: Text >= 4.5:1 on every glass & surface
    for tk in ("base", "muted"):
        tv = contract["text"][tk]
        for p in planes:
            if contrast(tv, p) < 4.5:
                problems.append(f"{theme_dir.name}: text.{tk} ({tv}) on {p} = {contrast(tv, p):.2f} < 4.5")
    for p in (*planes, contract["accent"]["soft"]):
        if contrast(contract["text"]["accent"], p) < 4.5:
            problems.append(f"{theme_dir.name}: text.accent on {p} = {contrast(contract['text']['accent'], p):.2f} < 4.5")
    if contrast(contract["text"]["onAccent"], contract["accent"]["fill"]) < 4.5:
        problems.append(f"{theme_dir.name}: text.onAccent on accent.fill = {contrast(contract['text']['onAccent'], contract['accent']['fill']):.2f} < 4.5")

    for hk, hv in (*contract["syntax"].items(), *((k, v) for k, v in contract["status"].items() if "Surface" not in k)):
        for p in (*glasses, contract["surface"]["base"]):
            if contrast(hv, p) < 4.5:
                problems.append(f"{theme_dir.name}: {hk} ({hv}) on {p} = {contrast(hv, p):.2f} < 4.5")

    # Guarantee 3: Controls >= 3:1
    for ck, cv in (("line.control", contract["line"]["control"]), ("focus", contract["focus"])):
        for p in (contract["glass"]["base"], contract["surface"]["base"]):
            if contrast(cv, p) < 3.0:
                problems.append(f"{theme_dir.name}: {ck} ({cv}) on {p} = {contrast(cv, p):.2f} < 3.0")

    shell = tomllib.loads(files["shell.toml"])
    for name in ("bar", "menu", "launcher"):
        section = shell[name]
        ground = section["background"]
        if name == "bar":
            ink = section["active"]
        else:
            ground = blend(ground, section["selected-background"], section["selected-background-alpha"])
            ink = section["selected-text"]
        if contrast(ink, ground) < 4.5:
            problems.append(f"{theme_dir.name}/shell.toml: {name} active text {ink} on {ground} = {contrast(ink, ground):.2f} < 4.5")

    # Check emitted t3code.json
    t3 = json.loads(files["t3code.json"])
    cols = t3["colors"]
    for k in ("surface", "surfaceRaised", "surfaceOverlay", "toolbarControl", "toolbarControlHover",
              "secondary", "muted", "codeBackground", "sidebarControlSurface", "sidebarRowHover",
              "sidebarRowActive", "sidebarRowSelected", "messageSurface", "accentSurface",
              "errorSurface", "warningSurface", "updateSurface"):
        if glass_gap(cols[k], glasses) < 10:
            problems.append(f"{theme_dir.name}/t3code.json: {k} ({cols[k]}) gap {glass_gap(cols[k], glasses)} < 10")
    for fg, bg in (
        ("text", "canvas"), ("text", "surface"), ("textMuted", "canvas"), ("textMuted", "surface"),
        ("toolbarForeground", "toolbar"), ("toolbarControlForeground", "toolbarControl"),
        ("secondaryForeground", "secondary"), ("mutedForeground", "muted"),
        ("placeholder", "surface"), ("accentForeground", "accent"),
        ("errorForeground", "errorSurface"), ("warningForeground", "warningSurface"),
        ("updateForeground", "updateSurface"), ("accentSurfaceForeground", "accentSurface"),
        ("messageForeground", "messageSurface"), ("messageActionForeground", "messageAction"),
        ("codeForeground", "codeBackground"), ("searchMatchForeground", "searchMatchBackground"),
        ("searchMatchActiveForeground", "searchMatchActiveBackground"),
        ("sidebarForeground", "sidebar"), ("sidebarMutedForeground", "sidebar"),
        ("terminalForeground", "terminalBackground"),
    ):
        if contrast(cols[fg], cols[bg]) < 4.5:
            problems.append(f"{theme_dir.name}/t3code.json: {fg}/{bg} = {contrast(cols[fg], cols[bg]):.2f} < 4.5")

    # Check emitted btop.theme
    btop = dict(BTOP_LINE.findall(files["btop.theme"]))
    if btop.get("main_bg") != contract["glass"]["base"]:
        problems.append(f"{theme_dir.name}/btop.theme: main_bg {btop.get('main_bg')} is not glass.base")
    for bk, floor in BTOP_FLOORS.items():
        ground = "selected_bg" if bk == "selected_fg" else "main_bg"
        if bk not in btop:
            problems.append(f"{theme_dir.name}/btop.theme: missing {bk}")
            continue
        if glass_gap(btop[bk], glasses) < 10:
            problems.append(f"{theme_dir.name}/btop.theme: {bk} ({btop[bk]}) gap {glass_gap(btop[bk], glasses)} < 10")
        if contrast(btop[bk], btop[ground]) < floor:
            problems.append(f"{theme_dir.name}/btop.theme: {bk}/{ground} = {contrast(btop[bk], btop[ground]):.2f} < {floor}")
    # CPU graph gradient must stay hue-coherent (never jump > 45 deg between stops)
    def _hsv(h):
        r, g, b = hex_to_rgb(h)
        return colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
    for a_key, b_key in (("cpu_start", "cpu_mid"), ("cpu_mid", "cpu_end")):
        ha, sa, _ = _hsv(btop[a_key])
        hb, sb, _ = _hsv(btop[b_key])
        if sa > 0.15 and sb > 0.15:
            dh = min(abs(ha - hb), 1.0 - abs(ha - hb)) * 360.0
            if dh > 45.0:
                problems.append(f"{theme_dir.name}/btop.theme: {a_key}->{b_key} hue jump {dh:.1f}deg > 45deg")

    # Check emitted gtk.css and t3code.css
    problems.extend(check_css_against_contract(files["gtk3.css"], contract, f"{theme_dir.name}/gtk3.css"))
    problems.extend(check_css_against_contract(files["gtk.css"], contract, f"{theme_dir.name}/gtk.css", allow_window_bg_props=True))
    problems.extend(check_css_against_contract(files["t3code.css"], contract, f"{theme_dir.name}/t3code.css", allow_window_bg_props=False))
    problems.extend(check_css_against_contract(files["obsidian.css"], contract, f"{theme_dir.name}/obsidian.css"))

    # Every other app file: it parses, every color it paints is a glass shade
    # or 10/255 clear of all of them, and every ink keeps its floor on its ground.
    for name, read in APP_READERS.items():
        label = f"{theme_dir.name}/{name}"
        try:
            colors, pairs = read(files[name])
        except (ValueError, KeyError, configparser.Error) as e:
            problems.append(f"{label}: does not parse: {e}")
            continue
        for c in colors:
            if 0 < glass_gap(c, glasses) < 10:
                problems.append(f"{label}: {c} is {glass_gap(c, glasses)}/255 from a glass shade")
        for what, ink, ground, floor in pairs:
            if contrast(ink, ground) < floor:
                problems.append(f"{label}: {what} ({ink} on {ground}) = {contrast(ink, ground):.2f} < {floor}")
    return problems


# VS Code keys named foreground that draw lines, not text: 3:1, as line.control.
VSCODE_LINES = ("editorRuler.foreground", "textSeparator.foreground")


def read_vscode(text):
    doc = json.loads(text)
    cols = doc["colors"]
    editor = cols["editor.background"]
    pairs = []
    for key, ink in cols.items():
        area = key.split(".")[0]
        if key.startswith("terminal.ansi") and key != "terminal.ansiBlack":
            pairs.append((key, ink, cols["terminal.background"], 4.5))
        elif key in VSCODE_LINES:
            pairs.append((key, ink, editor, 3.0))
        elif key.lower().endswith("foreground"):
            ground = cols.get(key[:-10] + ("Background" if key.endswith("Foreground") else "background"))
            pairs.append((key, ink, ground or cols.get(f"{area}.background", editor), 4.5))
    inks = [v if isinstance(v, str) else v["foreground"] for v in doc["semanticTokenColors"].values()]
    inks += [t["settings"]["foreground"] for t in doc["tokenColors"] if "foreground" in t["settings"]]
    for ink in inks:
        for ground in ("editor.background", "editor.lineHighlightBackground"):
            pairs.append((f"syntax on {ground}", ink, cols[ground], 4.5))
    return [*cols.values(), *inks], pairs


# Helix scopes drawn as lines rather than text keep 3:1, as line.control does.
HELIX_LINES = ("ui.window", "ui.virtual.indent-guide", "ui.virtual.whitespace", "ui.menu.scroll")


def read_helix(text):
    doc = tomllib.loads(text)
    palette = doc.pop("palette")
    pairs = []
    for scope, style in doc.items():
        style = {"fg": style} if isinstance(style, str) else style
        ground = palette[style.get("bg", "base")]
        if "fg" in style:
            pairs.append((scope, palette[style["fg"]], ground, 3.0 if scope in HELIX_LINES else 4.5))
        elif "bg" in style:
            pairs.append((scope, palette["text"], ground, 4.5))
    return list(palette.values()), pairs


# Claude Code paints these behind text; rate-limit bars and inverse text hold no
# body text over the terminal, so they carry only the glass rule, and borders
# keep 3:1, as line.control does.
CLAUDE_FILLS = (
    "diffAdded", "diffRemoved", "diffAddedDimmed", "diffRemovedDimmed", "diffAddedWord", "diffRemovedWord",
    "userMessageBackground", "userMessageBackgroundHover", "composerSidebarBackground",
    "bashMessageBackgroundColor", "memoryBackgroundColor", "selectionBg",
)
CLAUDE_UNTEXTED = ("rate_limit_fill", "rate_limit_empty", "inverseText")
CLAUDE_LINES = ("promptBorder", "promptBorderShimmer", "bashBorder")


def read_claude(text):
    cols = json.loads(text)["overrides"]
    pairs = [(k, cols["text"], cols[k], 4.5) for k in CLAUDE_FILLS]
    for k, ink in cols.items():
        if k not in CLAUDE_FILLS and k not in CLAUDE_UNTEXTED:
            floor = 3.0 if k in CLAUDE_LINES else 4.5
            pairs += [(k, ink, cols[g], floor) for g in ("inverseText", "userMessageBackground")]
    pairs.append(("inverseText", cols["inverseText"], cols["text"], 4.5))
    return list(cols.values()), pairs


def read_qtengine(text):
    ini = configparser.ConfigParser(interpolation=None)
    ini.optionxform = str
    ini.read_string(text)
    hex_of = lambda v: rgb_to_hex(map(int, v.split(",")))
    colors, pairs = [], []
    for name in ini.sections():
        sec = {k: hex_of(v) for k, v in ini[name].items() if re.fullmatch(r"\d+,\d+,\d+", v)}
        colors += sec.values()
        for k, ink in sec.items():
            if name == "WM" and k.endswith("Foreground"):
                pairs.append((f"[WM] {k}", ink, sec[k.replace("Foreground", "Background")], 4.5))
            elif name.startswith("Colors:"):
                if k.startswith("Foreground"):
                    pairs += [(f"[{name}] {k} on {g}", ink, sec[g], 4.5) for g in ("BackgroundNormal", "BackgroundAlternate")]
                elif k.startswith("Decoration"):
                    pairs.append((f"[{name}] {k}", ink, sec["BackgroundNormal"], 3.0))
    return colors, pairs


def read_chromium(text):
    if not re.fullmatch(r"\d{1,3},\d{1,3},\d{1,3}\n", text):
        raise ValueError(f"not one r,g,b line: {text!r}")
    return [rgb_to_hex(map(int, text.split(",")))], []


# Obsidian's inks over its planes, through the --omarchy-* variables the file
# itself declares.
OBSIDIAN_INKS = (
    "text-normal", "text-muted", "text-faint", "text-accent", "text-error", "text-warning", "text-success",
    "link-color", "icon-color", "h1-color", "h2-color", "h3-color", "h4-color", "h5-color", "h6-color",
)
OBSIDIAN_PLANES = (
    "background-primary", "background-primary-alt", "background-secondary", "background-secondary-alt",
    "background-modifier-form-field", "modal-background", "menu-background",
)
OBSIDIAN_CODE = ("code-normal", "code-comment", "code-keyword", "code-function", "code-string", "code-value",
                 "code-property", "code-tag", "code-important", "code-operator", "code-punctuation")
OBSIDIAN_PAIRS = (
    *((ink, plane, 4.5) for ink in OBSIDIAN_INKS for plane in OBSIDIAN_PLANES),
    *((ink, plane, 4.5) for ink in OBSIDIAN_CODE for plane in ("code-background", "background-primary")),
    *(("text-normal", g, 4.5) for g in ("background-modifier-hover", "background-modifier-active-hover",
                                       "text-selection", "text-highlight-bg", "background-modifier-error",
                                       "background-modifier-success")),
    ("text-on-accent", "interactive-accent", 4.5),
    ("text-on-accent", "interactive-accent-hover", 4.5),
    ("tooltip-color", "tooltip-background", 4.5),
    ("tag-color", "tag-background", 4.5),
    ("checkbox-marker-color", "checkbox-color", 4.5),
    ("background-modifier-border-focus", "background-primary", 3.0),
    ("checkbox-border-color", "background-primary", 3.0),
)


def read_obsidian(text):
    if text.count("{") != text.count("}"):
        raise ValueError("unbalanced braces")
    omarchy = dict(re.findall(r"(--omarchy-[\w-]+):\s*(#[0-9a-f]{6});", text))
    mapped = {k: omarchy[v] for k, v in re.findall(r"--([\w-]+):\s*var\((--omarchy-[\w-]+)\);", text) if v in omarchy}
    pairs = [(f"--{ink} on --{ground}", mapped[ink], mapped[ground], floor) for ink, ground, floor in OBSIDIAN_PAIRS]
    return list(mapped.values()), pairs


APP_READERS = {
    "vscode-theme.json": read_vscode,
    "helix.toml": read_helix,
    "claude.json": read_claude,
    "qtengine.colors": read_qtengine,
    "chromium.theme": read_chromium,
    "obsidian.css": read_obsidian,
}


def main():
    ap = argparse.ArgumentParser(description="Build and verify Dresscode themes from colors.toml.")
    ap.add_argument("themes", nargs="*", help="Theme directories containing colors.toml")
    ap.add_argument("--portable", action="store_true", help="ignore the local animation toggle when sharing a theme")
    ap.add_argument("--standalone", action="store_true", help="include app files even if a stock theme of this name is installed")
    ap.add_argument("--contract", action="store_true", help="Emit only theme.json and theme.css")
    ap.add_argument("--check", action="store_true", help="Verify contract guarantees without writing")
    ap.add_argument("--app", help="With --check and --theme, audit a third-party app CSS file")
    ap.add_argument("--theme", help="Theme directory for --app check")
    args = ap.parse_args()

    if args.app:
        if not args.theme:
            ap.error("--app requires --theme <theme-dir>")
        raw, _ = materials.settings(args.theme)
        contract, _ = resolve_material(raw, Path(args.theme).resolve().name)
        problems = check_css_against_contract(Path(args.app).read_text(), contract, args.app)
        for p in problems:
            print(p, file=sys.stderr)
        sys.exit(1 if problems else 0)

    if not args.themes:
        ap.error("Provide one or more theme directories")

    failed = False
    for t in args.themes:
        tdir = Path(t)
        if not (tdir / "colors.toml").is_file():
            print(f"{t}: missing colors.toml", file=sys.stderr)
            failed = True
            continue
        if args.check:
            problems = verify_theme(tdir)
            if problems:
                failed = True
                for p in problems:
                    print(p, file=sys.stderr)
            else:
                print(f"{tdir.name}: OK")
        else:
            _, files = generate_files(tdir, contract_only=args.contract, portable=args.portable)
            stock = STOCK_THEMES / tdir.resolve().name
            for name, stock_wins in TARGETS:
                if name in files and not args.standalone and stock_wins and (stock / name).is_file():
                    files.pop(name, None)
                    (tdir / name).unlink(missing_ok=True)
            for name, content in files.items():
                materials.write_atomic(tdir / name, content)
            print(f"{tdir.name}: wrote {', '.join(files)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
