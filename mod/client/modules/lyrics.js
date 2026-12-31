  /* ---------- Pure LRCLIB Candidate Scorer ---------- */
  const LyricsMatcher = {
    clean(str) {
      return String(str || "")
        .toLowerCase()
        .replace(/\((?:feat|ft|remaster|deluxe|radio|edit|live|version)[^)]*\)/gi, " ")
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    },

    pickBest(candidates, song) {
      if (!Array.isArray(candidates) || !candidates.length) return null;
      const wantTitle = this.clean(song.title);
      const wantArtist = this.clean(song.artist);
      const wantDur = Number(song.duration) || 0;

      let best = null;
      let bestScore = -1;
      for (const c of candidates) {
        if (!c?.syncedLyrics && !c?.plainLyrics) continue;
        let score = 0;
        const t = this.clean(c.trackName);
        const a = this.clean(c.artistName);
        if (t && wantTitle) {
          if (t === wantTitle) score += 100;
          else if (t.includes(wantTitle) || wantTitle.includes(t)) score += 60;
        }
        if (a && wantArtist) {
          if (a === wantArtist) score += 80;
          else if (a.includes(wantArtist) || wantArtist.includes(a)) score += 50;
        }
        if (wantDur > 0 && Number.isFinite(c.duration)) {
          const diff = Math.abs(c.duration - wantDur);
          if (diff <= 2) score += 35;
          else if (diff <= 5) score += 20;
          else if (diff > 15) score -= 30;
        }
        if (c.syncedLyrics) score += 25;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      return bestScore >= 60 ? best : null;
    }
  };

  window.CleanDeezerLyricsMatcher = LyricsMatcher;

  window.CleanDeezer.register({
    id: "lyrics",
    title: "Синхронные тексты + «Сейчас играет»",
    description: "Кнопка в нижней панели плеера, выбор источника (Deezer / LRCLIB), точный/расширенный поиск и сохранение .lrc.",
    defaultEnabled: true,
    ownTab: true,
    settingsSchema: [
      { key: "lyrics:cache", type: "toggle", label: "Локальный кэш текстов", hint: "До 50 результатов LRCLIB на 7 дней", default: true },
      {
        key: "lyrics:source",
        type: "select",
        label: "Предпочтение источника текста",
        default: "lrclib-first",
        options: [
          { value: "deezer-first", label: "Сначала Deezer, если нет — LRCLIB" },
          { value: "lrclib-first", label: "Сначала LRCLIB, если нет — Deezer" },
          { value: "lrclib-only", label: "Только LRCLIB" }
        ]
      },
      {
        key: "lyrics:searchMode",
        type: "select",
        label: "Режим поиска LRCLIB",
        hint: "Расширенный проверяет несколько вариантов и выбирает лучшее совпадение",
        default: "extended",
        options: [
          { value: "exact", label: "Точный (/api/get)" },
          { value: "extended", label: "Расширенный (/api/get + /api/search)" }
        ]
      }
    ],

    _open: false,
    _trackId: "",
    _rawLrc: "",
    _currentSong: null,
    _lines: [],
    _activeIdx: -1,
    _timer: null,
    _btnObserver: null,

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "lyrics",
        `
        [data-cd-orig-lyrics="1"],
        #page_player [data-testid="lyrics_button"],
        #page_player button[data-testid*="lyrics" i]:not(#cd-player-lyrics-btn),
        [data-testid="player_bar"] [data-testid="lyrics_button"],
        [data-testid="player_bar"] button[data-testid*="lyrics" i]:not(#cd-player-lyrics-btn) {
          display: none !important;
        }
        #cd-player-lyrics-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          padding: 0;
          margin: 0;
          background: transparent;
          border: none;
          border-radius: 50%;
          color: inherit;
          opacity: 0.78;
          cursor: pointer;
          vertical-align: middle;
          align-self: center;
          transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
          flex-shrink: 0;
        }
        #cd-player-lyrics-btn:hover {
          opacity: 1;
          background: rgba(128, 128, 128, 0.16);
        }
        #cd-player-lyrics-btn.active {
          opacity: 1;
          color: #a238ff;
        }
        #cd-player-lyrics-btn svg {
          width: 20px;
          height: 20px;
          display: block;
        }
        html.cd-lyrics-lock,
        body.cd-lyrics-lock {
          overflow: hidden !important;
          scrollbar-gutter: auto !important;
          background: #0e0e10 !important;
        }
        html.cd-lyrics-lock::-webkit-scrollbar,
        body.cd-lyrics-lock::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        #cd-lyrics-overlay {
          position: fixed;
          inset: -2px;
          width: calc(100% + 4px);
          height: calc(100% + 4px);
          box-sizing: border-box;
          z-index: 2147483635;
          background: #0e0e10;
          color: #f5f5f7;
          display: none;
          grid-template-columns: minmax(320px, 44%) 1fr;
          align-items: center;
          gap: 48px;
          padding: 48px 64px;
          overflow: hidden;
          font-family: inherit;
          -webkit-app-region: no-drag !important;
        }
        #cd-lyrics-overlay * {
          -webkit-app-region: no-drag !important;
        }
        #cd-lyrics-overlay.open { display: grid; }
        .cd-lyr-bg {
          position: absolute;
          inset: -60px;
          background-size: cover;
          background-position: center;
          filter: blur(72px) brightness(0.45) saturate(1.15);
          transform: scale(1.18);
          z-index: 0;
          transition: background-image 400ms ease;
          pointer-events: none;
        }
        .cd-lyr-bg::after {
          content: "";
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at 30% 50%, rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.52));
        }
        .cd-lyr-actions {
          position: fixed;
          top: 24px;
          right: 28px;
          z-index: 5;
          display: flex;
          align-items: center;
          padding: 4px;
          margin: -4px;
        }
        .cd-lyr-icon-btn {
          position: relative;
          z-index: 2;
          width: 36px;
          height: 36px;
          padding: 0;
          line-height: 0;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.1);
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          backdrop-filter: blur(12px);
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-icon-btn svg { pointer-events: none; }
        .cd-lyr-icon-btn:hover { background: rgba(255, 255, 255, 0.22); }
        .cd-lyr-icon-btn:active { transform: scale(0.94); }
        #cd-lyr-native { display: none; margin-right: 8px; }
        #cd-lyr-native.show { display: inline-flex; }
        .cd-lyr-offset-group {
          display: none;
          align-items: center;
          gap: 2px;
          height: 36px;
          max-width: 0;
          padding: 0;
          margin-right: 0;
          border-radius: 18px;
          border: 1px solid transparent;
          background: rgba(255, 255, 255, 0.1);
          backdrop-filter: blur(12px);
          color: #ffffff;
          font-size: 12px;
          font-variant-numeric: tabular-nums;
          opacity: 0;
          overflow: hidden;
          white-space: nowrap;
          pointer-events: none;
          transform: translateX(18px) scale(0.92);
          transform-origin: right center;
          transition:
            max-width 300ms cubic-bezier(0.22, 1, 0.36, 1),
            padding 300ms cubic-bezier(0.22, 1, 0.36, 1),
            margin-right 300ms cubic-bezier(0.22, 1, 0.36, 1),
            opacity 240ms cubic-bezier(0.22, 1, 0.36, 1),
            transform 300ms cubic-bezier(0.22, 1, 0.36, 1),
            border-color 240ms ease;
        }
        .cd-lyr-offset-group.show { display: inline-flex; }
        .cd-lyr-actions:hover .cd-lyr-offset-group.show,
        .cd-lyr-actions:focus-within .cd-lyr-offset-group.show {
          max-width: 140px;
          padding: 0 6px;
          margin-right: 10px;
          border-color: rgba(255, 255, 255, 0.14);
          opacity: 1;
          pointer-events: auto;
          transform: translateX(0) scale(1);
        }
        .cd-lyr-offset-btn {
          width: 24px;
          height: 24px;
          padding: 0;
          border: none;
          border-radius: 50%;
          background: transparent;
          color: #ffffff;
          font-size: 15px;
          line-height: 1;
          cursor: pointer;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background-color 140ms ease, transform 120ms ease;
        }
        .cd-lyr-offset-btn:hover { background: rgba(255, 255, 255, 0.2); }
        .cd-lyr-offset-btn:active { transform: scale(0.9); }
        .cd-lyr-offset-val {
          min-width: 46px;
          text-align: center;
          cursor: pointer;
          opacity: 0.92;
          user-select: none;
          flex-shrink: 0;
        }

        .cd-lyr-left {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
          width: 100%;
        }
        .cd-lyr-cover-box {
          position: relative;
          width: clamp(300px, min(33vw, 52vh), 500px);
          aspect-ratio: 1;
          border-radius: 14px;
          overflow: hidden;
          box-shadow: 0 28px 72px rgba(0, 0, 0, 0.55);
          background: #1b1b1e;
        }
        .cd-lyr-cover {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .cd-lyr-controls {
          position: absolute;
          inset: 0;
          background: rgba(0, 0, 0, 0.46);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 20px;
          opacity: 0;
          pointer-events: none;
          transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-cover-box:hover .cd-lyr-controls {
          opacity: 1;
          pointer-events: auto;
        }
        .cd-lyr-ctrl-btn {
          width: 44px;
          height: 44px;
          padding: 0;
          line-height: 0;
          border-radius: 50%;
          border: none;
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-ctrl-btn.primary {
          width: 56px;
          height: 56px;
          background: #ffffff;
          color: #141415;
        }
        .cd-lyr-ctrl-btn:hover { background: rgba(255, 255, 255, 0.26); }
        .cd-lyr-ctrl-btn.primary:hover { background: #f0f0f2; }
        .cd-lyr-ctrl-btn:active { transform: scale(0.95); }

        .cd-lyr-info {
          width: clamp(300px, min(33vw, 52vh), 500px);
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
        }
        .cd-lyr-track {
          font-size: clamp(16px, 1.2vw, 20px);
          font-weight: 600;
          line-height: 1.3;
          color: #ffffff;
          max-width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-lyr-artist {
          font-size: clamp(14px, 1vw, 17px);
          font-weight: 400;
          color: rgba(255, 255, 255, 0.68);
          max-width: 100%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-lyr-meta {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.42);
          margin-top: 2px;
        }
        .cd-lyr-progress {
          width: clamp(300px, min(33vw, 52vh), 500px);
          height: 14px;
          display: flex;
          align-items: center;
          cursor: pointer;
        }
        .cd-lyr-progress-track {
          width: 100%;
          height: 3px;
          border-radius: 2px;
          background: rgba(255, 255, 255, 0.2);
          overflow: hidden;
          transition: height 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-lyr-progress:hover .cd-lyr-progress-track { height: 5px; }
        .cd-lyr-progress-fill {
          height: 100%;
          width: 0%;
          background: #ffffff;
          border-radius: 2px;
          transition: width 220ms linear;
        }

        .cd-lyr-right {
          position: relative;
          z-index: 2;
          height: 78vh;
          overflow-y: auto;
          scroll-behavior: auto !important;
          scrollbar-width: none;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 26px;
          padding: 34vh 24px;
          -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 78%, transparent 100%);
          mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 78%, transparent 100%);
        }
        .cd-lyr-right::-webkit-scrollbar { display: none; }
        .cd-lyr-line {
          max-width: 660px;
          text-align: center;
          font-size: clamp(22px, 2.4vw, 34px);
          line-height: 1.34;
          font-weight: 700;
          color: #ffffff;
          opacity: 0.22;
          filter: blur(1.4px);
          transform: scale(0.95);
          transform-origin: center center;
          will-change: transform, opacity, filter;
          cursor: pointer;
          transition:
            opacity 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            filter 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            transform 650ms cubic-bezier(0.25, 0.8, 0.25, 1),
            text-shadow 650ms cubic-bezier(0.25, 0.8, 0.25, 1);
        }
        .cd-lyr-line.near {
          opacity: 0.48;
          filter: blur(0.45px);
          transform: scale(0.985);
        }
        .cd-lyr-line:hover {
          opacity: 0.88;
          filter: blur(0px);
          transform: scale(1);
        }
        .cd-lyr-line.active {
          opacity: 1;
          filter: blur(0px);
          transform: scale(1.04);
          text-shadow: 0 4px 24px rgba(255, 255, 255, 0.16);
        }
        .cd-lyr-line.plain {
          opacity: 0.88;
          filter: none;
          cursor: default;
          font-weight: 500;
          font-size: clamp(18px, 1.8vw, 24px);
        }
        @media (max-width: 860px) {
          #cd-lyrics-overlay { grid-template-columns: 1fr; padding: 32px 24px; gap: 24px; }
          .cd-lyr-cover-box, .cd-lyr-info, .cd-lyr-progress { width: min(260px, 64vw); }
          .cd-lyr-right { height: 42vh; padding: 14vh 12px; }
        }
        `
      );

      CD.registerTab("lyrics", {
        title: "Тексты песен",
        group: "Общие",
        order: 30,
        render: (el) => {
          el.innerHTML = "";
          const card = document.createElement("div");
          card.className = "cd-card";
          card.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">Поиск и отображение текстов</div><div class="cd-muted">Кнопка текстов расположена в нижней панели плеера слева от очереди (<kbd class="cd-kbd">Alt+L</kbd>)</div>`;
          CD.renderSettingsSchema(card, this.settingsSchema);
          const clear = document.createElement("button");
          clear.className = "cd-btn secondary";
          clear.textContent = "Очистить кэш текстов";
          clear.onclick = () => {
            localStorage.removeItem("cd:lyrics:v1");
            for (const key of CD._cache.keys()) if (key.includes("lrclib.net")) CD._cache.delete(key);
            CD.toast("Кэш текстов очищен");
          };
          card.appendChild(clear);
          el.appendChild(card);
        }
      });

      const overlay = document.createElement("div");
      overlay.id = "cd-lyrics-overlay";
      overlay.innerHTML = `
        <div class="cd-lyr-bg" id="cd-lyr-bg"></div>
        <div class="cd-lyr-actions">
          <div class="cd-lyr-offset-group" id="cd-lyr-offset-group" title="Сдвиг тайминга текста (клик по числу — сброс)">
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-off-minus" title="Текст раньше (−0.5с)">−</button>
            <span class="cd-lyr-offset-val" id="cd-lyr-off-val">0.0с</span>
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-off-plus" title="Текст позже (+0.5с)">+</button>
          </div>
          <button type="button" class="cd-lyr-icon-btn" id="cd-lyr-native" title="Открыть текст Deezer (с пословной синхронизацией)" aria-label="Текст Deezer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" y1="19" x2="12" y2="23"></line>
              <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
          </button>
          <button type="button" class="cd-lyr-icon-btn" id="cd-lyr-close" title="Закрыть (Esc)" aria-label="Закрыть">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="17" height="17">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="cd-lyr-left">
          <div class="cd-lyr-cover-box">
            <img class="cd-lyr-cover" id="cd-lyr-cover" alt="">
            <div class="cd-lyr-controls">
              <button type="button" class="cd-lyr-ctrl-btn" id="cd-lyr-prev" title="Предыдущий трек">
                <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
              </button>
              <button type="button" class="cd-lyr-ctrl-btn primary" id="cd-lyr-playpause" title="Пауза / Воспроизведение">
                <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22" id="cd-lyr-pp-icon"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>
              </button>
              <button type="button" class="cd-lyr-ctrl-btn" id="cd-lyr-next" title="Следующий трек">
                <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
              </button>
            </div>
          </div>
          <div class="cd-lyr-info">
            <div class="cd-lyr-track" id="cd-lyr-track">—</div>
            <div class="cd-lyr-artist" id="cd-lyr-artist"></div>
          </div>
          <div class="cd-lyr-progress" id="cd-lyr-progress" title="Перемотать">
            <div class="cd-lyr-progress-track">
              <div class="cd-lyr-progress-fill" id="cd-lyr-progress-fill"></div>
            </div>
          </div>
        </div>
        <div class="cd-lyr-right" id="cd-lyr-body"></div>
      `;
      overlay.querySelector("#cd-lyr-native").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const native = this._findNativeLyrics();
        this.toggle(false);
        if (native && !native.disabled && native.getAttribute("aria-disabled") !== "true") {
          native.click();
        }
      });
      overlay.querySelector("#cd-lyr-close").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggle(false);
      });
      overlay.querySelector("#cd-lyr-off-minus").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._adjustOffset(-0.5);
      });
      overlay.querySelector("#cd-lyr-off-plus").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._adjustOffset(0.5);
      });
      overlay.querySelector("#cd-lyr-off-val").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._setOffset(0);
      });
      overlay.querySelector("#cd-lyr-prev").addEventListener("click", () => CD.dz.prev());
      overlay.querySelector("#cd-lyr-next").addEventListener("click", () => CD.dz.next());
      overlay.querySelector("#cd-lyr-playpause").addEventListener("click", () => CD.dz.togglePlay());

      const prog = overlay.querySelector("#cd-lyr-progress");
      const seekAt = (clientX) => {
        const st = CD.dz.state();
        if (!st?.duration) return;
        const rect = prog.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        const fillEl = overlay.querySelector("#cd-lyr-progress-fill");
        if (fillEl) fillEl.style.width = `${(frac * 100).toFixed(1)}%`;
        CD.dz.seek(frac * st.duration);
      };
      let dragging = false;
      prog.addEventListener("pointerdown", (e) => {
        dragging = true;
        prog.setPointerCapture?.(e.pointerId);
        seekAt(e.clientX);
      });
      prog.addEventListener("pointermove", (e) => {
        if (dragging) seekAt(e.clientX);
      });
      prog.addEventListener("pointerup", () => { dragging = false; });
      prog.addEventListener("pointercancel", () => { dragging = false; });
      overlay.querySelector("#cd-lyr-body")?.addEventListener("wheel", () => {
        if (this._scrollRaf && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(this._scrollRaf);
          this._scrollRaf = null;
        }
      }, { passive: true });
      document.body.appendChild(overlay);
      this._overlay = overlay;

      this._injectPlayerButton();
      this._btnObserver = this._CD.on("dom:layout", () => this._injectPlayerButton());
      this._offTrack = this._CD.on("player:track", () => this._syncNativeLyricsButton());

      this._offToggle = CD.on("lyrics:toggle", () => this.toggle());
      this._onKey = (e) => {
        if (e.key === "Escape" && this._open && !CD._panelOpen) {
          this.toggle(false);
        } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyL") {
          e.preventDefault();
          this.toggle();
        }
      };
      document.addEventListener("keydown", this._onKey);
      this._timer = CD.every(250, st => this._tick(false, st));
    },

    teardown(CD) {
      if (this._scrollRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._scrollRaf);
        this._scrollRaf = null;
      }
      this._timer?.();
      this._btnObserver?.();
      this._offTrack?.();
      this._buttonItem?.remove();
      document.getElementById("cd-player-lyrics-btn")?.remove();
      document.querySelectorAll('[data-cd-orig-lyrics="1"]').forEach((el) => el.removeAttribute("data-cd-orig-lyrics"));
      this._offToggle?.();
      if (this._onKey) document.removeEventListener("keydown", this._onKey);
      document.documentElement.classList.remove("cd-lyrics-lock");
      document.body.classList.remove("cd-lyrics-lock");
      CD._lyricsOpen = false;
      CD.syncTheme?.();
      this._overlay?.remove();
      this._open = false;
      this._trackId = "";
      this._lines = [];
      this._rawLrc = "";
      this._currentSong = null;
      this._request = null;
      CD.removeStyle("lyrics");
      CD.tabs.delete("lyrics");
    },

    _findNativeLyrics() {
      const player = document.getElementById("page_player") || document.querySelector('[data-testid="player_bar"]') || document;
      const isOurs = (el) =>
        !el ||
        el.id === "cd-player-lyrics-btn" ||
        (typeof el.id === "string" && el.id.startsWith("cd-")) ||
        Boolean(el.closest?.("#cd-lyrics-overlay, #cd-panel-backdrop"));

      const direct = [
        player.querySelector('[data-testid="lyrics_button"]'),
        player.querySelector('[data-testid*="lyrics_button" i]'),
        player.querySelector('button[data-testid*="lyrics" i], a[data-testid*="lyrics" i], [role="button"][data-testid*="lyrics" i]'),
        player.querySelector('a[href*="/lyrics" i]')
      ];
      for (const el of direct) {
        if (el && !isOurs(el)) return el;
      }

      const re = /\b(lyrics?|paroles|letra|songtext|karaoke|microphone|micicon)\b|текст|слова|караоке/i;
      const controls = player.querySelectorAll?.('button, [role="button"]') || [];
      for (const el of controls) {
        if (isOurs(el)) continue;
        if (el.closest?.('[data-testid="item_title"], [data-testid="item_subtitle"]')) continue;
        const testId = el.getAttribute?.("data-testid") || "";
        const aria = el.getAttribute?.("aria-label") || "";
        const title = el.getAttribute?.("title") || "";
        const svgEl = el.querySelector?.("svg");
        const svgTestId = svgEl?.getAttribute?.("data-testid") || el.querySelector?.("[data-testid]")?.getAttribute?.("data-testid") || "";
        const svgLabel = svgEl?.getAttribute?.("aria-label") || "";
        const svgTitle = el.querySelector?.("svg title")?.textContent || "";
        const text = svgEl ? (el.textContent || "").trim() : "";
        const safeText = text.length <= 32 ? text : "";
        const hay = `${testId} ${aria} ${title} ${svgTestId} ${svgLabel} ${svgTitle} ${safeText}`;
        if (re.test(hay)) return el;
      }
      return null;
    },

    _syncNativeActionBtn(native = this._findNativeLyrics()) {
      const btn = this._overlay?.querySelector("#cd-lyr-native");
      if (!btn) return;
      const available = Boolean(
        native &&
        !native.disabled &&
        native.getAttribute?.("aria-disabled") !== "true"
      );
      btn.classList.toggle("show", available);
    },

    _syncNativeLyricsButton() {
      const native = this._findNativeLyrics();
      const replacement = document.getElementById("cd-player-lyrics-btn");
      const toHide = new Set();
      if (native && replacement && native !== replacement) {
        const li = native.closest?.("li");
        const target = (li && !li.contains(replacement)) ? li : native;
        toHide.add(target);
      }
      document.querySelectorAll('[data-cd-orig-lyrics="1"]').forEach((el) => {
        if (!toHide.has(el)) el.removeAttribute("data-cd-orig-lyrics");
      });
      toHide.forEach((el) => el.setAttribute("data-cd-orig-lyrics", "1"));
      this._syncNativeActionBtn(native);
    },

    _injectPlayerButton() {
      if (document.getElementById("cd-player-lyrics-btn")) {
        this._syncNativeLyricsButton();
        return;
      }
      const queueBtn =
        document.querySelector('[data-testid="queue_list_button"]') ||
        document.querySelector('#page_player [aria-label*="Очеред"], #page_player [aria-label*="Queue"]');
      const volBtn =
        document.querySelector('[data-testid="volume_button"]') ||
        document.querySelector('#page_player [aria-label*="Громк"], #page_player [aria-label*="Volume"]');

      const anchor = queueBtn || volBtn;
      if (!anchor) return;

      // Find lowest common ancestor of queueBtn and volBtn — the exact right-controls flex group
      let container = anchor.parentElement;
      let refChild = anchor;
      if (queueBtn && volBtn) {
        let p = queueBtn.parentElement;
        while (p && !p.contains(volBtn)) {
          p = p.parentElement;
        }
        if (p) {
          container = p;
          let c = queueBtn;
          while (c && c.parentElement !== container) {
            c = c.parentElement;
          }
          if (c) refChild = c;
        }
      }
      if (!container) return;

      const btn = document.createElement("button");
      btn.id = "cd-player-lyrics-btn";
      btn.type = "button";
      btn.title = "Текст песни (Alt+L)";
      btn.setAttribute("aria-label", "Текст песни");
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 6h9"></path>
          <path d="M8.5 6v12"></path>
          <path d="M13 10.5h7"></path>
          <path d="M13 14.5h7"></path>
          <path d="M11.5 18.5h8.5"></path>
        </svg>
      `;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggle();
      });

      if (container.tagName === "UL" || container.tagName === "OL") {
        const li = document.createElement("li");
        li.style.cssText = "display:inline-flex;align-items:center;list-style:none;";
        this._buttonItem = li;
        li.appendChild(btn);
        container.insertBefore(li, refChild);
      } else {
        container.insertBefore(btn, refChild);
      }
      this._syncNativeLyricsButton();
    },

    toggle(force) {
      this._open = typeof force === "boolean" ? force : !this._open;
      this._CD._lyricsOpen = this._open;
      document.documentElement.classList.toggle("cd-lyrics-lock", this._open);
      document.body.classList.toggle("cd-lyrics-lock", this._open);
      this._overlay?.classList.toggle("open", this._open);
      document.getElementById("cd-player-lyrics-btn")?.classList.toggle("active", this._open);
      this._CD.syncTheme?.();
      if (this._open) {
        this._syncNativeActionBtn();
        this._tick(true);
      }
    },

    _getOffset(trackId = this._trackId) {
      if (!trackId) return 0;
      const map = this._CD?.getSetting("lyrics:offsets", {}) || {};
      const v = Number(map[String(trackId)]);
      return Number.isFinite(v) ? v : 0;
    },

    _setOffset(val) {
      if (!this._trackId) return;
      const clamped = Math.max(-10, Math.min(10, Math.round(val * 10) / 10));
      const map = { ...(this._CD.getSetting("lyrics:offsets", {}) || {}) };
      if (clamped === 0) delete map[String(this._trackId)];
      else map[String(this._trackId)] = clamped;
      const keys = Object.keys(map);
      if (keys.length > 500) delete map[keys[0]];
      this._CD.setSetting("lyrics:offsets", map);
      this._updateOffsetUi();
      this._activeIdx = -1;
      this._tick();
    },

    _adjustOffset(delta) {
      this._setOffset(this._getOffset() + delta);
    },

    _updateOffsetUi() {
      const grp = this._overlay?.querySelector("#cd-lyr-offset-group");
      const valEl = this._overlay?.querySelector("#cd-lyr-off-val");
      if (!grp || !valEl) return;
      grp.classList.toggle("show", this._lines.length > 0);
      const off = this._getOffset();
      valEl.textContent = `${off > 0 ? "+" : ""}${off.toFixed(1)}с`;
    },

    _parseLrc(lrc) {
      const out = [];
      for (const raw of String(lrc || "").split(/\r?\n/)) {
        const matches = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
        if (!matches.length) continue;
        const text = raw.replace(/\[[^\]]+\]/g, "").trim();
        if (!text) continue;
        for (const m of matches) {
          const min = Number(m[1]);
          const sec = Number(m[2]);
          const frac = m[3] ? Number(m[3].padEnd(3, "0")) / 1000 : 0;
          out.push({ time: min * 60 + sec + frac, text });
        }
      }
      return out.sort((a, b) => a.time - b.time);
    },

    async _fetchLrclib(song, mode) {
      if (!this._CD.getSetting("lyrics:cache", true) || !song.id) return this._requestLyrics(song, mode);
      const key = song.id + ":" + mode;
      const read = () => {
        try {
          const rows = JSON.parse(localStorage.getItem("cd:lyrics:v1") || "[]");
          return rows.filter(row => row.at > Date.now() - 7 * 86400000);
        } catch { return []; }
      };
      const hit = read().find(row => row.key === key);
      if (hit) return hit;
      const data = await this._requestLyrics(song, mode);
      if (this.active && this._CD.getSetting("lyrics:cache", true) && (data?.syncedLyrics || data?.plainLyrics)) {
        const row = { key, at: Date.now(), syncedLyrics: data.syncedLyrics, plainLyrics: data.plainLyrics };
        const rows = [row, ...read().filter(item => item.key !== key)].slice(0, 50);
        while (rows.length) {
          try { localStorage.setItem("cd:lyrics:v1", JSON.stringify(rows)); break; }
          catch { rows.pop(); }
        }
      }
      return data;
    },

    async _requestLyrics(song, mode) {
      const params = new URLSearchParams({
        track_name: song.title,
        artist_name: song.artist
      });
      if (song.album) params.set("album_name", song.album);
      if (song.duration) params.set("duration", String(Math.round(song.duration)));

      const exact = await this._CD.net.json(`https://lrclib.net/api/get?${params.toString()}`, {
        ttl: 24 * 60 * 60 * 1000
      }).catch(() => null);

      if (exact?.syncedLyrics || (mode === "exact" && exact?.plainLyrics)) {
        return { ...exact, label: "LRCLIB (точный)" };
      }
      if (mode !== "extended") return exact ? { ...exact, label: "LRCLIB (точный)" } : null;

      const q = `${LyricsMatcher.clean(song.artist)} ${LyricsMatcher.clean(song.title)}`.trim();
      if (!q) return exact ? { ...exact, label: "LRCLIB" } : null;
      const list = await this._CD.net.json(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
        ttl: 24 * 60 * 60 * 1000
      }).catch(() => null);
      // Only replace an exact plain text with a synced copy of the same song.
      const candidates = exact?.plainLyrics && Array.isArray(list)
        ? list.filter(c => c?.syncedLyrics &&
            LyricsMatcher.clean(c.trackName) === LyricsMatcher.clean(song.title) &&
            LyricsMatcher.clean(c.artistName) === LyricsMatcher.clean(song.artist))
        : list;
      const best = LyricsMatcher.pickBest(candidates, song);
      if (best) return { ...best, label: "LRCLIB (расширенный)" };
      return exact ? { ...exact, label: "LRCLIB" } : null;
    },

    _tryDeezerDomLyrics() {
      const nodes = [...document.querySelectorAll('[data-testid="lyrics_line"], [class*="lyrics"] p')];
      const text = nodes.map((n) => n.textContent.trim()).filter(Boolean).join("\n");
      return text.length > 30 ? { plainLyrics: text, label: "Deezer" } : null;
    },

    async _loadTrack(song) {
      const request = this._request = Symbol();
      this._trackId = song.id;
      this._currentSong = song;
      this._rawLrc = "";
      this._lines = [];
      this._activeIdx = -1;

      const bgEl = this._overlay.querySelector("#cd-lyr-bg");
      const coverEl = this._overlay.querySelector("#cd-lyr-cover");
      const titleEl = this._overlay.querySelector("#cd-lyr-track");
      const artistEl = this._overlay.querySelector("#cd-lyr-artist");
      const bodyEl = this._overlay.querySelector("#cd-lyr-body");

      const coverUrl = this._CD.dz.coverUrl(song.cover, 500);
      coverEl.src = coverUrl;
      coverEl.style.visibility = coverUrl ? "visible" : "hidden";
      if (bgEl) bgEl.style.backgroundImage = coverUrl ? `url("${coverUrl}")` : "none";
      titleEl.textContent = song.title || "Без названия";
      artistEl.textContent = song.artist || "";
      bodyEl.innerHTML = `<div class="cd-muted">Поиск текста...</div>`;

      const pref = this._CD.getSetting("lyrics:source", "lrclib-first");
      const mode = this._CD.getSetting("lyrics:searchMode", "extended");

      let data = null;
      if (pref === "deezer-first") {
        data = this._tryDeezerDomLyrics() || (await this._fetchLrclib(song, mode));
      } else if (pref === "lrclib-only") {
        data = await this._fetchLrclib(song, mode);
      } else {
        data = (await this._fetchLrclib(song, mode)) || this._tryDeezerDomLyrics();
      }

      if (this._request !== request || this._trackId !== song.id) return;

      if (data?.syncedLyrics) {
        this._rawLrc = data.syncedLyrics;
        this._lines = this._parseLrc(data.syncedLyrics);
        this._updateOffsetUi();
        bodyEl.innerHTML = "";
        this._lines.forEach((line, idx) => {
          const div = document.createElement("div");
          div.className = "cd-lyr-line";
          div.dataset.idx = String(idx);
          div.textContent = line.text;
          div.addEventListener("click", () => this._CD.dz.seek(Math.max(0, line.time - this._getOffset())));
          bodyEl.appendChild(div);
        });
      } else if (data?.plainLyrics) {
        this._rawLrc = data.plainLyrics;
        this._updateOffsetUi();
        bodyEl.innerHTML = "";
        for (const row of data.plainLyrics.split(/\r?\n/)) {
          const div = document.createElement("div");
          div.className = "cd-lyr-line plain";
          div.textContent = row || "\u00A0";
          bodyEl.appendChild(div);
        }
      } else {
        this._updateOffsetUi();
        bodyEl.innerHTML = `<div class="cd-muted">Текст для этого трека не найден.</div>`;
      }
    },

    currentLine(trackId, position) {
      if (!this.active || trackId !== this._trackId) return "";
      const time = position + this._getOffset() + 0.25;
      return this._lines.findLast(line => line.time <= time)?.text || "";
    },

    _tick(force = false, state) {
      const pipOpen = this._CD.modules.get("miniplayer")?.isOpen?.();
      if (!this._open && !pipOpen) return;
      const st = state === undefined ? this._CD.dz.state() : state;
      if (!st?.song?.id) return;
      if (st.song.id !== this._trackId || (force && !this._lines.length && !this._rawLrc)) {
        this._loadTrack(st.song);
        return;
      }
      if (!this._open) return;
      this._syncNativeActionBtn();

      // Update progress bar and play/pause icon
      const fillEl = this._overlay.querySelector("#cd-lyr-progress-fill");
      if (fillEl) {
        const pct = st.duration > 0 ? Math.max(0, Math.min(100, (st.position / st.duration) * 100)) : 0;
        fillEl.style.width = `${pct.toFixed(1)}%`;
      }
      const ppIcon = this._overlay.querySelector("#cd-lyr-pp-icon");
      if (ppIcon) {
        ppIcon.innerHTML = st.playing
          ? '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>'
          : '<path d="M8 5v14l11-7z"/>';
      }

      if (!this._lines.length) return;
      const effPos = st.position + this._getOffset() + 0.25;
      let idx = -1;
      for (let i = 0; i < this._lines.length; i++) {
        if (effPos >= this._lines[i].time) idx = i;
        else break;
      }
      if (idx !== this._activeIdx) {
        this._activeIdx = idx;
        const nodes = this._overlay.querySelectorAll(".cd-lyr-line");
        nodes.forEach((n, i) => {
          n.classList.toggle("active", i === idx);
          n.classList.toggle("near", idx >= 0 && Math.abs(i - idx) === 1);
        });
        if (idx >= 0 && nodes[idx]) {
          this._smoothScrollToLine(nodes[idx]);
        }
      }
    },

    _smoothScrollToLine(node) {
      const box = this._overlay?.querySelector(".cd-lyr-right");
      if (!box || typeof requestAnimationFrame !== "function" || typeof performance === "undefined") {
        node.scrollIntoView?.({ block: "center", behavior: "smooth" });
        return;
      }
      if (this._scrollRaf) {
        cancelAnimationFrame(this._scrollRaf);
        this._scrollRaf = null;
      }
      const start = box.scrollTop;
      const boxRect = box.getBoundingClientRect();
      const nodeRect = node.getBoundingClientRect();
      const target = Math.max(0, start + (nodeRect.top - boxRect.top) - (box.clientHeight - nodeRect.height) / 2);
      const delta = target - start;
      if (Math.abs(delta) < 1) return;
      const duration = 700;
      let t0 = null;
      const step = (now) => {
        if (t0 === null) t0 = now;
        const p = Math.max(0, Math.min(1, (now - t0) / duration));
        const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        box.scrollTop = start + delta * eased;
        if (p < 1 && this._open) this._scrollRaf = requestAnimationFrame(step);
        else this._scrollRaf = null;
      };
      this._scrollRaf = requestAnimationFrame(step);
    }
  });
