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

        /* Native Audio Quality Popover Extension (PulseSync-style scrollable, sleek hairline EQ) */
        .cd-audio-pop-host {
          max-height: 64vh !important;
          overflow-y: auto !important;
          overflow-x: hidden !important;
          scrollbar-width: none;
        }
        .cd-audio-pop-host::-webkit-scrollbar { display: none; }
        .cd-audio-pop-ext {
          width: 100%;
          box-sizing: border-box;
          padding: 12px 16px 14px;
          border-top: 1px solid rgba(128, 128, 128, 0.18);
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
          font-weight: 500;
        }
        .cd-audio-pop-ctrl {
          display: flex;
          align-items: center;
          gap: 6px;
          width: 100%;
        }
        .cd-audio-pop-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
          width: 100%;
        }
        .cd-audio-pop-select {
          flex: 1;
          min-width: 0;
          height: 28px;
          border-radius: 8px;
          border: 1px solid rgba(128, 128, 128, 0.28);
          background: rgba(128, 128, 128, 0.1);
          color: inherit;
          padding: 0 8px;
          font-family: inherit;
          font-size: 12px;
          outline: none;
        }
        .cd-audio-pop-btn {
          height: 28px;
          padding: 0 8px;
          border-radius: 8px;
          border: 1px solid rgba(128, 128, 128, 0.24);
          background: rgba(128, 128, 128, 0.1);
          color: inherit;
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .cd-audio-pop-btn:hover { background: rgba(162, 56, 255, 0.16); border-color: rgba(162, 56, 255, 0.45); }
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
          padding: 8px 4px 4px;
          background: rgba(128, 128, 128, 0.07);
          border-radius: 10px;
        }
        .cd-pop-eq-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          min-width: 0;
        }
        .cd-pop-eq-vrange {
          -webkit-appearance: none;
          appearance: none;
          writing-mode: vertical-lr;
          direction: rtl;
          width: 14px;
          height: 66px;
          margin: 0;
          background: transparent;
          cursor: pointer;
        }
        .cd-pop-eq-vrange::-webkit-slider-runnable-track {
          width: 2px;
          border-radius: 2px;
          background: rgba(128, 128, 128, 0.35);
        }
        .cd-pop-eq-vrange::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 11px;
          height: 11px;
          border-radius: 50%;
          background: #ffffff;
          border: 2px solid #a238ff;
          margin-left: -4.5px;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
        }
        .cd-pop-eq-hz {
          font-size: 9px;
          opacity: 0.65;
          font-variant-numeric: tabular-nums;
          user-select: none;
        }
        `
      );

      this._ensureBadgeMounted();
      this._watchAudioPopover();
      this._volumeLimit = 0.1;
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
      this._offPause = CD.on("player:pause-request", () => this._stopShadowDeck());
      this._onPauseClick = event => {
        if (this._shadow?.fading && event.target.closest?.('[data-testid="play_button_pause"]')) {
          this._stopShadowDeck();
        }
      };
      document.addEventListener?.("click", this._onPauseClick, true);
    },

    teardown(CD) {
      this._timer?.();
      this._offPause?.();
      document.removeEventListener?.("click", this._onPauseClick, true);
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

    _installLogVolume() {
      if (typeof HTMLMediaElement === "undefined" || (this._volumeLimit === 1 && !this._CD.getSetting("audio:logVolume", true) &&
          !this._CD.getSetting("audio:crossfadeSec", 0))) return;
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
          desc.set.call(el, mod._computeDeckVolume(n) * mod._mainFade);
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
      this._volumeLimit = Math.min(100, Math.max(1, percent || 10)) / 100;
      if (this._volumeLimit === 1 && !this._CD.getSetting("audio:logVolume", true) &&
          !this._CD.getSetting("audio:crossfadeSec", 0)) return this._uninstallLogVolume();
      this._installLogVolume();
      for (const el of this._media?.keys() || []) el.volume = el.volume;
    },

    _uninstallLogVolume() {
      for (const restore of this._media?.values() || []) restore();
    },

    _isOverlapEnabled() {
      const CD = this._CD;
      if (!CD) return false;
      const sec = Number(CD.getSetting("audio:crossfadeSec", 0)) || 0;
      const mode = CD.getSetting("audio:crossfadeMode", "overlap");
      return sec > 0 && mode === "overlap";
    },

    _installCrossfadeCapture() {
      if (this._captureRestore) return;
      if (typeof URL === "undefined" || typeof MediaSource === "undefined" || typeof SourceBuffer === "undefined") return;
      const origCreate = URL.createObjectURL;
      const origAddSB = MediaSource.prototype.addSourceBuffer;
      const origAppend = SourceBuffer.prototype.appendBuffer;
      if (typeof origCreate !== "function" || typeof origAddSB !== "function" || typeof origAppend !== "function") return;

      const mod = this;
      const msInfo = new WeakMap(); // MediaSource -> { mimeType, chunks, bytes }
      const sbInfo = new WeakMap(); // SourceBuffer -> info
      const urlMap = new Map();     // blobUrl -> info
      this._mseUrls = urlMap;
      const MAX_BYTES = 120 * 1024 * 1024;

      URL.createObjectURL = function (obj) {
        const url = origCreate.apply(this, arguments);
        try {
          if (obj instanceof MediaSource && !obj.__cdShadow) {
            let info = msInfo.get(obj);
            if (!info) {
              info = { mimeType: "", chunks: [], bytes: 0 };
              msInfo.set(obj, info);
            }
            urlMap.set(url, new WeakRef(info));
            while (urlMap.size > 4) {
              const firstKey = urlMap.keys().next().value;
              urlMap.delete(firstKey);
            }
          }
        } catch {}
        return url;
      };

      // Revoking a URL does not detach an already attached MediaSource.
      // Keep only a weak reference in the bounded URL index.

      MediaSource.prototype.addSourceBuffer = function (mimeType) {
        const sb = origAddSB.apply(this, arguments);
        try {
          if (!this.__cdShadow) {
            let info = msInfo.get(this);
            if (!info) {
              info = { mimeType: "", chunks: [], bytes: 0 };
              msInfo.set(this, info);
            }
            info.mimeType = String(mimeType || "");
            info.sourceBuffer = new WeakRef(sb);
            sbInfo.set(sb, info);
          }
        } catch {}
        return sb;
      };

      SourceBuffer.prototype.appendBuffer = function (data) {
        let captured;
        try {
          if (mod._isOverlapEnabled()) {
            const info = sbInfo.get(this);
            if (info && data) {
              const bytes = data instanceof ArrayBuffer
                ? new Uint8Array(data)
                : ArrayBuffer.isView(data)
                  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                  : null;
              if (bytes && bytes.byteLength > 0 && info.bytes + bytes.byteLength <= MAX_BYTES) {
                // Deezer changes the time origin between segments, especially after seeking.
                captured = { info, chunk: { data: bytes.slice(), offset: this.timestampOffset, mode: this.mode } };
              } else if (bytes?.byteLength) info.truncated = true;
            }
          }
        } catch {}
        const result = origAppend.apply(this, arguments);
        if (captured) {
          captured.info.chunks.push(captured.chunk);
          captured.info.bytes += captured.chunk.data.byteLength;
        }
        return result;
      };

      this._captureRestore = () => {
        URL.createObjectURL = origCreate;
        MediaSource.prototype.addSourceBuffer = origAddSB;
        SourceBuffer.prototype.appendBuffer = origAppend;
        urlMap.clear();
        this._mseUrls = null;
        this._captureRestore = null;
      };
    },

    _uninstallCrossfadeCapture() {
      this._captureRestore?.();
    },

    _rememberSource(el) {
      if (el.tagName !== "AUDIO" || el === this._shadow?.audio || this._copies?.has(el)) return;
      this._sources.delete(el);
      this._sources.add(el);
      // Bound detached preload elements without displacing an active deck.
      for (const old of this._sources) {
        if (this._sources.size <= 6) break;
        if (old !== el && (old.paused || old.ended || !old.readyState)) this._sources.delete(old);
      }
      this._installLogVolume();
    },

    _watchPlayback() {
      if (typeof HTMLMediaElement === "undefined" || this._restorePlayback) return;
      const proto = HTMLMediaElement.prototype;
      const mod = this;
      const restore = [];
      for (const key of ["play", "load", "src"]) {
        const desc = Object.getOwnPropertyDescriptor(proto, key);
        const field = key === "src" ? "set" : "value";
        const native = desc?.[field];
        if (!desc?.configurable || typeof native !== "function") continue;
        function observe(...args) {
          try { mod._rememberSource(this); } catch {}
          return native.apply(this, args);
        }
        Object.defineProperty(proto, key, { ...desc, [field]: observe });
        restore.push(() => {
          if (Object.getOwnPropertyDescriptor(proto, key)?.[field] === observe) Object.defineProperty(proto, key, desc);
        });
      }
      this._restorePlayback = () => {
        for (const undo of restore) undo();
        this._sources.clear();
        this._restorePlayback = null;
      };
    },

    _transitionStatus(message) {
      if (this._lastTransition === message) return;
      this._lastTransition = message;
      this._CD?._pushLog?.("crossfade", [message]);
      if (this._statusEl) this._statusEl.textContent = message;
    },

    _transitions: [],
    _recordTransition(title, result) {
      const line = `${title} — ${result}`;
      this._transitions.unshift(line);
      this._transitions.length = Math.min(10, this._transitions.length);
      this._CD?._pushLog?.("crossfade", [line]);
      if (this._historyEl) this._historyEl.textContent = this._transitions.join("\n");
    },

    _bufferReport(main, sh) {
      const ranges = el => {
        try {
          const r = el?.buffered;
          if (!r?.length) return "пусто";
          return Array.from({ length: Math.min(3, r.length) }, (_, n) => {
            const i = r.length - 1 - n;
            return r.start(i).toFixed(2) + "–" + r.end(i).toFixed(2);
          }).reverse().join(", ");
        } catch { return "недоступно"; }
      };
      const info = this._mseUrls?.get(sh.sourceUrl)?.deref();
      const params = sb => {
        try {
          return sb ? sb.mode + ", сдвиг " + sb.timestampOffset.toFixed(2) : "нет данных";
        } catch { return "недоступно"; }
      };
      return [
        "Позиция " + main.currentTime.toFixed(2) + " с. Основной " + ranges(main) + " с (" + params(info?.sourceBuffer?.deref()) + ")",
        "Копия " + ranges(sh.audio) + " с (" + params(sh.buffer) + ")",
        "Фрагментов " + (info?.chunks.length ?? 0) + (info?.truncated ? ", превышен лимит памяти" : "")
      ].join(" · ");
    },

    _findActiveAudio(position = this._lastPosition) {
      if (typeof document === "undefined") return null;
      const candidates = new Set([...document.querySelectorAll("audio"), ...this._sources]);
      let best = null, score = -1;
      for (const el of candidates) {
        if (this._copies?.has(el) || el === this._shadow?.audio || el.ended || el.error || !(el.currentSrc || el.src)) continue;
        const playing = !el.paused && el.readyState >= 2;
        const delta = Math.abs(el.currentTime - position);
        const rank = (playing ? 8 : 0) + (!el.muted ? 2 : 0) +
          (Number.isFinite(delta) ? 4 / (1 + delta) : 0);
        if (rank >= score) { best = el; score = rank; }
      }
      return best;
    },

    _computeDeckVolume(linearLevel) {
      const clamped = Math.max(0, Math.min(1, Number(linearLevel) || 0));
      const limited = clamped * this._volumeLimit;
      const exp = this._CD?.getSetting("audio:logVolumeExp", 2.5) || 2.5;
      return this._CD?.getSetting("audio:logVolume", true) ? AudioMath.curveVolume(limited, exp) : limited;
    },

    _applyFade(norm, fade, current) {
      // Apply the fade after the volume curve. Deezer keeps the user's slider
      // value, including any manual changes made during the transition.
      const active = fade < 1 && this._findActiveAudio();
      const direct = active && this._media?.has(active);
      const gain = direct ? fade : 1;
      if (this._mainFade !== gain) {
        this._mainFade = gain;
        for (const el of this._media?.keys() || []) el.volume = el.volume;
      }
      this._CD.volume.apply("audio", norm * (direct ? 1 : fade), current);
    },

    _stopShadowDeck() {
      const sh = this._shadow;
      if (!sh) return;
      this._shadow = null;
      if (sh.fading && sh.title) {
        const seconds = Math.max(0, Math.min(sh.duration, sh.audio.currentTime - sh.confirmedAt));
        this._recordTransition(sh.title, sh.confirmed ?
          `наложение ${seconds.toFixed(1)} с` : "совместное воспроизведение не подтверждено");
      }
      try { sh.audio.pause(); } catch {}
      try { sh.audio.removeAttribute("src"); sh.audio.load(); } catch {}
      if (sh.objectUrl && typeof URL !== "undefined") {
        try { URL.revokeObjectURL(sh.objectUrl); } catch {}
      }
    },

    _armShadowDeck(trackId, mainAudio) {
      if (!mainAudio || typeof Audio === "undefined") return;
      if (this._shadow && this._shadow.trackId === trackId) return;
      this._stopShadowDeck();

      const src = mainAudio.currentSrc || mainAudio.src || "";
      if (!src) return;
      const mse = this._mseUrls?.get(src)?.deref();
      const audio = new Audio();
      this._copies ??= new WeakSet();
      this._copies.add(audio);
      audio.preload = "auto";
      audio.volume = 0;

      const state = {
        trackId,
        sourceUrl: src,
        audio,
        objectUrl: "",
        ready: false,
        fading: false,
        starting: false,
        started: false
      };
      this._shadow = state;
      const failed = () => {
        if (this._shadow !== state) return;
        this._overlapTriggeredFor = trackId;
        this._transitionStatus("Ошибка буфера копии. Использовано затухание.");
        this._stopShadowDeck();
      };
      audio.addEventListener?.("error", failed, { once: true });

      if (mse && mse.mimeType && mse.chunks.length > 0 && typeof MediaSource !== "undefined") {
        try {
          const ms = new MediaSource();
          ms.__cdShadow = true;
          const objUrl = URL.createObjectURL(ms);
          state.objectUrl = objUrl;
          ms.addEventListener("sourceopen", () => {
            if (this._shadow !== state) return;
            try {
              const sb = ms.addSourceBuffer(mse.mimeType);
              state.buffer = sb;
              let i = 0;
              const next = () => {
                if (this._shadow !== state || sb.updating || state.starting) return;
                if (i >= mse.chunks.length) {
                  state.ready = true;
                  return;
                }
                state.ready = false;
                try {
                  const chunk = mse.chunks[i++];
                  if (sb.mode !== chunk.mode) sb.mode = chunk.mode;
                  if (sb.timestampOffset !== chunk.offset) sb.timestampOffset = chunk.offset;
                  sb.appendBuffer(chunk.data);
                } catch {
                  failed();
                }
              };
              // Keep accepting late segments until the required interval is buffered.
              state.refresh = next;
              state.finish = () => {
                if (ms.readyState === "open" && !sb.updating) ms.endOfStream();
              };
              sb.addEventListener("error", failed);
              sb.addEventListener("updateend", next);
              next();
            } catch {
              failed();
            }
          }, { once: true });
          audio.src = objUrl;
          return;
        } catch {
          failed();
          return;
        }
      }

      // Direct playable URL / Blob fallback (non-MSE)
      if (!src.startsWith("blob:") || !this._mseUrls?.has(src)) {
        audio.addEventListener("canplay", () => {
          if (this._shadow === state) state.ready = true;
        }, { once: true });
        audio.src = src;
      }
    },

    _startShadow(sh, mainAudio, remaining) {
      // Keep the copy silent until play() succeeds and the next sample confirms A.
      try {
        const pos = mainAudio.currentTime;
        if (sh.objectUrl) {
          const ranges = sh.audio.buffered;
          const mediaLeft = mainAudio.duration - pos;
          const needed = mediaLeft > 0 && Math.abs(mediaLeft - remaining) <= 1.5 ? mediaLeft : remaining;
          let available = 0;
          for (let i = 0; i < ranges.length; i++) {
            if (ranges.start(i) <= pos && ranges.end(i) > pos) available = ranges.end(i) - pos;
          }
          if (available <= 0.2 || available < needed - 0.2) {
            const report = this._bufferReport(mainAudio, sh);
            this._transitionStatus(`Ожидание конца трека. Доступно ${available.toFixed(1)} из ${needed.toFixed(1)} с. ${report}`);
            if (!sh.reported) {
              sh.reported = true;
              this._CD.diag("crossfade", report);
            }
            return;
          }
          sh.end = pos + Math.min(available, needed);
          sh.finish?.();
        }
        this._overlapTriggeredFor = sh.trackId;
        sh.starting = true;
        sh.deadline = Date.now() + Math.min(1500, remaining * 1000);
        sh.audio.currentTime = pos;
        sh.seekPosition = pos;
        sh.audio.play().then(
          () => { if (this._shadow === sh) sh.started = true; },
          () => {
            if (this._shadow !== sh) return;
            this._transitionStatus("Плеер отклонил запуск копии. Использовано затухание.");
            this._stopShadowDeck();
          }
        );
      } catch {
        this._transitionStatus("Не удалось запустить копию. Использовано затухание.");
        this._stopShadowDeck();
      }
    },

    _updateShadow(st, remaining, duration, norm, smooth) {
      const CD = this._CD;
      let sh = this._shadow;
      if (!sh?.fading) {
        if (!st.playing || remaining > duration + this._prepareAhead || remaining <= 0.2) {
          if (sh && !sh.ready && remaining <= 0.2) {
            this._transitionStatus("Буфер копии не успел загрузиться. Использовано затухание.");
          }
          if (sh) this._stopShadowDeck();
          return false;
        }
        if (!sh && this._overlapTriggeredFor === st.song.id) return false;
        const main = this._findActiveAudio();
        if (!main || main.paused || main.muted || !Number.isFinite(st.volume)) {
          this._transitionStatus(!main ? "Не найден источник звука." :
            !Number.isFinite(st.volume) ? "Недоступна громкость плеера." : "Источник на паузе или без звука.");
          if (sh) this._stopShadowDeck();
          return false;
        }
        if (sh && sh.sourceUrl !== (main.currentSrc || main.src)) this._stopShadowDeck();
        this._armShadowDeck(st.song.id, main);
        sh = this._shadow;
        if (sh?.ready && !sh.starting) sh.refresh?.();
        if (!sh?.ready || remaining > duration) {
          this._transitionStatus(sh?.ready ? "Копия подготовлена." :
            sh?.objectUrl ? "Ожидание буфера копии." : "Копия источника не готова.");
          return false;
        }
        if (!sh.starting) {
          this._startShadow(sh, main, remaining);
          return false;
        }
        if (Date.now() >= sh.deadline || sh.audio.ended) {
          this._transitionStatus("Копия не успела синхронизироваться. Использовано затухание.");
          this._stopShadowDeck();
          return false;
        }
        if (!sh.started || sh.audio.seeking || sh.audio.currentTime <= sh.seekPosition) return false;
        const drift = main.currentTime - sh.audio.currentTime;
        if (sh.audio.paused || !Number.isFinite(drift) || Math.abs(drift) > 0.35) {
          this._transitionStatus("Копия отстала от плеера. Использовано затухание.");
          this._stopShadowDeck();
          return false;
        }
        // Correct startup latency while silent. Seeking again would restart buffering.
        const rate = main.playbackRate || 1;
        const syncing = Math.abs(drift) > 0.012;
        try {
          const correction = syncing ? Math.max(-0.4, Math.min(0.4, drift / 0.12)) : 0;
          if (sh.audio.playbackRate !== rate + correction) sh.audio.playbackRate = rate + correction;
        } catch {
          this._stopShadowDeck();
          return false;
        }
        if (syncing) return false;
        sh.start = sh.audio.currentTime;
        sh.duration = sh.end == null ? remaining : sh.end - sh.start;
        const copyLeft = sh.audio.duration - sh.start;
        if (copyLeft > 0) sh.duration = Math.min(sh.duration, copyLeft);
        if (sh.duration <= 0.2) {
          this._stopShadowDeck();
          return false;
        }
        sh.deadline = Date.now() + sh.duration * 1000 + 500;
        sh.norm = norm;
        sh.initial = AudioMath.fadeOutFactor(1 - remaining / duration, smooth);
        try {
          if (!CD.dz.next()) {
            this._transitionStatus("Плеер не переключил трек.");
            this._stopShadowDeck();
            return false;
          }
        } catch {
          this._stopShadowDeck();
          return false;
        }
        sh.fading = true;
        sh.title = st.song.title || st.song.id;
        this._attempt = null;
        sh.waiting = true;
        // Silence the original before raising the copy's volume in _fadeShadow.
        if (this._media?.has(main)) this._applyFade(norm, 0, st.volume);
        this._transitionStatus("Копия играет. Ожидание следующего трека.");
      }

      return this._fadeShadow(sh, st.volume, smooth);
    },

    _fadeShadow(sh, current, smooth) {
      const progress = Math.max(0, (sh.audio.currentTime - sh.start) / sh.duration);
      if (progress >= 1 || sh.audio.ended || sh.audio.paused || Date.now() >= sh.deadline) {
        this._stopShadowDeck();
        return false;
      }
      const volume = this._CD.volume;
      const base = current == null || volume.owns(current) ? volume.base : current;
      const level = this._computeDeckVolume(base * sh.norm * volume.sleep);
      // Deezer may temporarily mute or replace the outgoing element during next().
      const main = this._findActiveAudio();
      if (main && !main.paused && !sh.waiting && !this._pendingFadeIn) sh.audio.muted = Boolean(main.muted);
      sh.audio.volume = level * sh.initial * AudioMath.fadeOutFactor(progress, smooth);
      if (sh.incomingId && !sh.confirmed && main && !main.paused && !main.muted &&
          main.readyState >= 2 && main.volume > 0 && !sh.audio.muted && sh.audio.volume > 0 &&
          !this._pendingFadeIn && this._fadeIn) {
        if (main.currentTime > sh.previousMain && sh.audio.currentTime > sh.previousCopy) {
          sh.confirmed = true;
          sh.confirmedAt = sh.audio.currentTime;
          this._transitionStatus("Оба плеера воспроизводят одновременно.");
          this._CD.diag("crossfade", "overlap", sh.audio.currentTime, main.currentTime);
        }
        sh.previousMain = main.currentTime;
        sh.previousCopy = sh.audio.currentTime;
      }
      return sh.waiting;
    },

    _watchAudioPopover() {
      const tryInject = (root) => {
        if (!root || root.nodeType !== 1) return;
        if (root.tagName === "AUDIO" || root.querySelector?.("audio")) this._installLogVolume();
        const candidates = root.matches?.('[role="dialog"], [role="menu"], [data-testid*="popover"], [class*="popper"], [class*="popover"]')
          ? [root]
          : [...(root.querySelectorAll?.('[role="dialog"], [role="menu"], [data-testid*="popover"], [class*="popper"], [class*="popover"]') || [])];
        if (!candidates.length) candidates.push(root);

        for (const box of candidates) {
          if (box.querySelector(".cd-audio-pop-ext")) continue;
          const txt = (box.textContent || "").toLowerCase();
          const isAudioPop =
            (txt.includes("качество аудио") && (txt.includes("нормализовать") || txt.includes("стандартное"))) ||
            (txt.includes("audio quality") && (txt.includes("normalize") || txt.includes("standard")));
          if (!isAudioPop) continue;
          // Target the innermost container holding the audio quality options
          const inner = box.querySelector('[role="dialog"], [data-testid*="popover"]') || box;
          if (inner.querySelector(".cd-audio-pop-ext")) continue;
          this._mountPopoverSection(inner);
          break;
        }
      };

      this._popObserver = this._CD.on("dom:changes", (mutations) => {
        if (this._media?.size && [...this._media.keys()].some(el => !el.isConnected && !this._sources.has(el))) this._installLogVolume();
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            tryInject(node);
          }
        }
      });

    },

    _mountPopoverSection(container) {
      const CD = this._CD;
      container.classList.add("cd-audio-pop-host");

      const ext = document.createElement("div");
      ext.className = "cd-audio-pop-ext";
      const eqOn = CD.getSetting("audio:eqEnabled", false) === true;
      const cfOn = (Number(CD.getSetting("audio:crossfadeSec", 0)) || 0) > 0;
      const curPreset = CD.getSetting("audio:eqPreset", "flat");
      const gains = AudioMath.sanitizeEqGains(CD.getSetting("audio:eqGains", AudioMath.EQ_PRESETS.flat.gains));
      const recoOn = CD.isEnabled("reco");

      const presetOpts =
        Object.entries(AudioMath.EQ_PRESETS)
          .map(([k, p]) => `<option value="${k}" ${curPreset === k ? "selected" : ""}>${p.label}</option>`)
          .join("") + `<option value="custom" ${curPreset === "custom" ? "selected" : ""}>Свой</option>`;

      ext.innerHTML = `
        <div class="cd-audio-pop-row">
          <span>Плавные переходы</span>
          <label class="cd-switch"><input type="checkbox" id="cd-pop-cf-on" ${cfOn ? "checked" : ""}><span class="cd-slider"></span></label>
        </div>
        <div class="cd-audio-pop-row">
          <span>Моя волна (микс)</span>
          <label class="cd-switch"><input type="checkbox" id="cd-pop-wave-on" ${recoOn ? "checked" : ""}><span class="cd-slider"></span></label>
        </div>
        <div class="cd-audio-pop-grid" id="cd-pop-wave-btns" style="display:${recoOn ? "grid" : "none"}">
          <button type="button" class="cd-audio-pop-btn" data-wave="foryou">Для тебя</button>
          <button type="button" class="cd-audio-pop-btn" data-wave="discovery">Открытия</button>
          <button type="button" class="cd-audio-pop-btn" data-wave="seed">От трека</button>
          <button type="button" class="cd-audio-pop-btn" id="cd-pop-wave-cfg">Настроить</button>
        </div>
        <div style="border-top:1px solid rgba(128,128,128,0.16);padding-top:10px;display:flex;flex-direction:column;gap:8px">
          <div class="cd-audio-pop-row">
            <span>Эквалайзер</span>
            <label class="cd-switch"><input type="checkbox" id="cd-pop-eq-on" ${eqOn ? "checked" : ""}><span class="cd-slider"></span></label>
          </div>
          <div class="cd-pop-eq-mini" id="cd-pop-eq-mini" style="display:${eqOn ? "flex" : "none"}">
            <div class="cd-audio-pop-ctrl">
              <select class="cd-audio-pop-select" id="cd-pop-eq-preset">${presetOpts}</select>
              <button type="button" class="cd-audio-pop-btn" id="cd-pop-eq-open">График</button>
            </div>
            <div class="cd-pop-eq-sliders" id="cd-pop-eq-sliders"></div>
          </div>
        </div>
      `;

      const reposition = () => requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));

      // Inline 10-band vertical sliders (PulseSync-style)
      const slidersHost = ext.querySelector("#cd-pop-eq-sliders");
      const miniRanges = [];
      AudioMath.EQ_FREQS.forEach((freq, i) => {
        const col = document.createElement("div");
        col.className = "cd-pop-eq-col";
        const lbl = freq >= 1000 ? `${freq / 1000}k` : String(freq);
        col.innerHTML = `
          <input type="range" class="cd-pop-eq-vrange" min="-12" max="12" step="1" value="${gains[i]}" title="${lbl} Hz">
          <span class="cd-pop-eq-hz">${lbl}</span>
        `;
        const rng = col.querySelector("input");
        miniRanges.push(rng);
        rng.addEventListener("input", () => {
          const next = AudioMath.sanitizeEqGains(miniRanges.map((r) => Number(r.value)));
          CD.setSetting("audio:eqGains", next);
          CD.setSetting("audio:eqPreset", "custom");
          ext.querySelector("#cd-pop-eq-preset").value = "custom";
          this._syncEq();
        });
        rng.addEventListener("dblclick", () => {
          rng.value = "0";
          rng.dispatchEvent(new Event("input"));
        });
        slidersHost.appendChild(col);
      });

      ext.querySelector("#cd-pop-cf-on").addEventListener("change", (e) => {
        CD.setSetting("audio:crossfadeSec", e.target.checked ? 4 : 0);
        this._reapplyLogVolume();
        CD.toast(e.target.checked ? "Плавные переходы включены (4 сек)" : "Плавные переходы выключены");
      });

      const eqMini = ext.querySelector("#cd-pop-eq-mini");
      ext.querySelector("#cd-pop-eq-on").addEventListener("change", (e) => {
        CD.setSetting("audio:eqEnabled", e.target.checked);
        eqMini.style.display = e.target.checked ? "flex" : "none";
        this._syncEq();
        reposition();
      });
      ext.querySelector("#cd-pop-eq-preset").addEventListener("change", (e) => {
        const p = AudioMath.EQ_PRESETS[e.target.value];
        if (!p) return;
        const next = AudioMath.sanitizeEqGains(p.gains);
        CD.setSetting("audio:eqPreset", e.target.value);
        CD.setSetting("audio:eqGains", next);
        next.forEach((g, i) => {
          if (miniRanges[i]) miniRanges[i].value = String(g);
        });
        this._syncEq();
      });
      ext.querySelector("#cd-pop-eq-open").addEventListener("click", (e) => {
        e.stopPropagation();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
        setTimeout(() => CD.openPanel("equalizer"), 0);
      });

      const waveBtns = ext.querySelector("#cd-pop-wave-btns");
      ext.querySelector("#cd-pop-wave-on").addEventListener("change", (e) => {
        CD.setEnabled("reco", e.target.checked);
        waveBtns.style.display = e.target.checked ? "grid" : "none";
        CD.toast(e.target.checked ? "Моя волна включена" : "Моя волна отключена");
        reposition();
      });
      waveBtns.querySelectorAll("button[data-wave]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const reco = CD.modules.get("reco");
          if (reco?.active) {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
            reco.generateMix(btn.dataset.wave);
          }
        });
      });
      ext.querySelector("#cd-pop-wave-cfg").addEventListener("click", (e) => {
        e.stopPropagation();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
        setTimeout(() => CD.openPanel("mixes"), 0);
      });

      container.appendChild(ext);
      reposition();
    },

    _syncEq() {
      const CD = this._CD;
      const enabled = CD.getSetting("audio:eqEnabled", false) === true;
      if (!enabled) {
        this._resetEqGains(false);
        return;
      }
      const gains = AudioMath.sanitizeEqGains(CD.getSetting("audio:eqGains", AudioMath.EQ_PRESETS.flat.gains));

      const audioEl = this._findActiveAudio();
      if (!audioEl) return;

      if (this._eqAudioEl !== audioEl) {
        const src = audioEl.currentSrc || audioEl.src || "";
        // Wait until an actual same-origin/MSE audio stream is loaded (never hijack empty <audio> before playback)
        const isSafeOrigin =
          Boolean(src) &&
          (src.startsWith("blob:") ||
            src.startsWith(location.origin) ||
            Boolean(audioEl.crossOrigin));
        if (!src) return;
        if (!isSafeOrigin) {
          if (!this._eqWarnedCors) {
            this._eqWarnedCors = true;
            CD.toast("Эквалайзер активен на полных треках (на превью отключён во избежание потери звука)");
          }
          return;
        }
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          if (!this._eqCtx) this._eqCtx = new AudioCtx();
          if (this._eqCtx.state === "suspended") this._eqCtx.resume().catch(() => {});
          this._eqSource = this._eqCtx.createMediaElementSource(audioEl);
          this._eqFilters = AudioMath.EQ_FREQS.map((freq, idx) => {
            const f = this._eqCtx.createBiquadFilter();
            f.type = idx === 0 ? "lowshelf" : idx === AudioMath.EQ_FREQS.length - 1 ? "highshelf" : "peaking";
            f.frequency.value = freq;
            f.Q.value = 1.4;
            f.gain.value = gains[idx];
            return f;
          });
          let prev = this._eqSource;
          for (const f of this._eqFilters) {
            prev.connect(f);
            prev = f;
          }
          prev.connect(this._eqCtx.destination);
          this._eqAudioEl = audioEl;
        } catch {
          return;
        }
      }

      if (this._eqCtx?.state === "suspended") this._eqCtx.resume().catch(() => {});
      this._eqFilters.forEach((f, i) => {
        if (f.gain.value !== gains[i]) f.gain.value = gains[i];
      });
    },

    _resetEqGains() {
      if (this._eqFilters?.length) {
        this._eqFilters.forEach((f) => {
          try { if (f.gain.value !== 0) f.gain.value = 0; } catch {}
        });
      }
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
    },

    async _analyzeLocalFiles(files, statusEl) {
      if (this._analyzing || !files?.length) return;
      this._analyzing = true;
      const CD = this._CD;
      const map = { ...this._getLocalGainMap() };
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();

      try {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          statusEl.textContent = `Анализ (${i + 1}/${files.length}): ${f.name}...`;
          try {
            const buf = await f.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(buf);
            let sumSq = 0;
            let count = 0;
            for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
              const data = audioBuf.getChannelData(ch);
              for (let j = 0; j < data.length; j += 4) {
                sumSq += data[j] * data[j];
                count++;
              }
            }
            const rms = Math.sqrt(sumSq / Math.max(1, count));
            const db = 20 * Math.log10(Math.max(1e-6, rms));
            // Approximate LUFS adjustment relative to -14 dBFS RMS target
            const gainDb = Math.max(-14, Math.min(10, -14 - db));
            const cleanName = f.name.replace(/\.[^.]+$/, "").toLowerCase();
            map[cleanName] = Number(gainDb.toFixed(2));
          } catch {}
        }
        CD.setSetting("audio:localGains", map);
        statusEl.textContent = `Готово! Проанализировано файлов: ${files.length}.`;
        CD.toast(`Анализ громкости завершён (${files.length} файлов).`);
      } finally {
        ctx.close().catch(() => {});
        this._analyzing = false;
      }
    },

    _profiles(el) {
      const CD = this._CD;
      const defaults = { logVolume: true, logVolumeExp: 2.5, eqEnabled: false, eqGains: AudioMath.EQ_PRESETS.flat.gains,
        eqPreset: "flat", normalize: false, targetLufs: -14, crossfadeSec: 0, crossfadeMode: "overlap", smoothCurve: true };
      const card = document.createElement("div");
      card.className = "cd-card";
      card.innerHTML = '<div class="cd-card-title">Профили звука</div><p class="cd-muted">Эквалайзер, кривая, нормализация и переходы. Положение громкости сохраняется отдельно в плеере.</p>';
      for (const [id, label] of [["headphones", "Наушники"], ["speakers", "Колонки"], ["other", "Другой"]]) {
        const key = "audio:profile:" + id;
        const row = document.createElement("div");
        row.className = "cd-row";
        row.style.cssText = "flex-wrap:wrap;margin-top:10px";
        row.innerHTML = '<span style="flex:1"></span><button class="cd-btn secondary">Сохранить</button><button class="cd-btn">Применить</button>';
        row.firstChild.textContent = label;
        const [save, load] = row.querySelectorAll("button");
        load.disabled = !CD.getSetting(key, null);
        save.onclick = () => {
          const values = {};
          for (const [k, fallback] of Object.entries(defaults)) values[k] = CD.getSetting("audio:" + k, fallback);
          CD.setSetting(key, values);
          load.disabled = false;
          CD.toast("Сохранён профиль «" + label + "»");
        };
        load.onclick = () => {
          const values = CD.getSetting(key, {});
          for (const [k, fallback] of Object.entries(defaults)) CD.setSetting("audio:" + k, values[k] ?? fallback);
          this._reapplyLogVolume();
          this._syncEq();
          this._render(el);
          CD.toast("Применён профиль «" + label + "»");
        };
        card.appendChild(row);
      }
      el.appendChild(card);
    },

    _render(el) {
      const CD = this._CD;
      el.innerHTML = "";

      const volCard = document.createElement("div");
      volCard.className = "cd-card";
      volCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Громкость</div>`;
      CD.renderSettingsSchema(volCard, [
        {
          key: "audio:limitPercent", type: "range", min: 1, max: 100, step: 1, unit: "%", default: 10,
          label: "Предел громкости",
          hint: "При 10% весь ползунок охватывает прежние 0–10%. Увеличивай предел постепенно. Он общий для всех профилей.",
          onChange: () => this._reapplyLogVolume()
        },
        {
          key: "audio:logVolume",
          type: "toggle",
          label: "Степенная кривая громкости",
          hint: "Без кривой шкала линейная. Предел громкости остаётся в силе.",
          default: true,
          onChange: () => this._reapplyLogVolume()
        },
        {
          key: "audio:logVolumeExp",
          type: "range",
          label: "Плавность кривой",
          hint: "1 — линейная шкала. Чем выше значение, тем тише середина шкалы.",
          min: 1,
          max: 3.5,
          step: 0.1,
          unit: "x",
          default: 2.5,
          onChange: () => this._reapplyLogVolume()
        }
      ]);
      el.appendChild(volCard);
      this._profiles(el);

      const cfCard = document.createElement("div");
      cfCard.className = "cd-card";
      cfCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Кроссфейд</div>`;
      CD.renderSettingsSchema(cfCard, [
        {
          key: "audio:crossfadeMode",
          type: "select",
          label: "Переход между треками",
          hint: "Наложение: два трека звучат вместе на стыке (как в Spotify / Яндекс Музыке)",
          default: "overlap",
          options: [
            { value: "overlap", label: "Наложение треков (кроссфейд)" },
            { value: "fade", label: "Плавное затухание без наложения" }
          ]
        },
        {
          key: "audio:crossfadeSec",
          type: "range",
          label: "Длительность",
          hint: "Сколько секунд два трека звучат вместе (0 с — выключено)",
          min: 0,
          max: 12,
          step: 0.5,
          unit: " с",
          onChange: () => this._reapplyLogVolume(),
          default: 0
        },
        {
          key: "audio:smoothCurve",
          type: "toggle",
          label: "Громкость при переходе: ровнее (Equal-Power)",
          hint: "Меньше проседает громкость в середине перехода (cos/sin)",
          default: true
        }
      ]);
      el.appendChild(cfCard);

      const normCard = document.createElement("div");
      normCard.className = "cd-card";
      normCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Нормализация громкости и качество</div>`;
      CD.renderSettingsSchema(normCard, [
        { key: "audio:normalize", type: "toggle", label: "Нормализация громкости треков", hint: "Приводит громкость к единому уровню по метаданным GAIN Deezer и локальному анализу", default: false },
        { key: "audio:targetLufs", type: "range", label: "Целевой уровень громкости", min: -18, max: -10, step: 1, unit: " LUFS", default: -14 },
        { key: "audio:showCodec", type: "toggle", label: "Показывать бейдж кодека и качества", hint: "FLAC / MP3 320 / MP3 128 в левом нижнем углу", default: true }
      ]);

      const analyzeBox = document.createElement("div");
      analyzeBox.className = "cd-schema";
      analyzeBox.innerHTML = `
        <div class="cd-row cd-schema-row">
          <div class="cd-field-copy">
            <div class="cd-field-label">Фоновый анализ локальных треков</div>
            <div class="cd-muted" id="cd-analyze-status">Если у загруженных MP3/FLAC нет данных громкости — проанализируйте их здесь</div>
          </div>
          <button type="button" class="cd-btn secondary" id="cd-analyze-btn">Выбрать файлы</button>
          <input type="file" id="cd-analyze-input" accept="audio/*" multiple style="display:none">
        </div>
      `;
      const fileInp = analyzeBox.querySelector("#cd-analyze-input");
      const statusEl = analyzeBox.querySelector("#cd-analyze-status");
      analyzeBox.querySelector("#cd-analyze-btn").addEventListener("click", () => fileInp.click());
      fileInp.addEventListener("change", () => this._analyzeLocalFiles(fileInp.files, statusEl));
      normCard.appendChild(analyzeBox);
      el.appendChild(normCard);
    },

    _renderEq(el) {
      const CD = this._CD;
      el.innerHTML = "";
      const eqCard = document.createElement("div");
      eqCard.className = "cd-card";
      eqCard.innerHTML = `
        <div class="cd-row">
          <div class="cd-field-copy">
            <div class="cd-card-title">Графический эквалайзер (10 полос)</div>
            <div class="cd-muted" style="margin-top:2px">Двойной клик по полосе сбрасывает её в 0 dB · доступен также в меню «Качество аудио»</div>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <button type="button" class="cd-btn secondary" id="cd-eq-reset">Сброс</button>
            <label class="cd-switch"><input type="checkbox" id="cd-eq-toggle" ${CD.getSetting("audio:eqEnabled", false) ? "checked" : ""}><span class="cd-slider"></span></label>
          </div>
        </div>
      `;

      const presetBar = document.createElement("div");
      presetBar.className = "cd-eq-presets";
      const curPreset = CD.getSetting("audio:eqPreset", "flat");
      const pillBtns = new Map();
      for (const [key, p] of Object.entries(AudioMath.EQ_PRESETS)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cd-eq-pill" + (curPreset === key ? " active" : "");
        b.textContent = p.label;
        b.dataset.preset = key;
        pillBtns.set(key, b);
        presetBar.appendChild(b);
      }
      eqCard.appendChild(presetBar);

      const graphWrap = document.createElement("div");
      graphWrap.className = "cd-eq-graph-wrap";
      const svgNS = "http://www.w3.org/2000/svg";
      graphWrap.innerHTML = `
        <svg class="cd-eq-svg" viewBox="0 0 500 84" preserveAspectRatio="none">
          <defs>
            <linearGradient id="cdEqFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#a238ff" stop-opacity="0.34"></stop>
              <stop offset="100%" stop-color="#a238ff" stop-opacity="0.02"></stop>
            </linearGradient>
          </defs>
          <line x1="0" y1="12" x2="500" y2="12" stroke="currentColor" stroke-opacity="0.08" stroke-dasharray="3 3"></line>
          <line x1="0" y1="42" x2="500" y2="42" stroke="currentColor" stroke-opacity="0.18"></line>
          <line x1="0" y1="72" x2="500" y2="72" stroke="currentColor" stroke-opacity="0.08" stroke-dasharray="3 3"></line>
          <path id="cd-eq-area" fill="url(#cdEqFill)"></path>
          <path id="cd-eq-line" fill="none" stroke="#a238ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
          <g id="cd-eq-dots"></g>
        </svg>
        <div class="cd-eq-bands" id="cd-eq-bands"></div>
      `;
      eqCard.appendChild(graphWrap);

      const linePath = graphWrap.querySelector("#cd-eq-line");
      const areaPath = graphWrap.querySelector("#cd-eq-area");
      const dotsGroup = graphWrap.querySelector("#cd-eq-dots");
      const bandsWrap = graphWrap.querySelector("#cd-eq-bands");

      const drawCurve = (vals) => {
        const pts = vals.map((g, i) => ({
          x: 25 + i * 50,
          y: 42 - (g / 12) * 30
        }));
        let d = `M ${pts[0].x} ${pts[0].y}`;
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i];
          const p1 = pts[i + 1];
          const mx = (p0.x + p1.x) / 2;
          d += ` C ${mx} ${p0.y}, ${mx} ${p1.y}, ${p1.x} ${p1.y}`;
        }
        linePath.setAttribute("d", d);
        areaPath.setAttribute("d", `${d} L ${pts[pts.length - 1].x} 84 L ${pts[0].x} 84 Z`);
        if (dotsGroup) {
          dotsGroup.innerHTML = pts
            .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3.2" fill="#a238ff" stroke="var(--cd-bg)" stroke-width="1.5"></circle>`)
            .join("");
        }
      };

      const gains = AudioMath.sanitizeEqGains(CD.getSetting("audio:eqGains", AudioMath.EQ_PRESETS.flat.gains));
      const rangeEls = [];
      const dbEls = [];

      const updatePills = (activeKey) => {
        for (const [k, b] of pillBtns.entries()) {
          b.classList.toggle("active", k === activeKey);
        }
      };

      const applyGains = (next, presetKey) => {
        const clean = AudioMath.sanitizeEqGains(next);
        CD.setSetting("audio:eqGains", clean);
        CD.setSetting("audio:eqPreset", presetKey);
        updatePills(presetKey);
        clean.forEach((g, i) => {
          rangeEls[i].value = String(g);
          dbEls[i].textContent = `${g > 0 ? "+" : ""}${g}`;
        });
        drawCurve(clean);
        this._syncEq();
      };

      AudioMath.EQ_FREQS.forEach((freq, i) => {
        const col = document.createElement("div");
        col.className = "cd-eq-col";
        const lbl = freq >= 1000 ? `${freq / 1000}k` : String(freq);
        col.innerHTML = `
          <span class="cd-eq-db">${gains[i] > 0 ? "+" : ""}${gains[i]}</span>
          <input type="range" class="cd-eq-vrange" min="-12" max="12" step="1" value="${gains[i]}" aria-label="${lbl} Hz">
          <span class="cd-eq-hz">${lbl}</span>
        `;
        const rng = col.querySelector("input");
        const dbEl = col.querySelector(".cd-eq-db");
        rangeEls.push(rng);
        dbEls.push(dbEl);
        rng.addEventListener("input", () => {
          const next = rangeEls.map((r) => Number(r.value));
          applyGains(next, "custom");
        });
        rng.addEventListener("dblclick", () => {
          const next = rangeEls.map((r) => Number(r.value));
          next[i] = 0;
          applyGains(next, "custom");
        });
        bandsWrap.appendChild(col);
      });

      drawCurve(gains);

      for (const [key, b] of pillBtns.entries()) {
        b.addEventListener("click", () => {
          applyGains(AudioMath.EQ_PRESETS[key].gains, key);
          if (!CD.getSetting("audio:eqEnabled", false)) {
            CD.setSetting("audio:eqEnabled", true);
            eqCard.querySelector("#cd-eq-toggle").checked = true;
            this._syncEq();
          }
        });
      }

      eqCard.querySelector("#cd-eq-toggle").addEventListener("change", (e) => {
        CD.setSetting("audio:eqEnabled", e.target.checked);
        this._syncEq();
      });
      eqCard.querySelector("#cd-eq-reset").addEventListener("click", () => {
        applyGains(AudioMath.EQ_PRESETS.flat.gains, "flat");
      });

      el.appendChild(eqCard);
    }
  });
