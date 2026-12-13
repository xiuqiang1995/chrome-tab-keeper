export const STORAGE_KEY = "tabKeeperState";
export const ALARM_NAME = "tab-keeper-sweep";
export const DEFAULT_HOURS = 12;
export const SCHEMA_VERSION = 4;
export const APP_VERSION = "1.4.1";
export const HOVER_PEEK_DELAY = 120;
export const EDGE_HIT_WIDTH = 14;
export const UNDO_CLEAR_WINDOW_MS = 5000;
export const DRAWER_MODES = ["edge", "rail"];
export const DEFAULT_DRAWER_WIDTH = 300;
export const MIN_DRAWER_WIDTH = 260;
export const MAX_DRAWER_WIDTH = 420;
export const DEFAULT_DRAWER_OPACITY = 94;
export const MIN_DRAWER_OPACITY = 30;
export const MAX_DRAWER_OPACITY = 100;
export const BACKUP_SCHEMA = "chrome-tab-keeper-backup";

export function defaultSettings() {
  return {
    enabled: false,
    hours: DEFAULT_HOURS,
    drawerMode: "edge",
    drawerPinned: false,
    hoverPeek: true,
    drawerWidth: DEFAULT_DRAWER_WIDTH,
    drawerOpacity: DEFAULT_DRAWER_OPACITY
  };
}

export function freshState() {
  return {
    version: SCHEMA_VERSION,
    settings: defaultSettings(),
    epoch: "",
    live: {},
    activeByWindow: {},
    aliases: {},
    favorites: [],
    folders: [],
    pinnedItems: [],
    archives: [],
    diagnostics: []
  };
}

export function webUrl(url) {
  try {
    return ["https:", "http:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

export function isProtectedUrl(url) {
  if (!url || typeof url !== "string") return true;
  try {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) return true;
    if (parsed.hostname === "chromewebstore.google.com") return true;
    if (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) return true;
    return false;
  } catch {
    return true;
  }
}

export function lastUsed(tab, record, signal = 0) {
  return Math.max(record?.lastUsed || 0, tab.lastAccessed || 0, signal);
}

export function protectedReason(tab) {
  if (tab.incognito) return "无痕标签";
  if (tab.active) return "正在使用";
  if (tab.pinned) return "已固定";
  if (tab.audible) return "正在发声";
  if (!webUrl(tab.url)) return "内部或特殊页面";
  if (tab.pendingUrl || tab.status === "loading") return "正在加载";
  return "";
}

export function eligible(tab, record, settings, now, signal = 0) {
  return Boolean(
    settings.enabled &&
    record &&
    record.url === tab.url &&
    !protectedReason(tab) &&
    now - lastUsed(tab, record, signal) >= settings.hours * 3600000 &&
    !(record.retryAfter > now)
  );
}

export function safeHours(value) {
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
    throw new Error("闲置时间需要在 1–720 小时之间。");
  }
  return hours;
}

export function safeDrawerMode(value) {
  if (!DRAWER_MODES.includes(value)) {
    throw new Error("不支持的收起形态。");
  }
  return value;
}

export function safeDrawerWidth(value) {
  const width = Math.round(Number(value));
  if (!Number.isFinite(width) || width < MIN_DRAWER_WIDTH || width > MAX_DRAWER_WIDTH) {
    throw new Error(`抽屉宽度需要在 ${MIN_DRAWER_WIDTH}–${MAX_DRAWER_WIDTH}px 之间。`);
  }
  return width;
}

export function safeDrawerOpacity(value) {
  const opacity = Math.round(Number(value));
  if (!Number.isFinite(opacity) || opacity < MIN_DRAWER_OPACITY || opacity > MAX_DRAWER_OPACITY) {
    throw new Error(`抽屉不透明度需要在 ${MIN_DRAWER_OPACITY}%–${MAX_DRAWER_OPACITY}% 之间。`);
  }
  return opacity;
}

export function safeFolderName(value) {
  if (typeof value !== "string") throw new Error("文件夹名称无效。");
  const trimmed = value.trim();
  if (!trimmed) throw new Error("文件夹名称不能为空。");
  if (trimmed.length > 60) throw new Error("文件夹名称最多 60 个字。");
  return trimmed;
}

function makeStableId(prefix, seq) {
  return `${prefix}-${seq}`;
}

export function normalizeFavorites(favoritesRaw) {
  const favorites = [];
  const seenIds = new Set();
  let seq = 0;
  for (const item of Array.isArray(favoritesRaw) ? favoritesRaw : []) {
    if (!item || typeof item !== "object") continue;
    const pinnedUrl = typeof item.pinnedUrl === "string" && item.pinnedUrl
      ? item.pinnedUrl
      : (typeof item.url === "string" ? item.url : "");
    const url = typeof item.url === "string" && item.url ? item.url : pinnedUrl;
    if (!pinnedUrl) continue;
    let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : makeStableId("fav", ++seq);
    while (seenIds.has(id)) id = makeStableId("fav", ++seq);
    seenIds.add(id);
    favorites.push({
      id,
      tabId: Number.isInteger(item.tabId) ? item.tabId : null,
      pinnedUrl,
      url,
      title: typeof item.title === "string" ? item.title.slice(0, 200) : "",
      favIconUrl: typeof item.favIconUrl === "string" ? item.favIconUrl : ""
    });
  }
  return favorites;
}

export function normalizeFoldersAndPinned(foldersRaw, pinnedItemsRaw) {
  const folders = [];
  const folderIds = new Set();
  for (const item of Array.isArray(foldersRaw) ? foldersRaw : []) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
    if (folderIds.has(item.id)) continue;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 60) : "未命名文件夹";
    folderIds.add(item.id);
    folders.push({
      id: item.id,
      name,
      collapsed: Boolean(item.collapsed),
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0
    });
  }

  const seenFolders = new Set();
  const seenPinnedIds = new Set();
  let seq = 0;
  const normalizeEntry = (raw) => {
    const pinnedUrl = typeof raw.pinnedUrl === "string" && raw.pinnedUrl
      ? raw.pinnedUrl
      : (typeof raw.url === "string" ? raw.url : "");
    const url = typeof raw.url === "string" && raw.url ? raw.url : pinnedUrl;
    let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : makeStableId("pin", ++seq);
    while (seenPinnedIds.has(id)) id = makeStableId("pin", ++seq);
    seenPinnedIds.add(id);
    const tabId = Number.isInteger(raw.tabId) ? raw.tabId : null;
    return {
      id,
      tabId,
      pinnedUrl,
      url,
      title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "",
      favIconUrl: typeof raw.favIconUrl === "string" ? raw.favIconUrl : "",
      sleeping: typeof raw.sleeping === "boolean" ? raw.sleeping : tabId === null
    };
  };

  const pinnedItems = [];
  for (const node of Array.isArray(pinnedItemsRaw) ? pinnedItemsRaw : []) {
    if (!node || typeof node !== "object") continue;
    if (node.type === "tab" && (typeof node.url === "string" || typeof node.pinnedUrl === "string")) {
      const entry = normalizeEntry(node);
      if (!entry.pinnedUrl && !entry.url) continue;
      pinnedItems.push({ type: "tab", ...entry });
    } else if (node.type === "folder" && typeof node.folderId === "string" && folderIds.has(node.folderId) && !seenFolders.has(node.folderId)) {
      seenFolders.add(node.folderId);
      const items = [];
      for (const child of Array.isArray(node.items) ? node.items : []) {
        if (!child || typeof child !== "object") continue;
        // Strict single-level guarantee: folders cannot contain nested folders.
        if (child.type === "folder") continue;
        if (typeof child.url !== "string" && typeof child.pinnedUrl !== "string") continue;
        const entry = normalizeEntry(child);
        if (!entry.pinnedUrl && !entry.url) continue;
        items.push(entry);
      }
      pinnedItems.push({ type: "folder", folderId: node.folderId, items });
    }
  }

  for (const folder of folders) {
    if (!seenFolders.has(folder.id)) {
      pinnedItems.push({ type: "folder", folderId: folder.id, items: [] });
    }
  }

  return { folders, pinnedItems };
}

export function migrateState(raw) {
  if (!raw) {
    return { state: freshState(), migratedFrom: null };
  }
  if (typeof raw !== "object" || ![1, 2, 3, 4].includes(raw.version)) {
    throw new Error("数据版本不兼容，已停止自动清理。");
  }
  const migratedFrom = raw.version < SCHEMA_VERSION ? raw.version : null;
  const base = freshState();
  const rawSettings = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
  const settings = {
    enabled: Boolean(rawSettings.enabled),
    hours: Number.isFinite(Number(rawSettings.hours)) && Number(rawSettings.hours) >= 1 && Number(rawSettings.hours) <= 720
      ? Number(rawSettings.hours)
      : DEFAULT_HOURS,
    drawerMode: DRAWER_MODES.includes(rawSettings.drawerMode) ? rawSettings.drawerMode : base.settings.drawerMode,
    drawerPinned: typeof rawSettings.drawerPinned === "boolean" ? rawSettings.drawerPinned : base.settings.drawerPinned,
    hoverPeek: typeof rawSettings.hoverPeek === "boolean" ? rawSettings.hoverPeek : base.settings.hoverPeek,
    drawerWidth: Number.isFinite(Number(rawSettings.drawerWidth)) && Number(rawSettings.drawerWidth) >= MIN_DRAWER_WIDTH && Number(rawSettings.drawerWidth) <= MAX_DRAWER_WIDTH
      ? Math.round(Number(rawSettings.drawerWidth))
      : DEFAULT_DRAWER_WIDTH,
    drawerOpacity: Number.isFinite(Number(rawSettings.drawerOpacity)) && Number(rawSettings.drawerOpacity) >= MIN_DRAWER_OPACITY && Number(rawSettings.drawerOpacity) <= MAX_DRAWER_OPACITY
      ? Math.round(Number(rawSettings.drawerOpacity))
      : DEFAULT_DRAWER_OPACITY
  };

  const favorites = normalizeFavorites(raw.favorites);
  const { folders, pinnedItems } = normalizeFoldersAndPinned(raw.folders, raw.pinnedItems);

  const aliases = {};
  if (raw.aliases && typeof raw.aliases === "object") {
    for (const [url, alias] of Object.entries(raw.aliases)) {
      if (typeof alias === "string" && alias.trim()) {
        aliases[url] = alias.trim().slice(0, 120);
      }
    }
  }

  const state = {
    version: SCHEMA_VERSION,
    settings,
    epoch: typeof raw.epoch === "string" ? raw.epoch : "",
    live: raw.live && typeof raw.live === "object" ? structuredClone(raw.live) : {},
    activeByWindow: raw.activeByWindow && typeof raw.activeByWindow === "object" ? structuredClone(raw.activeByWindow) : {},
    aliases,
    favorites,
    folders,
    pinnedItems,
    archives: Array.isArray(raw.archives) ? structuredClone(raw.archives) : [],
    diagnostics: Array.isArray(raw.diagnostics) ? structuredClone(raw.diagnostics).slice(-80) : []
  };

  return { state, migratedFrom };
}

export function validateBackupPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("备份文件格式无效。");
  }
  const version = payload.schemaVersion ?? payload.version;
  if (payload.schema && payload.schema !== BACKUP_SCHEMA) {
    throw new Error("不是有效的独页备份文件。");
  }
  if (![1, 2, 3, 4].includes(version)) {
    throw new Error("不支持的备份版本。");
  }
  const settings = payload.settings && typeof payload.settings === "object" ? payload.settings : {};
  const normalizedSettings = {};
  if (settings.hours !== undefined) normalizedSettings.hours = safeHours(settings.hours);
  if (typeof settings.enabled === "boolean") normalizedSettings.enabled = settings.enabled;
  if (settings.drawerMode !== undefined) normalizedSettings.drawerMode = safeDrawerMode(settings.drawerMode);
  if (typeof settings.drawerPinned === "boolean") normalizedSettings.drawerPinned = settings.drawerPinned;
  if (typeof settings.hoverPeek === "boolean") normalizedSettings.hoverPeek = settings.hoverPeek;
  if (settings.drawerWidth !== undefined) normalizedSettings.drawerWidth = safeDrawerWidth(settings.drawerWidth);
  if (settings.drawerOpacity !== undefined) normalizedSettings.drawerOpacity = safeDrawerOpacity(settings.drawerOpacity);

  const aliases = {};
  if (payload.aliases && typeof payload.aliases === "object") {
    for (const [url, alias] of Object.entries(payload.aliases)) {
      if (webUrl(url) && typeof alias === "string" && alias.trim()) {
        aliases[url] = alias.trim().slice(0, 120);
      }
    }
  }

  const favorites = normalizeFavorites(payload.favorites).map(item => ({
    ...item,
    tabId: null
  }));
  const { folders, pinnedItems } = normalizeFoldersAndPinned(payload.folders, payload.pinnedItems);

  const archives = [];
  for (const entry of Array.isArray(payload.archives) ? payload.archives : []) {
    if (!entry || typeof entry !== "object" || typeof entry.url !== "string" || !webUrl(entry.url)) continue;
    archives.push({
      id: typeof entry.id === "string" && entry.id ? entry.id : `imp-${archives.length}-${Date.now()}`,
      tabId: Number.isInteger(entry.tabId) ? entry.tabId : -1,
      epoch: typeof entry.epoch === "string" ? entry.epoch : "",
      url: entry.url,
      title: typeof entry.title === "string" && entry.title ? entry.title : entry.url,
      alias: typeof entry.alias === "string" ? entry.alias.slice(0, 120) : "",
      lastUsed: Number.isFinite(entry.lastUsed) ? entry.lastUsed : 0,
      archivedAt: Number.isFinite(entry.archivedAt) ? entry.archivedAt : Date.now(),
      status: ["closed", "failed", "interrupted", "pending"].includes(entry.status) ? entry.status : "closed",
      ...(entry.restoreStatus ? { restoreStatus: entry.restoreStatus } : {}),
      ...(entry.restoredAt ? { restoredAt: entry.restoredAt } : {})
    });
  }

  return {
    settings: normalizedSettings,
    aliases,
    favorites,
    folders,
    pinnedItems,
    archives
  };
}

export function menuPosition(x, y, width, height, viewportWidth, viewportHeight) {
  return {
    left: Math.max(6, Math.min(x, viewportWidth - width - 6)),
    top: Math.max(6, Math.min(y, viewportHeight - height - 6))
  };
}

export function renameKey(key, composing) {
  if (composing) return "";
  if (key === "Enter") return "save";
  if (key === "Escape") return "cancel";
  return "";
}

export function fuzzyScore(query, text) {
  if (!query) return 1;
  if (!text) return 0;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 600 - (t.length - q.length) * 0.1;
  const idx = t.indexOf(q);
  if (idx >= 0) return 400 - idx * 2 - (t.length - q.length) * 0.1;

  // Subsequence match
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      streak++;
      const boundary = ti === 0 || /[\s\-_/.:#]/.test(t[ti - 1]);
      score += 10 + streak * 4 + (boundary ? 8 : 0);
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? Math.max(1, score - (t.length - q.length) * 0.05) : 0;
}
