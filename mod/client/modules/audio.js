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

    /** Perceptually uniform logarithmic volume curve (maps slider 0..1 to audio amplitude 0..1). */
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
    _baseVolume: null,
    _lastAppliedVol: null,
    _lastTrackId: "",
    _fadeInUntil: 0,
    _badge: null,
    _badgeWrap: null,
    _analyzing: false,
    _eqCtx: null,
    _eqSource: null,
    _eqAudioEl: null,
    _eqFilters: [],
    _eqWarnedCors: false,
    _origVolDesc: null,
    _volPatched: false,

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
      this._installLogVolume();

      CD.registerTab("audio", {
        title: "Аудио и кроссфейд",
        group: "Аудио и плеер",
        order: 10,
        render: (el) => this._render(el)
      });

      this._timer = setInterval(() => this._tick(), 120);
    },

    teardown(CD) {
      clearInterval(this._timer);
      if (this._baseVolume !== null) {
        CD.dz.setVolume(this._baseVolume);
      }
      this._badgeWrap?.remove();
      this._badge?.remove();
      this._badgeWrap = null;
      this._badge = null;
      this._popObserver?.disconnect();
      document.querySelectorAll(".cd-audio-pop-ext").forEach((el) => el.remove());
      this._uninstallLogVolume();
      this._resetEqGains(true);
      CD.removeStyle("audio");
      CD.tabs.delete("audio");
    },

    _installLogVolume() {
      if (this._volPatched || typeof HTMLMediaElement === "undefined") return;
      const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
      if (!desc?.get || !desc?.set || !desc.configurable) return;
      this._origVolDesc = desc;
      const self = this;

      Object.defineProperty(HTMLMediaElement.prototype, "volume", {
        configurable: true,
        enumerable: desc.enumerable,
        get() {
          if (typeof this.__cdLinearVol === "number") return this.__cdLinearVol;
          return desc.get.call(this);
        },
        set(val) {
          const lin = Math.max(0, Math.min(1, Number(val)));
          if (!Number.isFinite(lin)) return;
          this.__cdLinearVol = lin;
          const useLog = self._CD?.getSetting("audio:logVolume", true) !== false;
          const exp = Number(self._CD?.getSetting("audio:logVolumeExp", 2.5)) || 2.5;
          const out = useLog ? AudioMath.curveVolume(lin, exp) : lin;
          desc.set.call(this, out);
        }
      });
      this._volPatched = true;
      this._reapplyLogVolume();
    },

    _reapplyLogVolume() {
      if (!this._volPatched || !this._origVolDesc) return;
      const useLog = this._CD?.getSetting("audio:logVolume", true) !== false;
      const exp = Number(this._CD?.getSetting("audio:logVolumeExp", 2.5)) || 2.5;
      document.querySelectorAll("audio, video").forEach((el) => {
        try {
          const lin = typeof el.__cdLinearVol === "number" ? el.__cdLinearVol : this._origVolDesc.get.call(el);
          el.__cdLinearVol = lin;
          this._origVolDesc.set.call(el, useLog ? AudioMath.curveVolume(lin, exp) : lin);
        } catch {}
      });
    },

    _uninstallLogVolume() {
      if (!this._volPatched || !this._origVolDesc) return;
      const desc = this._origVolDesc;
      document.querySelectorAll("audio, video").forEach((el) => {
        try {
          if (typeof el.__cdLinearVol === "number") {
            desc.set.call(el, el.__cdLinearVol);
            delete el.__cdLinearVol;
          }
        } catch {}
      });
      Object.defineProperty(HTMLMediaElement.prototype, "volume", desc);
      this._volPatched = false;
      this._origVolDesc = null;
    },

    _watchAudioPopover() {
      const tryInject = (root) => {
        if (!root || root.nodeType !== 1) return;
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

      this._popObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            tryInject(node);
          }
        }
      });
      this._popObserver.observe(document.body, { childList: true, subtree: true });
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
        setTimeout(() => CD.openPanel("audio"), 0);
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
      const gains = AudioMath.sanitizeEqGains(CD.getSetting("audio:eqGains", AudioMath.EQ_PRESETS.flat.gains));

      if (!enabled) {
        this._resetEqGains(false);
        return;
      }

      const audioEl = document.querySelector("audio");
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
        f.gain.value = gains[i];
      });
    },

    _resetEqGains() {
      if (this._eqFilters?.length) {
        this._eqFilters.forEach((f) => {
          try { f.gain.value = 0; } catch {}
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

    _tick() {
      const CD = this._CD;
      const st = CD.dz.state();
      if (!st?.song) {
        if (this._badge) this._badge.classList.remove("show");
        return;
      }

      const song = st.song;
      const crossfadeSec = Math.max(0, Math.min(12, Number(CD.getSetting("audio:crossfadeSec", 0)) || 0));
      const smooth = CD.getSetting("audio:smoothCurve", true) !== false;
      const normalize = CD.getSetting("audio:normalize", false) === true;
      const targetLufs = Number(CD.getSetting("audio:targetLufs", -14)) || -14;
      const showCodec = CD.getSetting("audio:showCodec", true) !== false;

      // Track user's manual volume changes (ignore our own fade/norm writes)
      if (st.volume !== null) {
        if (this._baseVolume === null) {
          this._baseVolume = st.volume;
        } else if (this._lastAppliedVol !== null && Math.abs(st.volume - this._lastAppliedVol) > 0.035) {
          this._baseVolume = st.volume;
        }
      }

      // Detect track change -> trigger fade-in if crossfade enabled
      if (song.id !== this._lastTrackId) {
        this._lastTrackId = song.id;
        if (crossfadeSec > 0 && st.playing) {
          this._fadeInUntil = Date.now() + crossfadeSec * 1000;
        } else {
          this._fadeInUntil = 0;
        }
      }

      // Compute normalization factor (Deezer GAIN or cached local analysis)
      let trackGain = song.gain;
      if (trackGain === null) {
        const localMap = this._getLocalGainMap();
        const key = `${song.artist}::${song.title}`.toLowerCase();
        if (Number.isFinite(localMap[key])) trackGain = localMap[key];
      }
      const normMult = normalize ? AudioMath.normalizationMultiplier(trackGain, targetLufs) : 1;

      // Compute crossfade factor
      let fadeMult = 1;
      if (crossfadeSec > 0 && st.playing && st.duration > crossfadeSec * 2 + 2) {
        const remaining = st.duration - st.position;
        if (remaining <= crossfadeSec && remaining >= 0) {
          const progress = 1 - remaining / crossfadeSec;
          fadeMult = AudioMath.fadeOutFactor(progress, smooth);
        } else if (this._fadeInUntil > Date.now()) {
          const elapsed = crossfadeSec - (this._fadeInUntil - Date.now()) / 1000;
          fadeMult = AudioMath.fadeInFactor(elapsed / crossfadeSec, smooth);
        }
      }

      // Apply target volume only when crossfade or normalization is active and sleep timer is not fading
      if (!CD._sleepFading && (crossfadeSec > 0 || normalize) && this._baseVolume !== null) {
        const desired = Math.max(0.01, Math.min(1, this._baseVolume * normMult * fadeMult));
        if (this._lastAppliedVol === null || Math.abs(desired - this._lastAppliedVol) > 0.008) {
          this._lastAppliedVol = desired;
          CD.dz.setVolume(desired);
        }
      } else if (this._lastAppliedVol !== null) {
        if (!CD._sleepFading && this._baseVolume !== null) {
          CD.dz.setVolume(this._baseVolume);
        }
        this._lastAppliedVol = null;
      }

      // Apply 10-band equalizer when enabled
      this._syncEq();

      // Codec & quality badge (mounted inline in player bar, left of volume icon)
      this._ensureBadgeMounted();
      if (this._badge) {
        if (showCodec) {
          const full = AudioMath.detectCodecLabel(song, st.audioFormat);
          const shortLbl = AudioMath.shortCodecLabel(song, st.audioFormat);
          const gainSuffix = normalize && trackGain !== null ? ` (${trackGain > 0 ? "+" : ""}${trackGain.toFixed(1)} dB)` : "";
          this._badge.textContent = shortLbl;
          this._badge.title = `${full}${gainSuffix}`;
          this._badge.classList.add("show");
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

    _render(el) {
      const CD = this._CD;
      el.innerHTML = "";

      const volCard = document.createElement("div");
      volCard.className = "cd-card";
      volCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Шкала громкости (как в студийных плеерах)</div>`;
      CD.renderSettingsSchema(volCard, [
        {
          key: "audio:logVolume",
          type: "toggle",
          label: "Логарифмическая кривая громкости",
          hint: "Равномерное изменение громкости по всей длине ползунка вместо резкого скачка в самом начале",
          default: true,
          onChange: () => this._reapplyLogVolume()
        },
        {
          key: "audio:logVolumeExp",
          type: "range",
          label: "Плавность кривой",
          hint: "2.0 — мягкая, 2.5 — оптимальная, 3.0+ — сверхточная на тихой громкости",
          min: 1.5,
          max: 3.5,
          step: 0.1,
          unit: "x",
          default: 2.5,
          onChange: () => this._reapplyLogVolume()
        }
      ]);
      el.appendChild(volCard);

      const cfCard = document.createElement("div");
      cfCard.className = "cd-card";
      cfCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Кроссфейд и плавность переходов</div>`;
      CD.renderSettingsSchema(cfCard, [
        { key: "audio:crossfadeSec", type: "range", label: "Длительность перехода между треками", hint: "0 сек — выключено", min: 0, max: 12, step: 1, unit: " сек", default: 0 },
        { key: "audio:smoothCurve", type: "toggle", label: "Сглаживание громкости (Equal-Power)", hint: "Плавная кривая cos/sin — громкость меньше проседает на стыке треков", default: true }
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
      analyzeBox.style.cssText = "margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08)";
      analyzeBox.innerHTML = `
        <div class="cd-row">
          <div>
            <div style="font-size:12px;font-weight:600">Фоновый анализ локальных треков</div>
            <div class="cd-muted" id="cd-analyze-status" style="font-size:11px">Если у загруженных MP3/FLAC нет данных громкости — проанализируйте их здесь.</div>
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
