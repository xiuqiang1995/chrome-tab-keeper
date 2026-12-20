(() => {
  const PANEL_CSS = `
:host, :root {
  color-scheme: light dark;
  --tk-font: 13px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", system-ui, sans-serif;

  /* Arc-inspired airy luminous light glass */
  --top: #f4f2fb;
  --bottom: #f7f5f3;
  --top-rgb: 245, 243, 252;
  --bottom-rgb: 248, 246, 244;
  --rail-rgb: 246, 244, 251;
  --top-alpha: rgba(var(--top-rgb), var(--tk-bg-opacity, 0.94));
  --bottom-alpha: rgba(var(--bottom-rgb), var(--tk-bg-opacity, 0.94));
  --rail-bg: rgba(var(--rail-rgb), var(--tk-bg-opacity, 0.92));

  --ink: #1e1c2a;
  --muted: #605d70;
  --faint: #8a869a;
  --line: rgba(34, 28, 56, 0.085);
  --line-strong: rgba(34, 28, 56, 0.13);
  --guide-line: rgba(94, 80, 214, 0.14);
  --guide-line-hover: rgba(94, 80, 214, 0.34);

  --glass-border: rgba(255, 255, 255, 0.72);
  --glass-border-strong: rgba(255, 255, 255, 0.85);
  --glass-sheen: radial-gradient(120% 80% at 0% 0%, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0) 60%);
  --glass-tile: rgba(255, 255, 255, 0.56);
  --glass-tile-hover: rgba(255, 255, 255, 0.84);
  --tile-border: rgba(255, 255, 255, 0.65);
  --tile-outer-line: rgba(34, 28, 56, 0.065);
  --tile-shadow: 0 1px 2px rgba(28, 22, 52, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.78);
  --tile-hover-shadow: 0 4px 12px -2px rgba(28, 22, 52, 0.10), 0 1px 3px rgba(28, 22, 52, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.90);

  --hover: rgba(255, 255, 255, 0.66);
  --row-sheen: rgba(255, 255, 255, 0.70);
  --active: rgba(255, 255, 255, 0.94);
  --active-shadow: 0 2px 10px -2px rgba(28, 22, 52, 0.10), 0 1px 2px rgba(28, 22, 52, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.95);
  --paper: rgba(252, 251, 255, 0.92);
  --paper-solid: #fcfbff;
  --field: rgba(255, 255, 255, 0.58);
  --palette-bg: rgba(252, 251, 255, 0.88);
  --undo-bg: rgba(24, 22, 36, 0.88);
  --undo-ink: #f7f6fc;
  --undo-border: rgba(255, 255, 255, 0.14);

  --mark: #5d4fd6;
  --mark-soft: rgba(93, 79, 214, 0.12);
  --mark-border: rgba(93, 79, 214, 0.24);
  --mark-glow: rgba(93, 79, 214, 0.42);
  --on: #3f8a66;
  --danger: #b84238;
  --shadow: rgba(30, 24, 54, 0.12);
  --overlay-shadow:
    0 24px 64px -12px rgba(26, 20, 48, 0.22),
    0 8px 24px -6px rgba(26, 20, 48, 0.11),
    0 1px 3px rgba(26, 20, 48, 0.06);
}
@media (prefers-color-scheme: dark) {
  :host, :root {
    /* Arc-inspired deep obsidian-indigo glass */
    --top: #1d1c28;
    --bottom: #171720;
    --top-rgb: 29, 28, 40;
    --bottom-rgb: 23, 23, 32;
    --rail-rgb: 26, 25, 36;
    --top-alpha: rgba(var(--top-rgb), var(--tk-bg-opacity, 0.95));
    --bottom-alpha: rgba(var(--bottom-rgb), var(--tk-bg-opacity, 0.95));
    --rail-bg: rgba(var(--rail-rgb), var(--tk-bg-opacity, 0.92));

    --ink: #f3f1fa;
    --muted: #a9a4bc;
    --faint: #7c7791;
    --line: rgba(255, 255, 255, 0.085);
    --line-strong: rgba(255, 255, 255, 0.14);
    --guide-line: rgba(164, 150, 255, 0.18);
    --guide-line-hover: rgba(164, 150, 255, 0.42);

    --glass-border: rgba(255, 255, 255, 0.11);
    --glass-border-strong: rgba(255, 255, 255, 0.16);
    --glass-sheen: radial-gradient(120% 75% at 0% 0%, rgba(168, 154, 255, 0.12) 0%, rgba(168, 154, 255, 0) 62%);
    --glass-tile: rgba(255, 255, 255, 0.055);
    --glass-tile-hover: rgba(255, 255, 255, 0.105);
    --tile-border: rgba(255, 255, 255, 0.09);
    --tile-outer-line: rgba(0, 0, 0, 0.24);
    --tile-shadow: 0 1px 3px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    --tile-hover-shadow: 0 6px 16px -4px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.14);

    --hover: rgba(255, 255, 255, 0.075);
    --row-sheen: rgba(255, 255, 255, 0.07);
    --active: rgba(255, 255, 255, 0.125);
    --active-shadow: 0 4px 14px -4px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
    --paper: rgba(34, 33, 46, 0.92);
    --paper-solid: #22212e;
    --field: rgba(255, 255, 255, 0.06);
    --palette-bg: rgba(30, 29, 42, 0.88);
    --undo-bg: rgba(36, 34, 52, 0.92);
    --undo-ink: #f6f4ff;
    --undo-border: rgba(255, 255, 255, 0.15);

    --mark: #a194ff;
    --mark-soft: rgba(161, 148, 255, 0.17);
    --mark-border: rgba(161, 148, 255, 0.30);
    --mark-glow: rgba(161, 148, 255, 0.52);
    --on: #86c7a0;
    --danger: #f5a094;
    --shadow: rgba(0, 0, 0, 0.36);
    --overlay-shadow:
      0 28px 72px -12px rgba(0, 0, 0, 0.64),
      0 10px 26px -6px rgba(0, 0, 0, 0.42),
      0 1px 3px rgba(0, 0, 0, 0.30);
  }
}

*, *::before, *::after { box-sizing: border-box; }

@keyframes tk-folder-open {
  from {
    opacity: 0;
    transform: translate3d(0, -3px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.tk-shell {
  font: var(--tk-font);
  color: var(--ink);
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
  background: var(--glass-sheen), linear-gradient(155deg, var(--top), var(--bottom) 94%);
  -webkit-font-smoothing: antialiased;
  user-select: none;
}

.tk-shell[data-surface="sidepanel"] {
  border-right: 1px solid var(--line);
  box-shadow: inset 0 1px 0 var(--glass-border);
}
.tk-shell[data-surface="sidepanel"][data-side="right"] {
  border-left: 1px solid var(--line);
  border-right: 0;
}

.tk-shell[data-surface="drawer"] {
  background:
    var(--glass-sheen),
    linear-gradient(
      155deg,
      rgba(var(--top-rgb), var(--tk-bg-opacity, 0.94)),
      rgba(var(--bottom-rgb), var(--tk-bg-opacity, 0.94)) 94%
    );
  backdrop-filter: blur(26px) saturate(1.45);
  -webkit-backdrop-filter: blur(26px) saturate(1.45);
  border-right: 1px solid var(--line-strong);
  border-radius: 0 16px 16px 0;
  box-shadow:
    var(--overlay-shadow),
    inset 0 1px 0 var(--glass-border),
    inset -1px 0 0 var(--glass-border);
}

.tk-shell svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
  pointer-events: none;
}

:where(.tk-shell button, .tk-shell input, .tk-palette-backdrop button, .tk-palette-backdrop input) {
  font: inherit;
  color: inherit;
  margin: 0;
}

:where(.tk-shell button, .tk-palette-backdrop button) {
  border: none;
  background: transparent;
  border-radius: 8px;
  cursor: pointer;
  padding: 0;
}
:where(.tk-shell button):hover { background-color: var(--hover); }
:where(.tk-shell button):active { filter: brightness(.96); }
.tk-shell button:focus-visible,
.tk-shell input:focus-visible,
.tk-palette-backdrop button:focus-visible,
.tk-palette-backdrop input:focus-visible { outline: 2px solid var(--mark); outline-offset: -2px; }
.tk-shell button:disabled { opacity: .45; cursor: default; }
.tk-shell button, .tk-shell .row { -webkit-tap-highlight-color: transparent; }

.icon-button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  color: var(--muted);
  border-radius: 8px;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.icon-button:hover {
  color: var(--ink);
  box-shadow: inset 0 1px 0 var(--row-sheen);
}
.icon-button[aria-pressed="true"] {
  color: var(--mark);
  background: var(--mark-soft);
  box-shadow: inset 0 0 0 1px var(--mark-border);
}

.tk-header {
  padding: 11px 12px 7px;
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
}

.search {
  height: 32px;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 6px;
  padding: 0 6px 0 9px;
  border-radius: 10px;
  color: var(--muted);
  background: var(--field);
  box-shadow: inset 0 0 0 1px var(--line), inset 0 1px 0 var(--row-sheen);
  transition: background-color 150ms ease, box-shadow 150ms ease;
}
.search:hover {
  background: var(--hover);
}
.search:focus-within {
  box-shadow: inset 0 0 0 1.5px var(--mark), 0 0 0 3px var(--mark-soft);
  background: var(--active);
}
.search svg { width: 14px; height: 14px; }
.search input[type="search"] {
  background: transparent;
  border: 0;
  outline: none;
  min-width: 0;
  flex: 1;
  height: 100%;
  font-size: 12px;
  padding: 0;
  user-select: text;
}
.search input::placeholder { color: var(--muted); opacity: 0.88; }
.tk-shell kbd,
.tk-palette-backdrop kbd {
  font: 10.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--muted);
  white-space: nowrap;
}
.search-cmd-trigger {
  height: 21px;
  padding: 0 6px !important;
  border-radius: 6px !important;
  border: 1px solid var(--line-strong) !important;
  background: var(--glass-tile) !important;
  color: var(--muted);
  font: 10px/19px ui-monospace, SFMono-Regular, Menlo, monospace !important;
  white-space: nowrap;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: var(--tile-shadow);
  transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease, transform 140ms ease;
}
.search-cmd-trigger:hover {
  border-color: var(--mark-border) !important;
  color: var(--mark);
  background: var(--mark-soft) !important;
}

.tk-fallback-banner {
  margin: 2px 12px 5px;
  padding: 6px 9px;
  border-radius: 9px;
  background: var(--mark-soft);
  border: 1px solid var(--mark-border);
  color: var(--ink);
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.tk-fallback-banner svg { width: 13px; height: 13px; color: var(--mark); }

/* ================= FAVORITES 4-COL STICKY GRID ================= */
.tk-favs {
  flex: none;
  padding: 6px 12px 11px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  border-bottom: 1px solid var(--line);
}
.tk-favs.drop-hint {
  grid-template-columns: 1fr;
  padding: 6px 12px 9px;
}
.tk-favs.drag-over-zone {
  background: var(--mark-soft);
}
.fav-drop-placeholder {
  height: 38px;
  border-radius: 12px;
  border: 1.5px dashed var(--mark);
  background: var(--mark-soft);
  color: var(--mark);
  font-size: 11.5px;
  font-weight: 580;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.fav-drop-placeholder svg { width: 14px; height: 14px; }

.fav-tile {
  height: 44px;
  width: 100%;
  min-width: 0;
  border-radius: 12px !important;
  background: var(--glass-tile) !important;
  border: 1px solid var(--tile-outer-line) !important;
  box-shadow: var(--tile-shadow);
  display: grid;
  place-items: center;
  position: relative;
  transition:
    background-color 150ms ease,
    transform 160ms cubic-bezier(.22, 1, .36, 1),
    box-shadow 160ms ease,
    border-color 150ms ease;
}
.fav-tile:hover, .fav-tile.menu-open {
  background: var(--glass-tile-hover) !important;
  border-color: var(--tile-border) !important;
  box-shadow: var(--tile-hover-shadow);
  transform: translateY(-1.5px);
}
.fav-tile:active {
  transform: translateY(0) scale(0.97);
}
.fav-tile.active {
  background: var(--active) !important;
  box-shadow: var(--active-shadow), 0 0 0 1px var(--mark-border);
  border-color: transparent !important;
}
.fav-tile.dragging {
  opacity: 0.4;
}
.fav-tile.drag-before, .fav-tile.drag-after, .fav-tile.drag-into {
  border-color: var(--mark) !important;
  background: var(--mark-soft) !important;
}
.fav-tile.drag-before::before, .fav-tile.drag-after::after {
  display: none !important;
}
.fav-icon {
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  pointer-events: none;
  transition: opacity 150ms ease, filter 150ms ease, transform 160ms cubic-bezier(.22, 1, .36, 1);
}
.fav-tile:hover .fav-icon {
  transform: scale(1.05);
}
.fav-icon > * { grid-area: 1 / 1; }
.fav-icon img {
  width: 20px;
  height: 20px;
  object-fit: contain;
  border-radius: 5px;
}
.fav-icon svg {
  width: 17px;
  height: 17px;
  color: var(--muted);
}
.fav-tile.sleeping .fav-icon {
  opacity: 0.50;
  filter: saturate(0.55);
}
.fav-tile.sleeping:hover .fav-icon {
  opacity: 0.96;
  filter: none;
}
.fav-dot {
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  width: 4px;
  height: 3.5px;
  border-radius: 99px;
  background: var(--mark);
  opacity: 0;
  pointer-events: none;
  transition: opacity 160ms ease, width 180ms cubic-bezier(.22, 1, .36, 1), box-shadow 160ms ease;
}
.fav-tile.loaded .fav-dot { opacity: 0.50; }
.fav-tile.active .fav-dot {
  opacity: 1;
  width: 14px;
  box-shadow: 0 0 6px var(--mark-glow);
}
.fav-drifted-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--mark);
  box-shadow: 0 0 0 2px var(--mark-soft);
  pointer-events: none;
}

.tk-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
  padding: 5px 12px 14px;
}

.zone { padding: 4px 0 10px; }
.zone + .zone { border-top: 1px solid var(--line); padding-top: 7px; }
.section-heading, .window-heading { display: flex; align-items: center; gap: 6px; }
.section-heading { height: 28px; padding: 0 10px; color: var(--muted); }
.section-heading > svg { width: 13px; height: 13px; color: var(--faint); }
.section-heading h2 { margin: 0; font-size: 11px; line-height: 1; font-weight: 660; letter-spacing: .04em; text-transform: uppercase; }
.count { font-size: 10px; color: var(--faint); font-variant-numeric: tabular-nums; }
.section-action {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  height: 22px;
  font-size: 11px;
  font-weight: 560;
  color: var(--muted);
  white-space: nowrap;
  flex-shrink: 0;
  border-radius: 99px !important;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.section-action svg { width: 12px; height: 12px; }
.section-action:hover {
  color: var(--ink);
  background: var(--hover);
  box-shadow: inset 0 0 0 1px var(--line);
}

.window-heading {
  padding: 2px 10px;
  height: 26px;
  width: 100%;
  text-align: left;
  color: var(--muted);
  font-size: 11px;
  font-weight: 540;
}
.window-heading svg { width: 12px; height: 12px; transition: transform 160ms cubic-bezier(.22, 1, .36, 1); }
.window-heading[aria-expanded="false"] svg { transform: rotate(-90deg); }

/* ================= PINNED NESTED FOLDERS ================= */
.folder-block {
  margin: 1px 0 3px;
  border-radius: 10px;
}
.folder-row {
  display: flex;
  height: 34px;
  align-items: center;
  position: relative;
  border-radius: 10px;
  min-width: 0;
  transition: background-color 130ms ease, box-shadow 130ms ease;
}
.folder-row:hover, .folder-row:focus-within, .folder-row.menu-open {
  background: var(--hover);
  box-shadow: inset 0 1px 0 var(--row-sheen);
}
.folder-row.drag-into {
  background: var(--mark-soft);
  box-shadow: inset 0 0 0 1.5px var(--mark);
}
.folder-toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
  height: 34px;
  text-align: left;
  padding: 0 10px;
}
.folder-toggle:hover { background: transparent; }
.folder-chevron {
  width: 12px !important;
  height: 12px !important;
  color: var(--faint);
  transition: transform 180ms cubic-bezier(.22, 1, .36, 1), color 140ms ease;
}
.folder-row:hover .folder-chevron { color: var(--muted); }
.folder-row[data-collapsed="true"] .folder-chevron { transform: rotate(-90deg); }
.folder-icon {
  width: 15px !important;
  height: 15px !important;
  color: var(--mark);
  opacity: 0.92;
}
.folder-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 560;
  font-size: 12.5px;
}
.folder-count {
  font-size: 10px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
  margin-left: 2px;
  flex: none;
}
.folder-row.editing .folder-toggle { flex: none; }
.folder-row.editing .folder-name,
.folder-row.editing .folder-count,
.folder-row.editing .row-actions { display: none; }

.folder-children {
  margin-left: 15px;
  padding-left: 9px;
  padding-top: 2px;
  border-left: 1.5px solid var(--guide-line);
  transition: border-color 180ms ease;
  animation: tk-folder-open 160ms cubic-bezier(.22, 1, .36, 1);
}
.folder-block:hover > .folder-children {
  border-left-color: var(--guide-line-hover);
}
.folder-children .folder-children {
  margin-left: 11px;
  padding-left: 8px;
}
.folder-children .folder-block {
  margin: 1px 0 2px;
}
.folder-empty {
  height: 26px;
  line-height: 26px;
  padding: 0 10px;
  font-size: 11px;
  color: var(--faint);
  border-radius: 7px;
}
.folder-empty.drag-into {
  background: var(--mark-soft);
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--mark);
}

/* ================= TAB ROWS ================= */
.row {
  display: flex;
  height: 34px;
  align-items: center;
  position: relative;
  border-radius: 10px;
  min-width: 0;
  margin-bottom: 2px;
  transition: background-color 130ms ease, opacity 150ms ease, box-shadow 140ms ease;
}
.row:hover, .row:focus-within, .row.menu-open {
  background: var(--hover);
  box-shadow: inset 0 1px 0 var(--row-sheen);
}
.row.active {
  background: var(--active);
  box-shadow: var(--active-shadow);
}
.row.sleeping {
  opacity: 0.54;
}
.row.sleeping:hover, .row.sleeping:focus-within, .row.sleeping.menu-open {
  opacity: 0.94;
}
.row-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  height: 34px;
  text-align: left;
  padding: 0 10px;
}
.row-title:hover { background: transparent; }
.title-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 430;
}
.row.sleeping .title-text { color: var(--muted); }
.active .title-text { font-weight: 590; }
.favicon {
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  flex: none;
  color: var(--faint);
  overflow: hidden;
}
.favicon > * { grid-area: 1/1; }
.favicon img { width: 16px; height: 16px; object-fit: contain; border-radius: 4px; }
.favicon svg { width: 15px; height: 15px; }

.sleep-tag {
  font-size: 9.5px;
  line-height: 1;
  padding: 2.5px 6px;
  border-radius: 99px;
  background: var(--field);
  border: 1px solid var(--line);
  color: var(--muted);
  white-space: nowrap;
  flex: none;
  margin-right: 6px;
}
.drifted-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mark);
  box-shadow: 0 0 0 2.5px var(--mark-soft);
  flex: none;
  margin-right: 7px;
}
.row:is(:hover,:focus-within,.menu-open) .sleep-tag,
.row:is(:hover,:focus-within,.menu-open) .drifted-dot {
  display: none;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 0;
  overflow: hidden;
  opacity: 0;
}
.row:is(:hover,:focus-within,.menu-open) .row-actions,
.folder-row:is(:hover,:focus-within,.menu-open) .row-actions {
  width: auto;
  opacity: 1;
  padding-right: 4px;
}
.row-actions button {
  width: 23px;
  height: 23px;
  flex: none;
  display: grid;
  place-items: center;
  color: var(--muted);
  border-radius: 7px;
  transition: background-color 130ms ease, color 130ms ease, transform 130ms ease, box-shadow 130ms ease;
}
.row-actions button:hover { color: var(--ink); background: var(--line-strong); }
.row-actions button.act-reset {
  color: var(--mark);
  background: var(--mark-soft);
  box-shadow: inset 0 0 0 1px var(--mark-border);
}
.row-actions button.act-reset:hover {
  background: var(--mark);
  color: #fff;
  box-shadow: 0 2px 8px var(--mark-glow);
}
.row-actions svg { width: 13px; height: 13px; }
.row[data-kind="archive"] .row-actions, .row.editing .row-actions { display: none; }
.row.editing .row-title { flex: none; }
.row.editing .title-text,
.row.editing .sleep-tag,
.row.editing .drifted-dot { display: none; }

.inline-name {
  flex: 1;
  margin-right: 4px;
  height: 26px;
  min-width: 0;
  padding: 0 7px;
  background: var(--active);
  border: 1.5px solid var(--mark);
  border-radius: 7px;
  box-shadow: 0 0 0 3px var(--mark-soft);
  font-size: 12.5px;
  user-select: text;
}

.dragging { opacity: .42; }
.drag-before, .drag-after, .drop-end { position: relative; }
.drag-before::before, .drag-after::after, .drop-end::after {
  content: "";
  position: absolute;
  left: 6px;
  right: 6px;
  height: 2px;
  background: var(--mark);
  border-radius: 2px;
  box-shadow: 0 0 6px var(--mark-glow);
  z-index: 2;
  pointer-events: none;
}
.drag-before::before { top: -1px; }
.drag-after::after, .drop-end::after { bottom: -1px; }

.empty { margin: 2px 10px 4px; padding: 6px 0; color: var(--muted); font-size: 12px; }
.archive-date { margin: 7px 10px 4px; font-size: 10.5px; color: var(--faint); font-weight: 560; }
.empty-view { margin: 16vh auto 0; text-align: center; color: var(--muted); font-size: 12px; }
.empty-view svg { display: block; margin: 0 auto 10px; width: 24px; height: 24px; opacity: 0.75; }

/* ================= FOOTER ================= */
.tk-footer {
  display: flex;
  align-items: center;
  flex: none;
  gap: 4px;
  height: 36px;
  padding: 0 12px;
  border-top: 1px solid var(--line);
}
.tk-footer button {
  height: 26px;
  padding: 0 7px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  flex-shrink: 0;
  border-radius: 8px;
}
.tk-footer button[aria-pressed="true"] { color: var(--ink); }
.archive-toggle[aria-pressed="true"] {
  background: var(--active);
  box-shadow: var(--tile-shadow);
}
.archive-count {
  font: 10px/16px -apple-system, BlinkMacSystemFont, sans-serif;
  min-width: 16px;
  text-align: center;
  padding: 0 4px;
  border-radius: 99px;
  background: var(--line);
}
.spacer { flex: 1; }
.status-dot { width: 6px; height: 6px; border-radius: 50%; border: 1.5px solid var(--faint); flex: none; }
[aria-pressed="true"] .status-dot { background: var(--on); border-color: var(--on); box-shadow: 0 0 6px rgba(63, 138, 102, 0.45); }
.tk-footer .icon-button { width: 26px; height: 26px; padding: 0; }

/* Standard notification toast */
.tk-toast {
  position: absolute;
  bottom: 44px;
  left: 10px;
  right: 10px;
  z-index: 25;
  width: fit-content;
  max-width: calc(100% - 20px);
  padding: 7px 11px;
  font-size: 12px;
  border: 1px solid var(--glass-border-strong);
  border-radius: 10px;
  background: var(--paper);
  backdrop-filter: blur(20px) saturate(1.4);
  -webkit-backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: 0 8px 24px var(--shadow), inset 0 1px 0 var(--row-sheen);
  pointer-events: none;
}
.tk-toast:empty { display: none; }
.tk-toast.error, .danger { color: var(--danger); }

/* 5-Second Undo Clear Toast (Arc Frosted Capsule) */
.tk-undo-toast {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 44px;
  z-index: 28;
  background: var(--undo-bg);
  color: var(--undo-ink);
  backdrop-filter: blur(22px) saturate(1.45);
  -webkit-backdrop-filter: blur(22px) saturate(1.45);
  border: 1px solid var(--undo-border);
  border-radius: 12px;
  padding: 9px 11px 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 540;
  box-shadow: 0 16px 38px -8px rgba(14, 12, 28, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  overflow: hidden;
  transform: translate3d(0, 14px, 0) scale(0.98);
  opacity: 0;
  pointer-events: none;
  transition: transform 220ms cubic-bezier(.22, 1, .36, 1), opacity 170ms ease;
}
.tk-undo-toast.show {
  transform: translate3d(0, 0, 0) scale(1);
  opacity: 1;
  pointer-events: auto;
}
.tk-undo-msg {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tk-undo-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px !important;
  border-radius: 99px !important;
  font-size: 11.5px;
  font-weight: 640;
  white-space: nowrap;
  background: var(--mark) !important;
  color: #fff !important;
  box-shadow: 0 2px 10px var(--mark-glow), inset 0 1px 0 rgba(255, 255, 255, 0.28);
  font-variant-numeric: tabular-nums;
  transition: filter 140ms ease, transform 140ms ease;
}
.tk-undo-btn:hover { filter: brightness(1.1); transform: translateY(-0.5px); }
.tk-undo-btn svg { width: 12px; height: 12px; }
.tk-undo-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: linear-gradient(90deg, var(--mark), #c0b6ff);
  box-shadow: 0 0 8px var(--mark-glow);
  transform-origin: left center;
  transform: scaleX(0);
}

/* ================= CONTEXT MENU ================= */
.tk-menu {
  position: absolute;
  width: 210px;
  max-width: calc(100% - 12px);
  max-height: calc(100% - 12px);
  overflow-y: auto;
  padding: 5px;
  z-index: 22;
  color: var(--ink);
  background: var(--paper);
  backdrop-filter: blur(24px) saturate(1.45);
  -webkit-backdrop-filter: blur(24px) saturate(1.45);
  border: 1px solid var(--glass-border-strong);
  border-radius: 12px;
  box-shadow: 0 14px 36px -6px var(--shadow), 0 2px 8px var(--shadow), inset 0 1px 0 var(--row-sheen);
}
.tk-menu button {
  display: flex;
  width: 100%;
  align-items: center;
  text-align: left;
  gap: 8px;
  padding: 0 9px;
  height: 30px;
  font-size: 12px;
  white-space: nowrap;
  border-radius: 8px;
}
.tk-menu button:hover, .tk-menu button:focus-visible { background: var(--hover); outline: 0; }
.tk-menu button svg { color: var(--muted); width: 14px; height: 14px; }
.tk-menu kbd { margin-left: auto; }
.tk-menu hr { border: 0; border-top: 1px solid var(--line); margin: 4px 6px; }
.tk-menu .menu-label {
  padding: 4px 9px 2px;
  font-size: 10px;
  font-weight: 640;
  color: var(--faint);
}

/* ================= SETTINGS & CONSENT SHEETS ================= */
.sheet-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: rgba(18, 16, 28, 0.26);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 8px;
}
.sheet-dialog {
  color: var(--ink);
  background: var(--paper);
  backdrop-filter: blur(24px) saturate(1.45);
  -webkit-backdrop-filter: blur(24px) saturate(1.45);
  border: 1px solid var(--glass-border-strong);
  border-radius: 14px;
  box-shadow: 0 18px 44px -8px var(--shadow), 0 2px 8px var(--shadow), inset 0 1px 0 var(--row-sheen);
  max-height: calc(100% - 8px);
  overflow-y: auto;
  padding: 0 14px 13px;
}
.sheet-dialog.consent {
  margin: auto 0;
  padding: 16px;
}
.sheet-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 13px 0 9px;
  position: sticky;
  top: 0;
  background: var(--paper-solid);
  z-index: 1;
}
.sheet-heading h1, .sheet-dialog h2 { margin: 0; font-size: 15px; font-weight: 630; }
.sheet-heading small { font-size: 10.5px; color: var(--faint); }
.sheet-heading button { margin-left: auto; }

.setting { padding: 11px 0; border-top: 1px solid var(--line); }
.setting h2 { display: flex; align-items: center; gap: 6px; font-size: 12.5px; margin: 0 0 6px; }
.setting h2 svg { width: 14px; height: 14px; color: var(--muted); }
.sheet-dialog p { font-size: 11.5px; color: var(--muted); margin: 5px 0; line-height: 1.55; }
.setting-row, .key-line, .dialog-actions { display: flex; align-items: center; gap: 7px; }
.setting-row { margin-top: 7px; font-size: 12px; flex-wrap: wrap; }

.segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 3px;
  border-radius: 10px;
  background: var(--line);
  margin: 6px 0;
}
.segmented button {
  height: 28px;
  font-size: 11.5px;
  font-weight: 540;
  color: var(--muted);
  white-space: nowrap;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 0 6px;
}
.segmented button svg { width: 13px; height: 13px; }
.segmented button[aria-pressed="true"] {
  background: var(--active);
  color: var(--ink);
  box-shadow: var(--tile-shadow);
}

.toggle-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
}
.toggle-pill {
  padding: 3.5px 10px;
  font-size: 11px;
  border-radius: 99px;
  background: var(--line);
  color: var(--muted);
  font-weight: 560;
  white-space: nowrap;
  flex: none;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.toggle-pill[aria-pressed="true"] {
  background: var(--mark-soft);
  color: var(--mark);
  box-shadow: inset 0 0 0 1px var(--mark-border);
}

.range-line {
  margin-top: 10px;
  font-size: 12px;
}
.range-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.range-val {
  font-size: 11px;
  font-weight: 620;
  color: var(--mark);
  font-variant-numeric: tabular-nums;
}
.range-input {
  width: 100%;
  height: 18px;
  accent-color: var(--mark);
  cursor: pointer;
  margin: 0;
}

.hours-input {
  width: 54px;
  min-width: 0;
  margin-left: auto;
  padding: 4px 6px;
  background: var(--field);
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  user-select: text;
}
.soft-button, .dialog-actions button {
  padding: 5px 10px;
  font-size: 11.5px;
  font-weight: 540;
  white-space: nowrap;
  background: var(--line);
  border-radius: 8px;
}
.text-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--mark);
  padding: 3px 4px;
  font-size: 11.5px;
  font-weight: 560;
  white-space: nowrap;
}
.text-button svg { width: 12px; height: 12px; }
.key-line { margin: 4px 0; font-size: 11.5px; }
.key-line kbd { margin-left: auto; }
.dialog-actions { justify-content: flex-end; margin-top: 14px; }
.dialog-actions .primary { background: var(--mark); color: #fff; box-shadow: 0 2px 10px var(--mark-glow); }

/* ================= COMMAND PALETTE (Cmd+K / Ctrl+K) ================= */
.tk-palette-backdrop {
  position: absolute;
  inset: 0;
  z-index: 40;
  background: rgba(16, 14, 26, 0.32);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12vh 12px 16px;
  font: var(--tk-font);
  color: var(--ink);
  opacity: 0;
  pointer-events: none;
  transition: opacity 160ms ease;
}
.tk-palette-backdrop[data-scope="viewport"] {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: 10;
}
.tk-palette-backdrop[data-scope="shell"] {
  padding: 12px 8px;
}
.tk-palette-backdrop.open {
  opacity: 1;
  pointer-events: auto;
}
.tk-palette {
  width: min(536px, 100%);
  max-height: min(468px, 76vh);
  background: var(--palette-bg);
  backdrop-filter: blur(28px) saturate(1.55);
  -webkit-backdrop-filter: blur(28px) saturate(1.55);
  border: 1px solid var(--glass-border-strong);
  border-radius: 16px;
  box-shadow:
    var(--overlay-shadow),
    inset 0 1px 0 var(--glass-border-strong);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: translate3d(0, -10px, 0) scale(0.98);
  transition: transform 200ms cubic-bezier(.22, 1, .36, 1);
  will-change: transform;
}
.tk-palette-backdrop.open .tk-palette {
  transform: translate3d(0, 0, 0) scale(1);
}
.tk-palette-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
  flex: none;
}
.tk-palette-head svg {
  width: 16px;
  height: 16px;
  color: var(--mark);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}
.tk-palette-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none !important;
  background: transparent;
  font-size: 14px;
  font-weight: 450;
  color: var(--ink);
  user-select: text;
}
.tk-palette-input::placeholder { color: var(--muted); }
.tk-palette-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 7px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}
.tk-pal-group {
  padding: 7px 9px 3px;
  font-size: 10.5px;
  font-weight: 660;
  color: var(--faint);
  letter-spacing: 0.03em;
}
.tk-pal-item {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px !important;
  border-radius: 10px !important;
  text-align: left;
  color: var(--ink);
  transition: background-color 110ms ease, box-shadow 110ms ease;
}
.tk-pal-item:hover { background: var(--hover); }
.tk-pal-item.selected {
  background: var(--mark-soft);
  box-shadow: inset 0 0 0 1px var(--mark-border);
  color: var(--ink);
}
.tk-pal-icon {
  width: 18px;
  height: 18px;
  flex: none;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.tk-pal-item.selected .tk-pal-icon { color: var(--mark); }
.tk-pal-icon img { width: 16px; height: 16px; object-fit: contain; border-radius: 4px; }
.tk-pal-icon svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tk-pal-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.tk-pal-title {
  font-size: 12.5px;
  font-weight: 540;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-pal-sub {
  font-size: 10.5px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tk-pal-badge {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
  padding: 2.5px 7px;
  border-radius: 99px;
  background: var(--field);
  border: 1px solid var(--line);
  color: var(--muted);
}
.tk-pal-badge.accent {
  background: var(--mark-soft);
  border-color: var(--mark-border);
  color: var(--mark);
}
.tk-pal-empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--muted);
  font-size: 12px;
}
.tk-palette-foot {
  padding: 7px 14px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10.5px;
  color: var(--faint);
  flex: none;
}

[hidden] { display: none !important; }

@media (pointer: coarse) {
  .row:not([data-kind="archive"]) .row-actions,
  .folder-row .row-actions { width: auto; opacity: 1; }
  .row-actions button:not(.row-more) { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .row-actions, button { transition: opacity 120ms ease, background-color 120ms ease; }
}
`;

  const DRAWER_HOST_CSS = `
:host {
  all: initial;
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  width: 0 !important;
  height: 100vh !important;
  z-index: 2147483647 !important;
  pointer-events: none !important;
  contain: style;
}

/* 4px visual indicator bar + 14px invisible left-edge hit zone (non-blocking for host page clicks!) */
.tk-edge-trigger {
  position: fixed;
  top: 0;
  left: 0;
  width: 14px;
  height: 100vh;
  pointer-events: none;
  z-index: 2;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: flex-start;
}
.tk-edge-pill {
  width: 4px;
  height: 76px;
  border-radius: 0 5px 5px 0;
  background: linear-gradient(180deg, var(--mark), rgba(93, 79, 214, 0.72));
  box-shadow: 0 2px 10px var(--mark-glow);
  opacity: 0.36;
  pointer-events: auto;
  cursor: pointer;
  transform: translate3d(0, 0, 0) scaleY(1);
  will-change: transform, opacity;
  transition: opacity 150ms ease, transform 180ms cubic-bezier(.22, 1, .36, 1), width 150ms ease;
}
.tk-edge-pill:hover,
.tk-edge-trigger[data-peeking="true"] .tk-edge-pill {
  opacity: 0.94;
  width: 5px;
  transform: translate3d(0, 0, 0) scaleY(1.38);
}

.tk-rail {
  position: fixed;
  top: 0;
  left: 0;
  width: 48px;
  height: 100vh;
  pointer-events: auto;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 9px 0;
  gap: 5px;
  background:
    var(--glass-sheen),
    rgba(var(--rail-rgb), var(--tk-bg-opacity, 0.92));
  backdrop-filter: blur(24px) saturate(1.45);
  -webkit-backdrop-filter: blur(24px) saturate(1.45);
  border-right: 1px solid var(--line-strong);
  box-shadow:
    6px 0 24px -6px var(--shadow),
    inset -1px 0 0 var(--glass-border);
  font: var(--tk-font);
  color: var(--ink);
  transform: translate3d(0, 0, 0);
  will-change: transform;
  transition: transform 200ms cubic-bezier(.22, 1, .36, 1), opacity 150ms ease;
}
.tk-rail[data-hidden="true"] {
  opacity: 0;
  pointer-events: none;
  transform: translate3d(-100%, 0, 0);
}
.tk-rail-list {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 2px 0;
}
.tk-rail-list::-webkit-scrollbar { display: none; }
.tk-rail-sep {
  width: 24px;
  height: 1px;
  background: var(--line-strong);
  margin: 3px 0;
  flex: none;
}
.tk-rail-btn {
  width: 34px;
  height: 34px;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 10px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: var(--muted);
  position: relative;
  flex: none;
  padding: 0;
  transition: background-color 140ms ease, transform 140ms cubic-bezier(.22, 1, .36, 1), box-shadow 140ms ease, border-color 140ms ease;
}
.tk-rail-btn:hover {
  background: var(--glass-tile-hover);
  border-color: var(--tile-border);
  box-shadow: var(--tile-shadow);
  color: var(--ink);
  transform: translateY(-1px);
}
.tk-rail-btn.active {
  background: var(--active);
  color: var(--ink);
  box-shadow: var(--active-shadow);
}
.tk-rail-btn.active::after {
  content: "";
  position: absolute;
  left: -6px;
  width: 3px;
  height: 15px;
  border-radius: 0 3px 3px 0;
  background: var(--mark);
  box-shadow: 0 0 8px var(--mark-glow);
}
.tk-rail-btn.sleeping { opacity: 0.52; }
.tk-rail-btn.folder { color: var(--mark); }
.tk-rail-btn svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  pointer-events: none;
}
.tk-rail-btn img {
  width: 17px;
  height: 17px;
  object-fit: contain;
  border-radius: 4px;
  pointer-events: none;
}
.tk-rail-badge {
  position: absolute;
  right: 3px;
  bottom: 3px;
  min-width: 13px;
  height: 13px;
  padding: 0 3px;
  border-radius: 99px;
  background: var(--mark);
  color: #fff;
  font-size: 9px;
  line-height: 13px;
  font-weight: 660;
  text-align: center;
  box-shadow: 0 1px 4px var(--mark-glow);
}

.tk-drawer-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: var(--tk-width, 300px);
  max-width: min(92vw, 420px);
  height: 100vh;
  z-index: 3;
  pointer-events: none;
  transform: translate3d(calc(-100% - 20px), 0, 0);
  opacity: 0;
  will-change: transform;
  transition: transform 230ms cubic-bezier(.22, 1, .36, 1), opacity 170ms ease;
}
.tk-drawer-overlay[data-open="true"] {
  transform: translate3d(0, 0, 0);
  opacity: 1;
  pointer-events: auto;
}
.tk-drawer-overlay[data-floating="true"] {
  padding: 8px 0 8px 8px;
}
.tk-drawer-overlay[data-floating="true"] .tk-shell[data-surface="drawer"] {
  border-radius: 15px;
  border: 1px solid var(--glass-border-strong);
  box-shadow:
    var(--overlay-shadow),
    inset 0 1px 0 var(--glass-border-strong);
}
`;

  globalThis.TabKeeperStyles = { PANEL_CSS, DRAWER_HOST_CSS };
})();
