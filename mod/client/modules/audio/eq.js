  /* ---------- 10-Band Equalizer & Audio Quality Popover ---------- */
  (function () {
    const AudioMath = window.CleanDeezerAudioMath;
    const mod = window.CleanDeezer?.modules?.get("audio");
    if (!mod) return;

    Object.assign(mod, {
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
            <span>Flow+ (микс)</span>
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
            const pSel = ext.querySelector("#cd-pop-eq-preset");
            if (pSel) {
              pSel.value = "custom";
              pSel.dispatchEvent(new Event("cd:sync"));
            }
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
          CD.toast(e.target.checked ? "Flow+ включён" : "Flow+ отключён");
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
        const presetSel = ext.querySelector("#cd-pop-eq-preset");
        if (presetSel && CD.enhanceSelect) CD.enhanceSelect(presetSel, { flex: true, compact: true });
        reposition();
      },

      _ensureAudioGraph(audioEl, gains) {
        const CD = this._CD;
        if (!audioEl) return false;
        if (this._eqAudioEl === audioEl) {
          if (this._eqCtx?.state === "suspended") this._eqCtx.resume().catch(() => {});
          return true;
        }
        const src = audioEl.currentSrc || audioEl.src || "";
        // Wait until an actual same-origin/MSE audio stream is loaded (never hijack empty <audio> before playback)
        const isSafeOrigin =
          Boolean(src) &&
          (src.startsWith("blob:") ||
            src.startsWith(location.origin) ||
            Boolean(audioEl.crossOrigin));
        if (!src) return false;
        if (!isSafeOrigin) {
          if (!this._eqWarnedCors && CD?.getSetting("audio:eqEnabled", false) === true) {
            this._eqWarnedCors = true;
            CD.toast("Эквалайзер активен на полных треках (на превью отключён во избежание потери звука)");
          }
          return false;
        }
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return false;
          if (!this._eqCtx) this._eqCtx = new AudioCtx();
          if (this._eqCtx.state === "suspended") this._eqCtx.resume().catch(() => {});
          // Each element can have only one source. Both decks share the same EQ.
          this._eqSources ??= new WeakMap();
          if (this._eqFilters.length) {
            let source = this._eqSources.get(audioEl);
            if (!source) {
              source = this._eqCtx.createMediaElementSource(audioEl);
              source.connect(this._eqFilters[0]);
              this._eqSources.set(audioEl, source);
            }
            this._eqSource = source;
            this._eqAudioEl = audioEl;
            return true;
          }
          this._eqSource = this._eqCtx.createMediaElementSource(audioEl);
          this._eqSources.set(audioEl, this._eqSource);
          this._eqFilters = AudioMath.EQ_FREQS.map((freq, idx) => {
            const f = this._eqCtx.createBiquadFilter();
            f.type = idx === 0 ? "lowshelf" : idx === AudioMath.EQ_FREQS.length - 1 ? "highshelf" : "peaking";
            f.frequency.value = freq;
            f.Q.value = 1.4;
            f.gain.value = gains ? gains[idx] : 0;
            return f;
          });
          let prev = this._eqSource;
          for (const f of this._eqFilters) {
            prev.connect(f);
            prev = f;
          }
          if (typeof this._eqCtx.createAnalyser === "function") {
            this._analyser = this._eqCtx.createAnalyser();
            this._analyser.fftSize = 256;
            this._analyser.smoothingTimeConstant = 0.78;
            this._analyserData = new Uint8Array(this._analyser.frequencyBinCount);
            prev.connect(this._analyser);
            this._analyser.connect(this._eqCtx.destination);
          } else {
            prev.connect(this._eqCtx.destination);
          }
          this._eqAudioEl = audioEl;
          return true;
        } catch {
          return false;
        }
      },

      attachAnalyser() {
        if (!this.active) return false;
        const audioEl = this._findActiveAudio?.();
        if (!audioEl) return false;
        const eqOn = this._CD?.getSetting("audio:eqEnabled", false) === true;
        const gains = eqOn
          ? AudioMath.sanitizeEqGains(this._CD?.getSetting("audio:eqGains", AudioMath.EQ_PRESETS.flat.gains))
          : AudioMath.EQ_PRESETS.flat.gains;
        return this._ensureAudioGraph(audioEl, gains);
      },

      getAudioLevels() {
        if (!this._analyser || !this._analyserData || this._eqCtx?.state !== "running") {
          return { bass: 0, mid: 0, high: 0, energy: 0, active: false };
        }
        try {
          this._analyser.getByteFrequencyData(this._analyserData);
          const d = this._analyserData;
          const n = d.length;
          const avg = (from, to) => {
            const hi = Math.min(n, to);
            if (hi <= from) return 0;
            let sum = 0;
            for (let i = from; i < hi; i++) sum += d[i];
            return sum / ((hi - from) * 255);
          };
          const bass = avg(0, 6);
          const mid = avg(6, 28);
          const high = avg(28, 72);
          const energy = bass * 0.5 + mid * 0.35 + high * 0.15;
          return { bass, mid, high, energy, active: energy > 0.004 };
        } catch {
          return { bass: 0, mid: 0, high: 0, energy: 0, active: false };
        }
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

        if (!this._ensureAudioGraph(audioEl, gains)) return;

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
  })();
