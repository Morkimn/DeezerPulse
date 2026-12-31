  /* ---------- Crossfade, MSE Capture & Shadow Deck ---------- */
  (function () {
    const AudioMath = window.CleanDeezerAudioMath;
    const mod = window.CleanDeezer?.modules?.get("audio");
    if (!mod) return;

    Object.assign(mod, {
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

        const self = this;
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
            if (self._isOverlapEnabled()) {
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
        const self = this;
        const restore = [];
        for (const key of ["play", "load", "src"]) {
          const desc = Object.getOwnPropertyDescriptor(proto, key);
          const field = key === "src" ? "set" : "value";
          const native = desc?.[field];
          if (!desc?.configurable || typeof native !== "function") continue;
          function observe(...args) {
            try { self._rememberSource(this); } catch {}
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
      }
    });
  })();
