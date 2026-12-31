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

    const NATIVE_GENRES = [
      { id: "132", label: "Поп" },
      { id: "152", label: "Рок" },
      { id: "116", label: "Рэп / Хип-хоп" },
      { id: "106", label: "Электроника" },
      { id: "85", label: "Инди / Альтернатива" },
      { id: "165", label: "R&B" },
      { id: "464", label: "Метал" },
      { id: "129", label: "Джаз" },
      { id: "98", label: "Классика" }
    ];

    const LABEL_MAP = {
      activity: Object.fromEntries(ACTIVITIES.map((x) => [x.id, x.label])),
      character: Object.fromEntries(CHARACTERS.map((x) => [x.id, x.label])),
      mood: Object.fromEntries(MOODS.map((x) => [x.id, x.label])),
      language: Object.fromEntries(LANGUAGES.map((x) => [x.id, x.label])),
      nativeMood: Object.fromEntries(NATIVE_MOODS.map((x) => [x.id, x.label])),
      nativeGenre: Object.fromEntries(NATIVE_GENRES.map((x) => [x.id, x.label]))
    };

    Object.assign(mod, {
      _modalEl: null,
      _onModalKey: null,

      _getFilterLabelMap() {
        return LABEL_MAP;
      },

      _getNativeMoodMeta(id) {
        return NATIVE_MOODS.find((m) => m.id === id) || null;
      },

      _getNativeGenreMeta(id) {
        return NATIVE_GENRES.find((g) => g.id === String(id)) || null;
      },

      _closeCustomize() {
        if (this._onModalKey) {
          window.removeEventListener?.("keydown", this._onModalKey);
          this._onModalKey = null;
        }
        this._modalEl?.remove();
        this._modalEl = null;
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

        const draft = isNative
          ? { ...(this.getNativeFlowFilters?.() || {}) }
          : { ...(reco?.getFlowFilters?.() || {}) };

        const paletteRowHtml = `
          <div class="cd-flow-pal-inline">
            <span class="cd-flow-pal-lbl">Цвет волны</span>
            <div class="cd-flow-pal-seg" role="group" aria-label="Палитра визуализатора">
              <button type="button" class="cd-flow-pal-opt ${palMode !== "cover" ? "active" : ""}" data-pal="deezer">Цвета Deezer</button>
              <button type="button" class="cd-flow-pal-opt ${palMode === "cover" ? "active" : ""}" data-pal="cover">От обложки</button>
            </div>
          </div>
        `;

        const bodyHtml = isNative
          ? `
            <div class="cd-flow-sec-label">По настроению</div>
            <div class="cd-flow-mood-grid cd-flow-mood-grid-3" data-sec="mood">
              ${NATIVE_MOODS.map((m) => `
                <button type="button" class="cd-flow-mood-btn" data-val="${m.id}">
                  <span class="cd-flow-mood-orb" style="background:${m.grad}"></span>
                  <span>${m.label}</span>
                </button>
              `).join("")}
            </div>
            ${paletteRowHtml}

            <div class="cd-flow-sec-label">По жанру</div>
            <div class="cd-flow-chip-row" data-sec="genre">
              ${NATIVE_GENRES.map((g) => `<button type="button" class="cd-flow-chip" data-val="${g.id}">${g.label}</button>`).join("")}
            </div>
          `
          : `
            <div class="cd-flow-sec-label">По занятию</div>
            <div class="cd-flow-chip-row" data-sec="activity">
              ${ACTIVITIES.map((a) => `<button type="button" class="cd-flow-chip" data-val="${a.id}">${a.label}</button>`).join("")}
            </div>

            <div class="cd-flow-sec-label">По характеру</div>
            <div class="cd-flow-char-grid" data-sec="character">
              ${CHARACTERS.map((c) => `
                <button type="button" class="cd-flow-char-card" data-val="${c.id}">
                  <svg viewBox="0 0 24 24" width="32" height="32">${c.svg}</svg>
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
            ${paletteRowHtml}

            <div class="cd-flow-sec-label">По языку</div>
            <div class="cd-flow-chip-row" data-sec="language">
              ${LANGUAGES.map((l) => `<button type="button" class="cd-flow-chip" data-val="${l.id}">${l.label}</button>`).join("")}
            </div>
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
                <button type="button" class="cd-flow-round-btn" id="cd-flow-reset-btn" title="Сбросить фильтры">↻</button>
                <button type="button" class="cd-flow-round-btn" id="cd-flow-close-btn" title="Закрыть">×</button>
              </div>
            </div>

            ${bodyHtml}

            <div class="cd-flow-modal-foot">
              <span class="cd-flow-muted" style="font-size:12px">Применится к потоку ${isNative ? "Flow" : "Flow+"}</span>
              <button type="button" class="cd-flow-apply-btn" id="cd-flow-apply-btn">Запустить ${isNative ? "Flow" : "Flow+"}</button>
            </div>
          </div>
        `;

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

        backdrop.querySelectorAll("[data-sec]").forEach((group) => {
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
            });
          });
        });

        backdrop.querySelectorAll(".cd-flow-pal-opt").forEach((btn) => {
          btn.addEventListener("click", () => {
            const val = btn.dataset.pal === "cover" ? "cover" : "deezer";
            CD.setSetting("flow:paletteMode", val);
            backdrop.querySelectorAll(".cd-flow-pal-opt").forEach((b) => {
              b.classList.toggle("active", b.dataset.pal === val);
            });
          });
        });

        backdrop.querySelector("#cd-flow-reset-btn").addEventListener("click", () => {
          if (isNative) {
            draft.mood = draft.genre = null;
          } else {
            draft.activity = draft.character = draft.mood = draft.language = null;
          }
          saveDraft();
          syncSelections();
        });

        backdrop.querySelector("#cd-flow-close-btn").addEventListener("click", () => this._closeCustomize());
        backdrop.addEventListener("click", (e) => {
          if (e.target === backdrop) this._closeCustomize();
        });

        backdrop.querySelector("#cd-flow-apply-btn").addEventListener("click", () => {
          saveDraft();
          this._closeCustomize();
          CD.modules.get("audio")?.attachAnalyser?.();
          if (isNative) {
            this._startNativeFlow(draft);
          } else {
            reco?.generateMix?.("foryou", { filters: draft });
          }
        });

        this._onModalKey = (e) => {
          if (e.key === "Escape") this._closeCustomize();
        };
        window.addEventListener?.("keydown", this._onModalKey);

        syncSelections();
        document.body.appendChild(backdrop);
        this._modalEl = backdrop;
      }
    });
  })();
