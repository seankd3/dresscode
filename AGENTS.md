# Dresscode

A designer writes one page of rules, and the whole computer becomes that
design. That means every window, bar, menu, app and web page, without anyone
asking the app makers.

The name says who is in charge: the person at the computer picks the dress
code, and every app dresses to it.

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

The aim: a theme never names an app, and an app never names a theme.

- A theme author writes general rules in `colors.toml`, and nothing for any
  one app.
- An app does no work for any one theme. It listens through the kit it is
  built on (GTK, Qt, the web, the terminal), or reads `theme.json`.
- This project translates the rules once for each kit.
  [docs/theme-protocol.md](docs/theme-protocol.md) maps which listener hears
  which rule, and a gap in that map is work to do.
- A template for one app is a stopgap until that app listens for itself. A
  file for one app inside a theme (`overrides/`, the dictation popup) is a
  debt: a sign the rules could not say something.

Design it as if for everyone's computer: small enough for Omarchy itself to
take, with a theme that uses these rules still a plain Omarchy theme without
them. Taking it to other machines stays the owner's call (below).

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
