  window.CleanDeezer.register({
    id: "discord-rpc",
    title: "Discord Rich Presence",
    description: "Расширенное управление локальным сервисом Discord RPC (статус, язык, альбом, версия, кнопки, таймер, переподключение).",
    defaultEnabled: true,

    _port: window.__CD_BRIDGE__?.rpcPort || 45721,
    _status: null,

    async _fetchStatus() {
      try {
        const res = await fetch(`http://127.0.0.1:${this._port}/status`, { mode: "cors", credentials: "omit" });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    },

    async _patch(patch) {
      try {
        const res = await fetch(`http://127.0.0.1:${this._port}/config`, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch)
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    },

    async _serviceAction(action, extra = null) {
      const res = await this._CD.bridge("/rpc-service", { method: "POST", body: { action, ...(extra || {}) } });
      return {
        ok: Boolean(res?.ok),
        output: String(res?.output || ""),
        error: String(res?.error || "")
      };
    },

    setup(CD) {
      this._CD = CD;
      this._fetchStatus().then((ok) => {
        if (this.active && !ok && CD.getSetting("rpc:autoStartWithDeezer", false)) {
          this._serviceAction("start");
        }
      });
      CD.registerTab("rpc", {
        title: "Discord RPC",
        group: "Интеграции",
        order: 10,
        render: (el) => this._render(el)
      });
    },

    teardown(CD) {
      this._patch({ enabled: false });
      CD.tabs.delete("rpc");
    },

    async _render(el) {
      el.innerHTML = `<div class="cd-card"><div class="cd-muted">Подключение к локальному сервису Discord RPC (порт ${this._port})...</div></div>`;
      const st = await this._fetchStatus();
      el.innerHTML = "";
      const bridgeOk = Boolean(window.__CD_BRIDGE__?.url && window.__CD_BRIDGE__?.token);

      if (!st) {
        const lastErr = this._lastStartError || "";
        el.innerHTML = `
          <div class="cd-card">
            <div class="cd-card-title" style="margin-bottom:6px">Сервис Discord RPC не запущен</div>
            <div class="cd-muted">Для первого запуска укажите <b>Application ID</b> из Discord Developer Portal (17–20 цифр). Если ID уже сохранялся ранее, поле можно оставить пустым.</div>
            ${bridgeOk ? `
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
                <input type="text" class="cd-input" id="cd-rpc-app-id" inputmode="numeric" placeholder="Application ID (опционально, если уже настроен)" style="flex:1;min-width:220px">
                <button type="button" class="cd-btn" id="cd-rpc-start">Запустить сервис</button>
                <button type="button" class="cd-btn secondary" id="cd-rpc-retry">Проверить снова</button>
              </div>
              <div class="cd-muted" id="cd-rpc-err" style="margin-top:8px;color:#ff6b7a;display:${lastErr ? "block" : "none"}">${this._CD.esc(lastErr)}</div>
            ` : `
              <div class="cd-muted" style="margin-top:8px">Запустите сервис в папке проекта:<br>
                <kbd class="cd-kbd">npm.cmd run rpc -- setup --app-id &quot;ВАШ_APPLICATION_ID&quot;</kbd></div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                <button type="button" class="cd-btn secondary" id="cd-rpc-retry">Проверить снова</button>
              </div>
            `}
          </div>
        `;
        el.querySelector("#cd-rpc-start")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          const appInput = el.querySelector("#cd-rpc-app-id");
          const errEl = el.querySelector("#cd-rpc-err");
          const appId = String(appInput?.value || "").trim();
          if (appId && !/^\d{17,20}$/.test(appId)) {
            const msg = "Некорректный Application ID — введите 17–20 цифр из Discord Developer Portal";
            this._lastStartError = msg;
            if (errEl) { errEl.textContent = msg; errEl.style.display = "block"; }
            this._CD.toast(msg);
            appInput?.focus?.();
            return;
          }
          btn.disabled = true;
          btn.textContent = "Запуск...";
          const res = await this._serviceAction("start", appId ? { appId } : null);
          if (res.ok) {
            this._lastStartError = "";
            this._CD.toast("Сервис Discord RPC запущен");
            setTimeout(() => { if (this.active && el.isConnected !== false) this._render(el); }, 1200);
          } else {
            const needsId = /APPLICATION_ID|setup/i.test(res.error);
            const msg = needsId
              ? "Укажите Application ID из Discord Developer Portal (17–20 цифр) и нажмите «Запустить сервис»"
              : (res.error || "Не удалось запустить сервис Discord RPC");
            this._lastStartError = msg;
            if (errEl) { errEl.textContent = msg; errEl.style.display = "block"; }
            this._CD.toast(msg);
            btn.disabled = false;
            btn.textContent = "Запустить сервис";
            if (needsId) appInput?.focus?.();
          }
        });
        el.querySelector("#cd-rpc-retry")?.addEventListener("click", () => this._render(el));
        return;
      }
      this._lastStartError = "";

      const top = document.createElement("div");
      top.className = "cd-card";
      const badgeText = !st.enabled ? "Публикация выключена"
        : st.discordConnected ? "Подключено к Discord"
        : st.mediaStatus === "Absent" ? "Ожидание трека в Deezer" : "Ожидание Discord";
      const trackInfo = st.track?.title ? `${st.track.artist ? st.track.artist + " — " : ""}${st.track.title}` : "Ничего не играет";
      const diagText = !st.enabled
        ? "Публикация выключена"
        : st.lastError
          ? "Ошибка отправки: " + st.lastError
          : st.lastAck
            ? "Последнее подтверждение Discord: " + new Date(st.lastAck).toLocaleTimeString() + (st.published ? " · статус отправлен" : " · статус снят")
            : "Пока нет подтверждения отправки";

      top.innerHTML = `
        <div class="cd-row">
          <div class="cd-field-copy">
            <div class="cd-card-title">Статус сервиса</div>
            <div class="cd-muted" style="margin-top:4px">${this._CD.esc(trackInfo)}</div>
            <div class="cd-muted" style="margin-top:2px;font-size:12px">${this._CD.esc(diagText)}</div>
          </div>
          <span class="cd-status"><span class="cd-dot ${st.discordConnected ? "live" : ""}"></span>${this._CD.esc(badgeText)}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid var(--cd-line)">
          <button type="button" class="cd-btn secondary" id="cd-rpc-refresh">Обновить статус</button>
          ${bridgeOk ? '<button type="button" class="cd-btn secondary" id="cd-rpc-restart">Перезапустить</button><button type="button" class="cd-btn secondary" id="cd-rpc-stop">Остановить</button>' : ""}
        </div>
      `;
      top.querySelector("#cd-rpc-refresh")?.addEventListener("click", () => this._render(el));
      top.querySelector("#cd-rpc-restart")?.addEventListener("click", async (e) => {
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = "Перезапуск...";
        const res = await this._serviceAction("restart");
        this._CD.toast(res.ok ? "Сервис Discord RPC перезапущен" : (res.error || "Ошибка перезапуска"));
        setTimeout(() => { if (this.active && el.isConnected !== false) this._render(el); }, 1400);
      });
      top.querySelector("#cd-rpc-stop")?.addEventListener("click", async (e) => {
        e.currentTarget.disabled = true;
        const res = await this._serviceAction("stop");
        this._CD.toast(res.ok ? "Сервис Discord RPC остановлен" : (res.error || "Ошибка остановки"));
        setTimeout(() => { if (this.active && el.isConnected !== false) this._render(el); }, 600);
      });
      el.appendChild(top);

      const addToggle = (target, label, hint, checked, key) => {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";
        row.innerHTML = `
          <div class="cd-field-copy">
            <div class="cd-field-label">${label}</div>
            ${hint ? `<div class="cd-muted">${hint}</div>` : ""}
          </div>
          <label class="cd-switch"><input type="checkbox" ${checked ? "checked" : ""}><span class="cd-slider"></span></label>
        `;
        row.querySelector("input").addEventListener("change", async (e) => {
          const ok = await this._patch({ [key]: e.target.checked });
          this._CD.toast(ok ? "Настройка Discord RPC сохранена" : "Сервис Discord RPC недоступен");
          if (key === "enabled") this._render(el);
        });
        target.appendChild(row);
      };

      const addSelect = (target, label, hint, value, options, key) => {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";
        row.innerHTML = `
          <div class="cd-field-copy">
            <div class="cd-field-label">${label}</div>
            ${hint ? `<div class="cd-muted">${hint}</div>` : ""}
          </div>
        `;
        const sel = document.createElement("select");
        sel.className = "cd-input";
        for (const opt of options) {
          const o = document.createElement("option");
          o.value = opt.value;
          o.textContent = opt.label;
          if (value === opt.value) o.selected = true;
          sel.appendChild(o);
        }
        sel.addEventListener("change", async () => {
          const ok = await this._patch({ [key]: sel.value });
          this._CD.toast(ok ? "Настройка Discord RPC сохранена" : "Сервис Discord RPC недоступен");
        });
        row.appendChild(sel);
        target.appendChild(row);
      };

      const addNumber = (target, label, hint, value, min, max, key, multiplier = 1) => {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";
        row.innerHTML = `
          <div class="cd-field-copy">
            <div class="cd-field-label">${label}</div>
            ${hint ? `<div class="cd-muted">${hint}</div>` : ""}
          </div>
        `;
        const input = document.createElement("input");
        input.type = "number";
        input.className = "cd-input cd-num-input";
        input.min = String(min);
        input.max = String(max);
        input.value = String(Math.round(value / multiplier));
        input.addEventListener("change", async () => {
          const v = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0)));
          input.value = String(v);
          const ok = await this._patch({ [key]: v * multiplier });
          this._CD.toast(ok ? "Настройка Discord RPC сохранена" : "Сервис Discord RPC недоступен");
        });
        row.appendChild(input);
        target.appendChild(row);
      };

      const displayCard = document.createElement("div");
      displayCard.className = "cd-card";
      displayCard.innerHTML = `<div class="cd-card-title">Отображение статуса</div>`;
      const displayList = document.createElement("div");
      displayList.className = "cd-schema";
      addToggle(displayList, "Включить Discord RPC", "Передавать статус прослушивания в настольный Discord", st.enabled, "enabled");
      addSelect(
        displayList,
        "Отображение под никнеймом",
        "",
        st.statusDisplay || "artist",
        [
          { value: "artist", label: "Артист (Слушает Исполнителя)" },
          { value: "track", label: "Трек (Слушает Название)" },
          { value: "app", label: "Платформа (Слушает Deezer)" }
        ],
        "statusDisplay"
      );
      addSelect(
        displayList,
        "Локализация статуса",
        "",
        st.locale || "ru",
        [
          { value: "ru", label: "Русский" },
          { value: "en", label: "English" }
        ],
        "locale"
      );
      addToggle(displayList, "Отображать альбом", "Подпись альбома при наведении на обложку", st.showAlbum !== false, "showAlbum");
      addToggle(displayList, "Отображать версию трека", "Добавлять (Remix), (Live), (Remastered) к названию", st.showVersion !== false, "showVersion");
      addToggle(displayList, "Маленькая иконка паузы/воспроизведения", "Значок play/pause в углу обложки", st.showSmallIcon !== false, "showSmallIcon");
      addToggle(displayList, "Отображать кнопки-ссылки", "Кнопка «Слушать в Deezer» в профиле", st.showButtons !== false, "showButtons");
      displayCard.appendChild(displayList);
      el.appendChild(displayCard);

      const connCard = document.createElement("div");
      connCard.className = "cd-card";
      connCard.innerHTML = `<div class="cd-card-title">Таймеры и подключение</div>`;
      const connList = document.createElement("div");
      connList.className = "cd-schema";
      addNumber(connList, "Таймер бездействия на паузе (мин)", "По умолчанию 15 мин; 0 — скрывать сразу при паузе", st.pauseTimeout ?? 900, 0, 1440, "pauseTimeout", 60);
      addNumber(connList, "Интервал переподключения к Discord (сек)", "По умолчанию 30 сек; 0 — отключить автопереподключение", st.reconnectSec ?? 30, 0, 3600, "reconnectSec", 1);

      if (bridgeOk) {
        const autoRow = document.createElement("div");
        autoRow.className = "cd-row cd-schema-row";
        autoRow.innerHTML = `
          <div class="cd-field-copy">
            <div class="cd-field-label">Запускать сервис автоматически с Deezer</div>
            <div class="cd-muted">Если демон Discord RPC выключен при старте Deezer, мод запустит его сам</div>
          </div>
          <label class="cd-switch"><input type="checkbox" ${this._CD.getSetting("rpc:autoStartWithDeezer", false) ? "checked" : ""}><span class="cd-slider"></span></label>
        `;
        autoRow.querySelector("input").addEventListener("change", (e) => {
          this._CD.setSetting("rpc:autoStartWithDeezer", e.target.checked);
          this._CD.toast(e.target.checked ? "Автозапуск RPC с Deezer включён" : "Автозапуск RPC с Deezer выключен");
        });
        connList.appendChild(autoRow);
      }

      connCard.appendChild(connList);
      el.appendChild(connCard);
    }
  });
