(() => {
  if (globalThis.__tabKeeperDrawerMounted) return;
  globalThis.__tabKeeperDrawerMounted = true;

  const HOVER_PEEK_DELAY = 120;
  const LEAVE_CLOSE_DELAY = 220;
  const EDGE_HIT_WIDTH = 14;
  const { createIcon } = globalThis.TabKeeperIcons;
  const { PANEL_CSS, DRAWER_HOST_CSS } = globalThis.TabKeeperStyles;
  const TabKeeperView = globalThis.TabKeeperView;

  // Port transport with auto-reconnect + sendMessage fallback (never touches storage.local directly)
  class PortTransport {
    constructor({ onState, onToggleDrawer, onInvalidated }) {
      this.onState = onState;
      this.onToggleDrawer = onToggleDrawer;
      this.onInvalidated = onInvalidated;
      this.port = null;
      this.pending = new Map();
      this.reqId = 0;
      this.reconnectTimer = null;
      this.disposed = false;
      this.connect();
    }

    isContextInvalidated() {
      try {
        return !chrome?.runtime?.id;
      } catch {
        return true;
      }
    }

    dispose() {
      this.disposed = true;
      clearTimeout(this.reconnectTimer);
      try { this.port?.disconnect(); } catch {}
      this.port = null;
      this.pending.clear();
    }

    connect() {
      if (this.disposed || this.port) return;
      if (this.isContextInvalidated()) {
        this.dispose();
        this.onInvalidated?.();
        return;
      }
      try {
        const port = chrome.runtime.connect({ name: "tab-keeper-ui" });
        this.port = port;
        port.onMessage.addListener(msg => {
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "state") {
            this.onState?.(msg.data);
          } else if (msg.type === "toggle-drawer") {
            this.onToggleDrawer?.();
          } else if (msg.type === "response" && msg.requestId != null) {
            const waiter = this.pending.get(msg.requestId);
            if (!waiter) return;
            this.pending.delete(msg.requestId);
            if (msg.ok) waiter.resolve(msg.data);
            else waiter.reject(new Error(msg.error || "操作失败，请稍后重试。"));
          }
        });
        port.onDisconnect.addListener(() => {
          this.port = null;
          for (const waiter of this.pending.values()) {
            waiter.reject(new Error("连接已重置，正在重连…"));
          }
          this.pending.clear();
          if (this.isContextInvalidated()) {
            this.dispose();
            this.onInvalidated?.();
            return;
          }
          if (!this.disposed) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => this.connect(), 800);
          }
        });
      } catch {
        this.port = null;
        if (this.isContextInvalidated()) {
          this.dispose();
          this.onInvalidated?.();
        }
      }
    }

    async send(type, params = {}) {
      if (this.isContextInvalidated()) {
        this.dispose();
        this.onInvalidated?.();
        throw new Error("扩展已更新，请刷新页面。");
      }
      // sidePanel.open() requires Chrome's user gesture propagation, which only works
      // over direct runtime.sendMessage (not Port.postMessage).
      if (this.port && type !== "openSidePanel") {
        try {
          return await new Promise((resolve, reject) => {
            const requestId = ++this.reqId;
            this.pending.set(requestId, { resolve, reject });
            this.port.postMessage({ requestId, type, ...params });
          });
        } catch {
          // Fall through to one-shot sendMessage when SW wakes up
        }
      }
      try {
        const res = await chrome.runtime.sendMessage({ type, ...params });
        if (!res?.ok) throw new Error(res?.error || "请刷新页面或重试。");
        this.connect();
        return res.data;
      } catch (error) {
        if (this.isContextInvalidated()) {
          this.dispose();
          this.onInvalidated?.();
        }
        throw error;
      }
    }
  }

  function isEditableElement(target) {
    if (!target || !(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return target.isContentEditable;
  }

  function mountDrawer() {
    if (!document.documentElement) return;
    const host = document.createElement("tab-keeper-drawer");
    host.dataset.mode = "edge";
    host.dataset.open = "false";
    host.dataset.pinned = "false";
    host.dataset.palette = "false";
    host.dataset.peeking = "false";
    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = `${PANEL_CSS}\n${DRAWER_HOST_CSS}`;
    shadow.append(style);

    // 14px invisible hover zone + 4px visual indicator pill (zero click blocking on host page!)
    const edgeTrigger = document.createElement("div");
    edgeTrigger.className = "tk-edge-trigger";
    edgeTrigger.setAttribute("aria-label", "呼出 Tab Keeper 标签抽屉");
    const edgePill = document.createElement("div");
    edgePill.className = "tk-edge-pill";
    edgePill.title = "悬停或点击呼出 Tab Keeper 抽屉（⌥S / Alt+S）";
    edgeTrigger.append(edgePill);

    // 48px icon rail
    const rail = document.createElement("aside");
    rail.className = "tk-rail";
    rail.setAttribute("aria-label", "Tab Keeper 图标窄轨");
    rail.hidden = true;

    const railExpandBtn = document.createElement("button");
    railExpandBtn.className = "tk-rail-btn";
    railExpandBtn.title = "展开抽屉（⌥S / Alt+S）";
    railExpandBtn.setAttribute("aria-label", "展开抽屉");
    railExpandBtn.append(createIcon("side"));

    const railSearchBtn = document.createElement("button");
    railSearchBtn.className = "tk-rail-btn";
    railSearchBtn.title = "快捷命令条（⌘K / Ctrl+K）";
    railSearchBtn.setAttribute("aria-label", "快捷命令条");
    railSearchBtn.append(createIcon("search"));

    const railNewTabBtn = document.createElement("button");
    railNewTabBtn.className = "tk-rail-btn";
    railNewTabBtn.title = "新建标签";
    railNewTabBtn.setAttribute("aria-label", "新建标签");
    railNewTabBtn.append(createIcon("plus"));

    const railList = document.createElement("div");
    railList.className = "tk-rail-list";

    const railArchiveBtn = document.createElement("button");
    railArchiveBtn.className = "tk-rail-btn";
    railArchiveBtn.title = "查看归档";
    railArchiveBtn.setAttribute("aria-label", "查看归档");
    railArchiveBtn.append(createIcon("archive"));
    const railArchiveBadge = document.createElement("span");
    railArchiveBadge.className = "tk-rail-badge";
    railArchiveBadge.hidden = true;
    railArchiveBtn.append(railArchiveBadge);

    const railModeBtn = document.createElement("button");
    railModeBtn.className = "tk-rail-btn";
    railModeBtn.title = "改为收起后隐藏到左边";
    railModeBtn.setAttribute("aria-label", "改为收起后隐藏到左边");
    railModeBtn.append(createIcon("edge"));

    const railSettingsBtn = document.createElement("button");
    railSettingsBtn.className = "tk-rail-btn";
    railSettingsBtn.title = "设置";
    railSettingsBtn.setAttribute("aria-label", "设置");
    railSettingsBtn.append(createIcon("gear"));

    rail.append(
      railExpandBtn,
      railSearchBtn,
      railNewTabBtn,
      railList,
      railArchiveBtn,
      railModeBtn,
      railSettingsBtn
    );

    // Overlay drawer container (Zero page reflow, GPU transform/opacity)
    const overlay = document.createElement("div");
    overlay.className = "tk-drawer-overlay";
    overlay.dataset.open = "false";
    overlay.dataset.floating = "true";

    shadow.append(edgeTrigger, rail, overlay);

    let drawerOpen = false;
    let drawerPinned = false;
    let drawerMode = "edge";
    let hoverPeek = true;
    let sidepanelOpen = false;
    let peekTimer = null;
    let leaveTimer = null;
    let pointerInEdgeZone = false;
    let currentModel = null;
    const lifecycle = new AbortController();

    function teardown() {
      clearTimeout(peekTimer);
      clearTimeout(leaveTimer);
      lifecycle.abort();
      host.remove();
      globalThis.__tabKeeperDrawerMounted = false;
    }

    function syncVisualState() {
      const suppressed = sidepanelOpen;
      const open = !suppressed && (drawerPinned || drawerOpen);
      overlay.dataset.open = String(open);
      overlay.dataset.floating = String(!drawerPinned);
      host.dataset.open = String(open);
      host.dataset.mode = drawerMode;
      host.dataset.pinned = String(drawerPinned);
      host.dataset.suppressed = String(suppressed);
      host.dataset.palette = String(Boolean(view?.paletteOpen));

      if (suppressed) {
        edgeTrigger.hidden = true;
        rail.hidden = true;
        rail.dataset.hidden = "true";
      } else if (drawerMode === "rail") {
        edgeTrigger.hidden = true;
        rail.hidden = false;
        rail.dataset.hidden = String(open);
      } else {
        rail.hidden = true;
        edgeTrigger.hidden = open;
      }
    }

    function cancelPeekArm() {
      clearTimeout(peekTimer);
      peekTimer = null;
      edgeTrigger.dataset.peeking = "false";
      host.dataset.peeking = "false";
    }

    function armPeekOpen() {
      if (sidepanelOpen || !hoverPeek || drawerPinned || drawerOpen || view.paletteOpen) return;
      clearTimeout(leaveTimer);
      if (peekTimer) return;
      edgeTrigger.dataset.peeking = "true";
      host.dataset.peeking = "true";
      peekTimer = setTimeout(() => {
        peekTimer = null;
        edgeTrigger.dataset.peeking = "false";
        host.dataset.peeking = "false";
        openDrawer();
      }, HOVER_PEEK_DELAY);
    }

    function openDrawer() {
      if (sidepanelOpen) return;
      cancelPeekArm();
      clearTimeout(leaveTimer);
      drawerOpen = true;
      syncVisualState();
    }

    function closeDrawer(forceUnpin = false) {
      cancelPeekArm();
      clearTimeout(leaveTimer);
      if (forceUnpin && drawerPinned) {
        drawerPinned = false;
        transport.send("settings", { drawerPinned: false }).catch(() => {});
      }
      drawerOpen = false;
      syncVisualState();
    }

    function toggleDrawer() {
      if (sidepanelOpen) {
        closeDrawer(false);
        return;
      }
      if (drawerPinned || drawerOpen) {
        closeDrawer(true);
      } else {
        openDrawer();
        setTimeout(() => view.shell.focus?.({ preventScroll: true }), 40);
      }
    }

    function renderRail(model) {
      if (!model) return;
      const frag = document.createDocumentFragment();

      const makeIconButton = ({ title, favIconUrl, active = false, sleeping = false, onClick }) => {
        const btn = document.createElement("button");
        btn.className = "tk-rail-btn";
        if (active) btn.classList.add("active");
        if (sleeping) btn.classList.add("sleeping");
        btn.title = title;
        btn.setAttribute("aria-label", title);
        if (/^(https?:\/\/|data:image\/)/i.test(favIconUrl || "")) {
          const img = document.createElement("img");
          img.alt = "";
          img.referrerPolicy = "no-referrer";
          img.src = favIconUrl;
          img.addEventListener("error", () => {
            img.remove();
            btn.append(createIcon("page"));
          }, { once: true });
          btn.append(img);
        } else {
          btn.append(createIcon("page"));
        }
        btn.addEventListener("click", onClick);
        return btn;
      };

      // Favorites at very top of 48px icon rail
      const favorites = model.favorites || [];
      if (favorites.length) {
        for (const fav of favorites) {
          frag.append(makeIconButton({
            title: `${fav.alias || fav.title || fav.pinnedUrl}${fav.loaded ? "" : "（休眠）"}`,
            favIconUrl: fav.favIconUrl,
            active: fav.active,
            sleeping: !fav.loaded,
            onClick: () => transport.send("activateFavorite", { favoriteId: fav.id }).catch(() => {})
          }));
        }
        const favSep = document.createElement("div");
        favSep.className = "tk-rail-sep";
        frag.append(favSep);
      }

      let hasPinned = false;
      for (const node of model.pinnedLayout || []) {
        if (node.type === "folder") {
          hasPinned = true;
          const totalCount = node.totalTabCount ?? (node.items || []).length;
          const btn = document.createElement("button");
          btn.className = "tk-rail-btn folder";
          btn.title = `${node.folder.name}（${totalCount} 个标签）`;
          btn.setAttribute("aria-label", btn.title);
          btn.append(createIcon("folder"));
          if (totalCount) {
            const badge = document.createElement("span");
            badge.className = "tk-rail-badge";
            badge.textContent = String(totalCount);
            btn.append(badge);
          }
          btn.addEventListener("click", () => {
            openDrawer();
            if (node.folder.collapsed) {
              transport.send("toggleFolder", { folderId: node.folder.id, collapsed: false }).catch(() => {});
            }
          });
          frag.append(btn);
        } else if (node.type === "tab") {
          hasPinned = true;
          frag.append(makeIconButton({
            title: `${node.alias || node.title || node.pinnedUrl}${node.sleeping ? "（休眠）" : ""}`,
            favIconUrl: node.favIconUrl,
            active: node.active && !node.sleeping,
            sleeping: node.sleeping,
            onClick: () => {
              if (node.sleeping) transport.send("wakePinned", { pinnedId: node.pinnedId }).catch(() => {});
              else if (node.tabId != null) transport.send("focus", { tabId: node.tabId }).catch(() => {});
            }
          }));
        }
      }

      const todayTabs = model.tabs.filter(t => !t.pinned && !t.favoriteId);
      if (hasPinned && todayTabs.length) {
        const sep = document.createElement("div");
        sep.className = "tk-rail-sep";
        frag.append(sep);
      }

      for (const tab of todayTabs.slice(0, 14)) {
        frag.append(makeIconButton({
          title: tab.alias || tab.title || tab.url,
          favIconUrl: tab.favIconUrl,
          active: tab.active,
          onClick: () => transport.send("focus", { tabId: tab.id }).catch(() => {})
        }));
      }

      railList.replaceChildren(frag);
      const count = model.archives?.length || 0;
      railArchiveBadge.hidden = count === 0;
      railArchiveBadge.textContent = count > 99 ? "99" : String(count);
    }

    const transport = new PortTransport({
      onState: data => {
        currentModel = data;
        view.applyModel(data);
      },
      onToggleDrawer: () => toggleDrawer(),
      onInvalidated: () => teardown()
    });

    const view = new TabKeeperView({
      container: overlay,
      surface: "drawer",
      transport,
      paletteContainer: shadow,
      onRequestCollapse: () => closeDrawer(true),
      onRequestExpand: () => openDrawer(),
      onOpacityPreview: opacity => {
        host.style.setProperty("--tk-bg-opacity", String(opacity / 100));
      },
      onStateChange: data => {
        currentModel = data;
        if (typeof data.sidepanelOpen === "boolean") {
          sidepanelOpen = data.sidepanelOpen;
        }
        if (sidepanelOpen) {
          drawerOpen = false;
          pointerInEdgeZone = false;
          cancelPeekArm();
          clearTimeout(leaveTimer);
        }
        const settings = data.settings || {};
        drawerMode = settings.drawerMode === "rail" ? "rail" : "edge";
        drawerPinned = Boolean(settings.drawerPinned);
        hoverPeek = settings.hoverPeek !== false;
        const width = Number(settings.drawerWidth) || 300;
        overlay.style.setProperty("--tk-width", `${width}px`);
        const opacity = Number.isFinite(Number(settings.drawerOpacity)) ? Number(settings.drawerOpacity) : 94;
        host.style.setProperty("--tk-bg-opacity", String(Math.max(30, Math.min(100, opacity)) / 100));
        renderRail(data);
        syncVisualState();
      }
    });

    // Keep host.dataset.palette in sync when Command Palette opens/closes
    const origOpenPalette = view.openPalette.bind(view);
    view.openPalette = (...args) => {
      origOpenPalette(...args);
      host.dataset.palette = "true";
    };
    const origClosePalette = view.closePalette.bind(view);
    view.closePalette = (...args) => {
      origClosePalette(...args);
      host.dataset.palette = "false";
    };

    // 14px invisible left-edge hit zone via passive pointermove (never blocks host page clicks!)
    window.addEventListener("pointermove", event => {
      if (sidepanelOpen || drawerMode !== "edge" || !hoverPeek || drawerPinned || drawerOpen || view.paletteOpen) {
        if (pointerInEdgeZone) {
          pointerInEdgeZone = false;
          cancelPeekArm();
        }
        return;
      }
      const inZone = event.clientX >= 0 && event.clientX <= EDGE_HIT_WIDTH;
      if (inZone && !pointerInEdgeZone) {
        pointerInEdgeZone = true;
        armPeekOpen();
      } else if (!inZone && pointerInEdgeZone) {
        pointerInEdgeZone = false;
        cancelPeekArm();
      }
    }, { passive: true, signal: lifecycle.signal });

    document.documentElement.addEventListener("pointerleave", event => {
      if (event.clientX > EDGE_HIT_WIDTH) {
        pointerInEdgeZone = false;
        cancelPeekArm();
      }
    }, { passive: true, signal: lifecycle.signal });

    // Direct hover/click on the 4px visual pill
    edgePill.addEventListener("pointerenter", () => {
      if (drawerMode !== "edge") return;
      pointerInEdgeZone = true;
      armPeekOpen();
    });
    edgePill.addEventListener("click", event => {
      event.stopPropagation();
      openDrawer();
    });

    // 48px rail hover peek
    rail.addEventListener("pointerenter", () => {
      if (drawerMode === "rail" && hoverPeek && !drawerPinned && !drawerOpen) {
        armPeekOpen();
      }
    });
    rail.addEventListener("pointerleave", () => {
      cancelPeekArm();
    });

    // Auto-retract when pointer leaves unpinned overlay
    overlay.addEventListener("pointerenter", () => {
      clearTimeout(leaveTimer);
    });

    overlay.addEventListener("pointerleave", () => {
      if (drawerPinned || !drawerOpen) return;
      if (view.isInteracting()) return;
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        if (!drawerPinned && drawerOpen && !view.isInteracting()) {
          closeDrawer(false);
        }
      }, LEAVE_CLOSE_DELAY);
    });

    // Clicking outside the unpinned drawer closes it immediately
    document.addEventListener("pointerdown", event => {
      if (!drawerOpen || drawerPinned || view.paletteOpen) return;
      const path = event.composedPath();
      if (!path.includes(host)) {
        closeDrawer(false);
      }
    }, { capture: true, signal: lifecycle.signal });

    // Rail buttons
    railExpandBtn.addEventListener("click", () => openDrawer());
    railSearchBtn.addEventListener("click", () => view.openPalette());
    railNewTabBtn.addEventListener("click", () => transport.send("newTab").catch(() => {}));
    railArchiveBtn.addEventListener("click", () => {
      openDrawer();
      view.toggleArchiveView(true);
    });
    railModeBtn.addEventListener("click", () => {
      transport.send("settings", { drawerMode: "edge" }).catch(() => {});
    });
    railSettingsBtn.addEventListener("click", () => {
      openDrawer();
      view.openSettings();
    });

    // Global in-page shortcuts:
    // 1. Alt+S / Option+S toggles left drawer
    // 2. Cmd+K / Ctrl+K opens centered Command Palette
    window.addEventListener("keydown", event => {
      const insideDrawer = event.composedPath().includes(host);

      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.code === "KeyK" || event.key.toLowerCase() === "k")
      ) {
        if (!insideDrawer && isEditableElement(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        view.togglePalette();
        return;
      }

      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.code === "KeyS" || event.key.toLowerCase() === "s")
      ) {
        if (!insideDrawer && isEditableElement(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        toggleDrawer();
      }
    }, { capture: true, signal: lifecycle.signal });

    // Reconnect on tab return to visible
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        transport.connect();
        if (currentModel) view.refresh().catch(() => {});
      }
    }, { signal: lifecycle.signal });

    document.documentElement.append(host);
    syncVisualState();
    view.refresh().catch(() => {});
  }

  if (document.documentElement) mountDrawer();
  else window.addEventListener("DOMContentLoaded", mountDrawer, { once: true });
})();
