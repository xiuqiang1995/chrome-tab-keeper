(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICONS = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    pin: '<path d="m9 3 12 12-2 1-3-1-4 4-2-5-5-2 4-4-1-3zM9.6 14.4 4 20"/>',
    unpin: '<path d="m11 4 2-1 8 8-1 2-3-1-2 2M6 9l-2 3 6 2 2 5 2-2M9.6 14.4 4 20M3 3l18 18"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    dots: '<path stroke-width="3" d="M5 12h.01M12 12h.01M19 12h.01"/>',
    archive: '<rect x="3" y="4" width="18" height="4.5" rx="1.4"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9m-9 4h4"/>',
    gear: '<path d="m10 3-.7 2.3-2 .9-2.1-.7-2 3.4 1.8 1.7v2.8l-1.8 1.7 2 3.4 2.1-.7 2 .9L10 21h4l.7-2.3 2-.9 2.1.7 2-3.4-1.8-1.7v-2.8l1.8-1.7-2-3.4-2.1.7-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2m15 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    page: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.6" ry="8.5"/><path d="M4 12h16"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
    copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    edit: '<path d="m4 15 10-10a2.8 2.8 0 0 1 4 4L8 19l-5 1zM12 7l4 4"/>',
    window: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9h18"/>',
    side: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M10 4v16M5.5 8h2M5.5 11h2"/>',
    arrow: '<path d="M6 18 18 6M8 6h10v10"/>',
    back: '<path d="m11 5-7 7 7 7M4 12h16"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    keys: '<path d="M8 8h8v8H8zm0 0H5.5A2.5 2.5 0 1 1 8 5.5zm8 0V5.5A2.5 2.5 0 1 1 18.5 8zm0 8h2.5a2.5 2.5 0 1 1-2.5 2.5zm-8 0v2.5A2.5 2.5 0 1 1 5.5 16z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>',
    folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v1H3V7z"/><path d="M3 10h18l-1.4 7.4A2 2 0 0 1 17.6 19H6.4a2 2 0 0 1-2-1.6L3 10z"/>',
    folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/><path d="M12 11v5M9.5 13.5h5"/>',
    ungroup: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/><path d="M9 13h6"/>',
    dock: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 4v16"/>',
    dockFilled: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9.5 4v16"/><path d="M5.5 8h1.5M5.5 12h1.5M5.5 16h1.5"/>',
    rail: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M8 4v16"/><circle cx="5.5" cy="8.5" r=".7" fill="currentColor"/><circle cx="5.5" cy="12" r=".7" fill="currentColor"/><circle cx="5.5" cy="15.5" r=".7" fill="currentColor"/>',
    edge: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M5.5 7v10" stroke-width="2.2"/>',
    download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16"/>',
    upload: '<path d="M12 15V4m0 0-4 4m4-4 4 4M4 19h16"/>',
    database: '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6"/><path d="M4.5 12v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-6"/>',
    shield: '<path d="M12 3 5 6v5.5c0 4.6 3 7.9 7 9.5 4-1.6 7-4.9 7-9.5V6l-7-3z"/>',
    star: '<path d="m12 3.8 2.5 5.1 5.6.8-4.1 4 1 5.6-5-2.6-5 2.6 1-5.6-4.1-4 5.6-.8z"/>',
    starOff: '<path d="m12 3.8 2.5 5.1 5.6.8-2.8 2.7M3 3l18 18M7.9 13.7l-1 5.6 5-2.6 2.8 1.5"/>',
    reset: '<path d="M4.5 9.5A7.5 7.5 0 1 1 5.6 16"/><path d="M4.5 4.5v5h5"/>',
    moon: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
    wake: '<path d="M8.5 5.5v13l9.5-6.5z"/>',
    broom: '<path d="M16.5 3.5 11 9m-3.2 1.2 6 6-4.8 4.3-6-6 4.8-4.3z"/>',
    undo: '<path d="M9 7H4v5"/><path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/>',
    spark: '<path d="m12 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>'
  };

  function createIcon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = ICONS[name] || ICONS.page;
    return svg;
  }

  globalThis.TabKeeperIcons = { ICONS, createIcon };
})();
