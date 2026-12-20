import { isProtectedUrl } from "./core.js";

const READ_ONLY_TYPES = new Set(["model", "export"]);
const DEV_RELOAD_STAMP_KEY = "tabKeeperDevReloadStamp";
const DEV_RELOAD_FILE = ".reload-stamp";

export function createDevReloader({
  api,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  minIntervalMs = 1500
} = {}) {
  let baseline = null;
  let lastCheckedAt = -Infinity;
  let inflight = null;

  function isUnpacked() {
    try {
      const manifest = api?.runtime?.getManifest?.();
      return Boolean(manifest) && !manifest.update_url;
    } catch {
      return false;
    }
  }

  async function readStamp() {
    if (typeof fetchImpl !== "function" || typeof api?.runtime?.getURL !== "function") return null;
    try {
      const res = await fetchImpl(api.runtime.getURL(DEV_RELOAD_FILE), { cache: "no-store" });
      if (!res?.ok) return null;
      const text = (await res.text()).trim();
      return text || null;
    } catch {
      return null;
    }
  }

  async function check(force = false) {
    if (!isUnpacked()) return false;
    const t = now();
    if (!force && t - lastCheckedAt < minIntervalMs) return false;
    if (inflight) return inflight;
    lastCheckedAt = t;

    inflight = (async () => {
      const current = await readStamp();
      if (!current) return false;

      if (baseline === null) {
        try {
          const stored = await api.storage?.session?.get?.(DEV_RELOAD_STAMP_KEY);
          if (typeof stored?.[DEV_RELOAD_STAMP_KEY] === "string" && stored[DEV_RELOAD_STAMP_KEY]) {
            baseline = stored[DEV_RELOAD_STAMP_KEY];
          }
        } catch {}
      }

      if (baseline === null) {
        baseline = current;
        try {
          await api.storage?.session?.set?.({ [DEV_RELOAD_STAMP_KEY]: current });
        } catch {}
        return false;
      }

      if (current !== baseline) {
        baseline = current;
        try {
          await api.storage?.session?.set?.({ [DEV_RELOAD_STAMP_KEY]: current });
        } catch {}
        api.runtime?.reload?.();
        return true;
      }
      return false;
    })().finally(() => {
      inflight = null;
    });

    return inflight;
  }

  return { check, isUnpacked };
}

export function createPortHub({ api, enqueue, keeper, broadcastDelayMs = 60 }) {
  const ports = new Map();
  let broadcastTimer = null;

  function hasSidepanelPort() {
    for (const meta of ports.values()) {
      if (meta.kind === "sidepanel") return true;
    }
    return false;
  }

  async function querySidepanelStatus() {
    const portOpen = hasSidepanelPort();
    if (typeof api.runtime?.getContexts !== "function") {
      return { anyOpen: portOpen, windowIds: null };
    }
    try {
      const contexts = await api.runtime.getContexts({ contextTypes: ["SIDE_PANEL"] });
      if (!Array.isArray(contexts) || contexts.length === 0) {
        return { anyOpen: portOpen, windowIds: portOpen ? null : new Set() };
      }
      const windowIds = new Set();
      let unknownWindow = false;
      for (const ctx of contexts) {
        if (typeof ctx?.windowId === "number" && ctx.windowId >= 0) {
          windowIds.add(ctx.windowId);
        } else {
          unknownWindow = true;
        }
      }
      return { anyOpen: true, windowIds: unknownWindow ? null : windowIds };
    } catch {
      return { anyOpen: portOpen, windowIds: null };
    }
  }

  function isSidepanelOpenForWindow(status, windowId) {
    if (!status.anyOpen) return false;
    if (!status.windowIds || windowId == null) return true;
    return status.windowIds.has(windowId);
  }

  function broadcastNow() {
    if (!ports.size) return Promise.resolve();
    return enqueue(async () => {
      if (!ports.size) return;
      const [baseModel, spStatus] = await Promise.all([keeper.model(), querySidepanelStatus()]);
      for (const [port, meta] of [...ports.entries()]) {
        const data = {
          ...baseModel,
          sidepanelOpen: isSidepanelOpenForWindow(spStatus, meta.windowId)
        };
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

  function formatSidePanelOpenError(error) {
    const msg = error?.message || "";
    if (/user gesture/i.test(msg)) {
      return new Error("Chrome 限制无法从当前页面直接唤起原生侧栏，请点击浏览器右上角「侧边栏」图标或在空白新标签页按 ⌥S 打开。");
    }
    return error instanceof Error ? error : new Error(msg || "打开原生侧栏失败，请重试。");
  }

  function openSidePanelImmediate(sender) {
    const windowId = sender?.tab?.windowId;
    if (windowId != null) {
      // Must call sidePanel.open() synchronously inside the message listener to preserve Chrome user gesture.
      try {
        return Promise.resolve(api.sidePanel.open({ windowId })).then(
          () => ({ opened: true }),
          error => { throw formatSidePanelOpenError(error); }
        );
      } catch (error) {
        return Promise.reject(formatSidePanelOpenError(error));
      }
    }
    return api.windows.getLastFocused().then(win =>
      api.sidePanel.open({ windowId: win.id }).then(
        () => ({ opened: true }),
        error => { throw formatSidePanelOpenError(error); }
      )
    );
  }

  async function handleAction(message, sender) {
    if (message.type === "openSidePanel") {
      return openSidePanelImmediate(sender);
    }
    const data = await keeper.handle(message, sender);
    if (!READ_ONLY_TYPES.has(message.type)) scheduleBroadcast();
    if (message.type === "model" && data && typeof data === "object") {
      const spStatus = await querySidepanelStatus();
      return {
        ...data,
        sidepanelOpen: isSidepanelOpenForWindow(spStatus, sender?.tab?.windowId ?? null)
      };
    }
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
    const windowId = port.sender?.tab?.windowId ?? null;
    ports.set(port, { kind, tabId, windowId });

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
      const [baseModel, spStatus] = await Promise.all([keeper.model(), querySidepanelStatus()]);
      const data = {
        ...baseModel,
        sidepanelOpen: isSidepanelOpenForWindow(spStatus, windowId)
      };
      try { port.postMessage({ type: "state", data }); } catch {}
    }).catch(() => {});
    if (kind === "sidepanel") scheduleBroadcast();

    return true;
  }

  return {
    ports,
    attachPort,
    handleAction,
    openSidePanelImmediate,
    toggleSurfaceForTab,
    scheduleBroadcast,
    broadcastNow
  };
}
