# Create a live theme

Use this brief with a coding agent in the project.

> Make a theme named NAME inspired by INSPIRATION. Read
> [the shader guide](../docs/shaders.md) and the generated contract header.
> Start with `tools/live-theme new ./SLUG --dark` or `--light`. Author
> `colors.toml` and `backdrop.frag`. Keep idle motion calm and respond to
> real window events. Keep text readable. Use palette inputs so the effect
> also works on another theme. Add optional passes, surfaces, frames and
> textures only where they improve the design.
>
> Run `check`, inspect the empty wallpaper and `--answers` shader diagnostic,
> test the effect on light and dark bases, and record raw `benchmark --json`
> results. Package a new folder with `--gallery` using Omarchy's own
> thumbnail generator. Never draw placeholder windows or substitute a mock
> desktop for a thumbnail. Report any unavailable check. Leave the active
> desktop alone unless explicitly asked to apply the result.
