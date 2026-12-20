# Dresscode: spec

A live theme draws its world around open windows in the same frame as
the windows. [The catalog](themes/families.toml) groups the showcase themes
and the overlays for stock Omarchy themes.

The brief: windows more transparent; the background reacts to the windows
and fills in behind and around them; tied to these themes; no HUD, no screen
shader that makes text harder to read; Files and its icons themed too; and
"if I move a window too fast the box doesn't catch up with it, it needs to be
in the same frame. No lag. Cheap when it doesn't move and super responsive
when things are moving".

**Calm.** Depth and elegance first: shadows, lift, rims, the glass's
thickness. The world is calm while you work, with gentle ambient motion at
most, and may shine while windows move (a drag, a landing); answers are brief
and soft, focus is a glow and not a flash, and text always reads.

Built and measured on: ASUS P16, aarch64, NVIDIA N1X, 2880x1800 at 120 Hz,
scale 1.25, Omarchy 4 (Quickshell shell, Hyprland 0.57.1 with Lua config).

## Shape

A theme stays a theme directory. A film theme adds **`backdrop.frag`**, a
fragment shader written against `plugin/contract.glsl`, or names a **lens**
(below) in its `colors.toml`, which the **backdrop plugin** draws; the plugin itself belongs to the session, not the theme (see
"Loaded by the config").

The Hyprland bridge (`plugin/bridge.cpp`) calls the renderer (`plugin/main.cpp`). At the render stage after
the wallpaper and before the bottom layers and windows, it draws the theme's
shader over the monitor, with the windows' real geometry for that frame
(animated position and size, workspace slide offset, fade alpha), the focused
window, the palette and a clock. The windows are the ones Hyprland itself
draws on that monitor in that frame (`shouldRenderWindow`), so the backdrop
cannot trail them. Shapes are exact rounded rectangles (signed distance), not
textures. The plugin also makes the glass's frost, as wide as Hyprland's own
blur at the film's `frost`: it draws the world at the size of the level of
Hyprland's blur texture the glass reads (a quarter of the screen, or half for
a light frost), halves it while the frost has room, takes the rest with a
Gaussian and doubles it back into that level, which the glass reads by a
cubic B-spline. So Hyprland never blurs the screen itself, and light moving
behind the glass moves its glow with it, with no steps and no pulse
(specs/smoothness.md, "Frame budget"). A frosted window covers what is under it
opaque, and each says so to Hyprland's own occlusion from under its surface,
so at full size the world is drawn only where it is seen as it is, and
nothing under the glass is drawn, the window's shadow included, unless a
live blur will read it (specs/smoothness.md, "Frame budget").

**Same frame, no polling.** Hyprland advances its animations and layout,
emits `render.pre`, then reads the frame's damage. The plugin reads the scene
at `render.pre` (live windows with renderWindow's full fade alpha and their
rounding, plus windows fading out after closing) and, when it differs from what
it last drew, damages the whole monitor and marks the blur cache dirty, so this
very frame redraws the backdrop and the glass. Windows reach the shader as a
uniform block, up to 256 on a monitor (specs/smoothness.md), and each pixel
reads and measures once each window that reaches it (contract.glsl's `window()` and `REACH`).

**The world keeps moving.** The world's own motion runs on the wall clock
(contract.glsl, `time`) wherever it is seen, and each frame there draws it
whole, glass and frost included, and asks for the next. On battery, once the
desktop has been at rest for 250 ms (no scene change, impulse or voice), a
high-refresh display paces redraws to whole vblanks down to 60 Hz (every
second vblank at 120 Hz) and returns to full rate on the frame anything
changes. Time stands still with
animations off, the session locked, or every monitor asleep or fullscreen;
then the world is drawn again only when a window, the focus, voice, an
answer or the text changes, and what clients redraw (a cursor, a
clock) gets the world as it was, the world at half size and its frost kept
(specs/smoothness.md, "The world keeps moving").

**A field settles, then sleeps.** A film's persistent field (`stepField()`)
steps on the world's own clock, so a frame drawn for a client's damage shows
the field its surroundings show, never a newer one in a rectangle. It runs at
full rate for 11.6 s after the desktop's last change, long enough for the
slowest field the films keep to lose all but 1/255 of a window's imprint, and
then stands still with the world: a field never keeps a resting desktop
drawing, and never freezes halfway.

**Theme switch.** `omarchy-theme-set` swaps `current/theme` and reloads
Hyprland. The plugin reads `backdrop.frag` and `colors.toml` from
`current/theme` on load and on every config reload, and compiles the program
at the next draw, so the theme directory is the one home of a film's shader
and glass: editing `backdrop.frag` and switching theme shows the edit, and
Omarchy's same-name overlay of a shipped film is drawn as overlaid. The
contract carries a version, and each `backdrop.frag` says the one it was
written for (contract.glsl's header has the rule); a shader written for
another contract, or for none, is not compiled. One
notice names the fix (update the renderer or the theme) and the backdrop draws nothing, so a theme switch after a contract
change never draws a film against a contract it was not written for. A shader
that does not compile is reported once and draws nothing.

**The wallpaper.** A film can draw the wallpaper Omarchy shows
(contract.glsl, `wallpaperAt()`). The plugin reads `current/background`, or
the theme's first still background while that is a video, at every theme
read and at most every 200 ms, and decodes it only when its file changed, so
another wallpaper (Super+Ctrl+Space) reaches the world and its frost at once.
A stock theme's overlay ships no backgrounds of its own, so Omarchy's
wallpapers for that theme show through it. A live theme may also pair any
background image `<stem>.png` in `backgrounds/` (or in the user's
`~/.config/omarchy/backgrounds/<theme>/`) with a sibling `<stem>.frag`.

**Which shader.** For the selected background the plugin draws the first of
(plugin/theme.hpp, `filmShaders()`; `tools/film` for the repo's tools):
1. its sibling `<stem>.frag`;
2. the lens `colors.toml` names, `lens = "<name>"`: `<name>` is
   `[a-z0-9-]+`, read only from the engine's own `lenses/` beside the
   plugin, never a path, so a theme cloned from anywhere gets a live world
   with no shader of its own;
3. the theme's `backdrop.frag`;
4. the still lens, `lenses/still.frag`: the wallpaper as Omarchy draws it,
   window shadows and a hairline frame, and nothing that moves on its own,
   so a resting desktop draws no frames.

A theme is a film when it has a `backdrop.frag` or a `material.toml`, or its
settings name a `lens` or a `material`; any other theme gets nothing from the
engine.
Super+Ctrl+Space changes the background and the rule picks again. A lens
reads the theme's `accent` and `background` for the colours it shares with
the theme, so one lens serves many themes. Gruvbox uses `oil-brushstrokes`,
Kanagawa `woodblock-sea`, Nord `arctic-atmosphere` and Tokyo Night
`nocturnal-twilight`. Both Loggia themes use `laid-paper`. It takes the
paper's stiffness from the background's brightness and draws a cast shadow
in the window's own frame. A window underneath catches that shadow closer
than the wall does. Pair it with `light_angle = "50"` and `reach = "48"`.

**Loaded by the config.** `film.lua` names the bridge (`backdrop.so`) on
every config load, so Hyprland loads it on the first load that names it, at
startup or in a running session, and keeps it across theme switches. A theme
never loads or unloads it: doing that during a theme switch hung a desktop
on 2026-10-28. The bridge
keeps the event listeners, command and window decorations for the session.
It forwards each call to the active renderer. A theme without a film
leaves it idle.

**Renderer updates.** `hyprctl cinema update` takes no filename. On the
main loop outside a render, the bridge opens the installed `renderer.so`
beside itself. An unchanged inode is a no-op. It checks the bridge and SDK
fingerprint and SHA-256 from `renderer.id` before loading a new object.
The digest catches incomplete installs. It does not authenticate the
publisher. The loader uses the pinned file descriptor so a replacement
during the update cannot change the object it sees.

The old renderer drains its pass objects, including glass and frames.
A pass still owned elsewhere blocks the update. The new renderer has its own
state and clock initialized from the old clock. It prepares the active film,
including any frame and field programs, before replacing glass. A failed
candidate releases its GL objects and cancels its scheduled callbacks.
If glass installation was attempted the bridge asks the old renderer to
restore it. Unchanged glass keeps its compiled shaders, and an update on a
stock theme leaves Hyprland's shaders alone. The local installer retains
the previous files until the bridge accepts the update. On rejection, it
restores the original inodes before the next theme refresh. Only a
successful preparation retires the old timers, feed and GL resources and advances `engine_generation`. A newly loaded bridge starts at
one. This is an in-process update of trusted code. A native crash or a
GPU hang cannot be rolled back by the bridge.

Run `tools/check-engine-reload` to exercise this with a real terminal in
nested Hyprland. `tools/check-engine-install` tests the installer responses
without a display.

**Glass: the background turns to glass, text stays opaque.** Text, logos,
lines and the rest of an app's interface keep their full opacity; only its
background turns to glass. Hyprland's
window opacity fades a whole window, so the plugin adds one step to Hyprland's
own window shader (`surface.frag`, taken from the running build): it un-mixes
each pixel from the theme's background colour (colour-to-alpha), so pure
background becomes glass at the theme's `glass` (`colors.toml`, which the
plugin reads with the palette) and everything drawn over
it keeps its opacity. The step runs only in the shader's blur variant, which
`render:use_shader_blur_blend` selects for windows Hyprland blurs; glass
windows are 0.999 opaque to be blurred, browsers stay at 1 and are never
touched. The patched shader (plugin/glass.hpp) holds no theme value: it reads
the theme from a uniform block (see "Zero-hitch theme switch"), so it is loaded
with Hyprland's `reloadShaders` when a renderer first needs it, and
again after Hyprland replaces its shaders (`hyprctl reloadshaders`);
Hyprland's own returns when the theme is no film or the plugin unloads, and a
Hyprland whose shader no longer has the expected shape gets solid windows and
a notice. Glassy mode's 0.75 fade on Files is replaced
by the same glass. The session's `film.lua` sets glass and frost from the
film's `colors.toml`, and how its windows stand and move: `line_width` as the
border, `radius` as the rounding and `rounding_power` as its curve (2 a
circle's arc, up to 10 a squircle's; the glass's rim follows it through
Hyprland's own `roundingPower`), `elevation` as the shadow (flat none, bevel
a tight contact shadow, shadow a wide soft one, glow an aura of the accent;
`shadow_sharp = "true"` draws it as a hard card spread 2 px),
`motion` as the curve and speeds of windows, layers and workspaces (glide,
snap, spring, step), and `density` as the room round the windows (tight
0.55, balanced 1, airy 1.25 of the screen's). A film theme holds no Lua.

**One key light.** `colors.toml`'s `light_angle` is where the light comes
from, in degrees counterclockwise from the right (90 overhead, 270 from
below; 135, the upper left, without one). `film.lua` offsets every window's
Hyprland shadow away from it, 3 px on a bevel and 8 px on a shadow (a glow
stays centred), and Hyprland draws each window's shadow over the windows
under it, so one window casts on another from the same light. The glass's
specular faces it and its rim is brightest on the edge facing it
(plugin/glass.glsl, `CINEMA_LIGHT`). A film's own world still draws its own
light: the contract gives it no `light_angle`.

**Layers of glass.** Each background shade in `colors.toml` is its own layer
(plugin/glass.glsl, `cinemaGlassOf()` and `cinemaFrostOf()`). `background` and
`lighter_background` are the film's `glass`. `dark_background`, where apps
put sidebars (T3 Code's, Files'), is 35% of the way from it to opaque, and
`darker_background` is 72% of the way. The shell's menu and launcher use
this deepest shade. Bevelled paper uses `lighter_background` for those
two temporary sheets, with the selected row still opaque.
Both dark shades sit over a frost
twice as wide, made one level below the other in Hyprland's blur texture.
So a sidebar reads as a thicker pane of frosted glass, even where its shade
is only a level or two from the background's. The step adds no setting: a
film gets the layers from the shades it already names, and a shade it does
not name is the background's layer.

**The pane's surface.** A pane has a material of its own, in the window's
own coordinates so it moves with it, laid on its ground pixels (the theme's
background shades) and never on its ink, whether the pane is glass or
opaque. Its terms are the theme's settings (see "Materials"; flat without
any): `tooth` (or
`grain`), up to 7% of a pixel's light either way, in cells of `tooth_scale`
px, drawn out across the light into streaks by `tooth_stretch` and toward a
lattice of scanlines by `tooth_order`; `specular` (or `sheen`), up to 9%
toward white, from the key light, broad at `gloss` 0 and a tight streak at
1; `rim`, up to 6% over `rim_width` px inside the pane's rounded edge, a
glint above 0 and a falloff below, full on the edge facing the key light and
a quarter on the far edge. A lift toward white is under a level on a pale
ground (wii's `#f4f5f7`), so there, smoothly by the ground's luminance
(none on a dark theme), the light shows by its other half: the specular
falls away into a cool shade toward the side turned from the light, up to
8%, and the rim's band on the edges turned from it shades by up to 12%, a
bevel's other face; and `refract`, on glass
only, the frost's red and blue read a texel or two apart outward from the
pane's middle (or `dispersion`); and `emission`, up to 5% of the accent added
to the ground, a phosphor's glow. Each term runs before the hold below, so
it never takes muted text under 4.5:1, and each runs only when it is above 0,
a branch every pixel of a draw takes alike.

**Materials.** A material is data: a file of `colors.toml`'s own flat
`key = "value"` lines, or bare numbers and words as Omarchy's own
`default/materials` write them (`rounding_power = 3.5`), any key a `colors.toml` takes (the surface terms above,
`glass`, `frost`, `elevation`, `motion`, `density`, `line`, ...). A theme's
settings are four layers, the later winning key by key:
1. the engine's `materials/<name>.toml` (paper, porcelain, metal, phosphor,
   smoked, crystal, lacquer, liquid-glass, frosted, etched);
2. the user's `~/.config/omarchy/materials/<name>.toml`, a material of their
   own or their change to a built-in one;
3. the theme's own `material.toml`, on the material its `base` names;
4. the theme's `colors.toml`, which always wins.

`<name>` is `colors.toml`'s `material`, else `material.toml`'s `base`, and is
read only as `[a-z0-9-]+`: a name that is a path reads no file. `grain`, `sheen`
and `dispersion` are the older names of `tooth`, `specular` and `refract`, and
`surface_alpha` is Omarchy's name for `glass`, so a material file of
Omarchy's gives its `surface_alpha`, `rounding_power` and `shadow_sharp`
here as there. The
plugin (plugin/materials.hpp), `film.lua` (materials.lua, installed beside it)
and the tools (tools/materials.py: theme-build, preview, film, check-film)
each resolve it, and `tools/check-materials` holds the three to one answer on
every theme. So anyone can make a material, or a theme a new one, with no
code.

**Zero-hitch theme switch.** Every theme value the glass reads (the
background shades, each palette's hold, the surface, the light, the accent,
the glass) is in one std140 uniform block, `CinemaTheme`, which the plugin
rewrites (a few hundred bytes, into a new buffer, only when it differs) at
each frame's render stage. Hyprland's shaders are GLSL ES 3.00, which cannot
name a block's binding, and use none, so every block of theirs reads binding
0: it is the theme's, and the films' `Windows` block is at 1. A switch from
one film to another compiles nothing of Hyprland's; the glass cross-fades to
the new look over 280 ms, eased out, while the block holds both palettes, so
a window its app has not yet redrawn in the new colours stays glass instead
of turning to a solid slab, and each pixel is held for the muted text of the
palette it is in: 4.5:1 at every frame of the fade. With animations off it
switches at once. The frost's and the small world's programs are linked once
a session too; only the film's own shader is compiled for a new film.
`hyprctl cinema` says how many times the glass was loaded, and
`tools/check-shader-reload` holds a switch to none.

**The governor.** What the plugin draws on each monitor of its own accord is
one of four states, the first rule that holds:
1. **Off** where the world cannot be seen (no film, the session locked, the
   monitor asleep, or a fullscreen window over it): no frame asked for.
2. **Still** with animations off, or at the watchdog's last step.
3. **Live** while the desktop is active: a scene changed within 250 ms (a drag,
   a window's animation; 11.6 s for a film with a field), an impulse or voice
   alive, or the glass cross-fading. Every frame.
4. **Paced** while a world that moves of its own rests: 60 Hz on AC, 6 Hz on
   battery (colors.toml's `rest_fps` over either), in whole vblanks; on battery
   Still after 15 s.
5. **Still** otherwise: no frame asked for.

`hyprctl cinema` reports each monitor's state, and `tools/check-governor`
holds Off, Still and Live on a real Hyprland. A watchdog times the backdrop's
GPU work with timer queries it reads a few frames later, never waiting
(`GL_EXT_disjoint_timer_query`). When the median of its last 15 frames takes
more than 25% of the frame on AC (12% on battery) for 10 frames in a row, it
steps the backdrop down: half the rate (a film more than twice over goes
straight to the next), then, still at half the rate, the same picture drawn at
half its size each way and stretched, then Still, where it is drawn at a
quarter. Its motion slows before its picture softens, and the picture is
always the screen's own: never the world drawn for the frost, which is the
glass's alone and which a film may dim. A film drawn small for the screen is
still told it draws at the screen's size (`spread` 0), so what it sizes to one
pixel can thin or drop out there. 120 frames in a row with room for the step
above (under half the budget, or a quarter from the small picture, where the
step above draws four times the pixels) step it back up, twice as many after
each step down, up to 16 times. Each step goes once to Hyprland's stderr, and
a new film starts at the full step. So a heavy or hostile shader never wedges
the desktop (`tools/check-watchdog`).

The same step holds the glass to the palette, so a film draws its world at
full strength behind it: where a pixel composited over Hyprland's frost
would leave `colors.toml`'s muted text under 4.5:1 (WCAG), it moves toward
its background shade drawn solid in linear light until it does not, dimming
in its own hue on a dark theme; where that shade itself gives muted less than
4.5:1 (Oblivion's darker shades), the glass reads as the shade drawn solid,
never worse. The bar, blurred in the same shader, is held the same way.

**Files.** Each film theme ships `gtk.css` (libadwaita variables and Nautilus
selectors) and its folder icons (`tools/folders.py` writes an icon theme,
`Cinema-<Film>`, in its `icons/`). Its `icons.theme` names the Yaru those
folders inherit, which Omarchy applies, so a film without the engine has
proper icons. The install links the applied theme's `icons/` where GTK finds
icon themes, as `Omarchy-Cinema`, and its theme-set hook uses it whenever the
applied theme has one. GTK imports the applied theme's stylesheet through one fixed line
in `~/.config/gtk-4.0/gtk.css`; stock themes get an empty one from
`~/.config/omarchy/themed/gtk.css.tpl`. Icons change live.

**A running Files keeps the last film's look** until it restarts: GTK reads
the stylesheet once per process, and Files runs as a resident service.
Restarting it on a theme switch would replace its windows, so it is not
done; a restart would have to wait out file operations, put each window
back where it was, and only then count the look as applied.

**Dictation popup.** Voxtype's Quickshell OSD takes its style from
`~/.local/state/omarchy/current/theme`: the applied theme's `voxtype-osd.toml`.
A film theme ships one naming its own `voxtype-osd-<slug>.qml`, a `FilmOsd`
(`osd/FilmOsd.qml`, copied beside it at install) with the film's drawing on a
canvas: placement, the last 1.2 s of voice, a clock and the light stroke are
shared. Every other theme gets an empty manifest from
`~/.config/omarchy/themed/voxtype-osd.toml.tpl`, which is Voxtype's own popup
in that theme's colours. Voxtype's theme follower re-resolves the style when
the theme changes, so the popup switches live; each film's file has its own
name because the OSD reloads its QML only when the path changes. The popups
are canvas, not shader effects, so `tools/osd-preview` renders them off screen
exactly as they draw live. No HUD text.

**Previews and visual tests.** `tools/hidden-desktop` logs a real Hyprland in
where it is never on screen: your desktop with the checkout's `./install`
and a chosen film applied (Omarchy's own headless theme switch), drawing into
`tools/frameclock`, a Wayland compositor with no screen that takes each frame,
reads it, and asks for the next. What it reads is what a display would scan
out. During direct captures while the computer is in use, the hidden display
and Hyprland both run at 6 Hz so the engine budgets for the frames it gets.
The shell must finish revealing the desktop before the capture starts.
Timing tests keep their 60 Hz display. A screenshot copies the frame before
Hyprland's last pass into that buffer, and showed a moving desktop while the
panel held one frame (issue 43). It runs in a sandbox with your configuration and the
checkout as throwaway copies, none of your other files and no route to your
session (no compositor, Hyprland socket, bus, `/run` or network of yours), and
every process ends with it. A Hyprland nested in the session drew only while
its window was on screen, and Hyprland's own headless outputs ask NVIDIA
for linear buffers it cannot render to. `tools/theme-previews` captures each
theme's `preview.png` there, as Omarchy's stock previews are staged: Neovim,
btop, a file listing and Files, two by two under the bar at 2560x1440, with
the film applied. Omarchy's theme switcher makes its thumbnail from that file.

## Layout and install

```
plugin/        main.cpp, contract.glsl, Makefile (g++ against installed headers;
               `make install` puts the plugin and film.lua in ENGINE)
osd/           FilmOsd.qml (each film's dictation popup builds on it), the
               stock themes' voxtype-osd.toml template
lenses/        the worlds a theme names with `lens`, installed with the plugin
materials/     the materials a theme's settings rest on, installed with the
               plugin beside materials.lua, film.lua's resolver
themes/<slug>/ colors.toml, backdrop.frag or a lens, backgrounds/,
               voxtype-osd.toml and voxtype-osd-<slug>.qml, ...
install        the developer's install: the engine into ~/.local/lib/omarchy-cinema
               (a new file, then renamed: Hyprland maps the old one), link each
               theme into ~/.config/omarchy/themes/<slug> (never over a real
               directory), add film.lua's line to the Hyprland config
               (in a session too: it takes effect at once), and
               wire omarchy-cinema-rebuild.path to Hyprland's version.h
```

A Hyprland update needs the engine rebuilt for it: the plugin refuses to load
into another version and says so. For a developer install,
`omarchy-cinema-rebuild.path` sees the new `version.h` and its oneshot service
runs `plugin/rebuild` at idle priority: once pacman lets go of its lock, it
builds only when the headers differ from the `build/hyprland` stamp, renames
the new plugin over the old, and sends one notification to log in again. It
never loads or unloads the plugin. With the package installed, or the checkout
gone, the service does nothing; the package is rebuilt for the new Hyprland.

## What it deletes

The Quickshell backdrop plugin, its 10 Hz window polling, its texture masks
and blur pass, the `qsb` shader compiler and the per-theme `.qsb` build.

## Non-goals

HUD widgets and data readouts; a full-screen post-process shader.

## Acceptance

1. `./install` builds and links; the plugin is then loaded with no
   config errors, and `omarchy theme set jarvis` draws its backdrop.
2. Dragging and resizing a window, workspace slides and focus changes: the
   backdrop follows in the same frame (by eye on the real machine).
3. Workspace 1 before and after screenshots, read for legibility.
4. Idle cost measured against a stock theme (plugin idle), interleaved.
5. Missing and broken shader, and switching between film and stock themes:
   Hyprland survives, in the hidden desktop.
6. Dictating in each film shows its popup, and in a stock theme Voxtype's own;
   switching theme while Voxtype runs switches the popup.
