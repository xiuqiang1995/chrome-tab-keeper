import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
const version = manifest.version;

const runtimeFiles = [
  "manifest.json",
  "background.js",
  "router.js",
  "core.js",
  "engine.js",
  "content.js",
  "sidepanel.html",
  "sidepanel.js",
  "ui/icons.js",
  "ui/styles.js",
  "ui/panel-view.js",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png"
];

const releaseFiles = [...runtimeFiles, "README.md", "LICENSE", "CHANGELOG.md"];
const distDir = join(root, "dist");
const outDir = join(root, "outputs");
const zipPath = join(root, `chrome-tab-keeper-${version}.zip`);

const sha256 = buf => createHash("sha256").update(buf).digest("hex");

await rm(distDir, { recursive: true, force: true });
await rm(zipPath, { force: true });
await mkdir(distDir, { recursive: true });
await mkdir(outDir, { recursive: true });

const fileHashes = [];
for (const rel of releaseFiles) {
  const src = join(root, rel);
  const dst = join(distDir, rel);
  await mkdir(dirname(dst), { recursive: true });
  await copyFile(src, dst);
  const bytes = await readFile(src);
  fileHashes.push({ file: rel, bytes: bytes.length, sha256: sha256(bytes) });
}

// Verify no test hooks or private paths leak into runtime files
for (const rel of runtimeFiles) {
  if (rel.endsWith(".png")) continue;
  const text = await readFile(join(root, rel), "utf8");
  assert.doesNotMatch(text, /__testClockOffset|PLAYWRIGHT|\/Users\//i, `Runtime hygiene failed: ${rel}`);
}

await execFileAsync("zip", ["-X", "-q", "-r", zipPath, ...releaseFiles], { cwd: distDir });

const { stdout: zipListing } = await execFileAsync("unzip", ["-Z1", zipPath]);
const zipEntries = zipListing.trim().split("\n").sort();
assert.deepEqual(zipEntries, [...releaseFiles].sort(), "ZIP entries must exactly match whitelist");

for (const rel of releaseFiles) {
  const src = await readFile(join(root, rel));
  const { stdout: extracted } = await execFileAsync("unzip", ["-p", zipPath, rel], {
    encoding: "buffer",
    maxBuffer: 8 * 1024 * 1024
  });
  assert.deepEqual(extracted, src, `Byte mismatch in zip: ${rel}`);
}

const zipStat = await stat(zipPath);
const summary = {
  passed: true,
  at: new Date().toISOString(),
  version,
  distDir,
  zipPath,
  zipBytes: zipStat.size,
  zipSha256: sha256(await readFile(zipPath)),
  filesCount: releaseFiles.length,
  fileHashes
};

await writeFile(join(outDir, `package-verification-${version}.json`), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({
  passed: true,
  version,
  filesCount: releaseFiles.length,
  zipBytes: zipStat.size,
  zipSha256: summary.zipSha256
}, null, 2));
