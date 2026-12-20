(() => {
  const { PANEL_CSS } = globalThis.TabKeeperStyles;
  const TabKeeperView = globalThis.TabKeeperView;

  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  document.head.append(style);

  class SidePanelTransport {
    constructor({ onState }) {
      this.onState = onState;
      this.port = null;
      this.pending = new Map();
      this.reqId = 0;
      this.reconnectTimer = null;
      this.connect();
    }

    connect() {
      if (this.port) return;
      try {
        const port = chrome.runtime.connect({ name: "tab-keeper-ui" });
        this.port = port;
        port.onMessage.addListener(msg => {
          if (!msg || typeof msg !== "object") return;
          if (msg.type === "state") {
            this.onState?.(msg.data);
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
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.connect(), 150);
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
        } catch {}
      }
      const res = await chrome.runtime.sendMessage({ type, ...params });
      if (!res?.ok) throw new Error(res?.error || "请重新打开 Tab Keeper 侧栏。");
      this.connect();
      return res.data;
    }
  }

  const transport = new SidePanelTransport({
    onState: data => view.applyModel(data)
  });

  const view = new TabKeeperView({
    container: document.getElementById("app"),
    surface: "sidepanel",
    transport
  });

  // Global Cmd+K / Ctrl+K inside native Side Panel
  window.addEventListener("keydown", event => {
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      (event.code === "KeyK" || event.key.toLowerCase() === "k")
    ) {
      event.preventDefault();
      event.stopPropagation();
      view.togglePalette();
    }
  }, true);

  function readLayout() {
    chrome.sidePanel?.getLayout?.().then(layout => {
      view.setSide(layout?.side || "left");
    }).catch(() => {});
  }

  window.addEventListener("focus", readLayout);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      readLayout();
      transport.connect();
      view.refresh().catch(() => {});
    }
  });
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes.tabKeeperState) view.refresh().catch(() => {});
  });

  readLayout();
  view.refresh().catch(error => view.notify(error.message || "初始化失败。", true));
})();
