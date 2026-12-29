import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connectDiscord } from "./ipc.mjs";
import { STATUS_DISPLAY_TYPES, formatDuration, sameActivity, toActivity } from "./activity.mjs";
import { disableAutostart, enableAutostart, isAutostartEnabled, startDetached } from "./autostart.mjs";
import { installBetterDeezerModule, uninstallBetterDeezerModule } from "./bd-module.mjs";
import { getConfigPath, loadConfig, saveConfig } from "./config.mjs";
import { createMetadataResolver, trackCacheKey } from "./deezer-api.mjs";

const READER_STALE_MS = 9000;
const MIN_UPDATE_INTERVAL_MS = 1000;
const METADATA_GRACE_MS = 350;
const RECONNECT_DELAY_MS = 3500;

function parseNumberOption(raw, fallback, { min = 0, max = Infinity } = {}) {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Некорректное числовое значение: ${raw}`);
  }
  return value;
}

async function requestControl(port, path, { method = "GET", body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    if (!response.ok) return null;
    return await response.json().catch(() => ({ ok: true }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function startControlServer(port, handlers) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const origin = req.headers.origin;
      const allowedOrigin = origin === "https://www.deezer.com" || origin === "https://deezer.com";
      if (origin && !allowedOrigin) {
        res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Forbidden origin" }));
        return;
      }
      if (allowedOrigin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
      }
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Private-Network", "true");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "GET" && req.url === "/status") {
        Promise.resolve(handlers.getStatus()).then((status) => {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify(status));
        }).catch(() => {
          res.writeHead(500);
          res.end();
        });
        return;
      }

      if (req.method === "POST" && req.url === "/quit") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
        handlers.onQuit();
        return;
      }

      if (req.method === "POST" && req.url === "/config") {
        let raw = "";
        req.on("data", (chunk) => {
          raw += chunk;
          if (raw.length > 8192) req.destroy();
        });
        req.on("end", () => {
          let patch;
          try {
            patch = JSON.parse(raw || "{}");
          } catch {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: "Invalid JSON" }));
            return;
          }
          Promise.resolve(handlers.onConfig(patch)).then((status) => {
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify(status));
          }).catch(() => {
            res.writeHead(500);
            res.end();
          });
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function handleManagementCommand(command, values, storedConfig) {
  const port = storedConfig.controlPort;

  if (command === "stop") {
    const res = await requestControl(port, "/quit", { method: "POST" });
    console.log(res ? "Discord Rich Presence остановлен." : "Фоновый процесс Discord Rich Presence не запущен.");
    return true;
  }

  if (command === "status") {
    const status = await requestControl(port, "/status");
    const autostart = await isAutostartEnabled();
    if (!status) {
      console.log(`Статус: не запущен (автозапуск: ${autostart ? "вкл" : "выкл"}, конфиг: ${getConfigPath()})`);
      return true;
    }
    console.log(`Статус: ${status.enabled ? "включён" : "выключен"}`);
    console.log(`Discord: ${status.discordConnected ? "подключён" : "ожидание"}`);
    console.log(`Под никнеймом: ${status.statusDisplay}`);
    console.log(`Автозапуск Windows: ${status.autostart ? "вкл" : "выкл"}`);
    if (status.track?.title) {
      console.log(`Трек (${status.mediaStatus}): ${status.track.artist ? `${status.track.artist} — ` : ""}${status.track.title}`);
    }
    return true;
  }

  if (command === "install-autostart") {
    const launcher = await enableAutostart();
    console.log(`Тихий автозапуск Windows включён (${launcher}).`);
    return true;
  }

  if (command === "uninstall-autostart") {
    await disableAutostart();
    console.log("Автозапуск Windows отключён.");
    return true;
  }

  if (command === "install-module") {
    const result = await installBetterDeezerModule({ port });
    console.log(`Модуль Discord Rich Presence установлен в Better Deezer (${result.path}). Перезапустите Deezer.`);
    return true;
  }

  if (command === "uninstall-module") {
    const result = await uninstallBetterDeezerModule();
    console.log(result.removed ? "Модуль Discord Rich Presence удалён из Better Deezer." : "Модуль не был установлен.");
    return true;
  }

  if (command === "uninstall") {
    await requestControl(port, "/quit", { method: "POST" });
    await disableAutostart();
    const mod = await uninstallBetterDeezerModule().catch(() => ({ removed: false }));
    console.log(`Готово: процесс остановлен, автозапуск отключён${mod.removed ? ", модуль удалён из Better Deezer" : ""}.`);
    return true;
  }

  if (command === "start") {
    if (values.foreground) return false;
    const running = await requestControl(port, "/status");
    if (running) {
      console.log("Discord Rich Presence уже запущен в системном трее.");
      return true;
    }
    const appId = values["app-id"] || storedConfig.appId;
    if (!/^\d{17,20}$/.test(appId)) {
      throw new Error('Сначала выполните настройку: npm.cmd run rpc -- setup --app-id "ВАШ_APPLICATION_ID"');
    }
    if (values["app-id"]) {
      await saveConfig({ appId });
    }
    await startDetached();
    console.log("Discord Rich Presence запущен в фоне (иконка в системном трее).");
    return true;
  }

  if (command === "setup") {
    const appId = values["app-id"] || storedConfig.appId;
    if (!/^\d{17,20}$/.test(appId)) {
      throw new Error('Передайте Application ID Discord: npm.cmd run rpc -- setup --app-id "ВАШ_APPLICATION_ID"');
    }
    const patch = { appId, enabled: true };
    if (values["status-display"]) patch.statusDisplay = values["status-display"];
    if (values["pause-timeout"] !== undefined) {
      patch.pauseTimeout = Math.round(parseNumberOption(values["pause-timeout"], 900, { min: 0, max: 86400 }));
    }
    if (values["poll-ms"] !== undefined) {
      patch.pollMs = Math.round(parseNumberOption(values["poll-ms"], 250, { min: 100, max: 5000 }));
    }
    if (values["source-id"]) patch.sourceId = values["source-id"];
    if (values["no-small-icon"]) patch.showSmallIcon = false;

    const saved = await saveConfig(patch);
    console.log(`Настройки сохранены: ${getConfigPath()}`);

    await enableAutostart();
    console.log("Тихий автозапуск Windows включён.");

    try {
      const mod = await installBetterDeezerModule({ port: saved.controlPort });
      console.log(`Переключатель «Discord Rich Presence» добавлен в Better Deezer → Модули (${mod.path}).`);
    } catch (error) {
      console.warn(`Пропущена установка модуля Better Deezer: ${error.message}`);
    }

    await requestControl(saved.controlPort, "/quit", { method: "POST" });
    await startDetached();
    console.log("Discord Rich Presence запущен в системном трее. Перезапустите Deezer, чтобы увидеть модуль в Настройки → Модули.");
    return true;
  }

  return false;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "app-id": { type: "string" },
      "source-id": { type: "string" },
      "status-display": { type: "string" },
      "pause-timeout": { type: "string" },
      "poll-ms": { type: "string" },
      "no-small-icon": { type: "boolean", default: false },
      "no-tray": { type: "boolean", default: false },
      background: { type: "boolean", default: false },
      foreground: { type: "boolean", default: false },
      probe: { type: "boolean", default: false }
    }
  });

  if (process.platform !== "win32") throw new Error("Поддерживается Windows.");

  const command = positionals[0];
  const storedConfig = await loadConfig();

  if (values["status-display"] && !Object.hasOwn(STATUS_DISPLAY_TYPES, values["status-display"])) {
    throw new Error("Параметр --status-display должен быть artist, track или app.");
  }

  if (command && await handleManagementCommand(command, values, storedConfig)) {
    return;
  }

  const runtimeConfig = {
    ...storedConfig,
    ...(values["app-id"] && { appId: values["app-id"] }),
    ...(values["source-id"] && { sourceId: values["source-id"] }),
    ...(values["status-display"] && { statusDisplay: values["status-display"] }),
    ...(values["pause-timeout"] !== undefined && {
      pauseTimeout: Math.round(parseNumberOption(values["pause-timeout"], storedConfig.pauseTimeout, { min: 0, max: 86400 }))
    }),
    ...(values["poll-ms"] !== undefined && {
      pollMs: Math.round(parseNumberOption(values["poll-ms"], storedConfig.pollMs, { min: 100, max: 5000 }))
    }),
    ...(values["no-small-icon"] && { showSmallIcon: false })
  };

  if (!values.probe && !/^\d{17,20}$/.test(runtimeConfig.appId)) {
    throw new Error('Передайте Application ID через --app-id или выполните: npm.cmd run rpc -- setup --app-id "ВАШ_APPLICATION_ID"');
  }

  const psExe = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const mediaScript = fileURLToPath(new URL("media-session.ps1", import.meta.url));
  const mediaArgs = [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned",
    "-File", mediaScript, "-SourceId", runtimeConfig.sourceId, "-IntervalMs", String(runtimeConfig.pollMs)
  ];
  if (values.probe) mediaArgs.push("-Probe");

  const resolver = createMetadataResolver();
  const reader = spawn(psExe, mediaArgs, { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  const lines = createInterface({ input: reader.stdout });

  let probeMedia = null;
  let lastRead = 0;
  let readerEnded = false;
  let exitRequested = false;

  const readExit = new Promise((resolve, reject) => {
    reader.once("error", reject);
    reader.once("close", (code) => {
      readerEnded = true;
      resolve(code);
    });
  });

  if (values.probe) {
    lines.on("line", (line) => {
      try {
        probeMedia = JSON.parse(line);
        lastRead = Date.now();
      } catch {
        probeMedia = null;
      }
    });
    const exitCode = await readExit;
    lines.close();
    if (exitCode || !lastRead || !probeMedia) {
      throw new Error("Не удалось прочитать медиасессию Windows.");
    }
    console.log(`Медиасессия Deezer: ${probeMedia.status}`);
    if (probeMedia.title) {
      const durationText = Number.isFinite(probeMedia.duration) ? formatDuration(probeMedia.duration) : "—";
      const posText = Number.isFinite(probeMedia.position) ? formatDuration(probeMedia.position) : "—";
      console.log(`Трек: ${probeMedia.artist ? `${probeMedia.artist} — ` : ""}${probeMedia.title} (${posText} / ${durationText})`);
      const metadata = await resolver.resolve(probeMedia);
      if (metadata) {
        console.log(`Альбом: ${metadata.album ?? "—"}`);
        console.log(`Обложка: ${metadata.coverUrl ?? "не найдена"}`);
        console.log(`Ссылка: ${metadata.trackUrl ?? "—"}`);
      } else {
        console.log("Метаданные Deezer API: не найдены");
      }
    }
    return;
  }

  let ipc;
  let published = null;
  let latestMedia = null;
  let latestMediaAt = 0;
  let lastUpdateAt = 0;
  let lastError = "";
  let nextConnectAt = 0;
  let reportedDiscordUnavailable = false;
  let pausedSince = null;
  let pausedTrackKey = "";
  let activeLookupKey = "";
  let activeLookupAbort = null;
  let metadataWaitUntil = 0;
  let autostartCached = await isAutostartEnabled();

  let syncing = false;
  let syncQueued = false;
  let syncTimer = null;
  let staleTimer = null;
  let pauseTimer = null;
  let trayProcess = null;
  let trayLines = null;
  let controlServer = null;
  let exitResolve;
  const exitSignal = new Promise((resolve) => { exitResolve = resolve; });

  function requestExit() {
    if (exitRequested) return;
    exitRequested = true;
    exitResolve();
  }

  function clearTimer(timerRef) {
    if (timerRef) clearTimeout(timerRef);
    return null;
  }

  function buildStatusSnapshot() {
    const active = latestMedia && (Date.now() - lastRead <= READER_STALE_MS) ? latestMedia : null;
    return {
      enabled: runtimeConfig.enabled,
      statusDisplay: runtimeConfig.statusDisplay,
      locale: runtimeConfig.locale,
      showAlbum: runtimeConfig.showAlbum,
      showVersion: runtimeConfig.showVersion,
      showButtons: runtimeConfig.showButtons,
      pauseTimeout: runtimeConfig.pauseTimeout,
      reconnectSec: runtimeConfig.reconnectSec,
      showSmallIcon: runtimeConfig.showSmallIcon,
      lastAck: lastUpdateAt, lastError, published: Boolean(published),
      discordConnected: Boolean(ipc && !ipc.closed),
      mediaStatus: active?.status ?? "Absent",
      track: active?.title ? {
        title: active.title,
        artist: active.artist || "",
        album: active.album || resolver.getCached(active)?.album || ""
      } : null,
      autostart: autostartCached
    };
  }

  function pushTrayState() {
    if (!trayProcess || trayProcess.killed || !trayProcess.stdin?.writable) return;
    try {
      trayProcess.stdin.write(`${JSON.stringify(buildStatusSnapshot())}\n`);
    } catch {
      // Ignore broken pipe if tray is closing.
    }
  }

  async function applyConfigPatch(patch) {
    const nextPatch = {};
    if (typeof patch?.enabled === "boolean") nextPatch.enabled = patch.enabled;
    if (Object.hasOwn(STATUS_DISPLAY_TYPES, patch?.statusDisplay)) nextPatch.statusDisplay = patch.statusDisplay;
    if (patch?.locale === "ru" || patch?.locale === "en") nextPatch.locale = patch.locale;
    if (typeof patch?.showAlbum === "boolean") nextPatch.showAlbum = patch.showAlbum;
    if (typeof patch?.showVersion === "boolean") nextPatch.showVersion = patch.showVersion;
    if (typeof patch?.showButtons === "boolean") nextPatch.showButtons = patch.showButtons;
    if (typeof patch?.showSmallIcon === "boolean") nextPatch.showSmallIcon = patch.showSmallIcon;
    if (Number.isFinite(Number(patch?.pauseTimeout)) && Number(patch.pauseTimeout) >= 0 && Number(patch.pauseTimeout) <= 86400) {
      nextPatch.pauseTimeout = Math.round(Number(patch.pauseTimeout));
    }
    if (Number.isFinite(Number(patch?.reconnectSec)) && Number(patch.reconnectSec) >= 0 && Number(patch.reconnectSec) <= 3600) {
      nextPatch.reconnectSec = Math.round(Number(patch.reconnectSec));
      if (nextPatch.reconnectSec > 0) nextConnectAt = 0;
    }
    Object.assign(runtimeConfig, nextPatch);
    await saveConfig(nextPatch).catch(() => {});
    pushTrayState();
    scheduleSync(0);
    return buildStatusSnapshot();
  }

  try {
    controlServer = await startControlServer(runtimeConfig.controlPort, {
      getStatus: () => buildStatusSnapshot(),
      onConfig: (patch) => applyConfigPatch(patch),
      onQuit: () => requestExit()
    });
  } catch (error) {
    if (error?.code === "EADDRINUSE") {
      if (!values.background) console.log("Discord Rich Presence уже запущен.");
      reader.kill();
      lines.close();
      return;
    }
    throw error;
  }

  if (!values["no-tray"]) {
    const trayScript = fileURLToPath(new URL("tray.ps1", import.meta.url));
    trayProcess = spawn(psExe, [
      "-STA", "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned",
      "-File", trayScript
    ], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });

    trayLines = createInterface({ input: trayProcess.stdout });
    trayLines.on("line", async (line) => {
      let cmd;
      try {
        cmd = JSON.parse(line);
      } catch {
        return;
      }
      if (cmd.action === "quit") {
        requestExit();
      } else if (cmd.action === "toggleEnabled") {
        await applyConfigPatch({ enabled: !runtimeConfig.enabled });
      } else if (cmd.action === "setStatusDisplay" && Object.hasOwn(STATUS_DISPLAY_TYPES, cmd.value)) {
        await applyConfigPatch({ statusDisplay: cmd.value });
      } else if (cmd.action === "toggleAutostart") {
        try {
          if (autostartCached) {
            await disableAutostart();
            autostartCached = false;
          } else {
            await enableAutostart();
            autostartCached = true;
          }
        } catch {
          autostartCached = await isAutostartEnabled();
        }
        pushTrayState();
      }
    });
    trayProcess.once("close", () => {
      trayProcess = null;
    });
    pushTrayState();
  }

  process.once("SIGINT", requestExit);
  process.once("SIGTERM", requestExit);
  readExit.then(() => {
    if (!exitRequested) exitResolve();
  }).catch(() => {
    readerEnded = true;
    exitResolve();
  });

  function scheduleSync(delayMs = 0) {
    if (exitRequested) return;
    if (delayMs <= 0) {
      syncTimer = clearTimer(syncTimer);
      void runSync();
      return;
    }
    if (syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void runSync();
    }, delayMs);
  }

  function computeDesiredActivity(now) {
    if (!runtimeConfig.enabled) return null;
    if (!latestMedia || now - lastRead > READER_STALE_MS) return null;
    if (latestMedia.status !== "Playing" && latestMedia.status !== "Paused") return null;

    const pauseTimeoutMs = runtimeConfig.pauseTimeout * 1000;
    if (latestMedia.status === "Paused") {
      if (pauseTimeoutMs === 0) return null;
      if (pausedSince !== null && now - pausedSince >= pauseTimeoutMs) return null;
    }

    const cached = resolver.getCached(latestMedia);
    const metadata = cached === undefined ? null : cached;
    const adjusted = { ...latestMedia, metadata };
    if (latestMedia.status === "Playing" && Number.isFinite(latestMedia.position)) {
      const elapsedSec = Math.max(0, (now - latestMediaAt) / 1000);
      adjusted.position = latestMedia.position + elapsedSec;
      if (Number.isFinite(latestMedia.duration) && adjusted.position > latestMedia.duration) {
        adjusted.position = latestMedia.duration;
      }
    }
    return toActivity(adjusted, now, {
      statusDisplay: runtimeConfig.statusDisplay,
      locale: runtimeConfig.locale,
      showAlbum: runtimeConfig.showAlbum,
      showVersion: runtimeConfig.showVersion,
      showButtons: runtimeConfig.showButtons,
      showSmallIcon: runtimeConfig.showSmallIcon
    });
  }

  function startMetadataLookup(media) {
    const key = trackCacheKey(media);
    if (!key) return;
    if (resolver.getCached(media) !== undefined) return;
    if (activeLookupKey === key) return;

    activeLookupAbort?.abort();
    const controller = new AbortController();
    activeLookupKey = key;
    activeLookupAbort = controller;
    metadataWaitUntil = Date.now() + METADATA_GRACE_MS;

    void resolver.resolve(media, { signal: controller.signal }).then(() => {
      if (activeLookupKey === key) {
        activeLookupKey = "";
        activeLookupAbort = null;
      }
      metadataWaitUntil = 0;
      if (!exitRequested && trackCacheKey(latestMedia) === key) {
        pushTrayState();
        scheduleSync(0);
      }
    });
  }

  async function runSync() {
    if (syncing || exitRequested) {
      syncQueued = true;
      return;
    }
    syncing = true;
    try {
      do {
        syncQueued = false;
        const now = Date.now();

        if (ipc?.closed) {
          ipc = undefined;
          published = null;
          pushTrayState();
        }

        if (runtimeConfig.enabled && metadataWaitUntil > now && latestMedia && resolver.getCached(latestMedia) === undefined) {
          scheduleSync(metadataWaitUntil - now);
          break;
        }

        const desired = computeDesiredActivity(now);

        if (!ipc && desired) {
          if (now < nextConnectAt) {
            if (runtimeConfig.reconnectSec > 0) scheduleSync(nextConnectAt - now);
            break;
          }
          try {
            ipc = await connectDiscord(runtimeConfig.appId);
            reportedDiscordUnavailable = false;
            pushTrayState();
            if (!values.background) console.log("Подключено к настольному Discord.");
          } catch {
            const retryMs = runtimeConfig.reconnectSec > 0 ? runtimeConfig.reconnectSec * 1000 : 0;
            nextConnectAt = retryMs > 0 ? Date.now() + retryMs : Number.MAX_SAFE_INTEGER;
            if (!reportedDiscordUnavailable) {
              if (!values.background) console.error("Ожидаем доступный настольный Discord...");
              reportedDiscordUnavailable = true;
            }
            pushTrayState();
            if (retryMs > 0) scheduleSync(retryMs);
            break;
          }
        }

        if (!ipc) break;

        if (!sameActivity(published, desired)) {
          const waitMs = desired ? (MIN_UPDATE_INTERVAL_MS - (Date.now() - lastUpdateAt)) : 0;
          if (waitMs > 0) {
            scheduleSync(waitMs);
            break;
          }
          try {
            await ipc.setActivity(desired);
            lastError = "";
            published = desired;
            lastUpdateAt = Date.now();
            pushTrayState();
          } catch (error) {
            lastError = error.message;
            if (!values.background) {
              console.error(`Discord не принял обновление активности (${error.message}). Повтор через несколько секунд.`);
            }
            ipc.close();
            ipc = undefined;
            published = null;
            const retryMs = runtimeConfig.reconnectSec > 0 ? runtimeConfig.reconnectSec * 1000 : 0;
            nextConnectAt = retryMs > 0 ? Date.now() + retryMs : Number.MAX_SAFE_INTEGER;
            pushTrayState();
            if (retryMs > 0) scheduleSync(retryMs);
          }
        }
      } while (syncQueued && !exitRequested);
    } finally {
      syncing = false;
    }
  }

  lines.on("line", (line) => {
    let media;
    try {
      media = JSON.parse(line);
    } catch {
      return;
    }

    const now = Date.now();
    lastRead = now;
    latestMedia = media;
    latestMediaAt = now;

    staleTimer = clearTimer(staleTimer);
    staleTimer = setTimeout(() => {
      staleTimer = null;
      pushTrayState();
      scheduleSync(0);
    }, READER_STALE_MS + 100);

    const key = trackCacheKey(media);
    const pauseTimeoutMs = runtimeConfig.pauseTimeout * 1000;

    if (media.status === "Paused") {
      if (pausedSince === null || pausedTrackKey !== key) {
        pausedSince = now;
        pausedTrackKey = key;
        pauseTimer = clearTimer(pauseTimer);
        if (pauseTimeoutMs > 0) {
          pauseTimer = setTimeout(() => {
            pauseTimer = null;
            scheduleSync(0);
          }, pauseTimeoutMs + 50);
        }
      }
    } else {
      pausedSince = null;
      pausedTrackKey = "";
      pauseTimer = clearTimer(pauseTimer);
    }

    if ((media.status === "Playing" || media.status === "Paused") && media.title) {
      startMetadataLookup(media);
    } else {
      metadataWaitUntil = 0;
    }

    pushTrayState();
    scheduleSync(0);
  });

  if (!values.background) {
    console.log("Discord Rich Presence для Better Deezer запущен. Для выхода нажмите Ctrl+C или используйте иконку в трее.");
  }

  try {
    await exitSignal;
    if (readerEnded && !exitRequested) {
      throw new Error("Чтение медиасессии Windows остановилось.");
    }
  } finally {
    syncTimer = clearTimer(syncTimer);
    staleTimer = clearTimer(staleTimer);
    pauseTimer = clearTimer(pauseTimer);
    activeLookupAbort?.abort();
    controlServer?.close();
    if (trayProcess) {
      trayProcess.stdin?.end();
      trayLines?.close();
    }
    if (ipc) {
      if (published && !ipc.closed) await ipc.setActivity(null).catch(() => {});
      ipc.close();
    }
    if (!readerEnded) reader.kill();
    lines.close();
  }
}

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
