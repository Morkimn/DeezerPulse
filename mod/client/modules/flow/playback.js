  Object.assign(window.CleanDeezer.modules.get("flow"), {
    _cachedUserId: "",

    _findUserId() {
      if (this._cachedUserId) return this._cachedUserId;
      try {
        const fromState = window.__DZR_APP_STATE__?.USER?.USER_ID;
        if (fromState && /^\d+$/.test(String(fromState))) return (this._cachedUserId = String(fromState));
      } catch {}
      try {
        const fromPlayer = window.dzPlayer?.getUserId?.();
        if (fromPlayer && /^\d+$/.test(String(fromPlayer))) return (this._cachedUserId = String(fromPlayer));
      } catch {}
      const profLink = document.querySelector?.('#page_sidebar a[href*="/profile/"], nav a[href*="/profile/"], a[href*="/profile/"]');
      const m = profLink?.getAttribute("href")?.match(/\/profile\/(\d+)/);
      return m ? (this._cachedUserId = m[1]) : "";
    },

    async _resolveUserSession() {
      try {
        const reco = this._CD?.modules?.get("reco");
        const userData = await reco?._gwCall?.("deezer.getUserData", {}, "null");
        const uid = String(userData?.USER?.USER_ID || "");
        const token = String(userData?.checkForm || "");
        if (/^\d+$/.test(uid)) {
          this._cachedUserId = uid;
          return { uid, token };
        }
      } catch {}
      return { uid: this._findUserId(), token: "" };
    },

    _isNativeFlowCurrent(st = this._CD?.dz?.state?.()) {
      if (!st?.song?.id) return false;
      const reco = this._CD?.modules?.get("reco");
      if (reco?._flowPlusActive) return false;
      if (this._nativeTracks?.has(String(st.song.id)) &&
          this._nativePlayback === this._CD.dz.playbackSession) return true;
      try {
        const ctx = window.dzPlayer?.getPlayerContext?.();
        const type = String(ctx?.TYPE || ctx?.type || "").toLowerCase();
        return type.includes("flow") || type.includes("user_flow") || type.includes("user_radio");
      } catch {
        return false;
      }
    },

    _isNativeFlowPlaying() {
      const st = this._CD?.dz?.state?.();
      return Boolean(st?.playing && this._isNativeFlowCurrent(st));
    },

    _playNativeUserRadio(uid, data, configId = "") {
      const p = this._CD?.dz?.raw?.();
      if (!p || typeof p.play !== "function" || !uid || !Array.isArray(data) || !data.length) return false;
      this._CD.dz.beginPlayback();
      p.play({
        type: "user",
        id: String(uid),
        radio: true,
        index: -1,
        autoplay: true,
        context: {
          ID: String(uid),
          TYPE: "dynamic_page_user_radio",
          CONTEXT_ID: configId || ""
        },
        data,
        offset: 0,
        addNext: false,
        addQueue: false,
        saveCurrentTrackList: true
      });
      this._nativeTracks = new Set(data.map((t) => String(t?.SNG_ID || "")).filter(Boolean));
      this._nativePlayback = this._CD.dz.playbackSession;
      return true;
    },

    _pickNativeTracks(batches) {
      const pool = batches.flatMap(batch => batch?.data || []).map(track => String(track?.id));
      const ids = [...new Set(pool.filter(id => /^\d{1,12}$/.test(id)))];
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      return ids.slice(0, 30);
    },

    async _startNativeFlow(explicitFilters = null, opts = null) {
      const CD = this._CD;
      const silent = Boolean(opts?.silent);
      const notify = (msg) => { if (!silent) CD.toast(msg); };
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
            '[data-testid*="flow" i] button, [data-cd-home-row="flow"] button, [data-testid*="mood" i]'
          ) || [];
          for (const btn of cards) {
            if (btn.closest("#cd-flow-page")) continue;
            const hay = `${btn.textContent || ""} ${btn.getAttribute("aria-label") || ""} ${btn.getAttribute("title") || ""}`.toLowerCase();
            if (hay.includes(targetLabel)) {
              btn.click();
              notify(`Flow: ${meta.label}`);
              return true;
            }
          }
        }

        // Fallback via Deezer native radio (for moods) or public API (genre radio / mood playlists)
        try {
          if (nf.mood && reco?._gwCall) {
            const { uid, token } = await this._resolveUserSession();
            if (!current()) return false;
            if (uid && token) {
              const radioRes = await reco._gwCall("radio.getUserRadio", { user_id: uid, config_id: nf.mood }, token).catch(() => null);
              if (!current()) return false;
              if (radioRes?.data?.length && this._playNativeUserRadio(uid, radioRes.data, nf.mood)) {
                notify(`Flow: ${meta?.label || "поток запущен"}`);
                return true;
              }
            }
          }
          let ids = [];
          if (nf.genre) {
            const artists = await CD.net.json(`https://api.deezer.com/genre/${encodeURIComponent(nf.genre)}/artists?limit=8`).catch(() => null);
            if (!current()) return false;
            const list = (artists?.data || []).slice(0, 4);
            const batches = await Promise.all(
              list.map((a) => CD.net.json(`https://api.deezer.com/artist/${a.id}/top?limit=8`).catch(() => null))
            );
            ids = this._pickNativeTracks(batches);
          } else if (nf.mood && meta?.query) {
            const found = await CD.net.json(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(meta.query)}&limit=4`).catch(() => null);
            if (!current()) return false;
            const pls = (found?.data || []).slice(0, 2);
            const batches = await Promise.all(
              pls.map((pl) => CD.net.json(`https://api.deezer.com/playlist/${pl.id}/tracks?limit=20`).catch(() => null))
            );
            ids = this._pickNativeTracks(batches);
          }
          if (!current()) return false;
          if (ids.length && CD.dz.play(ids, 0)) {
            this._nativeTracks = new Set(ids);
            this._nativePlayback = CD.dz.playbackSession;
            notify(`Flow: ${meta?.label || "поток запущен"}`);
            return true;
          }
        } catch (err) {
          CD.log("flow native mood/genre error:", err);
        }
      }

      if (!current()) return false;
      // 2. Try clicking native Flow play button if rendered in hidden home DOM
      const nativeSel =
        '[data-testid="flow_button"], [data-testid*="flow_section" i] button[data-testid*="play" i], [data-cd-home-row="flow"] button[data-testid*="play" i]';
      let nativeBtn = document.querySelector?.(nativeSel);
      if (!nativeBtn || nativeBtn.closest?.("#cd-flow-page, #cd-panel-backdrop, #cd-sidebar-flow-item")) {
        nativeBtn = [...(document.querySelectorAll?.(nativeSel) || [])]
          .find((btn) => !btn.closest?.("#cd-flow-page, #cd-panel-backdrop, #cd-sidebar-flow-item"));
      }
      if (nativeBtn && !nativeBtn.closest?.("#cd-flow-page, #cd-panel-backdrop, #cd-sidebar-flow-item")) {
        nativeBtn.click();
        notify("Запущен Deezer Flow");
        return true;
      }

      // 3. Start exact native Deezer Flow radio via Gateway (radio.getUserRadio + dzPlayer.play type:"user")
      const { uid, token } = await this._resolveUserSession();
      if (!current()) return false;
      if (uid) {
        try {
          if (token && reco?._gwCall) {
            const radioRes = await reco._gwCall("radio.getUserRadio", { user_id: uid, config_id: "" }, token).catch(() => null);
            if (!current()) return false;
            if (radioRes?.data?.length && this._playNativeUserRadio(uid, radioRes.data, "")) {
              notify("Запущен Deezer Flow");
              return true;
            }
          }
          const flowRes = await CD.net.json(`https://api.deezer.com/user/${encodeURIComponent(uid)}/flow?limit=40`).catch(() => null);
          const ids = (flowRes?.data || []).map((t) => String(t?.id || "")).filter((id) => /^\d+$/.test(id));
          if (!current()) return false;
          if (ids.length && CD.dz.play(ids, 0)) {
            this._nativeTracks = new Set(ids);
            this._nativePlayback = CD.dz.playbackSession;
            notify("Запущен Deezer Flow");
            return true;
          }
        } catch (err) {
          CD.log("flow native radio fetch error:", err);
        }
      }

      CD.toast("Не удалось запустить нативный Flow — откройте Главную или переключитесь на Flow+");
      return false;
    },

    _setOptimisticPlayState(state) {
      this._optimisticState = { state, until: Date.now() + 500 };
      const iconEl = this._pageEl?.querySelector?.("#cd-flow-play-icon");
      if (iconEl && iconEl.dataset.state !== state) iconEl.dataset.state = state;
    },

    _onHeroPlayClick() {
      const CD = this._CD;
      const mode = this.getMode();
      const reco = CD.modules.get("reco");
      const st = CD.dz.state();

      // Attach audio analyser on user gesture for live visualizer reactivity
      CD.modules.get("audio")?.attachAnalyser?.();

      if (mode === "flow") {
        if (this._isNativeFlowCurrent(st)) {
          this._setOptimisticPlayState(st?.playing ? "play" : "pause");
        }
        this._startNativeFlow();
        return;
      }

      if (reco?._flowPlusActive && st?.song?.id) {
        this._setOptimisticPlayState(st.playing ? "play" : "pause");
        CD.dz.togglePlay();
        return;
      }

      if (reco?.active) {
        reco.generateMix(reco._lastKind || "foryou");
      } else {
        CD.toast("Модуль рекомендаций Flow+ выключен в настройках.");
      }
    }
  });
