-- The film themes' Hyprland setup, the same for every film: every window made
-- of glass over the live backdrop, room round the windows and the film's glow.
-- ~/.config/hypr/hyprland.lua calls it on every config load, just after
-- Omarchy's defaults, where a theme's own hyprland.lua would run, so the
-- user's config and Omarchy's toggles still come after it. A film is a theme
-- with a backdrop.frag or frame.glsl, or whose colors.toml names a lens or a material, or
-- that has a material.toml (the plugin's filmShaders() reads the same); any
-- other theme gets nothing from it. A film theme then holds no Lua, which
-- `omarchy theme install` drops: its borders come from Omarchy's own
-- template, and what differs by film is in its settings: its colors.toml
-- over its material's (materials.lua), whose keys plugin/contract.glsl's
-- header names.
--
-- It is installed with the plugin (plugin/Makefile's install: the package in
-- /usr/lib/omarchy-cinema, ./install in ~/.local/lib/omarchy-cinema), and
-- loads it: the Hyprland config's one line for the engine runs this file.

local state = (os.getenv("XDG_STATE_HOME") or (os.getenv("HOME") .. "/.local/state")) .. "/omarchy"
local theme = state .. "/current/theme"

-- Omarchy stores active user toggles as files under state/toggles/hypr/.
local function toggle_on(name)
  local f = io.open(state .. "/toggles/hypr/" .. name .. ".lua")
  if f then
    f:close()
    return true
  end
  return false
end

-- The engine beside this file: the plugin and the materials' resolver.
local engine = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$")
local plugin = engine .. "/backdrop.so"

return function()
-- Every config load names the bridge, so Hyprland loads it on the first one
-- that does, in a running session too, and keeps it: it unloads a plugin no
-- config load names, so this runs for every theme. A renderer update keeps
-- this bridge in place (hyprctl cinema update).
hl.plugin.load(plugin)

local colors, named = dofile(engine .. "/materials.lua")(theme)

local shader = io.open(theme .. "/backdrop.frag") or io.open(theme .. "/frame.glsl")
if shader then
  shader:close()
end
if not (shader or (colors.lens or ""):match("^[a-z0-9-]+$") or named) then
  return
end

-- An accent "#rrggbb" as rgba with the given alpha, for the glow.
local function glow(alpha)
  return "rgba(" .. (colors.accent or "#ffffff"):sub(2) .. alpha .. ")"
end

-- Every window is glass over the backdrop: its background turns to glass and
-- its text stays opaque. The plugin draws that in Hyprland's window
-- shader at the theme's glass, in the version Hyprland uses for windows it
-- blurs, which is the one use_shader_blur_blend selects. Hyprland blurs only
-- behind windows it can see through, so glass windows are 0.999 opaque: no
-- visible fade, but blurred behind. Browsers and Chromium web apps stay solid
-- with blur off: on Wayland their ARGB buffers would otherwise still enter the
-- blur shader at opacity 1 and turn dark webpage and image pixels into glass.
-- Terminals keep their text crisp the same way; Glassy mode clears their
-- background.
local solid = (tonumber(colors.glass) or 0.85) >= 1
local opaque = toggle_on("window-opaque") or solid
local no_anim = toggle_on("no-animations")
local corners_set = toggle_on("corners-rounded") or toggle_on("corners-sharp")
local theme_radius = tonumber(colors.radius)
-- How square the corners' curve is: 2 a circle's arc, higher a squircle's
-- continuous curve (Omarchy's materials' range, 1 to 10).
local theme_power = tonumber(colors.rounding_power)
theme_power = theme_power and math.min(math.max(theme_power, 1), 10)

-- How a film's windows stand off its world, by colors.toml's elevation (as
-- tools/theme-build.py reads it, flat without one): flat sits on it with no
-- shadow, bevel on a tight contact shadow, shadow on a wide soft one, and glow
-- in an aura of the film's accent.
local ELEVATION = {
  flat = { enabled = false },
  bevel = { enabled = true, range = 10, render_power = 4, color = "rgba(080a0f55)", color_inactive = "rgba(080a0f26)" },
  shadow = { enabled = true, range = 32, render_power = 3, color = "rgba(080a0f44)", color_inactive = "rgba(080a0f1e)" },
  glow = { enabled = true, range = 26, render_power = 3, color = glow("44"), color_inactive = glow("14") },
}
local elevation = ELEVATION[colors.elevation] or ELEVATION.flat
-- shadow_sharp draws the shadow as a hard-edged card (paper, metal). Hyprland
-- draws a sharp shadow flat over its whole range, so it spreads 2 px, a cut
-- edge, and the lift below carries it off the window.
if colors.shadow_sharp == "true" and elevation.enabled then
  elevation.sharp = true
  elevation.range = 2
end
-- Each shadow falls away from colors.toml's light_angle (degrees
-- counterclockwise from the right, 135 the upper left without one, as the
-- glass's sheen and rim take it), as far as the window stands off: 3 px on a
-- bevel, 8 on a shadow. A glow is light, not shade, and stays centred.
-- Hyprland draws each window's shadow over the windows under it, so one
-- window casts on another the same way.
local LIFT = { bevel = 3, shadow = 8 }
local light = math.rad(tonumber(colors.light_angle) or 135)
local lift = LIFT[colors.elevation] or 0
elevation.offset = { -math.cos(light) * lift, math.sin(light) * lift }

-- How its windows move, by colors.toml's motion (theme-build.py's presets
-- for the apps, glide without one): a curve, and speeds in tenths of a second
-- for moving, opening and closing windows, the shell's layers and switching
-- workspaces. glide eases long, snap lands fast, spring overshoots and
-- settles, and step cuts: its workspaces switch at once.
local MOTION = {
  glide = { curve = { { 0.22, 1 }, { 0.36, 1 } }, windows = 3.6, open = 3.8, close = 1.6, pop = "popin 90%", layers = 3.2, workspaces = 4.0 },
  snap = { curve = { { 0.12, 0.95 }, { 0.2, 1 } }, windows = 1.8, open = 2.0, close = 0.9, pop = "popin 94%", layers = 1.8, workspaces = 2.2 },
  spring = { curve = { { 0.34, 1.36 }, { 0.64, 1 } }, windows = 4.2, open = 4.4, close = 1.4, pop = "popin 80%", layers = 3.4, workspaces = 4.6 },
  step = { curve = { { 0.9, 0 }, { 0.1, 1 } }, windows = 1.4, open = 1.2, close = 0.8, pop = "popin 97%", layers = 1.2 },
}
local motion = MOTION[colors.motion] or MOTION.glide

-- How much room the film leaves round its windows, by colors.toml's density:
-- tight for the industrial and tactical films, airy for the showcase ones.
local DENSITY = { tight = 0.55, balanced = 1.0, airy = 1.25 }
local density = DENSITY[colors.density] or DENSITY.balanced

if solid then
  -- An opaque film (glass = "1") keeps every window solid over the live
  -- backdrop, overriding Omarchy's default terminal/app transparency.
  o.window(".*", { opacity = "1 1", no_blur = true, tag = "-transparent-window" })
elseif not opaque and not no_anim then
  require("default.hypr.glass")()
  o.transparent_window(".*", "0.999 0.999")
  o.transparent_window({ tag = "terminal" }, "0.999 0.999")
  local function solid_browser(match)
    o.window(match, { opacity = "1 1", no_blur = true, tag = "-transparent-window" })
  end
  solid_browser({ tag = "chromium-based-browser" })
  solid_browser({ tag = "firefox-based-browser" })
  solid_browser("^(chrome|chromium|brave|msedge|vivaldi)-.*")
end

-- Room around and between the windows for the backdrop's light to play in,
-- in proportion to the screen: 64 px for each 1440 of the smallest screen's
-- shorter side, the side a column of windows runs out of (64 at 2304x1440,
-- 48 at 1920x1080, 34 at 1366x768), times the film's density.
local function room()
  local short
  for _, m in ipairs(hl.get_monitors()) do
    local side = math.min(m.width, m.height) / m.scale
    short = math.min(short or side, side)
  end
  return math.floor((short or 1440) * 64 / 1440 * density + 0.5)
end
local gaps = room()
-- Which gaps are still film.lua's: none of the config after it has set them.
local ours = { gaps_out = true, gaps_in = true }
-- gaps_in is each window's side of the gap, so half of gaps_out makes the
-- space between windows match the screen's edge.
local function space(config)
  config({ general = { gaps_out = ours.gaps_out and gaps or nil, gaps_in = ours.gaps_in and gaps // 2 or nil } })
end
space(hl.config)

-- Hyprland loads its config before it knows its screens, so the gaps that are
-- still film.lua's follow the screens as they come and change. The user's
-- config, the toggles and anything later set gaps through hl.config, which
-- notes it; Lua starts afresh at every load, and so does this.
local config = hl.config
function hl.config(values)
  local general = type(values) == "table" and values.general
  if type(general) == "table" then
    ours.gaps_out = ours.gaps_out and general.gaps_out == nil
    ours.gaps_in = ours.gaps_in and general.gaps_in == nil
  end
  return config(values)
end
hl.on("monitor.layout_changed", function()
  if room() ~= gaps then
    gaps = room()
    space(config)
  end
end)

-- Borders are colors.toml's line_width, rounding its radius and
-- rounding_power unless a Corners toggle is on, the shadow its elevation,
-- and the motion its motion: all before the user's config and Omarchy's toggles, which set their own after.
hl.config({
  general = { border_size = tonumber(colors.line_width) },
  decoration = {
    rounding = (not corners_set and theme_radius) and theme_radius or nil,
    rounding_power = (not corners_set and theme_power) and theme_power or nil,
    shadow = not no_anim and elevation or nil,
  },
  render = { use_shader_blur_blend = not opaque and not no_anim },
})
if not no_anim then
  hl.curve("cinema", { type = "bezier", points = motion.curve })
  hl.animation({ leaf = "windows", enabled = true, speed = motion.windows, bezier = "cinema" })
  hl.animation({ leaf = "windowsIn", enabled = true, speed = motion.open, bezier = "cinema", style = motion.pop })
  hl.animation({ leaf = "windowsOut", enabled = true, speed = motion.close, bezier = "linear", style = motion.pop })
  hl.animation({ leaf = "border", enabled = true, speed = motion.windows, bezier = "cinema" })
  hl.animation({ leaf = "layers", enabled = true, speed = motion.layers, bezier = "cinema" })
  hl.animation({ leaf = "layersIn", enabled = true, speed = motion.layers, bezier = "cinema", style = "fade" })
  if motion.workspaces then
    hl.animation({ leaf = "workspaces", enabled = true, speed = motion.workspaces, bezier = "cinema", style = "slide" })
  end
end
-- A light frost: text on the glass is opaque, so nothing behind it competes,
-- and the backdrop's lines should read through (the heavier 8 x 3 frost
-- smeared Tron's grid to black). Omarchy's glass toggles load after the theme
-- and set their own, so this is set once the whole config has loaded.
-- Glassy mode also fades Files whole, text included; under a film theme its
-- background turns to glass like every other window's instead.
-- A light film's frost keeps its light: Omarchy's glass dims the blur to 0.75,
-- which on white glass leaves apps' dimmed secondary text under 4.5:1
-- (Oblivion); a dark film keeps Omarchy's dimming.
local frost = { size = tonumber(colors.frost) or 3, passes = 2, brightness = colors.mode == "light" and 1 or nil }
hl.on("config.reloaded", function()
  if not solid and not no_anim then
    hl.config({ decoration = { blur = frost } })
  end
  if not opaque and not no_anim then
    o.window("org\\.gnome\\.Nautilus", { opacity = "0.999 0.999" })
  end
  if solid then
    -- Opaque films skip frosted glass on shell strips too, so empty dock and
    -- notification layers do not trigger a full-screen live blur at rest.
    hl.layer_rule({ match = { namespace = "^omarchy-(bar|dock|notifications|background)$" }, blur = false })
    return
  end
  -- A shell surface's card is glass, and its scrim stays a plain dim over
  -- the screen. The shell draws its scrims 0.5 to 0.78 opaque and its cards
  -- 0.95 to 1, and a layer pixel's share of glass and frost rises smoothly
  -- with its own alpha from a layer's ignore_alpha, here 0.8, above every
  -- scrim, to 0.95, so a card fading in passes through every look between
  -- (Omarchy's 0.3, set after the theme, would frost the scrims).
  hl.layer_rule({ match = { namespace = ".*" }, xray = true, ignore_alpha = 0.8 })
  -- Every surface of Omarchy's shell is glass, as every window is, also those
  -- Glassy mode's list leaves out (the launcher). Its wallpaper is not: a
  -- bottom or background layer always blurs live (#11). A surface over the
  -- windows frosts what is under it, the windows too, by Hyprland's live
  -- blur, every frame it is drawn. The bar keeps the room it takes, so only
  -- the world is under it, and the dock and the notifications' strip stay
  -- mapped while empty, where a live blur would run at rest (#37): these read
  -- the world's frost the backdrop makes (specs/smoothness.md, "Frame budget").
  hl.layer_rule({ match = { namespace = "^omarchy-.*" }, blur = true, xray = false })
  hl.layer_rule({ match = { namespace = "^omarchy-(bar|dock|notifications)$" }, xray = true })
  hl.layer_rule({ match = { namespace = "^omarchy-background$" }, blur = false })
end)
end
