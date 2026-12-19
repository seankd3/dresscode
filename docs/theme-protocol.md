# Omarchy Theme Material Protocol (v1)

One tiny runtime contract so any desktop, Electron, web, GTK, Qt, or TUI app
automatically inherits every Omarchy theme's full look (colors, glass-safe
solid surfaces, radii, borders, elevation, and label typography) without
per-theme code.

## Who hears what

A theme gives general rules in `colors.toml`. Each listener below hears them
with no work for any one theme. "None" means the app's developer does nothing
at all: the kit the app is built on listens for it. Lines are a color and a
width.

| Listener | The app's work | Colors | Corners | Lines | Depth | Lettering | Motion |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Every window's frame, glass and shadow (the engine) | none | yes | yes | yes | yes | | yes |
| The bar, menus and notices (Omarchy's shell) | none | yes | yes | yes | no | no | no |
| GTK 4 and libadwaita apps | none | yes | yes | yes | yes | Files only | no |
| Terminal apps | none | yes | | | | | |
| Omarchy's own Qt Quick apps | none new: the `Theme` every one of them carries reads `colors.toml` and Hyprland's rounding | yes | yes | no | no | no | no |
| Qt Widgets apps (qtengine) | none | yes | no | color | no | no | no |
| GTK 3 apps | none | light or dark | no | no | no | no | no |
| Web pages and Electron apps, by the desktop's own settings | none | light or dark, no accent | no | no | no | no | no |
| An app that reads `theme.css` or `theme.json` (sections 1 to 5) | ten lines, once | yes | yes | yes | yes | yes | yes |
| VS Code, Helix, Claude Code | none, but a template here for each | yes | no | color | no | no | no |
| btop, Chrome's frame | none, but a file here for each | yes | no | no | no | no | no |
| Obsidian | none, but a template here | yes | yes | yes | yes | yes | yes |
| T3 Code | none, but a template here | yes | yes | yes | yes | no | yes |

Read from the templates and a running desktop on 2026-12-19. Every "no" is a
gap. Three things narrow it further:

- The engine draws only for a theme with a material, a lens or a
  `backdrop.frag`, and the corners of the shell and of Omarchy's apps follow
  what it sets. A theme with `radius` and nothing else gets no corners.
- All of it needs this project installed. Stock Omarchy ignores the rules.
- The rows that name an app are the debt, and so are the Files selectors in
  `gtk.css` and each theme's own `overrides/` and dictation popup.

## 1. Where the files live and when to reload

This project's theme-set hook writes two generated files on every theme
switch (for live themes and stock themes alike):

- `~/.local/state/omarchy/current/theme/theme.css` (CSS custom properties + `color-scheme`)
- `~/.local/state/omarchy/current/theme/theme.json` (identical values as JSON)

Watch `~/.local/state/omarchy/current/theme/theme.css` or `theme.json` (and
`~/.local/state/omarchy/current/theme.generation` when watching the directory)
for atomic renames, and re-read when the file changes. While standalone hooks
emit the contract on stock themes after `theme.generation` updates, watching
`theme.css` or `theme.json` avoids reading before the atomic rename completes.
If the file does not exist, keep your app's built-in default theme.

## 2. Schema

CSS custom property names follow the JSON path (`--omarchy-<section>-<key>`).

| JSON path | CSS property | Role |
| --- | --- | --- |
| `mode` | `color-scheme` | `"light"` or `"dark"` |
| `glass.base` | `--omarchy-glass-base` | Main window background (turns to compositor glass) |
| `glass.raised` | `--omarchy-glass-raised` | Secondary glass plane |
| `glass.sunken` | `--omarchy-glass-sunken` | Sidebar / recessed glass plane (deeper frost) |
| `glass.deep` | `--omarchy-glass-deep` | Deepest glass plane |
| `glass.amount` | `--omarchy-glass-amount` | Theme glass opacity (`0` clear to `1` solid) |
| `surface.base` | `--omarchy-surface-base` | Solid cards, inputs, code blocks, controls |
| `surface.hover` | `--omarchy-surface-hover` | Solid hover fill |
| `surface.selected` | `--omarchy-surface-selected` | Solid selected row/item fill |
| `surface.muted` | `--omarchy-surface-muted` | Solid secondary badge/chip fill |
| `surface.overlay` | `--omarchy-surface-overlay` | Solid popovers, menus, dialogs, tooltips |
| `text.base` | `--omarchy-text-base` | Primary body text |
| `text.muted` | `--omarchy-text-muted` | Secondary / caption text |
| `text.accent` | `--omarchy-text-accent` | Accent-colored text and links |
| `text.onAccent` | `--omarchy-text-on-accent` | Text placed on `accent.fill` |
| `accent.fill` | `--omarchy-accent-fill` | Primary action button fill |
| `accent.soft` | `--omarchy-accent-soft` | Tinted callout / message bubble fill |
| `focus` | `--omarchy-focus` | Focus ring and active selection outline |
| `line.base` | `--omarchy-line-base` | Subtle hairline dividers, tinted toward the accent |
| `line.control` | `--omarchy-line-control` | Interactive control and overlay borders, tinted toward the accent |
| `line.selected` | `--omarchy-line-selected` | Accent ring around a selected row on `surface.selected` |
| `line.width` | `--omarchy-line-width` | Border stroke width (`1px` or `2px`) |
| `status.{error,warning,success}` | `--omarchy-status-{error,warning,success}` | Semantic status text/icons (plus `*-surface`) |
| `syntax.{red,orange,yellow,green,cyan,blue,magenta}` | `--omarchy-syntax-{red,orange,…}` | Code and heading inks, each the palette hue moved only as far toward `text.base` as 4.5:1 needs |
| `ansi[0..15]` | — | 16 terminal colors |
| `shape.radius` | `--omarchy-radius` | Card/panel corner radius (`0px` to `24px`) |
| `shape.control` | `--omarchy-radius-control` | Control radius (`9999px` for pill, else matched) |
| `elevation.raised` | `--omarchy-elev-raised` | Inset/zero-blur card edge highlight |
| `elevation.overlay` | `--omarchy-elev-overlay` | Inset/zero-blur overlay ring |
| `elevation.fill` | `--omarchy-elev-fill` | Raised card and control paint: `surface.base`, or for `bevel` a top-lit gradient through it |
| `label.{font,case,tracking,weight}` | `--omarchy-label-{font,transform,tracking,weight}` | Pathbar, header, and UI label style |
| `motion.style` | `--omarchy-motion-style` | Kinetic preset (`glide`, `snap`, `spring`, `step`) |
| `motion.{fast,normal,slow}` | `--omarchy-motion-{fast,normal,slow}` | Durations in ms (auto-zeroed when *No animations* is on) |
| `motion.{easeStandard,easeEnter,easeExit}` | `--omarchy-ease-{standard,enter,exit}` | Easing curves for controls, popups, and exits |
| `motion.reduced` | `@media (prefers-reduced-motion)` | `true` when Omarchy *No animations* is enabled |

## 3. Four rules for apps

1. **Paint window planes with exact `glass.*` colors.** The Hyprland glass
   shader turns pixels within `2.5/255` of `glass.*` into frosted glass while
   keeping text opaque.
2. **Paint interactive things with `surface.*` colors.** Cards, inputs,
   buttons, popovers, tooltips, and code blocks stay solid and readable.
3. **Never add `backdrop-filter`, noise grain, or blurred outer `box-shadow`
   over a glass plane.** The compositor owns the blur and outer window shadow;
   CSS blur or drop shadow over color-keyed glass creates patchy halos.
4. **Take shape, borders, elevation, and labels from the contract.** Never
   hardcode per-theme branches or override `--omarchy-radius` with `!important`
   (Omarchy's *Corners* toggle updates `--omarchy-radius`).

## 4. Four guarantees held by every theme

Every theme passing `tools/theme-build.py --check` guarantees:

1. **Glass safety:** every `surface.*`, `line.*`, `accent.soft`, and `status.*`
   color is at least `10/255` (max RGB channel) away from all four `glass.*`
   shades.
2. **Text readability:** `text.base`, `text.muted`, and `text.accent` meet
   WCAG 4.5:1 on every `glass.*` and `surface.*` plane; `syntax.*` and the
   `status.*` inks meet 4.5:1 on every `glass.*` plane and `surface.base`;
   `text.onAccent` meets 4.5:1 on `accent.fill`.
3. **Control visibility:** `line.control` and `focus` meet 3:1 on `glass.base`
   and `surface.base`.
4. **Clean elevation:** every `elevation.*` value is strictly inset, a
   zero-blur ring, or a hard one-pixel ledge, and every step of every
   gradient an app file paints stays `10/255` off all four `glass.*` shades.

## 5. Ten-line integration recipes

### Electron, Web, Tailwind

In Electron, read `theme.css` from the main process and inject it with
`webContents.insertCSS` (Chromium blocks `@import url("file://...")` from
`http://` or `app://` origins):

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const themeCss = path.join(
  process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local/state"),
  "omarchy/current/theme/theme.css",
);
if (fs.existsSync(themeCss)) {
  win.webContents.insertCSS(fs.readFileSync(themeCss, "utf8"));
}
```

Then map your app's CSS custom properties in one stylesheet:

```css
:root {
  --background: var(--omarchy-glass-base, #ffffff);
  --sidebar: var(--omarchy-glass-sunken, #f4f4f5);
  --card: var(--omarchy-surface-base, #ffffff);
  --popover: var(--omarchy-surface-overlay, #ffffff);
  --foreground: var(--omarchy-text-base, #111827);
  --muted-foreground: var(--omarchy-text-muted, #4b5563);
  --primary: var(--omarchy-accent-fill, #2563eb);
  --primary-foreground: var(--omarchy-text-on-accent, #ffffff);
  --border: var(--omarchy-line-base, #e5e7eb);
  --ring: var(--omarchy-focus, #2563eb);
  --radius: var(--omarchy-radius, 8px);
}
```

### GTK4 / libadwaita

Load `theme.css` with `GtkCssProvider` from `g_get_user_state_dir()` (or expand
`$HOME` when generating `~/.config/gtk-4.0/gtk.css`):

```css
:root {
  --window-bg-color: var(--omarchy-glass-base);
  --sidebar-bg-color: var(--omarchy-glass-sunken);
  --card-bg-color: var(--omarchy-surface-base);
  --popover-bg-color: var(--omarchy-surface-overlay);
  --window-fg-color: var(--omarchy-text-base);
  --accent-bg-color: var(--omarchy-accent-fill);
  --accent-fg-color: var(--omarchy-text-on-accent);
  --border-color: var(--omarchy-line-base);
}
```

### Qt / QML

```qml
property var theme: ({})
function loadTheme() {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "file://" + home + "/.local/state/omarchy/current/theme/theme.json", false);
    xhr.send();
    if (xhr.status === 200 || xhr.status === 0) theme = JSON.parse(xhr.responseText);
}
```

### TUI (Rust, Go, Python)

Read `theme.json`'s `ansi[0..15]`, `text.*`, `accent.*`, and `line.*`. Leave
the root background unset (`Reset` / default terminal cell) so the terminal's
compositor glass shows through seamlessly.

## 6. App themes every live theme ships

`tools/theme-build.py` renders one file per row of its `TARGETS` table from
`templates/<file>.tpl`. Omarchy's own `omarchy-theme-set-templates` renders a
file only when the theme does not ship it, so these replace Omarchy's
palette-only versions with material-aware ones:

| File | App | Material mapping |
| --- | --- | --- |
| `obsidian.css` | Obsidian (every vault) | The whole `theme.css`, then Obsidian's variables as `var(--omarchy-*)`: panes on `glass.*`, fields and menus on `surface.*`, headings and code on `syntax.*` |
| `vscode-theme.json` | VS Code, VSCodium | Editor and panel `glass.base`, sidebar and tabs `glass.sunken`, activity and status bar `glass.deep`, widgets `surface.*`, tokens `syntax.*`, selection `selection` |
| `qtengine.colors` | Qt apps via qtengine | KDE color scheme: window, view, and header `glass.base` with `glass.raised` alternate rows, buttons and tooltips `surface.*`, selection `accent.fill` with `text.onAccent` |
| `chromium.theme` | Chromium, Chrome, Brave, Edge frame | The bar plane as `r,g,b` |
| `helix.toml` | Helix | Background unset so the terminal's glass shows; statusline, menus, and popups on `surface.*`; tokens `syntax.*` |
| `claude.json` | Claude Code | Inks `text.*` and `syntax.*`; message, diff, and selection fills on `surface.*` and status surfaces |

Three rules hold for every row:

- **Overrides merge.** A theme's `overrides/<file>` merges into the generated
  file: JSON deep-merges, CSS appends, TOML and the Qt INI merge key by key
  inside each `[section]`, `btop.theme` replaces known keys, and anything else
  (`chromium.theme`) replaces the file.
- **Stock files win.** When the stock Omarchy theme of the same name ships the
  file itself (five ship `chromium.theme` today), the build leaves it out, so
  the hand-made one is what Omarchy stages. A stock `vscode.json` names an
  extension, and `omarchy-theme-set-vscode` prefers it to `vscode-theme.json`.
- **Nothing denied.** No row is in `omarchy-theme-set`'s
  `INSTALLED_THEME_DENIED` list (terminal configs, `vscode.json`, any `.lua`),
  so a live theme published as a git repo keeps all of them. Terminal configs
  stay Omarchy's, generated from `colors.toml`.

`tools/theme-build.py --check` parses each file (JSON, TOML, INI, CSS), holds
every color it paints to `0` or at least `10/255` from all four glass shades,
and checks every ink against the ground the app draws it on: 4.5:1 for text,
3:1 for lines and focus rings.

### The shared Electron pattern

Any Electron or web app themes itself the way `obsidian.css` does: put
`theme.css` first (inject it with `webContents.insertCSS`, or ship it inside
the app's theme file), then map the app's own variables to
`var(--omarchy-*)`. Values then come from one place, and the mapping never
changes between themes:

```css
/* theme.css here, as generated */
body.theme-dark,
body.theme-light {
  --background-primary: var(--omarchy-glass-base);
  --background-secondary: var(--omarchy-glass-sunken);
  --background-modifier-form-field: var(--omarchy-surface-base);
  --text-normal: var(--omarchy-text-base);
  --interactive-accent: var(--omarchy-accent-fill);
  --code-keyword: var(--omarchy-syntax-magenta);
}
```

## 7. Authoring a theme

A theme states its material and motion once in `colors.toml` (11 optional flat
quoted keys: `radius`, `control_shape`, `line`, `line_width`, `elevation`,
`label_font`, `label_case`, `label_tracking`, `label_weight`, `alert`,
`motion`) plus an optional `backdrop.frag`. Run `tools/live-theme check <dir>`
to verify all four guarantees before publishing.
