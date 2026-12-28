  window.CleanDeezer.register({
    id: "system",
    title: "Система и резервные копии",
    description: "Автозапуск Deezer при старте Windows (включая свёрнутый режим) и экспорт/импорт настроек.",
    defaultEnabled: true,

    _bootUpdateTimer: null,
    _lastUpdateCheck: null,

    setup(CD) {
      this._CD = CD;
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

      if (CD.getSetting("system:checkUpdatesOnBoot", true) !== false) {
        this._bootUpdateTimer = setTimeout(() => this._checkAndMaybeAutoUpdate(), 4000);
      }
    },

    teardown(CD) {
      clearTimeout(this._bootUpdateTimer);
      CD.tabs.delete("system");
      CD.tabs.delete("plugins-sec");
      CD.tabs.delete("updates");
    },

    async _checkUpdates() {
      const res = await this._CD.bridge("/git-update-check", { method: "GET", timeoutMs: 20000 });
      if (res) this._lastUpdateCheck = { ...res, checkedAt: Date.now() };
      return res;
    },

    async _applyUpdate() {
      const CD = this._CD;
      const res = await CD.bridge("/git-update-apply", { method: "POST", body: {}, timeoutMs: 30000 });
      if (!res?.ok) {
        CD.toast(res?.error ? `Ошибка обновления: ${res.error}` : "Не удалось установить обновление");
        return false;
      }
      if (res.mode === "relaunch") {
        CD.toast("Обновление установлено — перезапуск Deezer...", 4000);
      } else {
        CD.toast("DeezerPulse обновлён — перезагрузка интерфейса...", 2500);
        setTimeout(() => location.reload(), 900);
      }
      return true;
    },

    async _checkAndMaybeAutoUpdate() {
      const CD = this._CD;
      const info = await this._checkUpdates();
      if (!info?.ok || !info.hasUpdate) return;
      if (CD.getSetting("system:autoUpdate", true) !== false) {
        CD.toast(`Найдено обновление DeezerPulse (+${info.behind}) — устанавливаю...`, 4000);
        await this._applyUpdate();
      } else {
        CD.toast(`Доступно обновление DeezerPulse (+${info.behind}): «${info.latestMessage || info.remoteSha}»`, 6000);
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
            <div class="cd-muted">Переустановите хук командой <kbd class="cd-kbd">.\install.ps1</kbd> и перезапустите Deezer</div>
          `;
          return;
        }
        const badgeText = !info.ok
          ? "Ошибка проверки"
          : info.hasUpdate
            ? `Доступно обновление (+${info.behind})`
            : "Актуальная версия";
        const detail = !info.ok
          ? info.error || "Не удалось подключиться к Git-репозиторию"
          : info.hasUpdate
            ? `Последний коммит (${info.remoteSha}): ${info.latestMessage || "обновление"}`
            : `Версия v${info.version} · коммит ${info.localSha || "—"}`;

        statusCard.innerHTML = `
          <div class="cd-row" style="margin-bottom:12px">
            <div class="cd-field-copy">
              <div class="cd-card-title">DeezerPulse v${CD.esc(info.version || "2.0.0")}</div>
              <div class="cd-muted" style="margin-top:4px">${CD.esc(detail)}</div>
            </div>
            <span class="cd-status"><span class="cd-dot ${info.ok && !info.hasUpdate ? "live" : ""}"></span>${CD.esc(badgeText)}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="cd-btn secondary" id="cd-upd-check">Проверить обновления</button>
            ${info.hasUpdate ? `<button type="button" class="cd-btn" id="cd-upd-apply">Обновить сейчас</button>` : ""}
          </div>
        `;
        statusCard.querySelector("#cd-upd-check")?.addEventListener("click", async () => {
          renderStatus(null, true);
          const fresh = await this._checkUpdates();
          renderStatus(fresh, false);
        });
        statusCard.querySelector("#cd-upd-apply")?.addEventListener("click", async (e) => {
          e.currentTarget.disabled = true;
          e.currentTarget.textContent = "Обновление...";
          const ok = await this._applyUpdate();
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
          label: "Проверять обновления при запуске Deezer",
          hint: "Выполняет тихий git fetch при старте приложения",
          default: true
        },
        {
          key: "system:autoUpdate",
          type: "toggle",
          label: "Автоматически обновляться при появлении новой версии",
          hint: "Подтягивает изменения с GitHub, пересобирает бандл и перезагружает мод (или перезапускает Deezer при обновлении хука)",
          default: true
        }
      ]);
      el.appendChild(optsCard);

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

    async _render(el) {
      const CD = this._CD;
      el.innerHTML = `<div class="cd-card"><div class="cd-muted">Загрузка системных параметров...</div></div>`;
      const autostart = await CD.bridge("/autostart", { method: "GET" });
      const powerSt = await CD.bridge("/power-save", { method: "GET" });
      el.innerHTML = "";

      /* 0. PulseSync-style Electron System Options */
      const sysCard = document.createElement("div");
      sysCard.className = "cd-card";
      const preventOn = Boolean(powerSt?.enabled ?? CD.getSetting("system:preventSleep", false));
      const diagOn = Boolean(CD.getSetting("system:verboseDiag", false));
      sysCard.innerHTML = `
        <div class="cd-card-title" style="margin-bottom:10px">Поведение приложения и отладка</div>
        <div class="cd-row" style="margin-bottom:12px">
          <div class="cd-field-copy">
            <div class="cd-field-label">Предотвращать отключение монитора</div>
            <div class="cd-muted" style="font-size:12px">Пока окно Deezer открыто, экран не будет гаснуть от бездействия</div>
          </div>
          <label class="cd-switch"><input type="checkbox" id="cd-sys-nosleep" ${preventOn ? "checked" : ""} ${!powerSt ? "disabled" : ""}><span class="cd-slider"></span></label>
        </div>
        <div class="cd-row" style="margin-bottom:12px">
          <div class="cd-field-copy">
            <div class="cd-field-label">Подробная диагностика модулей</div>
            <div class="cd-muted" style="font-size:12px">Выводит события и диагностику CleanDeezer в консоль DevTools</div>
          </div>
          <label class="cd-switch"><input type="checkbox" id="cd-sys-diag" ${diagOn ? "checked" : ""}><span class="cd-slider"></span></label>
        </div>
        <div class="cd-row">
          <div class="cd-field-copy">
            <div class="cd-field-label">Режим разработчика (DevTools)</div>
            <div class="cd-muted" style="font-size:12px">Открывает отдельное окно Chromium DevTools для отладки и CSS-правок</div>
          </div>
          <button type="button" class="cd-btn secondary" id="cd-sys-devtools" ${!powerSt ? "disabled" : ""}>Открыть / закрыть</button>
        </div>
      `;
      sysCard.querySelector("#cd-sys-nosleep").addEventListener("change", async (e) => {
        const want = e.target.checked;
        CD.setSetting("system:preventSleep", want);
        const res = await CD.bridge("/power-save", { method: "POST", body: { enabled: want } });
        if (res) CD.toast(res.enabled ? "Блокировка сна монитора включена" : "Блокировка сна монитора выключена");
        else CD.toast("Локальный мост Electron недоступен");
      });
      sysCard.querySelector("#cd-sys-diag").addEventListener("change", (e) => {
        CD.setSetting("system:verboseDiag", e.target.checked);
        CD.toast(e.target.checked ? "Подробная диагностика включена" : "Подробная диагностика выключена");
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
          <div style="font-weight:700;margin-bottom:4px">Автозапуск Windows</div>
          <div class="cd-muted">Локальный мост Electron недоступен (переустановите хук командой <code>npm.cmd run mod -- install</code>).</div>
        `;
      } else {
        autoCard.innerHTML = `
          <div style="font-weight:700;margin-bottom:10px">Автозапуск Deezer при старте Windows</div>
          <div class="cd-row" style="margin-bottom:10px">
            <div>
              <div style="font-size:13px;font-weight:600">Запускать Deezer при входе в систему</div>
              <div class="cd-muted" style="font-size:11px">Используется реестр текущего пользователя (HKCU\\...\\Run), права администратора не требуются.</div>
            </div>
            <label class="cd-switch"><input type="checkbox" id="cd-sys-auto" ${autostart.enabled ? "checked" : ""}><span class="cd-slider"></span></label>
          </div>
          <div class="cd-row">
            <div>
              <div style="font-size:13px;font-weight:600">Запускать в свёрнутом состоянии</div>
              <div class="cd-muted" style="font-size:11px">Передаёт флаг <code>--cd-minimized</code> и автоматически сворачивает окно при старте.</div>
            </div>
            <label class="cd-switch"><input type="checkbox" id="cd-sys-min" ${autostart.minimized ? "checked" : ""}><span class="cd-slider"></span></label>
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
        <div style="font-weight:700;margin-bottom:8px">Резервная копия настроек CleanDeezer</div>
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
        } catch {
          CD.toast("Ошибка чтения JSON файла.");
        }
      });
      el.appendChild(backupCard);
    }
  });
