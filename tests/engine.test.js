import test from "node:test";
import assert from "node:assert/strict";
import { Keeper } from "../engine.js";
import {
  APP_VERSION,
  BACKUP_SCHEMA,
  EDGE_HIT_WIDTH,
  HOVER_PEEK_DELAY,
  PINNED_GROUP_COLOR,
  PINNED_GROUP_TITLE,
  SCHEMA_VERSION,
  STORAGE_KEY,
  UNDO_CLEAR_WINDOW_MS,
  eligible,
  freshState,
  fuzzyScore,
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
          index: options.index ?? tabs.size,
          windowId: options.windowId ?? 1,
          title: "Original",
          url: "about:blank",
          pinned: false,
          audible: false,
          status: "complete",
          lastAccessed: now,
          ...options
        };
        const siblings = [...tabs.values()]
          .filter(item => item.windowId === tab.windowId)
          .sort((a, b) => a.index - b.index);
        const insertAt = Math.max(0, Math.min(tab.index, siblings.length));
        siblings.splice(insertAt, 0, tab);
        siblings.forEach((item, pos) => { item.index = pos; });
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

test("1.3.0 跨浏览器重启按 URL 恢复文件夹归属与混排顺序，并支持多层嵌套文件夹", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  const f1 = await keeper.createFolder({ name: "研发", tabId: 1 });
  const f2 = await keeper.createFolder({ name: "前端", parentFolderId: f1.id });
  await keeper.moveToFolder({ tabId: 2, folderId: f2.id });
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
  assert.equal(folderNode.totalTabCount, 2);
  const childFolderNode = folderNode.items.find(n => n.type === "folder" && n.folder.id === f2.id);
  assert.ok(childFolderNode);
  assert.deepEqual(childFolderNode.tabIds, [102]);

  // Nested folders preserve hierarchy while deduplicating cyclic/duplicate folder references
  const migrated = migrateState({
    version: 2,
    settings: { enabled: false, hours: 12 },
    folders: [{ id: "f1", name: "父", collapsed: false }, { id: "f2", name: "子", collapsed: false }],
    pinnedItems: [
      {
        type: "folder",
        folderId: "f1",
        items: [
          { type: "folder", folderId: "f2", items: [{ type: "folder", folderId: "f1", items: [] }, { url: "https://example.test/1" }] },
          { url: "https://example.test/0" }
        ]
      }
    ]
  });
  const parent = migrated.state.pinnedItems.find(n => n.type === "folder" && n.folderId === "f1");
  assert.equal(parent.items.length, 2);
  assert.equal(parent.items[0].type, "folder");
  assert.equal(parent.items[0].folderId, "f2");
  // Duplicate reference to f1 inside f2 is stripped (no cycle)
  assert.equal(parent.items[0].items.length, 1);
  assert.equal(parent.items[0].items[0].url, "https://example.test/1");
  assert.equal(parent.items[1].url, "https://example.test/0");
});

test("嵌套文件夹完整操作：拖入嵌套、防环路、移出一层、原位解散提升与导入导出保留层级", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  const root = await keeper.createFolder({ name: "工作", tabId: 1 });
  const sub = await keeper.createFolder({ name: "项目A", parentFolderId: root.id });
  const leaf = await keeper.createFolder({ name: "文档", parentFolderId: sub.id });
  await keeper.moveToFolder({ tabId: 2, folderId: leaf.id });

  // Cycle prevention: moving root into its own descendant leaf must fail
  await assert.rejects(
    () => keeper.reorderFolder({ folderId: root.id, targetFolderId: leaf.id }),
    /不能将文件夹移入自身或其子文件夹/
  );

  // Move tab 2 out of leaf -> moves up one level into sub (right after leaf)
  await keeper.removeFromFolder(2);
  let m = await keeper.model();
  let rootNode = m.pinnedLayout.find(n => n.type === "folder" && n.folder.id === root.id);
  let subNode = rootNode.items.find(n => n.type === "folder" && n.folder.id === sub.id);
  assert.equal(subNode.items.some(n => n.type === "tab" && n.tabId === 2), true);

  // Export & import (replace) preserves nested folder tree
  const exported = await keeper.exportData();
  const res = await keeper.importData(exported, { mode: "replace" });
  assert.equal(res.folders, 3);

  // Dissolving middle folder `sub` promotes both `leaf` and tab 2 into `root`
  const dissolved = await keeper.dissolveFolder(sub.id);
  assert.equal(dissolved.kept, 2);
  m = await keeper.model();
  rootNode = m.pinnedLayout.find(n => n.type === "folder" && n.folder.id === root.id);
  assert.equal(rootNode.items.some(n => n.type === "folder" && n.folder.id === leaf.id), true);
  assert.equal(rootNode.items.some(n => n.type === "tab" && n.tabId === 2), true);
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
  assert.ok(keeper.state.diagnostics.some(d => d.code === "migrated:v1->v4"));
  assert.equal(model.version, APP_VERSION);

  // Also test v3 (1.4.0) -> v4 (1.4.1) lossless migration preserving folders, pinnedItems, aliases, archives & settings
  const legacyV3 = {
    version: 3,
    settings: { enabled: true, hours: 24, drawerMode: "rail", drawerPinned: true, hoverPeek: false, drawerWidth: 340 },
    epoch: "v3-epoch",
    live: {},
    activeByWindow: {},
    aliases: { "https://example.test/0": "工作首页" },
    folders: [{ id: "f-work", name: "工作", collapsed: true, createdAt: START }],
    pinnedItems: [
      { type: "folder", folderId: "f-work", items: [{ tabId: 1, url: "https://example.test/0" }] },
      { type: "tab", tabId: 2, url: "https://example.test/1" }
    ],
    archives: [{ id: "arch-v3", tabId: 50, epoch: "v3", url: "https://example.test/a", title: "A", alias: "甲", lastUsed: START, archivedAt: START, status: "closed" }],
    diagnostics: []
  };
  const v3Migrated = migrateState(legacyV3);
  assert.equal(v3Migrated.migratedFrom, 3);
  assert.equal(v3Migrated.state.version, 4);
  assert.equal(v3Migrated.state.settings.drawerMode, "rail");
  assert.equal(v3Migrated.state.settings.drawerWidth, 340);
  assert.deepEqual(v3Migrated.state.favorites, []);
  assert.equal(v3Migrated.state.folders[0].name, "工作");
  assert.equal(v3Migrated.state.pinnedItems[0].items[0].pinnedUrl, "https://example.test/0");
  assert.equal(v3Migrated.state.pinnedItems[1].pinnedUrl, "https://example.test/1");
  assert.equal(v3Migrated.state.aliases["https://example.test/0"], "工作首页");
  assert.equal(v3Migrated.state.archives.length, 1);

  // Future unknown version must still throw safely
  assert.throws(() => migrateState({ version: 99 }), /不兼容/);
});

test("1.4.0 双模抽屉设置持久化与边界校验", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  await keeper.settings({ drawerMode: "rail", drawerPinned: true, hoverPeek: false, drawerWidth: 340, drawerOpacity: 78 });
  const reloaded = env.newKeeper();
  await reloaded.init();
  const { settings } = await reloaded.model();
  assert.equal(settings.drawerMode, "rail");
  assert.equal(settings.drawerPinned, true);
  assert.equal(settings.hoverPeek, false);
  assert.equal(settings.drawerWidth, 340);
  assert.equal(settings.drawerOpacity, 78);
  assert.equal(settings.enabled, false);

  await assert.rejects(() => keeper.settings({ drawerMode: "invalid" }), /收起形态/);
  await assert.rejects(() => keeper.settings({ drawerWidth: 100 }), /抽屉宽度/);
  await assert.rejects(() => keeper.settings({ drawerOpacity: 10 }), /抽屉不透明度/);
  await assert.rejects(() => keeper.settings({ drawerOpacity: 120 }), /抽屉不透明度/);
});

test("数据导入导出：导出完整快照、兼容导入并合并归档/文件夹/别名且安全重置自动清理计时", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  await keeper.rename(1, "文档首页");
  const folder = await keeper.createFolder({ name: "常用工具", tabId: 1 });
  await keeper.settings({ drawerMode: "rail", drawerPinned: true, drawerOpacity: 82 });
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
  assert.equal(model2.settings.drawerOpacity, 82);
  assert.equal(model2.settings.enabled, true);
  assert.equal(model2.tabs.find(t => t.id === 1).alias, "文档首页");
  assert.equal(model2.tabs.find(t => t.id === 1).folderId, folder.id);
  // Enabling via import must reset timers so nothing gets immediately swept!
  assert.equal((await keeper2.sweep()).closed, 0);

  // Reject malformed backup
  await assert.rejects(() => keeper2.importData({ schema: "wrong", schemaVersion: 3 }), /有效的 Tab Keeper 备份/);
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

test("1.4.1 Favorites 宫格：加入、拖拽排序持久化、休眠唤醒与移出", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  const fav1 = await keeper.addFavorite({ tabId: 1 });
  const fav2 = await keeper.addFavorite({ tabId: 3 }); // Today tab -> auto-pins in Chrome
  assert.equal(env.tabs.get(3).pinned, true);

  let model = await keeper.model();
  assert.equal(model.favorites.length, 2);
  assert.deepEqual(model.favorites.map(f => f.id), [fav1.id, fav2.id]);
  assert.equal(model.favorites[0].loaded, true);
  // Favorites should NOT duplicate in Pinned list
  assert.equal(model.pinnedLayout.some(n => n.type === "tab" && n.tabId === 1), false);

  // Reorder fav2 before fav1 and persist across cold reload
  await keeper.reorderFavorite({ favoriteId: fav2.id, targetId: fav1.id, after: false });
  const reloaded = env.newKeeper();
  await reloaded.init();
  model = await reloaded.model();
  assert.deepEqual(model.favorites.map(f => f.id), [fav2.id, fav1.id]);

  // Sleep favorite -> closes Chrome tab but keeps Favorite entry with loaded=false
  await reloaded.sleepFavorite({ favoriteId: fav2.id });
  assert.equal(env.tabs.has(3), false);
  model = await reloaded.model();
  const sleptFav = model.favorites.find(f => f.id === fav2.id);
  assert.equal(sleptFav.loaded, false);
  assert.equal(sleptFav.sleeping, true);

  // Click sleeping favorite -> wakes immediately as pinned tab
  const wakeRes = await reloaded.activateFavorite({ favoriteId: fav2.id });
  assert.equal(wakeRes.woken, true);
  assert.equal(env.tabs.get(wakeRes.tabId).pinned, true);
  model = await reloaded.model();
  assert.equal(model.favorites.find(f => f.id === fav2.id).loaded, true);

  // Remove favorite -> unpins tab back to Today cleanly
  await reloaded.removeFavorite({ favoriteId: fav1.id, unpin: true });
  assert.equal(env.tabs.get(1).pinned, false);
  model = await reloaded.model();
  assert.equal(model.favorites.length, 1);
});

test("1.4.1 Pinned 休眠不删、文件夹保留原位、偏离原 URL 一键 ↺ 复位与彻底取消固定", async () => {
  const env = groupedFixture();
  const keeper = env.newKeeper();
  await keeper.init();

  const folder = await keeper.createFolder({ name: "核心工作", tabId: 1 });
  let model = await keeper.model();
  const pinnedItem = model.pinnedLayout.find(n => n.type === "folder").items[0];
  assert.equal(pinnedItem.pinnedUrl, "https://example.test/0");
  assert.equal(pinnedItem.drifted, false);

  // Navigate inside pinned tab to a subpath -> drifted becomes true while pinnedUrl stays intact!
  env.tabs.get(1).url = "https://example.test/0/pull/42";
  await keeper.touch(1);
  model = await keeper.model();
  const driftedItem = model.pinnedLayout.find(n => n.type === "folder").items[0];
  assert.equal(driftedItem.url, "https://example.test/0/pull/42");
  assert.equal(driftedItem.pinnedUrl, "https://example.test/0");
  assert.equal(driftedItem.drifted, true);

  // One-click ↺ reset restores original pinnedUrl!
  await keeper.resetPinnedUrl({ pinnedId: driftedItem.pinnedId });
  assert.equal(env.tabs.get(1).url, "https://example.test/0");
  model = await keeper.model();
  assert.equal(model.pinnedLayout.find(n => n.type === "folder").items[0].drifted, false);

  // Click × (sleepPinned) -> closes Chrome tab, keeps entry in original folder as sleeping=true!
  await keeper.sleepPinned({ pinnedId: driftedItem.pinnedId });
  assert.equal(env.tabs.has(1), false);
  model = await keeper.model();
  const folderAfterSleep = model.pinnedLayout.find(n => n.type === "folder" && n.folder.id === folder.id);
  assert.equal(folderAfterSleep.items.length, 1);
  assert.equal(folderAfterSleep.items[0].sleeping, true);
  assert.equal(folderAfterSleep.items[0].tabId, null);
  assert.equal(folderAfterSleep.items[0].pinnedUrl, "https://example.test/0");

  // Click sleeping entry -> wakes immediately in original folder as pinned tab!
  const woken = await keeper.wakePinned({ pinnedId: driftedItem.pinnedId });
  assert.equal(woken.woken, true);
  assert.equal(env.tabs.get(woken.tabId).pinned, true);
  assert.equal(env.tabs.get(woken.tabId).url, "https://example.test/0");
  model = await keeper.model();
  const folderAfterWake = model.pinnedLayout.find(n => n.type === "folder" && n.folder.id === folder.id);
  assert.equal(folderAfterWake.items[0].sleeping, false);
  assert.equal(folderAfterWake.items[0].tabId, woken.tabId);

  // True "取消固定 / 移出 Pinned" removes entry from Pinned and unpins Chrome tab
  await keeper.unpinPinned({ pinnedId: driftedItem.pinnedId });
  assert.equal(env.tabs.get(woken.tabId).pinned, false);
  model = await keeper.model();
  assert.equal(model.pinnedLayout.find(n => n.type === "folder" && n.folder.id === folder.id).items.length, 0);
});

test("1.4.1 Today 一键 Clear + 5 秒撤销 Toast 完整按原顺序恢复（不触碰其他窗口/Pinned/Favorites）", async () => {
  const env = fixture([
    { id: 1, index: 0, windowId: 1, title: "Fav Tab", url: "https://example.test/fav", pinned: true, active: true, audible: false, status: "complete", lastAccessed: START },
    { id: 2, index: 1, windowId: 1, title: "Pinned Tab", url: "https://example.test/pin", pinned: true, active: false, audible: false, status: "complete", lastAccessed: START },
    { id: 3, index: 2, windowId: 1, title: "Today A", url: "https://example.test/a", pinned: false, active: false, audible: false, status: "complete", lastAccessed: START },
    { id: 4, index: 3, windowId: 1, title: "Today B", url: "https://example.test/b", pinned: false, active: false, audible: false, status: "complete", lastAccessed: START },
    { id: 5, index: 4, windowId: 1, title: "Today C", url: "https://example.test/c", pinned: false, active: false, audible: false, status: "complete", lastAccessed: START },
    { id: 6, index: 0, windowId: 2, title: "Other Window Today", url: "https://example.test/win2", pinned: false, active: false, audible: false, status: "complete", lastAccessed: START }
  ]);
  const keeper = env.newKeeper();
  await keeper.init();
  await keeper.addFavorite({ tabId: 1 });
  await keeper.rename(4, "重要临时页 B");

  const clearRes = await keeper.clearToday({ windowId: 1 });
  assert.equal(clearRes.closed, 3);
  assert.equal(clearRes.failed, 0);
  assert.ok(clearRes.batchId);
  assert.equal(clearRes.expiresAt, START + UNDO_CLEAR_WINDOW_MS);

  // Favorites, Pinned, and Window 2 Today tab are untouched!
  assert.equal(env.tabs.has(1), true);
  assert.equal(env.tabs.has(2), true);
  assert.equal(env.tabs.has(6), true);
  assert.equal(env.tabs.has(3), false);
  assert.equal(env.tabs.has(4), false);
  assert.equal(env.tabs.has(5), false);

  let model = await keeper.model();
  assert.equal(model.undoClear.count, 3);
  assert.equal(model.archives.length, 3);

  // Undo within 5 seconds -> restores all 3 tabs in exact original index order & cleans archive!
  env.advance(2500);
  const undoRes = await keeper.undoClear(clearRes.batchId);
  assert.equal(undoRes.restored, 3);

  const win1Today = [...env.tabs.values()]
    .filter(t => t.windowId === 1 && !t.pinned)
    .sort((a, b) => a.index - b.index);
  assert.deepEqual(win1Today.map(t => t.url), [
    "https://example.test/a",
    "https://example.test/b",
    "https://example.test/c"
  ]);
  assert.deepEqual(win1Today.map(t => t.index), [2, 3, 4]);

  model = await keeper.model();
  assert.equal(model.undoClear, null);
  assert.equal(model.archives.length, 0);
  assert.equal(keeper.state.aliases["https://example.test/b"], "重要临时页 B");

  // Clear again and verify expiration after >6s
  const clearRes2 = await keeper.clearToday({ windowId: 1 });
  env.advance(7000);
  await assert.rejects(() => keeper.undoClear(clearRes2.batchId), /已过/);
});

test("1.4.1 左缘热区常量与 Cmd+K 模糊搜索评分校验", () => {
  assert.equal(EDGE_HIT_WIDTH, 14);
  assert.equal(HOVER_PEEK_DELAY, 120);
  assert.ok(fuzzyScore("gh", "GitHub Dashboard") > 0);
  assert.ok(fuzzyScore("clear", "一键 Clear 清空当前窗口临时标签") > fuzzyScore("clr", "一键 Clear 清空当前窗口临时标签"));
  assert.equal(fuzzyScore("xyznotfound", "Design System Notes"), 0);
});

test("1.4.2 折叠标签组承载 Favorites + Pinned：自动迁移原生固定、切出自动折叠、防误清理与重启恢复", async () => {
  const env = groupedFixture();
  const groups = new Map();
  let nextGroupId = 500;
  for (const tab of env.tabs.values()) tab.groupId = -1;

  env.api.tabs.group = async ({ tabIds, groupId, createProperties } = {}) => {
    const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
    let gid = groupId;
    if (gid == null || !groups.has(gid)) {
      gid = nextGroupId++;
      const first = env.tabs.get(ids[0]);
      groups.set(gid, {
        id: gid,
        windowId: createProperties?.windowId ?? first?.windowId ?? 1,
        title: "",
        color: "grey",
        collapsed: false
      });
    }
    for (const id of ids) {
      const t = env.tabs.get(id);
      if (t) {
        if (t.pinned) throw new Error("Pinned tabs cannot be grouped");
        t.groupId = gid;
      }
    }
    return gid;
  };
  env.api.tabs.ungroup = async (tabIds) => {
    const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
    for (const id of ids) {
      const t = env.tabs.get(id);
      if (t) t.groupId = -1;
    }
  };
  env.api.tabGroups = {
    get: async gid => {
      if (!groups.has(gid)) throw new Error("No group with id");
      return structuredClone(groups.get(gid));
    },
    query: async (filter = {}) => [...groups.values()]
      .filter(g => (filter.windowId === undefined || g.windowId === filter.windowId) && (filter.title === undefined || g.title === filter.title))
      .map(g => structuredClone(g)),
    update: async (gid, patch) => {
      const g = groups.get(gid);
      if (!g) throw new Error("No group with id");
      Object.assign(g, patch);
      return structuredClone(g);
    },
    move: async (gid, { windowId, index }) => {
      const g = groups.get(gid);
      if (!g) throw new Error("No group with id");
      const targetWin = windowId ?? g.windowId;
      g.windowId = targetWin;
      const groupTabs = [...env.tabs.values()]
        .filter(t => t.groupId === gid)
        .sort((a, b) => a.index - b.index);
      const others = [...env.tabs.values()]
        .filter(t => t.windowId === targetWin && t.groupId !== gid)
        .sort((a, b) => a.index - b.index);
      others.splice(Math.max(0, Math.min(index, others.length)), 0, ...groupTabs);
      others.forEach((t, pos) => {
        t.windowId = targetWin;
        t.index = pos;
      });
      return structuredClone(g);
    }
  };

  // 初始：tab 1 和 tab 2 是原生 pinned，tab 4 是活跃普通标签
  const keeper = env.newKeeper();
  await keeper.init();

  // 1) 初始化后原生 pinned 标签自动取消原生固定并收入折叠的「固定」标签组
  assert.equal(env.tabs.get(1).pinned, false);
  assert.equal(env.tabs.get(2).pinned, false);
  assert.ok(env.tabs.get(1).groupId >= 500);
  assert.equal(env.tabs.get(1).groupId, env.tabs.get(2).groupId);
  const gid = env.tabs.get(1).groupId;
  assert.equal(groups.get(gid).title, PINNED_GROUP_TITLE);
  assert.equal(groups.get(gid).color, PINNED_GROUP_COLOR);
  assert.equal(groups.get(gid).collapsed, true);

  // 2) 加入 Favorites 与 Pinned 均进入同一个标签组，不设原生 pinned
  const fav = await keeper.addFavorite({ tabId: 3 });
  assert.equal(env.tabs.get(3).pinned, false);
  assert.equal(env.tabs.get(3).groupId, gid);

  const folder = await keeper.createFolder({ name: "AI 工具", tabId: 1 });
  assert.equal(env.tabs.get(1).groupId, gid);

  // 3) 切到组内标签后展开，再切回组外普通标签（tab 4）时自动折叠
  groups.get(gid).collapsed = false;
  env.tabs.get(4).active = false;
  env.tabs.get(3).active = true;
  await keeper.touch(3);
  assert.equal(groups.get(gid).collapsed, false);

  env.tabs.get(3).active = false;
  env.tabs.get(4).active = true;
  await keeper.touch(4);
  assert.equal(groups.get(gid).collapsed, true);

  // 4) 休眠再唤醒仍直接进入标签组且不设原生 pinned
  await keeper.sleepFavorite({ favoriteId: fav.id });
  assert.equal(env.tabs.has(3), false);
  const wokenFav = await keeper.activateFavorite({ favoriteId: fav.id });
  assert.equal(env.tabs.get(wokenFav.tabId).pinned, false);
  assert.equal(env.tabs.get(wokenFav.tabId).groupId, gid);
  env.tabs.get(wokenFav.tabId).active = false;
  env.tabs.get(4).active = true;

  // 5) 即使原生 pinned=false，sweep 绝不误关组内的 Favorites / Pinned
  await keeper.settings({ hours: 12, enabled: true, confirmed: true });
  env.advance(24 * HOUR);
  let model = await keeper.model();
  assert.equal(model.tabs.find(t => t.id === 1).pinned, true);
  assert.equal(model.tabs.find(t => t.id === 1).protection, "已固定");
  assert.equal(model.tabs.find(t => t.id === wokenFav.tabId).pinned, true);
  assert.equal(model.tabs.find(t => t.id === wokenFav.tabId).protection, "已固定");

  const swept = await keeper.sweep();
  assert.equal(swept.closed, 1); // 仅关闭普通闲置 tab 6（tab 4 活跃、tab 5 发声）
  assert.equal(env.tabs.has(1), true);
  assert.equal(env.tabs.has(2), true);
  assert.equal(env.tabs.has(wokenFav.tabId), true);

  // 6) 取消固定会 ungroup 移出标签组
  await keeper.removeFavorite({ favoriteId: fav.id, unpin: true });
  assert.equal(env.tabs.get(wokenFav.tabId).groupId, -1);
  assert.equal(env.tabs.get(wokenFav.tabId).pinned, false);

  // 7) 跨浏览器重启（新 epoch + 新 tabId + 全部 pinned=false）精准恢复文件夹与标签组
  env.session.epoch = "new-browser-session";
  const oldTabs = [...env.tabs.values()];
  env.tabs.clear();
  groups.clear();
  oldTabs.forEach((t, idx) => {
    env.tabs.set(200 + idx, { ...t, id: 200 + idx, index: idx, pinned: false, groupId: -1 });
  });
  const restarted = env.newKeeper();
  await restarted.init();
  const restartedModel = await restarted.model();
  const restoredFolder = restartedModel.pinnedLayout.find(n => n.type === "folder" && n.folder.id === folder.id);
  assert.equal(restoredFolder.items.length, 1);
  assert.equal(restoredFolder.items[0].sleeping, false);
  const restoredTabId = restoredFolder.items[0].tabId;
  assert.equal(env.tabs.get(restoredTabId).pinned, false);
  assert.ok(env.tabs.get(restoredTabId).groupId >= 500);
});
