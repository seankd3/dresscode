# Omarchy Live Themes

This project exists for two things:

1. A simple, elegant expansion to Omarchy themes that unlocks unlimited
   expression and deep theming across all apps.
2. Cool themes that use it.

Everything else serves these two or does not belong here.

## The expansion

A theme is a folder, and it stays one.

- `colors.toml` holds the palette and the look in plain words and numbers:
  `material`, `elevation`, `motion`, `glass` and the rest.
- Shaders are optional. `backdrop.frag` draws the world behind the windows.
  A theme can name a shared `lens` instead.
- `tools/theme-build.py` turns `colors.toml` into each app's theme through
  `templates/`. Deeper theming means a better template or a new one.
- The engine (`plugin/`, `film.lua`, `materials/`, `lenses/`) draws it.
  [SPEC.md](SPEC.md) says how.

## The bridge

A theme never names an app, and an app never names a theme.

- A theme author writes general rules in `colors.toml`, and nothing for any
  one app.
- An app does no work for any one theme. It listens through the kit it is
  built on (GTK, Qt, the web, the terminal), or reads `theme.json`.
- This project translates the rules once for each kit, never once for each
  app. [docs/theme-protocol.md](docs/theme-protocol.md) maps which listener
  hears which rule. A gap in that map is work to do. A file written for one
  app, here or in a theme's `overrides/`, is a debt.

It is built for everyone's computer, not one laptop: small enough for Omarchy
itself to take, and a theme with these rules is still a plain Omarchy theme
without it.

## Before building anything

Name which of these the change does:

- lets a theme author express something they cannot today
- themes an app, or part of an app, that is not themed today
- adds a theme, or makes a named theme look or feel better
- fixes something that is broken on a running desktop
- removes or simplifies something

If it does none of them, do not build it. Say so and stop.

Prefer deleting to guarding. When an edge case calls for new machinery,
question first whether the feature that causes it should exist.

## Ask the owner first

- a new contract version or `colors.toml` key
- a new install mode, command, flag, service, tool or check script
- a new surface: a picker, an editor, a site, a feed, a package
- rebuilding a theme that already works
- work for other people's machines: packaging, the gallery, upstream

## Done means seen

A change is done when someone has looked at it running: a capture of a
desktop drawing the affected theme, or the owner's own machine. Counts from a
checker are not that. Say which one you saw, and say plainly when the owner's
machine has not run it.
