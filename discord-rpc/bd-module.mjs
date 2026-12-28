import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DEFAULT_CONTROL_PORT } from "./config.mjs";

const START_MARKER = "/* === BD-DISCORD-RPC-ADDON:START === */";
const END_MARKER = "/* === BD-DISCORD-RPC-ADDON:END === */";
const MODULES_ANCHOR = /^BD\.modulesUI\s*=\s*\{/m;

export function getDefaultBetterDeezerPath() {
  return process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "BetterDeezer", "better-deezer.user.js")
    : "";
}

export function buildModuleSnippet(port = DEFAULT_CONTROL_PORT) {
  return `${START_MARKER}
BD.feature({
  id: "discord-rpc",
  module: true,
  live: true,
  glyph: "M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  label: ["Discord Rich Presence", "Discord Rich Presence"],
  description: [
    "Передаёт текущий трек, исполнителя и обложку в Discord через локальный сервис.",
    "Sends the current track, artist and cover art to Discord via the local service."
  ],
  _send(enabled) {
    try {
      fetch("http://127.0.0.1:${port}/config", {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: Boolean(enabled) })
      }).catch(() => {});
    } catch {}
  },
  setup() {
    this._send(true);
  },
  teardown() {
    this._send(false);
  }
});
${END_MARKER}`;
}

export function injectModule(source, port = DEFAULT_CONTROL_PORT) {
  const cleaned = removeModule(source).updated;
  const match = MODULES_ANCHOR.exec(cleaned);
  if (!match) {
    throw new Error("Не найден раздел модулей в файле Better Deezer.");
  }
  const idx = match.index;
  const snippet = buildModuleSnippet(port);
  const updated = `${cleaned.slice(0, idx)}${snippet}\n\n${cleaned.slice(idx)}`;
  return { updated, replaced: cleaned !== source };
}

export function removeModule(source) {
  const start = source.indexOf(START_MARKER);
  if (start === -1) return { updated: source, removed: false };
  const end = source.indexOf(END_MARKER, start);
  if (end === -1) return { updated: source, removed: false };
  let after = end + END_MARKER.length;
  while (source[after] === "\r" || source[after] === "\n") after++;
  return { updated: `${source.slice(0, start)}${source.slice(after)}`, removed: true };
}

async function replaceFileAtomic(path, contents) {
  const scratch = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(scratch, contents, { flag: "wx", encoding: "utf8" });
    await rename(scratch, path);
  } finally {
    await rm(scratch, { force: true }).catch(() => {});
  }
}

export async function installBetterDeezerModule({
  filePath = getDefaultBetterDeezerPath(),
  port = DEFAULT_CONTROL_PORT
} = {}) {
  if (!filePath) throw new Error("Не удалось определить путь к better-deezer.user.js.");
  const target = resolve(filePath);
  const source = await readFile(target, "utf8");
  const { updated, replaced } = injectModule(source, port);
  await replaceFileAtomic(target, updated);
  return { path: target, replaced };
}

export async function uninstallBetterDeezerModule({
  filePath = getDefaultBetterDeezerPath()
} = {}) {
  if (!filePath) return { path: "", removed: false };
  const target = resolve(filePath);
  let source;
  try {
    source = await readFile(target, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { path: target, removed: false };
    throw error;
  }
  const { updated, removed } = removeModule(source);
  if (removed) await replaceFileAtomic(target, updated);
  return { path: target, removed };
}
