# {{ display_name }} shell surfaces ({{ mode }}): generated from colors.toml by
# tools/theme-build.py. Chrome rests in line.control; accent/focus marks
# hover, focus, and selection; alerts use the theme's alert role.

# The bar uses the deepest glass so a bright sky stays behind the text.
[bar]
background       = "{{ glass_deep }}"
background-alpha = 1.0
text             = "{{ text_base }}"
active           = "{{ alert }}"
scale-with-font  = true
size-horizontal  = 26
size-vertical    = 28

[hyprland]
active-border            = "{{ hypr_active }}"
active-border-foreground = "{{ hypr_active }}"

[controls]
normal-color        = "{{ text_base }}"
normal-fill-alpha   = 0.05
normal-border       = "{{ line_control }}"
normal-border-width = {{ line_width }}
normal-border-alpha = 0.78

hover-cursor-color        = "{{ focus }}"
hover-cursor-fill-alpha   = 0.14
hover-cursor-border       = "{{ focus }}"
hover-cursor-border-width = 2
hover-cursor-border-alpha = 0.85

focus-color        = "{{ focus }}"
focus-fill-alpha   = 0.14
focus-border       = "{{ focus }}"
focus-border-width = 2
focus-border-alpha = 0.95

selected-color        = "{{ focus }}"
selected-fill-alpha   = {{ shell_selected_alpha }}
selected-border       = "{{ focus }}"
selected-border-width = 1
selected-border-alpha = 0.95

pressed-fill-alpha   = 0.26
selection-fill-alpha = 0.35

[spacing]
scale           = 1.0
scale-with-font = true

[font]
base-size = 12

[popups]
background       = "{{ surface_overlay }}"
background-alpha = 1.0
text             = "{{ text_base }}"
border           = "{{ line_control }}"
border-alpha     = 1.0
border-width     = {{ line_width }}

[tooltip]
background       = "{{ surface_overlay }}"
background-alpha = 0.98
text             = "{{ text_base }}"
border           = "{{ line_control }}"
border-alpha     = 1.0

[notifications]
background       = "{{ surface_overlay }}"
background-alpha = 1.0
text             = "{{ text_base }}"
border           = "{{ line_control }}"
border-alpha     = 1.0
border-width     = {{ line_width }}
countdown        = "{{ focus }}"

[launcher]
background                = "{{ shell_menu }}"
background-alpha          = 0.97
text                      = "{{ text_base }}"
border                    = "{{ line_control }}"
border-alpha              = 1.0
scrim                     = "{{ scrim }}"
scrim-alpha               = {{ scrim_alpha }}
selected-background       = "{{ surface_selected }}"
selected-background-alpha = 1.0
selected-text             = "{{ text_base }}"
selected-border           = "{{ focus }}"
selected-border-alpha     = 0.92

[menu]
background                = "{{ shell_menu }}"
background-alpha          = 1.0
text                      = "{{ text_base }}"
border                    = "{{ line_control }}"
border-alpha              = 1.0
scrim                     = "{{ scrim }}"
scrim-alpha               = {{ scrim_alpha }}
selected-background       = "{{ surface_selected }}"
selected-background-alpha = 1.0
selected-text             = "{{ text_base }}"
selected-border           = "{{ focus }}"
selected-border-alpha     = 0.92

[polkit]
background       = "{{ surface_overlay }}"
background-alpha = 1.0
text             = "{{ text_base }}"
text-error       = "{{ status_error }}"
border           = "{{ line_control }}"
border-error     = "{{ status_error }}"
border-alpha     = 1.0
scrim            = "{{ scrim }}"
scrim-alpha      = {{ scrim_alpha }}
accent           = "{{ focus }}"

[lock]
background       = "{{ glass_base }}"
background-alpha = 0.92
text             = "{{ text_base }}"
placeholder      = "{{ text_muted }}"
text-error       = "{{ status_error }}"
border           = "{{ line_control }}"
border-active    = "{{ focus }}"
border-error     = "{{ status_error }}"
border-alpha     = 1.0
selection        = "{{ focus }}"
selection-alpha  = 0.40

[image-picker]
text                    = "{{ text_base }}"
selected-border         = "{{ focus }}"
selected-border-alpha   = 1.0
unselected-border       = "{{ line_control }}"
unselected-border-alpha = 0.55
