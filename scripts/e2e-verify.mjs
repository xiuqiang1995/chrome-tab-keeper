import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";

const root = resolve(import.meta.dirname, "..");
const outDir = join(root, "outputs");
await mkdir(outDir, { recursive: true });
const logPath = join(outDir, `e2e-verify-${Date.now()}.log`);
const reportPath = join(outDir, "e2e-report.json");

const steps = [];
async function record(step, detail) {
  const entry = { at: new Date().toISOString(), step, detail };
  steps.push(entry);
  await appendFile(logPath, JSON.stringify(entry) + "\n");
  console.log(`[E2E] ${step}:`, typeof detail === "string" ? detail : JSON.stringify(detail));
}

async function waitFor(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const res = await check();
    if (res) return res;
    await new Promise(r => setTimeout(r, 80));
  }
  throw new Error(`Timeout waiting for: ${label}`);
}

const samplePages = [
  { slug: "docs", title: "Design System Notes", color: "#6355d8", heading: "Design System & Typography", body: "Modular interface primitives, crisp spacing, and calm visual hierarchy for daily reading." },
  { slug: "api", title: "API Reference", color: "#2465ba", heading: "REST & Event API Reference", body: "Structured endpoints, request lifecycles, and idempotent client retries." },
  { slug: "mail", title: "Team Inbox", color: "#d94f43", heading: "Workspace Messages", body: "Daily triage inbox with calm filtering and keyboard shortcuts." },
  { slug: "repo", title: "Workspace Repo", color: "#24292f", heading: "Repository Overview", body: "Source tree, pull requests, and release verification checklists." },
  { slug: "roadmap", title: "Product Roadmap", color: "#257a55", heading: "Q4 Milestones & Release Plan", body: "Key deliverables, architecture milestones, and stability checklists." },
  { slug: "reading", title: "Weekend Reading List", color: "#af6847", heading: "Essays on Tools for Thought", body: "Long-form notes on spatial interfaces, calm software, and browser ergonomics." },
  { slug: "notes", title: "Release Checklist", color: "#6c5b72", heading: "Pre-Release Verification", body: "Automated unit coverage, migration integrity, and zero-reflow overlay audit." },
  { slug: "bench", title: "Performance Notes", color: "#b4690e", heading: "GPU Compositing Benchmarks", body: "Frame-timing audits for transform and opacity overlay transitions." }
];

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/icon/")) {
    const idx = Number(url.pathname.split("/").pop()) || 0;
    const item = samplePages[idx % samplePages.length];
    res.setHeader("Content-Type", "image/svg+xml");
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${item.color}"/><circle cx="8" cy="8" r="3.5" fill="white"/></svg>`);
    return;
  }
  const seg = url.pathname.split("/").filter(Boolean)[0] || "docs";
  const idx = Math.max(0, samplePages.findIndex(p => p.slug === seg));
  const item = samplePages[idx];
  const subPath = url.pathname;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${item.title}${subPath !== "/" + item.slug ? " · Subpage" : ""}</title>
  <link rel="icon" href="/icon/${idx}">
  <style>
    body { margin: 0; font: 16px/1.6 -apple-system, BlinkMacSystemFont, sans-serif; background: #faf9f7; color: #242329; }
    main { max-width: 780px; margin: 48px auto; padding: 0 28px; }
    h1 { font-size: 28px; margin: 0 0 12px; letter-spacing: -0.02em; }
    p { color: #52505c; margin: 0 0 18px; }
    .card { padding: 20px; border-radius: 12px; background: #fff; border: 1px solid #e6e3ea; box-shadow: 0 2px 8px rgba(0,0,0,0.03); }
    #left-edge-host-btn {
      position: fixed;
      left: 6px;
      top: 160px;
      padding: 6px 10px;
      border-radius: 8px;
      border: 1px solid #d5d1dc;
      background: #fff;
      font-size: 12px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <button id="left-edge-host-btn" type="button" onclick="window.__leftClicks=(window.__leftClicks||0)+1">Host Left Btn</button>
  <main id="host-main">
    <h1>${item.heading}</h1>
    <p>${item.body}</p>
    <div class="card">Synthetic local page for isolated MV3 extension verification (${subPath}).</div>
  </main>
</body>
</html>`);
});

let context;
const errors = [];

try {
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  await record("server-ready", { base });

  const profileDir = await mkdtemp(join(tmpdir(), "tab-keeper-e2e-141-"));
  const playwrightMod = process.env.PLAYWRIGHT_MODULE || "playwright";
  const { chromium } = await import(playwrightMod);

  const launchArgs = [
    `--load-extension=${root}`,
    `--disable-extensions-except=${root}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling"
  ];

  const launchOptions = {
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    args: launchArgs,
    ignoreDefaultArgs: ["--disable-extensions"]
  };
  if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
  } else {
    launchOptions.channel = "chromium";
  }

  context = await chromium.launchPersistentContext(profileDir, launchOptions);
  context.setDefaultTimeout(10000);

  const attachErrorListeners = (page, label) => {
    page.on("pageerror", err => errors.push({ label, type: "pageerror", message: err.message }));
    page.on("console", msg => {
      if (msg.type() === "error") errors.push({ label, type: "console.error", message: msg.text() });
    });
  };

  let worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  await record("extension-loaded", { extensionId });

  // Open first page and seed a realistic v3 (1.4.0) storage state to verify lossless 1.4.0 -> 1.4.1 cold migration
  const firstPage = context.pages()[0];
  attachErrorListeners(firstPage, "page-seed");
  await firstPage.goto(`${base}/docs`, { waitUntil: "domcontentloaded" });
  const seedTabs = await worker.evaluate(async () => chrome.tabs.query({}));
  const seedDocs = seedTabs.find(t => t.url.endsWith("/docs"));

  await worker.evaluate(async ({ docsId }) => {
    await chrome.tabs.update(docsId, { pinned: true });
  }, { docsId: seedDocs.id });
  await firstPage.waitForTimeout(400);

  await worker.evaluate(async ({ docsId, docsUrl, baseUrl }) => {
    await chrome.storage.local.set({
      tabKeeperState: {
        version: 3,
        settings: { enabled: true, hours: 18, drawerMode: "edge", drawerPinned: false, hoverPeek: true, drawerWidth: 300 },
        epoch: "v3-140-epoch",
        live: {},
        activeByWindow: {},
        aliases: { [docsUrl]: "设计规范（1.4.0保留别名）" },
        folders: [{ id: "legacy-f1", name: "原有工作台", collapsed: false, createdAt: Date.now() - 10000 }],
        pinnedItems: [
          { type: "folder", folderId: "legacy-f1", items: [{ tabId: docsId, url: docsUrl }] }
        ],
        archives: [{
          id: "legacy-arch-1",
          tabId: 999,
          epoch: "v3-140-epoch",
          url: `${baseUrl}/reading`,
          title: "Weekend Reading List",
          alias: "旧归档文章",
          lastUsed: Date.now() - 86400000,
          archivedAt: Date.now() - 3600000,
          status: "closed"
        }],
        diagnostics: []
      }
    });
  }, { docsId: seedDocs.id, docsUrl: seedDocs.url, baseUrl: base });

  const docsUrl = seedDocs.url;
  await context.close();

  // Relaunch on the SAME profileDir -> verifies genuine cold-start v3 (1.4.0) -> v4 (1.4.1) migration!
  context = await chromium.launchPersistentContext(profileDir, launchOptions);
  context.setDefaultTimeout(10000);
  worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");

  const pages = [];
  const p0 = context.pages()[0];
  attachErrorListeners(p0, "page-0");
  await p0.goto(`${base}/${samplePages[0].slug}`, { waitUntil: "domcontentloaded" });
  pages.push(p0);
  for (let i = 1; i < samplePages.length; i++) {
    const p = await context.newPage();
    attachErrorListeners(p, `page-${i}`);
    await p.goto(`${base}/${samplePages[i].slug}`, { waitUntil: "domcontentloaded" });
    pages.push(p);
  }
  await p0.bringToFront();

  const liveTabs = await worker.evaluate(async () => chrome.tabs.query({}));
  const tabBySlug = slug => liveTabs.find(t => t.url.endsWith(`/${slug}`));
  await worker.evaluate(async ({ docsId, roadmapId }) => {
    await chrome.tabs.update(docsId, { pinned: true });
    await chrome.tabs.update(roadmapId, { pinned: true });
  }, { docsId: tabBySlug("docs").id, roadmapId: tabBySlug("roadmap").id });

  const migrated = await waitFor(async () => {
    return worker.evaluate(async () => {
      const s = (await chrome.storage.local.get("tabKeeperState")).tabKeeperState;
      return s?.version === 4 ? s : null;
    });
  }, "v3 -> v4 migration in storage.local");

  assert.equal(migrated.settings.hours, 18);
  assert.equal(migrated.settings.enabled, true);
  assert.equal(migrated.aliases[docsUrl], "设计规范（1.4.0保留别名）");
  assert.equal(migrated.folders.length, 1);
  assert.equal(migrated.folders[0].name, "原有工作台");
  assert.equal(migrated.archives.length, 1);
  assert.equal(migrated.pinnedItems[0].items[0].pinnedUrl, docsUrl);
  await record("upgrade-v3-to-v4-verified", {
    version: migrated.version,
    folders: migrated.folders.length,
    aliases: Object.keys(migrated.aliases).length,
    archives: migrated.archives.length
  });

  const activeWebPage = p0;

  // 2. Verify Closed Shadow DOM + 14px Invisible Left-Edge Hit Zone + Zero Left Click Blocking + 120ms Anti-Accidental Hover Peek
  await waitFor(async () => activeWebPage.evaluate(() => Boolean(document.querySelector("tab-keeper-drawer"))), "drawer host mounted");

  const initialLayout = await activeWebPage.evaluate(() => {
    const host = document.querySelector("tab-keeper-drawer");
    const rect = document.getElementById("host-main").getBoundingClientRect();
    return {
      shadowRootNull: host.shadowRoot === null,
      mode: host.dataset.mode,
      open: host.dataset.open,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      mainLeft: rect.left,
      mainWidth: rect.width
    };
  });
  assert.equal(initialLayout.shadowRootNull, true, "Shadow DOM must be closed");
  assert.equal(initialLayout.mode, "edge");
  assert.equal(initialLayout.open, "false");
  assert.equal(initialLayout.overflowX, false);

  // Click a host webpage button at x=10px (INSIDE 14px hover zone, outside 4px visual bar) -> must NOT be blocked!
  await activeWebPage.mouse.click(10, 172);
  const hostClicks = await activeWebPage.evaluate(() => window.__leftClicks || 0);
  assert.equal(hostClicks, 1, "14px invisible left-edge hit zone must NEVER block host webpage clicks");
  // Move back outside before testing hover peek
  await activeWebPage.mouse.move(400, 320);
  await activeWebPage.waitForTimeout(80);

  // Brush inside 14px zone (x=11) for 55ms (< 120ms) then leave -> must NOT open
  await activeWebPage.mouse.move(11, 320);
  await activeWebPage.waitForTimeout(55);
  await activeWebPage.mouse.move(400, 320);
  await activeWebPage.waitForTimeout(150);
  assert.equal(await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open), "false", "<120ms brush must NOT open drawer");

  // Hold inside expanded 14px zone (x=12!) for 220ms (>= 120ms) -> MUST open with 0px reflow!
  await activeWebPage.mouse.move(12, 320);
  await activeWebPage.waitForTimeout(240);
  const afterPeek = await activeWebPage.evaluate(() => {
    const host = document.querySelector("tab-keeper-drawer");
    const rect = document.getElementById("host-main").getBoundingClientRect();
    return {
      open: host.dataset.open,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      mainLeft: rect.left,
      mainWidth: rect.width
    };
  });
  assert.equal(afterPeek.open, "true", "Hover at x=12px (within 14px hit zone) >= 120ms must open drawer");
  assert.equal(afterPeek.overflowX, false);
  assert.equal(afterPeek.mainLeft, initialLayout.mainLeft);
  assert.equal(afterPeek.mainWidth, initialLayout.mainWidth);
  await activeWebPage.screenshot({ path: join(outDir, "e2e-01-edge-hover-peek.png") });
  await record("edge-14px-hit-zone-non-blocking-and-peek-verified", { hostClicks, ...afterPeek });

  // Move away -> auto-retract
  await activeWebPage.mouse.move(700, 320);
  await activeWebPage.waitForTimeout(360);
  assert.equal(await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open), "false");

  // 3. Verify Cmd+K / Ctrl+K Command Palette on regular webpage (even while drawer is collapsed!)
  await activeWebPage.keyboard.press("Control+KeyK");
  await activeWebPage.waitForTimeout(160);
  const palOnWeb = await activeWebPage.evaluate(() => ({
    palette: document.querySelector("tab-keeper-drawer").dataset.palette,
    overflowX: document.documentElement.scrollWidth > window.innerWidth
  }));
  assert.equal(palOnWeb.palette, "true", "Ctrl+K / Cmd+K must open Command Palette over webpage");
  assert.equal(palOnWeb.overflowX, false);
  await activeWebPage.screenshot({ path: join(outDir, "e2e-04-cmd-k-palette.png") });
  await activeWebPage.keyboard.press("Escape");
  await activeWebPage.waitForTimeout(140);
  assert.equal(await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.palette), "false");
  await record("cmd-k-palette-on-webpage-verified", palOnWeb);

  // 4. Open Native Side Panel (320px width) to test & verify ALL 4 Arc features + Dual-Mode Sync!
  const panelPage = await context.newPage();
  attachErrorListeners(panelPage, "sidepanel");
  await panelPage.setViewportSize({ width: 320, height: 800 });
  await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: "domcontentloaded" });
  await waitFor(() => panelPage.locator(".tk-shell .zone").count().then(c => c >= 2), "sidepanel rendered");

  // 4A. Feature 1: Favorites 4-col 44px Sticky Grid (add 4 favorites, verify geometry, sleep & wake, reorder!)
  for (const label of ["API Reference", "Team Inbox", "Workspace Repo", "Performance Notes"]) {
    const row = panelPage.locator(".row", { hasText: label });
    await row.click({ button: "right" });
    await panelPage.locator('.tk-menu button', { hasText: "加入 Favorites" }).click();
    await panelPage.waitForTimeout(140);
  }
  await waitFor(() => panelPage.locator(".tk-favs .fav-tile").count().then(c => c === 4), "4 favorites rendered in grid");

  const favMetrics = await panelPage.evaluate(() => {
    const grid = document.querySelector(".tk-favs");
    const content = document.querySelector(".tk-content");
    const tiles = [...grid.querySelectorAll(".fav-tile")];
    const gridStyle = getComputedStyle(grid);
    const cols = gridStyle.gridTemplateColumns.split(" ").filter(Boolean).length;
    const heights = tiles.map(t => Math.round(t.getBoundingClientRect().height));
    const texts = tiles.map(t => t.textContent.trim());
    return {
      cols,
      heights,
      zeroTextNoise: texts.every(t => t === ""),
      outsideScrollContainer: !content.contains(grid),
      loadedDots: tiles.filter(t => t.classList.contains("loaded")).length,
      overflowX: document.documentElement.scrollWidth > window.innerWidth
    };
  });
  assert.equal(favMetrics.cols, 4, "Favorites grid must have 4 columns");
  assert.deepEqual(favMetrics.heights, [44, 44, 44, 44], "Favorites tiles must be 44px tall");
  assert.equal(favMetrics.zeroTextNoise, true, "Favorites tiles must have zero text noise");
  assert.equal(favMetrics.outsideScrollContainer, true, "Favorites grid must stay sticky outside scroll list");
  assert.equal(favMetrics.loadedDots, 4);
  assert.equal(favMetrics.overflowX, false);

  // Sleep 2nd favorite ("Team Inbox") via right-click menu -> verify sleeping dot & wake on click!
  const secondTile = panelPage.locator(".tk-favs .fav-tile").nth(1);
  await secondTile.click({ button: "right" });
  await panelPage.locator(".tk-menu button", { hasText: "休眠" }).click();
  await waitFor(() => panelPage.locator(".tk-favs .fav-tile.sleeping").count().then(c => c === 1), "favorite entered sleeping state");

  // Click sleeping favorite -> immediately wakes!
  await panelPage.locator(".tk-favs .fav-tile.sleeping").click();
  await waitFor(() => panelPage.locator(".tk-favs .fav-tile.sleeping").count().then(c => c === 0), "sleeping favorite woken on click");
  await panelPage.bringToFront();
  await panelPage.waitForTimeout(160);

  // Reorder Favorites via drag-and-drop (4th tile -> before 1st tile) & verify persisted in storage.local!
  const beforeFavOrder = await panelPage.evaluate(() =>
    [...document.querySelectorAll(".tk-favs .fav-tile")].map(el => el.dataset.favoriteId)
  );
  await panelPage.locator(".tk-favs .fav-tile").nth(3).dragTo(panelPage.locator(".tk-favs .fav-tile").nth(0), {
    targetPosition: { x: 6, y: 22 }
  });
  await waitFor(async () => {
    const order = await panelPage.evaluate(() =>
      [...document.querySelectorAll(".tk-favs .fav-tile")].map(el => el.dataset.favoriteId)
    );
    return order[0] === beforeFavOrder[3];
  }, "favorite tile drag-reordered in grid");
  const persistedFavIds = await worker.evaluate(async () => {
    const s = (await chrome.storage.local.get("tabKeeperState")).tabKeeperState;
    return (s?.favorites || []).map(f => f.id);
  });
  assert.equal(persistedFavIds[0], beforeFavOrder[3], "Reordered Favorites order must persist to storage.local");
  await record("favorites-grid-4col-44px-sleep-wake-reorder-verified", { ...favMetrics, reorderedFirstId: persistedFavIds[0] });

  // 4B. Feature 2: Pinned Sleeping + ↺ Reset to Original pinnedUrl!
  // Move "Product Roadmap" into existing folder "原有工作台"
  const roadmapRow = panelPage.locator(".row", { hasText: "Product Roadmap" });
  await roadmapRow.click({ button: "right" });
  await panelPage.locator(".tk-menu button", { hasText: "原有工作台" }).click();
  await waitFor(() => panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" }).count().then(c => c === 1), "roadmap moved into folder");

  // Navigate the live "Product Roadmap" tab to a deep subpath -> triggers drifted state & ↺ reset button!
  const roadmapLiveId = tabBySlug("roadmap").id;
  await worker.evaluate(async ({ id, url }) => chrome.tabs.update(id, { url }), {
    id: roadmapLiveId,
    url: `${base}/roadmap/sub-milestone-99`
  });
  await waitFor(() => panelPage.locator('.folder-children .row.drifted[data-drifted="true"]').count().then(c => c === 1), "drifted indicator detected");

  // Hover drifted pinned row and click ↺ reset button!
  const driftedRow = panelPage.locator('.folder-children .row.drifted');
  await driftedRow.hover();
  const resetBtn = driftedRow.locator('[data-action="resetPinnedUrl"]');
  await resetBtn.waitFor({ state: "visible" });
  await resetBtn.click();
  await waitFor(async () => {
    const t = await worker.evaluate(id => chrome.tabs.get(id), roadmapLiveId);
    return t.url === `${base}/roadmap`;
  }, "↺ reset button restored original pinnedUrl");
  await waitFor(() => panelPage.locator(".folder-children .row.drifted").count().then(c => c === 0), "drifted flag cleared after reset");

  // Click × (sleepPinned) on "Product Roadmap" -> closes Chrome tab, keeps row greyed out inside "原有工作台" folder!
  const roadmapInFolder = panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" });
  await roadmapInFolder.hover();
  await roadmapInFolder.locator('[data-action="sleepPinned"]').click();
  await waitFor(() => panelPage.locator(".folder-children .row.sleeping", { hasText: "Product Roadmap" }).count().then(c => c === 1), "pinned tab slept inside original folder");
  const chromeTabGone = await worker.evaluate(async id => {
    try { await chrome.tabs.get(id); return false; } catch { return true; }
  }, roadmapLiveId);
  assert.equal(chromeTabGone, true, "Real Chrome tab must be closed when Pinned item sleeps");

  // Click sleeping Pinned row -> wakes immediately & stays in original folder!
  await panelPage.locator(".folder-children .row.sleeping", { hasText: "Product Roadmap" }).click();
  await waitFor(() => panelPage.locator(".folder-children .row.sleeping").count().then(c => c === 0), "sleeping pinned tab woken in-place");
  await record("pinned-sleep-wake-and-reset-url-verified", { chromeTabClosedOnSleep: true, resetToOriginalUrl: true, wokenInFolder: true });

  // Verify true "取消固定 / 移出 Pinned" exists in Pinned context menu
  await panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" }).click({ button: "right" });
  const hasUnpinMenu = await panelPage.locator(".tk-menu button", { hasText: "取消固定 / 移出 Pinned" }).count();
  assert.equal(hasUnpinMenu, 1, "Pinned context menu must retain true unpin/remove option");
  await panelPage.keyboard.press("Escape");

  // Sleep it once more briefly so our drawer overlay screenshot showcases BOTH Favorites, Folder, Sleeping Pinned & Drifted states!
  await panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" }).hover();
  await panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" }).locator('[data-action="sleepPinned"]').click();
  await waitFor(() => panelPage.locator(".folder-children .row.sleeping").count().then(c => c === 1), "roadmap sleeping for visual capture");

  // 4C. Feature 3: Today 一键 Clear + 5-Second Undo Toast (restores exact order!)
  const beforeTodayUrls = await worker.evaluate(async () => {
    const all = await chrome.tabs.query({ windowId: (await chrome.windows.getLastFocused()).id });
    return all.filter(t => !t.pinned && !t.active && t.url.startsWith("http://127.0.0.1")).sort((a, b) => a.index - b.index).map(t => t.url);
  });
  assert.ok(beforeTodayUrls.length >= 2, `Expected >= 2 clearable Today tabs before Clear, got ${JSON.stringify(beforeTodayUrls)}`);

  await panelPage.locator("[data-clear]").click();
  await waitFor(() => panelPage.locator(".tk-undo-toast.show").count().then(c => c === 1), "5-second undo toast appeared");
  const undoLabel = await panelPage.locator(".tk-undo-btn").textContent();
  assert.match(undoLabel, /撤销 \(\ds\)/, "Undo button must show countdown seconds");

  // Verify Today tabs were closed while Pinned & Favorites remained
  const afterClearTodayCount = await worker.evaluate(async () => {
    const all = await chrome.tabs.query({ windowId: (await chrome.windows.getLastFocused()).id });
    return all.filter(t => !t.pinned && !t.active && t.url.startsWith("http://127.0.0.1")).length;
  });
  assert.equal(afterClearTodayCount, 0, "Clear must close all clearable Today tabs in current window");

  // Click Undo within 5s -> restores all cleared tabs in exact original order!
  await panelPage.locator(".tk-undo-btn").click();
  await waitFor(() => panelPage.locator(".tk-undo-toast.show").count().then(c => c === 0), "undo toast dismissed");
  const restoredTodayUrls = await waitFor(async () => {
    const urls = await worker.evaluate(async () => {
      const all = await chrome.tabs.query({ windowId: (await chrome.windows.getLastFocused()).id });
      return all.filter(t => !t.pinned && !t.active && t.url.startsWith("http://127.0.0.1")).sort((a, b) => a.index - b.index).map(t => t.url);
    });
    return urls.length === beforeTodayUrls.length ? urls : null;
  }, "cleared Today tabs restored by Undo");
  assert.deepEqual(restoredTodayUrls, beforeTodayUrls, "Undo must restore exact original tab order");
  await record("today-clear-and-5s-undo-verified", { cleared: beforeTodayUrls.length, restoredOrderMatch: true, undoLabel: undoLabel.trim() });

  // 4D. Feature 4: Command Palette in Native Side Panel (fuzzy search + keyboard Enter switches drawerMode to 48px rail -> synced to webpage!)
  await panelPage.locator(".search-cmd-trigger").click();
  await waitFor(() => panelPage.locator(".tk-palette-backdrop.open").count().then(c => c === 1), "Command Palette opened via header button");
  const palInput = panelPage.locator(".tk-palette-input");
  await palInput.fill("48px");
  await waitFor(() => panelPage.locator(".tk-pal-item", { hasText: "48px 图标窄轨" }).count().then(c => c === 1), "fuzzy search found 48px rail command");
  await palInput.press("Enter");
  await waitFor(async () => (await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.mode)) === "rail", "Command Palette synced 48px rail to webpage drawer via Port");

  await activeWebPage.bringToFront();
  await activeWebPage.waitForTimeout(240);
  await activeWebPage.screenshot({ path: join(outDir, "e2e-02-icon-rail-48px.png") });
  await record("cmd-k-keyboard-command-and-rail-sync-verified", "Cmd+K fuzzy search executed 48px rail switch & synced via Port");

  // Pin drawer open & capture rich overlay with Favorites 4-col grid + Pinned folder + sleeping entry + Today
  await panelPage.locator('button[aria-label="设置"]').click();
  await panelPage.locator(".toggle-line", { hasText: "默认固定展开抽屉" }).locator("button").click();
  await waitFor(async () => (await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.pinned)) === "true", "drawer pinned synced");
  await activeWebPage.bringToFront();
  await activeWebPage.waitForTimeout(260);
  await activeWebPage.screenshot({ path: join(outDir, "e2e-03-drawer-favorites-folders.png") });

  // Restore clean default settings (edge + unpinned)
  await panelPage.locator('button[data-drawer-mode="edge"]').click();
  await panelPage.locator(".toggle-line", { hasText: "默认固定展开抽屉" }).locator("button").click();
  await panelPage.locator('button[aria-label="关闭设置"]').click();

  // 5. Verify Protected Page Fallback + Dark Mode Side Panel + Zero Horizontal Overflow
  const protectedPage = await context.newPage();
  await protectedPage.goto("chrome://extensions", { waitUntil: "domcontentloaded" });
  await protectedPage.bringToFront();
  const injectedOnProtected = await protectedPage.evaluate(() => Boolean(document.querySelector("tab-keeper-drawer")));
  assert.equal(injectedOnProtected, false, "Content script must NOT inject on chrome://extensions");

  await waitFor(() => panelPage.locator(".tk-fallback-banner:not([hidden])").count().then(c => c === 1), "protected fallback banner visible");
  const spOverflow = await panelPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(spOverflow, false, "Native Side Panel must have 0px horizontal overflow");
  await panelPage.screenshot({ path: join(outDir, "e2e-05-sidepanel-protected-fallback.png") });

  await panelPage.emulateMedia({ colorScheme: "dark" });
  await panelPage.waitForTimeout(140);
  await panelPage.screenshot({ path: join(outDir, "e2e-06-sidepanel-dark.png") });
  await record("protected-fallback-and-dark-mode-verified", { injectedOnProtected, spOverflow });

  // 6. Zero console / page errors check
  assert.equal(errors.length, 0, `Unexpected runtime errors: ${JSON.stringify(errors)}`);
  await record("zero-errors-verified", { errorCount: 0 });

  const report = {
    passed: true,
    at: new Date().toISOString(),
    version: "1.4.1",
    errorCount: errors.length,
    steps
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log("\nALL ISOLATED CHROME 1.4.1 E2E CHECKS PASSED!");
} catch (error) {
  await record("failed", { message: error.message, stack: error.stack, errors });
  await writeFile(reportPath, JSON.stringify({ passed: false, error: error.message, errors, steps }, null, 2));
  throw error;
} finally {
  if (context) await context.close();
  server.close();
}
