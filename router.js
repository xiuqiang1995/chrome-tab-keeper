import { isProtectedUrl } from "./core.js";

const READ_ONLY_TYPES = new Set(["model", "export"]);

export function createPortHub({ api, enqueue, keeper, broadcastDelayMs = 60 }) {
  const ports = new Map();
  let broadcastTimer = null;

  function hasSidepanelPort() {
    for (const meta of ports.values()) {
      if (meta.kind === "sidepanel") return true;
    }
    return false;
  }

  function broadcastNow() {
    if (!ports.size) return Promise.resolve();
    return enqueue(async () => {
      if (!ports.size) return;
      const data = { ...(await keeper.model()), sidepanelOpen: hasSidepanelPort() };
      for (const port of [...ports.keys()]) {
        try {
          port.postMessage({ type: "state", data });
        } catch {
          ports.delete(port);
        }
      }
    }).catch(() => {});
  }

  function scheduleBroadcast() {
    if (!ports.size) return;
    if (broadcastDelayMs <= 0) {
      broadcastNow();
      return;
    }
    clearTimeout(broadcastTimer);
    broadcastTimer = setTimeout(() => { broadcastNow(); }, broadcastDelayMs);
  }

  function findContentPort(tabId) {
    for (const [port, meta] of ports.entries()) {
      if (meta.kind === "content" && meta.tabId === tabId) return port;
    }
    return null;
  }

  function toggleSurfaceForTab(tab) {
    if (!tab) return "noop";
    if (isProtectedUrl(tab.url)) {
      api.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      return "sidepanel";
    }
    const contentPort = findContentPort(tab.id);
    if (contentPort) {
      try {
        contentPort.postMessage({ type: "toggle-drawer" });
        return "drawer";
      } catch {
        ports.delete(contentPort);
      }
    }
    api.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    return "sidepanel-fallback";
  }

  async function handleAction(message, sender) {
    if (message.type === "openSidePanel") {
      const windowId = sender?.tab?.windowId ?? (await api.windows.getLastFocused()).id;
      await api.sidePanel.open({ windowId });
      return { opened: true };
    }
    const data = await keeper.handle(message, sender);
    if (!READ_ONLY_TYPES.has(message.type)) scheduleBroadcast();
    return data;
  }

  function attachPort(port) {
    if (port.name !== "tab-keeper-ui") return false;
    if (port.sender?.id !== api.runtime.id || port.sender?.tab?.incognito) {
      port.disconnect();
      return false;
    }
    const kind = port.sender?.tab ? "content" : "sidepanel";
    const tabId = port.sender?.tab?.id ?? null;
    ports.set(port, { kind, tabId });

    port.onDisconnect.addListener(() => {
      const removed = ports.get(port);
      ports.delete(port);
      if (removed?.kind === "sidepanel") scheduleBroadcast();
    });

    port.onMessage.addListener(msg => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "ping") {
        try { port.postMessage({ type: "pong" }); } catch {}
        return;
      }
      const { requestId, ...payload } = msg;
      enqueue(() => handleAction(payload, port.sender)).then(
        data => {
          try { port.postMessage({ type: "response", requestId, ok: true, data }); } catch {}
        },
        error => {
          try {
            port.postMessage({
              type: "response",
              requestId,
              ok: false,
              error: error.message || "操作失败，请稍后重试。"
            });
          } catch {}
        }
      );
    });

    enqueue(async () => {
      const data = { ...(await keeper.model()), sidepanelOpen: hasSidepanelPort() };
      try { port.postMessage({ type: "state", data }); } catch {}
    }).catch(() => {});
    if (kind === "sidepanel") scheduleBroadcast();

    return true;
  }

  return {
    ports,
    attachPort,
    handleAction,
    toggleSurfaceForTab,
    scheduleBroadcast,
    broadcastNow
  };
}
