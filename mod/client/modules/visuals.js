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
        if (
          CD.getSetting("visuals:cleanSidebarHeader", true) !== false ||
          CD.getSetting("visuals:yandexSidebar", true) !== false ||
          CD.getSetting("visuals:customBrand", true) !== false
        ) {
          this._markSidebarLayout();
        }
        if (CD.getSetting("visuals:dynamicAccent", true) === false) {
          CD.removeStyle("visuals-accent");
          this._lastCover = "";
          return;
        }
        const song = st?.song;
        if (!song?.cover || song.cover === this._lastCover) return;
        this._lastCover = song.cover;
        this._sampleAccent(CD.dz.coverUrl(song.cover, 56));
      }, true);
      this._bootMarkTimers = [
        setTimeout(() => this._markSidebarLayout(), 500),
        setTimeout(() => this._markSidebarLayout(), 1500)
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
      CD.removeStyle("visuals");
      CD.removeStyle("visuals-sidebar");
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
      document.querySelectorAll(".cd-brand-badge, .cd-brand-collapsed-wrap").forEach((el) => el.remove());
      for (const attr of ["data-cd-sb-toggle", "data-cd-sb-zone", "data-cd-sb-header", "data-cd-sb-arrows", "data-cd-sb-nav", "data-cd-sb-collapsed", "data-cd-brand-host", "data-cd-brand-orig"]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      }
    },

    _markSidebarLayout() {
      const customBrand = this._CD?.getSetting("visuals:customBrand", true) !== false;
      const btns = document.querySelectorAll("button");

      // Anchor on the sidebar Home item ("Главная" / "Home", present in both expanded and collapsed states)
      let homeLink = null;
      for (const a of document.querySelectorAll('a, button, [role="link"]')) {
        if (a.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const r = a.getBoundingClientRect();
        if (r.width < 20 || r.height < 20 || r.left < 0 || r.left > 120 || r.top < 25 || r.top > 240) continue;
        const txt = (a.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        const aria = (a.getAttribute("aria-label") || a.getAttribute("title") || "").toLowerCase();
        const href = (a.getAttribute("href") || "").toLowerCase();
        const isHome =
          txt === "главная" ||
          txt === "home" ||
          aria === "главная" ||
          aria === "home" ||
          /\/(home)?\/?$/.test(href) ||
          /\/[a-z]{2}\/?$/.test(href);
        if (isHome) {
          homeLink = a;
          break;
        }
      }

      // Walk up from homeLink to find the actual sidebar root (width <= 320, height > 300)
      let sidebarZone = null;
      if (homeLink) {
        let cur = homeLink.parentElement;
        while (cur && cur !== document.body && cur !== document.documentElement) {
          const r = cur.getBoundingClientRect();
          if (r.width > 40 && r.width <= 340 && r.left < 40 && r.height > 260) {
            sidebarZone = cur;
          } else if (r.width > 340) {
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (!sidebarZone) {
        sidebarZone = document.querySelector?.("#page_sidebar") || document.querySelector?.("aside, nav") || null;
      }

      const homeTop = homeLink ? homeLink.getBoundingClientRect().top : 140;
      const sbRect = sidebarZone ? sidebarZone.getBoundingClientRect() : null;
      let isCollapsed = Boolean(sbRect && sbRect.width > 0 && sbRect.width < 140);
      let toggleBtn = null;

      for (const b of btns) {
        if (b.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const r = b.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.left > 280 || r.top > homeTop + 10) continue;
        const lbl = `${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""} ${b.getAttribute("data-testid") || ""} ${b.textContent || ""}`.toLowerCase();

        // Hide old sidebar Back/Forward history arrows (now in Windows titlebar)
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
        if (isNavArrow) {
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
        if (isToggleLabel) {
          toggleBtn = b;
          if (lbl.includes("развернуть") || lbl.includes("expand")) isCollapsed = true;
          b.setAttribute("data-cd-sb-toggle", "1");
          if (b.parentElement && b.parentElement !== document.body) {
            b.parentElement.setAttribute("data-cd-sb-header", "1");
          }
        }
      }

      if (sidebarZone) {
        sidebarZone.setAttribute("data-cd-sb-zone", "1");
        sidebarZone.setAttribute("data-cd-sb-collapsed", isCollapsed ? "1" : "0");

        // Also catch unlabeled top-left 2-arrow history rows strictly above homeLink
        for (const el of sidebarZone.querySelectorAll("div, section")) {
          if (el.getAttribute("data-cd-sb-arrows") === "1") continue;
          const er = el.getBoundingClientRect();
          if (er.bottom > homeTop + 4 || er.height <= 0 || er.height > 54) continue;
          const subBtns = [...el.children].filter((c) => c.tagName === "BUTTON");
          if (subBtns.length === 2 && subBtns.every((sb) => !sb.textContent.trim() && sb.querySelector("svg"))) {
            el.setAttribute("data-cd-sb-arrows", "1");
          }
        }
      }

      // Clean up any stale collapsed-only heart if expanded or disabled
      if (!customBrand || !isCollapsed) {
        document.querySelectorAll(".cd-brand-collapsed-wrap").forEach((el) => el.remove());
      }
      if (!customBrand) return;

      const heartSvg =
        '<svg class="cd-brand-heart" viewBox="0 0 104 92" aria-hidden="true">' +
        '<rect fill="#A238FF" x="4" y="22" width="8.4" height="22" rx="4.2"/>' +
        '<rect fill="#A238FF" x="15" y="10" width="8.4" height="46" rx="4.2"/>' +
        '<rect fill="#A238FF" x="26" y="6" width="8.4" height="60" rx="4.2"/>' +
        '<rect fill="#A238FF" x="37" y="12" width="8.4" height="64" rx="4.2"/>' +
        '<rect fill="#A238FF" x="48" y="22" width="8.4" height="64" rx="4.2"/>' +
        '<rect fill="#A238FF" x="59" y="12" width="8.4" height="64" rx="4.2"/>' +
        '<rect fill="#A238FF" x="70" y="6" width="8.4" height="60" rx="4.2"/>' +
        '<rect fill="#A238FF" x="81" y="10" width="8.4" height="46" rx="4.2"/>' +
        '<rect fill="#A238FF" x="92" y="22" width="8.4" height="22" rx="4.2"/>' +
        '</svg>';

      if (sidebarZone && isCollapsed) {
        // In collapsed sidebar Deezer removes the DEEZER wordmark; render just the purple heart at top
        if (!sidebarZone.querySelector(".cd-brand-collapsed-wrap")) {
          const wrap = document.createElement("a");
          wrap.className = "cd-brand-collapsed-wrap";
          wrap.href = "/";
          wrap.title = "DeezerPulse";
          wrap.setAttribute("aria-label", "DeezerPulse");
          wrap.innerHTML = heartSvg;
          wrap.addEventListener("click", (e) => {
            if (homeLink) {
              e.preventDefault();
              homeLink.click();
            }
          });
          sidebarZone.prepend(wrap);
        }
        return;
      }

      // Expanded sidebar: find the DEEZER logo element strictly ABOVE homeLink
      let origLogo = document.querySelector?.('[data-cd-brand-orig="1"]');
      if (origLogo && !document.contains(origLogo)) origLogo = null;
      if (!origLogo) {
        const candidates = document.querySelectorAll("svg, img, [class*='logo' i], [data-testid*='logo' i], [aria-label*='deezer' i]");
        for (const el of candidates) {
          if (el.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player, [data-cd-sb-arrows='1'], [data-cd-sb-toggle='1'], .cd-brand-badge, .cd-brand-collapsed-wrap")) continue;
          if (el === toggleBtn || el.contains(toggleBtn) || toggleBtn?.contains(el)) continue;
          if (el === homeLink || el.contains(homeLink)) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 45 || r.width > 220 || r.height < 12 || r.height > 64) continue;
          if (r.left < 0 || r.left > 120 || r.right > 240 || r.top < 0 || r.bottom > homeTop + 4) continue;
          origLogo = el;
          break;
        }
      }
      if (origLogo) {
        origLogo.setAttribute("data-cd-brand-orig", "1");
        const parent = origLogo.parentElement;
        if (parent && !parent.querySelector(".cd-brand-badge")) {
          const badge = document.createElement("span");
          badge.className = "cd-brand-badge";
          badge.setAttribute("aria-label", "DeezerPulse");
          badge.innerHTML = heartSvg + '<span class="cd-brand-text">DeezerPulse</span>';
          origLogo.insertAdjacentElement("afterend", badge);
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
      const customBrand = CD.getSetting("visuals:customBrand", true) !== false;
      if (!customBrand) {
        document.querySelectorAll(".cd-brand-badge, .cd-brand-collapsed-wrap").forEach((el) => el.remove());
        document.querySelectorAll("[data-cd-brand-host], [data-cd-brand-orig]").forEach((el) => {
          el.removeAttribute("data-cd-brand-host");
          el.removeAttribute("data-cd-brand-orig");
        });
      }
      if (cleanSidebar || yandexSidebar || customBrand) {
        let sbCss = "";
        if (cleanSidebar) {
          sbCss += `
          [data-cd-sb-zone="1"] {
            position: relative !important;
          }
          [data-cd-sb-toggle="1"] {
            opacity: 0 !important;
            border-radius: 8px !important;
            transition: opacity 160ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease !important;
          }
          [data-cd-sb-collapsed="1"] [data-cd-sb-toggle="1"] {
            position: absolute !important;
            top: 10px !important;
            right: 2px !important;
            z-index: 6 !important;
            width: 22px !important;
            height: 34px !important;
            min-width: 22px !important;
            padding: 0 !important;
            background: rgba(128, 128, 140, 0.22) !important;
            backdrop-filter: blur(8px) !important;
          }
          [data-cd-sb-collapsed="1"] [data-cd-sb-header="1"] {
            height: 0 !important;
            min-height: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }
          [data-cd-sb-zone="1"]:hover [data-cd-sb-toggle="1"],
          [data-cd-sb-toggle="1"]:hover,
          [data-cd-sb-toggle="1"]:focus-visible {
            opacity: 0.95 !important;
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
        if (customBrand) {
          sbCss += `
          [data-cd-brand-orig="1"] {
            display: none !important;
          }
          .cd-brand-badge {
            display: inline-flex !important;
            align-items: center !important;
            gap: 9px !important;
            color: inherit !important;
            text-decoration: none !important;
            line-height: 1 !important;
            user-select: none !important;
          }
          .cd-brand-heart {
            width: 28px !important;
            height: 25px !important;
            flex-shrink: 0 !important;
            display: block !important;
          }
          .cd-brand-text {
            font-size: 21px !important;
            font-weight: 800 !important;
            letter-spacing: -0.03em !important;
            white-space: nowrap !important;
          }
          [data-cd-sb-collapsed="1"] .cd-brand-badge {
            display: none !important;
          }
          .cd-brand-collapsed-wrap {
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 100% !important;
            padding: 12px 0 8px !important;
            margin-bottom: 0 !important;
            text-decoration: none !important;
            flex-shrink: 0 !important;
          }
          .cd-brand-collapsed-wrap .cd-brand-heart {
            width: 30px !important;
            height: 27px !important;
          }
          `;
        }
        CD.addStyle("visuals-sidebar", sbCss);
        this._markSidebarLayout();
        if (!this._sbObserver) {
          this._sbObserver = this._CD.on("dom:layout", () => this._markSidebarLayout());
        }
      } else {
        this._sbObserver?.();
        this._sbObserver = null;
        this._clearSidebarMarks();
        CD.removeStyle("visuals-sidebar");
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
          "#cd-panel {--cd-chart-accent:" + accent + "}",
          "#cd-panel .cd-range {accent-color:" + accent + " !important}",
          "#cd-panel .cd-switch input:checked + .cd-slider, #cd-panel .cd-bar-fill {background:" + accent + " !important;border-color:" + accent + " !important}",
          "#cd-panel .cd-nav-item.active {box-shadow:inset 3px 0 " + accent + "}"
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
          key: "visuals:customBrand",
          type: "toggle",
          label: "Логотип DeezerPulse в сайдбаре",
          hint: "Заменяет надпись DEEZER на сердце + DeezerPulse (в свёрнутом сайдбаре — только сердце). Отключите, чтобы вернуть оригинал.",
          default: true,
          onChange: () => this._applyStyles()
        },
        {
          key: "visuals:yandexSidebar",
          type: "toggle",
          label: "Компактный сайдбар (стиль Яндекс Музыки)",
          hint: "Убирает дублирующие стрелки из сайдбара (они в верхней полоске окна), подтягивает логотип выше и скругляет обложки",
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
        }
      ]);
      el.appendChild(themeCard);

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
            .cd-switch input:checked + .cd-slider {
              background: rgb(${r}, ${g}, ${b}) !important;
              border-color: rgb(${r}, ${g}, ${b}) !important;
            }
            .cd-range {
              accent-color: rgb(${r}, ${g}, ${b}) !important;
            }
            .cd-bar-fill.lead {
              background: rgb(${r}, ${g}, ${b}) !important;
            }
            `
          );
        } catch {}
      };
      img.src = url;
    }
  });
