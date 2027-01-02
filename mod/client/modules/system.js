  window.CleanDeezer.register({
    id: "system",
    title: "Система и резервные копии",
    description: "Автозапуск Deezer при старте Windows (включая свёрнутый режим) и экспорт/импорт настроек.",
    defaultEnabled: true,

    _bootUpdateTimer: null,
    _pollUpdateTimer: null,
    _idleInstallTimer: null,
    _noticeTimer: null,
    _pendingUpdateTarget: null,
    _pendingUpdateInfo: null,
    _lastUpdateCheck: null,
    _lastActivityAt: 0,
    _onUserActivity: null,
    _onPlaybackActivity: null,
    _IDLE_THRESHOLD_SEC: 60 * 60,
    _IDLE_CHECK_MS: 5 * 60 * 1000,

    setup(CD) {
      this._CD = CD;
      this._run = Symbol();
      this._pendingUpdateTarget = null;
      this._pendingUpdateInfo = null;
      this._lastActivityAt = Date.now();
      this._onUserActivity = () => { this._lastActivityAt = Date.now(); };
      for (const ev of ["pointerdown", "keydown", "wheel"]) {
        window.addEventListener?.(ev, this._onUserActivity, { passive: true, capture: true });
      }
      this._onPlaybackActivity = CD.on("player:state", (st) => {
        if (st?.playing) this._lastActivityAt = Date.now();
      });
      if (CD.getSetting("system:preventSleep", false)) {
        CD.bridge("/power-save", { method: "POST", body: { enabled: true } });
      }
      CD.registerTab("system", {
        title: "Системные настройки",
        group: "Система",
        order: 10,
        render: (el) => this._render(el)
      });
      CD.registerTab("plugins-sec", {
        title: "Плагины и безопасность",
        group: "Система",
        order: 20,
        render: (el) => this._renderSecurity(el)
      });
      CD.registerTab("updates", {
        title: "Обновления",
        group: "Система",
        order: 30,
        render: (el) => this._renderUpdates(el)
      });
      CD.registerTab("logs", {
        title: "Логи",
        group: "Система",
        order: 40,
        hidden: () => !CD.getSetting("system:verboseDiag", false),
        render: (el) => this._renderLogs(el)
      });

      this._showPostUpdateNotice();

      if (CD.getSetting("system:checkUpdatesOnBoot", true) !== false) {
        this._bootUpdateTimer = setTimeout(() => this._checkAndMaybeAutoUpdate(), 8000);
        this._scheduleUpdatePoll();
      }
    },

    _scheduleUpdatePoll() {
      clearTimeout(this._pollUpdateTimer);
      const run = this._run;
      if (!run) return;
      this._pollUpdateTimer = setTimeout(async () => {
        if (this._run !== run) return;
        await this._checkAndMaybeAutoUpdate();
        if (this._run === run) this._scheduleUpdatePoll();
      }, 6 * 60 * 60 * 1000);
    },

    teardown(CD) {
      this._run = null;
      this._pendingUpdateTarget = null;
      this._pendingUpdateInfo = null;
      this._stopIdleInstallMonitor();
      this._onPlaybackActivity?.();
      this._onPlaybackActivity = null;
      if (this._onUserActivity) {
        for (const ev of ["pointerdown", "keydown", "wheel"]) {
          window.removeEventListener?.(ev, this._onUserActivity, true);
        }
        this._onUserActivity = null;
      }
      clearTimeout(this._bootUpdateTimer);
      clearTimeout(this._pollUpdateTimer);
      clearTimeout(this._noticeTimer);
      if (CD.getSetting("system:preventSleep", false)) CD.bridge("/power-save", { method: "POST", body: { enabled: false } });
      CD.tabs.delete("system");
      CD.tabs.delete("plugins-sec");
      CD.tabs.delete("updates");
      CD.tabs.delete("logs");
    },

    _showPostUpdateNotice() {
      const CD = this._CD;
      const notice = CD.getSetting("system:justUpdated", null);
      if (!notice || typeof notice !== "object") return;
      CD.setSetting("system:justUpdated", null);
      if (notice.at && Date.now() - notice.at > 15 * 60 * 1000) return;
      const run = this._run;
      const ver = notice.version || CD.version;
      const sha = notice.sha ? ` (${notice.sha})` : "";
      const text = notice.restore
        ? "Предыдущая версия DeezerPulse восстановлена"
        : `Обновление DeezerPulse v${ver}${sha} установлено`;
      this._noticeTimer = setTimeout(() => {
        if (this._run === run) CD.toast(text, 6000);
      }, 1200);
    },

    async _checkUpdates() {
      const res = await this._CD.bridge("/git-update-check", { method: "GET", timeoutMs: 48000 });
      if (res) this._lastUpdateCheck = { ...res, checkedAt: Date.now() };
      return res;
    },

    async _applyUpdate(restore = false, info = this._lastUpdateCheck) {
      if (!this._run || this._applying) return false;
      this._stopIdleInstallMonitor();
      this._pendingUpdateTarget = null;
      this._pendingUpdateInfo = null;
      this._applying = true;
      const CD = this._CD;
      const res = await CD.bridge("/git-update-apply", { method: "POST", body: { target: info?.target, restore }, timeoutMs: 48000 });
      this._applying = false;
      if (!res?.ok) {
        CD.toast(res?.error ? `Ошибка обновления: ${res.error}` : "Не удалось установить обновление");
        return false;
      }
      if (restore) CD.setSetting("system:autoUpdate", false);
      CD.setSetting("system:justUpdated", {
        version: res.version || info?.version || CD.version,
        sha: res.sha || info?.remoteSha || "",
        mode: res.mode || "reload",
        restore: Boolean(restore),
        at: Date.now()
      });
      if (res.mode === "relaunch") {
        CD.toast("Обновление загружено — перезапуск Deezer…", 4000);
      } else {
        CD.toast(restore ? "Предыдущий интерфейс восстановлен — перезагрузка..." : "Обновление загружено — перезапуск мода...", 2500);
        setTimeout(() => location.reload(), 900);
      }
      return true;
    },

    _stopIdleInstallMonitor() {
      clearTimeout(this._idleInstallTimer);
      this._idleInstallTimer = null;
    },

    _scheduleIdleInstallCheck(run) {
      this._stopIdleInstallMonitor();
      if (!run || this._run !== run || !this._pendingUpdateInfo) return;
      this._idleInstallTimer = setTimeout(async () => {
        if (this._run !== run || !this._pendingUpdateInfo) return;
        const installed = await this._tryIdleInstall(run);
        if (!installed && this._run === run && this._pendingUpdateInfo) {
          this._scheduleIdleInstallCheck(run);
        }
      }, this._IDLE_CHECK_MS);
    },

    async _getIdleSeconds() {
      const appIdleSec = Math.max(0, (Date.now() - (this._lastActivityAt || Date.now())) / 1000);
      const res = await this._CD?.bridge?.("/idle-time", { method: "GET", timeoutMs: 2000 }).catch(() => null);
      const osIdleSec = Number(res?.seconds);
      if (Number.isFinite(osIdleSec) && osIdleSec >= 0) {
        return Math.min(osIdleSec, appIdleSec);
      }
      return appIdleSec;
    },

    async _tryIdleInstall(run = this._run) {
      const CD = this._CD;
      const info = this._pendingUpdateInfo;
      if (!run || run !== this._run || this._applying || !info) return false;
      if (CD.getSetting("system:autoUpdate", true) === false) {
        this._stopIdleInstallMonitor();
        this._pendingUpdateInfo = null;
        return false;
      }
      if (CD.dz.state()?.playing) {
        this._lastActivityAt = Date.now();
        return false;
      }
      if (typeof document !== "undefined" && document.getElementById?.("cd-panel-backdrop")) {
        return false;
      }
      const idleSec = await this._getIdleSeconds();
      if (this._run !== run || this._applying || !this._pendingUpdateInfo) return false;
      if (idleSec < this._IDLE_THRESHOLD_SEC) return false;
      this._stopIdleInstallMonitor();
      this._pendingUpdateInfo = null;
      return Boolean(await this._applyUpdate(false, info));
    },

    async _checkAndMaybeAutoUpdate() {
      const CD = this._CD;
      const run = this._run;
      if (!run || this._applying || !CD.getSetting("system:checkUpdatesOnBoot", true)) return;
      const info = await this._checkUpdates();
      if (!run || run !== this._run || this._applying || !CD.getSetting("system:checkUpdatesOnBoot", true)) return;
      if (!info?.ok || !info.hasUpdate) return;
      const autoEnabled = CD.getSetting("system:autoUpdate", true) !== false;
      const targetKey = info.target || "__pending__";
      if (this._pendingUpdateTarget === targetKey && (this._pendingUpdateInfo || !autoEnabled)) return;
      const countText = info.behind > 0 ? ` (+${info.behind})` : "";
      if (autoEnabled) {
        this._pendingUpdateTarget = targetKey;
        this._pendingUpdateInfo = info;
        CD.toast(`Доступно обновление DeezerPulse${countText} — установится после часа неактивности`, 5000);
        const installed = await this._tryIdleInstall(run);
        if (!installed && this._run === run && this._pendingUpdateInfo) {
          this._scheduleIdleInstallCheck(run);
        }
      } else if (this._pendingUpdateTarget !== targetKey) {
        this._pendingUpdateTarget = targetKey;
        CD.toast(`Доступно обновление DeezerPulse${countText}: «${info.latestMessage || info.remoteSha}» (вкладка «Обновления»)`, 6000);
      }
    },

    async _renderUpdates(el) {
      const CD = this._CD;
      el.innerHTML = "";

      const statusCard = document.createElement("div");
      statusCard.className = "cd-card";
      const renderStatus = (info, loading = false) => {
        if (loading) {
          statusCard.innerHTML = `
            <div class="cd-row">
              <div>
                <div class="cd-card-title">DeezerPulse · Проверка Git</div>
                <div class="cd-muted" style="margin-top:4px">Запрос обновлений с origin/main...</div>
              </div>
              <span class="cd-status"><span class="cd-dot"></span>Проверка</span>
            </div>
          `;
          return;
        }
        if (!info) {
          statusCard.innerHTML = `
            <div class="cd-card-title" style="margin-bottom:6px">Мост обновлений недоступен</div>
            <div class="cd-muted">Переустановите хук командой <kbd class="cd-kbd">.\\install.ps1</kbd> и перезапустите Deezer</div>
          `;
          return;
        }
        const badgeText = !info.ok
          ? "Ошибка проверки"
          : info.hasUpdate
            ? info.behind ? `Доступно обновление (+${info.behind})` : "Повторить установку"
            : "Актуальная версия";
        const detail = !info.ok
          ? info.error || "Не удалось подключиться к Git-репозиторию"
          : info.hasUpdate
            ? `Последний коммит (${info.remoteSha}): ${info.latestMessage || "обновление"}`
            : `Версия v${info.version} · коммит ${info.localSha || "—"}`;

        const autoOn = CD.getSetting("system:autoUpdate", true) !== false;
        statusCard.innerHTML = `
          <div class="cd-row" style="margin-bottom:12px">
            <div class="cd-field-copy">
              <div class="cd-card-title">DeezerPulse v${CD.esc(info.version || CD.version)}</div>
              <div class="cd-muted" style="margin-top:4px">${CD.esc(detail)}</div>
            </div>
            <span class="cd-status"><span class="cd-dot ${info.ok && !info.hasUpdate ? "live" : ""}"></span>${CD.esc(badgeText)}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="cd-btn secondary" id="cd-upd-check">Проверить обновления</button>
            <button type="button" class="cd-btn ${autoOn ? "" : "secondary"}" id="cd-upd-toggle-auto">Автообновление: ${autoOn ? "ВКЛ" : "ВЫКЛ"}</button>
            ${info.hasUpdate ? `<button type="button" class="cd-btn" id="cd-upd-apply">Обновить сейчас</button>` : ""}
          </div>
        `;
        if (info.canRestore) {
          const restore = document.createElement("button");
          restore.className = "cd-btn secondary";
          restore.textContent = "Вернуть предыдущий интерфейс и отключить автообновление";
          restore.onclick = () => this._applyUpdate(true);
          statusCard.lastElementChild.appendChild(restore);
        }
        statusCard.querySelector("#cd-upd-check")?.addEventListener("click", async () => {
          renderStatus(null, true);
          const fresh = await this._checkUpdates();
          renderStatus(fresh, false);
        });
        statusCard.querySelector("#cd-upd-toggle-auto")?.addEventListener("click", () => {
          const next = !(CD.getSetting("system:autoUpdate", true) !== false);
          CD.setSetting("system:autoUpdate", next);
          if (next) {
            CD.setSetting("system:checkUpdatesOnBoot", true);
            this._scheduleUpdatePoll();
          } else {
            this._stopIdleInstallMonitor();
            this._pendingUpdateTarget = null;
            this._pendingUpdateInfo = null;
          }
          CD.toast(next ? "Автообновление включено (установка при неактивности 1 час)" : "Автообновление выключено");
          this._renderUpdates(el);
        });
        statusCard.querySelector("#cd-upd-apply")?.addEventListener("click", async (e) => {
          e.currentTarget.disabled = true;
          e.currentTarget.textContent = "Обновление...";
          const ok = await this._applyUpdate(false, info);
          if (!ok) {
            const fresh = await this._checkUpdates();
            renderStatus(fresh, false);
          }
        });
      };

      el.appendChild(statusCard);

      const optsCard = document.createElement("div");
      optsCard.className = "cd-card";
      optsCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Автоматическое обновление с Git</div>`;
      CD.renderSettingsSchema(optsCard, [
        {
          key: "system:checkUpdatesOnBoot",
          type: "toggle",
          label: "Проверять обновления автоматически",
          hint: "Выполняет тихий git fetch при запуске Deezer и раз в 6 часов",
          default: true,
          onChange: (val) => {
            if (val) this._scheduleUpdatePoll();
            else {
              clearTimeout(this._bootUpdateTimer);
              clearTimeout(this._pollUpdateTimer);
            }
          }
        },
        {
          key: "system:autoUpdate",
          type: "toggle",
          label: "Автоматически устанавливать обновления при неактивности",
          hint: "Устанавливает обновление только после 1 часа бездействия ПК и на паузе (никогда не прерывает прослушивание)",
          default: true,
          onChange: (val) => {
            if (!val) {
              this._stopIdleInstallMonitor();
              this._pendingUpdateTarget = null;
              this._pendingUpdateInfo = null;
            }
            const btn = statusCard.querySelector("#cd-upd-toggle-auto");
            if (btn) {
              btn.textContent = `Автообновление: ${val ? "ВКЛ" : "ВЫКЛ"}`;
              btn.classList.toggle("secondary", !val);
            }
          }
        }
      ]);
      el.appendChild(optsCard);

      const dangerCard = document.createElement("div");
      dangerCard.className = "cd-card";
      dangerCard.innerHTML = `
        <div class="cd-row">
          <div class="cd-field-copy">
            <div class="cd-card-title">Удаление аддона</div>
            <div class="cd-muted" style="margin-top:4px">Удаляет хук DeezerPulse из app.asar и перезапускает чистый Deezer</div>
          </div>
          <button type="button" class="cd-btn secondary" id="cd-upd-uninstall" style="border-color:rgba(255,95,95,0.45);color:#ff6b6b">Удалить мод</button>
        </div>
      `;
      let confirmUninstall = false;
      let confirmTimer = null;
      const uninstallBtn = dangerCard.querySelector("#cd-upd-uninstall");
      uninstallBtn?.addEventListener("click", async () => {
        if (!confirmUninstall) {
          confirmUninstall = true;
          uninstallBtn.textContent = "Точно удалить? Нажмите ещё раз";
          clearTimeout(confirmTimer);
          confirmTimer = setTimeout(() => {
            confirmUninstall = false;
            uninstallBtn.textContent = "Удалить мод";
          }, 6000);
          return;
        }
        clearTimeout(confirmTimer);
        uninstallBtn.disabled = true;
        uninstallBtn.textContent = "Удаление...";
        const res = await CD.bridge("/uninstall-mod", { method: "POST", body: {}, timeoutMs: 15000 });
        if (res?.ok) {
          CD.toast("Удаление DeezerPulse — Deezer перезапустится без мода…", 5000);
        } else {
          confirmUninstall = false;
          uninstallBtn.disabled = false;
          uninstallBtn.textContent = "Удалить мод";
          CD.toast("Не удалось удалить автоматически — запустите .\\install.ps1 -Uninstall", 5000);
        }
      });
      el.appendChild(dangerCard);

      if (this._lastUpdateCheck && Date.now() - this._lastUpdateCheck.checkedAt < 60_000) {
        renderStatus(this._lastUpdateCheck, false);
      } else {
        renderStatus(null, true);
        const fresh = await this._checkUpdates();
        renderStatus(fresh, false);
      }
    },

    _renderSecurity(el) {
      const CD = this._CD;
      el.innerHTML = "";

      const secCard = document.createElement("div");
      secCard.className = "cd-card";
      const bridgeOk = Boolean(window.__CD_BRIDGE__?.url && window.__CD_BRIDGE__?.token);
      const hosts = CD.getAllowedHosts ? CD.getAllowedHosts() : [];
      secCard.innerHTML = `
        <div class="cd-row" style="margin-bottom:12px">
          <div class="cd-field-copy">
            <div class="cd-card-title">Сетевая изоляция и локальный мост</div>
            <div class="cd-muted" style="margin-top:2px">Запросы разрешены только на домены из белого списка, без отправки кук и токенов Deezer</div>
          </div>
          <span class="cd-status"><span class="cd-dot ${bridgeOk ? "live" : ""}"></span>${bridgeOk ? "Мост защищён токеном" : "Мост неактивен"}</span>
        </div>
        <div class="cd-muted" style="margin-bottom:8px">Разрешённые хосты (${hosts.length}):</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${hosts.map((h) => `<kbd class="cd-kbd">${h}</kbd>`).join("")}
        </div>
      `;
      el.appendChild(secCard);

      const plugCard = document.createElement("div");
      plugCard.className = "cd-card";
      const entries = [...(CD.pluginPermissions?.entries?.() || [])];
      plugCard.innerHTML = `
        <div class="cd-row" style="margin-bottom:8px">
          <div class="cd-field-copy">
            <div class="cd-card-title">Площадка локальных плагинов</div>
            <div class="cd-muted" style="margin-top:2px">Создание шаблона: <kbd class="cd-kbd">npm.cmd run mod -- create-plugin my-plugin</kbd></div>
          </div>
          <button type="button" class="cd-btn secondary" id="cd-open-plugins-btn">Открыть папку</button>
        </div>
        <div class="cd-muted" style="margin-bottom:12px">После добавления плагина выполните <kbd class="cd-kbd">npm.cmd run mod -- build</kbd> и <kbd class="cd-kbd">Ctrl+R</kbd></div>
      `;
      plugCard.querySelector("#cd-open-plugins-btn")?.addEventListener("click", async () => {
        const res = await CD.bridge("/open-plugins", { method: "POST", body: {} });
        if (!res?.ok) CD.toast("Мост Electron недоступен — откройте папку mod/plugins вручную");
      });
      if (!entries.length) {
        const empty = document.createElement("div");
        empty.className = "cd-muted";
        empty.textContent = "Сторонние локальные плагины не подключены — работают только встроенные модули";
        plugCard.appendChild(empty);
      } else {
        const list = document.createElement("div");
        list.className = "cd-schema";
        for (const [pid, perms] of entries) {
          const row = document.createElement("div");
          row.className = "cd-row cd-schema-row";
          row.innerHTML = `
            <div class="cd-field-label">${pid}</div>
            <div class="cd-muted">${perms.length ? perms.join(", ") : "без сетевых прав"}</div>
          `;
          list.appendChild(row);
        }
        plugCard.appendChild(list);
      }
      el.appendChild(plugCard);
    },

    _renderLogs(el) {
      const CD = this._CD;
      const audio = CD.modules.get("audio");
      el.innerHTML = "";

      const cfCard = document.createElement("div");
      cfCard.className = "cd-card";
      cfCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:8px">Кроссфейд · состояние и переходы</div>`;
      const statusEl = document.createElement("div");
      statusEl.className = "cd-field-label";
      statusEl.textContent = audio?._lastTransition || "Пока нет данных о наложении.";
      const histEl = document.createElement("div");
      histEl.className = "cd-muted";
      histEl.style.cssText = "white-space:pre-line;margin-top:8px;font-family:ui-monospace,Consolas,monospace;font-size:12px";
      histEl.textContent = audio?._transitions?.length ? audio._transitions.join("\n") : "История переходов пуста.";
      if (audio) {
        audio._statusEl = statusEl;
        audio._historyEl = histEl;
      }
      cfCard.append(statusEl, histEl);
      el.appendChild(cfCard);

      const logCard = document.createElement("div");
      logCard.className = "cd-card";
      logCard.innerHTML = `
        <div class="cd-row" style="margin-bottom:10px">
          <div class="cd-card-title">Журнал событий (${CD._logs.length})</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="cd-btn secondary" id="cd-logs-refresh">Обновить</button>
            <button type="button" class="cd-btn secondary" id="cd-logs-copy">Копировать</button>
            <button type="button" class="cd-btn secondary" id="cd-logs-clear">Очистить</button>
          </div>
        </div>
      `;
      const pre = document.createElement("pre");
      pre.className = "cd-muted";
      pre.style.cssText = "margin:0;max-height:320px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.45;background:var(--cd-surface-2);border:1px solid var(--cd-line);border-radius:8px;padding:10px 12px";
      const formatLogs = () => CD._logs.map(entry => {
        const t = new Date(entry.at).toLocaleTimeString();
        return `[${t}] [${entry.level}] ${entry.text}`;
      }).join("\n");
      pre.textContent = CD._logs.length ? formatLogs() : "Записей пока нет.";
      logCard.appendChild(pre);

      logCard.querySelector("#cd-logs-refresh").addEventListener("click", () => this._renderLogs(el));
      logCard.querySelector("#cd-logs-copy").addEventListener("click", async () => {
        const dump = [
          "=== Crossfade ===",
          audio?._lastTransition || "",
          ...(audio?._transitions || []),
          "",
          "=== Logs ===",
          formatLogs()
        ].join("\n").trim();
        try {
          await navigator.clipboard.writeText(dump);
          CD.toast("Логи скопированы в буфер обмена");
        } catch {
          CD.toast("Не удалось скопировать логи");
        }
      });
      logCard.querySelector("#cd-logs-clear").addEventListener("click", () => {
        CD._logs.length = 0;
        if (audio) audio._transitions.length = 0;
        this._renderLogs(el);
      });
      el.appendChild(logCard);
    },

    _buildDiagnosticReport() {
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      const flow = CD.modules.get("flow");
      const audio = CD.modules.get("audio");
      const st = CD.dz.state?.() || null;
      const bridgeOk = Boolean(window.__CD_BRIDGE__?.url && window.__CD_BRIDGE__?.token);
      const ua = String(navigator?.userAgent || "").match(/(?:Electron|Chrome)\/[\d.]+/g)?.join(" ") || "unknown";
      const theme = document.body?.classList?.contains("cd-light-theme") ? "light" : "dark";
      const route = String(location?.pathname || "/").replace(/\/\d+/g, "/:id");

      let sidebarOk = false;
      let hostOk = false;
      let apolloOk = false;
      try { sidebarOk = Boolean(flow?._findSidebarList?.()?.list); } catch {}
      try { hostOk = Boolean(flow?._findContentHost?.()); } catch {}
      try { apolloOk = Boolean(reco?._recommendationClient?.()); } catch {}

      const mods = [...CD.modules.values()].map((m) => `${m.id}:${m.active ? "on" : "off"}`).join(", ");
      const sync = reco?._syncDiag || null;
      const syncLine = sync
        ? `lastSync=${sync.lastSyncAt ? new Date(sync.lastSyncAt).toISOString() : "never"}, history+${sync.historyAdded || 0}, excl+${sync.exclusionsAdded || 0}, pushOk=${sync.lastPushOk}, syncError=${sync.syncError || "-"}, lastError=${sync.lastError || "-"}`
        : "none";

      const sanitize = (text) => String(text || "")
        .replace(/(api_token|token|authorization|cookie|arl)=[^&\s"']+/gi, "$1=***")
        .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer ***");

      const recentLogs = (CD._logs || []).slice(0, 25).map((entry) => {
        const ts = new Date(entry.at).toISOString().slice(11, 19);
        return `[${ts}] [${entry.level}] ${sanitize(entry.text)}`;
      });

      return [
        "=== DeezerPulse Diagnostic Report ===",
        `Version: ${CD.version}${CD.revision ? ` (${CD.revision})` : ""}`,
        `Time: ${new Date().toISOString()}`,
        `Runtime: ${ua} | Theme: ${theme} | Route: ${route}`,
        `Bridge: ${bridgeOk ? "ok" : "unavailable"} | rpcPort: ${window.__CD_BRIDGE__?.rpcPort || 45721}`,
        `Player: ${window.dzPlayer ? "ok" : "missing"} | playing=${Boolean(st?.playing)} | count=${st?.count ?? 0} | hasSong=${Boolean(st?.song?.id)}`,
        `Integrations: sidebar=${sidebarOk ? "ok" : "missing"}, contentHost=${hostOk ? "ok" : "missing"}, apollo=${apolloOk ? "ok" : "missing"}, webgl=${flow?._vizGl ? "ok" : "fallback"}`,
        `Audio: eq=${CD.getSetting("audio:eqEnabled", false) ? "on" : "off"}, ctx=${audio?._eqCtx?.state || "idle"}, crossfade=${CD.getSetting("audio:crossfadeSec", 0)}s, eco=${CD.getSetting("system:eco", true) !== false ? "on" : "off"}`,
        `Flow+: mode=${flow?.getMode?.() || "?"}, active=${Boolean(reco?._flowPlusActive)}, kind=${reco?._lastKind || "-"}, mixTracks=${reco?._lastMix?.tracks?.length || 0}, viz=${CD.getSetting("flow:visualizer", "cloud")}`,
        `Sync: ${syncLine}`,
        `Modules: ${mods}`,
        "",
        "=== Recent Logs (last 25) ===",
        ...(recentLogs.length ? recentLogs : ["(empty)"])
      ].join("\n");
    },

    async _render(el) {
      const CD = this._CD;
      el.innerHTML = `<div class="cd-card"><div class="cd-muted">Загрузка системных параметров...</div></div>`;
      const autostart = await CD.bridge("/autostart", { method: "GET" });
      const powerSt = await CD.bridge("/power-save", { method: "GET" });
      el.innerHTML = "";

      const sysCard = document.createElement("div");
      sysCard.className = "cd-card";
      const preventOn = Boolean(powerSt?.enabled ?? CD.getSetting("system:preventSleep", false));
      const diagOn = Boolean(CD.getSetting("system:verboseDiag", false));
      const ecoOn = CD.getSetting("system:eco", true) !== false;
      sysCard.innerHTML = `
        <div class="cd-card-title">Поведение приложения и отладка</div>
        <div class="cd-schema">
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Экономия ресурсов в фоне</div>
              <div class="cd-muted">Реже обновлять интерфейс и опрашивать плеер, когда Deezer свёрнут</div>
            </div>
            <label class="cd-switch"><input type="checkbox" id="cd-sys-eco" ${ecoOn ? "checked" : ""}><span class="cd-slider"></span></label>
          </div>
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Предотвращать отключение монитора</div>
              <div class="cd-muted">Пока окно Deezer открыто, экран не будет гаснуть от бездействия</div>
            </div>
            <label class="cd-switch"><input type="checkbox" id="cd-sys-nosleep" ${preventOn ? "checked" : ""} ${!powerSt ? "disabled" : ""}><span class="cd-slider"></span></label>
          </div>
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Подробная диагностика и вкладка «Логи»</div>
              <div class="cd-muted">Показывает скрытую вкладку «Логи» (кроссфейд и события модулей) и выводит диагностику в консоль</div>
            </div>
            <label class="cd-switch"><input type="checkbox" id="cd-sys-diag" ${diagOn ? "checked" : ""}><span class="cd-slider"></span></label>
          </div>
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Отчёт диагностики</div>
              <div class="cd-muted">Копирует сводку состояния модулей, плеера, синхронизации и последних ошибок (без токенов и паролей)</div>
            </div>
            <button type="button" class="cd-btn secondary" id="cd-sys-copy-report">Скопировать отчёт</button>
          </div>
          <div class="cd-row cd-schema-row">
            <div class="cd-field-copy">
              <div class="cd-field-label">Режим разработчика (DevTools)</div>
              <div class="cd-muted">Открывает отдельное окно Chromium DevTools для отладки и CSS-правок</div>
            </div>
            <button type="button" class="cd-btn secondary" id="cd-sys-devtools" ${!window.__CD_BRIDGE__?.url ? "disabled" : ""}>Открыть / закрыть</button>
          </div>
        </div>
      `;
      sysCard.querySelector("#cd-sys-eco").addEventListener("change", (e) => {
        CD.setSetting("system:eco", e.target.checked);
      });
      sysCard.querySelector("#cd-sys-nosleep").addEventListener("change", async (e) => {
        const want = e.target.checked;
        CD.setSetting("system:preventSleep", want);
        const res = await CD.bridge("/power-save", { method: "POST", body: { enabled: want } });
        if (res) CD.toast(res.enabled ? "Блокировка сна монитора включена" : "Блокировка сна монитора выключена");
        else CD.toast("Локальный мост Electron недоступен");
      });
      sysCard.querySelector("#cd-sys-diag").addEventListener("change", (e) => {
        CD.setSetting("system:verboseDiag", e.target.checked);
        CD.toast(e.target.checked ? "Диагностика включена — вкладка «Логи» доступна в разделе «Система»" : "Диагностика выключена — вкладка «Логи» скрыта");
        CD.renderPanel();
      });
      sysCard.querySelector("#cd-sys-copy-report").addEventListener("click", async () => {
        const report = this._buildDiagnosticReport();
        try {
          await navigator.clipboard.writeText(report);
          CD.toast("Отчёт диагностики скопирован в буфер обмена");
        } catch {
          CD.toast("Не удалось скопировать отчёт диагностики");
        }
      });
      sysCard.querySelector("#cd-sys-devtools").addEventListener("click", async () => {
        const res = await CD.bridge("/devtools", { method: "POST", body: {} });
        if (!res?.ok) CD.toast("Не удалось переключить DevTools");
      });
      el.appendChild(sysCard);

      /* 1. Windows Autostart */
      const autoCard = document.createElement("div");
      autoCard.className = "cd-card";
      if (!autostart) {
        autoCard.innerHTML = `
          <div class="cd-card-title" style="margin-bottom:4px">Автозапуск Windows</div>
          <div class="cd-muted">Локальный мост Electron недоступен (переустановите хук командой <kbd class="cd-kbd">.\install.ps1</kbd>)</div>
        `;
      } else {
        autoCard.innerHTML = `
          <div class="cd-card-title">Автозапуск Deezer при старте Windows</div>
          <div class="cd-schema">
            <div class="cd-row cd-schema-row">
              <div class="cd-field-copy">
                <div class="cd-field-label">Запускать Deezer при входе в систему</div>
                <div class="cd-muted">Используется реестр текущего пользователя (HKCU\\...\\Run), права администратора не требуются</div>
              </div>
              <label class="cd-switch"><input type="checkbox" id="cd-sys-auto" ${autostart.enabled ? "checked" : ""}><span class="cd-slider"></span></label>
            </div>
            <div class="cd-row cd-schema-row">
              <div class="cd-field-copy">
                <div class="cd-field-label">Запускать в свёрнутом состоянии</div>
                <div class="cd-muted">Передаёт флаг <kbd class="cd-kbd">--cd-minimized</kbd> и автоматически сворачивает окно при старте</div>
              </div>
              <label class="cd-switch"><input type="checkbox" id="cd-sys-min" ${autostart.minimized ? "checked" : ""}><span class="cd-slider"></span></label>
            </div>
          </div>
        `;
        const autoInp = autoCard.querySelector("#cd-sys-auto");
        const minInp = autoCard.querySelector("#cd-sys-min");
        const syncMinState = () => {
          minInp.disabled = !autoInp.checked;
          if (!autoInp.checked) minInp.checked = false;
        };
        syncMinState();
        const save = async () => {
          syncMinState();
          const res = await CD.bridge("/autostart", {
            method: "POST",
            body: { enabled: autoInp.checked, minimized: minInp.checked }
          });
          if (res) CD.toast(res.enabled ? "Автозапуск обновлён" : "Автозапуск отключён");
          else CD.toast("Не удалось изменить автозапуск");
        };
        autoInp.addEventListener("change", save);
        minInp.addEventListener("change", save);
      }
      el.appendChild(autoCard);

      /* 2. Backup / Import settings */
      const backupCard = document.createElement("div");
      backupCard.className = "cd-card";
      backupCard.innerHTML = `
        <div class="cd-card-title" style="margin-bottom:10px">Резервная копия настроек DeezerPulse</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button type="button" class="cd-btn secondary" id="cd-exp-btn">Экспортировать JSON</button>
          <button type="button" class="cd-btn secondary" id="cd-imp-btn">Импортировать JSON</button>
          <input type="file" id="cd-imp-file" accept="application/json,.json" style="display:none">
        </div>
      `;
      backupCard.querySelector("#cd-exp-btn").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(CD.exportSettings(), null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "cleandeezer-settings.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        CD.toast("Настройки экспортированы.");
      });
      const fileInput = backupCard.querySelector("#cd-imp-file");
      backupCard.querySelector("#cd-imp-btn").addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          CD.importSettings(JSON.parse(text));
          CD.toast("Настройки импортированы. Перезагрузите окно (Ctrl+R) для полного применения.");
        } catch (error) {
          CD.toast(error?.message || "Ошибка чтения JSON файла.");
        }
      });
      el.appendChild(backupCard);
    }
  });
