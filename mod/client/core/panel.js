  const TAB_LAYOUT = {
    "Плеер": [
      ["audio", "Звук и громкость", "профили кривая нормализация кроссфейд переходы качество кодек"],
      ["equalizer", "Эквалайзер", "eq бас частоты полосы"],
      ["lyrics", "Тексты песен", "lrclib кэш синхронизация"],
      ["sleep", "Таймер сна"]
    ],
    "Моя музыка": [
      ["queues", "Очереди", "сохранённые"],
      ["mixes", "Flow+", "flow миксы рекомендации скрыть блокировка дизлайк"],
      ["stats", "Статистика", "история прослушивания артисты треки"]
    ],
    "Интерфейс и управление": [
      ["appearance", "Оформление", "акцент цвет тема css"],
      ["menu-hide", "Боковое меню", "разделы библиотека сайдбар плейлисты"],
      ["hotkeys", "Горячие клавиши", "хоткеи"]
    ],
    "Система": [
      ["system", "Приложение", "автозапуск резервные копии экспорт импорт экономия ресурсов"],
      ["rpc", "Discord RPC", "статус интеграция"],
      ["modules", "Модули", "включить выключить"],
      ["plugins-sec", "Плагины и безопасность"],
      ["updates", "Обновления", "git версия"],
      ["logs", "Логи", "диагностика кроссфейд журнал отладка"]
    ]
  };
  const GROUP_ORDER = Object.keys(TAB_LAYOUT);
  const TAB_ICONS = {
    audio: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>',
    equalizer: '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="2" y1="14" x2="6" y2="14"></line><line x1="10" y1="8" x2="14" y2="8"></line><line x1="18" y1="16" x2="22" y2="16"></line>',
    lyrics: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line>',
    sleep: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>',
    queues: '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>',
    mixes: '<path d="M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"></path><circle cx="12" cy="5" r="1.5"></circle><circle cx="12" cy="19" r="1.5"></circle>',
    stats: '<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>',
    appearance: '<circle cx="12" cy="12" r="9"></circle><circle cx="9.5" cy="9.5" r="1"></circle><circle cx="14.5" cy="9.5" r="1"></circle><circle cx="9.5" cy="14.5" r="1"></circle><path d="M15 15a2 2 0 1 0 0-4"></path>',
    "menu-hide": '<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line>',
    hotkeys: '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="6" y1="9" x2="6.01" y2="9"></line><line x1="10" y1="9" x2="10.01" y2="9"></line><line x1="14" y1="9" x2="14.01" y2="9"></line><line x1="18" y1="9" x2="18.01" y2="9"></line><line x1="7" y1="15" x2="17" y2="15"></line>',
    system: '<rect x="2" y="3" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line>',
    rpc: '<rect x="2" y="6" width="20" height="12" rx="3"></rect><line x1="6" y1="12" x2="10" y2="12"></line><line x1="8" y1="10" x2="8" y2="14"></line><circle cx="15.5" cy="11" r="1"></circle><circle cx="17.5" cy="13" r="1"></circle>',
    modules: '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect>',
    "plugins-sec": '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
    updates: '<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>',
    logs: '<polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line>'
  };
  const DEFAULT_TAB_ICON = '<circle cx="12" cy="12" r="3"></circle><path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"></path>';

  Object.assign(window.CleanDeezer, {
    /* ---------- Declarative Settings Schema Renderer ---------- */
    renderSettingsSchema(container, schema) {
      if (!Array.isArray(schema) || !schema.length) return;
      const wrap = document.createElement("div");
      wrap.className = "cd-schema";

      for (const field of schema) {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";

        const left = document.createElement("div");
        left.className = "cd-field-copy";
        left.innerHTML = `<div class="cd-field-label">${field.label}</div>` +
          (field.hint ? `<div class="cd-muted">${field.hint}</div>` : "");
        row.appendChild(left);

        const cur = this.getSetting(field.key, field.default);
        const change = value => {
          this.setSetting(field.key, value);
          field.onChange?.(value);
        };

        if (field.type === "toggle") {
          const lbl = document.createElement("label");
          lbl.className = "cd-switch";
          lbl.innerHTML = `<input type="checkbox" ${cur ? "checked" : ""}><span class="cd-slider"></span>`;
          lbl.querySelector("input").addEventListener("change", (e) => {
            change(e.target.checked);
          });
          row.appendChild(lbl);
        } else if (field.type === "range") {
          const right = document.createElement("div");
          right.className = "cd-range-wrap";
          const valSpan = document.createElement("span");
          valSpan.className = "cd-num";
          valSpan.textContent = `${cur}${field.unit || ""}`;
          const input = document.createElement("input");
          input.type = "range";
          input.className = "cd-range";
          input.min = String(field.min ?? 0);
          input.max = String(field.max ?? 100);
          input.step = String(field.step ?? 1);
          input.value = String(cur);
          input.addEventListener("input", () => {
            valSpan.textContent = `${input.value}${field.unit || ""}`;
          });
          input.addEventListener("change", () => {
            change(Number(input.value));
          });
          right.append(input, valSpan);
          row.appendChild(right);
        } else if (field.type === "select") {
          const sel = document.createElement("select");
          sel.className = "cd-input";
          for (const opt of field.options || []) {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            if (String(cur) === String(opt.value)) o.selected = true;
            sel.appendChild(o);
          }
          sel.addEventListener("change", () => {
            change(sel.value);
          });
          row.appendChild(sel);
        } else if (field.type === "number") {
          const input = document.createElement("input");
          input.type = "number";
          input.className = "cd-input cd-num-input";
          if (field.min !== undefined) input.min = String(field.min);
          if (field.max !== undefined) input.max = String(field.max);
          input.value = String(cur ?? "");
          input.addEventListener("change", () => {
            const n = Number(input.value);
            if (Number.isFinite(n)) change(n);
          });
          row.appendChild(input);
        }

        wrap.appendChild(row);
      }

      container.appendChild(wrap);
    },

    registerTab(id, { title, group = "Общие", order = 50, render, hidden }) {
      for (const [section, entries] of Object.entries(TAB_LAYOUT)) {
        const index = entries.findIndex(entry => entry[0] === id);
        if (index < 0) continue;
        const [, label, keywords = ""] = entries[index];
        this.tabs.set(id, { id, title: label, group: section, order: index, keywords, render, hidden });
        return;
      }
      this.tabs.set(id, { id, title, group, order, render, hidden });
    },

    /* ---------- Profile Dropdown Menu Injection ---------- */
    _watchProfileMenu() {
      const tryInject = (root) => {
        if (!root || root.nodeType !== 1) return;
        const menus = root.matches?.('[role="menu"], [data-testid*="popover"], [class*="popper"]')
          ? [root]
          : [...(root.querySelectorAll?.('[role="menu"], [data-testid*="popover"], ul') || [])];

        for (const menu of menus) {
          if (menu.querySelector(".cd-profile-entry")) continue;
          const text = (menu.textContent || "").toLowerCase();
          const looksLikeProfile =
            (text.includes("настройки аккаунта") || text.includes("account settings") || text.includes("paramètres du compte")) ||
            (text.includes("выйти") && (text.includes("профиль") || text.includes("аккаунт"))) ||
            (text.includes("log out") && (text.includes("account") || text.includes("settings")));
          if (!looksLikeProfile) continue;

          const closeAndOpen = (tab) => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
            document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
            setTimeout(() => this.openPanel(tab), 0);
          };

          const item = document.createElement("button");
          item.type = "button";
          item.className = "cd-profile-entry";
          item.dataset.cdProfileAction = "settings";
          item.innerHTML = `
            <span class="cd-profile-entry-left">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
                <line x1="4" y1="6" x2="20" y2="6"></line>
                <line x1="4" y1="12" x2="20" y2="12"></line>
                <line x1="4" y1="18" x2="20" y2="18"></line>
                <circle cx="9" cy="6" r="2" fill="currentColor"></circle>
                <circle cx="15" cy="12" r="2" fill="currentColor"></circle>
                <circle cx="11" cy="18" r="2" fill="currentColor"></circle>
              </svg>
              <span>Настройки мода</span>
            </span>
            <kbd class="cd-kbd">Alt+M</kbd>
          `;
          item.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            closeAndOpen(this._activeTab);
          });

          const statsItem = document.createElement("button");
          statsItem.type = "button";
          statsItem.className = "cd-profile-entry";
          statsItem.dataset.cdProfileAction = "stats";
          statsItem.innerHTML = `
            <span class="cd-profile-entry-left">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
                <line x1="18" y1="20" x2="18" y2="10"></line>
                <line x1="12" y1="20" x2="12" y2="4"></line>
                <line x1="6" y1="20" x2="6" y2="14"></line>
              </svg>
              <span>Статистика</span>
            </span>
          `;
          statsItem.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            closeAndOpen("stats");
          });

          menu.prepend(item);
          menu.prepend(statsItem);
        }
      };

      this.on("dom:changes", (mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            tryInject(node);
          }
        }
      });
    },

    /* ---------- Crafted Graphite Settings Window (unslop) ---------- */
    _injectCoreUI() {
      this._injectCoreStyles();

      if (!document.getElementById("cd-panel-backdrop")) {
        const bd = document.createElement("div");
        bd.id = "cd-panel-backdrop";
        bd.innerHTML = `
          <div id="cd-panel" role="dialog" aria-label="Настройки мода">
            <div class="cd-head">
              <div class="cd-title">Настройки мода</div>
              <div class="cd-head-right">
                <div class="cd-search-wrap">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="7"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  </svg>
                  <input id="cd-search-input" type="search" placeholder="Поиск">
                </div>
                <button type="button" id="cd-panel-close" title="Закрыть" aria-label="Закрыть">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            </div>
            <div class="cd-layout">
              <aside class="cd-sidebar" id="cd-panel-sidebar"></aside>
              <main class="cd-content">
                <div class="cd-section-head">
                  <div class="cd-section-title" id="cd-panel-section-title"></div>
                  <kbd class="cd-kbd">Esc</kbd>
                </div>
                <div id="cd-panel-body"></div>
              </main>
            </div>
          </div>
        `;
        bd.addEventListener("click", (e) => {
          if (e.target === bd || e.target?.closest?.("#cd-panel-close")) {
            e.preventDefault();
            e.stopPropagation();
            this.closePanel();
          }
        });
        bd.querySelector("#cd-panel-close").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.closePanel();
        });
        const searchInput = bd.querySelector("#cd-search-input");
        const onSearch = () => {
          this._searchQuery = searchInput.value.trim().toLowerCase();
          this.renderPanel();
        };
        searchInput.addEventListener("input", onSearch);
        searchInput.addEventListener("search", onSearch);
        bd.querySelector(".cd-search-wrap")?.addEventListener("click", () => searchInput.focus());
        document.body.appendChild(bd);
      }

      this.registerTab("modules", {
        title: "Модули",
        group: "Система",
        order: 30,
        render: (container) => {
          container.innerHTML = "";
          const MOD_GROUP = {
            audio: "Плеер",
            lyrics: "Плеер",
            "sleep-timer": "Плеер",
            miniplayer: "Плеер",
            "player-controls": "Плеер",
            gestures: "Плеер",
            queues: "Моя музыка",
            reco: "Моя музыка",
            stats: "Моя музыка",
            "playlist-sort": "Моя музыка",
            visuals: "Интерфейс и управление",
            "menu-hide": "Интерфейс и управление",
            "hide-promos": "Интерфейс и управление",
            hotkeys: "Интерфейс и управление",
            "discord-rpc": "Система",
            system: "Система"
          };
          const order = ["Плеер", "Моя музыка", "Интерфейс и управление", "Система", "Плагины"];
          const grouped = new Map();
          for (const mod of this.modules.values()) {
            const g = MOD_GROUP[mod.id] || "Плагины";
            if (!grouped.has(g)) grouped.set(g, []);
            grouped.get(g).push(mod);
          }

          for (const gName of order) {
            const list = grouped.get(gName);
            if (!list?.length) continue;
            const card = document.createElement("div");
            card.className = "cd-card";
            card.innerHTML = `<div class="cd-card-title">${gName}</div>`;
            const schema = document.createElement("div");
            schema.className = "cd-schema";

            for (const mod of list) {
              const row = document.createElement("div");
              row.className = "cd-row cd-schema-row";
              row.innerHTML = `
                <div class="cd-field-copy">
                  <div class="cd-field-label">${this.esc(mod.title)}</div>
                  ${mod.description ? `<div class="cd-muted">${this.esc(mod.description)}</div>` : ""}
                </div>
                <label class="cd-switch">
                  <input type="checkbox" ${this.isEnabled(mod.id) ? "checked" : ""}>
                  <span class="cd-slider"></span>
                </label>
              `;
              row.querySelector("input").addEventListener("change", (e) => {
                this.setEnabled(mod.id, e.target.checked);
              });
              schema.appendChild(row);
              if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length && this.isEnabled(mod.id) && !mod.ownTab) {
                this.renderSettingsSchema(schema, mod.settingsSchema);
              }
            }
            card.appendChild(schema);
            container.appendChild(card);
          }
        }
      });

      this._watchProfileMenu();

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this._panelOpen) {
          this.closePanel();
        } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyM") {
          e.preventDefault();
          this._panelOpen ? this.closePanel() : this.openPanel(this._activeTab);
        }
      });
    },

    openPanel(tabId) {
      this._searchQuery = "";
      const input = document.getElementById("cd-search-input");
      if (input) input.value = "";
      if (tabId && this.tabs.has(tabId)) this._activeTab = tabId;
      else if (!this.tabs.has(this._activeTab)) this._activeTab = "modules";
      this._panelOpen = true;
      const bd = document.getElementById("cd-panel-backdrop");
      if (bd) {
        if (bd.nextElementSibling && document.body) document.body.appendChild(bd);
        bd.classList.add("open");
      }
      this.renderPanel();
    },

    _closeDdMenu() {
      if (!this._openDdMenu) return;
      const { menu, owner, onDocClick, onKey, onScroll } = this._openDdMenu;
      this._openDdMenu = null;
      menu.remove();
      owner.classList.remove("open");
      document.removeEventListener("mousedown", onDocClick, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    },

    enhanceSelect(sel, opts = null) {
      if (!sel || sel.nodeType !== 1 || sel.dataset?.cdDdEnhanced === "1" || !sel.parentNode) return null;
      sel.dataset.cdDdEnhanced = "1";
      const wrap = document.createElement("div");
      wrap.className = "cd-dd" + (opts?.flex ? " cd-dd-flex" : "");
      if (opts?.compact) wrap.dataset.compact = "1";

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "cd-dd-trigger";
      trigger.disabled = Boolean(sel.disabled);
      if (opts?.compact) {
        trigger.style.height = "32px";
        trigger.style.fontSize = "12.5px";
        trigger.style.border = "none";
      }
      trigger.innerHTML = `<span class="cd-dd-label"></span><svg class="cd-dd-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
      const lblEl = trigger.querySelector(".cd-dd-label");

      const syncLabel = () => {
        const opt = sel.options?.[sel.selectedIndex] || [...(sel.options || [])].find((o) => o.value === sel.value);
        lblEl.textContent = opt ? opt.textContent : "";
        trigger.disabled = Boolean(sel.disabled);
      };

      sel.parentNode.insertBefore(wrap, sel);
      sel.classList.add("cd-dd-native");
      wrap.appendChild(sel);
      wrap.appendChild(trigger);
      syncLabel();
      sel.addEventListener("change", syncLabel);
      sel.addEventListener("cd:sync", syncLabel);

      trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const wasOpen = wrap.classList.contains("open");
        this._closeDdMenu();
        if (wasOpen || sel.disabled) return;

        const menu = document.createElement("div");
        const isLight = document.body?.classList?.contains("cd-light-theme") || document.getElementById("cd-panel-backdrop")?.classList?.contains("cd-light");
        menu.className = "cd-dd-menu" + (isLight ? " cd-light" : "");
        menu.addEventListener("mousedown", (ev) => ev.stopPropagation());
        menu.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        const optsList = [...(sel.options || [])];
        for (const o of optsList) {
          const item = document.createElement("button");
          item.type = "button";
          const active = o.value === sel.value;
          item.className = "cd-dd-opt" + (active ? " active" : "");
          item.innerHTML = `<span>${this.esc(o.textContent || "")}</span>${active ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : ""}`;
          item.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (sel.value !== o.value) {
              sel.value = o.value;
              sel.dispatchEvent(new Event("change", { bubbles: true }));
            }
            syncLabel();
            this._closeDdMenu();
          });
          menu.appendChild(item);
        }

        document.body.appendChild(menu);
        const r = trigger.getBoundingClientRect();
        const mh = Math.min(240, menu.scrollHeight || 160);
        const spaceBelow = window.innerHeight - r.bottom - 12;
        const top = spaceBelow >= mh || spaceBelow >= r.top ? r.bottom + 6 : Math.max(8, r.top - mh - 6);
        const width = Math.max(r.width, 180);
        const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
        menu.style.top = `${top}px`;
        menu.style.left = `${left}px`;
        menu.style.minWidth = `${width}px`;
        wrap.classList.add("open");

        const onDocClick = (ev) => {
          if (!menu.contains(ev.target) && !wrap.contains(ev.target)) this._closeDdMenu();
        };
        const onKey = (ev) => {
          if (ev.key === "Escape") {
            ev.stopPropagation();
            this._closeDdMenu();
          }
        };
        const onScroll = (ev) => {
          if (!menu.contains(ev.target)) this._closeDdMenu();
        };
        document.addEventListener("mousedown", onDocClick, true);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
        this._openDdMenu = { menu, owner: wrap, onDocClick, onKey, onScroll };
      });
      return wrap;
    },

    _enhancePanelControls(root) {
      if (!root?.querySelectorAll) return;
      for (const rng of root.querySelectorAll('input[type="range"].cd-range')) {
        const sync = () => {
          const min = Number(rng.min || 0);
          const max = Number(rng.max || 100);
          const val = Number(rng.value || 0);
          const p = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
          rng.style?.setProperty?.("--progress", String(p));
        };
        sync();
        if (rng.dataset?.cdRangeBound !== "1") {
          rng.dataset.cdRangeBound = "1";
          rng.addEventListener("input", sync);
          rng.addEventListener("change", sync);
        }
      }
      for (const sel of root.querySelectorAll("select")) {
        this.enhanceSelect(sel);
      }
    },

    closePanel() {
      this._panelOpen = false;
      this._closeDdMenu();
      this._panelObs?.disconnect?.();
      this._panelObs = null;
      document.getElementById("cd-panel-backdrop")?.classList.remove("open");
    },

    _renderSearchResults(bodyEl, q) {
      bodyEl.innerHTML = "";
      let found = 0;
      for (const tab of this.tabs.values()) {
        if (tab.hidden?.()) continue;
        if (![tab.group, tab.title, tab.keywords].join(" ").toLowerCase().includes(q)) continue;
        const link = document.createElement("button");
        link.className = "cd-nav-item";
        link.type = "button";
        link.textContent = tab.group + " › " + tab.title;
        link.onclick = () => this.openPanel(tab.id);
        bodyEl.appendChild(link);
        found++;
      }
      for (const mod of this.modules.values()) {
        const hay = `${mod.title} ${mod.description || ""} ${(mod.settingsSchema || []).map((f) => `${f.label} ${f.hint || ""}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) continue;
        found++;
        const card = document.createElement("div");
        card.className = "cd-card";
        card.innerHTML = `
          <div class="cd-row">
            <div class="cd-field-copy">
              <div class="cd-card-title">${mod.title}</div>
              <div class="cd-muted" style="margin-top:4px">${mod.description || ""}</div>
            </div>
            <label class="cd-switch">
              <input type="checkbox" ${this.isEnabled(mod.id) ? "checked" : ""}>
              <span class="cd-slider"></span>
            </label>
          </div>
        `;
        card.querySelector("input").addEventListener("change", (e) => this.setEnabled(mod.id, e.target.checked));
        if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length && this.isEnabled(mod.id)) {
          this.renderSettingsSchema(card, mod.settingsSchema);
        }
        bodyEl.appendChild(card);
      }
      if (!found) {
        bodyEl.innerHTML = `<div class="cd-card"><div class="cd-muted">По запросу «${this.esc(this._searchQuery)}» ничего не найдено</div></div>`;
      }
    },

    renderPanel() {
      if (!this._panelOpen) return;
      this._closeDdMenu();
      this.syncTheme();
      const sidebarEl = document.getElementById("cd-panel-sidebar");
      const titleEl = document.getElementById("cd-panel-section-title");
      const bodyEl = document.getElementById("cd-panel-body");
      if (!sidebarEl || !titleEl || !bodyEl) return;

      if (!this._panelObs && typeof MutationObserver === "function") {
        let scheduled = false;
        this._panelObs = new MutationObserver(() => {
          if (scheduled || !this._panelOpen) return;
          scheduled = true;
          Promise.resolve().then(() => {
            scheduled = false;
            if (this._panelOpen) this._enhancePanelControls(bodyEl);
          });
        });
        this._panelObs.observe(bodyEl, { childList: true, subtree: true });
      }

      if (!this.tabs.has(this._activeTab) || this.tabs.get(this._activeTab)?.hidden?.()) this._activeTab = "modules";
      const groups = new Map();
      for (const tab of this.tabs.values()) {
        if (tab.hidden?.()) continue;
        const g = tab.group || "Общие";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(tab);
      }

      const orderedGroups = [...groups.keys()].sort((a, b) => {
        const ia = GROUP_ORDER.indexOf(a);
        const ib = GROUP_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

      sidebarEl.innerHTML = "";
      for (const gName of orderedGroups) {
        const gWrap = document.createElement("div");
        const gTitle = document.createElement("div");
        gTitle.className = "cd-nav-group-title";
        gTitle.textContent = gName;
        gWrap.appendChild(gTitle);

        const list = document.createElement("div");
        list.className = "cd-nav-list";
        const tabs = groups.get(gName).sort((a, b) => a.order - b.order);
        for (const tab of tabs) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cd-nav-item" + (!this._searchQuery && tab.id === this._activeTab ? " active" : "");
          const iconSvg = TAB_ICONS[tab.id] || DEFAULT_TAB_ICON;
          btn.innerHTML = `<span class="cd-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${iconSvg}</svg></span><span class="cd-nav-label">${this.esc(tab.title)}</span>`;
          btn.addEventListener("click", () => {
            this.openPanel(tab.id);
          });
          list.appendChild(btn);
        }
        gWrap.appendChild(list);
        sidebarEl.appendChild(gWrap);
      }

      if (this._searchQuery) {
        titleEl.textContent = "Результаты поиска";
        this._renderSearchResults(bodyEl, this._searchQuery);
        this._enhancePanelControls(bodyEl);
        return;
      }

      const active = this.tabs.get(this._activeTab) || this.tabs.get("modules");
      if (active) {
        titleEl.textContent = active.title;
        const mount = document.createElement("div");
        bodyEl.replaceChildren(mount);
        bodyEl.parentElement.scrollTop = 0;
        Promise.resolve().then(() => {
          if (mount.isConnected) return active.render(mount);
        }).then(() => {
          if (mount.isConnected) this._enhancePanelControls(mount);
        }).catch(error => {
          this.log("Ошибка вкладки", this._activeTab, error);
          mount.textContent = "Не удалось загрузить вкладку. Откройте её ещё раз.";
        });
      }
    }
  });
