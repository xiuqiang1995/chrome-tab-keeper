import {
  ALARM_NAME,
  BACKUP_SCHEMA,
  SCHEMA_VERSION,
  STORAGE_KEY,
  eligible,
  isProtectedUrl,
  lastUsed,
  migrateState,
  protectedReason,
  safeDrawerMode,
  safeDrawerWidth,
  safeFolderName,
  safeHours,
  validateBackupPayload,
  webUrl
} from "./core.js";

export class Keeper {
  constructor(api, { now = Date.now, uuid = () => crypto.randomUUID() } = {}) {
    this.api = api;
    this.now = now;
    this.uuid = uuid;
    this.signals = new Map();
    this.activeByWindow = new Map();
    this.state = null;
  }

  signal(tabId) {
    const time = this.now();
    this.signals.set(tabId, time);
    const record = this.state?.live[tabId];
    if (record) record.lastUsed = Math.max(record.lastUsed, time);
  }

  activate(tabId, windowId) {
    const previous = this.activeByWindow.get(windowId);
    if (previous !== undefined) this.signal(previous);
    this.signal(tabId);
    this.activeByWindow.set(windowId, tabId);
    return previous;
  }

  async save() {
    this.state.activeByWindow = Object.fromEntries(this.activeByWindow);
    await this.api.storage.local.set({ [STORAGE_KEY]: this.state });
  }

  async log(code) {
    if (!this.state) return;
    this.state.diagnostics.push({ at: this.now(), code });
    this.state.diagnostics = this.state.diagnostics.slice(-80);
    await this.save();
  }

  remember(tab, reset = false) {
    if (tab.incognito) return;
    const existing = this.state.live[tab.id];
    const changed = !existing || existing.url !== tab.url;
    this.state.live[tab.id] = {
      url: tab.url || "",
      title: tab.title || "",
      lastUsed: reset || changed ? this.now() : lastUsed(tab, existing, this.signals.get(tab.id)),
      retryAfter: changed ? 0 : existing.retryAfter || 0
    };
  }

  reconcilePinned(tabs, restarted = false) {
    const livePinned = tabs.filter(tab => tab.pinned);
    const liveById = new Map(livePinned.map(tab => [tab.id, tab]));
    const matchedIds = new Set();
    const before = JSON.stringify({ folders: this.state.folders, pinnedItems: this.state.pinnedItems });

    const resolveRef = (ref, allowIdMatch) => {
      if (allowIdMatch && ref.tabId != null && liveById.has(ref.tabId) && !matchedIds.has(ref.tabId)) {
        const tab = liveById.get(ref.tabId);
        matchedIds.add(tab.id);
        return { tabId: tab.id, url: tab.url || ref.url };
      }
      return null;
    };

    const resolveByUrl = (ref) => {
      if (!ref.url) return null;
      const tab = livePinned.find(item => !matchedIds.has(item.id) && item.url === ref.url);
      if (!tab) return null;
      matchedIds.add(tab.id);
      return { tabId: tab.id, url: tab.url };
    };

    const allowId = !restarted;
    const folderIds = new Set(this.state.folders.map(folder => folder.id));

    // Pass 1: exact tabId match across top-level tabs and folder items.
    const staged = [];
    for (const node of this.state.pinnedItems) {
      if (node.type === "tab") {
        const resolved = resolveRef(node, allowId);
        staged.push({ type: "tab", resolved, raw: node });
      } else if (node.type === "folder" && folderIds.has(node.folderId)) {
        const stagedChildren = (node.items || []).map(child => ({
          resolved: resolveRef(child, allowId),
          raw: child
        }));
        staged.push({ type: "folder", folderId: node.folderId, children: stagedChildren });
      }
    }

    // Pass 2: URL fallback match for browser restarts / imported layouts.
    const nextPinnedItems = [];
    const seenFolderIds = new Set();
    for (const entry of staged) {
      if (entry.type === "tab") {
        const bound = entry.resolved || resolveByUrl(entry.raw);
        if (bound) nextPinnedItems.push({ type: "tab", tabId: bound.tabId, url: bound.url });
      } else if (entry.type === "folder" && !seenFolderIds.has(entry.folderId)) {
        seenFolderIds.add(entry.folderId);
        const items = [];
        for (const child of entry.children) {
          const bound = child.resolved || resolveByUrl(child.raw);
          if (bound) items.push({ tabId: bound.tabId, url: bound.url });
        }
        nextPinnedItems.push({ type: "folder", folderId: entry.folderId, items });
      }
    }

    // Preserve empty folders defined in state.folders.
    for (const folder of this.state.folders) {
      if (!seenFolderIds.has(folder.id)) {
        seenFolderIds.add(folder.id);
        nextPinnedItems.push({ type: "folder", folderId: folder.id, items: [] });
      }
    }

    // Append any newly pinned live tabs not yet in pinnedItems (preserves native order).
    for (const tab of livePinned) {
      if (!matchedIds.has(tab.id)) {
        matchedIds.add(tab.id);
        nextPinnedItems.push({ type: "tab", tabId: tab.id, url: tab.url || "" });
      }
    }

    this.state.pinnedItems = nextPinnedItems;
    const after = JSON.stringify({ folders: this.state.folders, pinnedItems: this.state.pinnedItems });
    return before !== after;
  }

  removeTabFromPinnedLayout(tabId) {
    let removed = false;
    const next = [];
    for (const node of this.state.pinnedItems) {
      if (node.type === "tab") {
        if (node.tabId === tabId) {
          removed = true;
          continue;
        }
        next.push(node);
      } else if (node.type === "folder") {
        const filtered = node.items.filter(item => item.tabId !== tabId);
        if (filtered.length !== node.items.length) removed = true;
        next.push({ ...node, items: filtered });
      }
    }
    this.state.pinnedItems = next;
    return removed;
  }

  flattenPinnedTabIds() {
    const ids = [];
    for (const node of this.state.pinnedItems) {
      if (node.type === "tab" && node.tabId != null) ids.push(node.tabId);
      else if (node.type === "folder") {
        for (const item of node.items) {
          if (item.tabId != null) ids.push(item.tabId);
        }
      }
    }
    return ids;
  }

  async syncPinnedChromeOrder() {
    const tabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito && tab.pinned);
    const tabById = new Map(tabs.map(tab => [tab.id, tab]));
    const orderedIds = this.flattenPinnedTabIds().filter(id => tabById.has(id));
    const byWindow = new Map();
    for (const id of orderedIds) {
      const tab = tabById.get(id);
      if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
      byWindow.get(tab.windowId).push(id);
    }
    for (const [windowId, ids] of byWindow) {
      for (let index = 0; index < ids.length; index++) {
        const current = await this.api.tabs.get(ids[index]).catch(() => null);
        if (current && current.pinned && (current.windowId !== windowId || current.index !== index)) {
          await this.api.tabs.move(ids[index], { windowId, index }).catch(() => {});
        }
      }
    }
  }

  async init() {
    await this.api.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    const stored = (await this.api.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
    const { state, migratedFrom } = migrateState(stored);
    this.state = state;
    const session = await this.api.storage.session.get("epoch");
    const epoch = session.epoch || this.uuid();
    if (!session.epoch) await this.api.storage.session.set({ epoch });
    const restarted = this.state.epoch !== epoch;
    if (!restarted) {
      for (const tabId of Object.values(this.state.activeByWindow || {})) this.signal(Number(tabId));
    }
    this.activeByWindow.clear();
    const tabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito);
    const ids = new Set(tabs.map(tab => tab.id));
    for (const archive of this.state.archives) {
      if (archive.status === "pending") {
        archive.status = !restarted && !ids.has(archive.tabId) ? "closed" : "interrupted";
      }
      if (archive.restoreStatus === "pending") archive.restoreStatus = "interrupted";
    }
    if (restarted) this.state.live = {};
    this.state.epoch = epoch;
    for (const tab of tabs) {
      this.remember(tab, restarted);
      if (tab.active) this.activeByWindow.set(tab.windowId, tab.id);
    }
    for (const tabId of Object.keys(this.state.live)) {
      if (!ids.has(Number(tabId))) delete this.state.live[tabId];
    }
    this.reconcilePinned(tabs, restarted);
    if (migratedFrom !== null) {
      this.state.diagnostics.push({ at: this.now(), code: `migrated:v${migratedFrom}->v${SCHEMA_VERSION}` });
      this.state.diagnostics = this.state.diagnostics.slice(-80);
    }
    await this.save();
    if (!(await this.api.alarms.get(ALARM_NAME))) {
      await this.api.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
    }
    await this.api.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false });
  }

  async model() {
    const tabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito);
    let changed = false;
    for (const tab of tabs) {
      const before = JSON.stringify(this.state.live[tab.id]);
      this.remember(tab);
      if (before !== JSON.stringify(this.state.live[tab.id])) changed = true;
    }
    if (this.reconcilePinned(tabs, false)) changed = true;
    if (changed) await this.save();

    const commands = await this.api.commands.getAll();
    const togglePinShortcut = commands.find(command => command.name === "toggle-pin")?.shortcut || "";
    const toggleDrawerShortcut = commands.find(command => command.name === "toggle-drawer")?.shortcut || "";
    const windowNumbers = new Map([...new Set(tabs.map(tab => tab.windowId))].map((windowId, index) => [windowId, index + 1]));

    const folderByTabId = new Map();
    const folderMap = new Map(this.state.folders.map(folder => [folder.id, folder]));
    const pinnedLayout = [];
    for (const node of this.state.pinnedItems) {
      if (node.type === "tab" && node.tabId != null) {
        pinnedLayout.push({ type: "tab", tabId: node.tabId });
      } else if (node.type === "folder" && folderMap.has(node.folderId)) {
        const tabIds = [];
        for (const item of node.items) {
          if (item.tabId != null) {
            folderByTabId.set(item.tabId, node.folderId);
            tabIds.push(item.tabId);
          }
        }
        pinnedLayout.push({
          type: "folder",
          folder: structuredClone(folderMap.get(node.folderId)),
          tabIds
        });
      }
    }

    return {
      version: "1.4.0",
      schemaVersion: this.state.version,
      settings: structuredClone(this.state.settings),
      folders: structuredClone(this.state.folders),
      pinnedLayout,
      tabs: tabs.map(tab => ({
        id: tab.id,
        windowId: tab.windowId,
        pinned: tab.pinned,
        active: tab.active,
        windowNumber: windowNumbers.get(tab.windowId),
        url: tab.url || "",
        title: tab.title || "无标题",
        favIconUrl: tab.favIconUrl || "",
        alias: this.state.aliases[tab.url] || "",
        folderId: folderByTabId.get(tab.id) || null,
        protectedPage: isProtectedUrl(tab.url),
        lastUsed: lastUsed(tab, this.state.live[tab.id], this.signals.get(tab.id)),
        protection: protectedReason(tab),
        due: eligible(tab, this.state.live[tab.id], this.state.settings, this.now(), this.signals.get(tab.id))
      })),
      archives: structuredClone(this.state.archives),
      shortcut: togglePinShortcut,
      shortcuts: {
        toggleDrawer: toggleDrawerShortcut,
        togglePin: togglePinShortcut
      },
      diagnostics: this.state.diagnostics.slice(-5)
    };
  }

  async touch(tabId) {
    try {
      const tab = await this.api.tabs.get(tabId);
      if (tab.incognito) return;
      const before = this.state.live[tabId];
      this.remember(tab);
      const after = this.state.live[tabId];
      let layoutChanged = false;
      if (!tab.pinned) {
        layoutChanged = this.removeTabFromPinnedLayout(tabId);
      } else {
        for (const node of this.state.pinnedItems) {
          if (node.type === "tab" && node.tabId === tabId && node.url !== tab.url) {
            node.url = tab.url || "";
            layoutChanged = true;
          } else if (node.type === "folder") {
            for (const item of node.items) {
              if (item.tabId === tabId && item.url !== tab.url) {
                item.url = tab.url || "";
                layoutChanged = true;
              }
            }
          }
        }
      }
      if (
        layoutChanged ||
        !before ||
        before.url !== after.url ||
        before.title !== after.title ||
        before.lastUsed !== after.lastUsed ||
        this.signals.has(tabId)
      ) {
        await this.save();
        if (this.signals.get(tabId) <= after.lastUsed) this.signals.delete(tabId);
      }
    } catch (error) {
      if (!String(error.message).includes("No tab")) throw error;
    }
  }

  async removed(tabId) {
    const known = this.state.live[tabId];
    delete this.state.live[tabId];
    this.signals.delete(tabId);
    const removedPinned = this.removeTabFromPinnedLayout(tabId);
    for (const [windowId, activeId] of this.activeByWindow) {
      if (activeId === tabId) this.activeByWindow.delete(windowId);
    }
    if (known || removedPinned) await this.save();
  }

  async togglePin(tabId) {
    const tab = tabId === undefined
      ? (await this.api.tabs.query({ active: true, lastFocusedWindow: true }))[0]
      : await this.api.tabs.get(tabId);
    if (!tab || tab.incognito) throw new Error("没有可操作的普通标签。");
    const updated = await this.api.tabs.update(tab.id, { pinned: !tab.pinned });
    this.signal(tab.id);
    this.remember(updated);
    if (!updated.pinned) {
      this.removeTabFromPinnedLayout(tab.id);
    } else {
      this.removeTabFromPinnedLayout(tab.id);
      this.state.pinnedItems.push({ type: "tab", tabId: updated.id, url: updated.url || "" });
    }
    await this.save();
    await this.log("pin-toggled");
  }

  async rename(tabId, title) {
    if (typeof title !== "string" || title.length > 120) throw new Error("名称最多 120 个字。");
    const tab = await this.api.tabs.get(tabId);
    if (tab.incognito || !webUrl(tab.url)) throw new Error("只能重命名普通网页。");
    if (title.trim()) this.state.aliases[tab.url] = title.trim();
    else delete this.state.aliases[tab.url];
    await this.save();
  }

  async createFolder({ name = "新建文件夹", tabId = null } = {}) {
    const folderName = safeFolderName(name);
    const folder = {
      id: this.uuid(),
      name: folderName,
      collapsed: false,
      createdAt: this.now()
    };
    const items = [];
    let insertAt = 0;

    if (tabId != null) {
      let tab = await this.api.tabs.get(tabId);
      if (tab.incognito) throw new Error("无痕标签无法加入文件夹。");
      if (!tab.pinned) {
        tab = await this.api.tabs.update(tabId, { pinned: true });
        this.signal(tabId);
        this.remember(tab);
      }
      const existingTopIndex = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.tabId === tabId);
      if (existingTopIndex >= 0) insertAt = existingTopIndex;
      this.removeTabFromPinnedLayout(tabId);
      items.push({ tabId: tab.id, url: tab.url || "" });
    }

    this.state.folders.push(folder);
    this.state.pinnedItems.splice(insertAt, 0, { type: "folder", folderId: folder.id, items });
    if (items.length) await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("folder-created");
    return folder;
  }

  async renameFolder(folderId, name) {
    const folder = this.state.folders.find(item => item.id === folderId);
    if (!folder) throw new Error("文件夹不存在。");
    folder.name = safeFolderName(name);
    await this.save();
    return folder;
  }

  async toggleFolder(folderId, collapsed) {
    const folder = this.state.folders.find(item => item.id === folderId);
    if (!folder) throw new Error("文件夹不存在。");
    folder.collapsed = typeof collapsed === "boolean" ? collapsed : !folder.collapsed;
    await this.save();
    return folder;
  }

  async dissolveFolder(folderId) {
    const folderIndex = this.state.folders.findIndex(item => item.id === folderId);
    if (folderIndex < 0) throw new Error("文件夹不存在。");
    const nodeIndex = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === folderId);
    let kept = 0;
    if (nodeIndex >= 0) {
      const node = this.state.pinnedItems[nodeIndex];
      const replacement = node.items.map(item => ({ type: "tab", tabId: item.tabId, url: item.url }));
      kept = replacement.length;
      this.state.pinnedItems.splice(nodeIndex, 1, ...replacement);
    }
    this.state.folders.splice(folderIndex, 1);
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("folder-dissolved");
    return { kept };
  }

  async moveToFolder({ tabId, folderId, anchorTabId = null, after = false }) {
    const folderNode = this.state.pinnedItems.find(node => node.type === "folder" && node.folderId === folderId);
    if (!folderNode) throw new Error("目标文件夹不存在。");
    let tab = await this.api.tabs.get(tabId);
    if (tab.incognito) throw new Error("无痕标签无法移入文件夹。");
    if (!tab.pinned) {
      tab = await this.api.tabs.update(tabId, { pinned: true });
      this.signal(tabId);
      this.remember(tab);
    }
    if (anchorTabId === tabId) return;
    this.removeTabFromPinnedLayout(tabId);
    const targetNode = this.state.pinnedItems.find(node => node.type === "folder" && node.folderId === folderId);
    const entry = { tabId: tab.id, url: tab.url || "" };
    if (anchorTabId != null) {
      const pos = targetNode.items.findIndex(item => item.tabId === anchorTabId);
      if (pos >= 0) targetNode.items.splice(pos + Number(after), 0, entry);
      else targetNode.items.push(entry);
    } else {
      targetNode.items.push(entry);
    }
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async removeFromFolder(tabId) {
    const tab = await this.api.tabs.get(tabId);
    if (tab.incognito) throw new Error("无痕标签无法操作。");
    const folderIndex = this.state.pinnedItems.findIndex(
      node => node.type === "folder" && node.items.some(item => item.tabId === tabId)
    );
    if (folderIndex < 0) return;
    this.removeTabFromPinnedLayout(tabId);
    this.state.pinnedItems.splice(folderIndex + 1, 0, { type: "tab", tabId: tab.id, url: tab.url || "" });
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async reorderFolder({ folderId, anchorKind, anchorId, after = false }) {
    const sourceIndex = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === folderId);
    if (sourceIndex < 0) throw new Error("文件夹不存在。");
    if (anchorKind === "folder" && anchorId === folderId) return;
    const [folderNode] = this.state.pinnedItems.splice(sourceIndex, 1);
    let insertIndex = this.state.pinnedItems.length;
    if (anchorKind === "folder" && anchorId != null) {
      const pos = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === anchorId);
      if (pos >= 0) insertIndex = pos + Number(after);
    } else if (anchorKind === "tab" && anchorId != null) {
      const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.tabId === anchorId);
      if (pos >= 0) insertIndex = pos + Number(after);
    }
    this.state.pinnedItems.splice(insertIndex, 0, folderNode);
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async place({ tabId, pinned, folderId = null, anchorId = null, anchorKind = "tab", after = false, windowId }) {
    if (typeof pinned !== "boolean") throw new Error("未识别的分区。");
    if (pinned && folderId) {
      return this.moveToFolder({ tabId, folderId, anchorTabId: anchorKind === "tab" ? anchorId : null, after });
    }
    if (anchorKind === "tab" && anchorId === tabId) return;

    let tab = await this.api.tabs.get(tabId);
    if (tab.incognito) throw new Error("无痕标签无法移动。");

    if (!pinned && anchorId != null) {
      const target = await this.api.tabs.get(anchorId);
      if (target.incognito || target.pinned !== pinned) throw new Error("目标已变化，请重新拖动。");
      windowId = target.windowId;
    } else if (pinned && anchorKind === "tab" && anchorId != null) {
      const target = await this.api.tabs.get(anchorId);
      if (target.incognito || !target.pinned) throw new Error("目标已变化，请重新拖动。");
      windowId = target.windowId;
    }

    windowId ??= tab.windowId;
    const destination = await this.api.tabs.query({ windowId });
    if (!destination.length || destination.some(item => item.incognito)) throw new Error("目标窗口不可用。");

    if (tab.pinned !== pinned) {
      tab = await this.api.tabs.update(tabId, { pinned });
      this.signal(tabId);
      this.remember(tab);
      await this.save();
    }

    if (pinned) {
      const tabs = (await this.api.tabs.query({})).filter(item => !item.incognito);
      this.reconcilePinned(tabs, false);
      this.removeTabFromPinnedLayout(tabId);
      let insertIndex = this.state.pinnedItems.length;
      if (anchorKind === "folder" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === anchorId);
        if (pos < 0) throw new Error("目标文件夹已变化，请重试。");
        insertIndex = pos + Number(after);
      } else if (anchorKind === "tab" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.tabId === anchorId);
        if (pos < 0) throw new Error("目标标签已移动，请重试。");
        insertIndex = pos + Number(after);
      }
      this.state.pinnedItems.splice(insertIndex, 0, { type: "tab", tabId: tab.id, url: tab.url || "" });
      if (tab.windowId !== windowId) {
        await this.api.tabs.move(tabId, { windowId, index: 0 });
      }
      await this.syncPinnedChromeOrder();
      await this.save();
      return;
    }

    this.removeTabFromPinnedLayout(tabId);
    const siblings = (await this.api.tabs.query({ windowId })).filter(item => item.id !== tabId);
    let index;
    if (anchorId != null) {
      const position = siblings.findIndex(item => item.id === anchorId && item.pinned === pinned);
      if (position < 0) throw new Error("目标标签已移动，请重试。");
      index = position + Number(after);
    } else {
      index = siblings.length;
    }
    if (tab.windowId !== windowId || tab.index !== index) {
      await this.api.tabs.move(tabId, { windowId, index });
    }
    await this.save();
  }

  async settings(patch) {
    if (!patch || typeof patch !== "object") throw new Error("设置无效。");
    const current = this.state.settings;
    const next = { ...current };

    if (patch.hours !== undefined) next.hours = safeHours(patch.hours);
    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== "boolean") throw new Error("设置无效。");
      if (patch.enabled && !current.enabled) {
        if (patch.confirmed !== true) throw new Error("请先明确确认开启自动清理。");
        for (const tab of await this.api.tabs.query({})) this.remember(tab, true);
      }
      next.enabled = patch.enabled;
    }
    if (patch.drawerMode !== undefined) next.drawerMode = safeDrawerMode(patch.drawerMode);
    if (patch.drawerPinned !== undefined) {
      if (typeof patch.drawerPinned !== "boolean") throw new Error("设置无效。");
      next.drawerPinned = patch.drawerPinned;
    }
    if (patch.hoverPeek !== undefined) {
      if (typeof patch.hoverPeek !== "boolean") throw new Error("设置无效。");
      next.hoverPeek = patch.hoverPeek;
    }
    if (patch.drawerWidth !== undefined) next.drawerWidth = safeDrawerWidth(patch.drawerWidth);

    this.state.settings = next;
    await this.save();
    return structuredClone(next);
  }

  exportData() {
    return {
      schema: BACKUP_SCHEMA,
      schemaVersion: SCHEMA_VERSION,
      appVersion: "1.4.0",
      exportedAt: new Date(this.now()).toISOString(),
      settings: structuredClone(this.state.settings),
      aliases: structuredClone(this.state.aliases),
      folders: structuredClone(this.state.folders),
      pinnedItems: this.state.pinnedItems.map(node => (
        node.type === "folder"
          ? { type: "folder", folderId: node.folderId, items: node.items.map(({ url }) => ({ url })) }
          : { type: "tab", url: node.url }
      )),
      archives: structuredClone(this.state.archives)
    };
  }

  async importData(payload, { mode = "merge" } = {}) {
    const validated = validateBackupPayload(payload);
    const tabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito);

    if (mode === "replace") {
      this.state.aliases = { ...validated.aliases };
      this.state.folders = structuredClone(validated.folders);
      this.state.pinnedItems = structuredClone(validated.pinnedItems);
      this.state.archives = structuredClone(validated.archives);
    } else {
      Object.assign(this.state.aliases, validated.aliases);
      const existingFolderIds = new Set(this.state.folders.map(item => item.id));
      for (const folder of validated.folders) {
        if (!existingFolderIds.has(folder.id)) {
          this.state.folders.push(structuredClone(folder));
          existingFolderIds.add(folder.id);
        }
      }
      const importedFolderUrls = new Set();
      for (const node of validated.pinnedItems) {
        if (node.type === "folder") {
          for (const item of node.items || []) importedFolderUrls.add(item.url);
        }
      }
      if (importedFolderUrls.size) {
        this.state.pinnedItems = this.state.pinnedItems.filter(
          node => !(node.type === "tab" && importedFolderUrls.has(node.url))
        );
      }
      const existingNodeFolderIds = new Set(
        this.state.pinnedItems.filter(node => node.type === "folder").map(node => node.folderId)
      );
      for (const node of validated.pinnedItems) {
        if (node.type === "folder" && !existingNodeFolderIds.has(node.folderId)) {
          this.state.pinnedItems.push(structuredClone(node));
          existingNodeFolderIds.add(node.folderId);
        }
      }
      const existingArchiveIds = new Set(this.state.archives.map(item => item.id));
      for (const archive of validated.archives) {
        if (!existingArchiveIds.has(archive.id)) {
          this.state.archives.push(structuredClone(archive));
          existingArchiveIds.add(archive.id);
        }
      }
      this.state.archives.sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));
    }

    const enabling = validated.settings.enabled === true && !this.state.settings.enabled;
    this.state.settings = { ...this.state.settings, ...validated.settings };
    if (enabling) {
      for (const tab of tabs) this.remember(tab, true);
    }

    this.reconcilePinned(tabs, true);
    await this.save();
    await this.log(`import:${mode}`);
    return {
      aliases: Object.keys(validated.aliases).length,
      folders: validated.folders.length,
      archives: validated.archives.length
    };
  }

  async sweep() {
    if (!this.state.settings.enabled) return { closed: 0, failed: 0 };
    return this.archiveMatching(
      (tab) => eligible(tab, this.state.live[tab.id], this.state.settings, this.now(), this.signals.get(tab.id)),
      20
    );
  }

  async clear(entries) {
    if (!Array.isArray(entries)) throw new Error("请选择要归档的标签。");
    const targets = new Map(entries.map(entry => [entry.id, entry.url]));
    return this.archiveMatching(tab => targets.get(tab.id) === tab.url && !protectedReason(tab), targets.size);
  }

  async archiveMatching(matches, limit) {
    const tabs = await this.api.tabs.query({});
    let closed = 0;
    let failed = 0;
    let processed = 0;
    for (const candidate of tabs) {
      if (!matches(candidate)) continue;
      if (++processed > limit) break;
      const archive = {
        id: this.uuid(),
        tabId: candidate.id,
        epoch: this.state.epoch,
        url: candidate.url,
        title: candidate.title || candidate.url,
        alias: this.state.aliases[candidate.url] || "",
        lastUsed: lastUsed(candidate, this.state.live[candidate.id], this.signals.get(candidate.id)),
        archivedAt: this.now(),
        status: "pending"
      };
      this.state.archives.unshift(archive);
      await this.save();
      let tab;
      try {
        tab = await this.api.tabs.get(candidate.id);
      } catch {
        archive.status = "interrupted";
        await this.save();
        continue;
      }
      if (tab.url !== candidate.url || !matches(tab)) {
        this.state.archives = this.state.archives.filter(entry => entry.id !== archive.id);
        await this.save();
        continue;
      }
      try {
        await this.api.tabs.remove(tab.id);
        let stillOpen;
        try { stillOpen = await this.api.tabs.get(tab.id); } catch {}
        if (stillOpen) throw new Error("Tab still open");
      } catch {
        archive.status = "failed";
        this.remember(tab);
        this.state.live[tab.id].retryAfter = this.now() + 3600000;
        failed++;
        await this.save();
        continue;
      }
      archive.status = "closed";
      delete this.state.live[tab.id];
      closed++;
      await this.save();
    }
    if (closed || failed) await this.log(`sweep:closed=${closed},failed=${failed}`);
    return { closed, failed };
  }

  async restore(archiveId) {
    const archive = this.state.archives.find(entry => entry.id === archiveId);
    if (!archive || !webUrl(archive.url)) throw new Error("这条归档无法恢复。");
    if (archive.restoreStatus === "restored") {
      try {
        const tab = await this.api.tabs.get(archive.restoredTabId);
        if (this.state.epoch === archive.restoredEpoch && tab.url === archive.url) {
          await this.api.tabs.update(tab.id, { active: true });
          await this.api.windows.update(tab.windowId, { focused: true });
          return;
        }
      } catch {}
    }
    if (archive.epoch === this.state.epoch && ["pending", "failed", "interrupted"].includes(archive.status)) {
      let original;
      try { original = await this.api.tabs.get(archive.tabId); } catch {}
      if (original?.url === archive.url) {
        await this.api.tabs.update(original.id, { active: true });
        await this.api.windows.update(original.windowId, { focused: true });
        this.signal(original.id);
        this.remember(original, true);
        await this.save();
        return;
      }
    }
    archive.restoreStatus = "pending";
    await this.save();
    let restored;
    try {
      restored = await this.api.tabs.create({ url: archive.url, active: true });
    } catch {
      archive.restoreStatus = "failed";
      await this.save();
      throw new Error("恢复失败，归档仍然保留，请稍后再试。");
    }
    if (archive.alias) this.state.aliases[archive.url] = archive.alias;
    this.signal(restored.id);
    this.remember(restored, true);
    archive.restoreStatus = "restored";
    archive.restoredAt = this.now();
    archive.restoredTabId = restored.id;
    archive.restoredEpoch = this.state.epoch;
    await this.save();
  }

  async handle(message) {
    switch (message.type) {
      case "model": return this.model();
      case "pin": return this.togglePin(message.tabId);
      case "place": return this.place(message);
      case "createFolder": return this.createFolder(message);
      case "renameFolder": return this.renameFolder(message.folderId, message.name);
      case "toggleFolder": return this.toggleFolder(message.folderId, message.collapsed);
      case "dissolveFolder": return this.dissolveFolder(message.folderId);
      case "moveToFolder": return this.moveToFolder(message);
      case "removeFromFolder": return this.removeFromFolder(message.tabId);
      case "reorderFolder": return this.reorderFolder(message);
      case "clear": return this.clear(message.entries);
      case "rename": return this.rename(message.tabId, message.title);
      case "settings": return this.settings(message);
      case "export": return this.exportData();
      case "import": return this.importData(message.payload, { mode: message.mode || "merge" });
      case "sweep": return this.sweep();
      case "restore": return this.restore(message.archiveId);
      case "newTab": {
        const opts = message.url ? { url: message.url } : {};
        return this.api.tabs.create(opts);
      }
      case "closeTab": {
        return this.api.tabs.remove(message.tabId);
      }
      case "moveToNewWindow": {
        return this.api.windows.create({ tabId: message.tabId });
      }
      case "focus": {
        const tab = await this.api.tabs.get(message.tabId);
        await this.api.tabs.update(tab.id, { active: true });
        await this.api.windows.update(tab.windowId, { focused: true });
        return;
      }
      default: throw new Error("不支持的操作。");
    }
  }
}
