import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { publish, revision } from "./update.mjs";
import { Script } from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const MOD_ROOT = __dirname;
export const CLIENT_DIR = join(__dirname, "client");
export const DIST_DIR = join(__dirname, "dist");
export const BUNDLE_PATH = join(DIST_DIR, "bundle.js");
export const PLUGINS_DIR = join(__dirname, "plugins");

const MODULE_ORDER = [
  "core.js",
  "modules/hide-promos.js",
  "modules/menu-hide.js",
  "modules/hotkeys.js",
  "modules/audio.js",
  "modules/sleep-timer.js",
  "modules/queues.js",
  "modules/gestures.js",
  "modules/visuals.js",
  "modules/playlist-sort.js",
  "modules/player-controls.js",
  "modules/lyrics.js",
  "modules/miniplayer.js",
  "modules/reco.js",
  "modules/flow.js",
  "modules/stats.js",
  "modules/discord-rpc.js",
  "modules/system.js"
];

async function loadFolderPlugins() {
  const loaded = [];
  let entries = [];
  try {
    entries = await readdir(PLUGINS_DIR);
  } catch {
    return loaded;
  }

  for (const name of entries.sort()) {
    const dir = join(PLUGINS_DIR, name);
    const info = await stat(dir).catch(() => null);
    if (!info?.isDirectory()) continue;

    const manifestPath = join(dir, "manifest.json");
    const entryPath = join(dir, "index.js");
    try {
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      const code = await readFile(entryPath, "utf8");
      if (!manifest?.id || !manifest?.name) continue;
      loaded.push({ manifest, code, dirName: name });
    } catch {
      // Skip incomplete plugin folders
    }
  }
  return loaded;
}

export async function buildBundle({ outPath = BUNDLE_PATH, validateOnly = false } = {}) {
  const pkgVersion = JSON.parse(await readFile(join(MOD_ROOT, "..", "package.json"), "utf8")).version;
  const rev = await revision();
  const parts = [];
  parts.push(
`// ==UserScript==
// @name         CleanDeezer
// @version ${pkgVersion}
// @revision ${rev}
// @description  Чистый модульный мод для Deezer Desktop (рекомендации, аудио, тексты, Discord RPC, площадка плагинов)
// @match        https://www.deezer.com/*
// @run-at       document-idle
// ==/UserScript==
;(function () {
  "use strict";
  if (window.__CLEAN_DEEZER_LOADED__) return;
  window.__CLEAN_DEEZER_LOADED__ = true;
  window.__CLEAN_DEEZER_VERSION__ = ${JSON.stringify(pkgVersion)};
  window.__CLEAN_DEEZER_REVISION__ = ${JSON.stringify(rev)};
`
  );

  for (const rel of MODULE_ORDER) {
    const abs = join(CLIENT_DIR, rel);
    const src = await readFile(abs, "utf8");
    parts.push(`\n  /* ===== ${rel} ===== */\n${src}\n`);
    const subDir = abs.replace(/\.js$/, "");
    const subFiles = (await readdir(subDir).catch(() => [])).filter((f) => f.endsWith(".js")).sort();
    for (const sub of subFiles) {
      const subSrc = await readFile(join(subDir, sub), "utf8");
      parts.push(`\n  /* ===== ${rel.replace(/\.js$/, "")}/${sub} ===== */\n${subSrc}\n`);
    }
  }

  const folderPlugins = await loadFolderPlugins();
  for (const p of folderPlugins) {
    parts.push(
`\n  /* ===== plugin:${p.dirName} ===== */
  try {
    (function (CD, manifest) {
      if (Array.isArray(manifest.permissions)) {
        CD.registerPluginPermissions(manifest.id, manifest.permissions);
      }
      ${p.code}
    })(window.CleanDeezer, ${JSON.stringify(p.manifest)});
  } catch (err) {
    console.error("[CleanDeezer] Ошибка плагина ${p.dirName}:", err);
  }\n`
    );
  }

  parts.push(`\n  if (window.CleanDeezer && typeof window.CleanDeezer.boot === "function") {\n    window.CleanDeezer.boot();\n  }\n})();\n`);

  const bundle = parts.join("");
  if (validateOnly) new Script(bundle);
  const changed = !validateOnly && await publish(outPath, bundle);
  await mkdir(PLUGINS_DIR, { recursive: true });

  return {
    outPath,
    changed,
    bytes: Buffer.byteLength(bundle, "utf8"),
    modules: MODULE_ORDER.length + folderPlugins.length,
    plugins: folderPlugins.length
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  buildBundle()
    .then((res) => {
      console.log(`Собран бандл: ${res.outPath} (${res.modules} модулей, плагинов: ${res.plugins}, ${(res.bytes / 1024).toFixed(1)} КБ)`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
