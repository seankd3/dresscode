/* {{ display_name }} for GTK4 apps and Files ({{ mode }}): generated from
   colors.toml by tools/theme-build.py. Window planes use exact glass shades;
   every solid control, card, popover, and hover surface stays >= 10/255 off
   all four glass shades with zero outer blur shadows over glass. */

:root {
  --accent-bg-color: {{ accent_fill }};
  --accent-fg-color: {{ text_on_accent }};
  --accent-color: {{ text_accent }};
  --destructive-bg-color: {{ status_error }};
  --destructive-color: {{ status_error }};
  --success-color: {{ status_success }};
  --warning-color: {{ status_warning }};
  --error-color: {{ status_error }};
  --dim-opacity: {{ dim_opacity }};

  --window-bg-color: {{ glass_base }};
  --window-fg-color: {{ text_base }};
  --view-bg-color: {{ glass_base }};
  --view-fg-color: {{ text_base }};
  --headerbar-bg-color: {{ bar_bg }};
  --headerbar-fg-color: {{ text_base }};
  --headerbar-border-color: {{ line_base }};
  --sidebar-bg-color: {{ glass_sunken }};
  --sidebar-fg-color: {{ text_base }};
  --sidebar-border-color: {{ line_base }};
  --card-bg-color: {{ surface_base }};
  --card-fg-color: {{ text_base }};
  --popover-bg-color: {{ surface_overlay }};
  --popover-fg-color: {{ text_base }};
  --dialog-bg-color: {{ surface_overlay }};
  --dialog-fg-color: {{ text_base }};
  --border-color: {{ line_base }};
  --border-opacity: 1.0;
  --window-radius: {{ radius }}px;
}

headerbar {
  box-shadow: inset 0 -{{ line_width }}px 0 {{ line_base }};
}

.nautilus-pathbar {
  background: {{ fill_raised }};
  box-shadow: {{ elev_raised }};
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ control_radius }}px;
}

headerbar .title,
headerbar button label,
.nautilus-pathbar button,
.nautilus-path-button {
  font-family: {{ label_font }};
  font-weight: {{ label_weight }};
  text-transform: {{ label_case }};
  letter-spacing: {{ label_tracking }};
}

.nautilus-pathbar button,
.nautilus-path-button {
  color: {{ text_muted }};
  border-radius: {{ control_radius }}px;
}

.nautilus-path-button.current-dir {
  color: {{ text_base }};
}

placessidebar row,
.navigation-sidebar row {
  border-radius: {{ card_radius }}px;
  margin: 1px 8px;
}

placessidebar row:hover,
.navigation-sidebar row:hover {
  background: {{ surface_hover }};
  box-shadow: inset 0 0 0 {{ line_width }}px {{ line_base }};
}

placessidebar row:selected,
.navigation-sidebar row:selected {
  background: {{ fill_selected }};
  box-shadow: inset 3px 0 0 {{ focus }}, inset 0 0 0 {{ line_width }}px {{ line_selected }};
  color: {{ text_base }};
}

placessidebar row image,
.navigation-sidebar row image {
  color: {{ text_muted }};
}

placessidebar row:selected image,
.navigation-sidebar row:selected image {
  color: {{ text_accent }};
}

/* Quiet at rest (zero grid chrome), solid tile on hover, crisp focus ring when chosen. */
.nautilus-grid-view gridview > child {
  border-radius: {{ card_radius }}px;
  transition: background {{ motion_fast }} ease-out, box-shadow {{ motion_fast }} ease-out;
}

.nautilus-grid-view gridview > child:hover {
  background: {{ surface_base }};
  box-shadow: inset 0 0 0 {{ line_width }}px {{ line_control }};
}

.nautilus-grid-view gridview > child:selected {
  background: {{ fill_selected }};
  box-shadow: inset 0 0 0 2px {{ focus }};
}

.nautilus-grid-view gridview > child:selected label {
  color: {{ text_base }};
}

.nautilus-list-view columnview > listview > row:hover {
  background: {{ surface_hover }};
}

.nautilus-list-view columnview > listview > row:selected {
  background: {{ surface_selected }};
  box-shadow: inset 3px 0 0 {{ focus }};
}

.nautilus-image.file-thumbnail {
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ card_radius }}px;
}

rubberband {
  background: {{ accent_soft }};
  border: {{ line_width }}px solid {{ focus }};
  border-radius: {{ card_radius }}px;
}

.floating-bar {
  background: {{ fill_raised }};
  box-shadow: {{ elev_raised }};
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ control_radius }}px;
  color: {{ text_base }};
  font-family: {{ label_font }};
  font-weight: {{ label_weight }};
  letter-spacing: {{ label_tracking }};
}

button {
  border-radius: {{ control_radius }}px;
}

button.suggested-action {
  background: {{ fill_accent }};
  box-shadow: {{ elev_accent }};
  color: {{ text_on_accent }};
}

button.suggested-action:hover {
  background: {{ accent_hover }};
}

.card {
  background: {{ fill_raised }};
  border: {{ line_width }}px solid {{ line_base }};
  box-shadow: {{ elev_raised }};
}

entry,
searchbar entry {
  background: {{ surface_base }};
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ control_radius }}px;
}

entry:focus-within {
  border-color: {{ focus }};
  box-shadow: inset 0 0 0 1px {{ focus }};
}

popover > contents {
  background: {{ fill_raised }};
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ card_radius }}px;
  box-shadow: {{ elev_overlay }};
}

selection {
  background: {{ selection }};
  color: {{ text_bright }};
}
