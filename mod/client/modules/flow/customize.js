  /* ---------- Flow & Flow+ Customize Modal ---------- */
  (function () {
    const mod = window.CleanDeezer?.modules?.get("flow");
    if (!mod) return;

    // Flow+ sections
    const ACTIVITIES = [
      { id: "wakeup", label: "Просыпаюсь" },
      { id: "commute", label: "В дороге" },
      { id: "work", label: "Работаю" },
      { id: "workout", label: "Тренируюсь" },
      { id: "sleep", label: "Засыпаю" }
    ];

    const CHARACTERS = [
      {
        id: "favorite",
        label: "Любимое",
        svg: '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="url(#cdCharHeart)"/>'
      },
      {
        id: "unfamiliar",
        label: "Незнакомое",
        svg: '<path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z" fill="url(#cdCharStar)"/>'
      },
      {
        id: "popular",
        label: "Популярное",
        svg: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="url(#cdCharBolt)"/>'
      }
    ];

    const MOODS = [
      { id: "energetic", label: "Бодрое", grad: "linear-gradient(135deg, #ff9900 0%, #ff3d00 100%)" },
      { id: "cheerful", label: "Весёлое", grad: "linear-gradient(135deg, #bef264 0%, #22c55e 100%)" },
      { id: "calm", label: "Спокойное", grad: "linear-gradient(135deg, #2dd4bf 0%, #0284c7 100%)" },
      { id: "sad", label: "Грустное", grad: "linear-gradient(135deg, #6366f1 0%, #2563eb 100%)" }
    ];

    const LANGUAGES = [
      { id: "ru", label: "Русский" },
      { id: "foreign", label: "Иностранный" },
      { id: "instrumental", label: "Без слов" }
    ];

    // Native Deezer Flow sections (Moods & Genres)
    const NATIVE_MOODS = [
      { id: "motivation", label: "Мотивация", grad: "linear-gradient(135deg, #ff9900 0%, #ff3d00 100%)", query: "motivation workout hits" },
      { id: "party", label: "Вечеринка", grad: "linear-gradient(135deg, #f43f5e 0%, #a238ff 100%)", query: "party dance club hits" },
      { id: "chill", label: "Чилл", grad: "linear-gradient(135deg, #2dd4bf 0%, #0284c7 100%)", query: "chill lounge relax" },
      { id: "focus", label: "Фокус", grad: "linear-gradient(135deg, #38bdf8 0%, #6366f1 100%)", query: "deep focus study concentration" },
      { id: "melancholy", label: "Меланхолия", grad: "linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)", query: "melancholy sad indie" },
      { id: "you_and_me", label: "Любовь", grad: "linear-gradient(135deg, #fb7185 0%, #e11d48 100%)", query: "romantic love acoustic" }
    ];

    const DEFAULT_NATIVE_GENRES = [
      { id: "132", label: "Поп" },
      { id: "152", label: "Рок" },
      { id: "116", label: "Рэп / Хип-хоп" },
      { id: "106", label: "Электроника" }
    ];

    const LABEL_MAP = {
      activity: Object.fromEntries(ACTIVITIES.map((x) => [x.id, x.label])),
      character: Object.fromEntries(CHARACTERS.map((x) => [x.id, x.label])),
      mood: Object.fromEntries(MOODS.map((x) => [x.id, x.label])),
      language: Object.fromEntries(LANGUAGES.map((x) => [x.id, x.label])),
      nativeMood: Object.fromEntries(NATIVE_MOODS.map((x) => [x.id, x.label])),
      nativeGenre: Object.fromEntries(DEFAULT_NATIVE_GENRES.map((x) => [x.id, x.label]))
    };

    Object.assign(mod, {
      _modalEl: null,
      _onModalKey: null,
      _applyTimer: null,
      _pendingApply: null,
      _deezerGenresCache: null,

      getCustomNativeGenres() {
        const raw = this._CD?.getSetting("flow:customGenres", []);
        if (!Array.isArray(raw)) return [];
        const defIds = new Set(DEFAULT_NATIVE_GENRES.map((g) => g.id));
        const seen = new Set();
        const out = [];
        for (const item of raw) {
          const id = String(item?.id || "");
          const label = String(item?.label || "").trim();
          if (!/^\d+$/.test(id) || !label || defIds.has(id) || seen.has(id)) continue;
          seen.add(id);
          out.push({ id, label });
        }
        return out;
      },

      setCustomNativeGenres(list) {
        const defIds = new Set(DEFAULT_NATIVE_GENRES.map((g) => g.id));
        const seen = new Set();
        const clean = [];
        for (const item of list || []) {
          const id = String(item?.id || "");
          const label = String(item?.label || "").trim();
          if (!/^\d+$/.test(id) || !label || defIds.has(id) || seen.has(id)) continue;
          seen.add(id);
          clean.push({ id, label });
        }
        this._CD?.setSetting("flow:customGenres", clean);
        return clean;
      },

      getAllNativeGenres() {
        return [...DEFAULT_NATIVE_GENRES, ...this.getCustomNativeGenres()];
      },

      _getFilterLabelMap() {
        return {
          ...LABEL_MAP,
          nativeGenre: Object.fromEntries(this.getAllNativeGenres().map((x) => [x.id, x.label]))
        };
      },

      _getNativeMoodMeta(id) {
        return NATIVE_MOODS.find((m) => m.id === id) || null;
      },

      _getNativeGenreMeta(id) {
        return this.getAllNativeGenres().find((g) => g.id === String(id)) || null;
      },

      async _fetchAllDeezerGenres() {
        if (Array.isArray(this._deezerGenresCache) && this._deezerGenresCache.length) {
          return this._deezerGenresCache;
        }
        const res = await this._CD?.net?.json?.("https://api.deezer.com/genre").catch(() => null);
        const list = (res?.data || [])
          .filter((g) => g && Number(g.id) > 0 && g.name)
          .map((g) => ({ id: String(g.id), label: String(g.name).trim() }));
        if (list.length) this._deezerGenresCache = list;
        return list;
      },

      _closeCustomize(flush = true) {
        if (this._applyTimer) {
          clearTimeout(this._applyTimer);
          this._applyTimer = null;
        }
        const pending = this._pendingApply;
        this._pendingApply = null;
        if (this._onModalKey) {
          window.removeEventListener?.("keydown", this._onModalKey);
          this._onModalKey = null;
        }
        this._modalEl?.remove();
        this._modalEl = null;
        if (flush && pending) pending();
      },

      _openCustomize() {
        if (this._modalEl) {
          this._closeCustomize();
          return;
        }
        const CD = this._CD;
        const reco = CD.modules.get("reco");
        const mode = this.getMode();
        const isNative = mode === "flow";
        const palMode = CD.getSetting("flow:paletteMode", "deezer");
        const vizMode = ["classic", "cloud", "live", "waves"].includes(CD.getSetting("flow:visualizer", "cloud"))
          ? CD.getSetting("flow:visualizer", "cloud")
          : "cloud";

        const draft = isNative
          ? { ...(this.getNativeFlowFilters?.() || {}) }
          : { ...(reco?.getFlowFilters?.() || {}) };

        const visualsRowsHtml = `
          <div class="cd-flow-sec-label ${isNative ? "first" : ""}">Цвет волны</div>
          <div class="cd-flow-chip-row" role="group" aria-label="Палитра визуализатора">
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${palMode !== "cover" ? "active" : ""}" data-pal="deezer">Цвета Deezer</button>
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${palMode === "cover" ? "active" : ""}" data-pal="cover">От обложки</button>
          </div>
          <div class="cd-flow-sec-label">Визуализатор</div>
          <div class="cd-flow-chip-row" role="group" aria-label="Режим визуализатора">
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${vizMode === "classic" ? "active" : ""}" data-viz="classic" title="Классическое облако">Классика</button>
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${vizMode === "cloud" ? "active" : ""}" data-viz="cloud" title="Мягкое облако">Мягкое</button>
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${vizMode === "live" ? "active" : ""}" data-viz="live" title="Живое облако">Живое</button>
            <button type="button" class="cd-flow-chip cd-flow-pal-opt ${vizMode === "waves" ? "active" : ""}" data-viz="waves" title="Световые волны">Волны</button>
          </div>
        `;

        const filtersPaneHtml = isNative
          ? `
            <div class="cd-flow-sec-label first">По настроению</div>
            <div class="cd-flow-mood-grid cd-flow-mood-grid-3" data-sec="mood">
              ${NATIVE_MOODS.map((m) => `
                <button type="button" class="cd-flow-mood-btn" data-val="${m.id}">
                  <span class="cd-flow-mood-orb" style="background:${m.grad}"></span>
                  <span>${m.label}</span>
                </button>
              `).join("")}
            </div>

            <div class="cd-flow-sec-label">По жанру</div>
            <div class="cd-flow-chip-row" id="cd-flow-genre-row" data-sec="genre"></div>
            <div class="cd-flow-genre-picker" id="cd-flow-genre-picker" style="display:none">
              <input type="text" class="cd-flow-genre-search" id="cd-flow-genre-search" placeholder="Поиск жанра Deezer...">
              <div class="cd-flow-genre-results" id="cd-flow-genre-results"></div>
            </div>
          `
          : `
            <div class="cd-flow-sec-label first">По занятию</div>
            <div class="cd-flow-chip-row" data-sec="activity">
              ${ACTIVITIES.map((a) => `<button type="button" class="cd-flow-chip" data-val="${a.id}">${a.label}</button>`).join("")}
            </div>

            <div class="cd-flow-sec-label">По характеру</div>
            <div class="cd-flow-char-grid" data-sec="character">
              ${CHARACTERS.map((c) => `
                <button type="button" class="cd-flow-char-card" data-val="${c.id}">
                  <svg viewBox="0 0 24 24" width="30" height="30">${c.svg}</svg>
                  <span>${c.label}</span>
                </button>
              `).join("")}
            </div>

            <div class="cd-flow-sec-label">По настроению</div>
            <div class="cd-flow-mood-grid" data-sec="mood">
              ${MOODS.map((m) => `
                <button type="button" class="cd-flow-mood-btn" data-val="${m.id}">
                  <span class="cd-flow-mood-orb" style="background:${m.grad}"></span>
                  <span>${m.label}</span>
                </button>
              `).join("")}
            </div>

            <div class="cd-flow-sec-label">По языку</div>
            <div class="cd-flow-chip-row" data-sec="language">
              ${LANGUAGES.map((l) => `<button type="button" class="cd-flow-chip" data-val="${l.id}">${l.label}</button>`).join("")}
            </div>
          `;

        const paramsPaneHtml = isNative
          ? visualsRowsHtml
          : `
            <div class="cd-flow-quick" role="group" aria-label="Быстрые настройки Flow+">
              <label for="cd-flow-discovery">
                <span class="cd-flow-quick-lbl">Новые треки</span>
                <output for="cd-flow-discovery"></output>
                <input type="range" id="cd-flow-discovery" min="0" max="100" step="5" aria-label="Новые треки">
              </label>
              <label class="cd-flow-diversity" for="cd-flow-artist-limit">
                <span class="cd-flow-quick-lbl">Разнообразие артистов</span>
                <output for="cd-flow-artist-limit"></output>
                <input type="range" id="cd-flow-artist-limit" min="0" max="2" step="1" aria-label="Разнообразие артистов">
              </label>
              <label class="cd-flow-switch-row">
                <span class="cd-flow-quick-lbl">Бесконечный поток</span>
                <input type="checkbox" role="switch" id="cd-flow-infinite">
              </label>
            </div>
            ${visualsRowsHtml}
          `;

        const backdrop = document.createElement("div");
        backdrop.className = "cd-flow-modal-backdrop";
        backdrop.id = "cd-flow-customize-backdrop";
        backdrop.innerHTML = `
          <div class="cd-flow-modal" role="dialog" aria-modal="true" aria-label="Настроить ${isNative ? "Flow" : "Flow+"}">
            <svg width="0" height="0" style="position:absolute">
              <defs>
                <linearGradient id="cdCharHeart" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#ff4d6d"/>
                  <stop offset="100%" stop-color="#c9184a"/>
                </linearGradient>
                <linearGradient id="cdCharStar" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#fde047"/>
                  <stop offset="100%" stop-color="#f97316"/>
                </linearGradient>
                <linearGradient id="cdCharBolt" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#86efac"/>
                  <stop offset="100%" stop-color="#16a34a"/>
                </linearGradient>
              </defs>
            </svg>
            <div class="cd-flow-modal-head">
              <div class="cd-flow-modal-title">Настроить ${isNative ? "Flow" : "Flow+"}</div>
              <div class="cd-flow-modal-btns">
                <button type="button" class="cd-flow-round-btn cd-flow-reset-btn" id="cd-flow-reset-btn" title="${isNative ? "Сбросить фильтры" : "Сбросить фильтры и настройки Flow+"}">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
                </button>
                <button type="button" class="cd-flow-round-btn cd-flow-close-btn" id="cd-flow-close-btn" title="Закрыть">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>

            <div class="cd-flow-modal-tabs" id="cd-flow-modal-tabs" role="tablist">
              <span class="cd-flow-modal-tab-pill" aria-hidden="true"></span>
              <button type="button" class="cd-flow-modal-tab active" role="tab" aria-selected="true" data-tab="filters">Фильтры</button>
              <button type="button" class="cd-flow-modal-tab" role="tab" aria-selected="false" data-tab="params">${isNative ? "Оформление" : "Параметры"}</button>
            </div>

            <div class="cd-flow-modal-body" id="cd-flow-modal-body">
              <div class="cd-flow-tab-track" id="cd-flow-tab-track">
                <div class="cd-flow-tab-pane active" data-pane="filters">${filtersPaneHtml}</div>
                <div class="cd-flow-tab-pane" data-pane="params" inert>${paramsPaneHtml}</div>
              </div>
            </div>
          </div>
        `;

        const tabsEl = backdrop.querySelector("#cd-flow-modal-tabs");
        const tabTrack = backdrop.querySelector("#cd-flow-tab-track");
        const modalBody = backdrop.querySelector("#cd-flow-modal-body");
        const syncBodyHeight = (pane) => {
          if (!modalBody || !pane || typeof pane.offsetHeight !== "number") return;
          const h = pane.offsetHeight;
          if (h > 0) modalBody.style.height = `${h}px`;
          const maxH = Math.max(120, (window.innerHeight || 720) * 0.9 - 120);
          modalBody.style.overflowY = h > maxH ? "auto" : "hidden";
        };
        backdrop.querySelectorAll(".cd-flow-modal-tab").forEach((tabBtn) => {
          tabBtn.addEventListener("click", () => {
            const target = tabBtn.dataset.tab;
            const isSecond = target === "params";
            if (tabsEl?.classList?.contains("is-second") === isSecond) return;

            const panes = [...backdrop.querySelectorAll(".cd-flow-tab-pane")];
            const nextPane = panes.find((p) => p.dataset.pane === target);
            if (modalBody && nextPane && typeof modalBody.offsetHeight === "number") {
              modalBody.scrollTop = 0;
              const fromH = modalBody.offsetHeight;
              const toH = nextPane.offsetHeight;
              if (fromH > 0 && toH > 0 && fromH !== toH) {
                modalBody.style.height = `${fromH}px`;
                void modalBody.offsetHeight;
                modalBody.style.height = `${toH}px`;
              }
              const maxH = Math.max(120, (window.innerHeight || 720) * 0.9 - 120);
              modalBody.style.overflowY = toH > maxH ? "auto" : "hidden";
            }

            tabsEl?.classList?.toggle("is-second", isSecond);
            tabTrack?.classList?.toggle("is-second", isSecond);
            backdrop.querySelectorAll(".cd-flow-modal-tab").forEach((b) => {
              const on = b.dataset.tab === target;
              b.classList.toggle("active", on);
              b.setAttribute("aria-selected", String(on));
            });
            panes.forEach((p) => {
              const on = p.dataset.pane === target;
              p.classList.toggle("active", on);
              p.inert = !on;
              if (on) p.removeAttribute?.("inert");
              else p.setAttribute?.("inert", "");
            });
          });
        });

        // Prevent wheel scroll from leaking to the background page/menu
        backdrop.addEventListener("wheel", (e) => {
          if (!modalBody || !modalBody.contains?.(e.target)) {
            e.preventDefault();
            return;
          }
          const activePane = backdrop.querySelector(".cd-flow-tab-pane.active");
          const paneH = activePane?.offsetHeight || 0;
          const canScroll = paneH > modalBody.clientHeight + 1;
          if (!canScroll) {
            e.preventDefault();
            return;
          }
          const atTop = modalBody.scrollTop <= 0 && e.deltaY < 0;
          const atBottom = modalBody.scrollTop + modalBody.clientHeight >= paneH - 1 && e.deltaY > 0;
          if (atTop || atBottom) e.preventDefault();
        }, { passive: false });

        const applyStreamChanges = (expectedRequest) => {
          this._pendingApply = null;
          if (this._applyTimer) {
            clearTimeout(this._applyTimer);
            this._applyTimer = null;
          }
          if (CD.dz.playbackRequest !== expectedRequest) return;
          CD.modules.get("audio")?.attachAnalyser?.();
          if (isNative) {
            this._startNativeFlow({ ...draft }, { silent: true });
          } else if (reco?.active) {
            if (typeof reco.refreshActiveMix === "function") {
              reco.refreshActiveMix({ filters: { ...draft }, silent: true });
            } else {
              reco.generateMix?.(reco._lastKind || "foryou", {
                filters: { ...draft },
                silent: true,
                seedArtist: reco._lastKind === "seed" ? reco._lastMix?.seedArtist || null : null
              });
            }
          }
        };

        const scheduleAutoApply = () => {
          if (this._applyTimer) clearTimeout(this._applyTimer);
          const expectedRequest = CD.dz.playbackRequest;
          this._pendingApply = () => applyStreamChanges(expectedRequest);
          this._applyTimer = setTimeout(() => {
            this._applyTimer = null;
            if (this._pendingApply) this._pendingApply();
          }, 500);
        };

        const syncSelections = () => {
          backdrop.querySelectorAll("[data-sec]").forEach((group) => {
            const sec = group.dataset.sec;
            group.querySelectorAll("[data-val]").forEach((btn) => {
              btn.classList.toggle("active", draft[sec] === btn.dataset.val);
            });
          });
        };

        const saveDraft = () => {
          if (isNative) this.setNativeFlowFilters?.(draft);
          else reco?.setFlowFilters?.(draft);
        };

        const bindSectionButtons = (group) => {
          const sec = group.dataset.sec;
          group.querySelectorAll("[data-val]").forEach((btn) => {
            btn.addEventListener("click", () => {
              draft[sec] = draft[sec] === btn.dataset.val ? null : btn.dataset.val;
              // In native Flow, mood and genre are mutually exclusive like in Deezer
              if (isNative && draft[sec]) {
                if (sec === "mood") draft.genre = null;
                else if (sec === "genre") draft.mood = null;
              }
              saveDraft();
              syncSelections();
              scheduleAutoApply();
            });
          });
        };

        const renderNativeGenreRow = () => {
          const row = backdrop.querySelector("#cd-flow-genre-row");
          if (!row) return;
          const defIds = new Set(DEFAULT_NATIVE_GENRES.map((g) => g.id));
          const allGenres = this.getAllNativeGenres();
          row.innerHTML = allGenres.map((g) => {
            const isCustom = !defIds.has(g.id);
            return `<button type="button" class="cd-flow-chip" data-val="${CD.esc(g.id)}">${CD.esc(g.label)}${isCustom ? `<span class="cd-flow-chip-rm" data-rm="${CD.esc(g.id)}" title="Убрать жанр">×</span>` : ""}</button>`;
          }).join("") + `<button type="button" class="cd-flow-chip cd-flow-chip-add" id="cd-flow-add-genre" title="Добавить жанр">+</button>`;

          bindSectionButtons(row);

          row.querySelectorAll("[data-rm]").forEach((rm) => {
            rm.addEventListener("click", (e) => {
              e.stopPropagation();
              const rmId = rm.dataset.rm;
              const next = this.getCustomNativeGenres().filter((g) => g.id !== rmId);
              this.setCustomNativeGenres(next);
              if (draft.genre === rmId) {
                draft.genre = null;
                saveDraft();
              }
              renderNativeGenreRow();
              renderGenreSearchResults();
              syncBodyHeight(backdrop.querySelector('.cd-flow-tab-pane[data-pane="filters"]'));
            });
          });

          row.querySelector("#cd-flow-add-genre")?.addEventListener("click", async () => {
            const picker = backdrop.querySelector("#cd-flow-genre-picker");
            if (!picker) return;
            const opening = picker.style.display === "none";
            picker.style.display = opening ? "flex" : "none";
            syncBodyHeight(backdrop.querySelector('.cd-flow-tab-pane[data-pane="filters"]'));
            if (opening) {
              const input = backdrop.querySelector("#cd-flow-genre-search");
              const resBox = backdrop.querySelector("#cd-flow-genre-results");
              if (resBox && !this._deezerGenresCache?.length) {
                resBox.innerHTML = `<span class="cd-flow-muted" style="font-size:12px">Загрузка жанров Deezer…</span>`;
              }
              await this._fetchAllDeezerGenres();
              renderGenreSearchResults();
              syncBodyHeight(backdrop.querySelector('.cd-flow-tab-pane[data-pane="filters"]'));
              input?.focus?.();
            }
          });

          syncSelections();
        };

        const renderGenreSearchResults = () => {
          const resBox = backdrop.querySelector("#cd-flow-genre-results");
          const input = backdrop.querySelector("#cd-flow-genre-search");
          if (!resBox) return;
          const q = (input?.value || "").trim().toLowerCase();
          const existingIds = new Set(this.getAllNativeGenres().map((g) => g.id));
          const all = (this._deezerGenresCache || []).filter((g) => !existingIds.has(g.id));
          const filtered = q ? all.filter((g) => g.label.toLowerCase().includes(q)) : all;
          if (!filtered.length) {
            resBox.innerHTML = `<span class="cd-flow-muted" style="font-size:12px">${all.length ? "Ничего не найдено" : "Все жанры уже добавлены"}</span>`;
            return;
          }
          resBox.innerHTML = filtered.slice(0, 36).map((g) =>
            `<button type="button" class="cd-flow-chip" data-add-id="${CD.esc(g.id)}" data-add-label="${CD.esc(g.label)}">${CD.esc(g.label)}</button>`
          ).join("");
          resBox.querySelectorAll("[data-add-id]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const added = { id: btn.dataset.addId, label: btn.dataset.addLabel };
              this.setCustomNativeGenres([...this.getCustomNativeGenres(), added]);
              draft.genre = added.id;
              draft.mood = null;
              saveDraft();
              const picker = backdrop.querySelector("#cd-flow-genre-picker");
              if (picker) picker.style.display = "none";
              if (input) input.value = "";
              renderNativeGenreRow();
              syncBodyHeight(backdrop.querySelector('.cd-flow-tab-pane[data-pane="filters"]'));
              scheduleAutoApply();
            });
          });
        };

        backdrop.querySelectorAll("[data-sec]").forEach((group) => {
          if (isNative && group.id === "cd-flow-genre-row") return;
          bindSectionButtons(group);
        });
        let resetQuickSettings;
        if (isNative) {
          renderNativeGenreRow();
          backdrop.querySelector("#cd-flow-genre-search")?.addEventListener("input", () => renderGenreSearchResults());
        } else {
          const bindRange = (id, key, fallback, suffix) => {
            const input = backdrop.querySelector("#" + id);
            const output = backdrop.querySelector(`output[for="${id}"]`);
            input.value = CD.getSetting(key, fallback);
            const showValue = () => {
              input.style.setProperty("--progress", input.value / 100);
              output.textContent = input.value + suffix;
              input.setAttribute("aria-valuetext", output.textContent);
            };
            showValue();
            input.addEventListener("input", showValue);
            input.addEventListener("change", () => {
              CD.setSetting(key, Number(input.value));
              scheduleAutoApply();
            });
            return () => {
              input.value = fallback;
              showValue();
              CD.setSetting(key, fallback);
            };
          };
          const resetDiscovery = bindRange("cd-flow-discovery", "reco:discovery", 35, "%");
          const diversity = backdrop.querySelector("#cd-flow-artist-limit");
          const level = backdrop.querySelector('output[for="cd-flow-artist-limit"]');
          const limits = [6, 3, 1];
          const showDiversity = (limit) => {
            const index = limit >= 5 ? 0 : limit >= 3 ? 1 : 2;
            diversity.value = index;
            diversity.style.setProperty("--progress", index / 2);
            level.textContent = ["Низкое", "Среднее", "Высокое"][index];
            diversity.title = `Лимит на одного артиста — ${limit} из 30`;
            diversity.setAttribute("aria-valuetext", level.textContent + ". " + diversity.title);
          };
          showDiversity(CD.getSetting("reco:artistLimit", 3));
          diversity.addEventListener("input", () => showDiversity(limits[diversity.value]));
          diversity.addEventListener("change", () => {
            CD.setSetting("reco:artistLimit", limits[diversity.value]);
            scheduleAutoApply();
          });
          const infinite = backdrop.querySelector("#cd-flow-infinite");
          infinite.checked = CD.getSetting("reco:infiniteWave", true) !== false;
          infinite.addEventListener("change", () => CD.setSetting("reco:infiniteWave", infinite.checked));
          resetQuickSettings = () => {
            resetDiscovery();
            showDiversity(3);
            CD.setSetting("reco:artistLimit", 3);
            infinite.checked = true;
            CD.setSetting("reco:infiniteWave", true);
          };
        }

        backdrop.querySelectorAll(".cd-flow-pal-opt[data-pal]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const val = btn.dataset.pal === "cover" ? "cover" : "deezer";
            CD.setSetting("flow:paletteMode", val);
            backdrop.querySelectorAll(".cd-flow-pal-opt[data-pal]").forEach((b) => {
              b.classList.toggle("active", b.dataset.pal === val);
            });
          });
        });

        backdrop.querySelectorAll(".cd-flow-pal-opt[data-viz]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const val = ["classic", "cloud", "live", "waves"].includes(btn.dataset.viz) ? btn.dataset.viz : "cloud";
            CD.setSetting("flow:visualizer", val);
            backdrop.querySelectorAll(".cd-flow-pal-opt[data-viz]").forEach((b) => {
              b.classList.toggle("active", b.dataset.viz === val);
            });
            this._pulseVisualizer?.();
          });
        });

        const resetBtn = backdrop.querySelector("#cd-flow-reset-btn");
        resetBtn.addEventListener("click", () => {
          this._shaken = false;
          if (resetBtn.classList) {
            resetBtn.classList.remove("cd-spinning");
            void resetBtn.offsetWidth;
            resetBtn.classList.add("cd-spinning");
          }
          if (isNative) {
            draft.mood = draft.genre = null;
          } else {
            resetQuickSettings();
            draft.activity = draft.character = draft.mood = draft.language = null;
          }
          saveDraft();
          syncSelections();
          scheduleAutoApply();
        });

        backdrop.querySelector("#cd-flow-close-btn").addEventListener("click", () => this._closeCustomize());
        backdrop.addEventListener("click", (e) => {
          if (e.target === backdrop) this._closeCustomize();
        });

        this._onModalKey = (e) => {
          if (e.key === "Escape") this._closeCustomize();
        };
        window.addEventListener?.("keydown", this._onModalKey);

        syncSelections();
        document.body.appendChild(backdrop);
        syncBodyHeight(backdrop.querySelector('.cd-flow-tab-pane[data-pane="filters"]'));
        this._modalEl = backdrop;
      }
    });
  })();
