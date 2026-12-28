import { execFile, spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { getConfigDir } from "./config.mjs";

const execFileAsync = promisify(execFile);
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const ENTRY_NAME = "BetterDeezerRPC";

export function getLauncherPath() {
  return join(getConfigDir(), "launch-rpc.vbs");
}

function getStartScriptPath() {
  return fileURLToPath(new URL("start.mjs", import.meta.url));
}

function escapeVbs(value) {
  return value.replaceAll('"', '""');
}

export async function writeSilentLauncher({ nodePath = process.execPath, startScript = getStartScriptPath() } = {}) {
  const dir = getConfigDir();
  await mkdir(dir, { recursive: true });
  const launcherPath = getLauncherPath();
  const command = `""${escapeVbs(nodePath)}"" ""${escapeVbs(startScript)}"" --background`;
  const vbs = [
    'Set shell = CreateObject("WScript.Shell")',
    `shell.Run "${command}", 0, False`
  ].join("\r\n") + "\r\n";
  await writeFile(launcherPath, vbs, "utf8");
  return launcherPath;
}

export async function isAutostartEnabled() {
  if (process.platform !== "win32") return false;
  try {
    await execFileAsync("reg.exe", ["query", RUN_KEY, "/v", ENTRY_NAME], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function enableAutostart() {
  if (process.platform !== "win32") throw new Error("Автозапуск поддерживается только в Windows.");
  const launcherPath = await writeSilentLauncher();
  const wscript = join(process.env.SystemRoot || "C:\\Windows", "System32", "wscript.exe");
  const value = `"${wscript}" "${launcherPath}"`;
  await execFileAsync("reg.exe", ["add", RUN_KEY, "/v", ENTRY_NAME, "/t", "REG_SZ", "/d", value, "/f"], {
    windowsHide: true
  });
  return launcherPath;
}

export async function disableAutostart() {
  if (process.platform !== "win32") return false;
  let removed = false;
  try {
    await execFileAsync("reg.exe", ["delete", RUN_KEY, "/v", ENTRY_NAME, "/f"], { windowsHide: true });
    removed = true;
  } catch {
    // Entry was not present.
  }
  await rm(getLauncherPath(), { force: true }).catch(() => {});
  return removed;
}

export async function startDetached() {
  if (process.platform !== "win32") throw new Error("Фоновый запуск поддерживается только в Windows.");
  const launcherPath = await writeSilentLauncher();
  const wscript = join(process.env.SystemRoot || "C:\\Windows", "System32", "wscript.exe");
  const child = spawn(wscript, [launcherPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.unref();
}
