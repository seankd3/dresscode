# Builds the resident backdrop.so bridge and its replaceable renderer.so
# against the installed Hyprland. ENGINE also holds film.lua, the lenses
# (plugin/theme.hpp, filmShaders()), and the materials a theme's settings
# rest on with their Lua resolver (plugin/materials.hpp, materials.lua).
# -Wno-psabi: GCC's note that an ABI changed in GCC 10.1 for a pair passed by
# value, which only matters across objects built by GCCs either side of it. The package installs it in
# /usr/lib/omarchy-cinema, ./install in ~/.local/lib/omarchy-cinema.

BUILD   ?= build
ENGINE  ?= $(HOME)/.local/lib/omarchy-cinema
DEPS    := glib-2.0 hyprland hyprgraphics cairo libdrm libinput libudev pixman-1 wayland-server xkbcommon
CXXFLAGS = -std=c++23 -O2 -fPIC -Wno-psabi -fno-gnu-unique -I$(BUILD) $(shell pkg-config --cflags $(DEPS))
LDLIBS   = $(shell pkg-config --libs $(DEPS)) -lrt
VERSION := $(shell pkg-config --variable=prefix hyprland)/hyprland/src/version.h

all: $(BUILD)/backdrop.so $(BUILD)/renderer.id

# A renderer must match the running bridge, compiler and Hyprland SDK.
# Changes confined to the renderer keep the same entry point.
$(BUILD)/bridge.inc: bridge.cpp bridge.hpp Makefile $(BUILD)/hyprland FORCE
	@stamp=$$({ cat bridge.cpp bridge.hpp $(BUILD)/hyprland; $(CXX) -dumpfullversion; } | sha256sum); \
	  echo "#define CINEMA_ENTRY cinema_$${stamp%% *}" | cmp -s - $@ || echo "#define CINEMA_ENTRY cinema_$${stamp%% *}" > $@

$(BUILD)/backdrop.so: bridge.cpp bridge.hpp $(BUILD)/bridge.inc
	$(CXX) $(CXXFLAGS) -shared -o $@ bridge.cpp $(LDLIBS)

$(BUILD)/renderer.so: main.cpp $(BUILD)/bridge.inc $(wildcard *.hpp) $(BUILD)/contract.inc $(BUILD)/dither.inc $(BUILD)/main-backdrop.inc $(BUILD)/main-frame.inc $(BUILD)/main-field.inc $(BUILD)/glass.inc $(BUILD)/frost.inc $(BUILD)/small-world.inc $(BUILD)/hyprland
	$(CXX) $(CXXFLAGS) -shared -o $@ main.cpp $(LDLIBS)

# Detect an incomplete copy or an incompatible build before dlopen can
# run any native initializers. A checksum is not a signature.
$(BUILD)/renderer.id: $(BUILD)/renderer.so $(BUILD)/bridge.inc
	@awk '{print $$3}' $(BUILD)/bridge.inc > $@
	@sha256sum $< | cut -c1-64 >> $@

# The plugin refuses to load into a Hyprland other than the one its headers
# describe, and a package's files keep their own dates, so this names the
# headers by their version file's content and changes only when it does.
$(BUILD)/hyprland: FORCE
	@mkdir -p $(BUILD)
	@sha256sum $(VERSION) | cmp -s - $@ || sha256sum $(VERSION) > $@

# The shader contract and the two mains a film's shader is linked with are
# compiled in, so a film and the uniforms the plugin sets always come from the
# same build; tools/preview.py reads the same files. The film itself is the
# applied theme's own backdrop.frag, read at every theme switch.
$(BUILD)/%.inc: %.glsl
	mkdir -p $(BUILD)
	{ printf 'R"__glsl__('; cat $<; printf ')__glsl__"'; } > $@

install: all
	./install-engine "$(BUILD)" "$(ENGINE)"

FORCE:
.PHONY: all install FORCE
