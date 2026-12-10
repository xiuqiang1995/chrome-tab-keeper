(() => {
  const PANEL_CSS = `
:host, :root {
  color-scheme: light dark;
  --tk-font: 13px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  --top: #eceaf0;
  --bottom: #f0ede8;
  --top-alpha: rgba(236, 234, 240, 0.94);
  --bottom-alpha: rgba(240, 237, 232, 0.94);
  --rail-bg: rgba(238, 236, 241, 0.92);
  --ink: #302e37;
  --muted: #676570;
  --faint: #75727d;
  --line: rgba(53, 48, 63, 0.11);
  --hover: rgba(255, 255, 255, 0.56);
  --active: #fffefd;
  --paper: #fbfaf9;
  --field: rgba(255, 255, 255, 0.52);
  --mark: #735f86;
  --mark-soft: rgba(115, 95, 134, 0.14);
  --on: #56816b;
  --danger: #aa463c;
  --shadow: rgba(57, 51, 72, 0.12);
  --overlay-shadow: 0 18px 48px rgba(32, 26, 46, 0.22), 0 4px 14px rgba(32, 26, 46, 0.10);
}
@media (prefers-color-scheme: dark) {
  :host, :root {
    --top: #292833;
    --bottom: #27272a;
    --top-alpha: rgba(41, 40, 51, 0.95);
    --bottom-alpha: rgba(39, 39, 42, 0.95);
    --rail-bg: rgba(38, 37, 46, 0.92);
    --ink: #eeeaf0;
    --muted: #bbb6c2;
    --faint: #a29ca9;
    --line: rgba(240, 233, 255, 0.13);
    --hover: rgba(255, 255, 255, 0.07);
    --active: #44414b;
    --paper: #333139;
    --field: rgba(255, 255, 255, 0.06);
    --mark: #c4afd5;
    --mark-soft: rgba(196, 175, 213, 0.18);
    --on: #91bea0;
    --danger: #f3a79a;
    --shadow: rgba(0, 0, 0, 0.28);
    --overlay-shadow: 0 20px 54px rgba(0, 0, 0, 0.52), 0 4px 16px rgba(0, 0, 0, 0.34);
  }
}

*, *::before, *::after { box-sizing: border-box; }

.tk-shell {
  font: var(--tk-font);
  color: var(--ink);
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
  background: linear-gradient(155deg, var(--top), var(--bottom) 94%);
  -webkit-font-smoothing: antialiased;
  user-select: none;
}

.tk-shell[data-surface="sidepanel"] {
  border-right: 1px solid var(--line);
}
.tk-shell[data-surface="sidepanel"][data-side="right"] {
  border-left: 1px solid var(--line);
  border-right: 0;
}

.tk-shell[data-surface="drawer"] {
  background: linear-gradient(155deg, var(--top-alpha), var(--bottom-alpha) 94%);
  backdrop-filter: blur(18px) saturate(1.25);
  -webkit-backdrop-filter: blur(18px) saturate(1.25);
  border-right: 1px solid var(--line);
  border-radius: 0 14px 14px 0;
  box-shadow: var(--overlay-shadow);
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

:where(.tk-shell button, .tk-shell input) {
  font: inherit;
  color: inherit;
  margin: 0;
}

.tk-shell button {
  border: none;
  background: transparent;
  border-radius: 7px;
  cursor: pointer;
  padding: 0;
}
.tk-shell button:hover { background-color: var(--hover); }
.tk-shell button:active { filter: brightness(.95); }
.tk-shell button:focus-visible,
.tk-shell input:focus-visible { outline: 2px solid var(--mark); outline-offset: -2px; }
.tk-shell button:disabled { opacity: .45; cursor: default; }
.tk-shell button, .tk-shell .row { -webkit-tap-highlight-color: transparent; }

.icon-button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  color: var(--muted);
}
.icon-button[aria-pressed="true"] {
  color: var(--mark);
  background: var(--mark-soft);
}

.tk-header {
  padding: 8px 10px 4px;
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.search {
  height: 29px;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 6px;
  padding: 0 8px;
  border-radius: 8px;
  color: var(--muted);
  background: var(--field);
  box-shadow: inset 0 0 0 1px var(--line);
}
.search:focus-within { box-shadow: inset 0 0 0 1.5px var(--mark); }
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
.search input::placeholder { color: var(--muted); opacity: 1; }
.tk-shell kbd {
  font: 10.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--muted);
}
.search kbd {
  width: 14px;
  text-align: center;
  border: 1px solid var(--line);
  border-radius: 3px;
}

.tk-fallback-banner {
  margin: 2px 10px 2px;
  padding: 5px 8px;
  border-radius: 7px;
  background: var(--mark-soft);
  color: var(--ink);
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.tk-fallback-banner svg { width: 13px; height: 13px; color: var(--mark); }

.tk-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--line) transparent;
  padding: 0 8px 8px;
}

.zone { padding: 4px 0 9px; }
.zone + .zone { border-top: 1px solid var(--line); padding-top: 6px; }
.section-heading, .window-heading { display: flex; align-items: center; gap: 6px; }
.section-heading { height: 27px; padding: 0 7px; color: var(--muted); }
.section-heading > svg { width: 13px; height: 13px; color: var(--faint); }
.section-heading h2 { margin: 0; font-size: 11.5px; line-height: 1; font-weight: 650; letter-spacing: .18px; }
.count { font-size: 10px; color: var(--faint); font-variant-numeric: tabular-nums; }
.section-action {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  height: 22px;
  font-size: 10.5px;
  font-weight: 550;
  color: var(--muted);
}
.section-action svg { width: 13px; height: 13px; }
.section-action:hover { color: var(--ink); }

.window-heading {
  padding: 2px 7px;
  height: 25px;
  width: 100%;
  text-align: left;
  color: var(--muted);
  font-size: 10.5px;
}
.window-heading svg { width: 12px; height: 12px; transition: transform 120ms ease; }
.window-heading[aria-expanded="false"] svg { transform: rotate(-90deg); }

.folder-block {
  margin: 1px 0 3px;
  border-radius: 9px;
}
.folder-row {
  display: flex;
  height: 32px;
  align-items: center;
  position: relative;
  border-radius: 8px;
  min-width: 0;
}
.folder-row:hover, .folder-row:focus-within, .folder-row.menu-open { background: var(--hover); }
.folder-row.drag-into {
  background: var(--mark-soft);
  box-shadow: inset 0 0 0 1.5px var(--mark);
}
.folder-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
  height: 32px;
  text-align: left;
  padding: 0 7px;
}
.folder-toggle:hover { background: transparent; }
.folder-chevron {
  width: 12px !important;
  height: 12px !important;
  color: var(--faint);
  transition: transform 120ms ease;
}
.folder-row[data-collapsed="true"] .folder-chevron { transform: rotate(-90deg); }
.folder-icon {
  width: 15px !important;
  height: 15px !important;
  color: var(--mark);
}
.folder-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 540;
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
  margin-left: 12px;
  padding-left: 7px;
  border-left: 1px solid var(--line);
}
.folder-empty {
  height: 26px;
  line-height: 26px;
  padding: 0 8px;
  font-size: 11px;
  color: var(--faint);
  border-radius: 6px;
}
.folder-empty.drag-into {
  background: var(--mark-soft);
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--mark);
}

.row {
  display: flex;
  height: 32px;
  align-items: center;
  position: relative;
  border-radius: 8px;
  min-width: 0;
}
.row:hover, .row:focus-within, .row.menu-open { background: var(--hover); }
.row.active {
  background: var(--active);
  box-shadow: 0 1px 3px var(--shadow), inset 0 0 0 .5px var(--line);
}
.row-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  height: 32px;
  text-align: left;
  padding: 0 8px;
}
.row-title:hover { background: transparent; }
.title-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 400;
}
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
.favicon img { width: 16px; height: 16px; object-fit: contain; border-radius: 3px; }
.favicon svg { width: 15px; height: 15px; }

.row-actions {
  display: flex;
  align-items: center;
  width: 0;
  overflow: hidden;
  opacity: 0;
}
.row:is(:hover,:focus-within,.menu-open) .row-actions,
.folder-row:is(:hover,:focus-within,.menu-open) .row-actions {
  width: auto;
  opacity: 1;
  padding-right: 3px;
}
.row-actions button {
  width: 23px;
  height: 24px;
  flex: none;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.row-actions button:hover { color: var(--ink); background: var(--line); }
.row-actions svg { width: 13px; height: 13px; }
.row[data-kind="archive"] .row-actions, .row.editing .row-actions { display: none; }
.row.editing .row-title { flex: none; }
.row.editing .title-text { display: none; }

.inline-name {
  flex: 1;
  margin-right: 4px;
  height: 25px;
  min-width: 0;
  padding: 0 6px;
  background: var(--active);
  border: 1.5px solid var(--mark);
  border-radius: 6px;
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
  z-index: 2;
  pointer-events: none;
}
.drag-before::before { top: -1px; }
.drag-after::after, .drop-end::after { bottom: -1px; }

.empty { margin: 2px 7px 4px; padding: 6px 0; color: var(--muted); font-size: 12px; }
.archive-date { margin: 6px 8px 4px; font-size: 10.5px; color: var(--faint); font-weight: 500; }
.empty-view { margin: 16vh auto 0; text-align: center; color: var(--muted); font-size: 12px; }
.empty-view svg { display: block; margin: 0 auto 10px; width: 24px; height: 24px; }

.tk-footer {
  display: flex;
  align-items: center;
  flex: none;
  gap: 3px;
  height: 34px;
  padding: 0 8px;
  border-top: 1px solid var(--line);
}
.tk-footer button {
  height: 26px;
  padding: 0 6px;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--muted);
}
.tk-footer button[aria-pressed="true"] { color: var(--ink); }
.archive-toggle[aria-pressed="true"] { background: var(--active); }
.archive-count {
  font: 10px/16px -apple-system, BlinkMacSystemFont, sans-serif;
  min-width: 16px;
  text-align: center;
  padding: 0 4px;
  border-radius: 5px;
  background: var(--line);
}
.spacer { flex: 1; }
.status-dot { width: 6px; height: 6px; border-radius: 50%; border: 1.5px solid var(--faint); }
[aria-pressed="true"] .status-dot { background: var(--on); border-color: var(--on); }
.tk-footer .icon-button { width: 26px; height: 26px; padding: 0; }

.tk-toast {
  position: absolute;
  bottom: 42px;
  left: 9px;
  right: 9px;
  z-index: 25;
  width: fit-content;
  max-width: calc(100% - 18px);
  padding: 7px 10px;
  font-size: 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--paper);
  box-shadow: 0 4px 16px var(--shadow);
  pointer-events: none;
}
.tk-toast:empty { display: none; }
.tk-toast.error, .danger { color: var(--danger); }

.tk-menu {
  position: absolute;
  width: 196px;
  max-width: calc(100% - 12px);
  max-height: calc(100% - 12px);
  overflow-y: auto;
  padding: 4px;
  z-index: 20;
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 11px;
  box-shadow: 0 10px 30px var(--shadow), 0 2px 6px var(--shadow);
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
}
.tk-menu button:hover, .tk-menu button:focus-visible { background: var(--line); outline: 0; }
.tk-menu button svg { color: var(--muted); width: 14px; height: 14px; }
.tk-menu kbd { margin-left: auto; }
.tk-menu hr { border: 0; border-top: 1px solid var(--line); margin: 3px 5px; }
.tk-menu .menu-label {
  padding: 4px 9px 2px;
  font-size: 10px;
  font-weight: 600;
  color: var(--faint);
}

.sheet-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: rgba(25, 23, 32, 0.24);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 8px;
}
.sheet-dialog {
  color: var(--ink);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 12px 34px var(--shadow), 0 2px 8px var(--shadow);
  max-height: calc(100% - 8px);
  overflow-y: auto;
  padding: 0 14px 12px;
}
.sheet-dialog.consent {
  margin: auto 0;
  padding: 16px;
}
.sheet-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 13px 0 8px;
  position: sticky;
  top: 0;
  background: var(--paper);
  z-index: 1;
}
.sheet-heading h1, .sheet-dialog h2 { margin: 0; font-size: 15px; font-weight: 620; }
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
  border-radius: 9px;
  background: var(--line);
  margin: 6px 0;
}
.segmented button {
  height: 27px;
  font-size: 11.5px;
  font-weight: 520;
  color: var(--muted);
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.segmented button svg { width: 13px; height: 13px; }
.segmented button[aria-pressed="true"] {
  background: var(--active);
  color: var(--ink);
  box-shadow: 0 1px 3px var(--shadow);
}

.toggle-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 7px;
  font-size: 12px;
}
.toggle-pill {
  padding: 3px 9px;
  font-size: 11px;
  border-radius: 99px;
  background: var(--line);
  color: var(--muted);
  font-weight: 550;
}
.toggle-pill[aria-pressed="true"] {
  background: var(--mark-soft);
  color: var(--mark);
}

.hours-input {
  width: 52px;
  min-width: 0;
  margin-left: auto;
  padding: 3px 5px;
  background: var(--field);
  border: 1px solid var(--line);
  border-radius: 5px;
  user-select: text;
}
.soft-button, .dialog-actions button {
  padding: 4px 9px;
  font-size: 11.5px;
  background: var(--line);
  border-radius: 6px;
}
.text-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--mark);
  padding: 3px 2px;
  font-size: 11.5px;
  font-weight: 560;
}
.text-button svg { width: 12px; height: 12px; }
.key-line { margin: 4px 0; font-size: 11.5px; }
.key-line kbd { margin-left: auto; }
.dialog-actions { justify-content: flex-end; margin-top: 13px; }
.dialog-actions .primary { background: var(--ink); color: var(--paper); }

[hidden] { display: none !important; }

@media (pointer: coarse) {
  .row:not([data-kind="archive"]) .row-actions,
  .folder-row .row-actions { width: auto; opacity: 1; }
  .row-actions button:not(.row-more) { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .row-actions, button { transition: opacity 110ms ease, background-color 110ms ease; }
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
  contain: layout style;
}

.tk-edge-trigger {
  position: fixed;
  top: 0;
  left: 0;
  width: 4px;
  height: 100vh;
  pointer-events: auto;
  z-index: 2;
  background: transparent;
  display: flex;
  align-items: center;
}
.tk-edge-trigger::after {
  content: "";
  width: 3px;
  height: 44px;
  margin-left: 1px;
  border-radius: 99px;
  background: var(--mark);
  opacity: 0;
  transition: opacity 120ms ease, transform 120ms ease;
  transform: scaleY(0.75);
}
.tk-edge-trigger:hover::after,
.tk-edge-trigger[data-peeking="true"]::after {
  opacity: 0.65;
  transform: scaleY(1);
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
  padding: 8px 0;
  gap: 5px;
  background: var(--rail-bg);
  backdrop-filter: blur(16px) saturate(1.2);
  -webkit-backdrop-filter: blur(16px) saturate(1.2);
  border-right: 1px solid var(--line);
  box-shadow: 2px 0 12px var(--shadow);
  font: var(--tk-font);
  color: var(--ink);
  transition: transform 170ms cubic-bezier(.22, 1, .36, 1), opacity 140ms ease;
}
.tk-rail[data-hidden="true"] {
  opacity: 0;
  pointer-events: none;
  transform: translateX(-100%);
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
  gap: 4px;
  padding: 2px 0;
}
.tk-rail-list::-webkit-scrollbar { display: none; }
.tk-rail-sep {
  width: 24px;
  height: 1px;
  background: var(--line);
  margin: 3px 0;
  flex: none;
}
.tk-rail-btn {
  width: 34px;
  height: 34px;
  border: none;
  background: transparent;
  border-radius: 9px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: var(--muted);
  position: relative;
  flex: none;
  padding: 0;
}
.tk-rail-btn:hover { background: var(--hover); color: var(--ink); }
.tk-rail-btn.active {
  background: var(--active);
  color: var(--ink);
  box-shadow: 0 1px 4px var(--shadow), inset 0 0 0 .5px var(--line);
}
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
  min-width: 12px;
  height: 12px;
  padding: 0 3px;
  border-radius: 99px;
  background: var(--mark);
  color: var(--paper);
  font-size: 9px;
  line-height: 12px;
  font-weight: 650;
  text-align: center;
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
  transform: translateX(calc(-100% - 24px));
  opacity: 0;
  transition: transform 180ms cubic-bezier(.22, 1, .36, 1), opacity 140ms ease;
}
.tk-drawer-overlay[data-open="true"] {
  transform: translateX(0);
  opacity: 1;
  pointer-events: auto;
}
`;

  globalThis.TabKeeperStyles = { PANEL_CSS, DRAWER_HOST_CSS };
})();
