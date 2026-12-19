/* Dresscode runtime contract v1: {{ name }} ({{ mode }}).
   Generated from colors.toml by tools/theme-build.py. */
:root {
  color-scheme: {{ color_scheme }};

  --omarchy-glass-base: {{ glass_base }};
  --omarchy-glass-raised: {{ glass_raised }};
  --omarchy-glass-sunken: {{ glass_sunken }};
  --omarchy-glass-deep: {{ glass_deep }};
  --omarchy-glass-amount: {{ glass_amount }};

  --omarchy-surface-base: {{ surface_base }};
  --omarchy-surface-hover: {{ surface_hover }};
  --omarchy-surface-selected: {{ surface_selected }};
  --omarchy-surface-muted: {{ surface_muted }};
  --omarchy-surface-overlay: {{ surface_overlay }};

  --omarchy-text-base: {{ text_base }};
  --omarchy-text-bright: {{ text_bright }};
  --omarchy-text-muted: {{ text_muted }};
  --omarchy-text-accent: {{ text_accent }};
  --omarchy-text-on-accent: {{ text_on_accent }};

  --omarchy-accent-fill: {{ accent_fill }};
  --omarchy-accent-soft: {{ accent_soft }};
  --omarchy-accent-hover: {{ accent_hover }};
  --omarchy-focus: {{ focus }};

  --omarchy-line-base: {{ line_base }};
  --omarchy-line-control: {{ line_control }};
  --omarchy-line-selected: {{ line_selected }};
  --omarchy-line-width: {{ line_width }}px;

  --omarchy-status-error: {{ status_error }};
  --omarchy-status-error-surface: {{ status_error_surface }};
  --omarchy-status-warning: {{ status_warning }};
  --omarchy-status-warning-surface: {{ status_warning_surface }};
  --omarchy-status-success: {{ status_success }};
  --omarchy-status-success-surface: {{ status_success_surface }};
  --omarchy-alert: {{ alert }};
  --omarchy-selection: {{ selection }};

  --omarchy-syntax-red: {{ syntax_red }};
  --omarchy-syntax-orange: {{ syntax_orange }};
  --omarchy-syntax-yellow: {{ syntax_yellow }};
  --omarchy-syntax-green: {{ syntax_green }};
  --omarchy-syntax-cyan: {{ syntax_cyan }};
  --omarchy-syntax-blue: {{ syntax_blue }};
  --omarchy-syntax-magenta: {{ syntax_magenta }};

  --omarchy-radius: {{ radius }}px;
  --omarchy-radius-control: {{ control_radius }}px;
  --omarchy-elev-raised: {{ elev_raised }};
  --omarchy-elev-overlay: {{ elev_overlay }};
  --omarchy-elev-fill: {{ fill_raised }};
  --omarchy-elev-selected: {{ fill_selected }};
  --omarchy-elev-accent: {{ fill_accent }};
  --omarchy-elev-accent-edge: {{ elev_accent }};

  --omarchy-label-font: {{ label_font }};
  --omarchy-label-transform: {{ label_case }};
  --omarchy-label-tracking: {{ label_tracking }};
  --omarchy-label-weight: {{ label_weight }};

  --omarchy-motion-style: {{ motion_style }};
  --omarchy-motion-fast: {{ motion_fast }};
  --omarchy-motion-normal: {{ motion_normal }};
  --omarchy-motion-slow: {{ motion_slow }};
  --omarchy-ease-standard: {{ ease_standard }};
  --omarchy-ease-enter: {{ ease_enter }};
  --omarchy-ease-exit: {{ ease_exit }};
}

@keyframes omarchy-enter {
  from { opacity: 0; transform: scale(0.97); }
  to { opacity: 1; transform: scale(1); }
}

@keyframes omarchy-focus {
  0%, 100% { box-shadow: inset 0 0 0 1px {{ focus }}; }
  50% { box-shadow: inset 0 0 0 2px {{ focus }}; }
}

@keyframes omarchy-busy {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}

[data-omarchy-enter] {
  animation: omarchy-enter var(--omarchy-motion-normal) var(--omarchy-ease-enter) both;
}

[data-omarchy-busy] {
  animation: omarchy-busy calc(var(--omarchy-motion-slow) * 4) var(--omarchy-ease-standard) infinite;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --omarchy-motion-fast: 0ms;
    --omarchy-motion-normal: 0ms;
    --omarchy-motion-slow: 0ms;
  }
  [data-omarchy-enter],
  [data-omarchy-busy] {
    animation: none !important;
  }
}
