# Omarchy Live Themes

A live-theming toolkit, fourteen showcase themes, and live material upgrades
for 24 stock [Omarchy](https://omarchy.org) themes whose background is alive
and drawn around your windows, in the same frame as the windows. Windows turn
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

## Mix a theme and a shader

Open **Appearance → Theme + Shader** or run `tools/live-theme select`.
Up and down choose a palette and wallpaper. Left and right choose an effect.
Enter reviews the pair. Press Y to apply or Esc to cancel. **Original** keeps
the theme's own effect, including wallpaper-specific shaders. **Off** keeps
the wallpaper and disables Cinema effects for that copy.

The picker uses your installed copy of a bundled theme when available. It
preserves the chosen wallpaper when you change the effect. Each distinct
result gets its own folder under `~/.config/omarchy/themes/`. The source
stays editable. If neither live renderer is running, the selector renders a still. A
deferred render never applies itself. The standard theme switcher still
works as usual.

For a browser preview, try the [playground](https://seankd3.github.io/omarchy-live-themes/play/).
Select a theme and a shader, drag a palette window to test the response,
or copy a link to the pair. Stock wallpapers installed only on your
computer are unavailable to the site.

```sh
tools/live-theme list --json
tools/live-theme check liquid-glass --shader zen-pond
tools/live-theme preview liquid-glass --shader zen-pond
tools/live-theme package liquid-glass ./pond-glass --shader zen-pond --gallery
```

**For agents** the [shader guide](docs/shaders.md) covers writing a theme,
adding passes and exporting static, video and reactive versions. The
[Afterglow example](examples/afterglow) combines two feedback passes, a
texture, a surface and a frame.

To upgrade only the picker, run `./install --selector-only`. This retires
the recorded Studio files and menu entry without changing the engine,
selected theme or saved versions. No editing server is required.

## Material icon sets

Three app icon sets that follow every theme: `glass` (a frosted squircle with
a lens highlight and a lit rim), `hud` (a chamfered obsidian tile with a lit
bevel and reticle ticks) and `porcelain` (a glazed ceramic tile with a silver
lip). Each one lays every glyph of Omarchy's papercraft set, about 180 apps, in
its tile. `./install` also tiles each installed app that papercraft does not
draw, from that app's own SVG or PNG, so no app icon is left unstyled.

The sets are Omarchy templates in its icon roles (`icon_main`, `icon_paper`,
`icon_contrast` and the rest), so one set takes the colors of whichever theme
is applied, including stock themes. `./install` puts them in
`~/.config/omarchy/icons/`. Pick one in the icon set switcher, or with
`omarchy icons set glass` (`hud`, `porcelain`, or `papercraft` to go back).

`tools/live-theme icons build` writes them again after Omarchy adds icons or
you install an app. `tools/live-theme icons list-gaps` lists the installed apps
papercraft does not draw, with the icon each one has, as a starting point for a
vector glyph sent upstream to Omarchy.

## Install

[Try the playground](https://seankd3.github.io/omarchy-live-themes/play/)
in a browser, or clone the collection once for either desktop option.

```sh
git clone https://github.com/seankd3/omarchy-live-themes ~/omarchy-live-themes
```

### Try one theme on stock Omarchy

Each showcase theme includes a palette, a preview and a still wallpaper.
Link one from a trusted checkout and pick it with Super+Ctrl+T. This uses
Omarchy's own app templates and needs no build or new login.

```sh
mkdir -p ~/.config/omarchy/themes
ln -sT ~/omarchy-live-themes/themes/optical-prism ~/.config/omarchy/themes/optical-prism
```

The command leaves an existing theme alone. Keep the checkout while using
the link. To remove the trial, switch to another theme and unlink only the
link you created. You can also keep the link and install Cinema below.

### Animate wallpapers without loading a Hyprland plugin

On an existing Omarchy desktop, run `./install --wallpaper-only` from this
checkout. It adds **Appearance → Theme + Shader** and starts a user service
now and at graphical login. Select a theme and an effect. **Live wallpaper**
means the selector will keep the shader and its simulation running. **Off**
returns control to Omarchy. Keep the checkout in place.

This option uses the same GLSL and feedback buffers as the preview renderer.
It draws on a click-through Wayland layer below windows. It supports ambient
animation. Window geometry, drag reactions, dictation, glass and frame
shaders require the compositor plugin. A shader that depends entirely on
interaction can look still here. Only apply themes whose shaders you trust.

The service releases the layer for fullscreen, lock, sleeping screens, videos,
**No animations**, plain themes and the native Cinema plugin. It targets
30 frames per second on AC and 15 on battery, with a shader buffer up to
1920×1200 in landscape or 1200×1920 in portrait. A renderer crash leaves
Omarchy's wallpaper underneath. Change the effect or restart the service
to retry. This mode leaves the Hyprland startup configuration alone.

Requires Hyprland, GTK 4, gtk4-layer-shell, python-gobject, python-cairo,
uv and a GPU with desktop OpenGL 3.3. The installer checks the Python
bindings and resolves the pinned rendering dependencies with uv.

```sh
systemctl --user status omarchy-cinema-wallpaper
systemctl --user disable --now omarchy-cinema-wallpaper
systemctl --user enable --now omarchy-cinema-wallpaper
```

### Add motion, glass and the selector

Run `~/omarchy-live-themes/install` for the theme collection, stock theme
overlays, selector, app hooks and native Hyprland plugin. It targets Omarchy
edge with Hyprland 0.57. CI builds the package on x86_64 and aarch64.
It starts at once. Pick a theme with Super+Ctrl+T or `omarchy theme set wii`.

Already installed a theme from the gallery? Cinema keeps its directory
and your edits. That copy takes precedence over the bundled theme and
updates separately. Voxtype keeps its own popup until you have a writable
user configuration and run the installer again.

### Update while you work

After pulling a trusted release, run `./install --update-engine` from the
checkout to update Cinema's renderer, lenses and materials without refreshing
the theme. Run `./install` for the full collection.
For a package install, update the package and run `hyprctl cinema update`.

The first install takes effect at once. The upgrade from the old single
plugin, and a change to Hyprland or the bridge itself, take effect at your
next normal login. You can keep working until then. Hyprland upgrades trigger a background
rebuild on a developer install. If that fails, rerun `./install --update-engine`
to see why.

For a compatible renderer, `hyprctl cinema` shows the running
`engine_generation`. It advances on replacement and stays put on a repeat
request or a rejected update. If preparation fails, the previous renderer
continues in this session. The local installer restores the previous engine
files on rejection. For a package install, correct the package before the
next login. The check covers loading and shader preparation. Native code
runs inside Hyprland, so only install builds you trust.

To keep Cinema off across updates, comment out its `dofile(...film.lua...)()`
line in `~/.config/hypr/hyprland.lua` while logged out of Hyprland. On
older installs, also comment out Cinema's `hl.plugin.load(...backdrop.so...)`
line if present. Updates still install the files. To enable Cinema again,
restore the `film.lua` line. It starts at once, with no login.
Editing these lines while the plugin is loaded can unload it mid-session.

Omarchy's own toggles tune it: *Glassy windows* or *Opaque windows*, and
*No animations*, which holds the backdrop still.

The Matrix rains its own code, or the text your Claude Code and Codex agents
write, read from their logs on this machine and kept only in memory. That is
off, since whatever an agent prints, secrets included, would show on your
desktop and in a screen share. To turn it on:
`systemctl --user enable --now omarchy-cinema-agents` (`disable --now` turns
it off).

## Uninstall

Log out, and from the console (step 2):
`~/omarchy-live-themes/install --uninstall`. It takes away what the install added
and only that, keeps what you changed since, and puts back the Voxtype settings
it changed. An overlaid stock theme returns to its stock appearance.
A separately installed theme stays selected. Saved versions remain in `~/.local/state/omarchy-cinema/versions/`. If removing Cinema also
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
too heavy down to smaller, then slower, then still. A driver hang can still
interrupt the session. `hyprctl cinema` shows what each monitor is doing.

## Make your own theme or add app support

Creating a new theme or wiring an open-source app into Omarchy Live Themes takes
minutes:

- **One CLI (`tools/live-theme`):**
  - `tools/live-theme new my-theme --light` (or `--dark`) scaffolds a working
    live theme with material tokens and a starter shader for the current contract.
  - `tools/live-theme check themes/my-theme` compiles the shader and verifies
    all four guarantees (glass gap >= 10/255, WCAG text >= 4.5:1, control
    contrast >= 3:1, zero-blur elevation).
  - `tools/live-theme build themes/my-theme` generates `theme.json`,
    `theme.css`, `gtk.css`, `btop.theme`, `t3code.json`, `t3code.css`,
    `shell.toml`, `shell.bar.toml`, `icons/`, and the app themes for
    Obsidian, VS Code, Qt, Chromium, Helix, and Claude Code from
    `colors.toml` alone.
  - `tools/live-theme publish optical-prism ../omarchy-optical-prism-theme` builds a
    local Git repository from the committed theme. Include a still wallpaper
    in `backgrounds/` and use `tools/theme-previews <slug>` to capture its preview. Test the repo
    with `omarchy theme install` in a clean profile.
  - `tools/live-theme check-app path/to/app.css` audits any third-party app's
    stylesheet against light (`wii`) and dark (`tron-legacy`) contracts.
- **Universal app protocol:** [docs/theme-protocol.md](docs/theme-protocol.md)
  documents `~/.local/state/omarchy/current/theme/theme.css` and `theme.json`
  with 10-line integration recipes for Electron/Web/Tailwind, GTK4, Qt/QML, and
  TUIs.
- **Drop-in coding agent prompts:**
  - [prompts/adopt-app.md](prompts/adopt-app.md): wire any open-source app to
    inherit every Omarchy theme automatically.
  - [prompts/create-theme.md](prompts/create-theme.md): design, build, verify,
    and publish a new live theme.
- **Upstream Omarchy plan:** [UPSTREAM.md](UPSTREAM.md) details how this
  integrates cleanly into Omarchy core and `omarchy-pkgs`.

The [playground](https://seankd3.github.io/omarchy-live-themes/play/) draws a
live theme in the browser around windows you drag, with nothing installed: pick
a palette and shader independently. Load your own repo by its
GitHub URL, and give it the topic `omarchy-live-theme` (or `omarchy-cinema`) to
list it there. The second line of `backdrop.frag` names the theme, up to its
first colon or full stop: `// Tron Legacy: the Grid. ...`.

`tools/live-theme preview <theme-dir>` renders the shader off screen.
Larger jobs wait for an idle desktop
(`tools/yield`). [SPEC.md](SPEC.md) is the design and [the shader contract](https://seankd3.github.io/omarchy-live-themes/play/contract.html)
(`plugin/contract.glsl`) lists everything a shader can read.

## Credits

These themes are fan homages. Iron Man and J.A.R.V.I.S. (Marvel), Tron:
Legacy (Disney), Oblivion (Universal Pictures), Neon Genesis Evangelion
(khara), The Matrix (Warner Bros.), Tesla Roadster (Tesla) and Wii (Nintendo) belong to
their owners. This project is not affiliated with or endorsed by any of
them, and ships no film imagery. Still backgrounds for the original
scenes come from the same shaders as the live desktop. Nancy Grace Roman uses astronomical images from
the Roman and James Webb space telescopes. `tools/folders.py` draws the folder
icons. The Matrix's `glyphs.png` is JetBrains Mono (SIL Open Font License 1.1)
drawn by `tools/glyphs.py`.

MIT licence (LICENSE).
