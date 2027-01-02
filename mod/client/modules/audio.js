  /* ---------- Pure Audio Math (crossfade curves & normalization) ---------- */
  const AudioMath = {
    fadeOutFactor(progress, smooth = true) {
      const t = Math.max(0, Math.min(1, progress));
      return smooth ? Math.cos(t * Math.PI * 0.5) : 1 - t;
    },

    fadeInFactor(progress, smooth = true) {
      const t = Math.max(0, Math.min(1, progress));
      return smooth ? Math.sin(t * Math.PI * 0.5) : t;
    },

    /** Deezer GAIN is ReplayGain-like dB relative to ~-14 LUFS. */
    normalizationMultiplier(trackGainDb, targetLufs = -14) {
      if (!Number.isFinite(trackGainDb)) return 1;
      const deltaDb = trackGainDb + (targetLufs - (-14));
      const clampedDb = Math.max(-12, Math.min(4, deltaDb));
      return Math.max(0.25, Math.min(1.25, Math.pow(10, clampedDb / 20)));
    },

    detectCodecLabel(song, audioFormat) {
      if (!song) return "";
      const fmt = String(audioFormat || song.rawQuality || "").toUpperCase();
      if (fmt.includes("FLAC") || fmt === "9") return "FLAC · Lossless";
      if (fmt.includes("320") || fmt === "3") return "MP3 · 320 kbps";
      if (fmt.includes("128") || fmt === "1") return "MP3 · 128 kbps";
      if (song.filesizeFlac > 0) return "FLAC · HiFi";
      if (song.filesizeMp3_320 > 0) return "MP3 · 320 kbps";
      if (song.filesizeMp3_128 > 0) return "MP3 · 128 kbps";
      return "AUDIO";
    },

    shortCodecLabel(song, audioFormat) {
      const full = this.detectCodecLabel(song, audioFormat);
      if (full.startsWith("FLAC")) return "FLAC";
      if (full.includes("320")) return "MP3 320";
      if (full.includes("128")) return "MP3 128";
      return full;
    },

    EQ_FREQS: [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
    EQ_PRESETS: {
      flat: { label: "Flat (Ровный)", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      bass: { label: "Bass Boost", gains: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
      vocal: { label: "Vocal (Вокал)", gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
      electronic: { label: "Electronic", gains: [5, 4, 2, 0, -1, 1, 2, 4, 5, 4] },
      rock: { label: "Rock", gains: [4, 3, 1, -1, -1, 1, 3, 4, 4, 3] },
      acoustic: { label: "Acoustic", gains: [2, 2, 1, 0, 1, 2, 2, 2, 3, 2] }
    },

    sanitizeEqGains(gains) {
      return this.EQ_FREQS.map((_, i) => {
        const v = Number(Array.isArray(gains) ? gains[i] : 0);
        return Number.isFinite(v) ? Math.max(-12, Math.min(12, Math.round(v * 2) / 2)) : 0;
      });
    },

    /** Power-law volume curve (maps slider 0..1 to audio amplitude 0..1). */
    curveVolume(linear, exponent = 2.5) {
      const u = Math.max(0, Math.min(1, Number(linear) || 0));
      if (u <= 0) return 0;
      if (u >= 1) return 1;
      const exp = Math.max(1, Math.min(4, Number(exponent) || 2.5));
      return Math.pow(u, exp);
    }
  };

  window.CleanDeezerAudioMath = AudioMath;

  window.CleanDeezer.register({
    id: "audio",
    title: "Аудио: кроссфейд, нормализация и кодек",
    description: "Плавный переход между треками со сглаживанием громкости, нормализация (GAIN/LUFS) и бейдж качества трека.",
    defaultEnabled: true,

    _timer: null,
    _lastTrackId: "",
    _fadeIn: false,
    _lastIndex: null,
    _lastPosition: 0,
    _pendingFadeIn: false,
    _overlapTriggeredFor: "",
    _shadow: null,
    _prepareAhead: 8,
    _captureRestore: null,
    _mseUrls: null,
    _badge: null,
    _badgeWrap: null,
    _analyzing: false,
    _eqCtx: null,
    _eqSource: null,
    _eqAudioEl: null,
    _eqFilters: [],
    _eqWarnedCors: false,
    _media: null,
    _sources: new Set(),
    _mainFade: 1,
    _playFade: 1,
    _playFadeRaf: 0,
    _pausingFade: false,
    _wasPlaying: null,
    _volumeLimit: 1,

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "audio",
        `
        #cd-codec-badge {
          display: none;
          align-items: center;
          justify-content: center;
          height: 32px;
          padding: 0 8px;
          margin: 0;
          color: inherit;
          opacity: 0.72;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          letter-spacing: 0.03em;
          line-height: 1;
          vertical-align: middle;
          align-self: center;
          user-select: none;
          white-space: nowrap;
          flex-shrink: 0;
          cursor: default;
          transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-codec-badge:hover { opacity: 1; }
        #cd-codec-badge.show { display: inline-flex; }

        /* Studio Graphic Equalizer */
        .cd-eq-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 12px;
        }
        .cd-eq-pill {
          height: 28px;
          padding: 0 11px;
          border-radius: 14px;
          border: 1px solid var(--cd-line);
          background: var(--cd-surface-2);
          color: var(--cd-text-2);
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
        }
        .cd-eq-pill:hover { background: var(--cd-surface-hover); color: var(--cd-text); }
        .cd-eq-pill.active {
          background: #a238ff;
          border-color: #a238ff;
          color: #ffffff;
        }
        .cd-eq-graph-wrap {
          position: relative;
          margin-top: 12px;
          background: var(--cd-surface-2);
          border: 1px solid var(--cd-line);
          border-radius: 10px;
          padding: 10px 12px 8px;
        }
        .cd-eq-svg {
          width: 100%;
          height: 84px;
          display: block;
          overflow: visible;
        }
        .cd-eq-bands {
          display: grid;
          grid-template-columns: repeat(10, 1fr);
          gap: 4px;
          margin-top: 10px;
          padding-top: 8px;
          border-top: 1px solid var(--cd-line);
        }
        .cd-eq-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
        }
        .cd-eq-db {
          font-size: 11px;
          font-variant-numeric: tabular-nums;
          color: var(--cd-text-2);
          min-height: 15px;
        }
        .cd-eq-vrange {
          writing-mode: vertical-lr;
          direction: rtl;
          width: 24px;
          height: 104px;
          margin: 0;
          accent-color: #a238ff;
          cursor: pointer;
        }
        .cd-eq-hz {
          font-size: 10px;
          font-variant-numeric: tabular-nums;
          color: var(--cd-muted);
          user-select: none;
        }

        /* Native Audio Quality Popover Extension */
        .cd-audio-pop-host {
          max-height: 68vh !important;
          overflow-y: auto !important;
          overflow-x: hidden !important;
          overscroll-behavior: contain;
          scrollbar-width: none;
        }
        .cd-audio-pop-host::-webkit-scrollbar { display: none; }
        .cd-audio-pop-ext {
          width: 100%;
          box-sizing: border-box;
          padding: 12px 16px 14px;
          border-top: 1px solid rgba(128, 128, 128, 0.14);
          display: flex;
          flex-direction: column;
          gap: 10px;
          font-family: inherit;
          color: inherit;
        }
        .cd-audio-pop-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 13px;
          font-weight: 600;
        }
        .cd-audio-pop-ext .cd-switch {
          width: 40px;
          height: 24px;
        }
        .cd-audio-pop-ext .cd-slider::before {
          width: 18px;
          height: 18px;
          left: 3px;
          top: 3px;
        }
        .cd-audio-pop-ext .cd-switch input:checked + .cd-slider {
          background: #b218c5;
        }
        .cd-audio-pop-ext .cd-switch input:checked + .cd-slider::before {
          transform: translateX(16px);
        }
        .cd-audio-pop-ctrl {
          display: flex;
          align-items: center;
          gap: 7px;
          width: 100%;
        }
        .cd-audio-pop-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px;
          width: 100%;
        }
        .cd-audio-pop-select {
          flex: 1;
          min-width: 0;
          height: 32px;
          border-radius: 999px;
          border: none;
          background: rgba(128, 128, 128, 0.13);
          color: inherit;
          padding: 0 12px;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          outline: none;
          cursor: pointer;
          transition: background-color 150ms ease, box-shadow 150ms ease;
        }
        .cd-audio-pop-select:hover { background: rgba(128, 128, 128, 0.2); }
        .cd-audio-pop-select:focus { box-shadow: 0 0 0 2px rgba(162, 56, 255, 0.35); }
        .cd-audio-pop-btn {
          height: 32px;
          padding: 0 12px;
          border-radius: 999px;
          border: none;
          background: rgba(128, 128, 128, 0.13);
          color: inherit;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          transition: background-color 160ms ease, color 160ms ease, transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease;
        }
        .cd-audio-pop-btn:hover {
          background: #a238ff;
          color: #ffffff;
          transform: translateY(-1px);
          box-shadow: 0 3px 10px rgba(162, 56, 255, 0.32);
        }
        .cd-audio-pop-btn:active { transform: scale(0.95); }
        .cd-pop-eq-mini {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding-top: 2px;
        }
        .cd-pop-eq-sliders {
          display: grid;
          grid-template-columns: repeat(10, minmax(0, 1fr));
          gap: 0;
          align-items: center;
          padding: 10px 6px 6px;
          background: rgba(128, 128, 128, 0.1);
          border-radius: 16px;
        }
        .cd-pop-eq-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 5px;
          min-width: 0;
        }
        .cd-pop-eq-vrange {
          -webkit-appearance: none;
          appearance: none;
          writing-mode: vertical-lr;
          direction: rtl;
          width: 16px;
          height: 68px;
          margin: 0;
          background: transparent;
          cursor: pointer;
        }
        .cd-pop-eq-vrange::-webkit-slider-runnable-track {
          width: 3px;
          border-radius: 999px;
          background: rgba(128, 128, 128, 0.32);
        }
        .cd-pop-eq-vrange::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: #ffffff;
          border: 2px solid #a238ff;
          margin-left: -4.5px;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
          transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 140ms ease;
        }
        .cd-pop-eq-vrange:hover::-webkit-slider-thumb {
          transform: scale(1.18);
          box-shadow: 0 2px 8px rgba(162, 56, 255, 0.4);
        }
        .cd-pop-eq-hz {
          font-size: 9.5px;
          font-weight: 600;
          opacity: 0.6;
          font-variant-numeric: tabular-nums;
          user-select: none;
        }
        `
      );

      this._ensureBadgeMounted();
      this._watchAudioPopover();
      this._volumeLimit = 1;
      this._reapplyLogVolume();
      this._watchPlayback();
      this._installCrossfadeCapture();

      CD.registerTab("audio", {
        title: "Аудио и кроссфейд",
        group: "Аудио и плеер",
        order: 10,
        render: (el) => this._render(el)
      });

      CD.registerTab("equalizer", {
        title: "Эквалайзер",
        group: "Плеер",
        order: 20,
        render: el => this._renderEq(el)
      });

      this._timer = CD.every(60, st => this._tick(st));
      this._offPause = CD.on("player:pause-request", () => {
        this._cancelPlayFade(1);
        this._stopShadowDeck();
      });
      this._onPauseClick = event => {
        const pauseBtn = event.target?.closest?.('[data-testid="play_button_pause"]');
        if (!pauseBtn) return;
        if (this._shadow?.fading) {
          this._stopShadowDeck();
          return;
        }
        if (this._CD.getSetting("audio:playPauseFade", false) === true &&
            !this._pausingFade && !this._pendingFadeIn && !this._fadeIn &&
            typeof requestAnimationFrame === "function" && this._media?.has(this._findActiveAudio())) {
          event.preventDefault();
          event.stopPropagation();
          this._pausingFade = true;
          this._rampPlayFade(this._playFade, 0, 180, () => {
            this._pausingFade = false;
            CD.dz.pause();
            this._setPlayFade(1);
          });
        }
      };
      document.addEventListener?.("click", this._onPauseClick, true);
    },

    teardown(CD) {
      this._timer?.();
      this._offPause?.();
      document.removeEventListener?.("click", this._onPauseClick, true);
      this._cancelPlayFade(1);
      this._pausingFade = false;
      this._wasPlaying = null;
      this._stopShadowDeck();
      this._restorePlayback?.();
      this._statusEl = null;
      this._historyEl = null;
      this._mainFade = 1;
      this._attempt = null;
      this._uninstallCrossfadeCapture();
      CD.volume.apply("audio", 1);
      this._lastTrackId = "";
      this._fadeIn = false;
      this._lastIndex = null;
      this._lastPosition = 0;
      this._pendingFadeIn = false;
      this._overlapTriggeredFor = "";
      this._badgeWrap?.remove();
      this._badge?.remove();
      this._badgeWrap = null;
      this._badge = null;
      this._popObserver?.();
      document.querySelectorAll(".cd-audio-pop-ext").forEach((el) => el.remove());
      this._uninstallLogVolume();
      this._resetEqGains(true);
      CD.removeStyle("audio");
      CD.tabs.delete("audio");
      CD.tabs.delete("equalizer");
    },

    _setPlayFade(val) {
      const clamped = Math.max(0, Math.min(1, Number(val)));
      if (this._playFade === clamped) return;
      this._playFade = clamped;
      for (const el of this._media?.keys() || []) el.volume = el.volume;
    },

    _cancelPlayFade(resetTo = 1) {
      if (this._playFadeRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._playFadeRaf);
      }
      this._playFadeRaf = 0;
      this._pausingFade = false;
      this._setPlayFade(resetTo);
    },

    _rampPlayFade(from, to, durationMs, onDone) {
      if (this._playFadeRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._playFadeRaf);
        this._playFadeRaf = 0;
      }
      if (typeof requestAnimationFrame !== "function" || durationMs <= 0) {
        this._setPlayFade(to);
        onDone?.();
        return;
      }
      this._setPlayFade(from);
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const step = (now) => {
        const elapsed = (typeof performance !== "undefined" ? now : Date.now()) - t0;
        const p = Math.max(0, Math.min(1, elapsed / durationMs));
        const eased = to > from ? 1 - Math.pow(1 - p, 2) : Math.pow(1 - p, 2);
        const val = to > from ? from + (to - from) * eased : to + (from - to) * eased;
        this._setPlayFade(val);
        if (p < 1 && this.active) {
          this._playFadeRaf = requestAnimationFrame(step);
        } else {
          this._playFadeRaf = 0;
          this._setPlayFade(to);
          onDone?.();
        }
      };
      this._playFadeRaf = requestAnimationFrame(step);
    },

    _installLogVolume() {
      if (typeof HTMLMediaElement === "undefined" || (this._volumeLimit === 1 && !this._CD.getSetting("audio:logVolume", true) &&
          !this._CD.getSetting("audio:crossfadeSec", 0) && this._CD.getSetting("audio:playPauseFade", false) !== true)) return;
      const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
      if (!desc?.get || !desc?.set) return;
      this._media ??= new Map();
      const mod = this;
      for (const [el, restore] of this._media) if (!el.isConnected && !this._sources.has(el)) restore();
      const elements = new Set(document.querySelectorAll("audio"));
      for (const el of this._sources) elements.add(el);
      for (const el of elements) {
        if (el === this._shadow?.audio || this._media.has(el) || Object.hasOwn(el, "volume")) continue;
        let linear = desc.get.call(el);
        const set = value => {
          const n = Number(value);
          if (!(n >= 0 && n <= 1)) return desc.set.call(el, value);
          linear = n;
          desc.set.call(el, mod._computeDeckVolume(n) * mod._mainFade * mod._playFade);
        };
        Object.defineProperty(el, "volume", { configurable: true, get: () => linear, set });
        this._media.set(el, () => {
          if (Object.getOwnPropertyDescriptor(el, "volume")?.set === set) {
            delete el.volume;
            desc.set.call(el, linear);
          }
          this._media.delete(el);
        });
        set(linear);
      }
    },

    _reapplyLogVolume() {
      const percent = Number(this._CD.getSetting("audio:limitPercent", this._volumeLimit * 100));
      this._volumeLimit = Math.min(100, Math.max(1, percent || 100)) / 100;
      if (this._volumeLimit === 1 && !this._CD.getSetting("audio:logVolume", true) &&
          !this._CD.getSetting("audio:crossfadeSec", 0) && this._CD.getSetting("audio:playPauseFade", false) !== true) return this._uninstallLogVolume();
      this._installLogVolume();
      for (const el of this._media?.keys() || []) el.volume = el.volume;
    },

    _uninstallLogVolume() {
      for (const restore of this._media?.values() || []) restore();
    },

    _ensureBadgeMounted() {
      const existing = document.getElementById("cd-codec-badge");
      if (existing && document.body.contains(existing)) {
        this._badge = existing;
        return;
      }

      const queueBtn =
        document.querySelector('[data-testid="queue_list_button"]') ||
        document.querySelector('#page_player [aria-label*="Очеред"], #page_player [aria-label*="Queue"]');
      const lyricsBtn = document.getElementById("cd-player-lyrics-btn");
      const anchor = queueBtn || lyricsBtn;
      if (!anchor) return;

      // Anchor inside the same flex/ul row as the lyrics & queue buttons, right AFTER queueBtn
      const lyricsItem = lyricsBtn ? (lyricsBtn.closest("li") || lyricsBtn) : null;
      let container = lyricsItem?.parentElement || anchor.parentElement;
      let queueItem = queueBtn || anchor;
      if (container && queueBtn) {
        while (queueItem && queueItem.parentElement !== container) {
          queueItem = queueItem.parentElement;
        }
      }
      if (!container || !queueItem) return;

      const badge = document.createElement("span");
      badge.id = "cd-codec-badge";
      this._badge = badge;

      const insertRef = queueItem.nextSibling;
      if (container.tagName === "UL" || container.tagName === "OL") {
        const li = document.createElement("li");
        li.style.cssText = "display:inline-flex;align-items:center;list-style:none;";
        li.appendChild(badge);
        this._badgeWrap = li;
        container.insertBefore(li, insertRef);
      } else {
        this._badgeWrap = null;
        container.insertBefore(badge, insertRef);
      }
    },

    _getLocalGainMap() {
      return this._CD.getSetting("audio:localGains", {}) || {};
    },

    _tick(state) {
      const CD = this._CD;
      const st = state === undefined ? CD.dz.state() : state;
      const smooth = CD.getSetting("audio:smoothCurve", true) !== false;
      if (!st?.song) {
        const sh = this._shadow;
        if (sh?.fading && this._isOverlapEnabled()) {
          this._fadeShadow(sh, st?.volume, smooth);
          this._applyFade(1, this._shadow ? 0.02 : 1, st?.volume ?? null);
        } else {
          this._stopShadowDeck();
          this._applyFade(1, 1, st?.volume ?? null);
        }
        if (this._badge) this._badge.classList.remove("show");
        return;
      }

      const song = st.song;
      const crossfadeSec = Math.max(0, Math.min(12, Number(CD.getSetting("audio:crossfadeSec", 0)) || 0));
      const normalize = CD.getSetting("audio:normalize", false) === true;
      const targetLufs = Number(CD.getSetting("audio:targetLufs", -14)) || -14;
      const showCodec = CD.getSetting("audio:showCodec", true) !== false;

      const changed = song.id !== this._lastTrackId || (st.index !== this._lastIndex && st.position < 2) ||
        (st.position < 1 && this._lastPosition > 2 && this._lastPosition >= st.duration - 1 && st.duration > 0);
      if (changed) {
        const sh = this._shadow;
        const wasFadingOut = Boolean(this._attempt);
        if (this._attempt) {
          this._recordTransition(this._attempt, this._lastTransition || "затухание");
          this._attempt = null;
        }
        const incoming = sh?.fading && (sh.waiting || sh.incomingId === song.id);
        this._pendingFadeIn = Boolean(this._lastTrackId) && crossfadeSec > 0 &&
          (incoming || (wasFadingOut && st.position < 2));
        this._fadeIn = false;
        this._overlapTriggeredFor = "";
        if (incoming && this._pendingFadeIn) {
          sh.incomingId = song.id;
          sh.waiting = false;
        }
        else this._stopShadowDeck();
        this._lastTrackId = song.id;
        this._lastIndex = st.index;
      }
      this._lastPosition = st.position;

      // Compute normalization factor (Deezer GAIN or cached local analysis)
      let trackGain = song.gain;
      if (trackGain === null) {
        const localMap = this._getLocalGainMap();
        const artist = String(song.artist || "").trim().toLowerCase();
        const title = String(song.title || "").trim().toLowerCase();
        const keys = [
          `${artist}::${title}`,
          artist && title ? `${artist} - ${title}` : "",
          artist && title ? `${artist} — ${title}` : "",
          title
        ];
        for (const key of keys) {
          if (key && Number.isFinite(localMap[key])) {
            trackGain = localMap[key];
            break;
          }
        }
      }
      const normMult = normalize ? AudioMath.normalizationMultiplier(trackGain, targetLufs) : 1;

      // Playback position freezes on pause and uses the actual short-track window.
      let fadeMult = 1;
      const overlap = CD.getSetting("audio:crossfadeMode", "overlap") === "overlap";
      const effFade = st.duration > 4 ? Math.min(crossfadeSec, (st.duration - 2) / 2) : 0;
      if (!crossfadeSec || (st.duration > 0 && !effFade)) {
        this._pendingFadeIn = this._fadeIn = false;
        this._stopShadowDeck();
      } else {
        let remaining = st.duration - st.position;
        const sh = this._shadow;
        let allowOverlap = overlap;
        let freshSource = false;
        // MSE duration can include extra buffered data, or both media timestamps
        // can share an offset. Compare the playhead and the time left separately.
        if (!sh?.fading && st.playing && effFade > 0 && remaining <= effFade + this._prepareAhead) {
          const main = this._findActiveAudio();
          if (main) {
            const pos = main.currentTime;
            const mediaLeft = main.duration - pos;
            const aligned = Math.abs(pos - st.position) <= 1.5 ||
              (mediaLeft > 0 && Math.abs(mediaLeft - remaining) <= 1.5);
            freshSource = pos < 2 && st.position > pos + 1.5;
            allowOverlap = !main.seeking && !freshSource && aligned;
            if (allowOverlap && !main.paused && mediaLeft >= 0 && Math.abs(mediaLeft - remaining) <= 1.5) {
              remaining = mediaLeft;
            }
            if (overlap && !allowOverlap) {
              this._stopShadowDeck();
              const leftText = Number.isFinite(mediaLeft) ? `${mediaLeft.toFixed(1)} с` : "нет данных";
              this._transitionStatus(freshSource ? "Ожидание позиции нового трека." :
                `Затухание без наложения. Позиция Deezer ${st.position.toFixed(1)} с, аудио ${Number(pos).toFixed(1)} с, остаток аудио ${leftText}.`);
            }
          }
        }
        if (remaining > effFade || freshSource) this._attempt = null;
        if (!freshSource && !sh?.fading && st.playing && effFade > 0 && remaining <= effFade && remaining > 0 && !this._attempt) {
          this._attempt = song.title || song.id;
          if (!overlap) this._transitionStatus("Плавное затухание.");
        }
        const outgoing = !st.playing && sh?.waiting && song.id === sh.trackId && this._findActiveAudio();
        // nextSong can pause a fully buffered A before publishing B's ID.
        // Explicit pauses stop the copy immediately via the handlers in setup.
        const pausedOnA = outgoing?.paused && outgoing.readyState >= 3 &&
          (outgoing.currentSrc || outgoing.src) === sh.sourceUrl;
        if (pausedOnA) sh.pausedSince ??= Date.now();
        else if (sh) sh.pausedSince = null;
        if (!overlap || (pausedOnA && Date.now() - sh.pausedSince >= 400) ||
            (!st.playing && !this._pendingFadeIn && !sh?.waiting)) {
          this._stopShadowDeck();
        }
        const waiting = overlap && allowOverlap && (this._shadow?.fading || effFade > 0) &&
          this._updateShadow(st, remaining, effFade, normMult, smooth);
        if (this._pendingFadeIn && st.playing && effFade > 0 && (!this._shadow?.fading || st.position < 2)) {
          this._pendingFadeIn = false;
          this._fadeIn = true;
          if (this._shadow?.fading) this._transitionStatus("Наложение запущено.");
        }
        if (waiting || this._pendingFadeIn) {
          fadeMult = waiting && this._media?.has(this._findActiveAudio()) ? 0 : 0.02;
        } else if (effFade > 0) {
          if (!freshSource && remaining <= effFade && remaining >= 0) {
            fadeMult = AudioMath.fadeOutFactor(1 - remaining / effFade, smooth);
          } else if (this._fadeIn) {
            const main = this._findActiveAudio();
            const position = main && !main.paused && !main.seeking && Math.abs(main.currentTime - st.position) <= 1.5
              ? main.currentTime : st.position;
            if (position >= effFade) this._fadeIn = false;
            fadeMult = AudioMath.fadeInFactor(position / effFade, smooth);
          }
          fadeMult = Math.max(0.02, fadeMult);
        }
      }
      this._applyFade(normMult, fadeMult, st.volume);

      // Smooth fade-in on resume (never interferes with crossfade transitions)
      if (this._wasPlaying === false && st.playing === true &&
          CD.getSetting("audio:playPauseFade", false) === true &&
          !this._shadow?.fading && !this._pendingFadeIn && !this._fadeIn) {
        this._rampPlayFade(0.02, 1, 220);
      } else if (st.playing && (this._shadow?.fading || this._pendingFadeIn || this._fadeIn) && this._playFade < 1) {
        this._cancelPlayFade(1);
      }
      this._wasPlaying = Boolean(st.playing);

      // Apply 10-band equalizer when enabled
      this._syncEq();

      // Codec & quality badge (mounted inline in player bar, left of volume icon)
      this._ensureBadgeMounted();
      if (this._badge) {
        if (showCodec) {
          const full = AudioMath.detectCodecLabel(song, st.audioFormat);
          const shortLbl = AudioMath.shortCodecLabel(song, st.audioFormat);
          const gainSuffix = normalize && trackGain !== null ? ` (${trackGain > 0 ? "+" : ""}${trackGain.toFixed(1)} dB)` : "";
          if (this._badge.textContent !== shortLbl) this._badge.textContent = shortLbl;
          const title = `${full}${gainSuffix}`;
          if (this._badge.title !== title) this._badge.title = title;
          if (!this._badge.classList.contains("show")) this._badge.classList.add("show");
        } else {
          this._badge.classList.remove("show");
        }
      }
    }
  });
