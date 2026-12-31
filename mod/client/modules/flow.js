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
    _mixOff: null,
    _busyOff: null,
    _filterOff: null,
    _onPopState: null,
    _onDocClick: null,
    _bootTimers: null,
    _autoOpened: false,

    setup(CD) {
      this._CD = CD;
      this._autoOpened = false;
      this._injectStyles();

      this._domOff = CD.on("dom:layout", () => this._ensureSidebarItem());
      this._stateOff = CD.every(1000, () => {
        this._ensureSidebarItem();
        if (this._isOpen) {
          this._syncDynamicUi();
          if (!this._artistsLoaded) this._renderLowerBlocks();
        }
      }, true);
      this._trackOff = CD.on("player:track", () => {
        if (this._isOpen) {
          this._artistsLoaded = false;
          this._syncDynamicUi();
          this._renderQueue();
          this._renderLowerBlocks();
        }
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
          this._artistsLoaded = false;
          this._renderLowerBlocks();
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
      this._closeCustomize?.();
      this.close();
      (this._bootTimers || []).forEach((t) => clearTimeout(t));
      this._bootTimers = null;
      this._domOff?.();
      this._stateOff?.();
      this._trackOff?.();
      this._mixOff?.();
      this._busyOff?.();
      this._filterOff?.();
      this._syncOff?.();
      if (this._onPopState) window.removeEventListener?.("popstate", this._onPopState);
      if (this._onDocClick) document.removeEventListener?.("click", this._onDocClick, true);
      this._domOff = this._stateOff = this._trackOff = this._mixOff = this._busyOff = this._filterOff = this._syncOff = null;
      this._onPopState = this._onDocClick = null;
      this._sbResizeObs?.disconnect?.();
      this._sbResizeObs = null;
      document.querySelectorAll?.('[data-cd-flow-nav-list="1"]').forEach((el) => el.removeAttribute("data-cd-flow-nav-list"));
      this._navItem?.remove();
      this._navItem = null;
      CD.removeStyle("flow");
    },

    getMode() {
      return this._CD?.getSetting("flow:mode", "flow") === "flow_plus" ? "flow_plus" : "flow";
    },

    setMode(mode) {
      const clean = mode === "flow_plus" ? "flow_plus" : "flow";
      this._CD?.setSetting("flow:mode", clean);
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

    _syncSidebarCollapsed() {
      if (!this._navItem || !this._navItem.isConnected) return;
      const box = this._navItem.parentElement || this._navItem;
      const w = box.getBoundingClientRect?.().width || 0;
      const collapsed = w > 0 && w < 120;
      this._navItem.classList.toggle("cd-flow-nav-collapsed", collapsed);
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

    _findUserId() {
      try {
        const fromState = window.__DZR_APP_STATE__?.USER?.USER_ID;
        if (fromState && /^\d+$/.test(String(fromState))) return String(fromState);
      } catch {}
      try {
        const fromPlayer = window.dzPlayer?.getUserId?.();
        if (fromPlayer && /^\d+$/.test(String(fromPlayer))) return String(fromPlayer);
      } catch {}
      const profLink = document.querySelector?.('#page_sidebar a[href*="/profile/"], nav a[href*="/profile/"]');
      const m = profLink?.getAttribute("href")?.match(/\/profile\/(\d+)/);
      return m ? m[1] : "";
    },

    _isNativeFlowCurrent(st = this._CD?.dz?.state?.()) {
      if (!st?.song?.id) return false;
      const reco = this._CD?.modules?.get("reco");
      if (reco?._flowPlusActive) return false;
      if (this._nativeTracks?.has(String(st.song.id)) &&
          this._nativePlayback === this._CD.dz.playbackRequest) return true;
      try {
        const ctx = window.dzPlayer?.getPlayerContext?.();
        const type = String(ctx?.TYPE || ctx?.type || "").toLowerCase();
        return type.includes("flow") || type.includes("user_flow");
      } catch {
        return false;
      }
    },

    _isNativeFlowPlaying() {
      const st = this._CD?.dz?.state?.();
      return Boolean(st?.playing && this._isNativeFlowCurrent(st));
    },

    async _startNativeFlow(explicitFilters = null) {
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      if (!explicitFilters && this._isNativeFlowCurrent()) {
        CD.dz.togglePlay();
        return true;
      }
      const request = this._nativeRequest = CD.dz.beginPlayback();
      const initialSong = CD.dz.state()?.song?.id;
      const current = () => request === this._nativeRequest && request === CD.dz.playbackRequest &&
        CD.dz.state()?.song?.id === initialSong;
      this._nativeTracks = null;
      if (reco) reco._flowPlusActive = false;

      const nf = explicitFilters || this.getNativeFlowFilters();
      const hasCustom = Boolean(nf.mood || nf.genre);

      // 1. If mood or genre is selected for native Flow, try matching Deezer Flow card in DOM first
      if (hasCustom) {
        const meta = nf.mood ? this._getNativeMoodMeta?.(nf.mood) : this._getNativeGenreMeta?.(nf.genre);
        const targetLabel = (meta?.label || "").toLowerCase();
        if (targetLabel) {
          const cards = document.querySelectorAll?.(
            '[data-testid*="flow" i] button, [data-cd-flow-row="1"] button, [data-testid*="mood" i]'
          ) || [];
          for (const btn of cards) {
            if (btn.closest("#cd-flow-page")) continue;
            const hay = `${btn.textContent || ""} ${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""}`.toLowerCase();
            if (hay.includes(targetLabel)) {
              btn.click();
              CD.toast(`Flow: ${meta.label}`);
              return true;
            }
          }
        }

        // Fallback via Deezer public API (genre radio or mood playlist tracks)
        try {
          let ids = [];
          if (nf.genre) {
            const artists = await CD.net.json(`https://api.deezer.com/genre/${encodeURIComponent(nf.genre)}/artists?limit=8`).catch(() => null);
            const list = (artists?.data || []).slice(0, 4);
            const batches = await Promise.all(
              list.map((a) => CD.net.json(`https://api.deezer.com/artist/${a.id}/top?limit=8`).catch(() => null))
            );
            const pool = batches.flatMap((b) => b?.data || []).map((t) => String(t.id));
            ids = [...new Set(pool)].sort(() => Math.random() - 0.5).slice(0, 30);
          } else if (nf.mood && meta?.query) {
            const found = await CD.net.json(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(meta.query)}&limit=4`).catch(() => null);
            const pls = (found?.data || []).slice(0, 2);
            const batches = await Promise.all(
              pls.map((pl) => CD.net.json(`https://api.deezer.com/playlist/${pl.id}/tracks?limit=20`).catch(() => null))
            );
            const pool = batches.flatMap((b) => b?.data || []).map((t) => String(t.id));
            ids = [...new Set(pool)].sort(() => Math.random() - 0.5).slice(0, 30);
          }
          if (!current()) return false;
          if (ids.length && CD.dz.play(ids, 0)) {
            this._nativeTracks = new Set(ids);
            this._nativePlayback = CD.dz.playbackRequest;
            CD.toast(`Flow: ${meta?.label || "поток запущен"}`);
            return true;
          }
        } catch (err) {
          CD.log("flow native mood/genre error:", err);
        }
      }

      if (!current()) return false;
      // 2. Try clicking native Flow play button if rendered in hidden home DOM
      const nativeBtn = document.querySelector?.(
        '[data-testid="flow_button"], [data-testid*="flow_section" i] button[data-testid*="play" i], [data-cd-flow-row="1"] button[data-testid*="play" i]'
      );
      if (nativeBtn && !nativeBtn.closest("#cd-flow-page")) {
        nativeBtn.click();
        CD.toast("Запущен Deezer Flow");
        return true;
      }

      // 3. Try dzPlayer.play with user_flow context
      const p = CD.dz.raw();
      const uid = this._findUserId();
      if (p && typeof p.play === "function" && uid) {
        try {
          p.play({
            type: "radio",
            id: `user-${uid}`,
            context: { ID: uid, TYPE: "user_flow" },
            radio: true,
            autoplay: true
          });
          CD.toast("Запущен Deezer Flow");
          return true;
        } catch (err) {
          CD.log("flow native dzPlayer.play fallback:", err);
        }
      }

      // 4. Fallback to Flow+ if native Flow handle isn't available yet
      if (reco?.active) {
        this.setMode("flow_plus");
        CD.toast("Нативный Flow недоступен напрямую — запускаю Flow+");
        reco.generateMix("foryou");
        return true;
      }
      return false;
    },

    _onHeroPlayClick() {
      const CD = this._CD;
      const mode = this.getMode();
      const reco = CD.modules.get("reco");
      const st = CD.dz.state();

      // Attach audio analyser on user gesture for live visualizer reactivity
      CD.modules.get("audio")?.attachAnalyser?.();

      if (mode === "flow") {
        this._startNativeFlow();
        return;
      }

      if (reco?._flowPlusActive && st?.song?.id) {
        CD.dz.togglePlay();
        return;
      }

      if (reco?.active) {
        reco.generateMix(reco._lastKind || "foryou");
      } else {
        CD.toast("Модуль рекомендаций Flow+ выключен в настройках.");
      }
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
                <div class="cd-flow-seg" role="tablist" aria-label="Режим потока">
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
            </div>
            <div class="cd-flow-hero-center">
              <button type="button" class="cd-flow-play-cta" id="cd-flow-play-cta">
                <span class="cd-flow-play-icon" id="cd-flow-play-icon">▶</span>
                <span class="cd-flow-play-title" id="cd-flow-play-title">Flow</span>
              </button>
              <div class="cd-flow-subtitle" id="cd-flow-subtitle"></div>
              <button type="button" class="cd-flow-cfg-btn" id="cd-flow-cfg-btn">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <line x1="4" y1="6" x2="20" y2="6"></line>
                  <line x1="4" y1="12" x2="16" y2="12"></line>
                  <line x1="4" y1="18" x2="12" y2="18"></line>
                </svg>
                <span>Настроить</span>
                <span class="cd-flow-cfg-dot" id="cd-flow-cfg-dot"></span>
              </button>
            </div>
          </section>

          <section class="cd-flow-section">
            <div class="cd-flow-pills" id="cd-flow-quick-pills">
              <button type="button" class="cd-flow-pill" data-kind="foryou">Для тебя</button>
              <button type="button" class="cd-flow-pill" data-kind="discovery">Открытия</button>
              <button type="button" class="cd-flow-pill" data-kind="rediscover">Давно не слушал</button>
              <button type="button" class="cd-flow-pill" data-kind="seed">От текущего трека</button>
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

      page.querySelectorAll("#cd-flow-quick-pills button[data-kind]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const reco = this._CD.modules.get("reco");
          if (!reco?.active) {
            this._CD.toast("Модуль Flow+ отключён");
            return;
          }
          this.setMode("flow_plus");
          this._CD.modules.get("audio")?.attachAnalyser?.();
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

      page.querySelectorAll(".cd-flow-seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === mode);
      });

      const titleEl = page.querySelector("#cd-flow-play-title");
      const iconEl = page.querySelector("#cd-flow-play-icon");
      const subEl = page.querySelector("#cd-flow-subtitle");
      const dotEl = page.querySelector("#cd-flow-cfg-dot");

      if (titleEl) titleEl.textContent = mode === "flow_plus" ? "Flow+" : "Flow";
      if (iconEl) iconEl.textContent = busy ? "…" : (isPlayingActive ? "⏸" : "▶");

      const filterParts = this._formatActiveFilters();
      if (dotEl) dotEl.classList.toggle("show", filterParts.length > 0);
      if (subEl) {
        if (busy) {
          subEl.textContent = "Собираем персональный поток…";
          subEl.style.display = "";
        } else if (filterParts.length) {
          subEl.textContent = filterParts.join(" · ");
          subEl.style.display = "";
        } else {
          subEl.textContent = "";
          subEl.style.display = "none";
        }
      }
    },

    _historyOpen: false,
    _artistsLoaded: false,
    _artistsBusy: false,

    _openLovedPage() {
      const lovedLink = document.querySelector?.('a[href*="/loved"]');
      if (lovedLink) {
        this.close();
        lovedLink.click();
        return;
      }
      const uid = this._findUserId();
      if (uid) {
        this.close();
        window.location.href = `/profile/${uid}/loved`;
      } else {
        this._CD.toast("Откройте «Любимые треки» в левом меню");
      }
    },

    async _renderLowerBlocks() {
      const page = this._pageEl;
      if (!page || !this._isOpen) return;
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      const summary = await reco?.getHistorySummary?.(12).catch(() => null) || {
        totalRecords: 0,
        likedCount: 0,
        lastLikedCover: "",
        recent: [],
        recentArtists: [],
        topArtists: []
      };

      if (!this._isOpen || page !== this._pageEl) return;
      const shortcutsEl = page.querySelector("#cd-flow-shortcuts");
      const drawerEl = page.querySelector("#cd-flow-history-drawer");
      if (shortcutsEl) {
        const likedCover = summary.lastLikedCover ? CD.dz.coverUrl(summary.lastLikedCover, 120) : "";
        const histCover = summary.recent[0]?.cover ? CD.dz.coverUrl(summary.recent[0].cover, 120) : "";
        const histSub = summary.recentArtists.length
          ? summary.recentArtists.join(", ")
          : "Пока нет прослушиваний в журнале";
        const likedSub = summary.likedCount > 0
          ? `Избранные треки · отмечено: ${summary.likedCount}`
          : "Ваши любимые треки Deezer";

        shortcutsEl.innerHTML = `
          <div class="cd-flow-shortcuts-grid">
            <div class="cd-flow-shortcut" id="cd-flow-sc-loved" role="button" tabindex="0">
              <div class="cd-flow-sc-icon cd-flow-sc-heart">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="#ffffff">
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                </svg>
              </div>
              <div class="cd-flow-sc-body">
                <div class="cd-flow-sc-title">Мне нравится <span class="cd-flow-sc-arrow">›</span></div>
                <div class="cd-flow-muted cd-flow-sc-sub">${CD.esc(likedSub)}</div>
              </div>
              ${likedCover ? `<img class="cd-flow-sc-thumb" src="${CD.esc(likedCover)}" alt="">` : ""}
            </div>

            <div class="cd-flow-shortcut ${this._historyOpen ? "active" : ""}" id="cd-flow-sc-history" role="button" tabindex="0">
              <div class="cd-flow-sc-icon cd-flow-sc-clock">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9"></circle>
                  <polyline points="12 7 12 12 15.5 14"></polyline>
                </svg>
              </div>
              <div class="cd-flow-sc-body">
                <div class="cd-flow-sc-title">История <span class="cd-flow-sc-arrow">${this._historyOpen ? "⌄" : "›"}</span></div>
                <div class="cd-flow-muted cd-flow-sc-sub">${CD.esc(histSub)}</div>
              </div>
              ${histCover ? `<img class="cd-flow-sc-thumb" src="${CD.esc(histCover)}" alt="">` : ""}
            </div>
          </div>
        `;

        shortcutsEl.querySelector("#cd-flow-sc-loved")?.addEventListener("click", () => this._openLovedPage());
        shortcutsEl.querySelector("#cd-flow-sc-history")?.addEventListener("click", () => {
          this._historyOpen = !this._historyOpen;
          this._renderLowerBlocks();
        });
      }

      if (drawerEl) {
        if (this._historyOpen && summary.recent.length) {
          drawerEl.style.display = "";
          drawerEl.innerHTML = `
            <div class="cd-flow-card">
              <div class="cd-flow-card-head" style="margin-bottom:8px">
                <span>Недавно прослушанные (${summary.recent.length})</span>
                <button type="button" class="cd-flow-act-btn" id="cd-flow-hist-play-all">▶ Включить все</button>
              </div>
              <div class="cd-flow-queue-list" id="cd-flow-hist-list"></div>
            </div>
          `;
          drawerEl.querySelector("#cd-flow-hist-play-all")?.addEventListener("click", () => {
            CD.dz.play(summary.recent.map((t) => t.id), 0);
          });
          const list = drawerEl.querySelector("#cd-flow-hist-list");
          summary.recent.forEach((t, idx) => {
            const row = document.createElement("div");
            row.className = "cd-flow-q-row";
            const cover = t.cover ? CD.dz.coverUrl(t.cover, 56) : "";
            row.innerHTML = `
              <span class="cd-flow-q-num">${idx + 1}</span>
              ${cover ? `<img class="cd-flow-q-img" src="${CD.esc(cover)}" alt="">` : `<span class="cd-flow-q-img"></span>`}
              <div class="cd-flow-q-meta">
                <div class="cd-flow-q-title">${CD.esc(t.title)}</div>
                <div class="cd-flow-muted">${CD.esc(t.artist)}</div>
              </div>
              <button type="button" class="cd-flow-act-btn cd-flow-q-play">▶</button>
            `;
            row.querySelector(".cd-flow-q-play").addEventListener("click", () => {
              CD.dz.play(summary.recent.map((x) => x.id), idx);
            });
            list.appendChild(row);
          });
        } else {
          drawerEl.style.display = "none";
          drawerEl.innerHTML = "";
        }
      }

      await this._renderArtistsSection(summary);
    },

    _extractDomArtists(limit = 6) {
      const out = [];
      const seen = new Set();
      const links = document.querySelectorAll?.('a[href*="/artist/"]') || [];
      for (const a of links) {
        if (a.closest("#cd-flow-page, #cd-panel-backdrop")) continue;
        const m = (a.getAttribute("href") || "").match(/\/artist\/(\d+)/);
        if (!m || seen.has(m[1])) continue;
        const name = (a.textContent || a.getAttribute("title") || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        if (!name || name.length < 2 || name.length > 48) continue;
        const card = a.closest("li, article, figure, div");
        const img = card?.querySelector?.("img[src]")?.getAttribute("src") || "";
        seen.add(m[1]);
        out.push({ id: m[1], name, pictureUrl: img, sub: "Из вашей ленты" });
        if (out.length >= limit) break;
      }
      return out;
    },

    async _renderArtistsSection(summary) {
      const wrap = this._pageEl?.querySelector("#cd-flow-artists-wrap");
      if (!wrap || !this._isOpen || this._artistsBusy) return;
      this._artistsBusy = wrap;
      try {
        const CD = this._CD;
        const reco = CD.modules.get("reco");
        const blockedArtists = new Set((CD.getSetting("reco:blockedArtists", []) || []).map(String));

        // Show subtle skeleton immediately if empty so the section never looks missing
        if (!wrap.children.length) {
          wrap.innerHTML = `
            <div class="cd-flow-sec-heading">Миксы для вас</div>
            <div class="cd-flow-artist-grid">
              ${Array.from({ length: 6 }, () => `
                <div class="cd-flow-artist-card cd-flow-skel">
                  <div class="cd-flow-artist-art"></div>
                  <div class="cd-flow-skel-line"></div>
                  <div class="cd-flow-skel-line short"></div>
                </div>
              `).join("")}
            </div>
          `;
        }

        const byId = new Map();
        const addArtist = (a) => {
          const id = String(a?.id || "");
          if (!id || !a?.name || blockedArtists.has(id) || byId.has(id)) return;
          byId.set(id, {
            id,
            name: String(a.name),
            cover: a.cover || "",
            pictureUrl: a.pictureUrl || "",
            sub: a.sub || "Микс артиста"
          });
        };

        const topList = (summary?.topArtists || []).map((a) => ({
          id: a.id,
          name: a.name,
          cover: a.cover,
          sub: "Часто слушаете"
        }));

        const recentList = [];
        const seenRec = new Set();
        for (const t of summary?.recent || []) {
          if (!t.artistId || seenRec.has(t.artistId)) continue;
          seenRec.add(t.artistId);
          recentList.push({
            id: t.artistId,
            name: t.artist,
            cover: t.cover,
            sub: "Недавно слушали"
          });
        }

        // 1. Interleave user's top artists with recently played artists
        const maxLen = Math.max(topList.length, recentList.length);
        for (let i = 0; i < maxLen && byId.size < 6; i++) {
          if (topList[i]) addArtist(topList[i]);
          if (byId.size < 6 && recentList[i]) addArtist(recentList[i]);
        }

        // 2. Pull current track & active player queue artists
        const curSong = CD.dz.state()?.song;
        if (byId.size < 6 && curSong?.artistId) {
          addArtist({ id: curSong.artistId, name: curSong.artist, cover: curSong.cover, sub: "Сейчас играет" });
        }
        if (byId.size < 6) {
          let qList = [];
          try {
            const rawList = CD.dz.raw()?.getTrackList?.();
            if (Array.isArray(rawList)) qList = rawList;
          } catch {}
          for (const raw of qList) {
            if (byId.size >= 6) break;
            const s = CD.dz.song(raw);
            if (s?.artistId) {
              addArtist({ id: s.artistId, name: s.artist, cover: s.cover, sub: "Из очереди" });
            }
          }
        }

        // 3. Instant local fallback: artists already rendered in Deezer's Home/Sidebar DOM (0ms, no network)
        if (byId.size < 6) {
          for (const da of this._extractDomArtists(6)) {
            if (byId.size >= 6) break;
            addArtist(da);
          }
        }

        // 4. Try user's public Deezer favorite artists / tracks in parallel
        const uid = this._findUserId();
        if (byId.size < 6 && uid) {
          const [uArtists, uTracks] = await Promise.all([
            CD.net.json(`https://api.deezer.com/user/${encodeURIComponent(uid)}/artists?limit=10`).catch(() => null),
            CD.net.json(`https://api.deezer.com/user/${encodeURIComponent(uid)}/tracks?limit=20`).catch(() => null)
          ]);
          const uaList = uArtists?.data || [];
          const utList = uTracks?.data || [];
          const maxU = Math.max(uaList.length, utList.length);
          for (let i = 0; i < maxU && byId.size < 6; i++) {
            const ua = uaList[i];
            if (ua?.id) {
              addArtist({
                id: ua.id,
                name: ua.name,
                pictureUrl: ua.picture_medium || ua.picture_big || "",
                sub: "Из любимых"
              });
            }
            const ut = utList[i];
            if (byId.size < 6 && ut?.artist?.id) {
              addArtist({
                id: ut.artist.id,
                name: ut.artist.name,
                cover: ut.md5_image || ut.album?.md5_image || "",
                sub: "Из любимых"
              });
            }
          }
        }

        // 5. Fill remaining slots with related artists based on user's actual taste
        if (byId.size > 0 && byId.size < 6) {
          const seeds = [...byId.values()].slice(0, 2);
          const rels = await Promise.all(
            seeds.map((seed) =>
              CD.net.json(`https://api.deezer.com/artist/${encodeURIComponent(seed.id)}/related?limit=6`)
                .then((r) => ({ seed, data: r?.data || [] }))
                .catch(() => ({ seed, data: [] }))
            )
          );
          for (const { seed, data } of rels) {
            for (const ra of data) {
              if (byId.size >= 6) break;
              addArtist({
                id: ra.id,
                name: ra.name,
                pictureUrl: ra.picture_medium || ra.picture_big || "",
                sub: `Похож на ${seed.name}`
              });
            }
          }
        }

        // 6. Fallback when history & profile are empty: real music tracks chart (no kids audiobooks)
        if (byId.size < 6) {
          const chart = await CD.net.json("https://api.deezer.com/chart/0/tracks?limit=20").catch(() => null);
          for (const t of chart?.data || []) {
            if (byId.size >= 6) break;
            if (t?.artist?.id) {
              addArtist({
                id: t.artist.id,
                name: t.artist.name,
                pictureUrl: t.artist.picture_medium || t.artist.picture_big || "",
                cover: t.md5_image || t.album?.md5_image || "",
                sub: "Популярный микс"
              });
            }
          }
        }

        const items = [...byId.values()].slice(0, 6);
        if (!this._isOpen || this._artistsBusy !== wrap) return;
        if (!items.length) {
          wrap.innerHTML = `
            <div class="cd-flow-sec-heading">Миксы для вас</div>
            <div class="cd-flow-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
              <span class="cd-flow-muted">Включите любой трек или нажмите «Обновить», чтобы собрать миксы по вашему вкусу</span>
              <button type="button" class="cd-flow-act-btn" id="cd-flow-retry-artists">↻ Обновить</button>
            </div>
          `;
          wrap.querySelector("#cd-flow-retry-artists")?.addEventListener("click", () => {
            this._artistsLoaded = false;
            this._renderLowerBlocks();
          });
          return;
        }
        this._artistsLoaded = true;

        wrap.innerHTML = `
          <div class="cd-flow-sec-heading">Миксы для вас</div>
          <div class="cd-flow-artist-grid" id="cd-flow-artist-grid"></div>
        `;
        const grid = wrap.querySelector("#cd-flow-artist-grid");

        items.forEach((a) => {
          const imgUrl = a.pictureUrl || (a.cover ? CD.dz.coverUrl(a.cover, 250) : "");
          const card = document.createElement("button");
          card.type = "button";
          card.className = "cd-flow-artist-card";
          card.innerHTML = `
            <div class="cd-flow-artist-art">
              ${imgUrl ? `<img src="${CD.esc(imgUrl)}" alt="" loading="lazy">` : `<div class="cd-flow-artist-ph">${CD.esc((a.name || "?").slice(0, 1).toUpperCase())}</div>`}
              <span class="cd-flow-artist-play" aria-hidden="true">▶</span>
            </div>
            <div class="cd-flow-artist-name">${CD.esc(a.name)}</div>
            <div class="cd-flow-muted cd-flow-artist-sub">${CD.esc(a.sub)}</div>
          `;
          card.addEventListener("click", () => {
            if (!reco?.active) {
              CD.toast("Модуль Flow+ отключён");
              return;
            }
            this.setMode("flow_plus");
            CD.modules.get("audio")?.attachAnalyser?.();
            reco.generateMix("seed", { seedArtist: { id: a.id, name: a.name } });
          });
          grid.appendChild(card);
        });
      } catch (err) {
        this._CD?.log?.("flow artists render error:", err);
      } finally {
        if (this._artistsBusy === wrap) this._artistsBusy = false;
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
      wrap.innerHTML = `
        <div class="cd-flow-card">
          <div class="cd-flow-card-head" style="margin-bottom:10px">
            <span>Очередь Flow+ (${tracks.length})</span>
            <button type="button" class="cd-flow-act-btn" id="cd-flow-refresh-mix">↻ Обновить</button>
          </div>
          <div class="cd-flow-queue-list" id="cd-flow-queue-list"></div>
        </div>
      `;
      wrap.querySelector("#cd-flow-refresh-mix")?.addEventListener("click", () => {
        this.setMode("flow_plus");
        reco?.generateMix?.(reco._lastKind || "foryou");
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
    },

    _injectStyles() {
      this._CD.addStyle(
        "flow",
        `
        .cd-flow-host-active > :not(#cd-flow-page) {
          display: none !important;
        }
        .cd-flow-nav-item {
          list-style: none;
          margin: 2px 0;
          width: 100%;
        }
        .cd-flow-nav-link {
          display: flex;
          align-items: center;
          gap: 14px;
          height: 44px;
          padding: 0 16px;
          border-radius: 999px;
          color: inherit;
          text-decoration: none;
          font-size: 15px;
          font-weight: 600;
          opacity: 0.85;
          box-sizing: border-box;
          transition: background-color 140ms ease, color 140ms ease, opacity 140ms ease;
        }
        .cd-flow-nav-link:hover {
          background: rgba(255, 255, 255, 0.06);
          opacity: 1;
        }
        .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-link {
          background: rgba(255, 255, 255, 0.09);
          color: #ffffff;
          opacity: 1;
        }
        .cd-flow-nav-item.cd-flow-nav-active .cd-flow-nav-icon {
          color: #e879f9;
        }
        .cd-flow-nav-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 22px;
          flex-shrink: 0;
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed {
          display: flex;
          justify-content: center;
          width: 100%;
          overflow: hidden;
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed .cd-flow-nav-link {
          width: 100%;
          height: 44px;
          padding: 0;
          gap: 0;
          justify-content: center;
          border-radius: 999px;
        }
        .cd-flow-nav-item.cd-flow-nav-collapsed .cd-flow-nav-label {
          display: none;
        }
        /* Suppress native active highlight on Home/other tabs while Flow is open */
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) a,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) a[aria-current="page"] {
          background: transparent !important;
          background-color: transparent !important;
          box-shadow: none !important;
        }
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) a:hover {
          background: rgba(255, 255, 255, 0.06) !important;
        }
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg,
        body.cd-flow-open [data-cd-flow-nav-list="1"] > :not(#cd-sidebar-flow-item) svg path {
          color: rgba(255, 255, 255, 0.72) !important;
          fill: currentColor !important;
        }

        .cd-flow-page {
          width: 100%;
          min-height: 100%;
          padding: 0 0 110px;
          box-sizing: border-box;
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
        }
        .cd-flow-wrap {
          width: 100%;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .cd-flow-section {
          width: 100%;
          padding: 0 32px;
          box-sizing: border-box;
        }
        .cd-flow-hero {
          position: relative;
          width: 100%;
          height: clamp(420px, 58vh, 620px);
          border-radius: 0;
          overflow: hidden;
          background: transparent;
          border: none;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
        }
        .cd-flow-canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          display: block;
          pointer-events: none;
        }
        .cd-flow-hero-top {
          position: absolute;
          top: 18px;
          left: 32px;
          right: 32px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          z-index: 2;
        }
        .cd-flow-seg-wrap {
          display: inline-flex;
          align-items: center;
          gap: 0;
        }
        .cd-flow-seg {
          display: inline-flex;
          padding: 3px;
          border-radius: 999px;
          background: rgba(15, 15, 20, 0.65);
          border: 1px solid rgba(255, 255, 255, 0.12);
          backdrop-filter: blur(12px);
          position: relative;
          z-index: 2;
        }
        .cd-flow-help-wrap {
          position: relative;
          display: inline-flex;
          align-items: center;
          margin-left: -28px;
          opacity: 0;
          pointer-events: none;
          transform: translateX(-8px) scale(0.85);
          transition: margin-left 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
          z-index: 3;
        }
        .cd-flow-seg-wrap:hover .cd-flow-help-wrap,
        .cd-flow-help-wrap:focus-within,
        .cd-flow-help-wrap:hover {
          margin-left: 8px;
          opacity: 1;
          pointer-events: auto;
          transform: translateX(0) scale(1);
        }
        .cd-flow-help-btn {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.18);
          background: rgba(18, 18, 24, 0.82);
          color: rgba(255, 255, 255, 0.86);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          font-weight: 700;
          cursor: help;
          backdrop-filter: blur(10px);
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .cd-flow-help-wrap:hover .cd-flow-help-btn,
        .cd-flow-help-wrap:focus-within .cd-flow-help-btn {
          background: rgba(162, 56, 255, 0.28);
          border-color: rgba(162, 56, 255, 0.65);
          color: #ffffff;
        }
        .cd-flow-help-tip {
          position: absolute;
          top: calc(100% + 10px);
          left: 0;
          width: 280px;
          padding: 12px 14px;
          border-radius: 14px;
          background: rgba(18, 18, 24, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: rgba(255, 255, 255, 0.88);
          font-size: 12.5px;
          line-height: 1.48;
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(14px);
          opacity: 0;
          visibility: hidden;
          transform: translateY(-4px);
          transition: opacity 160ms ease, transform 160ms ease, visibility 160ms ease;
          pointer-events: none;
          text-align: left;
        }
        .cd-flow-help-wrap:hover .cd-flow-help-tip,
        .cd-flow-help-wrap:focus-within .cd-flow-help-tip {
          opacity: 1;
          visibility: visible;
          transform: translateY(0);
        }
        .cd-flow-seg-btn {
          height: 30px;
          padding: 0 16px;
          border: none;
          border-radius: 999px;
          background: transparent;
          color: rgba(255, 255, 255, 0.72);
          font-family: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 160ms ease, color 160ms ease;
        }
        .cd-flow-seg-btn:hover { color: #ffffff; }
        .cd-flow-seg-btn.active {
          background: #a238ff;
          color: #ffffff;
          box-shadow: 0 2px 12px rgba(162, 56, 255, 0.45);
        }
        .cd-flow-icon-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 34px;
          padding: 0 13px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(15, 15, 20, 0.62);
          color: rgba(255, 255, 255, 0.85);
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          backdrop-filter: blur(12px);
          transition: background-color 150ms ease, border-color 150ms ease;
        }
        .cd-flow-icon-btn:hover {
          background: rgba(255, 255, 255, 0.12);
          border-color: rgba(255, 255, 255, 0.24);
        }
        .cd-flow-hero-center {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          text-align: center;
          padding: 0 16px;
        }
        .cd-flow-play-cta {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          border: none;
          background: transparent;
          color: #ffffff;
          font-family: inherit;
          font-size: clamp(30px, 4vw, 42px);
          font-weight: 800;
          letter-spacing: -0.02em;
          cursor: pointer;
          text-shadow: 0 4px 24px rgba(0, 0, 0, 0.45);
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
        }
        .cd-flow-play-cta:hover { transform: scale(1.04); }
        .cd-flow-play-cta:active { transform: scale(0.97); }
        .cd-flow-play-icon {
          font-size: 0.78em;
          line-height: 1;
        }
        .cd-flow-subtitle {
          font-size: 13px;
          color: rgba(255, 255, 255, 0.76);
          max-width: 460px;
          text-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
          min-height: 18px;
        }
        .cd-flow-cfg-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 36px;
          padding: 0 16px;
          margin-top: 4px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(15, 15, 20, 0.52);
          color: #ffffff;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          backdrop-filter: blur(10px);
          transition: background-color 150ms ease, transform 150ms ease;
        }
        .cd-flow-cfg-btn:hover {
          background: rgba(255, 255, 255, 0.16);
          transform: translateY(-1px);
        }
        .cd-flow-cfg-dot {
          display: none;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #a238ff;
          box-shadow: 0 0 8px #a238ff;
        }
        .cd-flow-cfg-dot.show { display: inline-block; }

        .cd-flow-pills {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          width: 100%;
          box-sizing: border-box;
        }
        @media (max-width: 780px) {
          .cd-flow-pills { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        .cd-flow-pill {
          height: 44px;
          padding: 0 16px;
          border-radius: 999px;
          border: 1px solid var(--cd-line, rgba(255,255,255,0.1));
          background: var(--cd-card, rgba(255,255,255,0.05));
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
          font-size: 14px;
          font-weight: 600;
          text-align: center;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-pill:hover {
          background: rgba(162, 56, 255, 0.16);
          border-color: rgba(162, 56, 255, 0.45);
          transform: translateY(-1px);
        }

        .cd-flow-shortcuts-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 780px) {
          .cd-flow-shortcuts-grid { grid-template-columns: 1fr; }
        }
        .cd-flow-shortcut {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 14px 16px;
          border-radius: 16px;
          background: var(--cd-card, rgba(255, 255, 255, 0.045));
          border: 1px solid var(--cd-line, rgba(255, 255, 255, 0.08));
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease, transform 140ms ease;
        }
        .cd-flow-shortcut:hover {
          background: rgba(255, 255, 255, 0.08);
          border-color: rgba(162, 56, 255, 0.35);
          transform: translateY(-1px);
        }
        .cd-flow-shortcut.active {
          border-color: rgba(162, 56, 255, 0.55);
          background: rgba(162, 56, 255, 0.12);
        }
        .cd-flow-sc-icon {
          width: 48px;
          height: 48px;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .cd-flow-sc-heart {
          background: linear-gradient(135deg, #ff3b6b 0%, #a238ff 100%);
          box-shadow: 0 6px 18px rgba(162, 56, 255, 0.32);
        }
        .cd-flow-sc-clock {
          background: rgba(255, 255, 255, 0.08);
          color: #f4f4f6;
        }
        .cd-flow-sc-body {
          flex: 1;
          min-width: 0;
        }
        .cd-flow-sc-title {
          font-size: 16px;
          font-weight: 700;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .cd-flow-sc-arrow {
          opacity: 0.55;
          font-weight: 400;
        }
        .cd-flow-sc-sub {
          margin-top: 3px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-sc-thumb {
          width: 46px;
          height: 46px;
          border-radius: 10px;
          object-fit: cover;
          flex-shrink: 0;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
        }

        .cd-flow-sec-heading {
          font-size: 19px;
          font-weight: 800;
          letter-spacing: -0.015em;
          margin-bottom: 14px;
        }
        .cd-flow-artist-grid {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 16px;
        }
        @media (max-width: 1100px) {
          .cd-flow-artist-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }
        @media (max-width: 640px) {
          .cd-flow-artist-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        .cd-flow-artist-card {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          text-align: left;
          padding: 10px;
          border-radius: 16px;
          border: 1px solid transparent;
          background: var(--cd-card, rgba(255, 255, 255, 0.035));
          color: inherit;
          font-family: inherit;
          cursor: pointer;
          transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease;
        }
        .cd-flow-artist-card:hover {
          background: rgba(255, 255, 255, 0.075);
          border-color: rgba(162, 56, 255, 0.32);
          transform: translateY(-2px);
        }
        .cd-flow-artist-art {
          position: relative;
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 12px;
          overflow: hidden;
          background: rgba(162, 56, 255, 0.14);
          margin-bottom: 10px;
        }
        .cd-flow-artist-art img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          transition: transform 220ms ease;
        }
        .cd-flow-artist-card:hover .cd-flow-artist-art img {
          transform: scale(1.05);
        }
        .cd-flow-artist-ph {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 36px;
          font-weight: 800;
          color: rgba(255, 255, 255, 0.7);
          background: linear-gradient(135deg, rgba(162, 56, 255, 0.35), rgba(89, 82, 250, 0.35));
        }
        .cd-flow-artist-play {
          position: absolute;
          right: 8px;
          bottom: 8px;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: #a238ff;
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;
          box-shadow: 0 6px 16px rgba(0, 0, 0, 0.45);
          opacity: 0;
          transform: translateY(4px);
          transition: opacity 150ms ease, transform 150ms ease;
        }
        .cd-flow-artist-card:hover .cd-flow-artist-play {
          opacity: 1;
          transform: translateY(0);
        }
        .cd-flow-artist-name {
          width: 100%;
          font-size: 14px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-artist-sub {
          font-size: 12px;
          margin-top: 2px;
        }
        .cd-flow-skel {
          pointer-events: none;
          opacity: 0.55;
        }
        .cd-flow-skel-line {
          width: 78%;
          height: 12px;
          border-radius: 6px;
          background: rgba(255, 255, 255, 0.08);
          margin-top: 4px;
        }
        .cd-flow-skel-line.short {
          width: 52%;
          height: 10px;
          margin-top: 6px;
        }

        .cd-flow-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 820px) {
          .cd-flow-grid { grid-template-columns: 1fr; }
        }
        .cd-flow-card {
          background: var(--cd-card, rgba(255, 255, 255, 0.04));
          border: 1px solid var(--cd-line, rgba(255, 255, 255, 0.08));
          border-radius: 16px;
          padding: 16px 18px;
        }
        .cd-flow-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 10px;
        }
        .cd-flow-badge {
          font-size: 11px;
          font-weight: 600;
          padding: 3px 9px;
          border-radius: 999px;
          background: rgba(162, 56, 255, 0.18);
          color: #c88cff;
        }
        .cd-flow-muted {
          color: var(--cd-muted, rgba(255, 255, 255, 0.6));
          font-size: 13px;
        }
        .cd-flow-now-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 12px;
        }
        .cd-flow-cover {
          width: 54px;
          height: 54px;
          border-radius: 10px;
          object-fit: cover;
          background: rgba(255, 255, 255, 0.08);
          flex-shrink: 0;
        }
        .cd-flow-now-meta { min-width: 0; }
        .cd-flow-now-title {
          font-size: 15px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-flow-now-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .cd-flow-act-btn {
          height: 30px;
          padding: 0 11px;
          border-radius: 8px;
          border: 1px solid var(--cd-line, rgba(255,255,255,0.1));
          background: var(--cd-surface-2, rgba(255,255,255,0.06));
          color: var(--cd-text, #f3f3f5);
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .cd-flow-act-btn:hover { background: rgba(162, 56, 255, 0.18); border-color: rgba(162, 56, 255, 0.4); }
        .cd-flow-act-btn.danger:hover { background: rgba(239, 68, 68, 0.2); border-color: rgba(239, 68, 68, 0.45); color: #fca5a5; }

        .cd-flow-mini-toggles {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .cd-flow-mini-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 13px;
          cursor: pointer;
        }
        .cd-flow-mini-row input { accent-color: #a238ff; width: 16px; height: 16px; cursor: pointer; }

        .cd-flow-queue-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        #cd-flow-queue-list { max-height: 65vh; overflow-y: auto; }
        #cd-flow-queue-list > .cd-flow-q-row { flex-shrink: 0; }
        .cd-flow-q-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 6px 8px;
          border-radius: 10px;
          transition: background-color 120ms ease;
        }
        .cd-flow-q-row:hover { background: rgba(255, 255, 255, 0.05); }
        .cd-flow-q-row.active { background: rgba(162, 56, 255, 0.16); }
        .cd-flow-q-num {
          width: 22px;
          text-align: right;
          font-size: 12px;
          color: var(--cd-muted, rgba(255,255,255,0.5));
          font-variant-numeric: tabular-nums;
        }
        .cd-flow-q-img {
          width: 36px;
          height: 36px;
          border-radius: 6px;
          object-fit: cover;
          background: rgba(255, 255, 255, 0.08);
          flex-shrink: 0;
        }
        .cd-flow-q-meta { flex: 1; min-width: 0; }
        .cd-flow-q-title {
          font-size: 13.5px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        /* Customize Modal (inspired by Yandex Music Customize My Vibe, refined in DeezerPulse style) */
        .cd-flow-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 99998;
          background: rgba(6, 6, 10, 0.68);
          backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
        }
        .cd-flow-modal {
          width: min(460px, 100%);
          max-height: 86vh;
          overflow-y: auto;
          background: #141418;
          color: #f4f4f6;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 22px;
          padding: 20px 22px 22px;
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
          scrollbar-width: thin;
        }
        .cd-flow-modal-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 18px;
        }
        .cd-flow-modal-title {
          font-size: 20px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .cd-flow-modal-btns { display: flex; gap: 8px; }
        .cd-flow-round-btn {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.06);
          color: #f4f4f6;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          font-size: 16px;
          transition: background-color 140ms ease;
        }
        .cd-flow-round-btn:hover { background: rgba(255, 255, 255, 0.14); }
        .cd-flow-sec-label {
          font-size: 13px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.56);
          margin: 16px 0 10px;
        }
        .cd-flow-chip-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .cd-flow-chip {
          height: 38px;
          padding: 0 16px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: #232329;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-chip:hover { background: #2d2d35; }
        .cd-flow-chip.active {
          background: #a238ff;
          border-color: #b763ff;
          color: #ffffff;
        }
        .cd-flow-char-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }
        .cd-flow-char-card {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 16px 8px;
          border-radius: 16px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          background: #232329;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
        }
        .cd-flow-char-card:hover { background: #2d2d35; transform: translateY(-1px); }
        .cd-flow-char-card.active {
          background: rgba(162, 56, 255, 0.22);
          border-color: #a238ff;
        }
        .cd-flow-mood-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }
        .cd-flow-mood-grid-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .cd-flow-pal-inline {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 12px;
          padding: 8px 12px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.07);
        }
        .cd-flow-pal-lbl {
          font-size: 12.5px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.72);
        }
        .cd-flow-pal-seg {
          display: inline-flex;
          padding: 2px;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.35);
          border: 1px solid rgba(255, 255, 255, 0.08);
        }
        .cd-flow-pal-opt {
          height: 26px;
          padding: 0 11px;
          border: none;
          border-radius: 999px;
          background: transparent;
          color: rgba(255, 255, 255, 0.68);
          font-family: inherit;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, color 140ms ease;
        }
        .cd-flow-pal-opt.active {
          background: #a238ff;
          color: #ffffff;
        }
        .cd-flow-mood-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 8px 4px;
          border: none;
          background: transparent;
          color: #f4f4f6;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .cd-flow-mood-orb {
          width: 54px;
          height: 54px;
          border-radius: 50%;
          transition: transform 150ms ease, box-shadow 150ms ease;
        }
        .cd-flow-mood-btn:hover .cd-flow-mood-orb { transform: scale(1.07); }
        .cd-flow-mood-btn.active .cd-flow-mood-orb {
          transform: scale(1.1);
          box-shadow: 0 0 0 3px #141418, 0 0 0 5px #ffffff;
        }
        .cd-flow-modal-foot {
          margin-top: 20px;
          padding-top: 14px;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .cd-flow-apply-btn {
          height: 38px;
          padding: 0 20px;
          border-radius: 999px;
          border: none;
          background: #a238ff;
          color: #ffffff;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .cd-flow-apply-btn:hover { background: #b152ff; }
        `
      );
    }
  });
