# A bare Hyprland with this checkout's engine (installed into the run, the
# plugin with its lenses and materials beside it), logged in on tools/frameclock
# in a runtime, config and state directory of its own (no socket, bus or file
# of your session's), under a theme with no film; sourced by the checks that
# run one (tools/check-shader-reload, tools/check-governor). It runs in
# tools/yield, ends with the script and keeps nothing. Before sourcing, set
# `extra` to Lua for the config, if any.
#
#   nested_start     Hyprland up, the plugin loaded
#   plugin_load      after engine_load=later: the plugin loaded into it
#   plugin_unload    and unloaded from it again
#   apply <dir>      a theme applied as a switch does, its glass shown
#   cinema [filter]  `hyprctl cinema` (the plugin's state), through jq
#   dispatch <lua>   a Hyprland dispatcher
#   fail <why>       exits 1 with Hyprland's log
here=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if [[ ${wallpaper_only:-} == yes ]]; then
  make -s -C "$here/tools" build/frameclock build/frametrace.so
else
  make -s -C "$here/plugin"
  make -s -C "$here/tools"
fi
"$here/tools/yield" --within 1280x800 || { (($? == 1)) && exec "$here/tools/yield" "$0" "$@"; exit 75; }

# A short path: a socket's path holds at most 107 bytes, and Hyprland's is
# $XDG_RUNTIME_DIR/hypr/<instance>/.socket2.sock.
run=$(mktemp -d /tmp/ct.XXXX)
frameclock="" hyprland=""
stop() {
  local pid
  for pid in $hyprland $frameclock; do
    kill -TERM "$pid" 2>/dev/null || continue
    for _ in {1..20}; do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
  rm -rf "$run"
}
trap stop EXIT
trap 'exit 130' INT TERM HUP
fail() {
  echo "$(basename "$0"): $*" >&2
  echo "the plugin: $(hyprctl cinema 2>/dev/null)" >&2
  cat "$run"/hypr/*/hyprland.log >&2 2>/dev/null || cat "$run/hyprland.out" >&2
  exit 1
}

unset HYPRLAND_INSTANCE_SIGNATURE DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY DISPLAY
export HOME=$run XDG_RUNTIME_DIR=$run XDG_CONFIG_HOME=$run/config XDG_STATE_HOME=$run/state XDG_DATA_HOME=$run/data XDG_CACHE_HOME=$run/cache
theme=$XDG_STATE_HOME/omarchy/current/theme
frames=$run/frames.log

nested_start() {
  mkdir -p "$run/stock" "${theme%/*}"
  local load=""
  if [[ ${wallpaper_only:-} != yes ]]; then
    make -s -C "$here/plugin" install ENGINE="$run/engine" >/dev/null
    load="hl.plugin.load(\"$run/engine/backdrop.so\")"
    # engine_load=later: the engine is installed and the config does not
    # name it yet; plugin_load names it in the running Hyprland.
    if [[ ${engine_load:-} == later ]]; then later=$load load=""; fi
  fi
  ln -s "$run/stock" "$theme"
  # Only what draws a film: its plugin, Hyprland's blur in the shader the
  # glass patches, and the screen frameclock gives.
  cat >"$run/hyprland.lua" <<EOF
hl.monitor({ output = "WAYLAND-1", mode = "preferred", position = "0x0", scale = ${wallpaper_scale:-1} })
hl.config({
  render = { use_shader_blur_blend = true },
  cursor = { invisible = true },
  xwayland = { enabled = false },
  misc = { disable_hyprland_logo = true, disable_splash_rendering = true },
  ecosystem = { no_update_news = true, no_donation_nag = true },
})
$load
${extra:-}
EOF
  : >"$frames"
  "$here/tools/build/frameclock" frameclock 1280x800 "$frames" &
  frameclock=$!
  until [[ -S $run/frameclock ]]; do kill -0 "$frameclock" 2>/dev/null || fail "frameclock did not start"; sleep 0.05; done
  LD_PRELOAD=$here/tools/build/frametrace.so FRAMETRACE=$frames WAYLAND_DISPLAY=frameclock Hyprland -c "$run/hyprland.lua" >"$run/hyprland.out" 2>&1 &
  hyprland=$!
  until HYPRLAND_INSTANCE_SIGNATURE=$(ls "$run/hypr" 2>/dev/null | head -1) && export HYPRLAND_INSTANCE_SIGNATURE &&
    hyprctl -j monitors 2>/dev/null | jq -e 'any(.name == "WAYLAND-1" and .width > 0)' >/dev/null 2>&1; do
    kill -0 "$hyprland" 2>/dev/null || fail "Hyprland did not start"
    sleep 0.05
  done
  if [[ ${wallpaper_only:-} == yes || -n ${later:-} ]]; then return; fi
  hyprctl plugin list | grep -q '^Plugin backdrop ' || fail "the plugin did not load"
}

# The config names the plugin from now on, as film.lua's line does when it
# is added in a session, and Hyprland loads it on the reload. plugin_unload
# takes the line away again, and Hyprland unloads the plugin.
plugin_load() {
  echo "$later" >>"$run/hyprland.lua"
  hyprctl reload >/dev/null || fail "hyprctl reload failed"
  hyprctl plugin list | grep -q '^Plugin backdrop ' || fail "the plugin did not load into the running Hyprland"
}
plugin_unload() {
  grep -vxF "$later" "$run/hyprland.lua" >"$run/hyprland.lua.new"
  mv "$run/hyprland.lua.new" "$run/hyprland.lua"
  hyprctl reload >/dev/null || fail "hyprctl reload failed"
  [[ $(hyprctl plugin list) == "no plugins loaded" ]] || fail "the plugin stayed in the running Hyprland"
}

# A read during a config reload can answer before the plugin's command is
# back: it reads as nothing.
cinema() { hyprctl cinema | jq -r "${1:-.}" 2>/dev/null || true; }
dispatch() { hyprctl dispatch "$1" >/dev/null || fail "dispatch $1 failed"; }

# Theme $1 (a directory) applied as a theme switch does: the theme, then a
# config reload; done once the glass shows its glass (its settings', as
# tools/materials.py resolves them) with the cross-fade landed. `faded` says
# whether it was seen matching two palettes on the way.
apply() {
  local want now
  ln -sfn "$1" "$theme"
  hyprctl reload >/dev/null || fail "hyprctl reload failed"
  want=$(LC_ALL=C printf '%.4f' "$("$here/tools/materials.py" "$1" | jq -r '.settings.glass // 0.85')")
  faded=false
  for _ in {1..150}; do
    now=$(cinema '"\(.glass) \(.palettes)"')
    [[ $now == *" 2" ]] && faded=true
    [[ $now == "$want 1" ]] && return
    sleep 0.02
  done
  fail "the plugin did not show $1's glass ($want): $(cinema -c .)"
}
