import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

function loadCanLoadFaviconUrl(protocol = "https:") {
  const code = fs.readFileSync(path.resolve("ui/panel-view.js"), "utf8");
  const sandbox = {
    globalThis: null,
    navigator: { platform: "MacIntel", userAgent: "Mozilla/5.0" },
    location: { protocol },
    TabKeeperIcons: { createIcon: () => ({}) },
    document: {},
    URL
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox.TabKeeperView.canLoadFaviconUrl;
}

test("canLoadFaviconUrl: blocks http:// favicons on https: pages to prevent Mixed Content", () => {
  const canLoad = loadCanLoadFaviconUrl("https:");

  assert.equal(canLoad("http://127.0.0.1:4317/projects/go-quest/icon.svg"), false);
  assert.equal(canLoad("http://localhost:3000/favicon.ico"), false);
  assert.equal(canLoad("HTTP://192.168.1.1/icon.png"), false);

  assert.equal(canLoad("https://example.com/favicon.ico"), true);
  assert.equal(canLoad("  https://example.com/favicon.ico  "), true);
  assert.equal(canLoad("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), true);
  assert.equal(canLoad("chrome://favicon/https://example.com"), false);
  assert.equal(canLoad(""), false);
  assert.equal(canLoad(null), false);
});

test("canLoadFaviconUrl: allows http:// favicons on chrome-extension: and http: pages", () => {
  const canLoadSidepanel = loadCanLoadFaviconUrl("chrome-extension:");
  assert.equal(canLoadSidepanel("http://127.0.0.1:4317/projects/go-quest/icon.svg"), true);
  assert.equal(canLoadSidepanel("https://example.com/favicon.ico"), true);

  const canLoadHttp = loadCanLoadFaviconUrl("http:");
  assert.equal(canLoadHttp("http://127.0.0.1:4317/projects/go-quest/icon.svg"), true);
});
