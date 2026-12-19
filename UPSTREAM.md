# Live Themes and Omarchy

An Omarchy theme should look complete with a still wallpaper. With Cinema
installed, the same palette can light the glass, move the wallpaper and
respond to a window. Changing themes, turning animations off or making
windows opaque should work through the controls people already use.

## What to propose first

Start with a small, independently useful change to theme templates. A
selected menu row should keep readable text in dark and light themes.
Keep the theme's accent for the selection and use the foreground for its
label when the accent loses contrast. Test the *composited* row, including
selection opacity, against the selected text. Exercise all stock palettes
and show the actual menu with and without glass. Preserve explicit theme
overrides. This change can stand on its own without a new dependency.

For new theme values, start with an application that needs them. Keep
`colors.toml` as the author's input and derive the output in Omarchy's
existing template pass. Missing values must leave the stock result intact.
[The app protocol](docs/theme-protocol.md) describes the files this project
generates today. Adopting any of them in Omarchy is a separate decision.

## Keep the renderer optional

- A theme author can choose an installed lens and material by name.
  A palette-only theme needs neither. Keep native code in the engine
  package. Never resolve a shared library from a theme or IPC argument.
- A custom `backdrop.frag` is GPU code. Its contract and compiler checks
  catch errors, but a shader can still be expensive or hang a driver.
  A first distribution should prefer curated lenses and make the trust
  decision for third-party shaders explicit.
- Package the bridge and renderer together for the exact Hyprland build.
  Coordinate releases on both architectures. An exact package pin can
  otherwise delay a Hyprland update. Keep the collection, selector, app
  integrations and optional feeds out of the base installation.
- Leave the bridge in place for the session. A compatible renderer can
  update while windows stay open. A different bridge or Hyprland waits for
  a normal login. [The lifecycle](SPEC.md#shape) covers failure handling.

## Evidence for review

| Question | How to check |
| --- | --- |
| Does an interrupted update recover? | `tools/check-engine-install` |
| Do windows and motion survive an update or a rejected shader? | `tools/check-engine-reload` in nested Hyprland |
| Does changing themes leave the renderer responsive? | `tools/check-shader-reload` |
| Does the desktop settle and respect fullscreen? | `tools/check-governor` and `tools/check-watchdog` |
| Do the generated palettes and app styles hold up? | `tools/live-theme check` and `tools/check-selector` |
| Can an ordinary installation be removed cleanly? | `tools/fresh-user` |
| Can a gallery user add and remove Cinema without losing edits? | `tools/check-theme-upgrade` on Omarchy |
| What does rendering cost? | `tools/qa-desktop --all` and `tools/smoothness` on representative hardware |

Record the exact build, GPU, display size, scaling and power state with
measurements. Keep software previews separate from real compositor captures.
A passing package build alone cannot establish frame cost, legibility over
moving glass or power use. Report those gaps with the result.
