# /// script
# dependencies = ["pillow"]
# ///
"""Embed tiny RGBA sprites and lookup tables without a new engine API."""
import re
import sys
from pathlib import Path

from PIL import Image

remaining = 1024
for path in map(Path, sys.argv[1:]):
    name = path.stem
    if not re.fullmatch("[a-z][a-zA-Z0-9]*", name):
        sys.exit(f"{path}: use a lowercase initial and only letters and digits")
    with Image.open(path, formats=["PNG"]) as image:
        w, h = image.size
        remaining -= w*h
        if remaining < 0:
            sys.exit("assets exceed 1024 total pixels. Use backgrounds/ for full-size images")
        data = image.convert("RGBA").tobytes()
        words = ",".join(f"0x{int.from_bytes(data[i:i+4], 'little'):08x}u" for i in range(0, len(data), 4))
        print(f"""vec4 {name}Texture(vec2 uv) {{
    const highp uint rgba[{w*h}] = uint[]({words});
    ivec2 p = ivec2(clamp(floor(uv * vec2({w},{h})), vec2(0), vec2({w-1},{h-1})));
    highp uint c = rgba[p.y * {w} + p.x];
    return vec4((uvec4(c) >> uvec4(0, 8, 16, 24)) & 255u) / 255.0;
}}""")
