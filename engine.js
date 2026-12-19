import {
  ALARM_NAME,
  APP_VERSION,
  BACKUP_SCHEMA,
  PINNED_GROUP_COLOR,
  PINNED_GROUP_TITLE,
  SCHEMA_VERSION,
  STORAGE_KEY,
  UNDO_CLEAR_WINDOW_MS,
  eligible,
  isProtectedUrl,
  lastUsed,
  migrateState,
  protectedReason,
  safeDrawerMode,
  safeDrawerOpacity,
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
    this.pinnedGroupIds = new Map();
    this.state = null;
    this.lastClear = null;
  }

  hasTabGroupApi() {
    return Boolean(this.api.tabs?.group && this.api.tabGroups?.update);
  }

  isManagedPinnedTab(tabId) {
    if (tabId == null) return false;
    return Boolean(this.findFavoriteByTabId(tabId) || this.findPinnedEntry({ tabId }));
  }

  onTabGroupRemoved(groupId) {
    for (const [windowId, gid] of this.pinnedGroupIds) {
      if (gid === groupId) this.pinnedGroupIds.delete(windowId);
    }
  }

  async findPinnedGroupId(windowId) {
    if (!this.hasTabGroupApi()) return null;
    const cached = this.pinnedGroupIds.get(windowId);
    if (cached != null && this.api.tabGroups.get) {
      const existing = await this.api.tabGroups.get(cached).catch(() => null);
      if (existing && existing.windowId === windowId) return cached;
      this.pinnedGroupIds.delete(windowId);
    }
    if (this.api.tabGroups.query) {
      const groups = await this.api.tabGroups.query({ windowId }).catch(() => []);
      const matched = groups.find(g => g.title === PINNED_GROUP_TITLE);
      if (matched) {
        this.pinnedGroupIds.set(windowId, matched.id);
        return matched.id;
      }
    }
    return null;
  }

  async syncPinnedGroupCollapse(windowId, activeTabId = null) {
    if (!this.hasTabGroupApi() || windowId == null) return;
    const groupId = await this.findPinnedGroupId(windowId);
    if (groupId == null) return;
    let activeId = activeTabId;
    if (activeId == null) {
      const activeTabs = await this.api.tabs.query({ windowId, active: true }).catch(() => []);
      activeId = activeTabs[0]?.id ?? null;
    }
    if (activeId != null && this.isManagedPinnedTab(activeId)) return;
    const group = this.api.tabGroups.get ? await this.api.tabGroups.get(groupId).catch(() => null) : null;
    if (group && group.collapsed) return;
    await this.api.tabGroups.update(groupId, { collapsed: true }).catch(() => {});
  }

  async ungroupManagedTab(tabId) {
    if (tabId == null) return null;
    let tab = await this.api.tabs.get(tabId).catch(() => null);
    if (!tab || tab.incognito) return tab;
    if (tab.pinned) {
      tab = await this.api.tabs.update(tabId, { pinned: false }).catch(() => tab);
    }
    if (this.api.tabs?.ungroup && tab.groupId != null && tab.groupId !== -1) {
      await this.api.tabs.ungroup(tabId).catch(() => {});
      tab = await this.api.tabs.get(tabId).catch(() => tab);
    }
    this.signal(tabId);
    if (tab) this.remember(tab);
    return tab;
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

  makePinnedEntry(tab, pinnedUrlOverride = null, idOverride = null) {
    const url = tab.url || "";
    return {
      id: idOverride || this.uuid(),
      tabId: tab.id,
      pinnedUrl: pinnedUrlOverride || url,
      url,
      title: tab.title || "",
      favIconUrl: tab.favIconUrl || "",
      sleeping: false
    };
  }

  findFavoriteByTabId(tabId) {
    return (this.state.favorites || []).find(item => item.tabId === tabId) || null;
  }

  findFavoriteById(favoriteId) {
    return (this.state.favorites || []).find(item => item.id === favoriteId) || null;
  }

  findPinnedEntry({ pinnedId = null, tabId = null } = {}, list = this.state.pinnedItems, folderId = null) {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.type === "folder") {
        const found = this.findPinnedEntry({ pinnedId, tabId }, node.items || [], node.folderId);
        if (found) return found;
      } else if ((pinnedId && node.id === pinnedId) || (tabId != null && node.tabId === tabId)) {
        return { entry: node, folderId, list, index: i };
      }
    }
    return null;
  }

  findFolderLocation(folderId, list = this.state.pinnedItems, parentFolderId = null) {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.type !== "folder") continue;
      if (node.folderId === folderId) {
        return { node, parentFolderId, list, index: i };
      }
      const found = this.findFolderLocation(folderId, node.items || [], node.folderId);
      if (found) return found;
    }
    return null;
  }

  containsFolder(folderNode, targetFolderId) {
    if (!folderNode || folderNode.type !== "folder") return false;
    if (folderNode.folderId === targetFolderId) return true;
    for (const child of folderNode.items || []) {
      if (child.type === "folder" && this.containsFolder(child, targetFolderId)) return true;
    }
    return false;
  }

  findAnchorIndex(list, { anchorKind = null, anchorId = null, after = false } = {}) {
    if (anchorId == null) return list.length;
    let pos = -1;
    if (anchorKind === "folder") {
      pos = list.findIndex(node => node.type === "folder" && node.folderId === anchorId);
    } else if (anchorKind === "pinned") {
      pos = list.findIndex(node => node.type !== "folder" && node.id === anchorId);
    } else if (anchorKind === "tab") {
      pos = list.findIndex(node => node.type !== "folder" && node.tabId === anchorId);
    }
    return pos >= 0 ? pos + Number(after) : list.length;
  }

  removeFavoriteByTabId(tabId) {
    const before = this.state.favorites.length;
    this.state.favorites = this.state.favorites.filter(item => item.tabId !== tabId);
    return this.state.favorites.length !== before;
  }

  reconcilePinned(tabs, restarted = false) {
    const livePinned = tabs.filter(tab => tab.pinned);
    const liveById = new Map(tabs.map(tab => [tab.id, tab]));
    const matchedIds = new Set();
    const before = JSON.stringify({
      favorites: this.state.favorites,
      folders: this.state.folders,
      pinnedItems: this.state.pinnedItems
    });

    const allowId = !restarted;

    const matchById = (ref) => {
      if (allowId && ref.tabId != null && liveById.has(ref.tabId) && !matchedIds.has(ref.tabId)) {
        const tab = liveById.get(ref.tabId);
        matchedIds.add(tab.id);
        return tab;
      }
      return null;
    };

    const matchByUrl = (ref) => {
      const targets = [ref.url, ref.pinnedUrl].filter(Boolean);
      if (!targets.length) return null;
      const tab =
        tabs.find(item => !matchedIds.has(item.id) && (item.pinned || (item.groupId != null && item.groupId !== -1)) && targets.includes(item.url)) ||
        tabs.find(item => !matchedIds.has(item.id) && targets.includes(item.url));
      if (!tab) return null;
      matchedIds.add(tab.id);
      return tab;
    };

    // Reconcile Favorites first (never drop unloaded/sleeping favorites!)
    const stagedFavs = (this.state.favorites || []).map(fav => ({
      raw: fav,
      resolved: matchById(fav)
    }));
    const nextFavorites = [];
    for (const item of stagedFavs) {
      const tab = item.resolved || matchByUrl(item.raw);
      const pinnedUrl = item.raw.pinnedUrl || item.raw.url || tab?.url || "";
      if (!pinnedUrl) continue;
      if (tab) {
        nextFavorites.push({
          id: item.raw.id || this.uuid(),
          tabId: tab.id,
          pinnedUrl,
          url: tab.url || pinnedUrl,
          title: tab.title || item.raw.title || "",
          favIconUrl: tab.favIconUrl || item.raw.favIconUrl || ""
        });
      } else {
        nextFavorites.push({
          id: item.raw.id || this.uuid(),
          tabId: null,
          pinnedUrl,
          url: pinnedUrl,
          title: item.raw.title || "",
          favIconUrl: item.raw.favIconUrl || ""
        });
      }
    }
    this.state.favorites = nextFavorites;

    // Pass 1: exact tabId match across arbitrarily nested folders and tabs.
    const folderIds = new Set(this.state.folders.map(folder => folder.id));
    const stageList = (list) => {
      const out = [];
      for (const node of Array.isArray(list) ? list : []) {
        if (node.type === "folder" && folderIds.has(node.folderId)) {
          out.push({ type: "folder", folderId: node.folderId, children: stageList(node.items) });
        } else if (node.type !== "folder") {
          out.push({ type: "tab", resolved: matchById(node), raw: node });
        }
      }
      return out;
    };
    const staged = stageList(this.state.pinnedItems);

    const bindOrSleep = (raw, resolved) => {
      const tab = resolved || matchByUrl(raw);
      const pinnedUrl = raw.pinnedUrl || raw.url || tab?.url || "";
      if (tab) {
        return {
          id: raw.id || this.uuid(),
          tabId: tab.id,
          pinnedUrl,
          url: tab.url || pinnedUrl,
          title: tab.title || raw.title || "",
          favIconUrl: tab.favIconUrl || raw.favIconUrl || "",
          sleeping: false
        };
      }
      // Preserve Sleeping Pinned entries in-place when they have a valid URL!
      if (pinnedUrl) {
        return {
          id: raw.id || this.uuid(),
          tabId: null,
          pinnedUrl,
          url: pinnedUrl,
          title: raw.title || "",
          favIconUrl: raw.favIconUrl || "",
          sleeping: true
        };
      }
      return null;
    };

    // Pass 2: URL fallback match for browser restarts / imported layouts; unmatched stay sleeping.
    const seenFolderIds = new Set();
    const resolveList = (list) => {
      const out = [];
      for (const entry of list) {
        if (entry.type === "folder") {
          if (seenFolderIds.has(entry.folderId)) continue;
          seenFolderIds.add(entry.folderId);
          out.push({ type: "folder", folderId: entry.folderId, items: resolveList(entry.children) });
        } else {
          const bound = bindOrSleep(entry.raw, entry.resolved);
          if (bound) out.push({ type: "tab", ...bound });
        }
      }
      return out;
    };
    const nextPinnedItems = resolveList(staged);

    // Preserve empty folders defined in state.folders.
    for (const folder of this.state.folders) {
      if (!seenFolderIds.has(folder.id)) {
        seenFolderIds.add(folder.id);
        nextPinnedItems.push({ type: "folder", folderId: folder.id, items: [] });
      }
    }

    // Append any newly pinned live tabs not yet in favorites or pinnedItems (preserves native order).
    for (const tab of livePinned) {
      if (!matchedIds.has(tab.id)) {
        matchedIds.add(tab.id);
        nextPinnedItems.push({ type: "tab", ...this.makePinnedEntry(tab) });
      }
    }

    this.state.pinnedItems = nextPinnedItems;
    const after = JSON.stringify({
      favorites: this.state.favorites,
      folders: this.state.folders,
      pinnedItems: this.state.pinnedItems
    });
    return before !== after;
  }

  removeTabFromPinnedLayout(tabId, pinnedId = null) {
    let removed = false;
    const filterList = (list) => {
      const next = [];
      for (const node of Array.isArray(list) ? list : []) {
        if (node.type === "folder") {
          next.push({ ...node, items: filterList(node.items) });
        } else if ((tabId != null && node.tabId === tabId) || (pinnedId && node.id === pinnedId)) {
          removed = true;
        } else {
          next.push(node);
        }
      }
      return next;
    };
    this.state.pinnedItems = filterList(this.state.pinnedItems);
    return removed;
  }

  flattenPinnedTabIds() {
    const ids = [];
    for (const fav of this.state.favorites || []) {
      if (fav.tabId != null) ids.push(fav.tabId);
    }
    const walk = (list) => {
      for (const node of Array.isArray(list) ? list : []) {
        if (node.type === "folder") walk(node.items);
        else if (node.tabId != null) ids.push(node.tabId);
      }
    };
    walk(this.state.pinnedItems);
    return ids;
  }

  async syncPinnedChromeOrder() {
    const allTabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito);
    if (!this.hasTabGroupApi()) {
      const tabById = new Map(allTabs.filter(tab => tab.pinned).map(tab => [tab.id, tab]));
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
      return;
    }

    const tabById = new Map(allTabs.map(tab => [tab.id, tab]));
    const orderedIds = this.flattenPinnedTabIds().filter(id => tabById.has(id));
    const managedSet = new Set(orderedIds);
    const byWindow = new Map();
    for (const id of orderedIds) {
      const tab = tabById.get(id);
      if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
      byWindow.get(tab.windowId).push(id);
    }

    for (const windowId of [...this.pinnedGroupIds.keys()]) {
      if (!byWindow.has(windowId)) this.pinnedGroupIds.delete(windowId);
    }

    for (const [windowId, ids] of byWindow) {
      for (const id of ids) {
        const tab = tabById.get(id);
        if (tab?.pinned) {
          const updated = await this.api.tabs.update(id, { pinned: false }).catch(() => tab);
          if (updated) tabById.set(id, updated);
        }
      }

      let groupId = await this.findPinnedGroupId(windowId);
      const groupOptions = groupId != null
        ? { groupId, tabIds: ids }
        : { tabIds: ids, createProperties: { windowId } };
      try {
        groupId = await this.api.tabs.group(groupOptions);
      } catch {
        groupId = await this.api.tabs.group({ tabIds: ids, createProperties: { windowId } }).catch(() => null);
      }
      if (groupId == null) continue;
      this.pinnedGroupIds.set(windowId, groupId);

      const currentTabsInWin = (await this.api.tabs.query({ windowId })).filter(t => !t.incognito);
      const nativePinnedCount = currentTabsInWin.filter(t => t.pinned && !managedSet.has(t.id)).length;
      if (this.api.tabGroups.move) {
        await this.api.tabGroups.move(groupId, { windowId, index: nativePinnedCount }).catch(() => {});
      }
      for (let i = 0; i < ids.length; i++) {
        const targetIndex = nativePinnedCount + i;
        const current = await this.api.tabs.get(ids[i]).catch(() => null);
        if (current && (current.windowId !== windowId || current.index !== targetIndex)) {
          await this.api.tabs.move(ids[i], { windowId, index: targetIndex }).catch(() => {});
        }
      }

      const activeTab = currentTabsInWin.find(t => t.active);
      const activeInGroup = Boolean(activeTab && managedSet.has(activeTab.id));
      const updatePatch = {
        title: PINNED_GROUP_TITLE,
        color: PINNED_GROUP_COLOR
      };
      if (!activeInGroup) updatePatch.collapsed = true;
      await this.api.tabGroups.update(groupId, updatePatch).catch(() => {});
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
    await this.syncPinnedChromeOrder();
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

  resolveAlias(url, pinnedUrl = "") {
    return this.state.aliases[url] || (pinnedUrl ? this.state.aliases[pinnedUrl] : "") || "";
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
    const tabsById = new Map(tabs.map(tab => [tab.id, tab]));

    const favoriteByTabId = new Map();
    const favorites = (this.state.favorites || []).map(fav => {
      const liveTab = fav.tabId != null ? tabsById.get(fav.tabId) : null;
      if (liveTab) favoriteByTabId.set(liveTab.id, fav.id);
      const currentUrl = liveTab?.url || fav.pinnedUrl || fav.url;
      const drifted = Boolean(liveTab && fav.pinnedUrl && currentUrl !== fav.pinnedUrl);
      return {
        id: fav.id,
        tabId: liveTab ? liveTab.id : null,
        windowId: liveTab ? liveTab.windowId : null,
        pinnedUrl: fav.pinnedUrl || fav.url,
        url: currentUrl,
        title: liveTab?.title || fav.title || fav.pinnedUrl || "无标题",
        alias: this.resolveAlias(currentUrl, fav.pinnedUrl),
        favIconUrl: liveTab?.favIconUrl || fav.favIconUrl || "",
        loaded: Boolean(liveTab),
        sleeping: !liveTab,
        active: Boolean(liveTab?.active),
        drifted
      };
    });

    const folderByTabId = new Map();
    const pinnedMetaByTabId = new Map();
    const folderMap = new Map(this.state.folders.map(folder => [folder.id, folder]));

    const serializePinnedEntry = (entry, folderId = null) => {
      const liveTab = entry.tabId != null ? tabsById.get(entry.tabId) : null;
      const currentUrl = liveTab?.url || entry.url || entry.pinnedUrl;
      const pinnedUrl = entry.pinnedUrl || currentUrl;
      const drifted = Boolean(liveTab && pinnedUrl && currentUrl !== pinnedUrl);
      if (liveTab) {
        if (folderId) folderByTabId.set(liveTab.id, folderId);
        pinnedMetaByTabId.set(liveTab.id, { pinnedId: entry.id, pinnedUrl, drifted });
      }
      return {
        pinnedId: entry.id,
        tabId: liveTab ? liveTab.id : null,
        windowId: liveTab ? liveTab.windowId : null,
        folderId,
        sleeping: !liveTab,
        active: Boolean(liveTab?.active),
        pinnedUrl,
        url: currentUrl,
        title: liveTab?.title || entry.title || pinnedUrl || "无标题",
        alias: this.resolveAlias(currentUrl, pinnedUrl),
        favIconUrl: liveTab?.favIconUrl || entry.favIconUrl || "",
        drifted
      };
    };

    const serializeNodes = (list, parentFolderId = null) => {
      const layout = [];
      const tabIds = [];
      let totalTabCount = 0;
      for (const node of Array.isArray(list) ? list : []) {
        if (node.type === "folder") {
          if (!folderMap.has(node.folderId)) continue;
          const childResult = serializeNodes(node.items, node.folderId);
          layout.push({
            type: "folder",
            folder: structuredClone(folderMap.get(node.folderId)),
            parentFolderId,
            tabIds: childResult.tabIds,
            totalTabCount: childResult.totalTabCount,
            items: childResult.layout
          });
          tabIds.push(...childResult.tabIds);
          totalTabCount += childResult.totalTabCount;
        } else {
          const serialized = serializePinnedEntry(node, parentFolderId);
          layout.push({ type: "tab", ...serialized });
          if (serialized.tabId != null) tabIds.push(serialized.tabId);
          totalTabCount += 1;
        }
      }
      return { layout, tabIds, totalTabCount };
    };
    const pinnedLayout = serializeNodes(this.state.pinnedItems, null).layout;

    const now = this.now();
    let undoClear = null;
    if (this.lastClear) {
      if (now < this.lastClear.expiresAt) {
        undoClear = {
          id: this.lastClear.id,
          count: this.lastClear.items.length,
          windowId: this.lastClear.windowId,
          expiresAt: this.lastClear.expiresAt,
          remainingMs: Math.max(0, this.lastClear.expiresAt - now)
        };
      } else {
        this.lastClear = null;
      }
    }

    return {
      version: APP_VERSION,
      schemaVersion: this.state.version,
      settings: structuredClone(this.state.settings),
      favorites,
      folders: structuredClone(this.state.folders),
      pinnedLayout,
      tabs: tabs.map(tab => {
        const pinnedMeta = pinnedMetaByTabId.get(tab.id);
        const isManaged = Boolean(pinnedMeta || favoriteByTabId.has(tab.id));
        return {
          id: tab.id,
          windowId: tab.windowId,
          pinned: Boolean(tab.pinned || isManaged),
          active: tab.active,
          windowNumber: windowNumbers.get(tab.windowId),
          url: tab.url || "",
          title: tab.title || "无标题",
          favIconUrl: tab.favIconUrl || "",
          alias: this.resolveAlias(tab.url || "", pinnedMeta?.pinnedUrl || ""),
          folderId: folderByTabId.get(tab.id) || null,
          favoriteId: favoriteByTabId.get(tab.id) || null,
          pinnedId: pinnedMeta?.pinnedId || null,
          pinnedUrl: pinnedMeta?.pinnedUrl || "",
          drifted: Boolean(pinnedMeta?.drifted),
          protectedPage: isProtectedUrl(tab.url),
          lastUsed: lastUsed(tab, this.state.live[tab.id], this.signals.get(tab.id)),
          protection: protectedReason(tab, isManaged),
          due: eligible(tab, this.state.live[tab.id], this.state.settings, now, this.signals.get(tab.id), isManaged)
        };
      }),
      archives: structuredClone(this.state.archives),
      undoClear,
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
      let needsGroupSync = false;
      const fav = this.findFavoriteByTabId(tabId);
      const foundPinned = fav ? null : this.findPinnedEntry({ tabId });
      if (fav) {
        const nextUrl = tab.url || fav.url;
        const nextTitle = tab.title || fav.title;
        const nextIcon = tab.favIconUrl || fav.favIconUrl;
        if (fav.url !== nextUrl || fav.title !== nextTitle || fav.favIconUrl !== nextIcon) {
          fav.url = nextUrl;
          fav.title = nextTitle;
          fav.favIconUrl = nextIcon;
          if (!fav.pinnedUrl && nextUrl) fav.pinnedUrl = nextUrl;
          layoutChanged = true;
        }
        if (this.hasTabGroupApi() && tab.pinned) needsGroupSync = true;
      } else if (foundPinned) {
        const { entry } = foundPinned;
        const nextUrl = tab.url || entry.url;
        const nextTitle = tab.title || entry.title;
        const nextIcon = tab.favIconUrl || entry.favIconUrl;
        if (entry.url !== nextUrl || entry.title !== nextTitle || entry.favIconUrl !== nextIcon || entry.sleeping) {
          // Keep entry.pinnedUrl immutable so ↺ reset works after in-tab navigation!
          entry.url = nextUrl;
          entry.title = nextTitle;
          entry.favIconUrl = nextIcon;
          if (!entry.pinnedUrl && nextUrl) entry.pinnedUrl = nextUrl;
          entry.sleeping = false;
          layoutChanged = true;
        }
        if (this.hasTabGroupApi() && tab.pinned) needsGroupSync = true;
      } else if (tab.pinned) {
        // User natively pinned a tab in Chrome -> absorb into Pinned and move into tab group.
        this.state.pinnedItems.push({ type: "tab", ...this.makePinnedEntry(tab) });
        layoutChanged = true;
        needsGroupSync = true;
      }
      if (needsGroupSync) {
        await this.syncPinnedChromeOrder();
      } else if (tab.active && !fav && !foundPinned) {
        await this.syncPinnedGroupCollapse(tab.windowId, tabId);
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

    // Arc behavior: closing a Favorite or Pinned Chrome tab puts it to SLEEP instead of deleting!
    let stateChanged = false;
    const fav = this.findFavoriteByTabId(tabId);
    if (fav) {
      fav.tabId = null;
      fav.url = fav.pinnedUrl || fav.url;
      stateChanged = true;
    }

    const foundPinned = this.findPinnedEntry({ tabId });
    if (foundPinned) {
      foundPinned.entry.tabId = null;
      foundPinned.entry.sleeping = true;
      foundPinned.entry.url = foundPinned.entry.pinnedUrl || foundPinned.entry.url;
      stateChanged = true;
    }

    for (const [windowId, activeId] of this.activeByWindow) {
      if (activeId === tabId) this.activeByWindow.delete(windowId);
    }
    if (known || stateChanged) await this.save();
  }

  async togglePin(tabId) {
    const tab = tabId === undefined
      ? (await this.api.tabs.query({ active: true, lastFocusedWindow: true }))[0]
      : await this.api.tabs.get(tabId);
    if (!tab || tab.incognito) throw new Error("没有可操作的普通标签。");
    const currentlyPinned = Boolean(tab.pinned || this.isManagedPinnedTab(tab.id));
    if (currentlyPinned) {
      this.removeFavoriteByTabId(tab.id);
      this.removeTabFromPinnedLayout(tab.id);
      await this.ungroupManagedTab(tab.id);
      await this.syncPinnedChromeOrder();
    } else {
      this.removeTabFromPinnedLayout(tab.id);
      this.state.pinnedItems.push({ type: "tab", ...this.makePinnedEntry(tab) });
      if (!this.hasTabGroupApi()) {
        const updated = await this.api.tabs.update(tab.id, { pinned: true });
        this.signal(tab.id);
        this.remember(updated);
      } else {
        this.signal(tab.id);
        this.remember(tab);
        await this.syncPinnedChromeOrder();
      }
    }
    await this.save();
    await this.log("pin-toggled");
  }

  async sleepPinned({ pinnedId = null, tabId = null } = {}) {
    const found = this.findPinnedEntry({ pinnedId, tabId });
    if (!found) {
      if (tabId != null) {
        const fav = this.findFavoriteByTabId(tabId);
        if (fav) return this.sleepFavorite({ favoriteId: fav.id });
        await this.api.tabs.remove(tabId).catch(() => {});
      }
      return { slept: false };
    }
    const { entry } = found;
    const liveTabId = entry.tabId;
    if (liveTabId != null) {
      try {
        const liveTab = await this.api.tabs.get(liveTabId);
        if (liveTab) {
          if (!entry.pinnedUrl && liveTab.url) entry.pinnedUrl = liveTab.url;
          if (liveTab.title) entry.title = liveTab.title;
          if (liveTab.favIconUrl) entry.favIconUrl = liveTab.favIconUrl;
        }
      } catch {}
    }
    entry.tabId = null;
    entry.sleeping = true;
    entry.url = entry.pinnedUrl || entry.url;
    await this.save();
    if (liveTabId != null) {
      await this.api.tabs.remove(liveTabId).catch(() => {});
      delete this.state.live[liveTabId];
      this.signals.delete(liveTabId);
      await this.save();
    }
    await this.log("pinned-slept");
    return { slept: true, pinnedId: entry.id };
  }

  async wakePinned({ pinnedId }) {
    const found = this.findPinnedEntry({ pinnedId });
    if (!found) throw new Error("固定标签不存在。");
    const { entry } = found;
    if (!entry.sleeping && entry.tabId != null) {
      try {
        const existing = await this.api.tabs.get(entry.tabId);
        await this.api.tabs.update(existing.id, { active: true });
        await this.api.windows.update(existing.windowId, { focused: true }).catch(() => {});
        return { tabId: existing.id, woken: false };
      } catch {}
    }
    const targetUrl = entry.pinnedUrl || entry.url;
    if (!targetUrl) throw new Error("没有可恢复的地址。");
    const created = await this.api.tabs.create({ url: targetUrl, pinned: !this.hasTabGroupApi(), active: true });
    entry.tabId = created.id;
    entry.sleeping = false;
    entry.url = created.url || targetUrl;
    if (created.title && created.title !== "Original") entry.title = created.title;
    if (created.favIconUrl) entry.favIconUrl = created.favIconUrl;
    this.signal(created.id);
    this.remember(created, true);
    await this.api.windows.update(created.windowId, { focused: true }).catch(() => {});
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("pinned-woken");
    return { tabId: created.id, woken: true };
  }

  async resetPinnedUrl({ pinnedId = null, tabId = null } = {}) {
    const found = this.findPinnedEntry({ pinnedId, tabId });
    if (!found) throw new Error("未找到对应的固定标签。");
    const { entry } = found;
    const targetUrl = entry.pinnedUrl;
    if (!targetUrl) throw new Error("该固定标签没有原始地址。");
    if (entry.sleeping || entry.tabId == null) {
      return this.wakePinned({ pinnedId: entry.id });
    }
    const updated = await this.api.tabs.update(entry.tabId, { url: targetUrl, active: true });
    entry.url = targetUrl;
    this.signal(updated.id);
    this.remember(updated);
    await this.api.windows.update(updated.windowId, { focused: true }).catch(() => {});
    await this.save();
    await this.log("pinned-reset-url");
    return { tabId: updated.id, url: targetUrl };
  }

  async unpinPinned({ pinnedId = null, tabId = null } = {}) {
    const found = this.findPinnedEntry({ pinnedId, tabId });
    const liveTabId = found?.entry?.tabId ?? tabId;
    this.removeTabFromPinnedLayout(liveTabId, found?.entry?.id || pinnedId);
    if (liveTabId != null) {
      await this.ungroupManagedTab(liveTabId);
    }
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("pinned-unpinned");
    return { unpinned: true };
  }

  async addFavorite({ tabId = null, pinnedId = null, url = null, title = "", favIconUrl = "", index = null } = {}) {
    let favEntry;
    if (pinnedId != null) {
      const found = this.findPinnedEntry({ pinnedId });
      if (!found) throw new Error("未找到固定标签。");
      const { entry } = found;
      const existing = this.state.favorites.find(f =>
        (entry.tabId != null && f.tabId === entry.tabId) || (entry.pinnedUrl && f.pinnedUrl === entry.pinnedUrl)
      );
      this.removeTabFromPinnedLayout(entry.tabId, entry.id);
      if (existing) {
        if (entry.tabId != null) existing.tabId = entry.tabId;
        await this.syncPinnedChromeOrder();
        await this.save();
        return existing;
      }
      favEntry = {
        id: this.uuid(),
        tabId: entry.tabId,
        pinnedUrl: entry.pinnedUrl || entry.url,
        url: entry.url || entry.pinnedUrl,
        title: entry.title || "",
        favIconUrl: entry.favIconUrl || ""
      };
    } else if (tabId != null) {
      let tab = await this.api.tabs.get(tabId);
      if (tab.incognito) throw new Error("无痕标签无法加入 Favorites。");
      const existingFav = this.findFavoriteByTabId(tabId);
      if (existingFav) return existingFav;
      const existingPinned = this.findPinnedEntry({ tabId });
      const preservedPinnedUrl = existingPinned?.entry?.pinnedUrl || tab.url || "";
      if (!this.hasTabGroupApi() && !tab.pinned) {
        tab = await this.api.tabs.update(tabId, { pinned: true });
        this.signal(tabId);
        this.remember(tab);
      }
      this.removeTabFromPinnedLayout(tabId);
      favEntry = {
        id: this.uuid(),
        tabId: tab.id,
        pinnedUrl: preservedPinnedUrl,
        url: tab.url || preservedPinnedUrl,
        title: tab.title || "",
        favIconUrl: tab.favIconUrl || ""
      };
    } else if (url) {
      const existing = this.state.favorites.find(f => f.pinnedUrl === url);
      if (existing) return existing;
      favEntry = {
        id: this.uuid(),
        tabId: null,
        pinnedUrl: url,
        url,
        title: title || url,
        favIconUrl: favIconUrl || ""
      };
    } else {
      throw new Error("缺少要加入 Favorites 的标签。");
    }

    if (Number.isInteger(index) && index >= 0 && index <= this.state.favorites.length) {
      this.state.favorites.splice(index, 0, favEntry);
    } else {
      this.state.favorites.push(favEntry);
    }
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("favorite-added");
    return structuredClone(favEntry);
  }

  async removeFavorite({ favoriteId, unpin = true } = {}) {
    const idx = this.state.favorites.findIndex(item => item.id === favoriteId);
    if (idx < 0) throw new Error("Favorite 不存在。");
    const [removed] = this.state.favorites.splice(idx, 1);
    if (unpin && removed.tabId != null) {
      await this.ungroupManagedTab(removed.tabId);
    }
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("favorite-removed");
    return { removed: true };
  }

  async moveFavoriteToPinned({ favoriteId }) {
    const idx = this.state.favorites.findIndex(item => item.id === favoriteId);
    if (idx < 0) throw new Error("Favorite 不存在。");
    const [fav] = this.state.favorites.splice(idx, 1);
    this.state.pinnedItems.unshift({
      type: "tab",
      id: this.uuid(),
      tabId: fav.tabId,
      pinnedUrl: fav.pinnedUrl || fav.url,
      url: fav.url || fav.pinnedUrl,
      title: fav.title || "",
      favIconUrl: fav.favIconUrl || "",
      sleeping: fav.tabId == null
    });
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("favorite-moved-to-pinned");
    return { moved: true };
  }

  async activateFavorite({ favoriteId }) {
    const fav = this.findFavoriteById(favoriteId);
    if (!fav) throw new Error("Favorite 不存在。");
    if (fav.tabId != null) {
      try {
        const tab = await this.api.tabs.get(fav.tabId);
        await this.api.tabs.update(tab.id, { active: true });
        await this.api.windows.update(tab.windowId, { focused: true }).catch(() => {});
        return { tabId: tab.id, woken: false };
      } catch {
        fav.tabId = null;
      }
    }
    const targetUrl = fav.pinnedUrl || fav.url;
    const created = await this.api.tabs.create({ url: targetUrl, pinned: !this.hasTabGroupApi(), active: true });
    fav.tabId = created.id;
    fav.url = created.url || targetUrl;
    if (created.title && created.title !== "Original") fav.title = created.title;
    if (created.favIconUrl) fav.favIconUrl = created.favIconUrl;
    this.signal(created.id);
    this.remember(created, true);
    await this.api.windows.update(created.windowId, { focused: true }).catch(() => {});
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("favorite-woken");
    return { tabId: created.id, woken: true };
  }

  async sleepFavorite({ favoriteId }) {
    const fav = this.findFavoriteById(favoriteId);
    if (!fav) throw new Error("Favorite 不存在。");
    const liveTabId = fav.tabId;
    fav.tabId = null;
    fav.url = fav.pinnedUrl || fav.url;
    await this.save();
    if (liveTabId != null) {
      await this.api.tabs.remove(liveTabId).catch(() => {});
      delete this.state.live[liveTabId];
      this.signals.delete(liveTabId);
      await this.save();
    }
    await this.log("favorite-slept");
    return { slept: true };
  }

  async resetFavoriteUrl({ favoriteId }) {
    const fav = this.findFavoriteById(favoriteId);
    if (!fav || !fav.pinnedUrl) throw new Error("Favorite 不存在。");
    if (fav.tabId == null) return this.activateFavorite({ favoriteId });
    const updated = await this.api.tabs.update(fav.tabId, { url: fav.pinnedUrl, active: true });
    fav.url = fav.pinnedUrl;
    this.signal(updated.id);
    this.remember(updated);
    await this.api.windows.update(updated.windowId, { focused: true }).catch(() => {});
    await this.save();
    await this.log("favorite-reset-url");
    return { tabId: updated.id, url: fav.pinnedUrl };
  }

  async reorderFavorite({ favoriteId, targetId = null, after = false }) {
    const fromIndex = this.state.favorites.findIndex(item => item.id === favoriteId);
    if (fromIndex < 0) throw new Error("Favorite 不存在。");
    if (targetId === favoriteId) return;
    const [moved] = this.state.favorites.splice(fromIndex, 1);
    let insertIndex = this.state.favorites.length;
    if (targetId) {
      const targetIndex = this.state.favorites.findIndex(item => item.id === targetId);
      if (targetIndex >= 0) insertIndex = targetIndex + Number(after);
    }
    this.state.favorites.splice(insertIndex, 0, moved);
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async rename(tabId, title, { pinnedId = null } = {}) {
    if (typeof title !== "string" || title.length > 120) throw new Error("名称最多 120 个字。");
    let targetUrl = "";
    if (tabId != null) {
      const tab = await this.api.tabs.get(tabId);
      if (tab.incognito || !webUrl(tab.url)) throw new Error("只能重命名普通网页。");
      targetUrl = tab.url;
    } else if (pinnedId) {
      const found = this.findPinnedEntry({ pinnedId });
      if (!found || !webUrl(found.entry.pinnedUrl || found.entry.url)) throw new Error("只能重命名普通网页。");
      targetUrl = found.entry.pinnedUrl || found.entry.url;
    } else {
      throw new Error("未找到要重命名的标签。");
    }
    if (title.trim()) this.state.aliases[targetUrl] = title.trim();
    else delete this.state.aliases[targetUrl];
    await this.save();
  }

  async createFolder({ name = "新建文件夹", tabId = null, pinnedId = null, parentFolderId = null } = {}) {
    const folderName = safeFolderName(name);
    let targetList = this.state.pinnedItems;
    let insertAt = 0;

    if (parentFolderId != null) {
      const parentLoc = this.findFolderLocation(parentFolderId);
      if (!parentLoc) throw new Error("父文件夹不存在。");
      targetList = parentLoc.node.items;
      insertAt = targetList.length;
      const parentMeta = this.state.folders.find(item => item.id === parentFolderId);
      if (parentMeta) parentMeta.collapsed = false;
    }

    const folder = {
      id: this.uuid(),
      name: folderName,
      collapsed: false,
      createdAt: this.now()
    };
    const items = [];

    if (tabId != null) {
      let tab = await this.api.tabs.get(tabId);
      if (tab.incognito) throw new Error("无痕标签无法加入文件夹。");
      const existing = this.findPinnedEntry({ tabId });
      const preservedUrl = existing?.entry?.pinnedUrl || tab.url || "";
      const preservedId = existing?.entry?.id || null;
      if (!this.hasTabGroupApi() && !tab.pinned) {
        tab = await this.api.tabs.update(tabId, { pinned: true });
        this.signal(tabId);
        this.remember(tab);
      }
      this.removeFavoriteByTabId(tabId);
      if (parentFolderId == null && existing) {
        targetList = existing.list;
        insertAt = existing.index;
      }
      this.removeTabFromPinnedLayout(tabId);
      items.push({ type: "tab", ...this.makePinnedEntry(tab, preservedUrl, preservedId) });
    } else if (pinnedId != null) {
      const found = this.findPinnedEntry({ pinnedId });
      if (found) {
        const entryCopy = structuredClone(found.entry);
        if (parentFolderId == null) {
          targetList = found.list;
          insertAt = found.index;
        }
        this.removeTabFromPinnedLayout(entryCopy.tabId, entryCopy.id);
        items.push({ type: "tab", ...entryCopy });
      }
    }

    // Re-locate parent list after removeTabFromPinnedLayout (which clones folder wrappers)
    if (parentFolderId != null) {
      const parentLoc = this.findFolderLocation(parentFolderId);
      targetList = parentLoc ? parentLoc.node.items : this.state.pinnedItems;
      insertAt = Math.min(insertAt, targetList.length);
    } else {
      targetList = this.state.pinnedItems;
      insertAt = Math.min(insertAt, targetList.length);
    }

    this.state.folders.push(folder);
    targetList.splice(insertAt, 0, { type: "folder", folderId: folder.id, items });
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
    const loc = this.findFolderLocation(folderId);
    let kept = 0;
    if (loc) {
      const replacement = (loc.node.items || []).map(item =>
        item.type === "folder" ? structuredClone(item) : { type: "tab", ...structuredClone(item) }
      );
      kept = replacement.length;
      loc.list.splice(loc.index, 1, ...replacement);
    }
    this.state.folders.splice(folderIndex, 1);
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log("folder-dissolved");
    return { kept };
  }

  async moveToFolder({ tabId = null, pinnedId = null, folderId, anchorKind = null, anchorId = null, anchorTabId = null, anchorPinnedId = null, after = false }) {
    if (!this.findFolderLocation(folderId)) throw new Error("目标文件夹不存在。");

    let entry;
    if (tabId != null) {
      let tab = await this.api.tabs.get(tabId);
      if (tab.incognito) throw new Error("无痕标签无法移入文件夹。");
      const existing = this.findPinnedEntry({ tabId });
      const preservedUrl = existing?.entry?.pinnedUrl || tab.url || "";
      const preservedId = existing?.entry?.id || null;
      if (!this.hasTabGroupApi() && !tab.pinned) {
        tab = await this.api.tabs.update(tabId, { pinned: true });
        this.signal(tabId);
        this.remember(tab);
      }
      if (anchorTabId === tabId || (anchorKind === "tab" && anchorId === tabId)) return;
      this.removeFavoriteByTabId(tabId);
      this.removeTabFromPinnedLayout(tabId);
      entry = { type: "tab", ...this.makePinnedEntry(tab, preservedUrl, preservedId) };
    } else if (pinnedId != null) {
      const found = this.findPinnedEntry({ pinnedId });
      if (!found) throw new Error("固定标签不存在。");
      if (anchorPinnedId === pinnedId || (anchorKind === "pinned" && anchorId === pinnedId)) return;
      entry = { type: "tab", ...structuredClone(found.entry) };
      this.removeTabFromPinnedLayout(entry.tabId, entry.id);
    } else {
      throw new Error("缺少要移动的标签。");
    }

    const targetLoc = this.findFolderLocation(folderId);
    const targetList = targetLoc.node.items;
    const resolvedAnchorKind = anchorKind || (anchorPinnedId != null ? "pinned" : (anchorTabId != null ? "tab" : null));
    const resolvedAnchorId = anchorId ?? anchorPinnedId ?? anchorTabId ?? null;
    const insertIndex = this.findAnchorIndex(targetList, {
      anchorKind: resolvedAnchorKind,
      anchorId: resolvedAnchorId,
      after
    });
    targetList.splice(insertIndex, 0, entry);
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async removeFromFolder(tabId, pinnedId = null) {
    let entry;
    let found;
    if (tabId != null) {
      const tab = await this.api.tabs.get(tabId);
      if (tab.incognito) throw new Error("无痕标签无法操作。");
      found = this.findPinnedEntry({ tabId });
      if (!found || !found.folderId) return;
      entry = { type: "tab", ...this.makePinnedEntry(tab, found.entry?.pinnedUrl || tab.url, found.entry?.id || null) };
      this.removeTabFromPinnedLayout(tabId);
    } else if (pinnedId != null) {
      found = this.findPinnedEntry({ pinnedId });
      if (!found || !found.folderId) return;
      entry = { type: "tab", ...structuredClone(found.entry) };
      this.removeTabFromPinnedLayout(entry.tabId, entry.id);
    } else {
      return;
    }
    const parentLoc = this.findFolderLocation(found.folderId);
    if (parentLoc) {
      parentLoc.list.splice(parentLoc.index + 1, 0, entry);
    } else {
      this.state.pinnedItems.push(entry);
    }
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async reorderFolder({ folderId, targetFolderId = null, anchorKind = null, anchorId = null, after = false }) {
    const sourceLoc = this.findFolderLocation(folderId);
    if (!sourceLoc) throw new Error("文件夹不存在。");
    if (anchorKind === "folder" && anchorId === folderId) return;
    if (targetFolderId != null) {
      if (this.containsFolder(sourceLoc.node, targetFolderId)) {
        throw new Error("不能将文件夹移入自身或其子文件夹。");
      }
      if (!this.findFolderLocation(targetFolderId)) {
        throw new Error("目标文件夹不存在。");
      }
    }
    const [folderNode] = sourceLoc.list.splice(sourceLoc.index, 1);
    let targetList = this.state.pinnedItems;
    if (targetFolderId != null) {
      const targetLoc = this.findFolderLocation(targetFolderId);
      targetList = targetLoc.node.items;
      const targetMeta = this.state.folders.find(item => item.id === targetFolderId);
      if (targetMeta) targetMeta.collapsed = false;
    }
    const insertIndex = this.findAnchorIndex(targetList, { anchorKind, anchorId, after });
    targetList.splice(insertIndex, 0, folderNode);
    await this.syncPinnedChromeOrder();
    await this.save();
  }

  async place({ tabId = null, pinnedId = null, pinned, folderId = null, anchorId = null, anchorKind = "tab", after = false, windowId }) {
    if (typeof pinned !== "boolean") throw new Error("未识别的分区。");
    if (pinned && folderId) {
      return this.moveToFolder({
        tabId,
        pinnedId,
        folderId,
        anchorKind,
        anchorId,
        anchorTabId: anchorKind === "tab" ? anchorId : null,
        anchorPinnedId: anchorKind === "pinned" ? anchorId : null,
        after
      });
    }

    // Handle sleeping pinned item drag (tabId == null, pinnedId != null)
    if (tabId == null && pinnedId != null) {
      const found = this.findPinnedEntry({ pinnedId });
      if (!found) throw new Error("固定标签不存在。");
      if (!pinned) {
        // Dragging a sleeping pinned item to Today -> open as normal tab and remove from Pinned
        const url = found.entry.pinnedUrl || found.entry.url;
        this.removeTabFromPinnedLayout(null, pinnedId);
        if (url) {
          const created = await this.api.tabs.create({ url, pinned: false, active: false });
          this.signal(created.id);
          this.remember(created, true);
        }
        await this.save();
        return;
      }
      if (anchorKind === "pinned" && anchorId === pinnedId) return;
      const entryCopy = structuredClone(found.entry);
      this.removeTabFromPinnedLayout(null, pinnedId);
      let insertIndex = this.state.pinnedItems.length;
      if (anchorKind === "folder" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === anchorId);
        if (pos >= 0) insertIndex = pos + Number(after);
      } else if (anchorKind === "pinned" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.id === anchorId);
        if (pos >= 0) insertIndex = pos + Number(after);
      } else if (anchorKind === "tab" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.tabId === anchorId);
        if (pos >= 0) insertIndex = pos + Number(after);
      }
      this.state.pinnedItems.splice(insertIndex, 0, { type: "tab", ...entryCopy });
      await this.save();
      return;
    }

    if (anchorKind === "tab" && anchorId === tabId) return;

    let tab = await this.api.tabs.get(tabId);
    if (tab.incognito) throw new Error("无痕标签无法移动。");

    if (!pinned && anchorId != null) {
      const target = await this.api.tabs.get(anchorId);
      const targetPinned = Boolean(target.pinned || this.isManagedPinnedTab(target.id));
      if (target.incognito || targetPinned !== pinned) throw new Error("目标已变化，请重新拖动。");
      windowId = target.windowId;
    } else if (pinned && anchorKind === "tab" && anchorId != null) {
      const target = await this.api.tabs.get(anchorId);
      const targetPinned = Boolean(target.pinned || this.isManagedPinnedTab(target.id));
      if (target.incognito || !targetPinned) throw new Error("目标已变化，请重新拖动。");
      windowId = target.windowId;
    }

    windowId ??= tab.windowId;
    const destination = await this.api.tabs.query({ windowId });
    if (!destination.length || destination.some(item => item.incognito)) throw new Error("目标窗口不可用。");

    const existingPinned = this.findPinnedEntry({ tabId });
    const preservedUrl = existingPinned?.entry?.pinnedUrl || tab.url || "";
    const preservedId = existingPinned?.entry?.id || null;

    if (!this.hasTabGroupApi() && tab.pinned !== pinned) {
      tab = await this.api.tabs.update(tabId, { pinned });
      this.signal(tabId);
      this.remember(tab);
      await this.save();
    }

    if (pinned) {
      const tabs = (await this.api.tabs.query({})).filter(item => !item.incognito);
      this.reconcilePinned(tabs, false);
      this.removeFavoriteByTabId(tabId);
      this.removeTabFromPinnedLayout(tabId);
      let insertIndex = this.state.pinnedItems.length;
      if (anchorKind === "folder" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "folder" && node.folderId === anchorId);
        if (pos < 0) throw new Error("目标文件夹已变化，请重试。");
        insertIndex = pos + Number(after);
      } else if (anchorKind === "pinned" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.id === anchorId);
        if (pos < 0) throw new Error("目标标签已移动，请重试。");
        insertIndex = pos + Number(after);
      } else if (anchorKind === "tab" && anchorId != null) {
        const pos = this.state.pinnedItems.findIndex(node => node.type === "tab" && node.tabId === anchorId);
        if (pos < 0) throw new Error("目标标签已移动，请重试。");
        insertIndex = pos + Number(after);
      }
      this.state.pinnedItems.splice(insertIndex, 0, { type: "tab", ...this.makePinnedEntry(tab, preservedUrl, preservedId) });
      if (tab.windowId !== windowId) {
        await this.api.tabs.move(tabId, { windowId, index: 0 });
      }
      await this.syncPinnedChromeOrder();
      await this.save();
      return;
    }

    this.removeFavoriteByTabId(tabId);
    this.removeTabFromPinnedLayout(tabId);
    tab = (await this.ungroupManagedTab(tabId)) || tab;
    const siblings = (await this.api.tabs.query({ windowId })).filter(item => item.id !== tabId);
    let index;
    if (anchorId != null) {
      const position = siblings.findIndex(item => item.id === anchorId && !(item.pinned || this.isManagedPinnedTab(item.id)));
      if (position < 0) throw new Error("目标标签已移动，请重试。");
      index = position + Number(after);
    } else {
      index = siblings.length;
    }
    if (tab.windowId !== windowId || tab.index !== index) {
      await this.api.tabs.move(tabId, { windowId, index });
    }
    await this.syncPinnedChromeOrder();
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
    if (patch.drawerOpacity !== undefined) next.drawerOpacity = safeDrawerOpacity(patch.drawerOpacity);

    this.state.settings = next;
    await this.save();
    return structuredClone(next);
  }

  exportData() {
    const serializeItem = item => ({
      id: item.id,
      pinnedUrl: item.pinnedUrl || item.url,
      url: item.pinnedUrl || item.url,
      title: item.title || "",
      favIconUrl: item.favIconUrl || ""
    });
    const serializeNode = node => (
      node.type === "folder"
        ? { type: "folder", folderId: node.folderId, items: (node.items || []).map(serializeNode) }
        : { type: "tab", ...serializeItem(node) }
    );
    return {
      schema: BACKUP_SCHEMA,
      schemaVersion: SCHEMA_VERSION,
      appVersion: APP_VERSION,
      exportedAt: new Date(this.now()).toISOString(),
      settings: structuredClone(this.state.settings),
      aliases: structuredClone(this.state.aliases),
      favorites: (this.state.favorites || []).map(serializeItem),
      folders: structuredClone(this.state.folders),
      pinnedItems: this.state.pinnedItems.map(serializeNode),
      archives: structuredClone(this.state.archives)
    };
  }

  async importData(payload, { mode = "merge" } = {}) {
    const validated = validateBackupPayload(payload);
    const tabs = (await this.api.tabs.query({})).filter(tab => !tab.incognito);

    if (mode === "replace") {
      this.state.aliases = { ...validated.aliases };
      this.state.favorites = structuredClone(validated.favorites);
      this.state.folders = structuredClone(validated.folders);
      this.state.pinnedItems = structuredClone(validated.pinnedItems);
      this.state.archives = structuredClone(validated.archives);
    } else {
      Object.assign(this.state.aliases, validated.aliases);
      const existingFavUrls = new Set((this.state.favorites || []).map(f => f.pinnedUrl));
      for (const fav of validated.favorites || []) {
        if (!existingFavUrls.has(fav.pinnedUrl)) {
          this.state.favorites.push(structuredClone(fav));
          existingFavUrls.add(fav.pinnedUrl);
        }
      }
      const existingFolderIds = new Set(this.state.folders.map(item => item.id));
      for (const folder of validated.folders) {
        if (!existingFolderIds.has(folder.id)) {
          this.state.folders.push(structuredClone(folder));
          existingFolderIds.add(folder.id);
        }
      }
      const importedFolderUrls = new Set();
      const collectFolderUrls = (list) => {
        for (const node of Array.isArray(list) ? list : []) {
          if (node.type === "folder") collectFolderUrls(node.items);
          else if (node.pinnedUrl || node.url) importedFolderUrls.add(node.pinnedUrl || node.url);
        }
      };
      for (const node of validated.pinnedItems) {
        if (node.type === "folder") collectFolderUrls(node.items);
      }
      if (importedFolderUrls.size) {
        this.state.pinnedItems = this.state.pinnedItems.filter(
          node => !(node.type === "tab" && (importedFolderUrls.has(node.url) || importedFolderUrls.has(node.pinnedUrl)))
        );
      }
      const existingNodeFolderIds = new Set();
      const collectFolderIds = (list) => {
        for (const node of Array.isArray(list) ? list : []) {
          if (node.type === "folder") {
            existingNodeFolderIds.add(node.folderId);
            collectFolderIds(node.items);
          }
        }
      };
      collectFolderIds(this.state.pinnedItems);
      for (const node of validated.pinnedItems) {
        if (node.type === "folder" && !existingNodeFolderIds.has(node.folderId)) {
          this.state.pinnedItems.push(structuredClone(node));
          collectFolderIds([node]);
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
    await this.syncPinnedChromeOrder();
    await this.save();
    await this.log(`import:${mode}`);
    return {
      aliases: Object.keys(validated.aliases).length,
      favorites: (validated.favorites || []).length,
      folders: validated.folders.length,
      archives: validated.archives.length
    };
  }

  async sweep() {
    if (!this.state.settings.enabled) return { closed: 0, failed: 0 };
    const { closed, failed } = await this.archiveMatching(
      (tab) => eligible(
        tab,
        this.state.live[tab.id],
        this.state.settings,
        this.now(),
        this.signals.get(tab.id),
        this.isManagedPinnedTab(tab.id)
      ),
      20
    );
    return { closed, failed };
  }

  async clear(entries) {
    if (!Array.isArray(entries)) throw new Error("请选择要归档的标签。");
    const targets = new Map(entries.map(entry => [entry.id, entry.url]));
    const { closed, failed, closedItems } = await this.archiveMatching(
      tab => targets.get(tab.id) === tab.url && !protectedReason(tab, this.isManagedPinnedTab(tab.id)),
      targets.size
    );
    if (closedItems.length) {
      this.lastClear = {
        id: this.uuid(),
        windowId: closedItems[0].windowId,
        createdAt: this.now(),
        expiresAt: this.now() + UNDO_CLEAR_WINDOW_MS,
        items: closedItems
      };
    }
    return { closed, failed };
  }

  async clearToday({ windowId = null, entries = null, query = "" } = {}) {
    let targetWindowId = windowId;
    if (targetWindowId == null) {
      const activeTabs = await this.api.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
      if (activeTabs.length && !activeTabs[0].incognito) {
        targetWindowId = activeTabs[0].windowId;
      } else {
        const all = (await this.api.tabs.query({})).filter(t => !t.incognito);
        targetWindowId = all[0]?.windowId ?? null;
      }
    }
    const favoriteTabIds = new Set((this.state.favorites || []).map(f => f.tabId).filter(id => id != null));
    const q = typeof query === "string" ? query.trim().toLowerCase() : "";
    const entryMap = Array.isArray(entries) ? new Map(entries.map(e => [e.id, e.url])) : null;

    const matcher = tab => {
      if (tab.incognito) return false;
      if (targetWindowId != null && tab.windowId !== targetWindowId) return false;
      if (tab.pinned || favoriteTabIds.has(tab.id) || this.isManagedPinnedTab(tab.id)) return false;
      if (protectedReason(tab, this.isManagedPinnedTab(tab.id))) return false;
      if (entryMap && entryMap.get(tab.id) !== tab.url) return false;
      if (q) {
        const alias = this.state.aliases[tab.url] || "";
        const hay = `${alias} ${tab.title || ""} ${tab.url || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const { closed, failed, closedItems } = await this.archiveMatching(matcher, 500);
    if (closedItems.length) {
      this.lastClear = {
        id: this.uuid(),
        windowId: targetWindowId ?? closedItems[0].windowId,
        createdAt: this.now(),
        expiresAt: this.now() + UNDO_CLEAR_WINDOW_MS,
        items: closedItems
      };
    } else {
      this.lastClear = null;
    }
    return {
      closed,
      failed,
      batchId: this.lastClear?.id || null,
      expiresAt: this.lastClear?.expiresAt || 0,
      count: closedItems.length
    };
  }

  async undoClear(batchId = null) {
    if (!this.lastClear || !this.lastClear.items.length) {
      throw new Error("没有可撤销的清理记录。");
    }
    if (batchId && this.lastClear.id !== batchId) {
      throw new Error("该次清理已过期，请从底栏归档恢复。");
    }
    // Allow 1000ms grace buffer for UI countdown / IPC latency
    if (this.now() > this.lastClear.expiresAt + 1000) {
      this.lastClear = null;
      throw new Error("5 秒撤销窗口已过，请从底栏「归档」恢复。");
    }

    const batch = this.lastClear;
    this.lastClear = null;
    const ordered = [...batch.items].sort((a, b) => a.index - b.index);
    const archiveIds = new Set(ordered.map(item => item.archiveId));
    this.state.archives = this.state.archives.filter(a => !archiveIds.has(a.id));

    const restoredTabIds = [];
    for (const item of ordered) {
      let targetWindowId = item.windowId;
      let existingInWin = [];
      try {
        existingInWin = await this.api.tabs.query({ windowId: targetWindowId });
      } catch {}
      const createOpts = {
        url: item.url,
        active: false
      };
      if (existingInWin.length) {
        createOpts.windowId = targetWindowId;
        createOpts.index = Math.max(0, Math.min(item.index, existingInWin.length));
      }
      const created = await this.api.tabs.create(createOpts);
      if (item.alias) this.state.aliases[item.url] = item.alias;
      this.signal(created.id);
      this.remember(created, true);
      restoredTabIds.push(created.id);
    }

    await this.save();
    await this.log(`clear-undone:restored=${restoredTabIds.length}`);
    return { restored: restoredTabIds.length, tabIds: restoredTabIds };
  }

  async archiveMatching(matches, limit) {
    const tabs = (await this.api.tabs.query({})).sort((a, b) => a.windowId - b.windowId || a.index - b.index);
    let closed = 0;
    let failed = 0;
    let processed = 0;
    const closedItems = [];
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
      closedItems.push({
        archiveId: archive.id,
        url: candidate.url,
        title: candidate.title || candidate.url,
        alias: archive.alias,
        windowId: candidate.windowId,
        index: candidate.index,
        favIconUrl: candidate.favIconUrl || ""
      });
      await this.save();
    }
    if (closed || failed) await this.log(`sweep:closed=${closed},failed=${failed}`);
    return { closed, failed, closedItems };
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

  async handle(message, sender = null) {
    switch (message.type) {
      case "model": return this.model();
      case "pin": return this.togglePin(message.tabId);
      case "sleepPinned": return this.sleepPinned(message);
      case "wakePinned": return this.wakePinned(message);
      case "resetPinnedUrl": return this.resetPinnedUrl(message);
      case "unpinPinned": return this.unpinPinned(message);
      case "addFavorite": return this.addFavorite(message);
      case "removeFavorite": return this.removeFavorite(message);
      case "moveFavoriteToPinned": return this.moveFavoriteToPinned(message);
      case "activateFavorite": return this.activateFavorite(message);
      case "sleepFavorite": return this.sleepFavorite(message);
      case "resetFavoriteUrl": return this.resetFavoriteUrl(message);
      case "reorderFavorite": return this.reorderFavorite(message);
      case "place": return this.place(message);
      case "createFolder": return this.createFolder(message);
      case "renameFolder": return this.renameFolder(message.folderId, message.name);
      case "toggleFolder": return this.toggleFolder(message.folderId, message.collapsed);
      case "dissolveFolder": return this.dissolveFolder(message.folderId);
      case "moveToFolder": return this.moveToFolder(message);
      case "removeFromFolder": return this.removeFromFolder(message.tabId, message.pinnedId);
      case "reorderFolder": return this.reorderFolder(message);
      case "clear": return this.clear(message.entries);
      case "clearToday": {
        const winId = message.windowId ?? sender?.tab?.windowId ?? null;
        return this.clearToday({ windowId: winId, entries: message.entries, query: message.query });
      }
      case "undoClear": return this.undoClear(message.batchId);
      case "rename": return this.rename(message.tabId, message.title, { pinnedId: message.pinnedId });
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
