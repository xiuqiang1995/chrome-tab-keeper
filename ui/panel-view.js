(() => {
  const { createIcon } = globalThis.TabKeeperIcons;
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent || "");

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function webUrl(url) {
    try {
      return ["https:", "http:"].includes(new URL(url).protocol);
    } catch {
      return false;
    }
  }

  function shortUrl(url) {
    try {
      const u = new URL(url);
      const path = u.pathname === "/" ? "" : u.pathname;
      return `${u.hostname}${path}${u.search}`.slice(0, 64);
    } catch {
      return url || "";
    }
  }

  function menuPos(x, y, width, height, viewportWidth, viewportHeight) {
    return {
      left: Math.max(6, Math.min(x, viewportWidth - width - 6)),
      top: Math.max(6, Math.min(y, viewportHeight - height - 6))
    };
  }

  function renameKey(key, composing) {
    if (composing) return "";
    if (key === "Enter") return "save";
    if (key === "Escape") return "cancel";
    return "";
  }

  function fuzzyScore(query, text) {
    if (!query) return 1;
    if (!text) return 0;
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    if (t === q) return 1000;
    if (t.startsWith(q)) return 600 - (t.length - q.length) * 0.1;
    const idx = t.indexOf(q);
    if (idx >= 0) return 400 - idx * 2 - (t.length - q.length) * 0.1;

    let qi = 0;
    let score = 0;
    let streak = 0;
    for (let ti = 0; ti < t.length && qi < q.length; ti++) {
      if (t[ti] === q[qi]) {
        qi++;
        streak++;
        const boundary = ti === 0 || /[\s\-_/.:#]/.test(t[ti - 1]);
        score += 10 + streak * 4 + (boundary ? 8 : 0);
      } else {
        streak = 0;
      }
    }
    return qi === q.length ? Math.max(1, score - (t.length - q.length) * 0.05) : 0;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {}
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  function canLoadFaviconUrl(favIconUrl, pageProtocol = globalThis.location?.protocol || "") {
    if (typeof favIconUrl !== "string") return false;
    const trimmed = favIconUrl.trim();
    if (/^(https:\/\/|data:image\/)/i.test(trimmed)) return true;
    if (/^http:\/\//i.test(trimmed)) {
      return String(pageProtocol).toLowerCase() !== "https:";
    }
    return false;
  }

  function createFaviconEl(url, favIconUrl, iconClass = "favicon") {
    const wrap = el("span", iconClass);
    wrap.setAttribute("aria-hidden", "true");
    const fallbackSvg = createIcon("page");
    wrap.append(fallbackSvg);
    if (canLoadFaviconUrl(favIconUrl)) {
      const img = el("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.loading = "lazy";
      img.addEventListener("load", () => { fallbackSvg.style.visibility = "hidden"; }, { once: true });
      img.addEventListener("error", () => img.remove(), { once: true });
      img.src = favIconUrl.trim();
      wrap.append(img);
    }
    return wrap;
  }

  class TabKeeperView {
    constructor({ container, surface = "sidepanel", transport, paletteContainer = null, onRequestCollapse, onRequestExpand, onStateChange, onOpacityPreview }) {
      this.container = container;
      this.surface = surface;
      this.transport = transport;
      this.paletteContainer = paletteContainer;
      this.onRequestCollapse = onRequestCollapse;
      this.onRequestExpand = onRequestExpand;
      this.onStateChange = onStateChange;
      this.onOpacityPreview = onOpacityPreview;

      this.model = null;
      this.view = "open";
      this.selectedId = null;
      this.menuTarget = null;
      this.editing = null;
      this.dragging = null; // { kind: "tab"|"pinned"|"folder"|"favorite", id, el }
      this.dropMark = null;
      this.collapsedWindows = new Set();
      this.entries = new Map();
      this.pinnedById = new Map();
      this.favoritesById = new Map();
      this.foldersById = new Map();
      this.busy = false;
      this.dirty = false;
      this.toastTimer = null;
      this.clickTimer = null;
      this.pendingRenameFolderId = null;

      // Undo clear toast state
      this.undoState = null; // { id, count, expiresAt, durationMs }
      this.undoTicker = null;

      // Command Palette state
      this.paletteOpen = false;
      this.paletteItems = [];
      this.paletteIndex = 0;

      this.buildDOM();
      this.bindEvents();
    }

    get rootNode() {
      return this.shell.getRootNode();
    }

    get activeElement() {
      return this.rootNode.activeElement || document.activeElement;
    }

    isInteracting() {
      return Boolean(
        this.editing ||
        this.dragging ||
        this.menuTarget ||
        this.paletteOpen ||
        !this.settingsBackdrop.hidden ||
        !this.consentBackdrop.hidden ||
        this.activeElement === this.searchInput
      );
    }

    setSide(side) {
      if (side) this.shell.dataset.side = side;
    }

    focusSearch() {
      this.searchInput.focus();
      this.searchInput.select();
    }

    openSettings() {
      this.closeMenu();
      this.closePalette();
      this.settingsBackdrop.hidden = false;
      this.updateControls();
      this.settingsCloseBtn.focus({ preventScroll: true });
    }

    toggleArchiveView(force) {
      this.closeMenu();
      const next = typeof force === "boolean" ? (force ? "archive" : "open") : (this.view === "open" ? "archive" : "open");
      this.view = next;
      this.searchInput.value = "";
      this.searchInput.placeholder = this.view === "open" ? "搜索标签或文件夹" : "搜索归档";
      this.selectedId = null;
      this.render();
      this.content.scrollTop = 0;
    }

    buildDOM() {
      this.shell = el("div", "tk-shell");
      this.shell.dataset.surface = this.surface;

      // Header
      const header = el("header", "tk-header");
      const searchLabel = el("label", "search");
      searchLabel.append(createIcon("search"));
      this.searchInput = el("input");
      this.searchInput.type = "search";
      this.searchInput.placeholder = "搜索标签或文件夹";
      this.searchInput.setAttribute("aria-label", "搜索标签、文件夹或归档");
      this.searchInput.autocomplete = "off";
      this.searchInput.spellcheck = false;

      this.cmdTriggerBtn = el("button", "search-cmd-trigger", mac ? "⌘K" : "Ctrl+K");
      this.cmdTriggerBtn.type = "button";
      this.cmdTriggerBtn.dataset.openPalette = "true";
      this.cmdTriggerBtn.title = `快捷命令条 (${mac ? "⌘K" : "Ctrl+K"})`;
      this.cmdTriggerBtn.setAttribute("aria-label", "打开快捷命令条");

      searchLabel.append(this.searchInput, this.cmdTriggerBtn);

      this.newTabBtn = el("button", "icon-button");
      this.newTabBtn.title = "新建标签";
      this.newTabBtn.setAttribute("aria-label", "新建标签");
      this.newTabBtn.append(createIcon("plus"));

      header.append(searchLabel, this.newTabBtn);

      if (this.surface === "drawer") {
        this.modeQuickBtn = el("button", "icon-button");
        this.modeQuickBtn.title = "切换收起时的样子（隐藏到左边 / 保留图标条）";
        this.modeQuickBtn.setAttribute("aria-label", "切换收起时的样子");
        this.modeQuickBtn.append(createIcon("rail"));

        this.pinDrawerBtn = el("button", "icon-button");
        this.pinDrawerBtn.title = "固定展开 / 自动收起";
        this.pinDrawerBtn.setAttribute("aria-label", "固定展开抽屉");
        this.pinDrawerBtn.setAttribute("aria-pressed", "false");
        this.pinDrawerBtn.append(createIcon("dock"));

        header.append(this.modeQuickBtn, this.pinDrawerBtn);
      }

      // Protected fallback banner (shown only in native Side Panel on protected pages)
      this.fallbackBanner = el("div", "tk-fallback-banner");
      this.fallbackBanner.hidden = true;
      this.fallbackBanner.append(createIcon("shield"), el("span", "", "受保护页面 · 已自动切换原生侧栏并共享状态"));

      // Sticky Favorites 4-col Icon Grid (outside .tk-content so it NEVER scrolls!)
      this.favsGrid = el("section", "tk-favs");
      this.favsGrid.setAttribute("aria-label", "Favorites 常用宫格");
      this.favsGrid.dataset.zone = "favorites";
      this.favsGrid.hidden = true;

      // Main scrollable content
      this.content = el("main", "tk-content");
      this.content.setAttribute("aria-label", "标签列表");

      // Footer
      const footer = el("footer", "tk-footer");
      this.archiveBtn = el("button", "archive-toggle");
      this.archiveBtn.setAttribute("aria-pressed", "false");
      this.archiveBtn.title = "查看归档";
      this.archiveCount = el("span", "archive-count", "0");
      this.archiveBtn.append(createIcon("archive"), el("span", "", "归档"), this.archiveCount);

      const spacer = el("span", "spacer");

      this.cleanupBtn = el("button");
      this.cleanupBtn.setAttribute("aria-pressed", "false");
      this.statusDot = el("i", "status-dot");
      this.statusText = el("span", "", "清理已停");
      this.cleanupBtn.append(this.statusDot, this.statusText);

      this.settingsBtn = el("button", "icon-button");
      this.settingsBtn.title = "设置";
      this.settingsBtn.setAttribute("aria-label", "设置");
      this.settingsBtn.setAttribute("aria-haspopup", "dialog");
      this.settingsBtn.append(createIcon("gear"));

      footer.append(this.archiveBtn, spacer, this.cleanupBtn, this.settingsBtn);

      // Standard Notification Toast
      this.toast = el("div", "tk-toast");
      this.toast.setAttribute("role", "status");

      // 5-Second Undo Clear Toast
      this.undoToast = el("div", "tk-undo-toast");
      this.undoToast.setAttribute("role", "status");
      this.undoToast.setAttribute("aria-live", "polite");
      this.undoToastMsg = el("span", "tk-undo-msg");
      this.undoToastBtn = el("button", "tk-undo-btn");
      this.undoToastBtn.type = "button";
      this.undoToastBtn.dataset.undoClear = "true";
      this.undoToastBtnLabel = el("span", "", "撤销 (5s)");
      this.undoToastBtn.append(createIcon("undo"), this.undoToastBtnLabel);
      this.undoToastBar = el("div", "tk-undo-bar");
      this.undoToast.append(this.undoToastMsg, this.undoToastBtn, this.undoToastBar);

      // Context menu
      this.menu = el("div", "tk-menu");
      this.menu.setAttribute("role", "menu");
      this.menu.setAttribute("aria-label", "操作菜单");
      this.menu.hidden = true;

      // Settings Sheet
      this.settingsBackdrop = el("div", "sheet-backdrop");
      this.settingsBackdrop.hidden = true;
      const settingsDialog = el("div", "sheet-dialog");
      settingsDialog.setAttribute("role", "dialog");
      settingsDialog.setAttribute("aria-modal", "true");
      settingsDialog.setAttribute("aria-label", "设置");

      const heading = el("div", "sheet-heading");
      const titleH1 = el("h1", "", "设置");
      this.versionEl = el("small", "", "v1.4.3");
      this.settingsCloseBtn = el("button", "icon-button");
      this.settingsCloseBtn.setAttribute("aria-label", "关闭设置");
      this.settingsCloseBtn.append(createIcon("close"));
      heading.append(titleH1, this.versionEl, this.settingsCloseBtn);

      // Section 1: Drawer & Dual Mode
      const sDrawer = el("section", "setting");
      const hDrawer = el("h2");
      hDrawer.append(createIcon("side"), "侧栏显示");
      const modeSeg = el("div", "segmented");
      this.modeEdgeBtn = el("button");
      this.modeEdgeBtn.dataset.drawerMode = "edge";
      this.modeEdgeBtn.append(createIcon("edge"), "收起后隐藏");
      this.modeRailBtn = el("button");
      this.modeRailBtn.dataset.drawerMode = "rail";
      this.modeRailBtn.append(createIcon("rail"), "保留图标条");
      modeSeg.append(this.modeEdgeBtn, this.modeRailBtn);

      const hoverLine = el("div", "toggle-line");
      hoverLine.append(el("span", "", "鼠标贴左边自动滑出"));
      this.hoverPeekBtn = el("button", "toggle-pill", "已开启");
      this.hoverPeekBtn.setAttribute("aria-pressed", "true");
      hoverLine.append(this.hoverPeekBtn);

      const pinLine = el("div", "toggle-line");
      pinLine.append(el("span", "", "固定展开不自动收起"));
      this.pinDefaultBtn = el("button", "toggle-pill", "自动收起");
      this.pinDefaultBtn.setAttribute("aria-pressed", "false");
      pinLine.append(this.pinDefaultBtn);

      const opacityLine = el("div", "range-line");
      const opacityHead = el("div", "range-head");
      opacityHead.append(el("span", "", "背景不透明度"));
      this.opacityValueEl = el("span", "range-val", "94%");
      opacityHead.append(this.opacityValueEl);
      this.opacityInput = el("input", "range-input");
      this.opacityInput.type = "range";
      this.opacityInput.min = "30";
      this.opacityInput.max = "100";
      this.opacityInput.step = "1";
      this.opacityInput.value = "94";
      this.opacityInput.setAttribute("aria-label", "背景不透明度");
      opacityLine.append(opacityHead, this.opacityInput);

      const modeDesc = el(
        "p",
        "",
        this.surface === "drawer"
          ? "普通网页悬浮显示；浏览器设置页等无法悬浮的页面会自动改用 Chrome 原生侧栏。"
          : "当前使用 Chrome 原生侧栏，不会遮挡网页内容；宽度与收起由浏览器控制。"
      );
      const surfaceActionRow = el("div", "setting-row");
      if (this.surface === "drawer") {
        this.openSidePanelBtn = el("button", "text-button");
        this.openSidePanelBtn.append("改用 Chrome 原生侧栏 ", createIcon("arrow"));
        surfaceActionRow.append(this.openSidePanelBtn);
        sDrawer.append(hDrawer, modeSeg, hoverLine, pinLine, opacityLine, modeDesc, surfaceActionRow);
      } else {
        this.appearanceBtn = el("button", "text-button");
        this.appearanceBtn.append("把原生侧栏移到左边 ", createIcon("arrow"));
        surfaceActionRow.append(this.appearanceBtn);
        sDrawer.append(hDrawer, modeDesc, surfaceActionRow);
      }

      // Section 2: Auto-cleanup
      const sClean = el("section", "setting");
      const hClean = el("h2");
      hClean.append(createIcon("clock"), "自动清理");
      const rowHours = el("div", "setting-row");
      const hoursLabel = el("span", "", "多久未看自动归档（小时）");
      this.hoursInput = el("input", "hours-input");
      this.hoursInput.type = "number";
      this.hoursInput.min = "1";
      this.hoursInput.max = "720";
      this.hoursInput.step = "any";
      this.hoursInput.value = "12";
      this.hoursInput.setAttribute("aria-label", "多久未看自动归档（小时）");
      this.saveHoursBtn = el("button", "soft-button", "保存");
      rowHours.append(hoursLabel, this.hoursInput, this.saveHoursBtn);
      const cleanDesc = el("p", "", "只清理未固定的普通标签，关闭前会先存到「归档」；当前页、固定页、播音和加载中的标签不会关。");
      const rowCleanActs = el("div", "setting-row");
      this.toggleCleanupBtn = el("button", "text-button", "开启自动清理");
      this.sweepBtn = el("button", "text-button", "立即检查一次");
      rowCleanActs.append(this.toggleCleanupBtn, this.sweepBtn);
      sClean.append(hClean, rowHours, cleanDesc, rowCleanActs);

      // Section 3: Backup Import / Export
      const sBackup = el("section", "setting");
      const hBackup = el("h2");
      hBackup.append(createIcon("database"), "备份与恢复");
      const backupDesc = el("p", "", "导出或恢复置顶图标、文件夹、标签改名、归档记录和各项设置。");
      const rowBackup = el("div", "setting-row");
      this.exportBtn = el("button", "soft-button");
      this.exportBtn.append("导出备份");
      this.importBtn = el("button", "soft-button");
      this.importBtn.append("导入备份");
      this.importFileInput = el("input");
      this.importFileInput.type = "file";
      this.importFileInput.accept = "application/json,.json";
      this.importFileInput.hidden = true;
      rowBackup.append(this.exportBtn, this.importBtn, this.importFileInput);
      sBackup.append(hBackup, backupDesc, rowBackup);

      // Section 4: Shortcuts
      const sKeys = el("section", "setting");
      const hKeys = el("h2");
      hKeys.append(createIcon("keys"), "快捷键");
      const kPalette = el("div", "key-line");
      kPalette.append("快速搜索 / 命令", el("kbd", "", mac ? "⌘K" : "Ctrl+K"));
      const kDrawer = el("div", "key-line");
      this.drawerShortcutEl = el("kbd", "", mac ? "⌥S" : "Alt+S");
      kDrawer.append("展开 / 收起侧栏", this.drawerShortcutEl);
      const kSearch = el("div", "key-line");
      kSearch.append("侧栏内搜索", el("kbd", "", "/"));
      const kRename = el("div", "key-line");
      kRename.append("重命名标签", el("kbd", "", "F2"));
      const kLocalPin = el("div", "key-line");
      kLocalPin.append("固定当前标签", el("kbd", "", mac ? "⌘D / P" : "Ctrl+D / P"));
      const kGlobalPin = el("div", "key-line");
      this.pinShortcutEl = el("kbd", "", mac ? "⌘⇧Y" : "Ctrl+Shift+Y");
      kGlobalPin.append("全局固定标签", this.pinShortcutEl);
      this.shortcutsBtn = el("button", "text-button");
      this.shortcutsBtn.append("去 Chrome 修改快捷键 ", createIcon("arrow"));
      sKeys.append(hKeys, kPalette, kDrawer, kSearch, kRename, kLocalPin, kGlobalPin, this.shortcutsBtn);

      settingsDialog.append(heading, sDrawer, sClean, sBackup, sKeys);
      this.settingsBackdrop.append(settingsDialog);

      // Consent Dialog
      this.consentBackdrop = el("div", "sheet-backdrop");
      this.consentBackdrop.hidden = true;
      const consentDialog = el("div", "sheet-dialog consent");
      consentDialog.setAttribute("role", "dialog");
      consentDialog.setAttribute("aria-modal", "true");
      consentDialog.setAttribute("aria-label", "开启自动清理确认");
      const consentTitle = el("h2", "", "开启自动清理？");
      const consentBody = el("p", "", "现有网页从现在开始计时。到期后先保存网址和名称，再关闭标签。请先固定有未提交内容的网页。");
      const consentActions = el("div", "dialog-actions");
      this.consentCancelBtn = el("button", "", "暂不开启");
      this.consentConfirmBtn = el("button", "primary", "确认开启");
      consentActions.append(this.consentCancelBtn, this.consentConfirmBtn);
      consentDialog.append(consentTitle, consentBody, consentActions);
      this.consentBackdrop.append(consentDialog);

      this.shell.append(
        header,
        this.fallbackBanner,
        this.favsGrid,
        this.content,
        footer,
        this.toast,
        this.undoToast,
        this.menu,
        this.settingsBackdrop,
        this.consentBackdrop
      );
      this.container.append(this.shell);

      // Command Palette (Cmd+K / Ctrl+K)
      this.paletteBackdrop = el("div", "tk-palette-backdrop");
      this.paletteBackdrop.dataset.scope = this.paletteContainer ? "viewport" : "shell";
      this.paletteBackdrop.setAttribute("role", "dialog");
      this.paletteBackdrop.setAttribute("aria-modal", "true");
      this.paletteBackdrop.setAttribute("aria-label", "快捷命令条");

      this.paletteDialog = el("div", "tk-palette");
      const palHead = el("div", "tk-palette-head");
      palHead.append(createIcon("search"));
      this.paletteInput = el("input", "tk-palette-input");
      this.paletteInput.type = "text";
      this.paletteInput.placeholder = "搜标签、休眠固定、Favorites、文件夹或命令…";
      this.paletteInput.setAttribute("aria-label", "命令条搜索");
      this.paletteInput.autocomplete = "off";
      this.paletteInput.spellcheck = false;
      palHead.append(this.paletteInput, el("kbd", "", "Esc"));

      this.paletteList = el("div", "tk-palette-list");
      this.paletteList.setAttribute("role", "listbox");

      const palFoot = el("div", "tk-palette-foot");
      palFoot.append(
        el("span", "", "↑↓ 移动 · ↵ 执行 · Esc 关闭"),
        el("span", "", `Tab Keeper ${mac ? "⌘K" : "Ctrl+K"}`)
      );

      this.paletteDialog.append(palHead, this.paletteList, palFoot);
      this.paletteBackdrop.append(this.paletteDialog);
      (this.paletteContainer || this.shell).append(this.paletteBackdrop);
    }

    notify(text, error = false) {
      clearTimeout(this.toastTimer);
      this.toast.classList.toggle("error", error);
      this.toast.textContent = text;
      this.toastTimer = setTimeout(() => { this.toast.textContent = ""; }, error ? 6500 : 3500);
    }

    // ================= 5-SECOND UNDO CLEAR TOAST =================
    syncUndoToast(undoClear) {
      if (!undoClear || !undoClear.id || !undoClear.count || undoClear.expiresAt <= Date.now()) {
        this.hideUndoToast();
        return;
      }
      const sameBatch = this.undoState && this.undoState.id === undoClear.id;
      if (!sameBatch) {
        this.undoState = {
          id: undoClear.id,
          count: undoClear.count,
          expiresAt: undoClear.expiresAt,
          durationMs: 5000
        };
      } else {
        this.undoState.expiresAt = undoClear.expiresAt;
        this.undoState.count = undoClear.count;
      }
      this.undoToastMsg.textContent = `已清空 ${this.undoState.count} 个临时标签`;
      this.undoToast.classList.add("show");
      this.startUndoTicker();
    }

    startUndoTicker() {
      clearInterval(this.undoTicker);
      const tick = () => {
        if (!this.undoState) {
          this.hideUndoToast();
          return;
        }
        const remain = this.undoState.expiresAt - Date.now();
        if (remain <= 0) {
          this.hideUndoToast();
          return;
        }
        const secs = Math.max(1, Math.ceil(remain / 1000));
        this.undoToastBtnLabel.textContent = `撤销 (${secs}s)`;
        const ratio = Math.max(0, Math.min(1, remain / this.undoState.durationMs));
        this.undoToastBar.style.transform = `scaleX(${ratio})`;
      };
      tick();
      this.undoTicker = setInterval(tick, 100);
    }

    hideUndoToast() {
      clearInterval(this.undoTicker);
      this.undoTicker = null;
      this.undoState = null;
      this.undoToast.classList.remove("show");
      this.undoToastBar.style.transform = "scaleX(0)";
    }

    // ================= COMMAND PALETTE (Cmd+K / Ctrl+K) =================
    openPalette(initialQuery = "") {
      this.closeMenu();
      this.paletteOpen = true;
      this.paletteInput.value = initialQuery;
      this.paletteIndex = 0;
      this.paletteBackdrop.classList.add("open");
      this.renderPalette();
      requestAnimationFrame(() => {
        this.paletteInput.focus();
        this.paletteInput.select();
      });
      if (!this.model) this.refresh().catch(() => {});
    }

    closePalette() {
      if (!this.paletteOpen) return;
      this.paletteOpen = false;
      this.paletteBackdrop.classList.remove("open");
      this.paletteInput.blur();
    }

    togglePalette() {
      if (this.paletteOpen) this.closePalette();
      else this.openPalette();
    }

    buildPaletteItems(query) {
      const q = query.trim();
      const model = this.model;
      if (!model) return [];

      const activeTab = model.tabs.find(t => t.active) || null;
      const folderNames = new Map((model.folders || []).map(f => [f.id, f.name]));
      const candidates = [];

      const pushCandidate = (item, searchHaystack, baseBoost = 0) => {
        const s = q ? fuzzyScore(q, searchHaystack) : (10 + baseBoost);
        if (s > 0) candidates.push({ ...item, score: s + baseBoost });
      };

      // 1. High-frequency commands
      const commands = [];
      if (activeTab?.drifted && activeTab.pinnedId) {
        commands.push({
          group: "快捷命令",
          id: "cmd-reset-active",
          title: "复位当前固定标签到原 URL",
          sub: shortUrl(activeTab.pinnedUrl),
          icon: "reset",
          badge: "↺ 复位",
          badgeAccent: true,
          keywords: "reset 复位 原url pinned",
          boost: 40,
          run: () => this.run(async () => {
            await this.send("resetPinnedUrl", { pinnedId: activeTab.pinnedId });
            return "已复位回原固定 URL";
          })
        });
      }

      const isRail = model.settings?.drawerMode === "rail";
      if (this.surface === "drawer") {
        commands.push({
          group: "快捷命令",
          id: "cmd-toggle-mode",
          title: isRail ? "收起样式改为：收起后隐藏" : "收起样式改为：保留图标条",
          sub: "切换侧栏收起后是完全隐藏还是保留图标条",
          icon: isRail ? "edge" : "rail",
          badge: "命令",
          keywords: "mode edge rail 4px 48px 窄轨 左缘 形态 缩起 隐藏 图标条",
          boost: 12,
          run: () => this.run(async () => {
            const nextMode = isRail ? "edge" : "rail";
            await this.send("settings", { drawerMode: nextMode });
            return nextMode === "rail" ? "收起时已改为保留图标条" : "收起时已改为隐藏到左边";
          })
        });

        const isPinnedDrawer = Boolean(model.settings?.drawerPinned);
        commands.push({
          group: "快捷命令",
          id: "cmd-pin-drawer",
          title: isPinnedDrawer ? "取消固定展开抽屉（移开自动收起）" : "固定展开左侧抽屉",
          sub: "切换抽屉常驻或自动收起",
          icon: isPinnedDrawer ? "dock" : "dockFilled",
          badge: "命令",
          keywords: "dock pin drawer 固定 展开 收起 抽屉",
          boost: 10,
          run: () => this.run(async () => {
            await this.send("settings", { drawerPinned: !isPinnedDrawer });
            return !isPinnedDrawer ? "已固定展开抽屉" : "已取消固定，移开自动收起";
          })
        });
      }

      commands.push({
        group: "快捷命令",
        id: "cmd-clear-today",
        title: "一键 Clear 清空当前窗口临时标签",
        sub: "归档清空 Today 临时标签，支持 5 秒撤销",
        icon: "broom",
        badge: "Clear",
        keywords: "clear today 清空 清理 归档 临时",
        boost: 11,
        run: () => this.triggerClearToday()
      });

      commands.push({
        group: "快捷命令",
        id: "cmd-new-folder",
        title: "新建 Pinned 文件夹",
        sub: "在 Pinned 区创建单层文件夹并重命名",
        icon: "folderPlus",
        badge: "命令",
        keywords: "folder new 新建 文件夹 pinned",
        boost: 9,
        run: () => {
          this.onRequestExpand?.();
          this.run(async () => {
            const folder = await this.send("createFolder", { name: "新建文件夹" });
            this.pendingRenameFolderId = folder?.id || null;
          });
        }
      });

      if (activeTab && !activeTab.favoriteId) {
        commands.push({
          group: "快捷命令",
          id: "cmd-toggle-pin-active",
          title: activeTab.pinned ? "取消固定当前标签" : "固定当前标签到 Pinned",
          sub: activeTab.alias || activeTab.title,
          icon: activeTab.pinned ? "unpin" : "pin",
          badge: mac ? "⌘⇧Y" : "Ctrl+Shift+Y",
          keywords: "pin unpin 固定 取消固定 当前",
          boost: 10,
          run: () => this.run(() => activeTab.pinned && activeTab.pinnedId
            ? this.send("unpinPinned", { pinnedId: activeTab.pinnedId })
            : this.send("pin", { tabId: activeTab.id }))
        });
      }

      if (activeTab) {
        if (activeTab.favoriteId) {
          commands.push({
            group: "快捷命令",
            id: "cmd-remove-fav-active",
            title: "将当前标签移出 Favorites 宫格",
            sub: activeTab.alias || activeTab.title,
            icon: "starOff",
            badge: "Favorites",
            keywords: "favorite unfav 移出 常用 宫格",
            boost: 8,
            run: () => this.run(async () => {
              await this.send("removeFavorite", { favoriteId: activeTab.favoriteId });
              return "已移出 Favorites";
            })
          });
        } else {
          commands.push({
            group: "快捷命令",
            id: "cmd-add-fav-active",
            title: "将当前标签加入 Favorites 宫格",
            sub: activeTab.alias || activeTab.title,
            icon: "star",
            badge: "Favorites",
            keywords: "favorite add 加入 常用 宫格 收藏",
            boost: 9,
            run: () => this.run(async () => {
              await this.send("addFavorite", { tabId: activeTab.id });
              return "已加入 Favorites 宫格";
            })
          });
        }
      }

      commands.push({
        group: "快捷命令",
        id: "cmd-new-tab",
        title: "新建空白标签页",
        sub: "在当前窗口新建标签",
        icon: "plus",
        badge: "命令",
        keywords: "new tab 新建 标签",
        boost: 5,
        run: () => this.run(() => this.send("newTab"))
      });

      commands.push({
        group: "快捷命令",
        id: "cmd-toggle-archive",
        title: this.view === "archive" ? "返回标签列表" : `查看本地归档（${model.archives?.length || 0}）`,
        sub: "浏览或恢复已归档网页",
        icon: "archive",
        badge: "归档",
        keywords: "archive 归档 历史 恢复",
        boost: 4,
        run: () => {
          this.onRequestExpand?.();
          this.toggleArchiveView();
        }
      });

      commands.push({
        group: "快捷命令",
        id: "cmd-settings",
        title: "打开设置",
        sub: "抽屉偏好、自动清理与 JSON 备份",
        icon: "gear",
        badge: "设置",
        keywords: "settings 设置 备份 快捷键",
        boost: 3,
        run: () => {
          this.onRequestExpand?.();
          this.openSettings();
        }
      });

      if (this.surface === "drawer") {
        commands.push({
          group: "快捷命令",
          id: "cmd-open-sidepanel",
          title: "打开 Chrome 原生 Side Panel",
          sub: "与抽屉共享实时状态",
          icon: "side",
          badge: "双模",
          keywords: "sidepanel 原生 侧栏",
          boost: 2,
          run: () => this.run(async () => {
            await this.send("openSidePanel");
            return "已打开原生侧栏";
          })
        });
      }

      for (const cmd of commands) {
        pushCandidate(cmd, `${cmd.title} ${cmd.sub} ${cmd.keywords}`, cmd.boost || 0);
      }

      // 2. Favorites
      for (const fav of model.favorites || []) {
        const title = fav.alias || fav.title || fav.pinnedUrl;
        pushCandidate({
          group: "Favorites",
          id: `fav:${fav.id}`,
          title,
          sub: shortUrl(fav.url || fav.pinnedUrl),
          favIconUrl: fav.favIconUrl,
          icon: "star",
          badge: fav.active ? "当前" : (fav.loaded ? "已开" : "休眠"),
          badgeAccent: fav.active,
          run: () => this.run(() => this.send("activateFavorite", { favoriteId: fav.id }))
        }, `${title} ${fav.url} ${fav.pinnedUrl} favorite 常用`, 26);
      }

      // 3. Open Tabs (Live Pinned + Today, excluding Favorites already listed above)
      for (const tab of model.tabs || []) {
        if (tab.favoriteId) continue;
        const title = tab.alias || tab.title || tab.url;
        const fName = tab.folderId ? folderNames.get(tab.folderId) : "";
        pushCandidate({
          group: tab.pinned ? "固定标签" : "打开的标签页",
          id: `tab:${tab.id}`,
          title,
          sub: fName ? `${fName} · ${shortUrl(tab.url)}` : shortUrl(tab.url),
          favIconUrl: tab.favIconUrl,
          icon: "page",
          badge: tab.active ? "当前" : (tab.drifted ? "已偏离" : (tab.pinned ? "Pinned" : "Today")),
          badgeAccent: tab.active || tab.drifted,
          run: () => this.run(() => this.send("focus", { tabId: tab.id }))
        }, `${title} ${tab.url} ${fName}`, tab.active ? 22 : (tab.pinned ? 18 : 14));
      }

      // 4. Sleeping Pinned Tabs & 5. Folders (recursive for arbitrarily nested folders)
      const walkPaletteLayout = (nodes, pathNames = [], ancestorIds = []) => {
        for (const node of Array.isArray(nodes) ? nodes : []) {
          if (node.type === "folder") {
            const folder = node.folder;
            const nextPath = [...pathNames, folder.name];
            const pathLabel = nextPath.join(" / ");
            const count = node.totalTabCount ?? (node.items || []).length;
            pushCandidate({
              group: "文件夹",
              id: `folder:${folder.id}`,
              title: pathLabel,
              sub: `${count} 个固定标签 · 点击展开并筛选`,
              icon: folder.collapsed ? "folder" : "folderOpen",
              badge: folder.collapsed ? "已折叠" : "文件夹",
              run: () => {
                this.onRequestExpand?.();
                this.run(async () => {
                  for (const ancId of [...ancestorIds, folder.id]) {
                    const f = this.foldersById?.get(ancId);
                    if (f?.collapsed) {
                      await this.send("toggleFolder", { folderId: ancId, collapsed: false });
                    }
                  }
                  this.view = "open";
                  this.searchInput.value = folder.name;
                  this.render();
                });
              }
            }, `${pathLabel} folder 文件夹`, 15);
            walkPaletteLayout(node.items, nextPath, [...ancestorIds, folder.id]);
          } else if (node.sleeping) {
            const title = node.alias || node.title || node.pinnedUrl;
            const fName = pathNames.join(" / ");
            pushCandidate({
              group: "休眠 Pinned",
              id: `sleep:${node.pinnedId}`,
              title,
              sub: fName ? `${fName} · ${shortUrl(node.pinnedUrl)}` : shortUrl(node.pinnedUrl),
              favIconUrl: node.favIconUrl,
              icon: "moon",
              badge: "休眠 · 唤醒",
              run: () => this.run(async () => {
                await this.send("wakePinned", { pinnedId: node.pinnedId });
                return `已唤醒「${title}」`;
              })
            }, `${title} ${node.pinnedUrl} ${fName} sleep 休眠 pinned`, 16);
          }
        }
      };
      walkPaletteLayout(model.pinnedLayout || []);

      // Sort cleanly: when browsing without query, keep logical groups contiguous; when searching, sort by fuzzy score!
      if (!q) {
        const groupOrder = {
          "Favorites": 1,
          "固定标签": 2,
          "休眠 Pinned": 3,
          "文件夹": 4,
          "打开的标签页": 5,
          "快捷命令": 6
        };
        candidates.sort((a, b) => (groupOrder[a.group] || 9) - (groupOrder[b.group] || 9) || b.score - a.score);
      } else {
        candidates.sort((a, b) => b.score - a.score);
      }
      const top = candidates.slice(0, q ? 24 : 20);

      // If user typed a URL-like string, offer direct open
      if (q && /^(https?:\/\/|[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?)$/i.test(q)) {
        const targetUrl = /^https?:\/\//i.test(q) ? q : `https://${q}`;
        top.push({
          group: "直达网址",
          id: `open-url:${targetUrl}`,
          title: `在新标签页打开 ${targetUrl}`,
          sub: targetUrl,
          icon: "arrow",
          badge: "打开",
          run: () => this.run(() => this.send("newTab", { url: targetUrl }))
        });
      }

      return top;
    }

    renderPalette() {
      const q = this.paletteInput.value;
      const items = this.buildPaletteItems(q);
      this.paletteItems = items;
      if (this.paletteIndex >= items.length) this.paletteIndex = Math.max(0, items.length - 1);

      const frag = document.createDocumentFragment();
      if (!items.length) {
        frag.append(el("div", "tk-pal-empty", "没有找到匹配的标签、文件夹或命令"));
      } else {
        let lastGroup = null;
        items.forEach((item, idx) => {
          if (item.group !== lastGroup) {
            lastGroup = item.group;
            frag.append(el("div", "tk-pal-group", item.group));
          }
          const btn = el("button", "tk-pal-item");
          btn.type = "button";
          btn.dataset.palIndex = String(idx);
          btn.setAttribute("role", "option");
          const selected = idx === this.paletteIndex;
          btn.classList.toggle("selected", selected);
          btn.setAttribute("aria-selected", String(selected));

          const iconWrap = el("span", "tk-pal-icon");
          if (canLoadFaviconUrl(item.favIconUrl)) {
            const img = el("img");
            img.alt = "";
            img.referrerPolicy = "no-referrer";
            img.src = item.favIconUrl.trim();
            img.addEventListener("error", () => {
              img.remove();
              iconWrap.append(createIcon(item.icon || "page"));
            }, { once: true });
            iconWrap.append(img);
          } else {
            iconWrap.append(createIcon(item.icon || "page"));
          }

          const main = el("span", "tk-pal-main");
          main.append(el("span", "tk-pal-title", item.title));
          if (item.sub) main.append(el("span", "tk-pal-sub", item.sub));

          btn.append(iconWrap, main);
          if (item.badge) {
            btn.append(el("span", `tk-pal-badge${item.badgeAccent ? " accent" : ""}`, item.badge));
          }
          frag.append(btn);
        });
      }
      this.paletteList.replaceChildren(frag);
      const selectedEl = this.paletteList.querySelector(".tk-pal-item.selected");
      selectedEl?.scrollIntoView({ block: "nearest" });
    }

    executePaletteItem(index = this.paletteIndex) {
      const item = this.paletteItems[index];
      if (!item) return;
      this.closePalette();
      item.run?.();
    }

    async triggerClearToday() {
      if (this.busy || !this.model) return;
      const query = this.searchInput.value.trim();
      await this.run(async () => {
        const res = await this.send("clearToday", { query });
        if (res?.closed > 0 && res.batchId) {
          this.syncUndoToast({
            id: res.batchId,
            count: res.closed,
            expiresAt: res.expiresAt || (Date.now() + 5000)
          });
          return undefined;
        }
        return res?.failed ? `清理失败 ${res.failed} 个标签` : "当前窗口没有可清空的临时标签";
      });
    }

    async send(type, params = {}) {
      return this.transport.send(type, params);
    }

    async run(operation) {
      if (this.busy) return;
      this.busy = true;
      try {
        const message = await operation();
        if (typeof message === "string") this.notify(message);
      } catch (error) {
        this.notify(error.message || "操作失败，请稍后重试。", true);
      } finally {
        this.busy = false;
        await this.refresh().catch(error => this.notify(error.message, true));
      }
    }

    applyModel(data) {
      if (!data) return;
      this.model = data;
      this.onStateChange?.(data);
      this.syncUndoToast(data.undoClear || null);
      if (this.paletteOpen) this.renderPalette();
      if (this.editing || this.dragging || this.menuTarget) {
        this.dirty = true;
        return;
      }
      this.dirty = false;
      this.render();
      if (this.pendingRenameFolderId) {
        const fid = this.pendingRenameFolderId;
        this.pendingRenameFolderId = null;
        const folderRow = this.content.querySelector(`.folder-row[data-folder-id="${CSS.escape(fid)}"]`);
        if (folderRow) this.startFolderRename(folderRow);
      }
    }

    async refresh() {
      if (this.editing || this.dragging || this.menuTarget || this.busy) {
        this.dirty = true;
        return;
      }
      const data = await this.send("model");
      this.applyModel(data);
    }

    applyOpacityPreview(percent) {
      const clamped = Math.max(30, Math.min(100, Math.round(Number(percent) || 94)));
      this.shell.style.setProperty("--tk-bg-opacity", String(clamped / 100));
      this.onOpacityPreview?.(clamped);
      if (this.opacityValueEl) this.opacityValueEl.textContent = `${clamped}%`;
    }

    updateControls() {
      if (!this.model) return;
      const { settings, archives, shortcuts, shortcut, version, tabs } = this.model;
      this.archiveCount.textContent = String(archives.length);
      this.archiveBtn.setAttribute("aria-pressed", String(this.view === "archive"));
      this.archiveBtn.title = this.view === "archive" ? "返回标签" : "查看归档";

      this.cleanupBtn.setAttribute("aria-pressed", String(settings.enabled));
      this.cleanupBtn.title = settings.enabled
        ? `自动清理已开启，闲置 ${settings.hours} 小时后归档。点击暂停`
        : "自动清理已暂停，点击开启";
      this.statusText.textContent = settings.enabled ? `${settings.hours} h 清理` : "清理已停";
      this.toggleCleanupBtn.textContent = settings.enabled ? "暂停自动清理" : "开启自动清理";
      this.sweepBtn.disabled = !settings.enabled;
      if (this.activeElement !== this.hoursInput) this.hoursInput.value = String(settings.hours);

      this.modeEdgeBtn.setAttribute("aria-pressed", String(settings.drawerMode === "edge"));
      this.modeRailBtn.setAttribute("aria-pressed", String(settings.drawerMode === "rail"));
      this.hoverPeekBtn.setAttribute("aria-pressed", String(settings.hoverPeek));
      this.hoverPeekBtn.textContent = settings.hoverPeek ? "已开启" : "已关闭";
      this.pinDefaultBtn.setAttribute("aria-pressed", String(settings.drawerPinned));
      this.pinDefaultBtn.textContent = settings.drawerPinned ? "已固定" : "自动收起";

      const opacity = Number.isFinite(Number(settings.drawerOpacity)) ? Math.round(Number(settings.drawerOpacity)) : 94;
      this.applyOpacityPreview(opacity);
      if (this.activeElement !== this.opacityInput) this.opacityInput.value = String(opacity);

      if (this.pinDrawerBtn) {
        this.pinDrawerBtn.setAttribute("aria-pressed", String(settings.drawerPinned));
        this.pinDrawerBtn.title = settings.drawerPinned ? "当前已固定展开（点此改为移开自动收起）" : "当前移开自动收起（点此固定展开）";
        this.pinDrawerBtn.replaceChildren(createIcon(settings.drawerPinned ? "dockFilled" : "dock"));
      }
      if (this.modeQuickBtn) {
        const isRail = settings.drawerMode === "rail";
        this.modeQuickBtn.title = isRail ? "收起时保留图标条（点此改为收起后隐藏）" : "收起后隐藏到左边（点此改为保留图标条）";
        this.modeQuickBtn.setAttribute("aria-pressed", String(isRail));
        this.modeQuickBtn.replaceChildren(createIcon(isRail ? "rail" : "edge"));
      }

      if (this.surface === "sidepanel") {
        const activeTab = tabs.find(t => t.active);
        this.fallbackBanner.hidden = !(activeTab && activeTab.protectedPage);
      }

      this.drawerShortcutEl.textContent = shortcuts?.toggleDrawer || (mac ? "⌥S" : "Alt+S");
      this.pinShortcutEl.textContent = shortcuts?.togglePin || shortcut || "未设置";
      this.versionEl.textContent = `v${version || "1.4.3"}`;
    }

    renderFavorites(showEmptyDropHint = false) {
      const favorites = this.model?.favorites || [];
      this.favoritesById = new Map(favorites.map(f => [f.id, f]));

      if (this.view === "archive") {
        this.favsGrid.hidden = true;
        return;
      }

      if (!favorites.length) {
        this.favsGrid.classList.toggle("drop-hint", showEmptyDropHint);
        this.favsGrid.hidden = !showEmptyDropHint;
        if (showEmptyDropHint) {
          const ph = el("div", "fav-drop-placeholder");
          ph.append(createIcon("star"), el("span", "", "松手加入 Favorites 宫格"));
          this.favsGrid.replaceChildren(ph);
        } else {
          this.favsGrid.replaceChildren();
        }
        return;
      }

      this.favsGrid.classList.remove("drop-hint");
      this.favsGrid.hidden = false;

      const frag = document.createDocumentFragment();
      for (const fav of favorites) {
        const tile = el("button", "fav-tile");
        tile.type = "button";
        tile.dataset.favoriteId = fav.id;
        tile.draggable = true;
        tile.classList.toggle("loaded", Boolean(fav.loaded));
        tile.classList.toggle("sleeping", !fav.loaded);
        tile.classList.toggle("active", Boolean(fav.active));
        tile.classList.toggle("drifted", Boolean(fav.drifted));

        const title = fav.alias || fav.title || fav.pinnedUrl;
        const statusStr = fav.active ? "当前活跃" : (fav.loaded ? "已打开" : "休眠（点击秒唤醒）");
        tile.title = `${title} · ${statusStr}\n${fav.url}`;
        tile.setAttribute("aria-label", `${title}（${statusStr}）`);
        if (fav.active) tile.setAttribute("aria-current", "page");

        tile.append(createFaviconEl(fav.url, fav.favIconUrl, "fav-icon"));
        tile.append(el("span", "fav-dot"));
        if (fav.drifted) tile.append(el("span", "fav-drifted-dot"));
        frag.append(tile);
      }
      this.favsGrid.replaceChildren(frag);
    }

    createPinnedRow(entry) {
      const row = el("article", "row");
      const key = entry.tabId != null ? String(entry.tabId) : entry.pinnedId;
      row.dataset.id = key;
      row.dataset.pinnedId = entry.pinnedId;
      row.dataset.kind = entry.sleeping ? "pinned-sleeping" : "tab";
      row.dataset.pinned = "true";
      row.dataset.sleeping = String(Boolean(entry.sleeping));
      row.dataset.drifted = String(Boolean(entry.drifted));
      if (entry.folderId) row.dataset.folderId = entry.folderId;
      row.draggable = true;
      row.classList.toggle("active", Boolean(entry.active && !entry.sleeping));
      row.classList.toggle("sleeping", Boolean(entry.sleeping));
      row.classList.toggle("drifted", Boolean(entry.drifted));

      const titleBtn = el("button", "row-title");
      const title = entry.alias || entry.title || entry.pinnedUrl || entry.url;
      if (entry.active && !entry.sleeping) titleBtn.setAttribute("aria-current", "page");
      titleBtn.title = entry.sleeping
        ? `${title}（已休眠 · 点击秒唤醒）\n${entry.pinnedUrl}`
        : (entry.drifted
          ? `${title}\n当前：${entry.url}\n原固定：${entry.pinnedUrl}`
          : `${title}\n${entry.url}`);

      titleBtn.append(
        createFaviconEl(entry.url, entry.favIconUrl, "favicon"),
        el("span", "title-text", title)
      );
      row.append(titleBtn);

      if (entry.sleeping) {
        row.append(el("span", "sleep-tag", "休眠"));
      } else if (entry.drifted) {
        const dot = el("span", "drifted-dot");
        dot.title = "已偏离原固定 URL，悬停点击 ↺ 复位";
        row.append(dot);
      }

      const actions = el("div", "row-actions");
      if (entry.sleeping) {
        const wakeBtn = el("button");
        wakeBtn.dataset.action = "wakePinned";
        wakeBtn.title = "唤醒打开";
        wakeBtn.setAttribute("aria-label", "唤醒打开");
        wakeBtn.append(createIcon("wake"));

        const moreBtn = el("button", "row-more");
        moreBtn.dataset.action = "more";
        moreBtn.title = "更多操作";
        moreBtn.setAttribute("aria-label", "更多操作");
        moreBtn.setAttribute("aria-haspopup", "menu");
        moreBtn.append(createIcon("dots"));

        const unpinBtn = el("button");
        unpinBtn.dataset.action = "unpinPinned";
        unpinBtn.title = "取消固定 / 移出 Pinned";
        unpinBtn.setAttribute("aria-label", "取消固定 / 移出 Pinned");
        unpinBtn.append(createIcon("unpin"));

        actions.append(wakeBtn, moreBtn, unpinBtn);
      } else {
        if (entry.drifted) {
          const resetBtn = el("button", "act-reset");
          resetBtn.dataset.action = "resetPinnedUrl";
          resetBtn.title = `复位回原固定 URL：${entry.pinnedUrl}`;
          resetBtn.setAttribute("aria-label", "复位回原固定 URL");
          resetBtn.append(createIcon("reset"));
          actions.append(resetBtn);
        }

        const moreBtn = el("button", "row-more");
        moreBtn.dataset.action = "more";
        moreBtn.title = "更多操作";
        moreBtn.setAttribute("aria-label", "更多操作");
        moreBtn.setAttribute("aria-haspopup", "menu");
        moreBtn.append(createIcon("dots"));

        const sleepBtn = el("button");
        sleepBtn.dataset.action = "sleepPinned";
        sleepBtn.title = "关闭标签页并休眠保留";
        sleepBtn.setAttribute("aria-label", "关闭标签页并休眠保留");
        sleepBtn.append(createIcon("close"));

        actions.append(moreBtn, sleepBtn);
      }

      row.append(actions);
      return row;
    }

    createTabRow(entry, archived = false) {
      const row = el("article", "row");
      row.dataset.id = String(entry.id);
      row.dataset.kind = archived ? "archive" : "tab";
      if (!archived && entry.folderId) row.dataset.folderId = entry.folderId;
      if (!archived) row.dataset.pinned = String(Boolean(entry.pinned));
      row.draggable = !archived;
      row.classList.toggle("active", !archived && Boolean(entry.active));

      const titleBtn = el("button", "row-title");
      const title = entry.alias || entry.title || entry.url;
      if (entry.active && !archived) titleBtn.setAttribute("aria-current", "page");
      titleBtn.title = `${title}\n${entry.url}`;
      if (archived) {
        const status = { failed: "关闭失败", interrupted: "关闭中断", pending: "正在归档", closed: "已归档" };
        const restored = { failed: "恢复失败", interrupted: "恢复中断", pending: "正在恢复", restored: "已恢复" };
        titleBtn.title += `\n${status[entry.status] || "已归档"} · ${new Date(entry.archivedAt).toLocaleString()}${entry.restoreStatus ? ` · ${restored[entry.restoreStatus] || ""}` : ""}`;
      }

      titleBtn.append(
        createFaviconEl(entry.url, archived ? "" : entry.favIconUrl, "favicon"),
        el("span", "title-text", title)
      );
      row.append(titleBtn);

      if (!archived) {
        const actions = el("div", "row-actions");
        const pinBtn = el("button", "row-pin");
        pinBtn.dataset.action = "pin";
        pinBtn.title = "固定到 Pinned";
        pinBtn.setAttribute("aria-label", "固定到 Pinned");
        pinBtn.append(createIcon("pin"));

        const moreBtn = el("button", "row-more");
        moreBtn.dataset.action = "more";
        moreBtn.title = "更多操作";
        moreBtn.setAttribute("aria-label", "更多操作");
        moreBtn.setAttribute("aria-haspopup", "menu");
        moreBtn.append(createIcon("dots"));

        const closeBtn = el("button");
        closeBtn.dataset.action = "close";
        closeBtn.title = "关闭标签";
        closeBtn.setAttribute("aria-label", "关闭标签");
        closeBtn.append(createIcon("close"));

        actions.append(pinBtn, moreBtn, closeBtn);
        row.append(actions);
      }
      return row;
    }

    createFolderBlock(folderNode, query, depth = 0) {
      const { folder, children, totalTabCount = 0, parentFolderId = null } = folderNode;
      const block = el("div", "folder-block");
      block.dataset.folderId = folder.id;
      block.dataset.depth = String(depth);

      const isCollapsed = Boolean(folder.collapsed) && !query;
      const headerRow = el("div", "folder-row");
      headerRow.dataset.folderId = folder.id;
      headerRow.dataset.parentFolderId = parentFolderId || "";
      headerRow.dataset.kind = "folder";
      headerRow.dataset.collapsed = String(isCollapsed);
      headerRow.draggable = true;

      const toggleBtn = el("button", "folder-toggle");
      toggleBtn.dataset.folderToggle = folder.id;
      toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
      toggleBtn.title = `${folder.name}（${totalTabCount} 个固定标签）`;

      const chev = createIcon("chevron");
      chev.classList.add("folder-chevron");
      const fIcon = createIcon(isCollapsed ? "folder" : "folderOpen");
      fIcon.classList.add("folder-icon");
      toggleBtn.append(chev, fIcon, el("span", "folder-name", folder.name), el("span", "folder-count", totalTabCount));

      const actions = el("div", "row-actions");
      const subBtn = el("button");
      subBtn.dataset.folderAction = "createSubfolder";
      subBtn.title = "新建子文件夹";
      subBtn.setAttribute("aria-label", "新建子文件夹");
      subBtn.append(createIcon("folderPlus"));

      const editBtn = el("button");
      editBtn.dataset.folderAction = "renameFolder";
      editBtn.title = "重命名文件夹";
      editBtn.setAttribute("aria-label", "重命名文件夹");
      editBtn.append(createIcon("edit"));

      const moreBtn = el("button", "row-more");
      moreBtn.dataset.folderAction = "folderMore";
      moreBtn.title = "文件夹操作";
      moreBtn.setAttribute("aria-label", "文件夹操作");
      moreBtn.setAttribute("aria-haspopup", "menu");
      moreBtn.append(createIcon("dots"));

      actions.append(subBtn, editBtn, moreBtn);
      headerRow.append(toggleBtn, actions);
      block.append(headerRow);

      if (!isCollapsed) {
        const childrenWrap = el("div", "folder-children");
        childrenWrap.dataset.folderDrop = folder.id;
        if (!children.length) {
          const emptyDrop = el("div", "folder-empty", "拖入标签或子文件夹");
          emptyDrop.dataset.folderDrop = folder.id;
          childrenWrap.append(emptyDrop);
        } else {
          for (const item of children) {
            if (item.type === "folder") {
              childrenWrap.append(this.createFolderBlock(item, query, depth + 1));
            } else {
              childrenWrap.append(this.createPinnedRow(item.entry));
            }
          }
        }
        block.append(childrenWrap);
      }

      return block;
    }

    zone(name, title, symbol, count) {
      const section = el("section", "zone");
      section.dataset.zone = name;
      const heading = el("div", "section-heading");
      heading.append(createIcon(symbol), el("h2", "", title), el("span", "count", count));
      section.append(heading);
      return section;
    }

    render() {
      if (!this.model || this.editing || this.dragging || this.menuTarget) return;
      this.updateControls();
      this.renderFavorites(false);

      const archived = this.view === "archive";
      const all = archived ? this.model.archives : this.model.tabs;
      this.entries = new Map(all.map(entry => [String(entry.id), entry]));
      this.pinnedById = new Map();
      this.foldersById = new Map((this.model.folders || []).map(folder => [folder.id, folder]));
      this.folderParentById = new Map();
      this.folderPathById = new Map();
      this.folderDescendantsById = new Map();
      this.folderMenuList = [];

      const indexFolderTree = (nodes, parentId = null, pathNames = [], depth = 0) => {
        const subIds = new Set();
        for (const node of Array.isArray(nodes) ? nodes : []) {
          if (node.type !== "folder") continue;
          const fid = node.folder.id;
          const nextPath = [...pathNames, node.folder.name];
          const pathLabel = nextPath.join(" / ");
          this.folderParentById.set(fid, parentId);
          this.folderPathById.set(fid, pathLabel);
          this.folderMenuList.push({ id: fid, name: node.folder.name, path: pathLabel, depth });
          const childDesc = indexFolderTree(node.items, fid, nextPath, depth + 1);
          childDesc.add(fid);
          this.folderDescendantsById.set(fid, childDesc);
          for (const id of childDesc) subIds.add(id);
        }
        return subIds;
      };
      indexFolderTree(this.model.pinnedLayout || []);

      const query = this.searchInput.value.trim().toLowerCase();
      const matchesEntry = entry => !query || `${entry.alias || ""} ${entry.title || ""} ${entry.url || ""} ${entry.pinnedUrl || ""}`.toLowerCase().includes(query);

      const scrollTop = this.content.scrollTop;
      const fragment = document.createDocumentFragment();

      if (archived) {
        const visible = all.filter(matchesEntry);
        if (query && !visible.length) {
          const empty = el("p", "empty-view");
          empty.append(createIcon("search"), "没有找到匹配的归档");
          fragment.append(empty);
        } else {
          const section = this.zone("archive", "归档", "archive", visible.length);
          if (!visible.length) section.append(el("p", "empty", "归档后的网页会出现在这里。"));
          let previousDay;
          for (const entry of visible) {
            const date = new Date(entry.archivedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
            if (date !== previousDay) section.append(el("h3", "archive-date", date));
            previousDay = date;
            section.append(this.createTabRow(entry, true));
          }
          fragment.append(section);
        }
      } else {
        const filterPinnedTree = (nodes, parentMatched = false, parentFolderId = null) => {
          const out = [];
          let tabCount = 0;
          for (const node of Array.isArray(nodes) ? nodes : []) {
            if (node.type === "folder") {
              const nameMatch = Boolean(query) && node.folder.name.toLowerCase().includes(query);
              const sub = filterPinnedTree(node.items, parentMatched || nameMatch, node.folder.id);
              if (!query || parentMatched || nameMatch || sub.nodes.length) {
                out.push({
                  type: "folder",
                  folder: node.folder,
                  parentFolderId,
                  totalTabCount: query ? sub.tabCount : (node.totalTabCount ?? sub.tabCount),
                  children: sub.nodes
                });
                tabCount += sub.tabCount;
              }
            } else {
              this.pinnedById.set(node.pinnedId, node);
              if (!query || parentMatched || matchesEntry(node)) {
                out.push({ type: "tab", entry: node });
                tabCount += 1;
              }
            }
          }
          return { nodes: out, tabCount };
        };

        const filteredPinned = filterPinnedTree(this.model.pinnedLayout || []);
        const pinnedNodes = filteredPinned.nodes;
        const visiblePinnedCount = filteredPinned.tabCount;

        const ordinary = this.model.tabs.filter(tab => !tab.pinned && !tab.favoriteId && matchesEntry(tab));

        if (query && !pinnedNodes.length && !ordinary.length) {
          const empty = el("p", "empty-view");
          empty.append(createIcon("search"), "没有找到匹配的标签或文件夹");
          fragment.append(empty);
        } else {
          const pinned = this.zone("pinned", "Pinned", "pin", visiblePinnedCount);
          const addFolderBtn = el("button", "section-action");
          addFolderBtn.dataset.createFolder = "";
          addFolderBtn.title = "新建固定文件夹";
          addFolderBtn.append(createIcon("folderPlus"), "文件夹");
          pinned.firstElementChild.append(addFolderBtn);

          if (!pinnedNodes.length) {
            pinned.append(el("p", "empty", query ? "没有匹配的固定项" : "拖入常用标签，或新建文件夹分类管理"));
          } else {
            for (const item of pinnedNodes) {
              if (item.type === "tab") pinned.append(this.createPinnedRow(item.entry));
              else pinned.append(this.createFolderBlock(item, query, 0));
            }
          }

          const today = this.zone("today", "Today", "sun", ordinary.length);
          const clearBtn = el("button", "section-action");
          clearBtn.dataset.clear = "";
          clearBtn.append(createIcon("broom"), "Clear");
          clearBtn.title = query
            ? "清空当前窗口匹配的临时标签（支持 5 秒撤销）"
            : "一键清空当前窗口的临时标签（支持 5 秒撤销）";
          const activeWin = this.model.tabs.find(t => t.active)?.windowId;
          const clearable = ordinary.some(tab => !tab.protection && (activeWin == null || tab.windowId === activeWin));
          clearBtn.disabled = !clearable;
          today.firstElementChild.append(clearBtn);

          const multi = new Set(this.model.tabs.map(tab => tab.windowId)).size > 1;
          const groups = new Map();
          for (const entry of ordinary) {
            if (!groups.has(entry.windowId)) groups.set(entry.windowId, []);
            groups.get(entry.windowId).push(entry);
          }
          for (const [windowId, tabs] of groups) {
            const group = el("div", "window");
            group.dataset.window = String(windowId);
            if (multi) {
              const heading = el("button", "window-heading");
              heading.dataset.collapseWindow = String(windowId);
              heading.setAttribute("aria-expanded", String(!this.collapsedWindows.has(windowId) || Boolean(query)));
              heading.append(createIcon("chevron"), `窗口 ${tabs[0].windowNumber}`, el("span", "count", tabs.length));
              group.append(heading);
            }
            if (!multi || !this.collapsedWindows.has(windowId) || query) {
              for (const entry of tabs) group.append(this.createTabRow(entry, false));
            }
            today.append(group);
          }
          if (!ordinary.length) today.append(el("p", "empty", "没有临时标签"));

          fragment.append(pinned, today);
        }
      }

      this.content.replaceChildren(fragment);
      this.content.scrollTop = scrollTop;
    }

    closeMenu(refocus = false) {
      const target = this.menuTarget;
      if (!target) return;
      this.menuTarget = null;
      this.menu.hidden = true;
      target.el.classList.remove("menu-open");
      if (refocus) {
        const focusEl = target.el.matches?.(".fav-tile") ? target.el : target.el.querySelector(".row-title, .folder-toggle");
        focusEl?.focus({ preventScroll: true });
      }
      if (this.dirty) this.refresh().catch(() => {});
    }

    openFavoriteMenu(tile, clientX, clientY, keyboard = false) {
      this.closeMenu();
      const fav = this.favoritesById.get(tile.dataset.favoriteId);
      if (!fav) return;
      this.menuTarget = { kind: "favorite", id: fav.id, el: tile };
      this.menu.dataset.scroll = String(this.content.scrollTop);
      tile.classList.add("menu-open");

      this.menu.replaceChildren();
      if (fav.loaded) {
        if (fav.drifted) {
          this.appendMenuButton("resetFavoriteUrl", "reset", "复位原固定 URL");
        }
        this.appendMenuButton("sleepFavorite", "moon", "休眠（关闭标签页）");
      } else {
        this.appendMenuButton("activateFavorite", "wake", "唤醒打开");
      }
      this.menu.append(el("hr"));
      this.appendMenuButton("moveFavoriteToPinned", "pin", "移至 Pinned 区");
      this.appendMenuButton("copyFavorite", "copy", "复制链接");
      this.menu.append(el("hr"));
      this.appendMenuButton("removeFavorite", "starOff", "移出 Favorites", "", true);

      this.positionMenu(clientX, clientY, keyboard);
    }

    openTabMenu(row, clientX, clientY, keyboard = false) {
      this.closeMenu();
      const isPinned = row.dataset.pinned === "true";
      const pinnedEntry = row.dataset.pinnedId ? this.pinnedById.get(row.dataset.pinnedId) : null;
      const entry = pinnedEntry || this.entries.get(row.dataset.id);
      if (!entry) return;
      this.menuTarget = { kind: isPinned ? "pinned" : "tab", id: row.dataset.id, pinnedId: row.dataset.pinnedId || null, el: row };
      this.menu.dataset.scroll = String(this.content.scrollTop);
      this.selectedId = row.dataset.id;
      row.classList.add("menu-open");

      const archived = this.view === "archive";
      this.menu.replaceChildren();

      if (archived) {
        this.appendMenuButton("restore", "back", "恢复网页");
        this.appendMenuButton("copy", "copy", "复制链接");
      } else if (isPinned && pinnedEntry) {
        if (pinnedEntry.sleeping) {
          this.appendMenuButton("wakePinned", "wake", "唤醒打开");
        } else {
          if (pinnedEntry.drifted) {
            this.appendMenuButton("resetPinnedUrl", "reset", "复位原固定 URL");
          }
          this.appendMenuButton("sleepPinned", "moon", "休眠（关闭标签页保留）");
        }
        this.appendMenuButton("addFavorite", "star", "加入 Favorites 宫格");
        if (webUrl(pinnedEntry.url || pinnedEntry.pinnedUrl)) {
          this.appendMenuButton("rename", "edit", "重命名", "F2");
        }

        this.menu.append(el("hr"));
        const folderChoices = this.folderMenuList || [];
        if (pinnedEntry.folderId) {
          this.appendMenuButton("removeFromFolder", "ungroup", "移出当前文件夹");
        }
        if (folderChoices.length) {
          this.menu.append(el("div", "menu-label", "移入文件夹"));
          for (const folder of folderChoices) {
            if (folder.id === pinnedEntry.folderId) continue;
            const btn = this.appendMenuButton("moveToFolder", "folder", folder.path);
            btn.dataset.targetFolderId = folder.id;
          }
        }
        this.appendMenuButton("createFolderWithTab", "folderPlus", "新建文件夹并移入");

        this.menu.append(el("hr"));
        this.appendMenuButton("copy", "copy", "复制链接");
        if (!pinnedEntry.sleeping && pinnedEntry.tabId != null) {
          this.appendMenuButton("window", "window", "移至新窗口");
        }
        this.menu.append(el("hr"));
        this.appendMenuButton("unpinPinned", "unpin", "取消固定 / 移出 Pinned", "", true);
      } else {
        this.appendMenuButton("pin", "pin", "固定到 Pinned", "P");
        this.appendMenuButton("addFavorite", "star", "加入 Favorites 宫格");
        if (webUrl(entry.url)) this.appendMenuButton("rename", "edit", "重命名", "F2");

        this.menu.append(el("hr"));
        const folderChoices = this.folderMenuList || [];
        if (folderChoices.length) {
          this.menu.append(el("div", "menu-label", "移入文件夹"));
          for (const folder of folderChoices) {
            const btn = this.appendMenuButton("moveToFolder", "folder", folder.path);
            btn.dataset.targetFolderId = folder.id;
          }
        }
        this.appendMenuButton("createFolderWithTab", "folderPlus", "新建文件夹并移入");

        this.menu.append(el("hr"));
        this.appendMenuButton("copy", "copy", "复制链接");
        this.appendMenuButton("window", "window", "移至新窗口");
        this.menu.append(el("hr"));
        this.appendMenuButton("close", "close", "关闭标签", "", true);
      }

      this.positionMenu(clientX, clientY, keyboard);
    }

    openFolderMenu(folderRow, clientX, clientY, keyboard = false) {
      this.closeMenu();
      const folder = this.foldersById.get(folderRow.dataset.folderId);
      if (!folder) return;
      this.menuTarget = { kind: "folder", id: folder.id, el: folderRow };
      this.menu.dataset.scroll = String(this.content.scrollTop);
      folderRow.classList.add("menu-open");

      this.menu.replaceChildren();
      this.appendMenuButton("createSubfolder", "folderPlus", "新建子文件夹");
      this.appendMenuButton("renameFolder", "edit", "重命名文件夹", "F2");
      this.appendMenuButton("toggleFolder", "chevron", folder.collapsed ? "展开文件夹" : "折叠文件夹");
      if (this.folderParentById?.get(folder.id)) {
        this.appendMenuButton("moveFolderUp", "ungroup", "移出到上一级");
      }
      this.menu.append(el("hr"));
      this.appendMenuButton("dissolveFolder", "ungroup", "解散文件夹（保留内容）", "", true);

      this.positionMenu(clientX, clientY, keyboard);
    }

    appendMenuButton(action, iconName, label, hint = "", danger = false) {
      const btn = el("button", danger ? "danger" : "");
      btn.dataset.action = action;
      btn.setAttribute("role", "menuitem");
      btn.append(createIcon(iconName), el("span", "", label));
      if (hint) btn.append(el("kbd", "", hint));
      this.menu.append(btn);
      return btn;
    }

    positionMenu(clientX, clientY, keyboard) {
      const box = this.shell.getBoundingClientRect();
      this.menu.hidden = false;
      const point = menuPos(
        clientX - box.left,
        clientY - box.top,
        this.menu.offsetWidth,
        this.menu.offsetHeight,
        box.width,
        box.height
      );
      this.menu.style.left = `${point.left}px`;
      this.menu.style.top = `${point.top}px`;
      if (keyboard) this.menu.querySelector("button")?.focus({ preventScroll: true });
    }

    startTabRename(row) {
      const pinnedEntry = row.dataset.pinnedId ? this.pinnedById.get(row.dataset.pinnedId) : null;
      const entry = pinnedEntry || this.entries.get(row.dataset.id);
      const targetUrl = entry?.url || entry?.pinnedUrl;
      if (!entry || this.view === "archive" || !webUrl(targetUrl) || this.editing) return;
      this.editing = row;
      const input = el("input", "inline-name");
      input.setAttribute("aria-label", "侧栏名称");
      input.maxLength = 120;
      input.value = entry.alias || entry.title;
      row.draggable = false;
      row.classList.add("editing");
      row.append(input);
      input.focus();
      input.select();

      const finish = (save, focus) => {
        if (this.editing !== row) return;
        this.editing = null;
        row.draggable = true;
        row.classList.remove("editing");
        input.remove();
        if (focus) row.querySelector(".row-title")?.focus({ preventScroll: true });
        if (save && input.value !== (entry.alias || entry.title)) {
          if (pinnedEntry && pinnedEntry.sleeping) {
            this.run(() => this.send("rename", { pinnedId: pinnedEntry.pinnedId, title: input.value }));
          } else {
            this.run(() => this.send("rename", { tabId: pinnedEntry ? pinnedEntry.tabId : entry.id, title: input.value }));
          }
        } else if (this.dirty) {
          this.refresh().catch(() => {});
        }
      };

      input.addEventListener("keydown", event => {
        const action = renameKey(event.key, event.isComposing || event.keyCode === 229);
        if (action) {
          event.preventDefault();
          event.stopPropagation();
          finish(action === "save", true);
        }
      });
      input.addEventListener("blur", () => finish(false, false), { once: true });
    }

    startFolderRename(folderRow) {
      const folder = this.foldersById.get(folderRow.dataset.folderId);
      if (!folder || this.editing) return;
      this.editing = folderRow;
      const input = el("input", "inline-name");
      input.setAttribute("aria-label", "文件夹名称");
      input.maxLength = 60;
      input.value = folder.name;
      folderRow.draggable = false;
      folderRow.classList.add("editing");
      folderRow.append(input);
      input.focus();
      input.select();

      const finish = (save, focus) => {
        if (this.editing !== folderRow) return;
        this.editing = null;
        folderRow.draggable = true;
        folderRow.classList.remove("editing");
        input.remove();
        if (focus) folderRow.querySelector(".folder-toggle")?.focus({ preventScroll: true });
        const trimmed = input.value.trim();
        if (save && trimmed && trimmed !== folder.name) {
          this.run(() => this.send("renameFolder", { folderId: folder.id, name: trimmed }));
        } else if (this.dirty) {
          this.refresh().catch(() => {});
        }
      };

      input.addEventListener("keydown", event => {
        const action = renameKey(event.key, event.isComposing || event.keyCode === 229);
        if (action) {
          event.preventDefault();
          event.stopPropagation();
          finish(action === "save", true);
        }
      });
      input.addEventListener("blur", () => finish(true, false), { once: true });
    }

    performFavoriteAction(action, tile) {
      const fav = this.favoritesById.get(tile.dataset.favoriteId);
      if (!fav) return;
      switch (action) {
        case "activateFavorite":
          this.run(() => this.send("activateFavorite", { favoriteId: fav.id }));
          break;
        case "sleepFavorite":
          this.run(async () => {
            await this.send("sleepFavorite", { favoriteId: fav.id });
            return `「${fav.alias || fav.title}」已休眠`;
          });
          break;
        case "resetFavoriteUrl":
          this.run(async () => {
            await this.send("resetFavoriteUrl", { favoriteId: fav.id });
            return "已复位回原固定 URL";
          });
          break;
        case "moveFavoriteToPinned":
          this.run(async () => {
            await this.send("moveFavoriteToPinned", { favoriteId: fav.id });
            return "已移至 Pinned 区";
          });
          break;
        case "removeFavorite":
          this.run(async () => {
            await this.send("removeFavorite", { favoriteId: fav.id, unpin: true });
            return "已移出 Favorites";
          });
          break;
        case "copyFavorite":
          this.run(async () => {
            await copyText(fav.url || fav.pinnedUrl);
            return "链接已复制";
          });
          break;
      }
    }

    performTabAction(action, row, event, extra = {}) {
      const pinnedEntry = row.dataset.pinnedId ? this.pinnedById.get(row.dataset.pinnedId) : null;
      const entry = pinnedEntry || this.entries.get(row.dataset.id);
      if (!entry) return;
      const tabId = pinnedEntry ? pinnedEntry.tabId : entry.id;
      const pinnedId = pinnedEntry ? pinnedEntry.pinnedId : null;

      switch (action) {
        case "more": {
          const box = row.getBoundingClientRect();
          this.openTabMenu(row, box.right - 204, box.bottom + 2, event?.detail === 0);
          break;
        }
        case "rename": this.startTabRename(row); break;
        case "copy": this.run(async () => { await copyText(entry.url || entry.pinnedUrl); return "链接已复制"; }); break;
        case "pin":
          if (pinnedId) this.run(() => this.send("unpinPinned", { pinnedId }));
          else this.run(() => this.send("pin", { tabId }));
          break;
        case "sleepPinned":
          this.run(async () => {
            await this.send("sleepPinned", { pinnedId, tabId });
            return `「${entry.alias || entry.title}」已休眠保留在 Pinned`;
          });
          break;
        case "wakePinned":
          this.run(async () => {
            await this.send("wakePinned", { pinnedId });
            return `已唤醒「${entry.alias || entry.title}」`;
          });
          break;
        case "resetPinnedUrl":
          this.run(async () => {
            await this.send("resetPinnedUrl", { pinnedId, tabId });
            return `已复位「${entry.alias || entry.title}」回原固定 URL`;
          });
          break;
        case "unpinPinned":
          this.run(async () => {
            await this.send("unpinPinned", { pinnedId, tabId });
            return "已取消固定并移出 Pinned";
          });
          break;
        case "addFavorite":
          this.run(async () => {
            await this.send("addFavorite", pinnedId ? { pinnedId } : { tabId });
            return "已加入顶部 Favorites 宫格";
          });
          break;
        case "removeFromFolder":
          this.run(() => this.send("removeFromFolder", { tabId, pinnedId }));
          break;
        case "moveToFolder":
          this.run(() => this.send("moveToFolder", { tabId, pinnedId, folderId: extra.folderId }));
          break;
        case "createFolderWithTab":
          this.run(async () => {
            const folder = await this.send("createFolder", { name: "新建文件夹", tabId, pinnedId });
            this.pendingRenameFolderId = folder?.id || null;
            return "已创建文件夹并固定标签";
          });
          break;
        case "window":
          if (tabId != null) this.run(() => this.send("moveToNewWindow", { tabId }));
          break;
        case "close":
          if (tabId != null) this.run(() => this.send("closeTab", { tabId }));
          break;
        case "restore":
          this.run(async () => { await this.send("restore", { archiveId: entry.id }); return "已打开归档网页"; });
          break;
        case "focus":
          if (pinnedEntry?.sleeping) {
            this.run(() => this.send("wakePinned", { pinnedId }));
          } else if (tabId != null) {
            this.run(() => this.send("focus", { tabId }));
          }
          break;
      }
    }

    performFolderAction(action, folderRow, event) {
      const folder = this.foldersById.get(folderRow.dataset.folderId);
      if (!folder) return;
      switch (action) {
        case "folderMore": {
          const box = folderRow.getBoundingClientRect();
          this.openFolderMenu(folderRow, box.right - 204, box.bottom + 2, event?.detail === 0);
          break;
        }
        case "createSubfolder":
          this.run(async () => {
            const created = await this.send("createFolder", { name: "新建文件夹", parentFolderId: folder.id });
            this.pendingRenameFolderId = created.id;
            return "已新建子文件夹";
          });
          break;
        case "moveFolderUp": {
          const parentId = this.folderParentById?.get(folder.id) || null;
          if (!parentId) break;
          const grandParentId = this.folderParentById?.get(parentId) || null;
          this.run(() => this.send("reorderFolder", {
            folderId: folder.id,
            targetFolderId: grandParentId,
            anchorKind: "folder",
            anchorId: parentId,
            after: true
          }));
          break;
        }
        case "renameFolder": this.startFolderRename(folderRow); break;
        case "toggleFolder": this.run(() => this.send("toggleFolder", { folderId: folder.id })); break;
        case "dissolveFolder":
          this.run(async () => {
            const res = await this.send("dissolveFolder", { folderId: folder.id });
            return res?.kept ? `已解散文件夹，保留 ${res.kept} 项内容` : "已删除空文件夹";
          });
          break;
      }
    }

    clearDropMark() {
      this.dropMark?.classList.remove("drag-before", "drag-after", "drop-end", "drag-into", "drag-over-zone");
      this.dropMark = null;
    }

    endDrag() {
      this.clearDropMark();
      this.dragging?.el.classList.remove("dragging");
      this.dragging = null;
      this.renderFavorites(false);
      if (this.dirty) this.refresh().catch(() => {});
    }

    resolveDropTarget(event) {
      if (!this.dragging) return null;

      // Favorites zone drop handling
      const favZone = event.target.closest('[data-zone="favorites"]');
      if (favZone) {
        if (this.dragging.kind === "folder") return null;
        const tile = event.target.closest(".fav-tile");
        if (this.dragging.kind === "favorite") {
          if (!tile || tile.dataset.favoriteId === this.dragging.id) return null;
          const rect = tile.getBoundingClientRect();
          const after = event.clientX >= rect.left + rect.width / 2;
          return {
            mark: tile,
            className: after ? "drag-after" : "drag-before",
            command: "reorderFavorite",
            params: { favoriteId: this.dragging.id, targetId: tile.dataset.favoriteId, after }
          };
        }
        // Dragging a tab or pinned item into Favorites grid
        let index = null;
        if (tile) {
          const tiles = [...this.favsGrid.querySelectorAll(".fav-tile")];
          const pos = tiles.indexOf(tile);
          const rect = tile.getBoundingClientRect();
          if (pos >= 0) index = pos + Number(event.clientX >= rect.left + rect.width / 2);
        }
        return {
          mark: tile || favZone,
          className: tile ? "drag-into" : "drag-over-zone",
          command: "addFavorite",
          params: this.dragging.kind === "pinned"
            ? { pinnedId: this.dragging.pinnedId, index }
            : { tabId: this.dragging.tabId, index }
        };
      }

      // Dropping a favorite onto Pinned or Today
      if (this.dragging.kind === "favorite") {
        const zone = event.target.closest("[data-zone]");
        if (zone?.dataset.zone === "pinned") {
          return {
            mark: zone,
            className: "drop-end",
            command: "moveFavoriteToPinned",
            params: { favoriteId: this.dragging.id }
          };
        }
        return null;
      }

      const zone = event.target.closest("[data-zone]");
      if (!zone || zone.dataset.zone === "archive") return null;

      // Dragging a FOLDER: supports arbitrary nesting & sibling reordering (with cycle prevention).
      if (this.dragging.kind === "folder") {
        if (zone.dataset.zone !== "pinned") return null;
        const draggingId = this.dragging.id;
        const forbidden = this.folderDescendantsById?.get(draggingId) || new Set([draggingId]);

        const emptyBox = event.target.closest(".folder-empty");
        if (emptyBox) {
          const targetFolderId = emptyBox.dataset.folderDrop;
          if (!targetFolderId || forbidden.has(targetFolderId)) return null;
          return {
            mark: emptyBox,
            className: "drag-into",
            command: "reorderFolder",
            params: { folderId: draggingId, targetFolderId, anchorKind: null, anchorId: null, after: true }
          };
        }

        const folderRow = event.target.closest(".folder-row");
        if (folderRow) {
          const targetFolderId = folderRow.dataset.folderId;
          if (!targetFolderId || forbidden.has(targetFolderId)) return null;
          const targetParentId = folderRow.dataset.parentFolderId || null;
          const rect = folderRow.getBoundingClientRect();
          const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
          if (ratio < 0.25) {
            if (targetParentId && forbidden.has(targetParentId)) return null;
            return {
              mark: folderRow,
              className: "drag-before",
              command: "reorderFolder",
              params: { folderId: draggingId, targetFolderId: targetParentId, anchorKind: "folder", anchorId: targetFolderId, after: false }
            };
          }
          if (ratio > 0.75) {
            if (targetParentId && forbidden.has(targetParentId)) return null;
            return {
              mark: folderRow,
              className: "drag-after",
              command: "reorderFolder",
              params: { folderId: draggingId, targetFolderId: targetParentId, anchorKind: "folder", anchorId: targetFolderId, after: true }
            };
          }
          return {
            mark: folderRow,
            className: "drag-into",
            command: "reorderFolder",
            params: { folderId: draggingId, targetFolderId, anchorKind: null, anchorId: null, after: true }
          };
        }

        const row = event.target.closest(".row");
        if (row) {
          const targetFolderId = row.dataset.folderId || null;
          if (targetFolderId && forbidden.has(targetFolderId)) return null;
          const rect = row.getBoundingClientRect();
          const after = event.clientY >= rect.top + rect.height / 2;
          const isPinnedRow = Boolean(row.dataset.pinnedId);
          return {
            mark: row,
            className: after ? "drag-after" : "drag-before",
            command: "reorderFolder",
            params: {
              folderId: draggingId,
              targetFolderId,
              anchorKind: isPinnedRow ? "pinned" : "tab",
              anchorId: isPinnedRow ? row.dataset.pinnedId : Number(row.dataset.id),
              after
            }
          };
        }

        return {
          mark: zone,
          className: "drop-end",
          command: "reorderFolder",
          params: { folderId: draggingId, targetFolderId: null, anchorKind: null, anchorId: null, after: true }
        };
      }

      // Dragging a TAB (live or sleeping pinned)
      const tabId = this.dragging.tabId ?? null;
      const pinnedId = this.dragging.pinnedId ?? null;
      const pinned = zone.dataset.zone === "pinned";

      if (pinned) {
        const emptyBox = event.target.closest(".folder-empty");
        if (emptyBox) {
          return {
            mark: emptyBox,
            className: "drag-into",
            command: "place",
            params: { tabId, pinnedId, pinned: true, folderId: emptyBox.dataset.folderDrop }
          };
        }

        const folderRow = event.target.closest(".folder-row");
        if (folderRow) {
          const folderId = folderRow.dataset.folderId;
          const parentFolderId = folderRow.dataset.parentFolderId || null;
          const rect = folderRow.getBoundingClientRect();
          const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
          if (ratio < 0.22) {
            return {
              mark: folderRow,
              className: "drag-before",
              command: "place",
              params: { tabId, pinnedId, pinned: true, folderId: parentFolderId, anchorKind: "folder", anchorId: folderId, after: false }
            };
          }
          if (ratio > 0.78) {
            return {
              mark: folderRow,
              className: "drag-after",
              command: "place",
              params: { tabId, pinnedId, pinned: true, folderId: parentFolderId, anchorKind: "folder", anchorId: folderId, after: true }
            };
          }
          return {
            mark: folderRow,
            className: "drag-into",
            command: "place",
            params: { tabId, pinnedId, pinned: true, folderId }
          };
        }

        const row = event.target.closest(".row");
        if (row) {
          if (pinnedId && row.dataset.pinnedId === pinnedId) return null;
          if (tabId != null && row.dataset.kind !== "pinned-sleeping" && Number(row.dataset.id) === tabId) return null;
          const rect = row.getBoundingClientRect();
          const after = event.clientY >= rect.top + rect.height / 2;
          const targetFolderId = row.dataset.folderId || null;
          const anchorIsPinned = Boolean(row.dataset.pinnedId);
          return {
            mark: row,
            className: after ? "drag-after" : "drag-before",
            command: "place",
            params: {
              tabId,
              pinnedId,
              pinned: true,
              folderId: targetFolderId,
              anchorKind: anchorIsPinned ? "pinned" : "tab",
              anchorId: anchorIsPinned ? row.dataset.pinnedId : Number(row.dataset.id),
              after
            }
          };
        }

        const folderWrap = event.target.closest("[data-folder-drop]");
        if (folderWrap) {
          return {
            mark: folderWrap,
            className: "drop-end",
            command: "place",
            params: { tabId, pinnedId, pinned: true, folderId: folderWrap.dataset.folderDrop }
          };
        }

        const sectionHeader = event.target.closest(".section-heading");
        if (sectionHeader) {
          const firstItem = zone.querySelector(".folder-row, .row");
          if (firstItem) {
            const isFolder = firstItem.classList.contains("folder-row");
            const isPinnedRow = Boolean(firstItem.dataset.pinnedId);
            return {
              mark: firstItem,
              className: "drag-before",
              command: "place",
              params: {
                tabId,
                pinnedId,
                pinned: true,
                folderId: null,
                anchorKind: isFolder ? "folder" : (isPinnedRow ? "pinned" : "tab"),
                anchorId: isFolder ? firstItem.dataset.folderId : (isPinnedRow ? firstItem.dataset.pinnedId : Number(firstItem.dataset.id)),
                after: false
              }
            };
          }
        }

        return {
          mark: zone,
          className: "drop-end",
          command: "place",
          params: { tabId, pinnedId, pinned: true, folderId: null, anchorId: null, after: true }
        };
      }

      // Drop in Today zone
      const row = event.target.closest(".row");
      if (row && tabId != null && Number(row.dataset.id) === tabId) return null;
      const group = event.target.closest("[data-window]");
      const sectionHeader = event.target.closest(".section-heading");
      const anchor = row || (sectionHeader ? zone.querySelector(".row") : null);
      const after = Boolean(row) && event.clientY >= row.getBoundingClientRect().top + row.offsetHeight / 2;
      return {
        mark: anchor || group || zone,
        className: anchor ? (after ? "drag-after" : "drag-before") : "drop-end",
        command: "place",
        params: {
          tabId,
          pinnedId,
          pinned: false,
          folderId: null,
          anchorKind: "tab",
          anchorId: anchor ? Number(anchor.dataset.id) : null,
          windowId: group ? Number(group.dataset.window) : undefined,
          after
        }
      };
    }

    async exportBackup() {
      const backup = await this.send("export");
      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `tab-keeper-backup-${stamp}.json`;
      this.shell.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return "备份 JSON 已导出";
    }

    async importBackupFile(file) {
      const text = await file.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error("无法解析 JSON 文件。");
      }
      const res = await this.send("import", { payload, mode: "merge" });
      return `已导入：常用 ${res.favorites || 0}、别名 ${res.aliases}、文件夹 ${res.folders}、归档 ${res.archives}`;
    }

    bindEvents() {
      // Command Palette trigger button in header
      this.cmdTriggerBtn.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        this.openPalette();
      });

      // Undo Clear button
      this.undoToastBtn.addEventListener("click", () => {
        if (!this.undoState) return;
        const batchId = this.undoState.id;
        this.hideUndoToast();
        this.run(async () => {
          const res = await this.send("undoClear", { batchId });
          return `已撤销，完整恢复 ${res.restored} 个标签页`;
        });
      });

      // Favorites Grid clicks, contextmenu & drag
      this.favsGrid.addEventListener("click", event => {
        const tile = event.target.closest(".fav-tile");
        if (!tile) return;
        this.performFavoriteAction("activateFavorite", tile);
      });

      this.favsGrid.addEventListener("contextmenu", event => {
        const tile = event.target.closest(".fav-tile");
        if (!tile) return;
        event.preventDefault();
        this.openFavoriteMenu(tile, event.clientX, event.clientY);
      });

      this.favsGrid.addEventListener("dragstart", event => {
        const tile = event.target.closest(".fav-tile");
        if (!tile) { event.preventDefault(); return; }
        this.dragging = { kind: "favorite", id: tile.dataset.favoriteId, el: tile };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", `fav:${tile.dataset.favoriteId}`);
        tile.classList.add("dragging");
      });

      this.favsGrid.addEventListener("dragover", event => {
        this.clearDropMark();
        const target = this.resolveDropTarget(event);
        if (!target) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        this.dropMark = target.mark;
        this.dropMark.classList.add(target.className);
      });

      this.favsGrid.addEventListener("drop", event => {
        const target = this.resolveDropTarget(event);
        if (!target) return;
        event.preventDefault();
        this.endDrag();
        this.run(() => this.send(target.command, target.params));
      });

      this.favsGrid.addEventListener("dragend", () => this.endDrag());

      // Content clicks
      this.content.addEventListener("click", event => {
        if (event.target.closest("[data-create-folder]")) {
          this.run(async () => {
            const folder = await this.send("createFolder", { name: "新建文件夹" });
            this.pendingRenameFolderId = folder?.id || null;
          });
          return;
        }
        if (event.target.closest("[data-clear]")) {
          this.triggerClearToday();
          return;
        }
        const winCollapse = event.target.closest("[data-collapse-window]");
        if (winCollapse) {
          const id = Number(winCollapse.dataset.collapseWindow);
          if (this.searchInput.value.trim()) return;
          if (this.collapsedWindows.has(id)) this.collapsedWindows.delete(id);
          else this.collapsedWindows.add(id);
          this.render();
          return;
        }

        const folderRow = event.target.closest(".folder-row");
        if (folderRow && !this.editing) {
          const folderAct = event.target.closest("[data-folder-action]")?.dataset.folderAction;
          if (folderAct) {
            this.performFolderAction(folderAct, folderRow, event);
            return;
          }
          if (event.target.closest("[data-folder-toggle]")) {
            clearTimeout(this.clickTimer);
            if (event.detail === 1) {
              this.clickTimer = setTimeout(() => {
                this.run(() => this.send("toggleFolder", { folderId: folderRow.dataset.folderId }));
              }, 220);
            } else if (!event.detail) {
              this.run(() => this.send("toggleFolder", { folderId: folderRow.dataset.folderId }));
            }
            return;
          }
        }

        const row = event.target.closest(".row");
        if (!row || this.editing) return;
        clearTimeout(this.clickTimer);
        const action = event.target.closest("[data-action]")?.dataset.action;
        if (action) this.performTabAction(action, row, event);
        else if (this.view === "archive") this.performTabAction("restore", row);
        else if (row.dataset.sleeping === "true") this.performTabAction("wakePinned", row);
        else if (!event.detail) this.performTabAction("focus", row);
        else if (event.detail === 1) this.clickTimer = setTimeout(() => this.performTabAction("focus", row), 220);
      });

      this.content.addEventListener("dblclick", event => {
        const folderRow = event.target.closest(".folder-toggle")?.closest(".folder-row");
        if (folderRow) {
          clearTimeout(this.clickTimer);
          this.startFolderRename(folderRow);
          return;
        }
        const row = event.target.closest(".row-title")?.closest(".row");
        if (row) {
          clearTimeout(this.clickTimer);
          this.startTabRename(row);
        }
      });

      this.content.addEventListener("focusin", event => {
        const row = event.target.closest(".row");
        if (row) this.selectedId = row.dataset.id;
      });

      this.content.addEventListener("contextmenu", event => {
        if (this.editing) return;
        const folderRow = event.target.closest(".folder-row");
        if (folderRow) {
          event.preventDefault();
          clearTimeout(this.clickTimer);
          this.openFolderMenu(folderRow, event.clientX, event.clientY);
          return;
        }
        const row = event.target.closest(".row");
        if (row) {
          event.preventDefault();
          clearTimeout(this.clickTimer);
          this.openTabMenu(row, event.clientX, event.clientY);
        }
      });

      // Context menu clicks
      this.menu.addEventListener("click", event => {
        const btn = event.target.closest("button");
        if (!this.menuTarget || !btn?.dataset.action) return;
        const target = this.menuTarget;
        const action = btn.dataset.action;
        const folderId = btn.dataset.targetFolderId;
        this.closeMenu(true);
        if (target.kind === "folder") this.performFolderAction(action, target.el);
        else if (target.kind === "favorite") this.performFavoriteAction(action, target.el);
        else this.performTabAction(action, target.el, null, { folderId });
      });

      this.shell.addEventListener("pointerdown", event => {
        if (this.menuTarget && !this.menu.contains(event.target)) this.closeMenu();
      });

      this.content.addEventListener("scroll", () => {
        if (this.menuTarget && Number(this.menu.dataset.scroll) !== this.content.scrollTop) this.closeMenu();
      }, { passive: true });

      // Drag & Drop inside content
      this.content.addEventListener("dragstart", event => {
        if (this.view !== "open" || this.editing) { event.preventDefault(); return; }
        const folderRow = event.target.closest(".folder-row");
        if (folderRow) {
          clearTimeout(this.clickTimer);
          this.dragging = { kind: "folder", id: folderRow.dataset.folderId, el: folderRow };
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", `folder:${folderRow.dataset.folderId}`);
          folderRow.classList.add("dragging");
          return;
        }
        const row = event.target.closest(".row");
        if (!row) { event.preventDefault(); return; }
        clearTimeout(this.clickTimer);
        const isSleeping = row.dataset.sleeping === "true";
        const pinnedId = row.dataset.pinnedId || null;
        const tabId = isSleeping ? null : Number(row.dataset.id);
        this.dragging = {
          kind: pinnedId ? "pinned" : "tab",
          id: pinnedId || tabId,
          tabId,
          pinnedId,
          el: row
        };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", `tab:${row.dataset.id}`);
        row.classList.add("dragging");
        if (!(this.model?.favorites || []).length) this.renderFavorites(true);
      });

      this.content.addEventListener("dragover", event => {
        this.clearDropMark();
        const target = this.resolveDropTarget(event);
        if (!target) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        this.dropMark = target.mark;
        this.dropMark.classList.add(target.className);
      });

      this.content.addEventListener("dragleave", event => {
        if (!this.content.contains(event.relatedTarget)) this.clearDropMark();
      });

      this.content.addEventListener("drop", event => {
        const target = this.resolveDropTarget(event);
        if (!target) return;
        event.preventDefault();
        this.endDrag();
        this.run(() => this.send(target.command, target.params));
      });

      this.content.addEventListener("dragend", () => this.endDrag());

      // Command Palette events
      this.paletteBackdrop.addEventListener("pointerdown", event => {
        if (event.target === this.paletteBackdrop) this.closePalette();
      });

      this.paletteInput.addEventListener("input", () => {
        this.paletteIndex = 0;
        this.renderPalette();
      });

      this.paletteInput.addEventListener("keydown", event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.closePalette();
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          if (this.paletteItems.length) {
            this.paletteIndex = (this.paletteIndex + 1) % this.paletteItems.length;
            this.renderPalette();
          }
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          if (this.paletteItems.length) {
            this.paletteIndex = (this.paletteIndex - 1 + this.paletteItems.length) % this.paletteItems.length;
            this.renderPalette();
          }
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          this.executePaletteItem(this.paletteIndex);
        }
      });

      this.paletteList.addEventListener("mousemove", event => {
        const btn = event.target.closest(".tk-pal-item");
        if (!btn) return;
        const idx = Number(btn.dataset.palIndex);
        if (Number.isInteger(idx) && idx !== this.paletteIndex) {
          this.paletteIndex = idx;
          this.paletteList.querySelectorAll(".tk-pal-item").forEach((node, i) => {
            node.classList.toggle("selected", i === idx);
            node.setAttribute("aria-selected", String(i === idx));
          });
        }
      });

      this.paletteList.addEventListener("click", event => {
        const btn = event.target.closest(".tk-pal-item");
        if (!btn) return;
        const idx = Number(btn.dataset.palIndex);
        if (Number.isInteger(idx)) this.executePaletteItem(idx);
      });

      // Keyboard navigation scoped to shell
      this.shell.addEventListener("keydown", event => {
        if (event.isComposing || this.editing) return;
        const key = event.key;

        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && (event.code === "KeyK" || key.toLowerCase() === "k")) {
          event.preventDefault();
          event.stopPropagation();
          this.togglePalette();
          return;
        }

        if (this.paletteOpen) {
          if (key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.closePalette();
          }
          return;
        }

        if (!this.consentBackdrop.hidden) {
          if (key === "Escape") { event.preventDefault(); event.stopPropagation(); this.consentBackdrop.hidden = true; }
          return;
        }
        if (!this.settingsBackdrop.hidden) {
          if (key === "Escape") { event.preventDefault(); event.stopPropagation(); this.settingsBackdrop.hidden = true; this.settingsBtn.focus(); }
          return;
        }

        if (this.menuTarget) {
          const items = [...this.menu.querySelectorAll("button")];
          const index = items.indexOf(this.activeElement);
          if (key === "Escape" || key === "Tab") {
            this.closeMenu(true);
            event.preventDefault();
            event.stopPropagation();
          } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
            const next = key === "Home" ? 0 : key === "End" ? items.length - 1 : (index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }

        if (event.target === this.searchInput) {
          if (key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (this.searchInput.value) {
              this.searchInput.value = "";
              this.render();
            } else {
              this.searchInput.blur();
              this.onRequestCollapse?.();
            }
          }
          return;
        }

        if (event.target instanceof HTMLInputElement) return;

        if (key === "Escape" && this.surface === "drawer") {
          event.preventDefault();
          event.stopPropagation();
          this.onRequestCollapse?.();
          return;
        }

        if (key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          event.stopPropagation();
          this.focusSearch();
          return;
        }

        if (!this.model) return;
        const focusedTab = event.target.closest?.(".row");
        const focusedFolder = event.target.closest?.(".folder-row");
        const modified = event.metaKey || event.ctrlKey;

        if (
          this.view === "open" &&
          ((key.toLowerCase() === "d" && modified) || (key.toLowerCase() === "p" && !modified)) &&
          !event.shiftKey &&
          !event.altKey
        ) {
          const row = focusedTab ||
            (this.selectedId ? this.content.querySelector(`.row[data-id="${CSS.escape(String(this.selectedId))}"]`) : null) ||
            this.content.querySelector(".row.active");
          if (row) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) this.performTabAction("pin", row);
          }
          return;
        }

        if (focusedFolder && (key === "F2" || key === "Enter")) {
          event.preventDefault();
          event.stopPropagation();
          this.startFolderRename(focusedFolder);
          return;
        }

        if (focusedTab) {
          const targetEntry = focusedTab.dataset.pinnedId
            ? this.pinnedById.get(focusedTab.dataset.pinnedId)
            : this.entries.get(focusedTab.dataset.id);
          if (this.view === "open" && (key === "F2" || key === "Enter") && webUrl(targetEntry?.url || targetEntry?.pinnedUrl)) {
            event.preventDefault();
            event.stopPropagation();
            this.startTabRename(focusedTab);
          } else if ((event.shiftKey && key === "F10") || key === "ContextMenu") {
            event.preventDefault();
            event.stopPropagation();
            this.performTabAction("more", focusedTab, { detail: 0 });
          } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
            event.preventDefault();
            event.stopPropagation();
            const rows = [...this.content.querySelectorAll(".row-title, .folder-toggle")];
            const index = rows.indexOf(event.target);
            const next = key === "Home" ? 0 : key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (key === "ArrowDown" ? 1 : -1)));
            rows[next]?.focus();
          }
        }
      });

      // Header / Footer controls
      this.searchInput.addEventListener("input", () => {
        this.closeMenu();
        this.selectedId = null;
        this.render();
        this.content.scrollTop = 0;
      });
      this.newTabBtn.addEventListener("click", () => this.run(() => this.send("newTab")));

      if (this.pinDrawerBtn) {
        this.pinDrawerBtn.addEventListener("click", () => {
          if (!this.model) return;
          const nextPinned = !this.model.settings.drawerPinned;
          this.run(async () => {
            await this.send("settings", { drawerPinned: nextPinned });
            return nextPinned ? "已固定展开抽屉" : "已取消固定，移开自动收起";
          });
        });
      }

      if (this.modeQuickBtn) {
        this.modeQuickBtn.addEventListener("click", () => {
          if (!this.model) return;
          const nextMode = this.model.settings.drawerMode === "rail" ? "edge" : "rail";
          this.run(async () => {
            await this.send("settings", { drawerMode: nextMode });
            return nextMode === "rail" ? "收起时已改为保留图标条" : "收起时已改为隐藏到左边";
          });
        });
      }

      this.archiveBtn.addEventListener("click", () => this.toggleArchiveView());
      this.settingsBtn.addEventListener("click", () => this.openSettings());
      this.settingsCloseBtn.addEventListener("click", () => { this.settingsBackdrop.hidden = true; this.settingsBtn.focus(); });
      this.settingsBackdrop.addEventListener("click", event => {
        if (event.target === this.settingsBackdrop) { this.settingsBackdrop.hidden = true; this.settingsBtn.focus(); }
      });

      const toggleCleanup = () => {
        if (!this.model) return;
        if (this.model.settings.enabled) {
          this.run(() => this.send("settings", { enabled: false }));
        } else {
          this.consentBackdrop.hidden = false;
          this.consentConfirmBtn.focus();
        }
      };
      this.cleanupBtn.addEventListener("click", toggleCleanup);
      this.toggleCleanupBtn.addEventListener("click", toggleCleanup);
      this.consentCancelBtn.addEventListener("click", () => { this.consentBackdrop.hidden = true; });
      this.consentBackdrop.addEventListener("click", event => {
        if (event.target === this.consentBackdrop) this.consentBackdrop.hidden = true;
      });
      this.consentConfirmBtn.addEventListener("click", () => {
        this.consentBackdrop.hidden = true;
        this.run(() => this.send("settings", { hours: Number(this.hoursInput.value), enabled: true, confirmed: true }));
      });

      this.saveHoursBtn.addEventListener("click", () => this.run(async () => {
        await this.send("settings", { hours: Number(this.hoursInput.value) });
        return "闲置时间已保存";
      }));
      this.sweepBtn.addEventListener("click", () => this.run(async () => {
        const res = await this.send("sweep");
        return `已归档 ${res.closed} 个${res.failed ? ` · ${res.failed} 个关闭失败` : ""}`;
      }));

      this.modeEdgeBtn.addEventListener("click", () => this.run(async () => {
        await this.send("settings", { drawerMode: "edge" });
        return "收起时已改为隐藏到左边";
      }));
      this.modeRailBtn.addEventListener("click", () => this.run(async () => {
        await this.send("settings", { drawerMode: "rail" });
        return "收起时已改为保留图标条";
      }));
      this.hoverPeekBtn.addEventListener("click", () => {
        if (!this.model) return;
        this.run(() => this.send("settings", { hoverPeek: !this.model.settings.hoverPeek }));
      });
      this.pinDefaultBtn.addEventListener("click", () => {
        if (!this.model) return;
        this.run(() => this.send("settings", { drawerPinned: !this.model.settings.drawerPinned }));
      });
      this.opacityInput.addEventListener("input", () => {
        this.applyOpacityPreview(this.opacityInput.value);
      });
      this.opacityInput.addEventListener("change", () => {
        const nextOpacity = Math.round(Number(this.opacityInput.value));
        this.applyOpacityPreview(nextOpacity);
        this.run(() => this.send("settings", { drawerOpacity: nextOpacity }));
      });

      if (this.openSidePanelBtn) {
        this.openSidePanelBtn.addEventListener("click", () => this.run(async () => {
          await this.send("openSidePanel");
          return "已打开原生侧栏";
        }));
      }
      if (this.appearanceBtn) {
        this.appearanceBtn.addEventListener("click", () => this.run(async () => {
          try { await this.send("newTab", { url: "chrome://settings/appearance" }); }
          catch { await copyText("chrome://settings/appearance"); return "已复制外观设置地址，粘贴到地址栏即可"; }
        }));
      }
      this.shortcutsBtn.addEventListener("click", () => this.run(() => this.send("newTab", { url: "chrome://extensions/shortcuts" })));

      this.exportBtn.addEventListener("click", () => this.run(() => this.exportBackup()));
      this.importBtn.addEventListener("click", () => this.importFileInput.click());
      this.importFileInput.addEventListener("change", () => {
        const file = this.importFileInput.files?.[0];
        this.importFileInput.value = "";
        if (!file) return;
        this.run(() => this.importBackupFile(file));
      });
    }
  }

  TabKeeperView.canLoadFaviconUrl = canLoadFaviconUrl;
  globalThis.TabKeeperView = TabKeeperView;
})();
