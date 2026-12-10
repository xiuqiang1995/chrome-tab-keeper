(() => {
  if (globalThis.__tabKeeperDrawerMounted) return;
  globalThis.__tabKeeperDrawerMounted = true;

  const HOVER_PEEK_DELAY = 120;
  const LEAVE_CLOSE_DELAY = 220;
  const { createIcon } = globalThis.TabKeeperIcons;
  const { PANEL_CSS, DRAWER_HOST_CSS } = globalThis.TabKeeperStyles;
  const TabKeeperView = globalThis.TabKeeperView;

  // Port transport with auto-reconnect + sendMessage fallback (never touches storage.local directly)
  class PortTransport {
    constructor({ onState, onToggleDrawer }) {
      this.onState = onState;
      this.onToggleDrawer = onToggleDrawer;
      this.port = null;
      this.pending = new Map();
      this.reqId = 0;
      this.reconnectTimer = null;
      this.disposed = false;
      this.connect();
    }

    connect() {
      if (this.disposed || this.port) return;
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
          if (!this.disposed) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => this.connect(), 800);
          }
        });
      } catch {
        this.port = null;
      }
    }

    async send(type, params = {}) {
      if (this.port) {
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
      const res = await chrome.runtime.sendMessage({ type, ...params });
      if (!res?.ok) throw new Error(res?.error || "请刷新页面或重试。");
      this.connect();
      return res.data;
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
    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = `${PANEL_CSS}\n${DRAWER_HOST_CSS}`;
    shadow.append(style);

    // 4px invisible left-edge trigger strip
    const edgeTrigger = document.createElement("div");
    edgeTrigger.className = "tk-edge-trigger";
    edgeTrigger.setAttribute("aria-label", "呼出独页标签抽屉");

    // 48px icon rail
    const rail = document.createElement("aside");
    rail.className = "tk-rail";
    rail.setAttribute("aria-label", "独页图标窄轨");
    rail.hidden = true;

    const railExpandBtn = document.createElement("button");
    railExpandBtn.className = "tk-rail-btn";
    railExpandBtn.title = "展开抽屉（⌥S / Alt+S）";
    railExpandBtn.setAttribute("aria-label", "展开抽屉");
    railExpandBtn.append(createIcon("side"));

    const railSearchBtn = document.createElement("button");
    railSearchBtn.className = "tk-rail-btn";
    railSearchBtn.title = "搜索标签（/）";
    railSearchBtn.setAttribute("aria-label", "搜索标签");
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
    railModeBtn.title = "切回 4px 隐形左缘";
    railModeBtn.setAttribute("aria-label", "切回 4px 隐形左缘");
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

    // Overlay drawer container (Zero page reflow)
    const overlay = document.createElement("div");
    overlay.className = "tk-drawer-overlay";
    overlay.dataset.open = "false";

    shadow.append(edgeTrigger, rail, overlay);

    let drawerOpen = false;
    let drawerPinned = false;
    let drawerMode = "edge";
    let hoverPeek = true;
    let peekTimer = null;
    let leaveTimer = null;
    let currentModel = null;

    function syncVisualState() {
      const open = drawerPinned || drawerOpen;
      overlay.dataset.open = String(open);
      host.dataset.open = String(open);
      host.dataset.mode = drawerMode;
      host.dataset.pinned = String(drawerPinned);

      if (drawerMode === "rail") {
        edgeTrigger.hidden = true;
        rail.hidden = false;
        rail.dataset.hidden = String(open);
      } else {
        rail.hidden = true;
        edgeTrigger.hidden = open;
      }
    }

    function openDrawer() {
      clearTimeout(peekTimer);
      clearTimeout(leaveTimer);
      edgeTrigger.dataset.peeking = "false";
      drawerOpen = true;
      syncVisualState();
    }

    function closeDrawer(forceUnpin = false) {
      clearTimeout(peekTimer);
      clearTimeout(leaveTimer);
      edgeTrigger.dataset.peeking = "false";
      if (forceUnpin && drawerPinned) {
        drawerPinned = false;
        transport.send("settings", { drawerPinned: false }).catch(() => {});
      }
      drawerOpen = false;
      syncVisualState();
    }

    function toggleDrawer() {
      if (drawerPinned || drawerOpen) {
        closeDrawer(true);
      } else {
        openDrawer();
        setTimeout(() => view.shell.focus?.({ preventScroll: true }), 40);
      }
    }

    function renderRail(model) {
      if (!model) return;
      const tabsById = new Map(model.tabs.map(t => [t.id, t]));
      const frag = document.createDocumentFragment();

      const makeFaviconButton = (tab) => {
        const btn = document.createElement("button");
        btn.className = "tk-rail-btn";
        if (tab.active) btn.classList.add("active");
        btn.title = `${tab.alias || tab.title || tab.url}`;
        btn.setAttribute("aria-label", btn.title);
        if (/^(https?:\/\/|data:image\/)/i.test(tab.favIconUrl || "")) {
          const img = document.createElement("img");
          img.alt = "";
          img.referrerPolicy = "no-referrer";
          img.src = tab.favIconUrl;
          img.addEventListener("error", () => {
            img.remove();
            btn.append(createIcon("page"));
          }, { once: true });
          btn.append(img);
        } else {
          btn.append(createIcon("page"));
        }
        btn.addEventListener("click", () => {
          transport.send("focus", { tabId: tab.id }).catch(() => {});
        });
        return btn;
      };

      let hasPinned = false;
      for (const node of model.pinnedLayout || []) {
        if (node.type === "folder") {
          hasPinned = true;
          const btn = document.createElement("button");
          btn.className = "tk-rail-btn folder";
          btn.title = `${node.folder.name}（${node.tabIds.length} 个标签）`;
          btn.setAttribute("aria-label", btn.title);
          btn.append(createIcon("folder"));
          if (node.tabIds.length) {
            const badge = document.createElement("span");
            badge.className = "tk-rail-badge";
            badge.textContent = String(node.tabIds.length);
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
          const tab = tabsById.get(node.tabId);
          if (tab) {
            hasPinned = true;
            frag.append(makeFaviconButton(tab));
          }
        }
      }

      const todayTabs = model.tabs.filter(t => !t.pinned);
      if (hasPinned && todayTabs.length) {
        const sep = document.createElement("div");
        sep.className = "tk-rail-sep";
        frag.append(sep);
      }

      for (const tab of todayTabs.slice(0, 16)) {
        frag.append(makeFaviconButton(tab));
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
      onToggleDrawer: () => toggleDrawer()
    });

    const view = new TabKeeperView({
      container: overlay,
      surface: "drawer",
      transport,
      onRequestCollapse: () => closeDrawer(true),
      onStateChange: data => {
        currentModel = data;
        const settings = data.settings || {};
        drawerMode = settings.drawerMode === "rail" ? "rail" : "edge";
        drawerPinned = Boolean(settings.drawerPinned);
        hoverPeek = settings.hoverPeek !== false;
        const width = Number(settings.drawerWidth) || 300;
        overlay.style.setProperty("--tk-width", `${width}px`);
        renderRail(data);
        syncVisualState();
      }
    });

    // 120ms anti-accidental-trigger Hover Peek on 4px edge strip
    edgeTrigger.addEventListener("pointerenter", () => {
      if (!hoverPeek || drawerMode !== "edge" || drawerPinned || drawerOpen) return;
      clearTimeout(leaveTimer);
      clearTimeout(peekTimer);
      edgeTrigger.dataset.peeking = "true";
      peekTimer = setTimeout(() => {
        edgeTrigger.dataset.peeking = "false";
        openDrawer();
      }, HOVER_PEEK_DELAY);
    });

    edgeTrigger.addEventListener("pointerleave", () => {
      clearTimeout(peekTimer);
      edgeTrigger.dataset.peeking = "false";
    });

    edgeTrigger.addEventListener("click", () => {
      openDrawer();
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
      if (!drawerOpen || drawerPinned) return;
      const path = event.composedPath();
      if (!path.includes(host)) {
        closeDrawer(false);
      }
    }, true);

    // Rail buttons
    railExpandBtn.addEventListener("click", () => openDrawer());
    railSearchBtn.addEventListener("click", () => {
      openDrawer();
      setTimeout(() => view.focusSearch(), 60);
    });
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

    // Local Alt+S / Option+S shortcut (code === "KeyS" handles macOS Option+S producing "ß")
    window.addEventListener("keydown", event => {
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.code === "KeyS" || event.key.toLowerCase() === "s")
      ) {
        const insideDrawer = event.composedPath().includes(host);
        if (!insideDrawer && isEditableElement(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        toggleDrawer();
      }
    }, true);

    // Reconnect on tab return to visible
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        transport.connect();
        if (currentModel) view.refresh().catch(() => {});
      }
    });

    document.documentElement.append(host);
    syncVisualState();
    view.refresh().catch(() => {});
  }

  if (document.documentElement) mountDrawer();
  else window.addEventListener("DOMContentLoaded", mountDrawer, { once: true });
})();
