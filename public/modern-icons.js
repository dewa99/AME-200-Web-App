/**
 * AME-200 Studio Web — Modern Vector SVG Icon System
 * Crisp vector icons for all 12 guitar DSP modules, navigation, and studio controls,
 * plus dynamic SVG badge generator to modernize Classic UI icons as well.
 */
(function () {
  "use strict";

  const svg = (inner, viewBox = "0 0 24 24") =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

  // Distinct module accent colors (used for subtle module color-coding in Chain & Stage views)
  const MODULE_COLORS = {
    G_OD: "#f97316",         // Warm Overdrive Orange
    G_COMP: "#38bdf8",       // Dynamics Sky Blue
    G_FILTER: "#eab308",     // Wah Gold
    G_NOISE_GATE: "#10b981", // Gate Emerald
    G_AMP_CAB: "#ef4444",    // High-Gain Tube Red
    G_AMP: "#f43f5e",        // Preamp Crimson
    G_CAB: "#fb923c",        // Cabinet Amber
    G_EQ: "#06b6d4",         // Studio Cyan
    G_FX: "#a855f7",         // Modulation Violet
    G_DELAY: "#3b82f6",      // Echo Cobalt
    G_REVERB: "#ec4899",     // Spatial Magenta
    G_LEVEL: "#84cc16",      // Level Lime
    G_NONE: "#64748b"
  };

  // Raw SVG inner paths for all 12 Effect Modules (24x24)
  const MODULE_PATHS = {
    // Overdrive: Stompbox + saturated harmonic wave
    G_OD: `<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/><path d="M7 14.5c1.2-2.5 2.6-2.5 3.8 0s2.6 2.5 3.8 0 1.6-1.5 2.4 0"/><circle cx="12" cy="18" r="1"/>`,
    // Compressor: Knee / ratio dynamics curve
    G_COMP: `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 17l5-6 5-2"/><path d="M7 7h.01M11 7h.01"/>`,
    // Filter / Wah: Resonant filter peak sweep
    G_FILTER: `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M6 16c2.5 0 3.5-8 5.5-8s2.5 5 6.5 5"/>`,
    // Noise Gate: Threshold shield + noise floor cut
    G_NOISE_GATE: `<path d="M12 3l7 3v5c0 4.8-3 8.8-7 10-4-1.2-7-5.2-7-10V6l7-3z"/><path d="M8.5 12.5h2.2l1.6-3 1.5 5 1.7-2H16"/>`,
    // Amp + Cab Stack: Head unit over speaker cabinet
    G_AMP_CAB: `<rect x="4" y="2.5" width="16" height="6.5" rx="1.8"/><line x1="7.5" y1="5.8" x2="7.5" y2="5.81"/><line x1="11" y1="5.8" x2="11" y2="5.81"/><line x1="16" y1="5.8" x2="17" y2="5.8"/><rect x="4" y="11" width="16" height="10.5" rx="2"/><circle cx="12" cy="16.2" r="3"/><circle cx="12" cy="16.2" r="0.8"/>`,
    // Amp Head: Boutique amplifier chassis with dials
    G_AMP: `<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M5.5 10h13"/><circle cx="7.5" cy="14" r="1.3"/><circle cx="12" cy="14" r="1.3"/><circle cx="16.5" cy="14" r="1.3"/>`,
    // Speaker Cab: 2x12 / cone enclosure
    G_CAB: `<rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="12" cy="12.5" r="4.5"/><circle cx="12" cy="12.5" r="1.4"/><line x1="8" y1="5.8" x2="16" y2="5.8"/>`,
    // Equalizer: 3 vertical graphic faders
    G_EQ: `<line x1="6" y1="4" x2="6" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="18" y1="4" x2="18" y2="20"/><circle cx="6" cy="9" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="8" r="2"/>`,
    // FX / Modulation: Dual chorus LFO waves
    G_FX: `<path d="M3 10c2.2-3.2 4.5-3.2 6.8 0s4.5 3.2 6.8 0 3.2-2.2 4.4 0"/><path d="M3 15.5c2.2-3.2 4.5-3.2 6.8 0s4.5 3.2 6.8 0 3.2-2.2 4.4 0" opacity="0.65"/>`,
    // Delay: Repeat echo bars + time pulse
    G_DELAY: `<circle cx="9" cy="12" r="6"/><polyline points="9 8.8 9 12 11.4 13.5"/><path d="M17.5 7.5v9" opacity="0.8"/><path d="M20.8 9.5v5" opacity="0.5"/>`,
    // Reverb: Spatial acoustic hall arcs
    G_REVERB: `<circle cx="6" cy="12" r="2"/><path d="M10.5 8.5a5.5 5.5 0 0 1 0 7"/><path d="M14.2 5.8a9.2 9.2 0 0 1 0 12.4"/><path d="M18 3.3a13 13 0 0 1 0 17.4"/>`,
    // Level / Volume: Precision boost meter
    G_LEVEL: `<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9 9 0 0 1 0 13"/>`,
    G_NONE: `<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 3"/>`
  };

  const UI_ICONS = {
    logo: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
      <rect x="2" y="2" width="28" height="28" rx="8" fill="url(#ameGrad)" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5"/>
      <path d="M9 22L14.2 9.5h3.6L23 22h-3.1l-1.1-2.8h-5.6L12.1 22H9zm5.3-5.4h3.4L16 12.2l-1.7 4.4z" fill="currentColor"/>
      <path d="M7 24.5c3-1.8 6-1.8 9 0s6 1.8 9 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <defs>
        <linearGradient id="ameGrad" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop stop-color="currentColor" stop-opacity="0.22"/>
          <stop offset="1" stop-color="currentColor" stop-opacity="0.04"/>
        </linearGradient>
      </defs>
    </svg>`,
    power: svg(`<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>`),
    wifi: svg(`<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>`),
    usb: svg(`<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><path d="M4.7 19.3 19 5"/><path d="m21 3-3 1 2 2Z"/><path d="M9.26 7.68 5 12l2 5"/><path d="m10 14 5 2 3.5-3.5"/><rect x="17" y="11" width="3" height="3" transform="rotate(45 18.5 12.5)"/>`),
    save: svg(`<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>`),
    edit: svg(`<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>`),
    copy: svg(`<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>`),
    paste: svg(`<path d="M15 2H9a1 1 0 0 0-1 1v2c0 .6.4 1 1 1h6c.6 0 1-.4 1-1V3c0-.6-.4-1-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2M11 14h10"/><path d="m17 10 4 4-4 4"/>`),
    trash: svg(`<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>`),
    eraser: svg(`<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>`),
    plus: svg(`<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>`),
    minus: svg(`<line x1="5" y1="12" x2="19" y2="12"/>`),
    chevronLeft: svg(`<polyline points="15 18 9 12 15 6"/>`),
    chevronRight: svg(`<polyline points="9 18 15 12 9 6"/>`),
    chevronDown: svg(`<polyline points="6 9 12 15 18 9"/>`),
    chevronUp: svg(`<polyline points="18 15 12 9 6 15"/>`),
    close: svg(`<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>`),
    check: svg(`<polyline points="20 6 9 17 4 12"/>`),
    search: svg(`<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>`),
    sliders: svg(`<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>`),
    presets: svg(`<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>`),
    stage: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>`),
    settings: svg(`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`),
    palette: svg(`<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.68-.75 1.68-1.68 0-.43-.17-.83-.44-1.13-.27-.3-.43-.7-.43-1.13 0-.93.75-1.68 1.68-1.68H16.5c3.03 0 5.5-2.47 5.5-5.5C22 5.95 17.52 2 12 2z"/>`),
    metronome: svg(`<path d="m6 21 4.5-17h3L18 21Z"/><path d="M12 17 19 8"/><line x1="8" y1="17" x2="16" y2="17"/>`),
    tuner: svg(`<path d="M8 3v6a4 4 0 0 0 8 0V3"/><line x1="12" y1="13" x2="12" y2="21"/><line x1="9" y1="21" x2="15" y2="21"/><path d="M4.5 7.5a9 9 0 0 0 0 5"/><path d="M19.5 7.5a9 9 0 0 1 0 5"/>`),
    timeline: svg(`<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/><path d="M19.5 4.5 21 3"/><path d="M4.5 4.5 3 3"/>`),
    pause: svg(`<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>`),
    music: svg(`<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>`),
    volume: svg(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9 9 0 0 1 0 13"/>`),
    mute: svg(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>`),
    upload: svg(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>`),
    download: svg(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>`),
    folder: svg(`<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>`),
    refresh: svg(`<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>`),
    fullscreen: svg(`<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>`),
    globe: svg(`<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>`),
    mic: svg(`<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>`),
    cpu: svg(`<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>`),
    sparkles: svg(`<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>`),
    play: svg(`<polygon points="6 4 20 12 6 20 6 4" fill="currentColor"/>`),
    stop: svg(`<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>`),
    layout: svg(`<rect width="18" height="18" x="3" y="3" rx="2"/><line x1="3" x2="21" y1="9" y2="9"/><line x1="9" x2="9" y1="21" y2="9"/>`)
  };

  function moduleIcon(groupKey) {
    return svg(MODULE_PATHS[groupKey] || MODULE_PATHS.G_NONE);
  }

  function moduleColor(groupKey) {
    return MODULE_COLORS[groupKey] || MODULE_COLORS.G_NONE;
  }

  // Generate crisp SVG Data URI card badge to replace old blurry PNG icons in Classic UI!
  function moduleBadgeDataUri(groupKey, isActive) {
    const accent = isActive ? MODULE_COLORS[groupKey] || "#00ffb8" : "#52606d";
    const bg1 = isActive ? "#1f2933" : "#15191d";
    const bg2 = isActive ? "#12171c" : "#101316";
    const strokeOp = isActive ? "0.9" : "0.35";
    const glow = isActive ? `<circle cx="48" cy="48" r="28" fill="${accent}" fill-opacity="0.14"/>` : "";
    const rawPath = MODULE_PATHS[groupKey] || MODULE_PATHS.G_NONE;

    const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="96" gradientUnits="userSpaceOnUse">
          <stop stop-color="${bg1}"/>
          <stop offset="1" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="84" height="84" rx="18" fill="url(#g)" stroke="${accent}" stroke-opacity="${strokeOp}" stroke-width="2.5"/>
      ${glow}
      <circle cx="76" cy="20" r="4" fill="${isActive ? "#00ffb8" : "#334155"}"/>
      <g transform="translate(24, 24) scale(2)" fill="none" stroke="${isActive ? "#f8fafc" : "#64748b"}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
        ${rawPath}
      </g>
    </svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(cardSvg)}`;
  }

  function simpleIconDataUri(iconName, color = "#e2e8f0") {
    const markup = (UI_ICONS[iconName] || "").replace(/currentColor/g, color);
    return `data:image/svg+xml;utf8,${encodeURIComponent(markup)}`;
  }

  window.AME200_ICONS = {
    UI: UI_ICONS,
    MODULE_COLORS,
     MODULE_PATHS,
    moduleIcon,
    moduleColor,
    moduleBadgeDataUri,
    simpleIconDataUri
  };
})();
