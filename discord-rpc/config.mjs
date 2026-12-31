import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { STATUS_DISPLAY_TYPES } from "./activity.mjs";

export const DEFAULT_CONTROL_PORT = 45721;

export const DEFAULT_CONFIG = Object.freeze({
  appId: "",
  enabled: true,
  statusDisplay: "artist",
  locale: "ru",
  showAlbum: true,
  showVersion: true,
  showButtons: true,
  pauseTimeout: 900,
  reconnectSec: 30,
  pollMs: 250,
  showSmallIcon: true,
  sourceId: "com.deezer.deezer-desktop",
  controlPort: DEFAULT_CONTROL_PORT
});

export function getConfigDir() {
  const base = process.env.APPDATA || process.env.LOCALAPPDATA || process.cwd();
  return join(base, "BetterDeezerRPC");
}

export function getConfigPath() {
  return join(getConfigDir(), "config.json");
}

export function sanitizeConfig(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const appId = typeof input.appId === "string" && /^\d{17,20}$/.test(input.appId.trim())
    ? input.appId.trim()
    : "";
  const enabled = typeof input.enabled === "boolean" ? input.enabled : DEFAULT_CONFIG.enabled;
  const statusDisplay = Object.hasOwn(STATUS_DISPLAY_TYPES, input.statusDisplay)
    ? input.statusDisplay
    : DEFAULT_CONFIG.statusDisplay;
  const locale = input.locale === "en" || input.locale === "ru"
    ? input.locale
    : DEFAULT_CONFIG.locale;
  const showAlbum = typeof input.showAlbum === "boolean" ? input.showAlbum : DEFAULT_CONFIG.showAlbum;
  const showVersion = typeof input.showVersion === "boolean" ? input.showVersion : DEFAULT_CONFIG.showVersion;
  const showButtons = typeof input.showButtons === "boolean" ? input.showButtons : DEFAULT_CONFIG.showButtons;
  const pauseTimeout = Number.isFinite(Number(input.pauseTimeout)) && Number(input.pauseTimeout) >= 0 && Number(input.pauseTimeout) <= 86400
    ? Math.round(Number(input.pauseTimeout))
    : DEFAULT_CONFIG.pauseTimeout;
  const reconnectSec = Number.isFinite(Number(input.reconnectSec)) && Number(input.reconnectSec) >= 0 && Number(input.reconnectSec) <= 3600
    ? Math.round(Number(input.reconnectSec))
    : DEFAULT_CONFIG.reconnectSec;
  const pollMs = Number.isFinite(Number(input.pollMs)) && Number(input.pollMs) >= 100 && Number(input.pollMs) <= 5000
    ? Math.round(Number(input.pollMs))
    : DEFAULT_CONFIG.pollMs;
  const showSmallIcon = typeof input.showSmallIcon === "boolean"
    ? input.showSmallIcon
    : DEFAULT_CONFIG.showSmallIcon;
  const sourceId = typeof input.sourceId === "string" && input.sourceId.trim()
    ? input.sourceId.trim()
    : DEFAULT_CONFIG.sourceId;
  const controlPort = Number.isInteger(Number(input.controlPort)) && Number(input.controlPort) >= 1024 && Number(input.controlPort) <= 65535
    ? Number(input.controlPort)
    : DEFAULT_CONFIG.controlPort;

  return {
    appId, enabled, statusDisplay, locale, showAlbum, showVersion, showButtons,
    pauseTimeout, reconnectSec, pollMs, showSmallIcon, sourceId, controlPort
  };
}

async function readConfig(path) {
  try {
    const raw = JSON.parse(await readFile(path, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Некорректный формат настроек Discord RPC");
    return sanitizeConfig(raw);
  } catch (error) {
    if (error?.code === "ENOENT") return { ...DEFAULT_CONFIG };
    throw error;
  }
}

export async function loadConfig(path = getConfigPath()) {
  return readConfig(path).catch(() => ({ ...DEFAULT_CONFIG }));
}

async function writeConfig(patch, path) {
  const current = await readConfig(path);
  const next = sanitizeConfig({ ...current, ...patch });
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
  return next;
}

const pendingWrites = new Map();

export async function saveConfig(patch, path = getConfigPath()) {
  const file = resolve(path);
  const key = process.platform === "win32" ? file.toLowerCase() : file;
  const previous = pendingWrites.get(key) || Promise.resolve();
  const job = previous.catch(() => {}).then(() => writeConfig(patch, file));
  pendingWrites.set(key, job);
  try {
    return await job;
  } finally {
    if (pendingWrites.get(key) === job) pendingWrites.delete(key);
  }
}
