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

  class TabKeeperView {
    constructor({ container, surface = "sidepanel", transport, onRequestCollapse, onStateChange }) {
      this.container = container;
      this.surface = surface;
      this.transport = transport;
      this.onRequestCollapse = onRequestCollapse;
      this.onStateChange = onStateChange;

      this.model = null;
      this.view = "open";
      this.selectedId = null;
      this.menuTarget = null;
      this.editing = null;
      this.dragging = null; // { kind: "tab"|"folder", id: string|number, el: HTMLElement }
      this.dropMark = null;
      this.collapsedWindows = new Set();
      this.entries = new Map();
      this.foldersById = new Map();
      this.busy = false;
      this.dirty = false;
      this.toastTimer = null;
      this.clickTimer = null;
      this.pendingRenameFolderId = null;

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
      const searchKbd = el("kbd", "", "/");
      searchLabel.append(this.searchInput, searchKbd);

      this.newTabBtn = el("button", "icon-button");
      this.newTabBtn.title = "新建标签";
      this.newTabBtn.setAttribute("aria-label", "新建标签");
      this.newTabBtn.append(createIcon("plus"));

      header.append(searchLabel, this.newTabBtn);

      if (this.surface === "drawer") {
        this.modeQuickBtn = el("button", "icon-button");
        this.modeQuickBtn.title = "切换收起形态（4px 左缘 / 48px 图标窄轨）";
        this.modeQuickBtn.setAttribute("aria-label", "切换收起形态");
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

      // Main content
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

      // Toast
      this.toast = el("div", "tk-toast");
      this.toast.setAttribute("role", "status");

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
      this.versionEl = el("small", "", "v1.4.0");
      this.settingsCloseBtn = el("button", "icon-button");
      this.settingsCloseBtn.setAttribute("aria-label", "关闭设置");
      this.settingsCloseBtn.append(createIcon("close"));
      heading.append(titleH1, this.versionEl, this.settingsCloseBtn);

      // Section 1: Drawer & Dual Mode
      const sDrawer = el("section", "setting");
      const hDrawer = el("h2");
      hDrawer.append(createIcon("side"), "抽屉与双模融合");
      const modeSeg = el("div", "segmented");
      this.modeEdgeBtn = el("button");
      this.modeEdgeBtn.dataset.drawerMode = "edge";
      this.modeEdgeBtn.append(createIcon("edge"), "4px 隐形左缘");
      this.modeRailBtn = el("button");
      this.modeRailBtn.dataset.drawerMode = "rail";
      this.modeRailBtn.append(createIcon("rail"), "48px 图标窄轨");
      modeSeg.append(this.modeEdgeBtn, this.modeRailBtn);

      const hoverLine = el("div", "toggle-line");
      hoverLine.append(el("span", "", "左缘 120ms 防误触 Hover Peek"));
      this.hoverPeekBtn = el("button", "toggle-pill", "已开启");
      this.hoverPeekBtn.setAttribute("aria-pressed", "true");
      hoverLine.append(this.hoverPeekBtn);

      const pinLine = el("div", "toggle-line");
      pinLine.append(el("span", "", "默认固定展开抽屉"));
      this.pinDefaultBtn = el("button", "toggle-pill", "未固定");
      this.pinDefaultBtn.setAttribute("aria-pressed", "false");
      pinLine.append(this.pinDefaultBtn);

      const modeDesc = el("p", "", "常规网页采用零重排浮层抽屉；chrome:// 与扩展商店自动回退原生侧栏并实时同步。");
      const surfaceActionRow = el("div", "setting-row");
      if (this.surface === "drawer") {
        this.openSidePanelBtn = el("button", "text-button");
        this.openSidePanelBtn.append("打开原生侧栏 ", createIcon("arrow"));
        surfaceActionRow.append(this.openSidePanelBtn);
      } else {
        this.appearanceBtn = el("button", "text-button");
        this.appearanceBtn.append("将原生侧栏移到左侧 ", createIcon("arrow"));
        surfaceActionRow.append(this.appearanceBtn);
      }
      sDrawer.append(hDrawer, modeSeg, hoverLine, pinLine, modeDesc, surfaceActionRow);

      // Section 2: Auto-cleanup
      const sClean = el("section", "setting");
      const hClean = el("h2");
      hClean.append(createIcon("clock"), "自动清理");
      const rowHours = el("div", "setting-row");
      const hoursLabel = el("span", "", "闲置时间（小时）");
      this.hoursInput = el("input", "hours-input");
      this.hoursInput.type = "number";
      this.hoursInput.min = "1";
      this.hoursInput.max = "720";
      this.hoursInput.step = "any";
      this.hoursInput.value = "12";
      this.hoursInput.setAttribute("aria-label", "闲置时间（小时）");
      this.saveHoursBtn = el("button", "soft-button", "保存");
      rowHours.append(hoursLabel, this.hoursInput, this.saveHoursBtn);
      const cleanDesc = el("p", "", "先保存本地归档，再关闭标签。保护当前、固定、发声和加载中的标签。");
      const rowCleanActs = el("div", "setting-row");
      this.toggleCleanupBtn = el("button", "text-button", "开启自动清理");
      this.sweepBtn = el("button", "text-button", "检查一次");
      rowCleanActs.append(this.toggleCleanupBtn, this.sweepBtn);
      sClean.append(hClean, rowHours, cleanDesc, rowCleanActs);

      // Section 3: Backup Import / Export
      const sBackup = el("section", "setting");
      const hBackup = el("h2");
      hBackup.append(createIcon("database"), "本地备份与恢复");
      const backupDesc = el("p", "", "导出或导入固定文件夹、别名、归档与设置（兼容 1.2 / 1.3 / 1.4）。");
      const rowBackup = el("div", "setting-row");
      this.exportBtn = el("button", "soft-button");
      this.exportBtn.append("导出 JSON");
      this.importBtn = el("button", "soft-button");
      this.importBtn.append("导入 JSON");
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
      const kDrawer = el("div", "key-line");
      this.drawerShortcutEl = el("kbd", "", mac ? "⌥S" : "Alt+S");
      kDrawer.append("展开 / 收起抽屉", this.drawerShortcutEl);
      const kSearch = el("div", "key-line");
      kSearch.append("搜索标签", el("kbd", "", "/"));
      const kRename = el("div", "key-line");
      kRename.append("行内改名", el("kbd", "", "F2"));
      const kLocalPin = el("div", "key-line");
      kLocalPin.append("侧栏固定", el("kbd", "", mac ? "⌘D / P" : "Ctrl+D / P"));
      const kGlobalPin = el("div", "key-line");
      this.pinShortcutEl = el("kbd", "", mac ? "⌘⇧Y" : "Ctrl+Shift+Y");
      kGlobalPin.append("全局固定", this.pinShortcutEl);
      this.shortcutsBtn = el("button", "text-button");
      this.shortcutsBtn.append("调整全局快捷键 ", createIcon("arrow"));
      sKeys.append(hKeys, kDrawer, kSearch, kRename, kLocalPin, kGlobalPin, this.shortcutsBtn);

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
        this.content,
        footer,
        this.toast,
        this.menu,
        this.settingsBackdrop,
        this.consentBackdrop
      );
      this.container.append(this.shell);
    }

    notify(text, error = false) {
      clearTimeout(this.toastTimer);
      this.toast.classList.toggle("error", error);
      this.toast.textContent = text;
      this.toastTimer = setTimeout(() => { this.toast.textContent = ""; }, error ? 6500 : 3500);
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
      this.pinDefaultBtn.textContent = settings.drawerPinned ? "已固定" : "未固定";

      if (this.pinDrawerBtn) {
        this.pinDrawerBtn.setAttribute("aria-pressed", String(settings.drawerPinned));
        this.pinDrawerBtn.title = settings.drawerPinned ? "取消固定展开（移开自动收起）" : "固定展开抽屉";
        this.pinDrawerBtn.replaceChildren(createIcon(settings.drawerPinned ? "dockFilled" : "dock"));
      }
      if (this.modeQuickBtn) {
        const isRail = settings.drawerMode === "rail";
        this.modeQuickBtn.title = isRail ? "当前：48px 图标窄轨（点击切回 4px 隐形左缘）" : "当前：4px 隐形左缘（点击切换 48px 图标窄轨）";
        this.modeQuickBtn.setAttribute("aria-pressed", String(isRail));
        this.modeQuickBtn.replaceChildren(createIcon(isRail ? "rail" : "edge"));
      }

      if (this.surface === "sidepanel") {
        const activeTab = tabs.find(t => t.active);
        this.fallbackBanner.hidden = !(activeTab && activeTab.protectedPage);
      }

      this.drawerShortcutEl.textContent = shortcuts?.toggleDrawer || (mac ? "⌥S" : "Alt+S");
      this.pinShortcutEl.textContent = shortcuts?.togglePin || shortcut || "未分配";
      this.versionEl.textContent = `v${version || "1.4.0"}`;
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

      const fav = el("span", "favicon");
      fav.setAttribute("aria-hidden", "true");
      const fallbackSvg = createIcon("page");
      fav.append(fallbackSvg);
      if (!archived && /^(https?:\/\/|data:image\/)/i.test(entry.favIconUrl || "")) {
        const img = el("img");
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.loading = "lazy";
        img.addEventListener("load", () => { fallbackSvg.style.visibility = "hidden"; }, { once: true });
        img.addEventListener("error", () => img.remove(), { once: true });
        img.src = entry.favIconUrl;
        fav.append(img);
      }

      titleBtn.append(fav, el("span", "title-text", title));
      row.append(titleBtn);

      if (!archived) {
        const actions = el("div", "row-actions");
        const pinBtn = el("button", "row-pin");
        pinBtn.dataset.action = "pin";
        pinBtn.title = entry.pinned ? "取消固定" : "固定标签";
        pinBtn.setAttribute("aria-label", pinBtn.title);
        pinBtn.append(createIcon(entry.pinned ? "unpin" : "pin"));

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

    createFolderBlock(folder, childTabs, query) {
      const block = el("div", "folder-block");
      block.dataset.folderId = folder.id;

      const isCollapsed = Boolean(folder.collapsed) && !query;
      const headerRow = el("div", "folder-row");
      headerRow.dataset.folderId = folder.id;
      headerRow.dataset.kind = "folder";
      headerRow.dataset.collapsed = String(isCollapsed);
      headerRow.draggable = true;

      const toggleBtn = el("button", "folder-toggle");
      toggleBtn.dataset.folderToggle = folder.id;
      toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
      toggleBtn.title = `${folder.name}（${childTabs.length} 个标签）`;

      const chev = createIcon("chevron");
      chev.classList.add("folder-chevron");
      const fIcon = createIcon(isCollapsed ? "folder" : "folderOpen");
      fIcon.classList.add("folder-icon");
      toggleBtn.append(chev, fIcon, el("span", "folder-name", folder.name), el("span", "folder-count", childTabs.length));

      const actions = el("div", "row-actions");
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

      actions.append(editBtn, moreBtn);
      headerRow.append(toggleBtn, actions);
      block.append(headerRow);

      if (!isCollapsed) {
        const childrenWrap = el("div", "folder-children");
        childrenWrap.dataset.folderDrop = folder.id;
        if (!childTabs.length) {
          const emptyDrop = el("div", "folder-empty", "拖入标签以固定到此文件夹");
          emptyDrop.dataset.folderDrop = folder.id;
          childrenWrap.append(emptyDrop);
        } else {
          for (const tab of childTabs) {
            childrenWrap.append(this.createTabRow(tab, false));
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

      const archived = this.view === "archive";
      const all = archived ? this.model.archives : this.model.tabs;
      this.entries = new Map(all.map(entry => [String(entry.id), entry]));
      this.foldersById = new Map((this.model.folders || []).map(folder => [folder.id, folder]));

      const query = this.searchInput.value.trim().toLowerCase();
      const matchesTab = entry => !query || `${entry.alias || ""} ${entry.title || ""} ${entry.url || ""}`.toLowerCase().includes(query);

      const scrollTop = this.content.scrollTop;
      const fragment = document.createDocumentFragment();

      if (archived) {
        const visible = all.filter(matchesTab);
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
        const tabsById = new Map(this.model.tabs.map(tab => [tab.id, tab]));
        const pinnedNodes = [];
        let visiblePinnedCount = 0;

        for (const node of this.model.pinnedLayout || []) {
          if (node.type === "tab") {
            const tab = tabsById.get(node.tabId);
            if (tab && matchesTab(tab)) {
              pinnedNodes.push({ type: "tab", tab });
              visiblePinnedCount++;
            }
          } else if (node.type === "folder") {
            const allChildren = (node.tabIds || []).map(id => tabsById.get(id)).filter(Boolean);
            const nameMatch = query && node.folder.name.toLowerCase().includes(query);
            const visibleChildren = (!query || nameMatch) ? allChildren : allChildren.filter(matchesTab);
            if (!query || nameMatch || visibleChildren.length) {
              pinnedNodes.push({ type: "folder", folder: node.folder, children: visibleChildren });
              visiblePinnedCount += visibleChildren.length;
            }
          }
        }

        const ordinary = this.model.tabs.filter(tab => !tab.pinned && matchesTab(tab));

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
              if (item.type === "tab") pinned.append(this.createTabRow(item.tab, false));
              else pinned.append(this.createFolderBlock(item.folder, item.children, query));
            }
          }

          const today = this.zone("today", "Today", "sun", ordinary.length);
          const clearBtn = el("button", "section-action", "Clear");
          clearBtn.dataset.clear = "";
          clearBtn.title = query ? "归档匹配的未固定网页，保留受保护标签" : "归档所有窗口的未固定网页，保留受保护标签";
          clearBtn.disabled = !ordinary.some(tab => !tab.protection);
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
        const focusEl = target.el.querySelector(".row-title, .folder-toggle");
        focusEl?.focus({ preventScroll: true });
      }
      if (this.dirty) this.refresh().catch(() => {});
    }

    openTabMenu(row, clientX, clientY, keyboard = false) {
      this.closeMenu();
      const entry = this.entries.get(row.dataset.id);
      if (!entry) return;
      this.menuTarget = { kind: "tab", id: row.dataset.id, el: row };
      this.menu.dataset.scroll = String(this.content.scrollTop);
      this.selectedId = row.dataset.id;
      row.classList.add("menu-open");

      const archived = this.view === "archive";
      this.menu.replaceChildren();

      if (archived) {
        this.appendMenuButton("restore", "back", "恢复网页");
        this.appendMenuButton("copy", "copy", "复制链接");
      } else {
        this.appendMenuButton("pin", entry.pinned ? "unpin" : "pin", entry.pinned ? "取消固定" : "固定标签", "P");
        if (webUrl(entry.url)) this.appendMenuButton("rename", "edit", "重命名", "F2");

        // Folder actions for open tabs
        this.menu.append(el("hr"));
        const folders = this.model?.folders || [];
        if (entry.folderId) {
          this.appendMenuButton("removeFromFolder", "ungroup", "移出当前文件夹");
        }
        if (folders.length) {
          this.menu.append(el("div", "menu-label", "移入文件夹"));
          for (const folder of folders) {
            if (folder.id === entry.folderId) continue;
            const btn = this.appendMenuButton("moveToFolder", "folder", folder.name);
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
      this.appendMenuButton("renameFolder", "edit", "重命名文件夹", "F2");
      this.appendMenuButton("toggleFolder", "chevron", folder.collapsed ? "展开文件夹" : "折叠文件夹");
      this.menu.append(el("hr"));
      this.appendMenuButton("dissolveFolder", "ungroup", "解散文件夹（保留标签）", "", true);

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
      const entry = this.entries.get(row.dataset.id);
      if (!entry || this.view === "archive" || !webUrl(entry.url) || this.editing) return;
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
          this.run(() => this.send("rename", { tabId: entry.id, title: input.value }));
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

    performTabAction(action, row, event, extra = {}) {
      const entry = this.entries.get(row.dataset.id);
      if (!entry) return;
      switch (action) {
        case "more": {
          const box = row.getBoundingClientRect();
          this.openTabMenu(row, box.right - 196, box.bottom + 2, event?.detail === 0);
          break;
        }
        case "rename": this.startTabRename(row); break;
        case "copy": this.run(async () => { await copyText(entry.url); return "链接已复制"; }); break;
        case "pin": this.run(() => this.send("pin", { tabId: entry.id })); break;
        case "removeFromFolder": this.run(() => this.send("removeFromFolder", { tabId: entry.id })); break;
        case "moveToFolder":
          this.run(() => this.send("moveToFolder", { tabId: entry.id, folderId: extra.folderId }));
          break;
        case "createFolderWithTab":
          this.run(async () => {
            const folder = await this.send("createFolder", { name: "新建文件夹", tabId: entry.id });
            this.pendingRenameFolderId = folder?.id || null;
            return "已创建文件夹并固定标签";
          });
          break;
        case "window": this.run(() => this.send("moveToNewWindow", { tabId: entry.id })); break;
        case "close": this.run(() => this.send("closeTab", { tabId: entry.id })); break;
        case "restore": this.run(async () => { await this.send("restore", { archiveId: entry.id }); return "已打开归档网页"; }); break;
        case "focus": this.run(() => this.send("focus", { tabId: entry.id })); break;
      }
    }

    performFolderAction(action, folderRow, event) {
      const folder = this.foldersById.get(folderRow.dataset.folderId);
      if (!folder) return;
      switch (action) {
        case "folderMore": {
          const box = folderRow.getBoundingClientRect();
          this.openFolderMenu(folderRow, box.right - 196, box.bottom + 2, event?.detail === 0);
          break;
        }
        case "renameFolder": this.startFolderRename(folderRow); break;
        case "toggleFolder": this.run(() => this.send("toggleFolder", { folderId: folder.id })); break;
        case "dissolveFolder":
          this.run(async () => {
            const res = await this.send("dissolveFolder", { folderId: folder.id });
            return res?.kept ? `已解散文件夹，保留 ${res.kept} 个固定标签` : "已删除空文件夹";
          });
          break;
      }
    }

    clearDropMark() {
      this.dropMark?.classList.remove("drag-before", "drag-after", "drop-end", "drag-into");
      this.dropMark = null;
    }

    endDrag() {
      this.clearDropMark();
      this.dragging?.el.classList.remove("dragging");
      this.dragging = null;
      if (this.dirty) this.refresh().catch(() => {});
    }

    resolveDropTarget(event) {
      if (!this.dragging) return null;
      const zone = event.target.closest("[data-zone]");
      if (!zone || zone.dataset.zone === "archive") return null;

      // Dragging a FOLDER: only allowed at top-level of Pinned zone (never nested!).
      if (this.dragging.kind === "folder") {
        if (zone.dataset.zone !== "pinned") return null;
        const folderBlock = event.target.closest(".folder-block");
        if (folderBlock) {
          const targetFolderId = folderBlock.dataset.folderId;
          if (targetFolderId === this.dragging.id) return null;
          const header = folderBlock.querySelector(".folder-row");
          const rect = folderBlock.getBoundingClientRect();
          const after = event.clientY >= rect.top + rect.height / 2;
          return {
            mark: header,
            className: after ? "drag-after" : "drag-before",
            command: "reorderFolder",
            params: { folderId: this.dragging.id, anchorKind: "folder", anchorId: targetFolderId, after }
          };
        }
        const row = event.target.closest(".row");
        if (row && !row.dataset.folderId) {
          const rect = row.getBoundingClientRect();
          const after = event.clientY >= rect.top + rect.height / 2;
          return {
            mark: row,
            className: after ? "drag-after" : "drag-before",
            command: "reorderFolder",
            params: { folderId: this.dragging.id, anchorKind: "tab", anchorId: Number(row.dataset.id), after }
          };
        }
        return {
          mark: zone,
          className: "drop-end",
          command: "reorderFolder",
          params: { folderId: this.dragging.id, anchorKind: null, anchorId: null, after: true }
        };
      }

      // Dragging a TAB
      const tabId = Number(this.dragging.id);
      const pinned = zone.dataset.zone === "pinned";

      if (pinned) {
        // Drop into empty folder drop box
        const emptyBox = event.target.closest(".folder-empty");
        if (emptyBox) {
          return {
            mark: emptyBox,
            className: "drag-into",
            command: "place",
            params: { tabId, pinned: true, folderId: emptyBox.dataset.folderDrop }
          };
        }

        // Drop onto folder header: middle 56% drops INTO folder; top/bottom 22% drops BEFORE/AFTER folder at top-level!
        const folderRow = event.target.closest(".folder-row");
        if (folderRow) {
          const folderId = folderRow.dataset.folderId;
          const rect = folderRow.getBoundingClientRect();
          const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
          if (ratio < 0.22) {
            return {
              mark: folderRow,
              className: "drag-before",
              command: "place",
              params: { tabId, pinned: true, folderId: null, anchorKind: "folder", anchorId: folderId, after: false }
            };
          }
          if (ratio > 0.78) {
            return {
              mark: folderRow,
              className: "drag-after",
              command: "place",
              params: { tabId, pinned: true, folderId: null, anchorKind: "folder", anchorId: folderId, after: true }
            };
          }
          return {
            mark: folderRow,
            className: "drag-into",
            command: "place",
            params: { tabId, pinned: true, folderId }
          };
        }

        // Drop onto a tab row (inside folder or top-level pinned)
        const row = event.target.closest(".row");
        if (row) {
          if (Number(row.dataset.id) === tabId) return null;
          const rect = row.getBoundingClientRect();
          const after = event.clientY >= rect.top + rect.height / 2;
          const targetFolderId = row.dataset.folderId || null;
          return {
            mark: row,
            className: after ? "drag-after" : "drag-before",
            command: "place",
            params: {
              tabId,
              pinned: true,
              folderId: targetFolderId,
              anchorKind: "tab",
              anchorId: Number(row.dataset.id),
              after
            }
          };
        }

        // Drop on folder children container background
        const folderWrap = event.target.closest("[data-folder-drop]");
        if (folderWrap) {
          return {
            mark: folderWrap,
            className: "drop-end",
            command: "place",
            params: { tabId, pinned: true, folderId: folderWrap.dataset.folderDrop }
          };
        }

        // Drop on Pinned section heading or empty space
        const sectionHeader = event.target.closest(".section-heading");
        if (sectionHeader) {
          const firstItem = zone.querySelector(".folder-row, .row");
          if (firstItem) {
            const isFolder = firstItem.classList.contains("folder-row");
            return {
              mark: firstItem,
              className: "drag-before",
              command: "place",
              params: {
                tabId,
                pinned: true,
                folderId: null,
                anchorKind: isFolder ? "folder" : "tab",
                anchorId: isFolder ? firstItem.dataset.folderId : Number(firstItem.dataset.id),
                after: false
              }
            };
          }
        }

        return {
          mark: zone,
          className: "drop-end",
          command: "place",
          params: { tabId, pinned: true, folderId: null, anchorId: null, after: true }
        };
      }

      // Drop in Today zone
      const row = event.target.closest(".row");
      if (row && Number(row.dataset.id) === tabId) return null;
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
      return `已导入：别名 ${res.aliases}、文件夹 ${res.folders}、归档 ${res.archives}`;
    }

    bindEvents() {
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
          if (this.busy || !this.model) return;
          const btn = event.target.closest("[data-clear]");
          btn.textContent = "归档中…";
          btn.disabled = true;
          const query = this.searchInput.value.trim().toLowerCase();
          const targets = this.model.tabs.filter(
            tab => !tab.pinned && !tab.protection && `${tab.alias} ${tab.title} ${tab.url}`.toLowerCase().includes(query)
          );
          this.run(async () => {
            const res = await this.send("clear", { entries: targets.map(({ id, url }) => ({ id, url })) });
            return `已归档 ${res.closed} 个，可从底栏恢复${res.failed ? ` · ${res.failed} 个关闭失败` : ""}`;
          });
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
        else if (!event.detail) this.performTabAction("focus", row);
        else if (event.detail === 1) this.clickTimer = setTimeout(() => this.performTabAction("focus", row), 240);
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
        else this.performTabAction(action, target.el, null, { folderId });
      });

      this.shell.addEventListener("pointerdown", event => {
        if (this.menuTarget && !this.menu.contains(event.target)) this.closeMenu();
      });

      this.content.addEventListener("scroll", () => {
        if (this.menuTarget && Number(this.menu.dataset.scroll) !== this.content.scrollTop) this.closeMenu();
      }, { passive: true });

      // Drag & Drop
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
        this.dragging = { kind: "tab", id: Number(row.dataset.id), el: row };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", `tab:${row.dataset.id}`);
        row.classList.add("dragging");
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

      // Keyboard navigation scoped to shell
      this.shell.addEventListener("keydown", event => {
        if (event.isComposing || this.editing) return;
        const key = event.key;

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
          if (this.view === "open" && (key === "F2" || key === "Enter") && webUrl(this.entries.get(focusedTab.dataset.id)?.url)) {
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
            return nextMode === "rail" ? "已切换为 48px 图标窄轨" : "已切换为 4px 隐形左缘";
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
        return "已切换为 4px 隐形左缘触发带";
      }));
      this.modeRailBtn.addEventListener("click", () => this.run(async () => {
        await this.send("settings", { drawerMode: "rail" });
        return "已切换为 48px 图标窄轨";
      }));
      this.hoverPeekBtn.addEventListener("click", () => {
        if (!this.model) return;
        this.run(() => this.send("settings", { hoverPeek: !this.model.settings.hoverPeek }));
      });
      this.pinDefaultBtn.addEventListener("click", () => {
        if (!this.model) return;
        this.run(() => this.send("settings", { drawerPinned: !this.model.settings.drawerPinned }));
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

  globalThis.TabKeeperView = TabKeeperView;
})();
