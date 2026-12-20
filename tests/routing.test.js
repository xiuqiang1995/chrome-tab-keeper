import test from "node:test";
import assert from "node:assert/strict";
import { Keeper } from "../engine.js";
import { createDevReloader, createPortHub } from "../router.js";

function makePort({ name = "tab-keeper-ui", id = "ext-self", tab = null } = {}) {
  const messages = [];
  const listeners = { message: [], disconnect: [] };
  let disconnected = false;
  return {
    name,
    sender: { id, tab },
    messages,
    isDisconnected: () => disconnected,
    postMessage: msg => messages.push(structuredClone(msg)),
    disconnect: () => {
      disconnected = true;
      for (const fn of listeners.disconnect) fn();
    },
    onMessage: { addListener: fn => listeners.message.push(fn) },
    onDisconnect: { addListener: fn => listeners.disconnect.push(fn) },
    emitMessage: msg => { for (const fn of listeners.message) fn(msg); }
  };
}

function makeEnv() {
  const tabs = new Map([
    [1, { id: 1, index: 0, windowId: 1, url: "https://example.test/app", title: "App", pinned: false, active: true, status: "complete", lastAccessed: 1900000000000 }],
    [2, { id: 2, index: 1, windowId: 1, url: "chrome://extensions", title: "扩展程序", pinned: false, active: false, status: "complete", lastAccessed: 1900000000000 }]
  ]);
  const local = {};
  const session = {};
  const sidePanelOpens = [];
  const area = (data) => ({
    get: async key => ({ [key]: structuredClone(data[key]) }),
    set: async value => Object.assign(data, structuredClone(value)),
    setAccessLevel: async () => {}
  });
  const api = {
    runtime: { id: "ext-self" },
    storage: { local: area(local), session: area(session) },
    tabs: {
      query: async () => [...tabs.values()].map(t => structuredClone(t)),
      get: async id => {
        if (!tabs.has(id)) throw new Error("No tab with id");
        return structuredClone(tabs.get(id));
      },
      update: async (id, patch) => {
        Object.assign(tabs.get(id), patch);
        return structuredClone(tabs.get(id));
      },
      move: async () => {},
      remove: async id => tabs.delete(id),
      create: async opts => {
        const tab = { id: 99, index: tabs.size, windowId: 1, url: opts.url || "about:blank", title: "New", pinned: false, active: true, status: "complete" };
        tabs.set(tab.id, tab);
        return structuredClone(tab);
      }
    },
    alarms: { get: async () => ({ name: "tab-keeper-sweep" }), create: async () => {} },
    commands: { getAll: async () => [{ name: "toggle-drawer", shortcut: "⌥S" }] },
    sidePanel: {
      setPanelBehavior: async () => {},
      open: async opts => { sidePanelOpens.push(opts); }
    },
    windows: { update: async () => {}, getLastFocused: async () => ({ id: 1 }) }
  };

  let seq = 0;
  const keeper = new Keeper(api, { now: () => 1900000000000, uuid: () => `u-${++seq}` });
  let chain = Promise.resolve();
  let ready = false;
  const enqueue = op => {
    const p = chain.then(async () => {
      if (!ready) { await keeper.init(); ready = true; }
      return op();
    });
    chain = p.catch(() => {});
    return p;
  };
  const hub = createPortHub({ api, enqueue, keeper, broadcastDelayMs: 0 });
  return { api, tabs, keeper, hub, sidePanelOpens, enqueue };
}

test("Route C 双模路由与 Port 实时广播：普通页切换抽屉、受保护页回退原生侧栏、双方实时同步", async () => {
  const env = makeEnv();
  const contentPort = makePort({ tab: { id: 1, windowId: 1, incognito: false } });
  const sidePanelPort = makePort({ tab: null });
  const foreignPort = makePort({ id: "other-ext" });
  const incognitoPort = makePort({ tab: { id: 88, windowId: 2, incognito: true } });

  assert.equal(env.hub.attachPort(foreignPort), false);
  assert.equal(foreignPort.isDisconnected(), true);
  assert.equal(env.hub.attachPort(incognitoPort), false);
  assert.equal(incognitoPort.isDisconnected(), true);

  assert.equal(env.hub.attachPort(contentPort), true);
  assert.equal(env.hub.attachPort(sidePanelPort), true);
  await env.enqueue(async () => {});

  // Both ports received initial live model snapshot
  assert.equal(contentPort.messages[0].type, "state");
  assert.equal(sidePanelPort.messages[0].type, "state");

  // Regular page with connected content port -> toggles Shadow DOM drawer
  assert.equal(env.hub.toggleSurfaceForTab(env.tabs.get(1)), "drawer");
  assert.equal(contentPort.messages.at(-1).type, "toggle-drawer");
  assert.equal(env.sidePanelOpens.length, 0);

  // Protected page (chrome://extensions) -> auto-fallback to native Side Panel
  assert.equal(env.hub.toggleSurfaceForTab(env.tabs.get(2)), "sidepanel");
  assert.deepEqual(env.sidePanelOpens[0], { windowId: 1 });

  // Content port creates folder & pins tab 1 -> BOTH content port and native Side Panel receive real-time state update!
  contentPort.emitMessage({ requestId: 7, type: "createFolder", name: "同步验证", tabId: 1 });
  await new Promise(r => setTimeout(r, 20));
  const rpcReply = contentPort.messages.find(m => m.type === "response" && m.requestId === 7);
  assert.equal(rpcReply.ok, true);
  assert.equal(rpcReply.data.name, "同步验证");

  const latestSidePanelState = sidePanelPort.messages.filter(m => m.type === "state").at(-1);
  assert.equal(latestSidePanelState.data.folders.length, 1);
  assert.equal(latestSidePanelState.data.folders[0].name, "同步验证");
  assert.equal(latestSidePanelState.data.settings.drawerMode, "edge");

  // Unscripted regular page (no content port attached) -> gracefully falls back to native Side Panel
  contentPort.disconnect();
  assert.equal(env.hub.toggleSurfaceForTab(env.tabs.get(1)), "sidepanel-fallback");
  assert.equal(env.sidePanelOpens.length, 2);
});

test("1.4.1 双模 Port 同步：Favorites / Pinned 休眠 / Clear+Undo 在抽屉与原生侧栏实时一致", async () => {
  const env = makeEnv();
  env.tabs.set(3, { id: 3, index: 2, windowId: 1, url: "https://example.test/today", title: "Today Page", pinned: false, active: false, status: "complete", lastAccessed: 1900000000000 });
  const contentPort = makePort({ tab: { id: 1, windowId: 1, incognito: false } });
  const sidePanelPort = makePort({ tab: null });
  env.hub.attachPort(contentPort);
  env.hub.attachPort(sidePanelPort);
  await env.enqueue(async () => {});

  // Add tab 1 to Favorites from content drawer -> Side Panel sees it immediately
  contentPort.emitMessage({ requestId: 11, type: "addFavorite", tabId: 1 });
  await new Promise(r => setTimeout(r, 20));
  let spState = sidePanelPort.messages.filter(m => m.type === "state").at(-1).data;
  assert.equal(spState.favorites.length, 1);
  assert.equal(spState.favorites[0].loaded, true);

  // Clear Today from Side Panel -> Drawer receives undoClear state immediately!
  sidePanelPort.emitMessage({ requestId: 12, type: "clearToday", windowId: 1 });
  await new Promise(r => setTimeout(r, 20));
  let drawerState = contentPort.messages.filter(m => m.type === "state").at(-1).data;
  assert.equal(drawerState.undoClear.count, 1);

  // Undo Clear from content drawer -> Side Panel receives restored tab & cleared undo state!
  contentPort.emitMessage({ requestId: 13, type: "undoClear", batchId: drawerState.undoClear.id });
  await new Promise(r => setTimeout(r, 20));
  spState = sidePanelPort.messages.filter(m => m.type === "state").at(-1).data;
  assert.equal(spState.undoClear, null);
  assert.equal(spState.tabs.some(t => t.url === "https://example.test/today"), true);
});

test("原生侧栏与网页浮层抽屉互斥广播：侧栏开启时 sidepanelOpen=true，关闭后立即恢复 false", async () => {
  const env = makeEnv();
  const contentPort = makePort({ tab: { id: 1, windowId: 1, incognito: false } });
  const sidePanelPort = makePort({ tab: null });

  env.hub.attachPort(contentPort);
  await env.enqueue(async () => {});
  assert.equal(contentPort.messages.filter(m => m.type === "state").at(-1).data.sidepanelOpen, false);

  env.hub.attachPort(sidePanelPort);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(contentPort.messages.filter(m => m.type === "state").at(-1).data.sidepanelOpen, true);

  sidePanelPort.disconnect();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(contentPort.messages.filter(m => m.type === "state").at(-1).data.sidepanelOpen, false);
});

test("model 主动拉取（view.refresh）也保留 sidepanelOpen 状态，且支持 getContexts 按窗口精确抑制", async () => {
  const env = makeEnv();
  const contentWin1 = makePort({ tab: { id: 1, windowId: 1, incognito: false } });
  const contentWin2 = makePort({ tab: { id: 2, windowId: 2, incognito: false } });
  const sidePanelPort = makePort({ tab: null });

  env.hub.attachPort(contentWin1);
  env.hub.attachPort(sidePanelPort);
  await new Promise(r => setTimeout(r, 20));

  // Direct model RPC via port must preserve sidepanelOpen=true (prevents view.refresh() clobbering)
  contentWin1.emitMessage({ requestId: 21, type: "model" });
  await new Promise(r => setTimeout(r, 20));
  const modelReply = contentWin1.messages.find(m => m.type === "response" && m.requestId === 21);
  assert.equal(modelReply.ok, true);
  assert.equal(modelReply.data.sidepanelOpen, true);

  // Direct handleAction (sendMessage fallback) also includes sidepanelOpen
  const directModel = await env.enqueue(() =>
    env.hub.handleAction({ type: "model" }, { tab: { id: 1, windowId: 1 } })
  );
  assert.equal(directModel.sidepanelOpen, true);

  // SW cold-start: no sidepanel port connected yet, but runtime.getContexts reports SIDE_PANEL in window 1 only
  sidePanelPort.disconnect();
  env.api.runtime.getContexts = async () => [{ contextType: "SIDE_PANEL", windowId: 1 }];
  env.hub.attachPort(contentWin2);
  await new Promise(r => setTimeout(r, 20));

  const win1Model = await env.enqueue(() =>
    env.hub.handleAction({ type: "model" }, { tab: { id: 1, windowId: 1 } })
  );
  const win2Model = await env.enqueue(() =>
    env.hub.handleAction({ type: "model" }, { tab: { id: 2, windowId: 2 } })
  );
  assert.equal(win1Model.sidepanelOpen, true);
  assert.equal(win2Model.sidepanelOpen, false);
  assert.equal(contentWin2.messages.filter(m => m.type === "state").at(-1).data.sidepanelOpen, false);
});

test("openSidePanelImmediate 同步直调 sidePanel.open 保留用户手势，且将 user gesture 错误转为中文指引", async () => {
  const env = makeEnv();
  const pending = env.hub.openSidePanelImmediate({ tab: { id: 1, windowId: 7 } });
  // Must invoke sidePanel.open synchronously before awaiting any microtask
  assert.deepEqual(env.sidePanelOpens, [{ windowId: 7 }]);
  const result = await pending;
  assert.deepEqual(result, { opened: true });

  env.api.sidePanel.open = async () => {
    throw new Error("`sidePanel.open()` may only be called in response to a user gesture.");
  };
  await assert.rejects(
    () => env.hub.openSidePanelImmediate({ tab: { id: 1, windowId: 7 } }),
    /无法从当前页面直接唤起原生侧栏/
  );
});

test("本地免手动热重载：仅无 update_url 解压版生效，跨 SW 休眠感知 .reload-stamp 变化且防死循环", async () => {
  let clock = 1000;
  let stamp = "1700000001";
  let reloadCount = 0;
  const session = {};
  const makeApi = (manifest = { version: "1.4.1" }) => ({
    runtime: {
      getManifest: () => manifest,
      getURL: p => `chrome-extension://ext-self/${p}`,
      reload: () => { reloadCount += 1; }
    },
    storage: {
      session: {
        get: async key => ({ [key]: session[key] }),
        set: async patch => Object.assign(session, patch)
      }
    }
  });
  const fetchImpl = async () => ({ ok: true, text: async () => `${stamp}\n` });

  // 商店版（含 update_url）永远静默不重载
  const storeReloader = createDevReloader({
    api: makeApi({ version: "1.4.1", update_url: "https://clients2.google.com/service/update2/crx" }),
    fetchImpl,
    now: () => clock
  });
  assert.equal(storeReloader.isUnpacked(), false);
  assert.equal(await storeReloader.check(true), false);
  assert.equal(reloadCount, 0);

  // 本地解压版：首次启动记录基线不重载
  const devReloader = createDevReloader({
    api: makeApi(),
    fetchImpl,
    now: () => clock,
    minIntervalMs: 1500
  });
  assert.equal(devReloader.isUnpacked(), true);
  assert.equal(await devReloader.check(true), false);
  assert.equal(reloadCount, 0);

  // 节流窗口内重复检查跳过
  stamp = "1700000002";
  clock += 500;
  assert.equal(await devReloader.check(), false);
  assert.equal(reloadCount, 0);

  // 超过节流窗口且标记变化 -> 触发 runtime.reload() 且写入新基线防循环
  clock += 1500;
  assert.equal(await devReloader.check(), true);
  assert.equal(reloadCount, 1);

  // 重载后再次检查同一标记不会死循环
  clock += 2000;
  assert.equal(await devReloader.check(), false);
  assert.equal(reloadCount, 1);

  // 模拟 SW 休眠后冷启动（新实例，内存 baseline 清空，但 storage.session 保留旧基线）
  stamp = "1700000003";
  const wokenReloader = createDevReloader({
    api: makeApi(),
    fetchImpl,
    now: () => clock
  });
  assert.equal(await wokenReloader.check(true), true);
  assert.equal(reloadCount, 2);
});
