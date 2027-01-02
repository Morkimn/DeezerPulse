  /* ---------- Flow Tab: Native Flow + Flow+ Hub ---------- */
  window.CleanDeezer.register({
    id: "flow",
    title: "Вкладка Flow и Flow+",
    description: "Отдельная вкладка Flow в левом меню с аудио-визуализатором, переключением на Flow+ и окном тонкой настройки.",
    defaultEnabled: true,

    _isOpen: false,
    _navItem: null,
    _pageEl: null,
    _hostEl: null,
    _domOff: null,
    _stateOff: null,
    _trackOff: null,
    _playOff: null,
    _mixOff: null,
    _busyOff: null,
    _filterOff: null,
    _playlistSavingOff: null,
    _playlistSavedOff: null,
    _onPopState: null,
    _onDocClick: null,
    _bootTimers: null,
    _autoOpened: false,
    _optimisticState: null,

    setup(CD) {
      this._CD = CD;
      this._autoOpened = false;
      this._injectStyles();

      this._domOff = CD.on("dom:layout", () => this._ensureSidebarItem());
      this._stateOff = CD.every(1000, () => {
        this._ensureSidebarItem();
        if (this._isOpen) {
          this._syncDynamicUi();
          if (!this._artistsLoaded && !this._lowerJob && Date.now() >= this._retryAt) this._renderLowerBlocks();
        }
      }, true);
      this._trackOff = CD.on("player:track", () => {
        if (this._isOpen) {
          this._optimisticState = null;
          this._syncDynamicUi();
          this._renderQueue();
          this._refreshLowerBlocks();
        }
      });
      this._playOff = CD.on("player:playing", () => {
        if (this._isOpen) this._syncDynamicUi();
      });
      this._mixOff = CD.on("reco:mix-updated", () => {
        if (this._isOpen) this._renderQueue();
      });
      this._busyOff = CD.on("reco:busy", () => {
        if (this._isOpen) this._syncDynamicUi();
      });
      this._filterOff = CD.on("reco:filters-changed", () => {
        if (this._isOpen) this._syncDynamicUi();
      });
      this._syncOff = CD.on("reco:history-synced", () => {
        if (this._isOpen) {
          this._refreshLowerBlocks();
        }
      });
      this._playlistSavingOff = CD.on("reco:playlist-saving", () => {
        if (this._isOpen) {
          this._syncDynamicUi();
          this._renderQueue();
        }
      });
      this._playlistSavedOff = CD.on("reco:playlist-saved", () => {
        if (this._isOpen) {
          this._syncDynamicUi();
          this._renderQueue();
        }
      });

      this._onPopState = () => {
        if (this._isOpen) this.close();
      };
      window.addEventListener?.("popstate", this._onPopState);

      this._onDocClick = (e) => {
        if (!this._isOpen) return;
        const link = e.target?.closest?.("a[href]");
        if (!link || link.id === "cd-sidebar-flow-link" || link.closest("#cd-sidebar-flow-item, #cd-flow-page, #cd-panel-backdrop")) return;
        const r = link.getBoundingClientRect?.();
        const inSidebar = Boolean(link.closest('#page_sidebar, nav, aside, [data-testid="sidebar"]')) || (r && r.left >= 0 && r.left <= 260);
        if (inSidebar) this.close();
      };
      document.addEventListener?.("click", this._onDocClick, true);

      this._ensureSidebarItem();
      this._bootTimers = [
        setTimeout(() => {
          this._ensureSidebarItem();
          this._tryAutoOpen();
        }, 350),
        setTimeout(() => {
          this._ensureSidebarItem();
          this._tryAutoOpen();
        }, 1200)
      ];
    },

    teardown(CD) {
      this._nativeRequest = null;
      this._stopVisualizer?.();
      this._closeCustomize?.(false);
      this.close();
      (this._bootTimers || []).forEach((t) => clearTimeout(t));
      this._bootTimers = null;
      this._domOff?.();
      this._stateOff?.();
      this._trackOff?.();
      this._playOff?.();
      this._mixOff?.();
      this._busyOff?.();
      this._filterOff?.();
      this._syncOff?.();
      this._playlistSavingOff?.();
      this._playlistSavedOff?.();
      if (this._onPopState) window.removeEventListener?.("popstate", this._onPopState);
      if (this._onDocClick) document.removeEventListener?.("click", this._onDocClick, true);
      this._domOff = this._stateOff = this._trackOff = this._playOff = this._mixOff = this._busyOff = this._filterOff = this._syncOff = null;
      this._optimisticState = null;
      this._playlistSavingOff = this._playlistSavedOff = null;
      this._onPopState = this._onDocClick = null;
      this._sbResizeObs?.disconnect?.();
      this._sbResizeObs = null;
      document.querySelectorAll?.('[data-cd-flow-nav-list="1"]').forEach((el) => el.removeAttribute("data-cd-flow-nav-list"));
      this._navItem?.remove();
      this._navItem = null;
      this._sampleNavLink = null;
      this._navMetricsSig = "";
      CD.removeStyle("flow");
    },

    getMode() {
      return this._CD?.getSetting("flow:mode", "flow") === "flow_plus" ? "flow_plus" : "flow";
    },

    setMode(mode) {
      const clean = mode === "flow_plus" ? "flow_plus" : "flow";
      const prev = this.getMode();
      this._CD?.setSetting("flow:mode", clean);
      if (prev !== clean) {
        this._optimisticState = null;
        this._pulseVisualizer?.();
        const hero = this._pageEl?.querySelector?.("#cd-flow-hero");
        if (hero?.classList) {
          hero.classList.remove("cd-flow-switching");
          void hero.offsetWidth;
          hero.classList.add("cd-flow-switching");
        }
      }
      this._syncDynamicUi();
    },

    getNativeFlowFilters() {
      const raw = this._CD?.getSetting("flow:nativeFilters", null);
      return {
        mood: raw?.mood || null,
        genre: raw?.genre ? String(raw.genre) : null
      };
    },

    setNativeFlowFilters(next) {
      const clean = {
        mood: next?.mood || null,
        genre: next?.genre ? String(next.genre) : null
      };
      this._CD?.setSetting("flow:nativeFilters", clean);
      this._syncDynamicUi();
      return clean;
    },

    _isHomeUrl() {
      const p = String(window.location?.pathname || "/");
      return /^\/([a-z]{2}\/)?$/i.test(p);
    },

    _tryAutoOpen() {
      if (!this.active || this._autoOpened || this._isOpen) return;
      if (this._CD?.getSetting("flow:openOnStart", true) === false) return;
      if (!this._isHomeUrl()) return;
      const host = this._findContentHost();
      if (!host) return;
      this._autoOpened = true;
      this.open();
    },

    _findContentHost() {
      const direct = document.querySelector?.("#page_content") ||
        [...(document.querySelectorAll?.('main, [role="main"]') || [])]
          .find(el => !el.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player"));
      if (direct) return direct;
      // Fallback: find the primary scrollable content pane to the right of the sidebar
      const cands = document.querySelectorAll?.("section, div");
      if (!cands) return null;
      for (const el of cands) {
        if (el.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player")) continue;
        const r = el.getBoundingClientRect?.();
        if (r && r.left >= 160 && r.width >= 420 && r.height >= 360 && r.top <= 120) {
          return el;
        }
      }
      return null;
    },

    _findSidebarList() {
      const tryInContainer = (root) => {
        if (!root) return null;
        const homeLink = root.querySelector(
          'a[href="/"], a[href="/ru/"], a[href="/en/"], a[href="/fr/"], a[href*="/channels/explore"]'
        );
        if (homeLink) {
          const ul = homeLink.closest("ul");
          if (ul) return { list: ul, refItem: homeLink.closest("li"), sampleLink: homeLink };
          const parent = homeLink.parentElement;
          if (parent) return { list: parent, refItem: homeLink, sampleLink: homeLink };
        }
        const ul = root.querySelector("ul");
        if (ul) return { list: ul, refItem: ul.firstElementChild, sampleLink: ul.querySelector("a") };
        return null;
      };

      const sidebar = document.querySelector?.('#page_sidebar, [data-testid="sidebar"], aside, nav');
      const direct = tryInContainer(sidebar);
      if (direct) return direct;

      // Geometry-based fallback (same approach as menu-hide.js for React/Chakra sidebar)
      const links = document.querySelectorAll?.("a[href]") || [];
      for (const a of links) {
        if (a.closest("#cd-panel-backdrop, #cd-lyrics-overlay, #page_player, #cd-sidebar-flow-item")) continue;
        const r = a.getBoundingClientRect?.();
        if (!r || r.width <= 0 || r.height <= 0 || r.left < 0 || r.left > 230 || r.right > 320 || r.top < 24 || r.top > 450) continue;
        const href = (a.getAttribute("href") || "").toLowerCase();
        const txt = (a.textContent || "").trim().toLowerCase();
        const isPrimaryNav =
          /^\/([a-z]{2}\/?)?$/.test(href) ||
          href.includes("/channels/explore") ||
          txt === "главная" ||
          txt === "home" ||
          txt.includes("исследуйте") ||
          txt.includes("explore");
        if (!isPrimaryNav) continue;
        const ul = a.closest("ul");
        if (ul) return { list: ul, refItem: a.closest("li"), sampleLink: a };
        if (a.parentElement) return { list: a.parentElement, refItem: a, sampleLink: a };
      }
      return null;
    },

    _syncSidebarMetrics(collapsed = false) {
      const wrap = this._navItem;
      if (!wrap || !wrap.isConnected || !wrap.style?.setProperty || collapsed) return;
      let sample = this._sampleNavLink;
      if (!sample || !sample.isConnected || !sample.getBoundingClientRect?.().width) {
        const list = wrap.parentElement;
        sample = [...(list?.querySelectorAll?.("a[href]") || [])]
          .find((a) => !a.closest?.("#cd-sidebar-flow-item") && a.getBoundingClientRect?.().width > 0) ||
          this._findSidebarList()?.sampleLink || null;
        this._sampleNavLink = sample;
      }
      if (!sample?.getBoundingClientRect || !wrap.getBoundingClientRect) return;

      const wrapRect = wrap.getBoundingClientRect();
      const sampleRect = sample.getBoundingClientRect();
      if (!wrapRect?.width || !sampleRect?.width || !sampleRect?.height) return;

      const getStyle = typeof window.getComputedStyle === "function" ? window.getComputedStyle : null;
      const linkStyle = getStyle?.(sample);
      const refItem = sample.closest?.("li") || (sample.parentElement === wrap.parentElement ? sample : sample.parentElement);
      const refStyle = refItem && refItem !== wrap.parentElement ? getStyle?.(refItem) : null;

      const svg = sample.querySelector?.("svg");
      const svgRect = svg?.getBoundingClientRect?.();
      const hasSvg = Boolean(svgRect && svgRect.width >= 12 && svgRect.width <= 36 && svgRect.height >= 12 && svgRect.height <= 36);

      const findTextNode = (node) => {
        for (const child of node?.childNodes || []) {
          if (child.nodeType === 3 && child.nodeValue?.trim()) return child;
          if (child.nodeType === 1 && String(child.tagName || "").toLowerCase() !== "svg") {
            const found = findTextNode(child);
            if (found) return found;
          }
        }
        return null;
      };

      const textNode = findTextNode(sample);
      const labelEl = textNode?.parentElement && textNode.parentElement !== sample ? textNode.parentElement : null;
      let labelLeft = NaN;
      if (textNode && typeof document.createRange === "function") {
        try {
          const range = document.createRange();
          const raw = textNode.nodeValue || "";
          const start = raw.search(/\S/);
          range.setStart(textNode, Math.max(0, start));
          range.setEnd(textNode, raw.length);
          const tr = range.getBoundingClientRect?.();
          if (tr && tr.width > 0) labelLeft = tr.left;
        } catch {}
      }
      if (!Number.isFinite(labelLeft) && labelEl?.getBoundingClientRect) {
        const lr = labelEl.getBoundingClientRect();
        if (lr && lr.width > 0) labelLeft = lr.left;
      }

      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const px = (v) => `${Math.round(v * 100) / 100}px`;

      const ml = clamp(sampleRect.left - wrapRect.left, -24, 48);
      const rawMr = wrapRect.right - sampleRect.right;
      const mr = rawMr >= -24 && rawMr <= 48 ? rawMr : 0;
      const height = clamp(sampleRect.height, 28, 64);

      const padLeft = hasSvg
        ? clamp(svgRect.left - sampleRect.left, 0, 48)
        : clamp(parseFloat(linkStyle?.paddingLeft) || 12, 0, 48);
      const parsedRight = parseFloat(linkStyle?.paddingRight);
      const padRight = Number.isFinite(parsedRight) ? clamp(parsedRight, 0, 48) : padLeft;
      const iconW = hasSvg ? svgRect.width : 20;
      const iconH = hasSvg ? svgRect.height : 20;

      let gap = NaN;
      if (hasSvg && Number.isFinite(labelLeft)) {
        gap = clamp(labelLeft - svgRect.right, 2, 32);
      } else {
        const cssGap = parseFloat(linkStyle?.columnGap || linkStyle?.gap);
        if (Number.isFinite(cssGap) && cssGap >= 0) gap = clamp(cssGap, 2, 32);
      }

      const labelStyle = getStyle?.(labelEl || sample);
      const vars = {
        "--cd-nav-ml": px(ml),
        "--cd-nav-mr": px(mr),
        "--cd-nav-h": px(height),
        "--cd-nav-pl": px(padLeft),
        "--cd-nav-pr": px(padRight),
        "--cd-nav-icon-w": px(iconW),
        "--cd-nav-icon-h": px(iconH)
      };
      if (Number.isFinite(gap)) vars["--cd-nav-gap"] = px(gap);
      if (linkStyle?.borderRadius && linkStyle.borderRadius !== "0px") vars["--cd-nav-radius"] = linkStyle.borderRadius;
      if (labelStyle?.fontFamily) vars["--cd-nav-ff"] = labelStyle.fontFamily;
      if (labelStyle?.fontSize) vars["--cd-nav-fs"] = labelStyle.fontSize;
      if (labelStyle?.fontWeight) vars["--cd-nav-fw"] = labelStyle.fontWeight;
      if (labelStyle?.letterSpacing && labelStyle.letterSpacing !== "normal") vars["--cd-nav-ls"] = labelStyle.letterSpacing;
      if (refStyle?.marginTop) vars["--cd-nav-mt"] = refStyle.marginTop;
      if (refStyle?.marginBottom) vars["--cd-nav-mb"] = refStyle.marginBottom;

      const sig = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
      if (sig === this._navMetricsSig) return;
      this._navMetricsSig = sig;
      for (const [k, v] of Object.entries(vars)) {
        wrap.style.setProperty(k, v);
      }
    },

    _syncSidebarCollapsed() {
      if (!this._navItem || !this._navItem.isConnected) return;
      const box = this._navItem.parentElement || this._navItem;
      const w = box.getBoundingClientRect?.().width || 0;
      const collapsed = w > 0 && w < 120;
      this._navItem.classList.toggle("cd-flow-nav-collapsed", collapsed);
      this._syncSidebarMetrics(collapsed);
    },

    _ensureSidebarItem() {
      if (!this.active) return;
      if (this._navItem && this._navItem.isConnected) {
        this._navItem.classList.toggle("cd-flow-nav-active", this._isOpen);
        this._syncSidebarCollapsed();
        return;
      }
      const found = this._findSidebarList();
      if (!found?.list) return;

      const isUl = found.list.tagName === "UL";
      const wrap = document.createElement(isUl ? "li" : "div");
      wrap.id = "cd-sidebar-flow-item";
      wrap.className = "cd-flow-nav-item" + (this._isOpen ? " cd-flow-nav-active" : "");
      wrap.innerHTML = `
        <a href="#cd-flow" id="cd-sidebar-flow-link" class="cd-flow-nav-link" role="button" aria-label="Flow" title="Flow">
          <span class="cd-flow-nav-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12c2.2-4.2 4.4-4.2 6.6 0s4.4 4.2 6.6 0 4.4-4.2 6.6 0"></path>
              <circle cx="12" cy="5.2" r="1.4" fill="currentColor" stroke="none"></circle>
              <circle cx="12" cy="18.8" r="1.4" fill="currentColor" stroke="none"></circle>
            </svg>
          </span>
          <span class="cd-flow-nav-label">Flow</span>
        </a>
      `;
      wrap.querySelector("#cd-sidebar-flow-link").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this._isOpen) return;
        this.open();
      });

      if (found.refItem && found.refItem.parentElement === found.list) {
        found.list.insertBefore(wrap, found.refItem);
      } else {
        found.list.prepend(wrap);
      }
      this._navItem = wrap;
      this._sampleNavLink = found.sampleLink || null;
      this._navMetricsSig = "";
      if (found.list) found.list.setAttribute("data-cd-flow-nav-list", "1");
      this._syncSidebarCollapsed();

      if (typeof ResizeObserver === "function") {
        this._sbResizeObs?.disconnect?.();
        this._sbResizeObs = new ResizeObserver(() => this._syncSidebarCollapsed());
        this._sbResizeObs.observe(found.list);
      }
    },

    open() {
      if (!this.active) return;
      const host = this._findContentHost();
      if (!host) return;
      this._hostEl = host;
      this._isOpen = true;
      host.classList.add("cd-flow-host-active");
      document.body?.classList.add("cd-flow-open");
      this._CD.syncTheme?.();

      if (!this._pageEl || !this._pageEl.isConnected) {
        const page = document.createElement("div");
        page.id = "cd-flow-page";
        page.className = "cd-flow-page";
        host.appendChild(page);
        this._pageEl = page;
        this._buildPage(page);
      }
      this._pageEl.style.display = "block";
      this._navItem?.classList.add("cd-flow-nav-active");
      this._syncDynamicUi();
      this._renderQueue();
      this._renderLowerBlocks();
      this._CD.modules.get("reco")?.syncCloudHistory?.().catch?.(() => {});
      this._startVisualizer?.();
    },

    close() {
      this._isOpen = false;
      this._artistsBusy = false;
      this._artistsLoaded = false;
      this._lowerJob = null;
      this._retryAt = this._retryDelay = 0;
      this._stopVisualizer?.();
      this._closeCustomize?.();
      document.body?.classList.remove("cd-flow-open");
      if (this._hostEl) {
        this._hostEl.classList.remove("cd-flow-host-active");
      }
      if (this._pageEl) {
        this._pageEl.remove();
        this._pageEl = null;
      }
      this._navItem?.classList.remove("cd-flow-nav-active");
    },

    _resolveCfgButtonState() {
      const mode = this.getMode();
      const labels = this._getFilterLabelMap?.() || {};
      if (mode === "flow") {
        const nf = this.getNativeFlowFilters();
        const parts = [];
        if (nf.mood && labels.nativeMood?.[nf.mood]) parts.push(labels.nativeMood[nf.mood]);
        if (nf.genre && labels.nativeGenre?.[nf.genre]) parts.push(labels.nativeGenre[nf.genre]);
        return {
          active: parts.length > 0,
          label: parts[0] || "Настроить",
          extraParts: parts.slice(1)
        };
      }
      const reco = this._CD?.modules?.get("reco");
      const f = reco?.getFlowFilters?.() || {};
      const ordered = [];
      for (const k of ["activity", "character", "mood", "language"]) {
        if (f[k] && labels[k]?.[f[k]]) ordered.push(labels[k][f[k]]);
      }
      const seedName = (reco?._flowPlusActive && reco._lastKind === "seed" && reco._lastMix?.seedArtist?.name)
        ? String(reco._lastMix.seedArtist.name).trim()
        : "";
      if (seedName) {
        return {
          active: true,
          label: seedName,
          extraParts: ordered
        };
      }
      if (ordered.length > 0) {
        return {
          active: true,
          label: ordered[0],
          extraParts: ordered.slice(1)
        };
      }
      if (this._shaken) {
        return {
          active: true,
          label: "Свежий поток",
          extraParts: []
        };
      }
      return {
        active: false,
        label: "Настроить",
        extraParts: []
      };
    },

    _clearHeroFilters() {
      const mode = this.getMode();
      const wasShaken = Boolean(this._shaken);
      this._shaken = false;
      if (mode === "flow") {
        const emptyNative = { mood: null, genre: null };
        this.setNativeFlowFilters(emptyNative);
        if (this._isNativeFlowPlaying()) {
          this._startNativeFlow(emptyNative, { silent: true });
        }
        this._syncDynamicUi();
        return;
      }
      const reco = this._CD?.modules?.get("reco");
      const empty = { activity: null, character: null, mood: null, language: null };
      const wasSeed = reco?._lastKind === "seed";
      reco?.setFlowFilters?.(empty);
      if (wasShaken) {
        reco?.adjustWave?.("reset_shake", { regenerate: false, silent: true });
      }
      if (reco?.active && (reco._flowPlusActive || wasShaken)) {
        this._CD?.modules?.get("audio")?.attachAnalyser?.();
        this._pulseVisualizer?.();
        if (wasSeed) {
          reco.generateMix?.("foryou", { filters: empty, silent: true });
        } else if (typeof reco.refreshActiveMix === "function") {
          reco.refreshActiveMix({ filters: empty, silent: true });
        } else {
          reco.generateMix?.(reco._lastKind || "foryou", {
            filters: empty,
            silent: true
          });
        }
        this._CD?.toast?.(wasShaken ? "Flow+: вернулись к обычной волне" : "Flow+: фильтры сброшены");
      }
      this._syncDynamicUi();
    },

    _formatActiveFilters() {
      const mode = this.getMode();
      const labels = this._getFilterLabelMap?.() || {};
      const parts = [];
      if (mode === "flow") {
        const nf = this.getNativeFlowFilters();
        if (nf.mood && labels.nativeMood?.[nf.mood]) parts.push(labels.nativeMood[nf.mood]);
        if (nf.genre && labels.nativeGenre?.[nf.genre]) parts.push(labels.nativeGenre[nf.genre]);
        return parts;
      }
      const reco = this._CD?.modules?.get("reco");
      const f = reco?.getFlowFilters?.() || {};
      for (const k of ["mood", "activity", "character", "language"]) {
        if (f[k] && labels[k]?.[f[k]]) parts.push(labels[k][f[k]]);
      }
      return parts;
    },

    _buildPage(page) {
      page.innerHTML = `
        <div class="cd-flow-wrap">
          <section class="cd-flow-hero" id="cd-flow-hero">
            <canvas class="cd-flow-canvas" id="cd-flow-canvas"></canvas>
            <div class="cd-flow-hero-top">
              <div class="cd-flow-seg-wrap">
                <div class="cd-flow-seg" id="cd-flow-seg" role="tablist" aria-label="Режим потока">
                  <span class="cd-flow-seg-pill" aria-hidden="true"></span>
                  <button type="button" class="cd-flow-seg-btn" data-mode="flow">Flow</button>
                  <button type="button" class="cd-flow-seg-btn" data-mode="flow_plus">Flow+</button>
                </div>
                <div class="cd-flow-help-wrap" tabindex="0" aria-label="Что такое Flow+?">
                  <span class="cd-flow-help-btn">?</span>
                  <div class="cd-flow-help-tip" role="tooltip">
                    <strong>Flow+</strong> автоматически обучается на ваших прослушиваниях, лайках и пропусках во Flow и собирает бесконечный персональный микс с тонкими фильтрами.
                  </div>
                </div>
              </div>
              <div class="cd-flow-hero-actions" id="cd-flow-hero-actions">
                <button type="button" class="cd-flow-icon-btn cd-flow-shake-btn" id="cd-flow-shake-btn" title="Встряхнуть Flow+: сменить направление и перемешать рекомендации">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="16 3 21 3 21 8"></polyline>
                    <line x1="4" y1="20" x2="21" y2="3"></line>
                    <polyline points="21 16 21 21 16 21"></polyline>
                    <line x1="15" y1="15" x2="21" y2="21"></line>
                    <line x1="4" y1="4" x2="9" y2="9"></line>
                  </svg>
                  <span>Встряхнуть</span>
                </button>
                <span class="cd-flow-actions-sep" aria-hidden="true"></span>
                <div class="cd-flow-pl-group" id="cd-flow-pl-group">
                  <button type="button" class="cd-flow-icon-btn cd-flow-pl-btn" id="cd-flow-hero-save-pl" title="Сохранить подборку Flow+ в приватный плейлист Deezer для телефона">
                    <span class="cd-flow-pl-ico-wrap" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="8" y1="6" x2="21" y2="6"></line>
                        <line x1="8" y1="12" x2="21" y2="12"></line>
                        <line x1="8" y1="18" x2="15" y2="18"></line>
                        <line x1="3" y1="6" x2="3.01" y2="6"></line>
                        <line x1="3" y1="12" x2="3.01" y2="12"></line>
                        <line x1="3" y1="18" x2="3.01" y2="18"></line>
                        <line x1="19" y1="15" x2="19" y2="21"></line>
                        <line x1="16" y1="18" x2="22" y2="18"></line>
                      </svg>
                      <span class="cd-flow-pl-dot"></span>
                    </span>
                    <span class="cd-flow-pl-lbl" id="cd-flow-hero-save-pl-lbl">В плейлист</span>
                  </button>
                  <button type="button" class="cd-flow-icon-btn cd-flow-pl-open" id="cd-flow-hero-open-pl" title="Открыть сохранённый плейлист Flow+ Mix в Deezer" aria-label="Открыть сохранённый плейлист">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                      <polyline points="15 3 21 3 21 9"></polyline>
                      <line x1="10" y1="14" x2="21" y2="3"></line>
                    </svg>
                  </button>
                </div>
              </div>
            </div>
            <div class="cd-flow-hero-center">
              <button type="button" class="cd-flow-play-cta" id="cd-flow-play-cta">
                <span class="cd-flow-play-icon" id="cd-flow-play-icon" data-state="play" aria-hidden="true">
                  <svg class="cd-flow-ico cd-flow-ico-play" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6.75 5.35a1.35 1.35 0 0 1 2.05-1.15l10.65 6.65a1.35 1.35 0 0 1 0 2.3L8.8 19.8a1.35 1.35 0 0 1-2.05-1.15V5.35z"/>
                  </svg>
                  <svg class="cd-flow-ico cd-flow-ico-pause" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="5.75" y="4.25" width="4.5" height="15.5" rx="1.5"/>
                    <rect x="13.75" y="4.25" width="4.5" height="15.5" rx="1.5"/>
                  </svg>
                  <span class="cd-flow-ico cd-flow-ico-busy"><i></i><i></i><i></i></span>
                </span>
                <span class="cd-flow-play-title" id="cd-flow-play-title">Flow<span class="cd-flow-plus-badge">+</span></span>
              </button>
              <div class="cd-flow-subtitle" id="cd-flow-subtitle"></div>
              <div class="cd-flow-cfg-wrap" id="cd-flow-cfg-wrap">
                <button type="button" class="cd-flow-cfg-btn" id="cd-flow-cfg-btn">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <line x1="4" y1="6" x2="20" y2="6"></line>
                    <line x1="4" y1="12" x2="16" y2="12"></line>
                    <line x1="4" y1="18" x2="12" y2="18"></line>
                  </svg>
                  <span id="cd-flow-cfg-label">Настроить</span>
                  <span class="cd-flow-cfg-dot" id="cd-flow-cfg-dot"></span>
                </button>
                <button type="button" class="cd-flow-cfg-clear" id="cd-flow-cfg-clear" title="Сбросить фильтры" aria-label="Сбросить фильтры" tabindex="-1">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            </div>
            <div class="cd-flow-busy-toast" id="cd-flow-busy-toast" role="status" aria-live="polite">
              <span class="cd-flow-busy-spin" aria-hidden="true"></span>
              <span>Собираем персональный поток…</span>
            </div>
          </section>

          <section class="cd-flow-section">
            <div class="cd-flow-pills-stage" id="cd-flow-pills-stage">
              <div class="cd-flow-pills cd-flow-pills-native" id="cd-flow-native-pills">
                <button type="button" class="cd-flow-pill" data-mood="motivation">Мотивация</button>
                <button type="button" class="cd-flow-pill" data-mood="party">Вечеринка</button>
                <button type="button" class="cd-flow-pill" data-mood="chill">Чилл</button>
                <button type="button" class="cd-flow-pill" data-mood="focus">Фокус</button>
              </div>
              <div class="cd-flow-pills cd-flow-pills-plus" id="cd-flow-quick-pills">
                <button type="button" class="cd-flow-pill" data-kind="foryou">Для тебя</button>
                <button type="button" class="cd-flow-pill" data-kind="discovery">Открытия</button>
                <button type="button" class="cd-flow-pill" data-kind="rediscover">Давно не слушал</button>
                <button type="button" class="cd-flow-pill" data-kind="seed">От текущего трека</button>
              </div>
            </div>
          </section>

          <section class="cd-flow-section" id="cd-flow-shortcuts"></section>
          <section class="cd-flow-section" id="cd-flow-history-drawer" style="display:none"></section>
          <section class="cd-flow-section" id="cd-flow-artists-wrap"></section>
          <section class="cd-flow-section" id="cd-flow-queue-wrap"></section>
        </div>
      `;

      page.querySelectorAll(".cd-flow-seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.setMode(btn.dataset.mode);
        });
      });

      page.querySelector("#cd-flow-play-cta").addEventListener("click", () => this._onHeroPlayClick());
      page.querySelector("#cd-flow-cfg-btn").addEventListener("click", () => this._openCustomize?.());
      page.querySelector("#cd-flow-cfg-clear")?.addEventListener("click", () => this._clearHeroFilters());
      page.querySelector("#cd-flow-shake-btn")?.addEventListener("click", (e) => {
        const reco = this._CD.modules.get("reco");
        if (!reco?.active) {
          this._CD.toast("Модуль Flow+ отключён");
          return;
        }
        const btn = e.currentTarget;
        btn?.classList?.remove("is-shaking");
        void btn?.offsetWidth;
        btn?.classList?.add("is-shaking");
        setTimeout(() => btn?.classList?.remove("is-shaking"), 450);
        this._shaken = true;
        this.setMode("flow_plus");
        this._CD.modules.get("audio")?.attachAnalyser?.();
        this._pulseVisualizer?.();
        this._syncDynamicUi();
        reco.adjustWave?.("shake");
      });
      page.querySelector("#cd-flow-hero-save-pl")?.addEventListener("click", (e) => {
        const reco = this._CD.modules.get("reco");
        if (!reco?.active) {
          this._CD.toast("Модуль Flow+ отключён");
          return;
        }
        reco.saveMixToPlaylist?.({ createNew: Boolean(e.shiftKey), generateIfEmpty: true });
      });
      page.querySelector("#cd-flow-hero-open-pl")?.addEventListener("click", () => {
        this._CD.modules.get("reco")?.openExportedPlaylist?.();
      });

      page.querySelectorAll("#cd-flow-native-pills button[data-mood]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cur = this.getNativeFlowFilters();
          const next = { mood: cur.mood === btn.dataset.mood ? null : btn.dataset.mood, genre: null };
          this.setNativeFlowFilters(next);
          this._CD.modules.get("audio")?.attachAnalyser?.();
          this._startNativeFlow(next);
        });
      });

      page.querySelectorAll("#cd-flow-quick-pills button[data-kind]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const reco = this._CD.modules.get("reco");
          if (!reco?.active) {
            this._CD.toast("Модуль Flow+ отключён");
            return;
          }
          this._shaken = false;
          this.setMode("flow_plus");
          this._CD.modules.get("audio")?.attachAnalyser?.();
          this._syncDynamicUi();
          reco.generateMix(btn.dataset.kind);
        });
      });
    },

    _syncDynamicUi() {
      const page = this._pageEl;
      if (!page) return;
      const CD = this._CD;
      const mode = this.getMode();
      const reco = CD.modules.get("reco");
      const st = CD.dz.state();
      const busy = Boolean(reco?._busy);
      const isPlayingActive =
        (mode === "flow" && this._isNativeFlowPlaying()) ||
        (mode === "flow_plus" && Boolean(reco?._flowPlusActive && st?.playing));

      const isPlus = mode === "flow_plus";
      page.querySelector("#cd-flow-hero")?.classList?.toggle("is-plus", isPlus);
      page.querySelector("#cd-flow-seg")?.classList?.toggle("is-plus", isPlus);
      page.querySelector("#cd-flow-pills-stage")?.classList?.toggle("is-plus", isPlus);
      page.querySelectorAll?.(".cd-flow-seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === mode);
      });
      const nf = this.getNativeFlowFilters();
      page.querySelectorAll?.("#cd-flow-native-pills button[data-mood]").forEach((b) => {
        b.classList.toggle("active", !isPlus && nf.mood === b.dataset.mood);
      });
      page.querySelectorAll?.("#cd-flow-quick-pills button[data-kind]").forEach((b) => {
        b.classList.toggle("active", isPlus && Boolean(reco?._flowPlusActive) && reco._lastKind === b.dataset.kind);
      });
      const activeSeedId = isPlus && reco?._flowPlusActive && reco._lastKind === "seed"
        ? String(reco._lastMix?.seedArtist?.id || "")
        : "";
      page.querySelectorAll?.("#cd-flow-artist-grid .cd-flow-artist-card").forEach((card) => {
        const cardAid = card.dataset?.artistId || card.getAttribute?.("data-artist-id") || "";
        const isCardActive = Boolean(activeSeedId && cardAid === activeSeedId);
        card.classList?.toggle("is-active", isCardActive);
        card.classList?.toggle("is-playing", isCardActive && isPlayingActive);
        const playBadge = card.querySelector?.(".cd-flow-artist-play");
        if (playBadge) playBadge.textContent = (isCardActive && isPlayingActive) ? "❚❚" : "▶";
      });

      const iconEl = page.querySelector("#cd-flow-play-icon");
      const subEl = page.querySelector("#cd-flow-subtitle");
      const cfgWrap = page.querySelector("#cd-flow-cfg-wrap");
      const cfgLabelEl = page.querySelector("#cd-flow-cfg-label");
      const cfgClearBtn = page.querySelector("#cd-flow-cfg-clear");
      const shakeBtn = page.querySelector("#cd-flow-shake-btn");
      const dotEl = page.querySelector("#cd-flow-cfg-dot");
      const plGroup = page.querySelector("#cd-flow-pl-group");
      const heroSaveBtn = page.querySelector("#cd-flow-hero-save-pl");
      const heroSaveLbl = page.querySelector("#cd-flow-hero-save-pl-lbl");
      const heroOpenBtn = page.querySelector("#cd-flow-hero-open-pl");

      if (iconEl) {
        const realState = busy ? "busy" : (isPlayingActive ? "pause" : "play");
        const opt = this._optimisticState;
        if (opt && (realState === opt.state || Date.now() >= opt.until || busy)) {
          this._optimisticState = null;
        }
        const nextState = this._optimisticState ? this._optimisticState.state : realState;
        if (iconEl.dataset.state !== nextState) iconEl.dataset.state = nextState;
      }
      if (heroSaveBtn) {
        const savingPl = Boolean(reco?._playlistSaveBusy);
        const savedPl = reco?.getExportedPlaylist?.() || null;
        heroSaveBtn.disabled = savingPl;
        plGroup?.classList?.toggle("has-saved", Boolean(savedPl));
        plGroup?.classList?.toggle("is-saving", savingPl);
        if (heroSaveLbl) {
          heroSaveLbl.textContent = savingPl ? "Сохраняем…" : (savedPl ? `В «${savedPl.title}»` : "В плейлист");
        }
        heroSaveBtn.title = savedPl
          ? `Обновить приватный плейлист «${savedPl.title}» для телефона (Shift+клик — создать новый)`
          : "Собрать и сохранить подборку Flow+ в приватный плейлист Deezer для телефона";
        if (heroOpenBtn) {
          heroOpenBtn.tabIndex = savedPl ? 0 : -1;
          if (savedPl) heroOpenBtn.title = `Открыть «${savedPl.title}» в Deezer`;
        }
      }

      const cfgState = this._resolveCfgButtonState();
      if (cfgWrap) cfgWrap.classList.toggle("is-active", cfgState.active);
      if (cfgLabelEl) cfgLabelEl.textContent = cfgState.label;
      if (cfgClearBtn) cfgClearBtn.tabIndex = cfgState.active ? 0 : -1;
      if (shakeBtn) {
        const compactShake = Boolean(isPlus && this._shaken);
        shakeBtn.classList.toggle("is-compact", compactShake);
        shakeBtn.title = compactShake
          ? "Встряхнуть Flow+ ещё раз"
          : "Встряхнуть Flow+: сменить направление и перемешать рекомендации";
      }
      if (dotEl) dotEl.classList.toggle("show", cfgState.extraParts.length > 0);
      page.querySelector("#cd-flow-busy-toast")?.classList?.toggle("show", busy);
      if (subEl) {
        if (cfgState.extraParts.length) {
          subEl.textContent = cfgState.extraParts.join(" · ");
          subEl.style.display = "";
        } else {
          subEl.textContent = "";
          subEl.style.display = "none";
        }
      }
    },

    _renderQueue() {
      const wrap = this._pageEl?.querySelector("#cd-flow-queue-wrap");
      if (!wrap) return;
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      const tracks = reco?._lastMix?.tracks || [];
      if (!tracks.length) {
        wrap.innerHTML = "";
        return;
      }
      const curId = CD.dz.state()?.song?.id || "";
      const saving = Boolean(reco?._playlistSaveBusy);
      const savedPl = reco?.getExportedPlaylist?.() || null;
      const saveLabel = saving ? "Сохраняем…" : (savedPl ? `↻ В «${savedPl.title}»` : "+ В плейлист");
      const saveTitle = savedPl
        ? `Обновить приватный плейлист «${savedPl.title}» для телефона (Shift+клик — создать новый)`
        : "Сохранить очередь Flow+ в приватный плейлист Deezer для телефона";
      wrap.innerHTML = `
        <div class="cd-flow-card">
          <div class="cd-flow-card-head" style="margin-bottom:10px">
            <span>Очередь Flow+ (${tracks.length})</span>
            <div class="cd-flow-card-actions">
              <button type="button" class="cd-flow-act-btn" id="cd-flow-save-playlist" title="${CD.esc(saveTitle)}" ${saving ? "disabled" : ""}>${CD.esc(saveLabel)}</button>
              ${savedPl ? `<button type="button" class="cd-flow-act-btn" id="cd-flow-open-playlist" title="Открыть плейлист «${CD.esc(savedPl.title)}» в Deezer">↗ Открыть</button>` : ""}
              <button type="button" class="cd-flow-act-btn" id="cd-flow-refresh-mix">↻ Обновить</button>
            </div>
          </div>
          <div class="cd-flow-queue-list" id="cd-flow-queue-list"></div>
        </div>
      `;
      wrap.querySelector("#cd-flow-save-playlist")?.addEventListener("click", (e) => {
        reco?.saveMixToPlaylist?.({ createNew: Boolean(e.shiftKey) });
      });
      wrap.querySelector("#cd-flow-open-playlist")?.addEventListener("click", () => {
        reco?.openExportedPlaylist?.();
      });
      wrap.querySelector("#cd-flow-refresh-mix")?.addEventListener("click", () => {
        this.setMode("flow_plus");
        if (typeof reco?.refreshActiveMix === "function") {
          reco.refreshActiveMix();
        } else {
          reco?.generateMix?.(reco._lastKind || "foryou", { seedArtist: reco._lastMix?.seedArtist });
        }
      });
      const list = wrap.querySelector("#cd-flow-queue-list");
      tracks.forEach((t, idx) => {
        const row = document.createElement("div");
        row.className = "cd-flow-q-row" + (t.id === curId ? " active" : "");
        const cover = t.cover ? CD.dz.coverUrl(t.cover, 56) : "";
        row.innerHTML = `
          <span class="cd-flow-q-num">${idx + 1}</span>
          ${cover ? `<img class="cd-flow-q-img" src="${CD.esc(cover)}" alt="">` : `<span class="cd-flow-q-img"></span>`}
          <div class="cd-flow-q-meta">
            <div class="cd-flow-q-title">${CD.esc(t.title)}</div>
            <div class="cd-flow-muted">${CD.esc(t.artist)}${t.reason ? " · " + CD.esc(t.reason) : ""}</div>
          </div>
          <button type="button" class="cd-flow-act-btn cd-flow-q-play">▶</button>
        `;
        row.querySelector(".cd-flow-q-play").addEventListener("click", () => {
          CD.dz.play(tracks.map((x) => x.id), idx);
        });
        list.appendChild(row);
        if (t.id === curId) list.scrollTop = Math.max(0, row.offsetTop - list.offsetTop - list.clientHeight / 3);
      });
    }
  });
