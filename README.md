# Dresscode

A designer writes one page of rules, and the whole computer becomes that
design. That means every window, bar, menu, app and web page, without anyone
asking the app makers.

The name says who is in charge: the person at the computer picks the dress
code, and every app dresses to it.

Today it is a live-theming toolkit for [Omarchy](https://omarchy.org),
fourteen showcase themes, and live material upgrades for 24 stock Omarchy
themes whose background is alive and drawn around your windows, in the same
frame as the windows. Windows turn
to glass with their text kept solid, and Files, its folders, btop, T3 Code,
the shell bar, and the dictation popup take the theme's full material look.
The world keeps moving while you can see it, and holds still with *No
animations*.

## Live in motion

| | |
|---|---|
| ![Tron Legacy live](assets/tron-legacy-live.gif) **Tron Legacy** in motion | ![Wii live](assets/wii-live.gif) **Wii** in motion |
| ![Dictation OSD live](assets/dictation-osd-live.gif) **Themed dictation OSD** | |

The [theme families](themes/families.toml) group related palettes and effects.

## Showcase worlds

| | |
|---|---|
| ![Jarvis](themes/jarvis/preview.png) **Jarvis** (Iron Man) | ![Tron Legacy](themes/tron-legacy/preview.png) **Tron Legacy** |
| ![Oblivion](themes/oblivion/preview.png) **Oblivion** | ![Evangelion](themes/evangelion/preview.png) **Evangelion** |
| ![The Matrix](themes/the-matrix/preview.png) **The Matrix** | ![Roadster](themes/roadster/preview.png) **Roadster** (the 2026 Tesla Roadster's UI) |
| ![Wii](themes/wii/preview.png) **Wii** (Nintendo Wii System Menu) | ![Nancy Grace Roman](themes/nancy-grace-roman/preview.png) **Nancy Grace Roman** (NASA Roman & JWST deep-space mosaics with twinkling starlight glass) |

## Showcase materials

| | |
|---|---|
| ![Liquid Glass](themes/liquid-glass/preview.png) **Liquid Glass** (optical frosted crystal & chromatic rims) | ![Ferrofluid](themes/ferrofluid/preview.png) **Ferrofluid** (heavy black magnetic fluid that heaves toward nearby windows) |
| ![Zen Pond](themes/zen-pond/preview.png) **Zen Pond** (a shallow-water pond over an ink-jade bed, with koi under the glass) | ![Optical Prism](themes/optical-prism/preview.png) **Optical Prism** (flint glass on an anodized optical bench) |
| ![Drafting Table](themes/drafting-table/preview.png) **Drafting Table** (archival vellum and a non-photo-blue grid) | ![Tektronix](themes/tektronix/preview.png) **Tektronix** (an oscilloscope graticule in P31 phosphor) |

## Upgraded stock Omarchy themes (24)

Every stock Omarchy theme gets a live world, its own `backdrop.frag` or a lens
from `lenses/` named in `colors.toml` (`lens = "oil-brushstrokes"`), material
tokens in `colors.toml`, custom folder silhouette, and themed dictation popup. `./install`
overlays them through `~/.config/omarchy/themes/` (keeping each stock theme's
editor themes and skipping hardware-gated themes on non-matching machines), and
`./install --uninstall` restores pure stock Omarchy cleanly.

- **Flagship dark:** `tokyo-night`, `catppuccin`, `nord`, `gruvbox`
- **Light and paper:** `catppuccin-latte`, `flexoki-light`, `rose-pine`, `lupine`, `white`
- **Botanical and warm dark:** `everforest`, `kanagawa`, `jade-horse`, `miasma`, `ristretto`
- **Sci-fi, retro and atmospheric:** `lumon`, `retro-82`, `hackerman`, `starship`, `ethereal`
- **Monochrome, obsidian and tactical:** `matte-black`, `vantablack`, `solitude`, `last-horizon`, `anduril-bluechip`

## Write your own

Start with a palette. To give every window a custom edge, drop
[Borrowed Light](docs/examples/borrowed-light.glsl) beside `colors.toml`
as `frame.glsl`. It picks up the light just outside each window and brightens
with focus. Share that one file with another designer. Their wallpaper,
palette and backdrop still set the scene.

Dresscode draws the edge in Hyprland, so apps need no changes. Standard
GTK 3 and GTK 4 controls also pick up styling through GTK. Apps that draw
their own controls can keep their own look inside the window.

The [shader guide](docs/shaders.md) covers writing and previewing both shaders.

## Install

Clone the collection once for any of the options below.

```sh
git clone https://github.com/seankd3/dresscode ~/dresscode
```

### Native Superthemes

**Wii Native**, **Tron Legacy Native** and **Norrsken Native** use Omarchy's
own `theme.toml` support. Each folder is self-contained. No Dresscode
installation is needed.

| [Wii Native](superthemes/wii-native/theme.toml) | [Tron Legacy Native](superthemes/tron-legacy-native/theme.toml) | [Norrsken Native](superthemes/norrsken-native/theme.toml) |
| --- | --- | --- |
| ![Wii with the menu and bottom dock](superthemes/wii-native/preview.png) | ![Tron Legacy with an amber focused window](superthemes/tron-legacy-native/preview.png) | ![Norrsken with the polar compass, aurora menu and glowing horizon](superthemes/norrsken-native/preview.png) |

On a build with Supertheme support, link any of them and pick them with
Super+Ctrl+T. Omarchy treats linked themes as local files, so only link a
checkout you trust. The names keep existing editions available.

```sh
mkdir -p ~/.config/omarchy/themes
ln -sT ~/dresscode/superthemes/wii-native ~/.config/omarchy/themes/wii-native
ln -sT ~/dresscode/superthemes/tron-legacy-native ~/.config/omarchy/themes/tron-legacy-native
ln -sT ~/dresscode/superthemes/norrsken-native ~/.config/omarchy/themes/norrsken-native
```

Omarchy switches the frame artwork with focus. Its wallpaper player loops
the silver waves, the Grid or the aurora horizon independently of the windows
and uses the matching still on battery or with animations off. Dragging windows
leaves no trail. To remove any of these themes, switch away and unlink its
shortcut.

### Try one theme on stock Omarchy

Each showcase theme includes a palette, a preview and a still wallpaper.
Link one from a trusted checkout and pick it with Super+Ctrl+T. This uses
Omarchy's own app templates and needs no build or new login.

```sh
mkdir -p ~/.config/omarchy/themes
ln -sT ~/dresscode/themes/optical-prism ~/.config/omarchy/themes/optical-prism
```

The command leaves an existing theme alone. Keep the checkout while using
the link. To remove the trial, switch to another theme and unlink only the
link you created. You can also keep the link and install Cinema below.

### Add motion and glass

Run `~/dresscode/install` for the theme collection, stock theme
overlays, app hooks and native Hyprland plugin. It targets Omarchy
edge with Hyprland 0.57.
It starts at once. Pick a theme with Super+Ctrl+T or `omarchy theme set wii`.

Already installed a theme from the gallery? Cinema keeps its directory
and your edits. That copy takes precedence over the bundled theme and
updates separately. Voxtype keeps its own popup until you have a writable
user configuration and run the installer again.

### Update while you work

After pulling a trusted release, run `./install --update-engine` from the
checkout to update Cinema's renderer, lenses and materials without refreshing
the theme. Run `./install` for the full collection.

The first install takes effect at once. The upgrade from the old single
plugin, and a change to Hyprland or the bridge itself, take effect at your
next normal login. You can keep working until then. Hyprland upgrades trigger a background
rebuild on a developer install. If that fails, rerun `./install --update-engine`
to see why.

For a compatible renderer, `hyprctl cinema` shows the running
`engine_generation`. It advances on replacement and stays put on a repeat
request or a rejected update. If preparation fails, the previous renderer
continues in this session. The local installer restores the previous engine
files on rejection. The check covers loading and shader preparation. Native code
runs inside Hyprland, so only install builds you trust.

To keep Cinema off across updates, comment out its `dofile(...film.lua...)()`
line in `~/.config/hypr/hyprland.lua` while logged out of Hyprland. On
older installs, also comment out Cinema's `hl.plugin.load(...backdrop.so...)`
line if present. Updates still install the files. To enable Cinema again,
restore the `film.lua` line. It starts at once, with no login.
Editing these lines while the plugin is loaded can unload it mid-session.

Omarchy's own toggles tune it: *Glassy windows* or *Opaque windows*, and
*No animations*, which holds the backdrop still.

## Uninstall

Log out, and from the console (step 2):
`~/dresscode/install --uninstall`. It takes away what the install added
and only that, keeps what you changed since, and puts back the Voxtype settings
it changed. An overlaid stock theme returns to its stock appearance.
A separately installed theme stays selected. If removing Cinema also
removes the selected theme, Omarchy switches to Tokyo Night.

## Materials

A theme's physical look is data. `material = "lacquer"` in `colors.toml`
picks one of the engine's `materials/*.toml` (paper, porcelain, metal,
phosphor, smoked, crystal, lacquer, liquid-glass, frosted, etched). Each is a
file of `colors.toml`'s own keys: glass, frost, elevation and motion, plus the
pane's surface (`tooth`, `specular`, `gloss`, `rim`, `refract`, `emission`).
Make your own in `~/.config/omarchy/materials/<name>.toml`. A theme can ship a
`material.toml` with `base = "liquid-glass"` and its own changes, and
`colors.toml` always has the last word. No C++ or Lua is needed
([SPEC.md](SPEC.md), "Materials").

Switching between live themes compiles none of Hyprland's shaders. The glass
reads the theme from one uniform block and cross-fades to the new look in
280 ms. Each monitor draws only as much as it must: Off under a fullscreen
window, Still when nothing moves, Paced for slow ambient motion (60 Hz on AC,
6 Hz on battery), Live while you drag. A GPU watchdog steps a film that is
too heavy down to slower, then smaller, then still. A driver hang can still
interrupt the session. `hyprctl cinema` shows what each monitor is doing.

## Make your own theme or add app support

Creating a new theme or wiring an open-source app into Dresscode takes
minutes:

- **One CLI (`tools/live-theme`):**
  - `tools/live-theme new my-theme --light` (or `--dark`) scaffolds a working
    live theme with a palette, backdrop and removable frame.
  - `tools/live-theme check themes/my-theme` compiles the shader and verifies
    all four guarantees (glass gap >= 10/255, WCAG text >= 4.5:1, control
    contrast >= 3:1, zero-blur elevation).
  - `tools/live-theme build themes/my-theme` generates `theme.json`,
    `theme.css`, `gtk.css`, `gtk3.css`, `btop.theme`, `t3code.json`, `t3code.css`,
    `shell.toml`, `shell.bar.toml`, `icons/`, and the app themes for
    Obsidian, VS Code, Qt, Chromium, Helix, and Claude Code from
    `colors.toml` alone.
  - `tools/theme-previews <slug>` captures a theme's preview.
  - `tools/live-theme check-app path/to/app.css` audits any third-party app's
    stylesheet against light (`wii`) and dark (`tron-legacy`) contracts.
- **Universal app protocol:** [docs/theme-protocol.md](docs/theme-protocol.md)
  documents `~/.local/state/omarchy/current/theme/theme.css` and `theme.json`
  with 10-line integration recipes for Electron/Web/Tailwind, GTK4, Qt/QML, and
  TUIs.

Keep working while you preview a theme. `tools/live-theme preview <theme-dir>`
renders a smaller image with the same layout. `tools/theme-previews <slug>`
captures a full-size desktop with four real apps on a slower hidden display.
Heavy benchmarks and captures above 2880×1800 still wait for an idle desktop.
[SPEC.md](SPEC.md) describes the design and [the shader contract](plugin/contract.glsl)
lists everything a shader can read.

## Credits

These themes are fan homages. Iron Man and J.A.R.V.I.S. (Marvel), Tron:
Legacy (Disney), Oblivion (Universal Pictures), Neon Genesis Evangelion
(khara), The Matrix (Warner Bros.), Tesla Roadster (Tesla) and Wii (Nintendo) belong to
their owners. This project is not affiliated with or endorsed by any of
them, and ships no film imagery. Still backgrounds for the original
scenes come from the same shaders as the live desktop. Nancy Grace Roman uses astronomical images from
the Roman and James Webb space telescopes. Norrsken Native's palette and planetary horizon base come from
[omarchy-norrsken-theme](https://github.com/erikrjohansson/omarchy-norrsken-theme)
(MIT License, Erik Johansson) and its clock uses Rajdhani (SIL Open Font License 1.1; see
[THIRD_PARTY_NOTICES.md](superthemes/norrsken-native/THIRD_PARTY_NOTICES.md)). `tools/folders.py` draws the folder
icons. The Matrix's `glyphs.png` is JetBrains Mono (SIL Open Font License 1.1)
drawn by `tools/glyphs.py`.

MIT licence (LICENSE).
