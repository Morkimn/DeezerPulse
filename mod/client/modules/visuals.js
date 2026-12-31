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

    _clearFlowMarks() {
      for (const attr of ["data-cd-home-rows", "data-cd-flow-row", "data-cd-home-row", "data-cd-home-pinned"]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => {
          el.removeAttribute(attr);
          if (attr === "data-cd-home-row") el.style.order = "";
        });
      }
      document.querySelectorAll(".cd-home-ctrl").forEach((el) => el.remove());
      this._dragKey = null;
    },

    _syncLayoutMarks() {
      const CD = this._CD;
      if (!CD) return;
      if (CD.getSetting("visuals:cleanSidebarHeader", true) !== false || CD.getSetting("visuals:yandexSidebar", true) !== false) {
        this._markSidebarLayout();
      }
      if (CD.getSetting("visuals:flowFirst", true) !== false || CD.getSetting("visuals:homeLayout", true) !== false) {
        this._markFlowFirst();
      }
    },

    _isHomeRoute() {
      const path = typeof location !== "undefined" ? String(location.pathname || "/") : "/";
      return /^\/(?:[a-z]{2}\/)?$/i.test(path);
    },

    _sectionKey(row, idx) {
      if (row.querySelector?.('[data-testid*="flow_section" i], [data-testid="flow" i]')) return "flow";
      const h = row.querySelector?.('h1, h2, h3, h4, [role="heading"]');
      const txt = (h?.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (/^flow(\b|:|\s|—|-|$)/i.test(txt)) return "flow";
      if (txt) return txt.slice(0, 48);
      const tid = (row.getAttribute?.("data-testid") || "").trim().toLowerCase();
      return tid || `section-${idx}`;
    },

    _getHomeConfig() {
      const CD = this._CD;
      const customized = CD.getSetting("visuals:homeCustomized", false) === true;
      const pinned = new Set(CD.getSetting("visuals:homePinned", []) || []);
      if (!customized && CD.getSetting("visuals:flowFirst", true) !== false) pinned.add("flow");
      const order = Array.isArray(CD.getSetting("visuals:homeOrder", [])) ? [...CD.getSetting("visuals:homeOrder", [])] : [];
      return { pinned, order };
    },

    _saveHomeConfig(order, pinnedSet) {
      const CD = this._CD;
      CD.setSetting("visuals:homeCustomized", true);
      CD.setSetting("visuals:homeOrder", order);
      CD.setSetting("visuals:homePinned", [...pinnedSet]);
      this._markFlowFirst();
    },

    _sortHomeKeys(keys, pinned, order) {
      const pos = new Map(order.map((k, i) => [k, i]));
      const nat = new Map(keys.map((k, i) => [k, i]));
      return [...keys].sort((a, b) => {
        const pa = pinned.has(a) ? 0 : 1;
        const pb = pinned.has(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const oa = pos.has(a) ? pos.get(a) : 10000 + nat.get(a);
        const ob = pos.has(b) ? pos.get(b) : 10000 + nat.get(b);
        return oa - ob;
      });
    },

    _mountHomeControls(row, key, pinnedSet, sortedKeys) {
      const allowEdit = this._CD?.getSetting("visuals:homeLayout", true) !== false;
      const existing = row.querySelector(":scope > .cd-home-ctrl");
      if (!allowEdit) {
        existing?.remove();
        return;
      }

      const isPinned = pinnedSet.has(key);
      row.toggleAttribute?.("data-cd-home-pinned", isPinned);
      if (!row.toggleAttribute) {
        if (isPinned) row.setAttribute("data-cd-home-pinned", "1");
        else row.removeAttribute("data-cd-home-pinned");
      }

      let ctrl = existing;
      if (!ctrl) {
        ctrl = document.createElement("div");
        ctrl.className = "cd-home-ctrl";
        ctrl.innerHTML = `
          <span class="cd-home-drag" draggable="true" title="Перетащить блок" aria-label="Перетащить блок">⋮⋮</span>
          <button type="button" class="cd-home-btn cd-home-pin" title="Закрепить сверху" aria-label="Закрепить">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
          </button>
          <button type="button" class="cd-home-btn cd-home-up" title="Выше" aria-label="Выше">↑</button>
          <button type="button" class="cd-home-btn cd-home-down" title="Ниже" aria-label="Ниже">↓</button>
        `;
        const dragEl = ctrl.querySelector(".cd-home-drag");
        dragEl.addEventListener("dragstart", (e) => {
          const k = row.getAttribute("data-cd-home-row");
          this._dragKey = k;
          row.classList.add("cd-home-dragging");
          try {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", k);
          } catch {}
        });
        dragEl.addEventListener("dragend", () => {
          this._dragKey = null;
          document.querySelectorAll(".cd-home-dragging, .cd-home-drop-target").forEach((el) => {
            el.classList.remove("cd-home-dragging", "cd-home-drop-target");
          });
        });

        ctrl.querySelector(".cd-home-pin").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const k = row.getAttribute("data-cd-home-row");
          const cfg = this._getHomeConfig();
          const curKeys = [...(row.parentElement?.children || [])]
            .map((c) => c.getAttribute?.("data-cd-home-row"))
            .filter(Boolean);
          const ordered = this._sortHomeKeys(curKeys, cfg.pinned, cfg.order);
          if (cfg.pinned.has(k)) cfg.pinned.delete(k);
          else cfg.pinned.add(k);
          this._saveHomeConfig(ordered, cfg.pinned);
        });

        const moveBy = (delta) => {
          const k = row.getAttribute("data-cd-home-row");
          const cfg = this._getHomeConfig();
          const curKeys = [...(row.parentElement?.children || [])]
            .map((c) => c.getAttribute?.("data-cd-home-row"))
            .filter(Boolean);
          const ordered = this._sortHomeKeys(curKeys, cfg.pinned, cfg.order);
          const i = ordered.indexOf(k);
          const j = i + delta;
          if (i < 0 || j < 0 || j >= ordered.length) return;
          // If crossing between pinned and unpinned boundary, match target's pin state
          if (cfg.pinned.has(ordered[j])) cfg.pinned.add(k);
          else cfg.pinned.delete(k);
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
          this._saveHomeConfig(ordered, cfg.pinned);
        };

        ctrl.querySelector(".cd-home-up").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          moveBy(-1);
        });
        ctrl.querySelector(".cd-home-down").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          moveBy(1);
        });

        row.appendChild(ctrl);
      }

      if (!row._cdHomeDndBound) {
        row._cdHomeDndBound = true;
        row.addEventListener("dragover", (e) => {
          if (!this._dragKey) return;
          const targetKey = row.getAttribute("data-cd-home-row");
          if (!targetKey || targetKey === this._dragKey) return;
          e.preventDefault();
          row.classList.add("cd-home-drop-target");
        });
        row.addEventListener("dragleave", () => {
          row.classList.remove("cd-home-drop-target");
        });
        row.addEventListener("drop", (e) => {
          row.classList.remove("cd-home-drop-target");
          const srcKey = this._dragKey;
          const targetKey = row.getAttribute("data-cd-home-row");
          if (!srcKey || !targetKey || srcKey === targetKey) return;
          e.preventDefault();
          const cfg = this._getHomeConfig();
          const curKeys = [...(row.parentElement?.children || [])]
            .map((c) => c.getAttribute?.("data-cd-home-row"))
            .filter(Boolean);
          const ordered = this._sortHomeKeys(curKeys, cfg.pinned, cfg.order);
          const from = ordered.indexOf(srcKey);
          const to = ordered.indexOf(targetKey);
          if (from < 0 || to < 0) return;
          if (cfg.pinned.has(targetKey)) cfg.pinned.add(srcKey);
          else cfg.pinned.delete(srcKey);
          ordered.splice(from, 1);
          ordered.splice(to, 0, srcKey);
          this._saveHomeConfig(ordered, cfg.pinned);
        });
      }

      const pinBtn = ctrl.querySelector(".cd-home-pin");
      if (pinBtn) {
        pinBtn.classList.toggle("active", isPinned);
        pinBtn.title = isPinned ? "Открепить" : "Закрепить сверху";
      }
      const idx = sortedKeys.indexOf(key);
      const upBtn = ctrl.querySelector(".cd-home-up");
      const downBtn = ctrl.querySelector(".cd-home-down");
      if (upBtn) upBtn.disabled = idx <= 0;
      if (downBtn) downBtn.disabled = idx < 0 || idx >= sortedKeys.length - 1;
    },

    _markFlowFirst() {
      const flowFirst = this._CD?.getSetting("visuals:flowFirst", true) !== false;
      const homeLayout = this._CD?.getSetting("visuals:homeLayout", true) !== false;
      if (!flowFirst && !homeLayout) return;
      if (!this._isHomeRoute()) {
        this._clearFlowMarks();
        return;
      }
      const root = document.querySelector?.("#page_content, main") || document;
      const headings = root.querySelectorAll('h1, h2, h3, h4, [role="heading"], [data-testid*="flow" i]');
      let anchorHeading = null;
      for (const h of headings) {
        if (h.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const txt = (h.textContent || "").replace(/\s+/g, " ").trim();
        const tid = (h.getAttribute?.("data-testid") || "").toLowerCase();
        if (/^flow(\b|:|\s|—|-|$)/i.test(txt) || tid.includes("flow_section") || tid === "flow") {
          anchorHeading = h;
          break;
        }
        if (!anchorHeading && txt.length >= 2) anchorHeading = h;
      }
      if (!anchorHeading) return;
      // Walk up past any single-child React wrappers until we hit the multi-section Home rows container
      let cur = anchorHeading.closest("section") || anchorHeading.parentElement;
      let list = null;
      while (cur && cur.parentElement && cur.parentElement !== document.body && cur.parentElement !== document.documentElement) {
        const p = cur.parentElement;
        if (p.children.length >= 2) {
          const sibs = [...p.children].filter((c) => {
            const r = c.getBoundingClientRect();
            return r.height > 120 && r.width > 360;
          });
          if (sibs.length >= 2 && cur.getBoundingClientRect().width > 360) {
            list = p;
            break;
          }
        }
        cur = p;
      }
      if (!list) return;
      const rows = [...list.children].filter((c) => {
        const r = c.getBoundingClientRect();
        if (r.width <= 360 || r.height <= 60) return false;
        if (typeof getComputedStyle === "function" && getComputedStyle(c).position === "absolute") return false;
        return true;
      });
      if (rows.length < 2) return;

      list.setAttribute("data-cd-home-rows", "1");
      const { pinned, order } = this._getHomeConfig();
      const used = new Set();
      const entries = rows.map((row, idx) => {
        let key = this._sectionKey(row, idx);
        if (used.has(key)) key = `${key}#${idx}`;
        used.add(key);
        return { row, key };
      });
      const sortedKeys = this._sortHomeKeys(entries.map((e) => e.key), pinned, order);
      const rankOf = new Map(sortedKeys.map((k, i) => [k, i]));

      for (const { row, key } of entries) {
        row.setAttribute("data-cd-home-row", key);
        const rank = rankOf.get(key) ?? 0;
        if (row.style.order !== String(rank)) row.style.order = String(rank);
        this._mountHomeControls(row, key, pinned, sortedKeys);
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
          }
          [data-cd-home-row] {
            position: relative !important;
          }
          .cd-home-ctrl {
            position: absolute;
            top: 8px;
            right: 12px;
            z-index: 20;
            display: inline-flex;
            align-items: center;
            gap: 2px;
            padding: 3px 5px;
            border-radius: 999px;
            background: rgba(20, 20, 24, 0.82);
            border: 1px solid rgba(255, 255, 255, 0.12);
            backdrop-filter: blur(8px);
            color: #ededed;
            opacity: 0;
            pointer-events: none;
            transition: opacity 160ms ease, border-color 160ms ease;
          }
          [data-cd-home-row]:hover > .cd-home-ctrl,
          [data-cd-home-row]:focus-within > .cd-home-ctrl,
          [data-cd-home-pinned] > .cd-home-ctrl {
            opacity: 0.92;
            pointer-events: auto;
          }
          [data-cd-home-pinned]:not(:hover) > .cd-home-ctrl {
            opacity: 0.45;
          }
          .cd-home-drag {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            font-size: 12px;
            letter-spacing: -1px;
            opacity: 0.72;
            cursor: grab;
            user-select: none;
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
          .cd-home-dragging { opacity: 0.55 !important; }
          .cd-home-drop-target {
            outline: 2px dashed #a238ff !important;
            outline-offset: -2px !important;
            border-radius: 12px !important;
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
          label: "Перетаскивание и закрепление блоков на Главной",
          hint: "При наведении на блок Главной появляются кнопки закрепления (📌), стрелки ↑↓ и перетаскивание (⋮⋮)",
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

      const resetHomeRow = document.createElement("div");
      resetHomeRow.className = "cd-row";
      resetHomeRow.style.marginTop = "12px";
      resetHomeRow.innerHTML = `<span class="cd-muted">Порядок и закрепления блоков Главной сохраняются локально</span><button type="button" class="cd-btn secondary" id="cd-home-reset">Сбросить порядок Главной</button>`;
      resetHomeRow.querySelector("#cd-home-reset").addEventListener("click", () => {
        CD.setSetting("visuals:homeCustomized", false);
        CD.setSetting("visuals:homeOrder", []);
        CD.setSetting("visuals:homePinned", []);
        this._clearFlowMarks();
        this._applyStyles();
        CD.toast("Порядок блоков на Главной сброшен");
      });
      themeCard.appendChild(resetHomeRow);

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
