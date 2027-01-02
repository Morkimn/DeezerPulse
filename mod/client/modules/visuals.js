  const THEME_PRESETS = {
    default: { label: "Стандартный Deezer", darkOnly: false, css: "" },
    amoled: {
      label: "AMOLED Black (чистый чёрный)",
      darkOnly: true,
      css: `
        :root, [data-theme="dark"], .chakra-ui-dark, body {
          --background-primary: #000000 !important;
          --background-secondary: #070708 !important;
          --background-elevation: #0d0d0f !important;
          --background-contrast: #121215 !important;
          --color-background-primary: #000000 !important;
          --color-background-secondary: #070708 !important;
          --color-background-elevation: #0d0d0f !important;
          --color-background-contrast: #121215 !important;
          --tempo-colors-background-primary: #000000 !important;
          --tempo-colors-background-secondary: #070708 !important;
          --tempo-colors-background-tertiary: #0d0d0f !important;
          --tempo-colors-background-elevation: #0d0d0f !important;
          --tempo-colors-background-contrast: #121215 !important;
          --tempo-colors-background-neutral-primary-default: #000000 !important;
          --tempo-colors-background-neutral-secondary-default: #070708 !important;
          --tempo-colors-background-neutral-tertiary-default: #0d0d0f !important;
          --chakra-colors-chakra-body-bg: #000000 !important;
        }
        html, body, #dzr-app, #page_content, #page_sidebar, #page_topbar, main {
          background-color: #000000 !important;
        }
        #page_player, [data-testid="player_bar"] {
          background-color: #050505 !important;
          border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
        }
      `
    },
    graphite: {
      label: "Graphite Studio (мягкий тёмный)",
      darkOnly: true,
      css: `
        :root, [data-theme="dark"], .chakra-ui-dark, body {
          --background-primary: #141415 !important;
          --background-secondary: #19191b !important;
          --background-elevation: #202023 !important;
          --background-contrast: #26262a !important;
          --color-background-primary: #141415 !important;
          --color-background-secondary: #19191b !important;
          --color-background-elevation: #202023 !important;
          --color-background-contrast: #26262a !important;
          --tempo-colors-background-primary: #141415 !important;
          --tempo-colors-background-secondary: #19191b !important;
          --tempo-colors-background-tertiary: #202023 !important;
          --tempo-colors-background-elevation: #202023 !important;
          --tempo-colors-background-contrast: #26262a !important;
          --tempo-colors-background-neutral-primary-default: #141415 !important;
          --tempo-colors-background-neutral-secondary-default: #19191b !important;
          --tempo-colors-background-neutral-tertiary-default: #202023 !important;
          --chakra-colors-chakra-body-bg: #141415 !important;
        }
        html, body, #dzr-app, #page_content, main {
          background-color: #141415 !important;
        }
        #page_sidebar, #page_topbar {
          background-color: #0f0f10 !important;
        }
        #page_player, [data-testid="player_bar"] {
          background-color: #111113 !important;
          border-top: 1px solid rgba(237, 237, 237, 0.08) !important;
        }
      `
    }
  };

  window.CleanDeezer.register({
    id: "visuals",
    title: "Оформление и CSS-пресеты",
    description: "Темы поверх родного интерфейса (AMOLED / Graphite), компактные списки, акцент от обложки и свой CSS.",
    defaultEnabled: true,

    _timer: null,
    _themeObserver: null,
    _lastNativeDark: null,
    _lastCover: "",

    setup(CD) {
      this._CD = CD;
      this._lastNativeDark = null;
      this._applyStyles();

      if (typeof MutationObserver === "function" && document.documentElement) {
        this._themeObserver = new MutationObserver(() => this._syncPresetForTheme());
        this._themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
        if (document.body) {
          this._themeObserver.observe(document.body, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
        }
      }

      CD.registerTab("appearance", {
        title: "Оформление",
        group: "Общие",
        order: 25,
        render: (el) => this._render(el)
      });

      this._timer = CD.every(2000, st => {
        this._syncPresetForTheme();
        if (CD.getSetting("visuals:cleanSidebarHeader", true) !== false || CD.getSetting("visuals:yandexSidebar", true) !== false) {
          this._markSidebarLayout();
        }
        if (CD.getSetting("visuals:flowFirst", true) !== false) {
          this._markFlowFirst();
        }
        this._syncCoverAnim?.();
        if (CD.getSetting("visuals:dynamicAccent", true) === false && CD.getSetting("visuals:bgMode", "cover") === "cover") {
          CD.removeStyle("visuals-accent");
          this._lastCover = "";
          return;
        }
        const song = st?.song;
        if (!song?.cover || song.cover === this._lastCover) return;
        this._lastCover = song.cover;
        this._sampleAccent(CD.dz.coverUrl(song.cover, 96));
      }, true);
      this._bootMarkTimers = [
        setTimeout(() => this._syncLayoutMarks(), 500),
        setTimeout(() => this._syncLayoutMarks(), 1500)
      ];
    },

    teardown(CD) {
      this._timer?.();
      (this._bootMarkTimers || []).forEach((t) => clearTimeout(t));
      this._bootMarkTimers = null;
      this._themeObserver?.disconnect();
      this._themeObserver = null;
      this._sbObserver?.();
      this._sbObserver = null;
      this._clearSidebarMarks();
      this._clearFlowMarks();
      this._stopCoverAnim?.();
      CD.removeStyle("visuals");
      CD.removeStyle("visuals-sidebar");
      CD.removeStyle("visuals-flow");
      CD.removeStyle("visuals-preset");
      CD.removeStyle("visuals-editor");
      CD.removeStyle("visuals-custom");
      CD.removeStyle("visuals-accent");
      CD.tabs.delete("appearance");
      this._lastCover = "";
      this._lastNativeDark = null;
      CD.syncTheme?.();
    },

    _isNativeDarkTheme() {
      try {
        const roots = [document.documentElement, document.body].filter(Boolean);
        for (const el of roots) {
          const dt = String(el.getAttribute?.("data-theme") || "").toLowerCase();
          if (dt === "dark") return true;
          if (dt === "light") return false;
          const cl = el.classList;
          if (cl?.contains?.("chakra-ui-dark")) return true;
          if (cl?.contains?.("chakra-ui-light")) return false;
        }
        if (typeof getComputedStyle === "function" && document.body) {
          const fg = getComputedStyle(document.body).color || "";
          const m = fg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
          if (m) {
            const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
            return lum > 140;
          }
        }
      } catch {}
      return !this._CD?.isLightTheme?.();
    },

    _applyPreset(notifyIfBlocked = false) {
      const CD = this._CD;
      const presetKey = CD.getSetting("visuals:preset", "default");
      const preset = THEME_PRESETS[presetKey];
      const dark = this._isNativeDarkTheme();
      this._lastNativeDark = dark;
      if (preset?.css && (!preset.darkOnly || dark)) {
        CD.addStyle("visuals-preset", preset.css);
      } else {
        CD.removeStyle("visuals-preset");
        if (notifyIfBlocked && preset?.darkOnly && !dark) {
          CD.toast("Включите тёмную тему в меню профиля Deezer — пресет применится автоматически", 5000);
        }
      }
      if (typeof CD.syncTheme === "function") setTimeout(() => CD.syncTheme(), 60);
    },

    _syncPresetForTheme() {
      const dark = this._isNativeDarkTheme();
      if (dark === this._lastNativeDark) return;
      this._applyPreset(false);
    },

    _clearSidebarMarks() {
      for (const attr of ["data-cd-sb-toggle", "data-cd-sb-zone", "data-cd-sb-header", "data-cd-sb-arrows", "data-cd-sb-nav"]) {
        document.querySelectorAll(`[${attr}="1"]`).forEach((el) => el.removeAttribute(attr));
      }
    },

    _markSidebarLayout() {
      const btns = document.querySelectorAll("button");
      for (const b of btns) {
        if (b.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const r = b.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.left > 260 || r.top > 180) continue;
        const lbl = `${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""} ${b.getAttribute("data-testid") || ""} ${b.textContent || ""}`.toLowerCase();

        // Hide duplicate Back/Forward arrows in sidebar (moved to titlebar)
        const isNavArrow =
          lbl.includes("назад") ||
          lbl.includes("вперёд") ||
          lbl.includes("вперед") ||
          lbl.includes("back") ||
          lbl.includes("forward") ||
          lbl.includes("previous page") ||
          lbl.includes("next page") ||
          lbl.includes("предыдущ") ||
          lbl.includes("следующ");
        if (isNavArrow && r.top < 110) {
          b.setAttribute("data-cd-sb-arrows", "1");
          const p = b.parentElement;
          if (p && p.querySelectorAll("button").length <= 3 && p.getBoundingClientRect().height < 64) {
            p.setAttribute("data-cd-sb-arrows", "1");
          }
          continue;
        }

        const isToggleLabel =
          lbl.includes("свернуть") ||
          lbl.includes("развернуть") ||
          lbl.includes("collapse") ||
          lbl.includes("expand") ||
          lbl.includes("sidebar") ||
          lbl.includes("боков");
        const isIconOnlyTopToggle =
          !isToggleLabel &&
          !b.textContent.trim() &&
          b.querySelector("svg") &&
          r.top < 120 &&
          r.width <= 44 &&
          r.height <= 44 &&
          b.parentElement &&
          b.parentElement.querySelectorAll("button").length === 1;
        if (!isToggleLabel && !isIconOnlyTopToggle) continue;
        b.setAttribute("data-cd-sb-toggle", "1");
        const headerRow = b.parentElement;
        if (headerRow && headerRow !== document.body) {
          headerRow.setAttribute("data-cd-sb-header", "1");
          const zone = headerRow.parentElement || headerRow;
          if (zone && zone !== document.body) {
            zone.setAttribute("data-cd-sb-zone", "1");
            const prev = headerRow.previousElementSibling;
            if (prev && prev.querySelectorAll("button").length >= 2 && prev.getBoundingClientRect().top < 95) {
              prev.setAttribute("data-cd-sb-arrows", "1");
            }
          }
        }
      }
    },

    _applyStyles() {
      const CD = this._CD;
      const compact = CD.getSetting("visuals:compactRows", true) !== false;
      if (compact) {
        CD.addStyle(
          "visuals",
          `
          [data-testid="track_row"], [role="row"][aria-rowindex] {
            padding-top: 2px !important;
            padding-bottom: 2px !important;
          }
          `
        );
      } else {
        CD.removeStyle("visuals");
      }

      const cleanSidebar = CD.getSetting("visuals:cleanSidebarHeader", true) !== false;
      const yandexSidebar = CD.getSetting("visuals:yandexSidebar", true) !== false;
      if (cleanSidebar || yandexSidebar) {
        let sbCss = "";
        if (cleanSidebar) {
          sbCss += `
          [data-cd-sb-toggle="1"] {
            opacity: 0 !important;
            transition: opacity 160ms cubic-bezier(0.22, 1, 0.36, 1) !important;
          }
          [data-cd-sb-zone="1"]:hover [data-cd-sb-toggle="1"],
          [data-cd-sb-toggle="1"]:hover,
          [data-cd-sb-toggle="1"]:focus-visible {
            opacity: 0.9 !important;
          }
          `;
        }
        if (yandexSidebar) {
          sbCss += `
          [data-cd-sb-arrows="1"] {
            display: none !important;
          }
          [data-cd-sb-header="1"] {
            padding-top: 6px !important;
            padding-bottom: 6px !important;
            margin-top: 0 !important;
          }
          [data-cd-sb-zone="1"] a {
            border-radius: 10px !important;
            transition: background-color 140ms ease, transform 140ms ease !important;
          }
          [data-cd-sb-zone="1"] a[href*="/playlist/"] img,
          [data-cd-sb-zone="1"] a[href*="/loved"] img {
            border-radius: 10px !important;
          }
          `;
        }
        CD.addStyle("visuals-sidebar", sbCss);
        this._markSidebarLayout();
      } else {
        this._clearSidebarMarks();
        CD.removeStyle("visuals-sidebar");
      }

      const flowFirst = CD.getSetting("visuals:flowFirst", true) !== false;
      const homeLayout = CD.getSetting("visuals:homeLayout", true) !== false;
      if (flowFirst || homeLayout) {
        CD.addStyle(
          "visuals-flow",
          `
          [data-cd-home-rows="1"] {
            display: flex !important;
            flex-direction: column !important;
            overflow-anchor: none !important;
          }
          [data-cd-home-row] {
            position: relative !important;
            overflow-anchor: none !important;
          }
          [data-cd-home-hidden="1"] {
            display: none !important;
          }
          #cd-home-hidden-dock {
            position: fixed;
            left: 50%;
            bottom: 94px;
            transform: translateX(-50%);
            z-index: 99970;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            font-family: inherit;
          }
          .cd-home-hidden-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            height: 30px;
            padding: 0 12px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(20, 20, 24, 0.82);
            backdrop-filter: blur(10px);
            color: rgba(237, 237, 237, 0.85);
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36);
            transition: background-color 150ms ease, color 150ms ease;
          }
          .cd-home-hidden-pill:hover { background: rgba(30, 30, 36, 0.94); color: #ffffff; }
          .cd-home-hidden-tray {
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            gap: 8px;
            max-width: min(680px, calc(100vw - 48px));
            padding: 10px 12px;
            border-radius: 14px;
            background: rgba(18, 18, 22, 0.92);
            border: 1px solid rgba(255, 255, 255, 0.12);
            backdrop-filter: blur(14px);
            box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
            opacity: 0;
            transform: translateY(8px) scale(0.96);
            pointer-events: none;
            transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
          }
          #cd-home-hidden-dock:hover .cd-home-hidden-tray,
          #cd-home-hidden-dock:focus-within .cd-home-hidden-tray {
            opacity: 1;
            transform: translateY(0) scale(1);
            pointer-events: auto;
          }
          .cd-home-hidden-card {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 7px 11px;
            border-radius: 10px;
            background: rgba(255, 255, 255, 0.07);
            border: 1px solid rgba(255, 255, 255, 0.1);
            color: #ededed;
            font-size: 12px;
            font-weight: 500;
            cursor: grab;
            user-select: none;
            transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
          }
          .cd-home-hidden-card:hover {
            background: rgba(162, 56, 255, 0.2);
            border-color: rgba(162, 56, 255, 0.5);
            transform: translateY(-1px);
          }
          .cd-home-hidden-grip { opacity: 0.6; letter-spacing: -1px; }
          .cd-home-hidden-plus { color: #a238ff; font-weight: 700; }
          #cd-home-dock-ghost {
            position: fixed;
            left: 0;
            top: 0;
            z-index: 100000;
            pointer-events: none;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 9px 15px;
            border-radius: 12px;
            background: rgba(24, 24, 30, 0.94);
            border: 1px solid rgba(162, 56, 255, 0.65);
            color: #ffffff;
            font-size: 13px;
            font-weight: 600;
            box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(162, 56, 255, 0.25);
            backdrop-filter: blur(14px);
            will-change: transform;
            transition: opacity 120ms ease;
          }
          #cd-home-dock-ghost.over-dock {
            opacity: 0.55;
            border-color: rgba(255, 255, 255, 0.22);
          }
          #cd-home-drop-slot {
            position: fixed;
            top: 0;
            left: 0;
            height: 54px;
            z-index: 99990;
            pointer-events: none;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 14px;
            border: 1.5px dashed rgba(162, 56, 255, 0.72);
            background: rgba(162, 56, 255, 0.12);
            color: rgba(255, 255, 255, 0.85);
            font-size: 13px;
            font-weight: 600;
            opacity: 0;
            will-change: transform, opacity;
            transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
          }
          .cd-home-ctrl {
            position: absolute;
            top: 6px;
            right: 12px;
            z-index: 20;
            display: inline-flex;
            align-items: center;
            gap: 2px;
            padding: 2px 4px;
            border-radius: 999px;
            background: transparent;
            border: 1px solid transparent;
            color: inherit;
            opacity: calc(var(--cd-prox, 0) * 0.72);
            pointer-events: none;
            transition: opacity 140ms ease, background-color 180ms ease, border-color 180ms ease;
          }
          .cd-home-ctrl.cd-prox-near {
            pointer-events: auto;
          }
          .cd-home-ctrl:hover,
          .cd-home-ctrl:focus-within {
            opacity: 1 !important;
            pointer-events: auto;
            background: rgba(20, 20, 24, 0.78);
            border-color: rgba(128, 128, 128, 0.24);
            backdrop-filter: blur(8px);
            color: #ededed;
          }
          .cd-home-actions {
            display: inline-flex;
            align-items: center;
            gap: 2px;
            max-width: 0;
            opacity: 0;
            overflow: hidden;
            transition: max-width 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease;
          }
          .cd-home-ctrl:hover .cd-home-actions,
          .cd-home-ctrl:focus-within .cd-home-actions {
            max-width: 84px;
            opacity: 1;
          }
          .cd-home-drag {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 24px;
            height: 24px;
            font-size: 13px;
            letter-spacing: -1px;
            opacity: 0.9;
            cursor: grab;
            user-select: none;
            touch-action: none;
          }
          .cd-home-drag:active { cursor: grabbing; }
          .cd-home-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            padding: 0;
            border: none;
            border-radius: 50%;
            background: transparent;
            color: inherit;
            font-size: 12px;
            cursor: pointer;
            opacity: 0.78;
            transition: background-color 130ms ease, color 130ms ease, opacity 130ms ease;
          }
          .cd-home-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.14); opacity: 1; }
          .cd-home-btn:disabled { opacity: 0.25; cursor: default; }
          .cd-home-pin.active { color: #a238ff; opacity: 1; }
          body.cd-home-dragging-body {
            user-select: none !important;
            cursor: grabbing !important;
          }
          .cd-home-dragging {
            z-index: 50 !important;
            pointer-events: none !important;
            border-radius: 14px !important;
            box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45) !important;
            transition: box-shadow 180ms ease !important;
            will-change: transform;
          }
          .cd-home-shiftable {
            transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1) !important;
            will-change: transform;
          }
          `
        );
        this._markFlowFirst();
      } else {
        this._clearFlowMarks();
        CD.removeStyle("visuals-flow");
      }

      if (cleanSidebar || yandexSidebar || flowFirst || homeLayout) {
        if (!this._sbObserver) {
          this._sbObserver = this._CD.on("dom:layout", () => this._syncLayoutMarks());
        }
      } else {
        this._sbObserver?.();
        this._sbObserver = null;
      }

      this._applyPreset(false);

      this._applyEditor();
      const customCss = String(CD.getSetting("visuals:customCss", "") || "").trim();
      if (customCss) CD.addStyle("visuals-custom", customCss);
      else CD.removeStyle("visuals-custom");
    },

    _applyEditor() {
      const CD = this._CD;
      if (!CD.getSetting("visuals:editor", false)) return CD.removeStyle("visuals-editor");
      const color = CD.getSetting("visuals:accent", null);
      const accent = /^#[0-9a-f]{6}$/i.test(color) ? color : null;
      const radius = Math.max(0, Math.min(24, Number(CD.getSetting("visuals:radius", 12))));
      const opacity = Math.max(70, Math.min(100, Number(CD.getSetting("visuals:opacity", 100))));
      const padding = Math.max(6, Math.min(24, Number(CD.getSetting("visuals:padding", 16))));
      CD.addStyle("visuals-editor", [
        "#cd-panel, #cd-panel .cd-card {border-radius:" + radius + "px}",
        "#cd-panel .cd-card {padding:" + padding + "px}",
        "#cd-panel {opacity:" + opacity / 100 + "}",
        ...(accent ? [
          "#cd-panel-backdrop, #cd-panel {--cd-accent:" + accent + ";--cd-accent-2:" + accent + ";--cd-chart-accent:" + accent + "}",
          "#cd-panel .cd-range {accent-color:" + accent + " !important}",
          "#cd-panel .cd-switch input:checked + .cd-slider, #cd-panel .cd-bar-fill {background:" + accent + " !important;border-color:" + accent + " !important}"
        ] : [])
      ].join("\n"));
    },

    _render(el) {
      const CD = this._CD;
      el.innerHTML = "";

      const themeCard = document.createElement("div");
      themeCard.className = "cd-card";
      themeCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Внешний вид и тема</div>`;
      CD.renderSettingsSchema(themeCard, [
        {
          key: "visuals:preset",
          type: "select",
          label: "Цветовой пресет",
          hint: "Тёмные пресеты (AMOLED / Graphite) применяются поверх тёмной темы Deezer без ломки вёрстки",
          default: "default",
          options: Object.entries(THEME_PRESETS).map(([value, p]) => ({ value, label: p.label })),
          onChange: () => this._applyPreset(true)
        },
        {
          key: "visuals:compactRows",
          type: "toggle",
          label: "Компактные строки треков",
          hint: "Уменьшает вертикальные отступы в плейлистах и альбомах",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:cleanSidebarHeader",
          type: "toggle",
          label: "Кнопка сворачивания сайдбара по наведению",
          hint: "Скрывает кнопку сворачивания левой панели и показывает её только при наведении (как в Яндекс Музыке)",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:yandexSidebar",
          type: "toggle",
          label: "Компактный сайдбар (стиль Яндекс Музыки)",
          hint: "Подтягивает логотип выше, убирает дублирующие стрелки из сайдбара и скругляет обложки (безопасный CSS без ломки DOM)",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:flowFirst",
          type: "toggle",
          label: "Поднять Flow первой строкой на Главной",
          hint: "По умолчанию закрепляет блок Flow сверху, пока порядок не настроен вручную",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:homeLayout",
          type: "toggle",
          label: "Перетаскивание блоков на Главной",
          hint: "При приближении курсора к правому верхнему углу блока появляется ручка ⋮⋮ для перетаскивания и стрелки ↑↓",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:dynamicAccent",
          type: "toggle",
          label: "Акцентный цвет от обложки",
          hint: "Подстраивает цвет активных тумблеров и ползунков мода под текущий трек",
          default: true,
          onChange: (val) => {
            if (!val) {
              CD.removeStyle("visuals-accent");
              this._lastCover = "";
            }
          }
        },
        {
          key: "flow:visualizer",
          type: "select",
          label: "Визуализатор Flow",
          hint: "Меняет анимацию в Flow и Flow+. Палитра выбирается отдельно.",
          default: "cloud",
          options: [
            { value: "classic", label: "Классическое облако" },
            { value: "cloud", label: "Мягкое облако" },
            { value: "live", label: "Живое облако" },
            { value: "waves", label: "Световые волны" }
          ]
        },
        {
          key: "flow:paletteMode",
          type: "select",
          label: "Палитра визуализатора Flow",
          hint: "Фирменные цвета Deezer или динамическая палитра из обложки текущего трека",
          default: "deezer",
          options: [
            { value: "deezer", label: "Цвета Deezer" },
            { value: "cover", label: "Цвета обложки" }
          ]
        }
      ]);
      el.appendChild(themeCard);

      const resetHomeRow = document.createElement("div");
      resetHomeRow.className = "cd-row";
      resetHomeRow.style.marginTop = "12px";
      resetHomeRow.innerHTML = `<span class="cd-muted">Порядок и закрепления блоков Главной сохраняются локально</span><button type="button" class="cd-btn secondary" id="cd-home-reset">Сбросить порядок Главной</button>`;
      resetHomeRow.querySelector("#cd-home-reset").addEventListener("click", () => {
        CD.setSetting("visuals:homeCustomized", false);
        CD.setSetting("visuals:homeOrder", []);
        CD.setSetting("visuals:homeHidden", []);
        CD.setSetting("visuals:homeLabels", {});
        this._clearFlowMarks();
        this._applyStyles();
        CD.toast("Порядок и видимость блоков на Главной сброшены");
      });
      themeCard.appendChild(resetHomeRow);

      const bgCard = document.createElement("div");
      bgCard.className = "cd-card";
      bgCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Фон плеера и текстов (Cover2Anim)</div>`;
      CD.renderSettingsSchema(bgCard, [
        {
          key: "visuals:bgMode",
          type: "select",
          label: "Режим фона",
          hint: "Выбери классическую размытую обложку, живую палитру «Шёлк» (WebGL) или плавающие кружочки в цветах обложки",
          default: "cover",
          options: [
            { value: "cover", label: "Обложка (как сейчас)" },
            { value: "silk", label: "Палитра «Шёлк» (Cover2Anim)" },
            { value: "orbs", label: "Кружочки (плавающие орбы)" }
          ],
          onChange: () => {
            this._lastCover = "";
            this._syncCoverAnim?.();
          }
        },
        {
          key: "visuals:bgSpeed",
          type: "range",
          label: "Скорость анимации",
          min: 0.2,
          max: 2.5,
          step: 0.1,
          unit: "x",
          default: 1.0
        },
        {
          key: "visuals:bgFolds",
          type: "range",
          label: "Масштаб складок / размер кружочков",
          min: 0.5,
          max: 2.5,
          step: 0.1,
          unit: "x",
          default: 1.2
        },
        {
          key: "visuals:bgSaturation",
          type: "range",
          label: "Насыщенность палитры",
          min: 0.5,
          max: 1.8,
          step: 0.05,
          unit: "x",
          default: 1.15
        },
        {
          key: "visuals:bgBrightness",
          type: "range",
          label: "Яркость фона",
          min: 0.5,
          max: 1.5,
          step: 0.05,
          unit: "x",
          default: 0.95
        },
        {
          key: "visuals:bgShadowLift",
          type: "range",
          label: "Светлота теней",
          hint: "Поднимает очень тёмные обложки, чтобы оставался рельеф",
          min: 0.04,
          max: 0.28,
          step: 0.02,
          default: 0.12
        },
        {
          key: "visuals:bgFps",
          type: "select",
          label: "Ограничение FPS",
          default: "60",
          options: [
            { value: "30", label: "30 FPS (экономия)" },
            { value: "60", label: "60 FPS (плавно)" }
          ]
        }
      ]);
      el.appendChild(bgCard);

      const editor = document.createElement("div");
      editor.className = "cd-card";
      editor.innerHTML = '<div class="cd-card-title">Редактор панели мода</div><div class="cd-row" style="margin-top:12px;flex-wrap:wrap"><label style="display:flex;align-items:center;gap:12px">Свой акцент<input type="color" aria-label="Цвет акцента"></label></div>';
      const color = editor.querySelector("input");
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "cd-btn secondary";
      reset.textContent = "Сбросить акцент";
      color.parentElement.after(reset);
      color.value = CD.getSetting("visuals:accent", null) || "#a238ff";
      reset.disabled = !CD.getSetting("visuals:accent", null);
      reset.onclick = () => {
        CD.setSetting("visuals:accent", null);
        color.value = "#a238ff";
        reset.disabled = true;
        this._applyEditor();
      };
      color.oninput = () => {
        reset.disabled = false;
        CD.setSetting("visuals:accent", color.value);
        this._applyEditor();
      };
      CD.renderSettingsSchema(editor, [
        { key: "visuals:editor", type: "toggle", label: "Использовать свои параметры", hint: "Сброс акцента вернёт цвет обложки или стандартный фиолетовый.", default: false },
        { key: "visuals:radius", type: "range", label: "Скругление", min: 0, max: 24, default: 12, unit: " px" },
        { key: "visuals:opacity", type: "range", label: "Непрозрачность", min: 70, max: 100, default: 100, unit: "%" },
        { key: "visuals:padding", type: "range", label: "Отступы карточек", min: 6, max: 24, default: 16, unit: " px" }
      ].map(field => ({ ...field, onChange: () => this._applyEditor() })));
      el.appendChild(editor);
      const cssCard = document.createElement("div");
      cssCard.className = "cd-card";
      cssCard.innerHTML = `
        <div class="cd-card-title" style="margin-bottom:4px">Пользовательский CSS</div>
        <div class="cd-muted" style="margin-bottom:10px">Дополнительные стили применяются мгновенно и сохраняются локально</div>
        <textarea id="cd-custom-css" class="cd-input" rows="6" spellcheck="false" style="width:100%;height:auto;padding:10px 12px;font-family:ui-monospace,Consolas,monospace;font-size:12px;resize:vertical;line-height:1.45" placeholder="/* Например: #page_player { border-radius: 12px; } */"></textarea>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" class="cd-btn" id="cd-css-apply">Применить</button>
          <button type="button" class="cd-btn secondary" id="cd-css-reset">Сбросить</button>
        </div>
      `;
      const ta = cssCard.querySelector("#cd-custom-css");
      ta.value = String(CD.getSetting("visuals:customCss", "") || "");
      cssCard.querySelector("#cd-css-apply").addEventListener("click", () => {
        CD.setSetting("visuals:customCss", ta.value);
        this._applyStyles();
        CD.toast("Пользовательский CSS применён");
      });
      cssCard.querySelector("#cd-css-reset").addEventListener("click", () => {
        ta.value = "";
        CD.setSetting("visuals:customCss", "");
        this._applyStyles();
        CD.toast("Пользовательский CSS сброшен");
      });
      el.appendChild(cssCard);
    },

    _sampleAccent(url) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!this.active || !this._lastCover || !url.includes(this._lastCover)) return;
        try {
          this._extractBgPalette?.(img);
          if (this._CD?.getSetting("visuals:dynamicAccent", true) === false) return;
          const canvas = document.createElement("canvas");
          canvas.width = 16;
          canvas.height = 16;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, 16, 16);
          const data = ctx.getImageData(0, 0, 16, 16).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let i = 0; i < data.length; i += 4) {
            const max = Math.max(data[i], data[i + 1], data[i + 2]);
            const min = Math.min(data[i], data[i + 1], data[i + 2]);
            if (max - min < 28 || max < 50) continue;
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            n++;
          }
          if (!n) return;
          r = Math.min(235, Math.round(r / n + 20));
          g = Math.min(235, Math.round(g / n + 20));
          b = Math.min(235, Math.round(b / n + 20));
          window.CleanDeezer.addStyle(
            "visuals-accent",
            `
            #cd-panel-backdrop {
              --cd-accent: rgb(${r}, ${g}, ${b});
              --cd-accent-2: rgb(${r}, ${g}, ${b});
            }
            #cd-panel-backdrop .cd-switch input:checked + .cd-slider {
              background: rgb(${r}, ${g}, ${b}) !important;
              border-color: rgb(${r}, ${g}, ${b}) !important;
            }
            #cd-panel-backdrop .cd-range {
              accent-color: rgb(${r}, ${g}, ${b}) !important;
            }
            #cd-panel-backdrop .cd-bar-fill.lead {
              background: rgb(${r}, ${g}, ${b}) !important;
            }
            `
          );
        } catch {}
      };
      img.src = url;
    }
  });
