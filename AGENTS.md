# Omarchy Live Themes

This project exists for two things:

1. A simple, elegant expansion to Omarchy themes that unlocks unlimited
   expression and deep theming across all apps.
2. Cool themes that use it.

Everything else serves these two or does not belong here.

## The expansion

A theme is a folder, and it stays one.

- `colors.toml` holds the palette and the look in plain words: `material`,
  `elevation`, `motion`, `glass` and the rest.
- `backdrop.frag` is optional. One shader draws the world behind the windows.
  A theme can name a shared `lens` instead.
- `templates/` turns `colors.toml` into each app's theme. Deeper theming means
  a better template or a new one.
- The engine (`plugin/`, `film.lua`, `materials/`, `lenses/`) draws it.
  [SPEC.md](SPEC.md) says how.

## Before building anything

Name which of these the change does:

- lets a theme author express something they cannot today
- themes an app, or part of an app, that is not themed today
- makes a named theme look or feel better on a real desktop
- fixes something that is broken on a real desktop
- removes or simplifies something

If it does none of them, do not build it. Say so and stop.

## Ask the owner first

- a new contract version
- a new install mode, command, service, tool or check
- a new surface: a picker, an editor, a site, a feed, a package
- rebuilding a theme that already works
- work for other people's machines: packaging, the gallery, upstream

Prefer deleting to guarding. When an edge case calls for new machinery, first
ask whether the feature that causes it should exist.

## Done means seen

A change is done when it has been seen working on a real desktop in a dark
theme. A passing check is not that. If the real desktop could not be checked,
say so plainly.
