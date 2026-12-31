import { readFile, rm, access, copyFile, mkdir, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import {
  buildHookSnippet,
  getMainSource,
  hasBetterDeezerHook,
  hasCleanDeezerHook,
  readAsar,
  stripCleanDeezerHook,
  writePatchedAsar
} from "./asar.mjs";
import { BUNDLE_PATH, PLUGINS_DIR, buildBundle } from "./build.mjs";

import { advance, check, publish } from "./update.mjs";

const execFileAsync = promisify(execFile);

async function fileExists(p) {
  try {
    await access(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findDeezerExe(explicitPath = "") {
  const candidates = [];
  if (explicitPath) candidates.push(resolve(explicitPath));
  if (process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, "Programs", "deezer-desktop", "Deezer.exe"));
    candidates.push(join(process.env.LOCALAPPDATA, "Programs", "Deezer", "Deezer.exe"));
  }
  if (process.env.ProgramFiles) {
    candidates.push(join(process.env.ProgramFiles, "Deezer", "Deezer.exe"));
  }
  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }
  return "";
}

async function stopDeezerIfRunning() {
  if (process.platform !== "win32") return false;
  try {
    const { stdout } = await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-Command",
      "$p = @(Get-Process -Name 'Deezer' -ErrorAction SilentlyContinue); if ($p.Count -gt 0) { $p | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 800; Write-Output 'STOPPED' }"
    ]);
    return stdout.includes("STOPPED");
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const args = { command: argv[0] || "status", deezer: "", target: "", relaunch: false };
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === "--deezer" && argv[i + 1]) {
      args.deezer = argv[++i];
    } else if (argv[i] === "--relaunch") {
      args.relaunch = true;
    } else if (!argv[i].startsWith("--") && !args.target) {
      args.target = argv[i];
    }
  }
  return args;
}

export async function scaffoldPlugin(rawId, pluginsRoot = PLUGINS_DIR) {
  const id = String(rawId || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-_]{1,31}$/.test(id)) {
    throw new Error("Некорректный id плагина. Используйте 2-32 символа: латиница a-z, цифры, дефис или подчёркивание.");
  }
  const dir = join(pluginsRoot, id);
  if (await fileExists(dir)) {
    throw new Error(`Папка плагина уже существует: ${dir}`);
  }
  await mkdir(dir, { recursive: true });
  const manifest = {
    id,
    name: id,
    version: "1.0.0",
    description: "Пользовательский плагин CleanDeezer",
    permissions: []
  };
  const indexJs = `CD.register({
  id: ${JSON.stringify(id)},
  title: manifest.name,
  description: manifest.description,
  defaultEnabled: true,
  settingsSchema: [
    { key: "${id}:example", type: "toggle", label: "Пример настройки", default: true }
  ],
  setup(CD) {
    CD.log("Плагин ${id} запущен");
  },
  teardown() {}
});
`;
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await writeFile(join(dir, "index.js"), indexJs, "utf8");
  return dir;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "build") {
    const res = await buildBundle();
    console.log(`Собран бандл: ${res.outPath} (${res.modules} модулей, ${(res.bytes / 1024).toFixed(1)} КБ)`);
    return;
  }
  if (args.command === "create-plugin") {
    const dir = await scaffoldPlugin(args.target);
    console.log(`Создан шаблон плагина: ${dir}`);
    console.log("После редактирования выполните: npm.cmd run mod -- build");
    return;
  }

  if (args.command === "update") {
    const info = await check();
    if (!info.ok) throw Error(info.error);
    await advance(info.target);
    const { stdout } = await execFileAsync(process.execPath, [process.argv[1], "install", ...(args.deezer ? ["--deezer", args.deezer] : [])]);
    console.log(stdout.trim());
    return;
  }

  const deezerExe = await findDeezerExe(args.deezer);
  if (!deezerExe) {
    throw new Error("Deezer.exe не найден. Укажите путь через --deezer <путь>.");
  }
  const asarPath = join(dirname(deezerExe), "resources", "app.asar");
  const backupPath = `${asarPath}.cd-backup`;
  if (!(await fileExists(asarPath))) {
    throw new Error(`Файл app.asar не найден: ${asarPath}`);
  }

  const asar = await readAsar(asarPath);
  const mainSource = getMainSource(asar);
  const hasCd = hasCleanDeezerHook(mainSource);
  const hasBd = hasBetterDeezerHook(mainSource);

  if (args.command === "status") {
    const bundleReady = await fileExists(BUNDLE_PATH);
    console.log(`Deezer:       ${deezerExe}`);
    console.log(`app.asar:     ${asarPath}`);
    console.log(`CleanDeezer:  ${hasCd ? "установлен" : "не установлен"}`);
    console.log(`BetterDeezer: ${hasBd ? "ОБНАРУЖЕН в app.asar" : "нет"}`);
    console.log(`Бандл:        ${bundleReady ? BUNDLE_PATH : "не собран"}`);
    console.log(`Плагины:      ${PLUGINS_DIR}`);
    return;
  }

  if (args.command === "uninstall") {
    if (!hasCd) {
      console.log("Хук CleanDeezer в app.asar не найден.");
      return;
    }
    const stopped = await stopDeezerIfRunning();
    const { source } = stripCleanDeezerHook(mainSource);
    await writePatchedAsar(asarPath, asar, source);
    console.log(`Хук CleanDeezer удалён из ${asarPath}.`);
    if (args.relaunch) {
      const child = spawn(deezerExe, [], { detached: true, stdio: "ignore", windowsHide: false });
      child.unref();
      console.log("Deezer перезапущен без мода.");
    } else if (stopped) {
      console.log("Deezer был закрыт — откройте его заново.");
    }
    return;
  }

  if (args.command === "install") {
    if (hasBd) {
      throw new Error(
        "В app.asar всё ещё установлен Better Deezer. Сначала удалите Better Deezer, чтобы не было конфликта."
      );
    }
    await buildBundle({ validateOnly: true });
    const stopped = await stopDeezerIfRunning();
    if (!hasCd && !(await fileExists(backupPath))) {
      await copyFile(asarPath, backupPath);
      console.log(`Создана резервная копия оригинала: ${backupPath}`);
    }
    const cleanSource = stripCleanDeezerHook(mainSource).source;
    const hook = buildHookSnippet(BUNDLE_PATH, PLUGINS_DIR, process.execPath);
    const existing = await fileExists(BUNDLE_PATH);
    const built = await buildBundle();
    try {
      if (mainSource !== cleanSource + hook) {
        await writePatchedAsar(asarPath, asar, cleanSource + hook);
      }
    } catch (error) {
      if (!built.changed) throw error;
      if (existing) await publish(BUNDLE_PATH, await readFile(BUNDLE_PATH + ".previous", "utf8"), false);
      else await rm(BUNDLE_PATH, { force: true });
      throw error;
    }
    console.log(`DeezerPulse установлен (${built.modules} модулей, ${(built.bytes / 1024).toFixed(1)} КБ).`);
    console.log(`Папка доп. плагинов: ${PLUGINS_DIR}`);
    if (args.relaunch) {
      const child = spawn(deezerExe, [], { detached: true, stdio: "ignore", windowsHide: false });
      child.unref();
      console.log("Deezer перезапущен.");
    } else if (stopped) {
      console.log("Deezer был закрыт для обновления app.asar — запустите Deezer заново.");
    }
    return;
  }

  throw new Error("Неизвестная команда. Используйте: status | build | install | update | uninstall | create-plugin <id>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
