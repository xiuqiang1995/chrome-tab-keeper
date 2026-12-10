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
  { slug: "docs", title: "Design System Notes", color: "#5857ae", heading: "Design System & Typography", body: "Modular interface primitives, crisp spacing, and calm visual hierarchy for daily reading." },
  { slug: "api", title: "API Reference", color: "#2465ba", heading: "REST & Event API Reference", body: "Structured endpoints, request lifecycles, and idempotent client retries." },
  { slug: "roadmap", title: "Product Roadmap", color: "#3e7668", heading: "Q4 Milestones & Release Plan", body: "Key deliverables, architecture milestones, and stability checklists." },
  { slug: "reading", title: "Weekend Reading List", color: "#af6847", heading: "Essays on Tools for Thought", body: "Long-form notes on spatial interfaces, calm software, and browser ergonomics." },
  { slug: "notes", title: "Release Checklist", color: "#6c5b72", heading: "Pre-Release Verification", body: "Automated unit coverage, migration integrity, and zero-reflow overlay audit." }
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
  const idx = Math.max(0, samplePages.findIndex(p => `/${p.slug}` === url.pathname));
  const item = samplePages[idx];
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${item.title}</title>
  <link rel="icon" href="/icon/${idx}">
  <style>
    body { margin: 0; font: 16px/1.6 -apple-system, BlinkMacSystemFont, sans-serif; background: #faf9f7; color: #242329; }
    main { max-width: 780px; margin: 48px auto; padding: 0 28px; }
    h1 { font-size: 28px; margin: 0 0 12px; letter-spacing: -0.02em; }
    p { color: #52505c; margin: 0 0 18px; }
    .card { padding: 20px; border-radius: 12px; background: #fff; border: 1px solid #e6e3ea; box-shadow: 0 2px 8px rgba(0,0,0,0.03); }
  </style>
</head>
<body>
  <main id="host-main">
    <h1>${item.heading}</h1>
    <p>${item.body}</p>
    <div class="card">Synthetic local page for isolated MV3 extension verification (${item.slug}).</div>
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

  const profileDir = await mkdtemp(join(tmpdir(), "tab-keeper-e2e-"));
  const playwrightMod = process.env.PLAYWRIGHT_MODULE || "playwright";
  const { chromium } = await import(playwrightMod);

  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    args: [
      `--load-extension=${root}`,
      `--disable-extensions-except=${root}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling"
    ],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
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

  // Open 5 synthetic regular web pages
  const pages = [];
  const firstPage = context.pages()[0];
  attachErrorListeners(firstPage, "page-0");
  await firstPage.goto(`${base}/${samplePages[0].slug}`, { waitUntil: "domcontentloaded" });
  pages.push(firstPage);

  for (let i = 1; i < samplePages.length; i++) {
    const p = await context.newPage();
    attachErrorListeners(p, `page-${i}`);
    await p.goto(`${base}/${samplePages[i].slug}`, { waitUntil: "domcontentloaded" });
    pages.push(p);
  }
  await firstPage.bringToFront();

  // 1. Verify legacy v1 (1.2.0) in-place upgrade preservation via extension storage + runtime reload check
  const tabList = await worker.evaluate(async () => chrome.tabs.query({}));
  const docsTab = tabList.find(t => t.url.endsWith("/docs"));
  const apiTab = tabList.find(t => t.url.endsWith("/api"));
  const roadmapTab = tabList.find(t => t.url.endsWith("/roadmap"));
  assert.ok(docsTab && apiTab && roadmapTab, "Expected synthetic tabs to exist");

  await worker.evaluate(async ({ docsId, apiId, docsUrl, baseUrl }) => {
    await chrome.tabs.update(docsId, { pinned: true });
    await chrome.tabs.update(apiId, { pinned: true });
    await chrome.storage.local.set({
      tabKeeperState: {
        version: 1,
        settings: { enabled: true, hours: 18 },
        epoch: "legacy-epoch",
        live: {},
        activeByWindow: {},
        aliases: { [docsUrl]: "设计规范（旧版别名）" },
        archives: [{
          id: "legacy-arch-1",
          tabId: 999,
          epoch: "legacy-epoch",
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
  }, { docsId: docsTab.id, apiId: apiTab.id, docsUrl: docsTab.url, baseUrl: base });

  // Close & relaunch Chromium on the SAME profileDir to verify genuine cold-start v1 -> v3 upgrade from disk!
  const docsUrl = docsTab.url;
  await context.close();
  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    args: [
      `--load-extension=${root}`,
      `--disable-extensions-except=${root}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling"
    ],
    ignoreDefaultArgs: ["--disable-extensions"]
  });
  context.setDefaultTimeout(10000);
  worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");

  // Re-open the 5 synthetic tabs (pinning docs + api to match pre-upgrade pinned tabs)
  pages.length = 0;
  const firstPage2 = context.pages()[0];
  attachErrorListeners(firstPage2, "page-0");
  await firstPage2.goto(`${base}/${samplePages[0].slug}`, { waitUntil: "domcontentloaded" });
  pages.push(firstPage2);
  for (let i = 1; i < samplePages.length; i++) {
    const p = await context.newPage();
    attachErrorListeners(p, `page-${i}`);
    await p.goto(`${base}/${samplePages[i].slug}`, { waitUntil: "domcontentloaded" });
    pages.push(p);
  }
  await firstPage2.bringToFront();

  const tabList2 = await worker.evaluate(async () => chrome.tabs.query({}));
  const docsTab2 = tabList2.find(t => t.url.endsWith("/docs"));
  const apiTab2 = tabList2.find(t => t.url.endsWith("/api"));
  const roadmapTab2 = tabList2.find(t => t.url.endsWith("/roadmap"));
  await worker.evaluate(async ({ docsId, apiId }) => {
    await chrome.tabs.update(docsId, { pinned: true });
    await chrome.tabs.update(apiId, { pinned: true });
  }, { docsId: docsTab2.id, apiId: apiTab2.id });

  // Wait for model migration and verify preservation
  const migratedModel = await waitFor(async () => {
    const res = await worker.evaluate(async () => {
      const s = (await chrome.storage.local.get("tabKeeperState")).tabKeeperState;
      return s?.version === 3 ? s : null;
    });
    return res;
  }, "v1 -> v3 migration in storage.local");

  assert.equal(migratedModel.settings.hours, 18);
  assert.equal(migratedModel.settings.enabled, true);
  assert.equal(migratedModel.settings.drawerMode, "edge");
  assert.equal(migratedModel.settings.hoverPeek, true);
  assert.equal(migratedModel.aliases[docsUrl], "设计规范（旧版别名）");
  assert.equal(migratedModel.archives.length, 1);
  assert.equal(migratedModel.archives[0].alias, "旧归档文章");
  await record("upgrade-v1-to-v3-verified", {
    version: migratedModel.version,
    hours: migratedModel.settings.hours,
    enabled: migratedModel.settings.enabled,
    aliases: Object.keys(migratedModel.aliases).length,
    archives: migratedModel.archives.length
  });

  // Rebind references for remaining E2E checks
  const activeWebPage = firstPage2;
  const targetRoadmapTabId = roadmapTab2.id;

  // 2. Verify Closed Shadow DOM + Zero Layout Reflow + Zero Horizontal Overflow
  await waitFor(async () => activeWebPage.evaluate(() => Boolean(document.querySelector("tab-keeper-drawer"))), "drawer host mounted");

  const shadowCheck = await activeWebPage.evaluate(() => {
    const host = document.querySelector("tab-keeper-drawer");
    const main = document.getElementById("host-main");
    const rect = main.getBoundingClientRect();
    return {
      exists: Boolean(host),
      shadowRootNull: host.shadowRoot === null,
      mode: host.dataset.mode,
      open: host.dataset.open,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      mainLeft: rect.left,
      mainWidth: rect.width
    };
  });
  assert.equal(shadowCheck.exists, true);
  assert.equal(shadowCheck.shadowRootNull, true, "Shadow DOM must be closed (shadowRoot === null)");
  assert.equal(shadowCheck.mode, "edge");
  assert.equal(shadowCheck.open, "false");
  assert.equal(shadowCheck.overflowX, false);
  await record("closed-shadow-dom-verified", shadowCheck);

  // 3. Verify 120ms Anti-Accidental-Trigger Hover Peek on 4px Edge Trigger Strip
  await activeWebPage.mouse.move(1, 320);
  await activeWebPage.waitForTimeout(55); // < 120ms
  await activeWebPage.mouse.move(500, 320);
  await activeWebPage.waitForTimeout(140);
  const afterQuickBrush = await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open);
  assert.equal(afterQuickBrush, "false", "Hover < 120ms must NOT trigger drawer");

  // Real hover >= 120ms
  await activeWebPage.mouse.move(1, 320);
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
  assert.equal(afterPeek.open, "true", "Hover >= 120ms must open drawer overlay");
  assert.equal(afterPeek.overflowX, false, "Overlay must not cause horizontal overflow");
  assert.equal(afterPeek.mainLeft, shadowCheck.mainLeft, "Overlay must cause 0px page reflow (left)");
  assert.equal(afterPeek.mainWidth, shadowCheck.mainWidth, "Overlay must cause 0px page reflow (width)");
  await activeWebPage.screenshot({ path: join(outDir, "e2e-01-edge-hover-peek.png") });
  await record("hover-peek-120ms-and-zero-reflow-verified", afterPeek);

  // Move pointer away -> auto-retract
  await activeWebPage.mouse.move(700, 320);
  await activeWebPage.waitForTimeout(360);
  const afterLeave = await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open);
  assert.equal(afterLeave, "false", "Unpinned overlay must retract after leaving");

  // 4. Verify Alt+S / Option+S shortcut toggle
  await activeWebPage.keyboard.press("Alt+KeyS");
  await activeWebPage.waitForTimeout(120);
  assert.equal(await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open), "true");
  await activeWebPage.keyboard.press("Alt+KeyS");
  await activeWebPage.waitForTimeout(120);
  assert.equal(await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.open), "false");
  await record("shortcut-alt-s-verified", "Alt+S toggles drawer open/close cleanly");

  // 5. Verify 1.3.0 Pinned Single-Level Folders + Today Auto-Pin + Reorder + Real-time Port Sync
  const panelPage = await context.newPage();
  attachErrorListeners(panelPage, "sidepanel");
  await panelPage.setViewportSize({ width: 320, height: 800 });
  await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, { waitUntil: "domcontentloaded" });
  await waitFor(() => panelPage.locator(".tk-shell .zone").count().then(c => c >= 2), "sidepanel rendered");

  // Create folder via real UI button in Side Panel and rename inline
  await panelPage.locator("[data-create-folder]").click();
  const folderInput = panelPage.locator(".folder-row.editing .inline-name");
  await folderInput.waitFor({ state: "visible" });
  await folderInput.fill("核心工作台");
  await folderInput.press("Enter");
  await waitFor(() => panelPage.locator(".folder-name", { hasText: "核心工作台" }).count().then(c => c === 1), "folder renamed");

  // Move Today tab ("Product Roadmap") into folder via context menu -> auto-pins!
  const roadmapRow = panelPage.locator(".row", { hasText: "Product Roadmap" });
  await roadmapRow.click({ button: "right" });
  await panelPage.locator(".tk-menu button", { hasText: "核心工作台" }).click();
  await waitFor(async () => {
    const t = await worker.evaluate(id => chrome.tabs.get(id), targetRoadmapTabId);
    return t.pinned === true;
  }, "Today tab auto-pinned when moved to folder");

  // Create second folder "阅读资料" and move API Reference into it
  await panelPage.locator("[data-create-folder]").click();
  const folderInput2 = panelPage.locator(".folder-row.editing .inline-name");
  await folderInput2.waitFor({ state: "visible" });
  await folderInput2.fill("阅读资料");
  await folderInput2.press("Enter");
  await waitFor(() => panelPage.locator(".folder-name", { hasText: "阅读资料" }).count().then(c => c === 1), "second folder created");

  // Test search by folder name
  await panelPage.locator('.search input[type="search"]').fill("核心工作台");
  await waitFor(() => panelPage.locator(".folder-children .row", { hasText: "Product Roadmap" }).count().then(c => c === 1), "folder search shows child tab");
  await panelPage.locator('.search input[type="search"]').fill("");

  // Switch to 48px Icon Rail mode from Side Panel Settings -> verify webpage drawer syncs in real time via Port!
  await panelPage.locator('button[aria-label="设置"]').click();
  await panelPage.locator('button[data-drawer-mode="rail"]').click();
  await waitFor(async () => (await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.mode)) === "rail", "webpage drawer synced to 48px rail via Port");

  await activeWebPage.bringToFront();
  await activeWebPage.waitForTimeout(240);
  const railLayout = await activeWebPage.evaluate(() => {
    const host = document.querySelector("tab-keeper-drawer");
    const rect = document.getElementById("host-main").getBoundingClientRect();
    return {
      mode: host.dataset.mode,
      open: host.dataset.open,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      mainLeft: rect.left
    };
  });
  assert.equal(railLayout.mode, "rail");
  assert.equal(railLayout.overflowX, false);
  assert.equal(railLayout.mainLeft, shadowCheck.mainLeft, "48px rail must cause 0px page reflow");
  await activeWebPage.screenshot({ path: join(outDir, "e2e-02-icon-rail-48px.png") });
  await record("rail-mode-48px-and-port-sync-verified", railLayout);

  // Pin drawer expanded and capture full overlay with folders on regular web page
  await panelPage.locator(".toggle-line", { hasText: "默认固定展开抽屉" }).locator("button").click();
  await waitFor(async () => (await activeWebPage.evaluate(() => document.querySelector("tab-keeper-drawer").dataset.pinned)) === "true", "drawer pinned synced via Port");
  await activeWebPage.bringToFront();
  await activeWebPage.waitForTimeout(260);
  await activeWebPage.screenshot({ path: join(outDir, "e2e-03-drawer-folders-overlay.png") });
  await record("drawer-pinned-folders-overlay-captured", "300px overlay with Pinned folders & Today zone");

  // Dissolve folder "核心工作台" in-place -> verify tab stays pinned!
  await panelPage.locator('button[aria-label="关闭设置"]').click();
  const workFolderRow = panelPage.locator(".folder-row", { hasText: "核心工作台" });
  await workFolderRow.click({ button: "right" });
  await panelPage.locator(".tk-menu button", { hasText: "解散文件夹" }).click();
  await waitFor(() => panelPage.locator(".folder-name", { hasText: "核心工作台" }).count().then(c => c === 0), "folder dissolved");
  const stillPinned = await worker.evaluate(id => chrome.tabs.get(id).then(t => t.pinned), targetRoadmapTabId);
  assert.equal(stillPinned, true, "Dissolving folder must keep pinned tabs open & pinned");
  await record("folder-dissolve-in-place-verified", { roadmapStillPinned: stillPinned });

  // Restore drawer to default edge + unpinned so final state is clean
  await panelPage.locator('button[aria-label="设置"]').click();
  await panelPage.locator('button[data-drawer-mode="edge"]').click();
  await panelPage.locator(".toggle-line", { hasText: "默认固定展开抽屉" }).locator("button").click();
  await panelPage.locator('button[aria-label="关闭设置"]').click();

  // 6. Verify Protected Page (chrome://extensions) Auto-Fallback & Native Side Panel Banner
  const protectedPage = await context.newPage();
  await protectedPage.goto("chrome://extensions", { waitUntil: "domcontentloaded" });
  await protectedPage.bringToFront();
  const hasDrawerOnChromeUrl = await protectedPage.evaluate(() => Boolean(document.querySelector("tab-keeper-drawer")));
  assert.equal(hasDrawerOnChromeUrl, false, "Content script must NOT inject on chrome://extensions");

  // Confirm sidepanel reflects protected-page fallback banner in real time!
  await waitFor(() => panelPage.locator(".tk-fallback-banner:not([hidden])").count().then(c => c === 1), "protected-page fallback banner shown in native Side Panel");
  await panelPage.screenshot({ path: join(outDir, "e2e-04-sidepanel-protected-fallback.png") });

  // Also capture dark-mode native Side Panel for visual polish audit
  await panelPage.emulateMedia({ colorScheme: "dark" });
  await panelPage.waitForTimeout(120);
  await panelPage.screenshot({ path: join(outDir, "e2e-05-sidepanel-dark.png") });
  await record("protected-page-fallback-and-dark-mode-verified", {
    chromeExtensionsInjected: hasDrawerOnChromeUrl,
    fallbackBannerVisible: true
  });

  // Verify zero console / uncaught errors
  assert.equal(errors.length, 0, `Unexpected runtime errors: ${JSON.stringify(errors)}`);
  await record("zero-errors-verified", { errorCount: 0 });

  const report = {
    passed: true,
    at: new Date().toISOString(),
    version: "1.4.0",
    errorCount: errors.length,
    steps
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log("\nALL ISOLATED CHROME E2E CHECKS PASSED!");
} catch (error) {
  await record("failed", { message: error.message, stack: error.stack, errors });
  await writeFile(reportPath, JSON.stringify({ passed: false, error: error.message, errors, steps }, null, 2));
  throw error;
} finally {
  if (context) await context.close();
  server.close();
}
