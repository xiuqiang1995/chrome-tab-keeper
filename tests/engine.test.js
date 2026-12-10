import test from "node:test";
import assert from "node:assert/strict";
import { Keeper } from "../engine.js";
import {
  BACKUP_SCHEMA,
  HOVER_PEEK_DELAY,
  SCHEMA_VERSION,
  STORAGE_KEY,
  eligible,
  freshState,
  isProtectedUrl,
  menuPosition,
  migrateState,
  renameKey
} from "../core.js";

const START = 1900000000000;
const HOUR = 3600000;

function fixture(initial = [
  { id: 1, index: 0, url: "https://example.test/one", title: "One", active: false, pinned: false, audible: false, status: "complete", windowId: 1, lastAccessed: START }
]) {
  let now = START;
  let nextId = 100;
  let uuid = 0;
  const tabs = new Map(initial.map((tab, idx) => [tab.id, structuredClone({ index: idx, ...tab })]));
  const local = {};
  const session = {};
  const calls = [];
  const fault = {};
  let accessLevel = null;
  let panelBehavior = null;

  const area = (data, name) => ({
    get: async key => ({ [key]: structuredClone(data[key]) }),
    set: async value => {
      calls.push(`${name}:set`);
      if (name === "local" && fault.storage) throw new Error("QUOTA_BYTES quota exceeded");
      Object.assign(data, structuredClone(value));
    },
    setAccessLevel: async opts => {
      accessLevel = opts.accessLevel;
      calls.push(`accessLevel:${opts.accessLevel}`);
    }
  });

  const api = {
    storage: { local: area(local, "local"), session: area(session, "session") },
    tabs: {
      query: async (filter = {}) => [...tabs.values()]
        .filter(tab => (!filter.active || tab.active) && (filter.windowId === undefined || tab.windowId === filter.windowId))
        .sort((left, right) => left.windowId - right.windowId || left.index - right.index)
        .map(tab => structuredClone(tab)),
      get: async tabId => {
        if (fault.beforeGet) {
          const callback = fault.beforeGet;
          delete fault.beforeGet;
          callback();
        }
        if (!tabs.has(tabId)) throw new Error("No tab with id");
        return structuredClone(tabs.get(tabId));
      },
      update: async (tabId, changes) => {
        const tab = tabs.get(tabId);
        if (!tab) throw new Error("No tab with id");
        Object.assign(tab, changes);
        return structuredClone(tab);
      },
      move: async (tabId, { windowId, index }) => {
        const moved = tabs.get(tabId);
        moved.windowId = windowId;
        const group = [...tabs.values()]
          .filter(tab => tab.windowId === windowId && tab.id !== tabId)
          .sort((left, right) => left.index - right.index);
        group.splice(index, 0, moved);
        group.forEach((tab, position) => { tab.index = position; });
        return structuredClone(moved);
      },
      remove: async tabId => {
        calls.push("tabs:remove");
        if (local[STORAGE_KEY]?.archives?.length) {
          assert.equal(local[STORAGE_KEY].archives[0].status, "pending", "关闭前归档必须已经落盘");
        }
        if (fault.remove) throw new Error("Removal failed");
        if (fault.cancelClose) return;
        tabs.delete(tabId);
        if (fault.afterRemove) fault.storage = true;
      },
      create: async (options = {}) => {
        if (fault.create) throw new Error("Creation failed");
        const tab = {
          id: nextId++,
          index: tabs.size,
          windowId: 1,
          title: "Original",
          url: "about:blank",
          pinned: false,
          audible: false,
          status: "complete",
          lastAccessed: now,
          ...options
        };
        tabs.set(tab.id, tab);
        return structuredClone(tab);
      }
    },
    alarms: {
      get: async () => undefined,
      create: async () => { calls.push("alarm:create"); }
    },
    commands: {
      getAll: async () => [
        { name: "toggle-drawer", shortcut: "⌥S" },
        { name: "toggle-pin", shortcut: "⌘⇧Y" }
      ]
    },
    sidePanel: {
      setPanelBehavior: async opts => { panelBehavior = opts; }
    },
    windows: {
      update: async () => {},
      create: async ({ tabId }) => {
        const tab = tabs.get(tabId);
        if (tab) tab.windowId = 99;
        return { id: 99 };
      }
    }
  };

  const newKeeper = () => new Keeper(api, { now: () => now, uuid: () => `id-${++uuid}` });
  return {
    api,
    tabs,
    local,
    session,
    fault,
    calls,
    newKeeper,
    getAccessLevel: () => accessLevel,
    getPanelBehavior: () => panelBehavior,
    advance: amount => { now += amount; },
    now: () => now
  };
}

async function enabledFixture() {
  const env = fixture();
  const keeper = env.newKeeper();
  await keeper.init();
  await keeper.settings({ hours: 12, enabled: true, confirmed: true });
  env.advance(13 * HOUR);
  return { ...env, keeper };
}

function groupedFixture() {
  return fixture(Array.from({ length: 6 }, (_, index) => ({
    id: index + 1,
    index,
    windowId: 1,
    title: `网页 ${index}`,
    url: `https://example.test/${index}`,
    active: index === 3,
    pinned: index < 2,
    audible: index === 4,
    status: "complete",
    lastAccessed: START
  })));
}

test("1.2.0 基础安全：默认关闭、未经确认不可启用、保持 TRUSTED_CONTEXTS 不降级", async () => {
  const env = fixture();
  const keeper = env.newKeeper();
  await keeper.init();
  assert.equal(env.getAccessLevel(), "TRUSTED_CONTEXTS");
  assert.deepEqual(env.getPanelBehavior(), { openPanelOnActionClick: false });
  assert.equal(HOVER_PEEK_DELAY, 120);
  env.advance(30 * HOUR);
  assert.deepEqual(await keeper.sweep(), { closed: 0, failed: 0 });
  await assert.rejects(() => keeper.settings({ hours: 12, enabled: true }), /明确确认/);
  assert.equal(env.tabs.size, 1);
});

test("保护活跃、固定、发声、加载、内部、无痕及缺少追踪记录的标签", () => {
  const tab = { id: 1, url: "https://example.test", lastAccessed: START, status: "complete" };
  const record = { url: tab.url, lastUsed: START };
  const settings = { enabled: true, hours: 12 };
  assert.equal(eligible(tab, record, settings, START + 13 * HOUR), true);
  for (const patch of [
    { active: true }, { pinned: true }, { audible: true }, { incognito: true },
    { status: "loading" }, { pendingUrl: "https://other.test" },
    { url: "chrome://settings" }, { url: "file:///demo" }
  ]) {
    assert.equal(eligible({ ...tab, ...patch }, record, settings, START + 13 * HOUR), false, JSON.stringify(patch));
  }
  assert.equal(eligible(tab, undefined, settings, START + 13 * HOUR), false);
});

test("Route C 受保护页面判定：chrome://、扩展页、Web Store 与普通网页区分准确", () => {
  assert.equal(isProtectedUrl("chrome://extensions"), true);
  assert.equal(isProtectedUrl("chrome://settings/appearance"), true);
  assert.equal(isProtectedUrl("chrome-extension://abcdef/sidepanel.html"), true);
  assert.equal(isProtectedUrl("https://chromewebstore.google.com/detail/demo"), true);
  assert.equal(isProtectedUrl("https://chrome.google.com/webstore/category/extensions"), true);
  assert.equal(isProtectedUrl("about:blank"), true);
  assert.equal(isProtectedUrl("file:///tmp/demo.html"), true);
  assert.equal(isProtectedUrl(""), true);
  assert.equal(isProtectedUrl("https://example.test/docs"), false);
  assert.equal(isProtectedUrl("http://127.0.0.1:8080/page"), false);
});

test("达到闲置阈值才归档，保存先于关闭，别名保留", async () => {
  const env = await enabledFixture();
  await env.keeper.rename(1, "要读的文章");
  assert.deepEqual(await env.keeper.sweep(), { closed: 1, failed: 0 });
  const archive = env.local[STORAGE_KEY].archives[0];
  assert.equal(archive.status, "closed");
  assert.equal(archive.alias, "要读的文章");
  assert.equal(env.tabs.size, 0);
});

test("关闭前存储失败绝不关闭，关闭失败退避一小时，崩溃后 pending 恢复", async () => {
  const env1 = await enabledFixture();
  env1.fault.storage = true;
  await assert.rejects(() => env1.keeper.sweep(), /quota/);
  assert.equal(env1.tabs.size, 1);
  assert.equal(env1.calls.includes("tabs:remove"), false);

  const env2 = await enabledFixture();
  env2.fault.remove = true;
  assert.deepEqual(await env2.keeper.sweep(), { closed: 0, failed: 1 });
  assert.equal(env2.local[STORAGE_KEY].archives[0].status, "failed");
  assert.equal((await env2.keeper.sweep()).failed, 0);

  const env3 = await enabledFixture();
  env3.fault.afterRemove = true;
  await assert.rejects(() => env3.keeper.sweep(), /quota/);
  env3.fault.storage = false;
  const restarted = env3.newKeeper();
  await restarted.init();
  assert.equal(restarted.state.archives[0].status, "closed");
});

test("恢复重置时间并保留别名与原始归档时间，重复恢复不重复建页", async () => {
  const env = await enabledFixture();
  await env.keeper.rename(1, "我的名字");
  await env.keeper.sweep();
  const archive = env.keeper.state.archives[0];
  const archivedAt = archive.archivedAt;
  env.advance(HOUR);
  await env.keeper.restore(archive.id);
  const restored = [...env.tabs.values()][0];
  assert.equal(env.keeper.state.live[restored.id].lastUsed, env.now());
  assert.equal(archive.archivedAt, archivedAt);
  assert.equal(archive.restoreStatus, "restored");
  assert.equal(env.keeper.state.aliases[restored.url], "我的名字");
  await env.keeper.restore(archive.id);
  assert.equal(env.tabs.size, 1);
});

test("1.3.0 Pinned 单层文件夹：新建、改名、折叠、Today 拖入自动固定、拖拽混排与原位解散保留标签", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  // Create folder
  const work = await keeper.createFolder({ name: "常用工作" });
  assert.equal(work.name, "常用工作");
  assert.equal(work.collapsed, false);

  // Rename folder & validate bounds
  await keeper.renameFolder(work.id, "核心工作台");
  await assert.rejects(() => keeper.renameFolder(work.id, "   "), /不能为空/);
  await assert.rejects(() => keeper.renameFolder(work.id, "x".repeat(61)), /最多 60/);

  // Collapse & expand folder
  await keeper.toggleFolder(work.id);
  assert.equal(keeper.state.folders.find(f => f.id === work.id).collapsed, true);
  await keeper.toggleFolder(work.id, false);
  assert.equal(keeper.state.folders.find(f => f.id === work.id).collapsed, false);

  // Drag Today tab (id=6, unpinned) into folder -> auto-pins!
  await keeper.handle({ type: "place", tabId: 6, pinned: true, folderId: work.id });
  assert.equal(env.tabs.get(6).pinned, true);

  // Move existing pinned tab (id=1) into folder after tab 6
  await keeper.handle({ type: "place", tabId: 1, pinned: true, folderId: work.id, anchorKind: "tab", anchorId: 6, after: true });
  let model = await keeper.model();
  const workNode = model.pinnedLayout.find(n => n.type === "folder" && n.folder.id === work.id);
  assert.deepEqual(workNode.tabIds, [6, 1]);
  assert.equal(model.tabs.find(t => t.id === 6).folderId, work.id);

  // Create second folder and reorder mixed with loose pinned tab (id=2)
  const reading = await keeper.createFolder({ name: "阅读" });
  // Initial layout: [reading, work, tab 2]
  await keeper.reorderFolder({ folderId: reading.id, anchorKind: "tab", anchorId: 2, after: true });
  model = await keeper.model();
  assert.deepEqual(
    model.pinnedLayout.map(n => n.type === "folder" ? `F:${n.folder.name}` : `T:${n.tabId}`),
    ["F:核心工作台", "T:2", "F:阅读"]
  );

  // Dissolve folder IN-PLACE keeping all pinned tabs (6, 1) right before tab 2!
  const dissolveRes = await keeper.dissolveFolder(work.id);
  assert.equal(dissolveRes.kept, 2);
  assert.equal(env.tabs.get(6).pinned, true);
  assert.equal(env.tabs.get(1).pinned, true);
  model = await keeper.model();
  assert.deepEqual(
    model.pinnedLayout.map(n => n.type === "folder" ? `F:${n.folder.name}` : `T:${n.tabId}`),
    ["T:6", "T:1", "T:2", "F:阅读"]
  );

  // Drag pinned tab 6 back to Today -> unpins cleanly!
  await keeper.handle({ type: "place", tabId: 6, pinned: false, anchorId: 5, after: true });
  assert.equal(env.tabs.get(6).pinned, false);
  model = await keeper.model();
  assert.equal(model.tabs.find(t => t.id === 6).folderId, null);
});

test("1.3.0 跨浏览器重启按 URL 恢复文件夹归属与混排顺序，并严格阻止嵌套文件夹", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  const f1 = await keeper.createFolder({ name: "研发", tabId: 1 });
  await keeper.moveToFolder({ tabId: 2, folderId: f1.id });
  await keeper.save();

  // Simulate full browser restart with fresh tab IDs (101, 102) and empty session epoch
  delete env.session.epoch;
  env.tabs.clear();
  env.tabs.set(101, { id: 101, index: 0, windowId: 1, title: "网页 0", url: "https://example.test/0", pinned: true, active: true, audible: false, status: "complete", lastAccessed: START });
  env.tabs.set(102, { id: 102, index: 1, windowId: 1, title: "网页 1", url: "https://example.test/1", pinned: true, active: false, audible: false, status: "complete", lastAccessed: START });

  const restarted = env.newKeeper();
  await restarted.init();
  const model = await restarted.model();
  const folderNode = model.pinnedLayout.find(n => n.type === "folder" && n.folder.id === f1.id);
  assert.deepEqual(folderNode.tabIds, [101, 102]);

  // Strict single-level sanitization on corrupted nested input
  const migrated = migrateState({
    version: 2,
    settings: { enabled: false, hours: 12 },
    folders: [{ id: "f1", name: "父", collapsed: false }, { id: "f2", name: "子", collapsed: false }],
    pinnedItems: [
      { type: "folder", folderId: "f1", items: [{ type: "folder", folderId: "f2", url: "https://x.test" }, { url: "https://example.test/0" }] }
    ]
  });
  const parent = migrated.state.pinnedItems.find(n => n.type === "folder" && n.folderId === "f1");
  assert.equal(parent.items.length, 1);
  assert.equal(parent.items[0].url, "https://example.test/0");
});

test("版本迁移：1.2.0 (v1) -> 1.3.0 (v2) -> 1.4.0 (v3) 原位升级零丢失", async () => {
  const env = groupedFixture();
  // Seed genuine 1.2.0 v1 state
  const legacyV1 = {
    version: 1,
    settings: { hours: 18, enabled: true },
    epoch: "old-epoch",
    live: { 1: { url: "https://example.test/0", title: "网页 0", lastUsed: START, retryAfter: 0 } },
    activeByWindow: { 1: 4 },
    aliases: { "https://example.test/0": "旧版自定义标题" },
    archives: [{ id: "arch-1", tabId: 9, epoch: "old", url: "https://example.test/old", title: "旧归档", alias: "旧别名", lastUsed: START, archivedAt: START, status: "closed" }],
    diagnostics: []
  };
  env.local[STORAGE_KEY] = structuredClone(legacyV1);

  const keeper = env.newKeeper();
  await keeper.init();
  const model = await keeper.model();

  assert.equal(model.schemaVersion, SCHEMA_VERSION);
  assert.equal(model.settings.hours, 18);
  assert.equal(model.settings.enabled, true);
  assert.equal(model.settings.drawerMode, "edge");
  assert.equal(model.settings.drawerPinned, false);
  assert.equal(model.settings.hoverPeek, true);
  assert.equal(model.archives.length, 1);
  assert.equal(model.archives[0].alias, "旧别名");
  assert.equal(model.tabs.find(t => t.id === 1).alias, "旧版自定义标题");
  assert.deepEqual(model.pinnedLayout.map(n => n.tabId), [1, 2]);
  assert.ok(keeper.state.diagnostics.some(d => d.code === "migrated:v1->v3"));

  // Future unknown version must still throw safely
  assert.throws(() => migrateState({ version: 99 }), /不兼容/);
});

test("1.4.0 双模抽屉设置持久化与边界校验", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  await keeper.settings({ drawerMode: "rail", drawerPinned: true, hoverPeek: false, drawerWidth: 340 });
  const reloaded = env.newKeeper();
  await reloaded.init();
  const { settings } = await reloaded.model();
  assert.equal(settings.drawerMode, "rail");
  assert.equal(settings.drawerPinned, true);
  assert.equal(settings.hoverPeek, false);
  assert.equal(settings.drawerWidth, 340);
  assert.equal(settings.enabled, false);

  await assert.rejects(() => keeper.settings({ drawerMode: "invalid" }), /收起形态/);
  await assert.rejects(() => keeper.settings({ drawerWidth: 100 }), /抽屉宽度/);
});

test("数据导入导出：导出完整快照、兼容导入并合并归档/文件夹/别名且安全重置自动清理计时", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  await keeper.rename(1, "文档首页");
  const folder = await keeper.createFolder({ name: "常用工具", tabId: 1 });
  await keeper.settings({ drawerMode: "rail", drawerPinned: true });
  await keeper.clear([{ id: 3, url: "https://example.test/2" }]);

  const backup = keeper.exportData();
  assert.equal(backup.schema, BACKUP_SCHEMA);
  assert.equal(backup.schemaVersion, SCHEMA_VERSION);
  assert.equal(backup.aliases["https://example.test/0"], "文档首页");
  assert.equal(backup.folders[0].name, "常用工具");
  assert.equal(backup.archives.length, 1);
  assert.equal("live" in backup, false);

  // Import into a clean instance
  const env2 = groupedFixture();
  const keeper2 = env2.newKeeper();
  await keeper2.init();
  const summary = await keeper2.importData({ ...backup, settings: { ...backup.settings, enabled: true } }, { mode: "merge" });
  assert.equal(summary.aliases, 1);
  assert.equal(summary.folders, 1);
  assert.equal(summary.archives, 1);

  const model2 = await keeper2.model();
  assert.equal(model2.settings.drawerMode, "rail");
  assert.equal(model2.settings.enabled, true);
  assert.equal(model2.tabs.find(t => t.id === 1).alias, "文档首页");
  assert.equal(model2.tabs.find(t => t.id === 1).folderId, folder.id);
  // Enabling via import must reset timers so nothing gets immediately swept!
  assert.equal((await keeper2.sweep()).closed, 0);

  // Reject malformed backup
  await assert.rejects(() => keeper2.importData({ schema: "wrong", schemaVersion: 3 }), /有效的独页备份/);
});

test("Clear 仅归档所选安全标签，右键菜单边界与输入法按键校验", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();
  const entries = [...env.tabs.values()].map(({ id, url }) => ({ id, url }));
  env.tabs.get(6).url += "?navigated";
  assert.deepEqual(await keeper.clear(entries), { closed: 1, failed: 0 });
  assert.equal(keeper.state.archives[0].tabId, 3);

  assert.equal(renameKey("Enter", true), "");
  assert.equal(renameKey("Enter", false), "save");
  assert.equal(renameKey("Escape", false), "cancel");

  for (const width of [260, 300, 340]) {
    const point = menuPosition(width - 1, 190, 196, 170, width, 200);
    assert.ok(point.left >= 6 && point.left + 196 <= width - 6);
    assert.ok(point.top >= 6 && point.top + 170 <= 194);
  }
});
