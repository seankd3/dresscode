/* Dresscode GTK 3. Keep documents and custom drawing under app control. */
@define-color theme_fg_color {{ text_base }};
@define-color theme_selected_bg_color {{ accent_fill }};
@define-color theme_selected_fg_color {{ text_on_accent }};

window.background, menubar, toolbar, statusbar,
treeview, iconview, list, .view:not(textview) {
  background: {{ glass_base }};
  color: {{ text_base }};
  text-shadow: none;
}

headerbar, .sidebar, notebook > header {
  background: {{ glass_sunken }};
  border-color: {{ line_base }};
  color: {{ text_base }};
  text-shadow: none;
}

menu, popover {
  background: {{ surface_overlay }};
  color: {{ text_base }};
  border-color: {{ line_control }};
}

button, entry {
  background: {{ fill_raised }};
  color: {{ text_base }};
  border: {{ line_width }}px solid {{ line_control }};
  border-radius: {{ control_radius }}px;
  box-shadow: {{ elev_raised }};
  text-shadow: none;
  transition: background-color {{ motion_fast }} ease-out, border-color {{ motion_fast }} ease-out;
}

headerbar .title, headerbar button label, toolbar button label {
  font-family: {{ label_font }};
  font-weight: {{ label_weight }};
  letter-spacing: {{ label_tracking }};
}

button:hover, menuitem:hover, list row:hover, treeview:hover, iconview:hover {
  background: {{ surface_hover }};
  color: {{ text_base }};
}

button:checked, button:active, .sidebar row:selected {
  background: {{ surface_selected }};
  color: {{ text_base }};
  border-color: {{ line_selected }};
}

button.suggested-action, selection, list row:selected, treeview:selected,
iconview:selected, .view:not(textview):selected {
  background: {{ accent_fill }};
  color: {{ text_on_accent }};
}
button.destructive-action {
  background: {{ status_error_surface }};
  color: {{ status_error }};
}

button:focus, entry:focus {
  border-color: {{ focus }};
  box-shadow: inset 0 0 0 1px {{ focus }};
}
button:disabled, entry:disabled, menuitem:disabled {
  color: {{ text_muted }};
  opacity: 0.68;
}
