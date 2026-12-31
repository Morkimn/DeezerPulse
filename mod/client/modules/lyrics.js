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
        if (wantTitle && (!t || !(t.includes(wantTitle) || wantTitle.includes(t)))) continue;
        if (wantArtist && (!a || !(a.includes(wantArtist) || wantArtist.includes(a)))) continue;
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
      },
      {
        key: "lyrics:karaoke",
        type: "toggle",
        label: "Пословное караоке (Spicy Lyrics)",
        hint: "Анимация по слогам и словам (Apple Music / Spicy Lyrics). Если у трека нет пословной синхронизации — используется обычный текст",
        default: true
      },
      {
        key: "lyrics:fontSize",
        type: "range",
        label: "Размер шрифта текста",
        min: 18,
        max: 42,
        step: 2,
        unit: " px",
        default: 28
      }
    ],

    _open: false,
    _floatWin: null,
    _trackId: "",
    _rawLrc: "",
    _currentSong: null,
    _lines: [],
    _isSyllable: false,
    _sylRaf: 0,
    _playing: false,
    _basePos: 0,
    _posStamp: 0,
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
        #cd-lyr-canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 0;
          pointer-events: none;
          display: none;
        }
        #cd-lyr-canvas.active { display: block; }
        .cd-lyr-line {
          max-width: 660px;
          text-align: center;
          font-size: var(--cd-lyr-size, clamp(22px, 2.4vw, 34px));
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
          transform: scale(1.045);
          text-shadow: 0 4px 26px rgba(255, 255, 255, 0.22);
        }
        .cd-lyr-line.syllable {
          text-shadow: none;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          align-items: baseline;
          row-gap: 4px;
        }
        .cd-lyr-line.syllable.duet {
          opacity: 0.24;
          font-style: italic;
        }
        .cd-lyr-line.syllable.active {
          transform: scale(1.035);
          opacity: 1;
          filter: none;
        }
        .cd-lyr-word {
          display: inline-flex;
          align-items: baseline;
          white-space: nowrap;
        }
        .cd-lyr-word.sp {
          margin-right: 0.28em;
        }
        .cd-lyr-syl {
          display: inline-block;
          background: linear-gradient(
            90deg,
            #ffffff 0%,
            #ffffff calc(var(--p, 0%) - 16%),
            rgba(255, 255, 255, 0.32) var(--p, 0%),
            rgba(255, 255, 255, 0.32) 100%
          );
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
          transform: translate3d(0, var(--y, 0px), 0) scale(var(--s, 1));
          filter: drop-shadow(0 0 var(--g, 0px) rgba(255, 255, 255, var(--ga, 0)));
          will-change: transform;
        }
        .cd-lyr-line.syllable:not(.active) .cd-lyr-syl {
          -webkit-text-fill-color: #ffffff;
          background: none;
          transform: none;
          filter: none;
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
            localStorage.removeItem("cd:spicy-lyrics:v1");
            for (const key of CD._cache.keys()) {
              if (key.includes("lrclib.net") || key.includes("lyricsplus") || key.includes("spicylyrics")) {
                CD._cache.delete(key);
              }
            }
            CD.toast("Кэш текстов очищен");
          };
          card.appendChild(clear);
          el.appendChild(card);

          const apiCard = document.createElement("div");
          apiCard.className = "cd-card";
          apiCard.innerHTML = `
            <div class="cd-card-title" style="margin-bottom:4px">Spicy Lyrics & Spotify (опционально)</div>
            <div class="cd-muted" style="margin-bottom:10px">Пословная синхронизация работает автоматически без ключей. Свой ключ Spicy Lyrics или Spotify Client ID / Secret нужны только если вы хотите использовать собственный доступ к api.spicylyrics.org.</div>
          `;
          const fields = [
            { key: "lyrics:spicyApiKey", label: "Spicy Lyrics API Key", type: "password", placeholder: "Необязательно" },
            { key: "lyrics:spotifyClientId", label: "Spotify Client ID", type: "text", placeholder: "Необязательно" },
            { key: "lyrics:spotifyClientSecret", label: "Spotify Client Secret", type: "password", placeholder: "Необязательно" }
          ];
          for (const f of fields) {
            const row = document.createElement("div");
            row.className = "cd-row";
            row.innerHTML = `<div class="cd-row-text"><div class="cd-row-label">${f.label}</div></div>`;
            const inp = document.createElement("input");
            inp.type = f.type;
            inp.className = "cd-input";
            inp.style.maxWidth = "240px";
            inp.placeholder = f.placeholder;
            inp.value = String(CD.getSetting(f.key, "") || "");
            inp.onchange = () => {
              CD.setSetting(f.key, inp.value.trim());
              CD.toast("Сохранено");
            };
            row.appendChild(inp);
            apiCard.appendChild(row);
          }
          el.appendChild(apiCard);
        }
      });

      const overlay = document.createElement("div");
      overlay.id = "cd-lyrics-overlay";
      overlay.innerHTML = `
        <div class="cd-lyr-bg" id="cd-lyr-bg"></div>
        <canvas id="cd-lyr-canvas"></canvas>
        <div class="cd-lyr-actions">
          <div class="cd-lyr-offset-group" title="Размер шрифта текста">
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-font-minus" title="Уменьшить шрифт">A−</button>
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-font-plus" title="Увеличить шрифт">A+</button>
          </div>
          <div class="cd-lyr-offset-group" id="cd-lyr-offset-group" title="Сдвиг тайминга текста (клик по числу — сброс)">
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-off-minus" title="Текст раньше (−0.5с)">−</button>
            <span class="cd-lyr-offset-val" id="cd-lyr-off-val">0.0с</span>
            <button type="button" class="cd-lyr-offset-btn" id="cd-lyr-off-plus" title="Текст позже (+0.5с)">+</button>
          </div>
          <button type="button" class="cd-lyr-icon-btn" id="cd-lyr-float" title="Плавающее окно текста поверх всех окон" aria-label="Плавающий текст">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
              <rect x="3" y="5" width="18" height="14" rx="2"></rect>
              <line x1="7" y1="12" x2="17" y2="12"></line>
              <line x1="9" y1="15" x2="15" y2="15"></line>
            </svg>
          </button>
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
            <div class="cd-lyr-meta" id="cd-lyr-meta"></div>
          </div>
          <div class="cd-lyr-progress" id="cd-lyr-progress" title="Перемотать">
            <div class="cd-lyr-progress-track">
              <div class="cd-lyr-progress-fill" id="cd-lyr-progress-fill"></div>
            </div>
          </div>
        </div>
        <div class="cd-lyr-right" id="cd-lyr-body"></div>
      `;
      overlay.querySelector("#cd-lyr-font-minus").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._adjustFontSize(-2);
      });
      overlay.querySelector("#cd-lyr-font-plus").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._adjustFontSize(2);
      });
      overlay.querySelector("#cd-lyr-float").addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._toggleFloatWin();
      });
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
      this._applyFontSize();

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
      this._stopSyllableRaf();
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
      this._closeFloatWin();
      this._overlay?.remove();
      this._open = false;
      this._trackId = "";
      this._lines = [];
      this._isSyllable = false;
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
      this._CD.modules.get("visuals")?._syncCoverAnim?.();
      document.documentElement.classList.toggle("cd-lyrics-lock", this._open);
      document.body.classList.toggle("cd-lyrics-lock", this._open);
      this._overlay?.classList.toggle("open", this._open);
      document.getElementById("cd-player-lyrics-btn")?.classList.toggle("active", this._open);
      this._CD.syncTheme?.();
      if (this._open) {
        this._syncNativeActionBtn();
        this._tick(true);
        if (this._isSyllable) this._startSyllableRaf();
      } else {
        this._stopSyllableRaf();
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
      const key = song.id + ":" + mode + ":matched";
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

      const options = { ttl: 24 * 60 * 60 * 1000, timeoutMs: 2500 };
      const get = path => this._CD.net.json(`https://lrclib.net/api/${path}`, options).catch(() => null);
      const q = `${LyricsMatcher.clean(song.artist)} ${LyricsMatcher.clean(song.title)}`.trim();
      const exactRequest = get(`get?${params.toString()}`);
      const search = mode === "extended" && q ? get(`search?q=${encodeURIComponent(q)}`) : null;
      const exact = await exactRequest;

      if (exact?.syncedLyrics || (mode === "exact" && exact?.plainLyrics)) {
        return { ...exact, label: "LRCLIB (точный)" };
      }
      if (!search) return exact?.plainLyrics ? { ...exact, label: "LRCLIB (точный)" } : null;
      const list = await search;
      // Only replace an exact plain text with a synced copy of the same song.
      const candidates = exact?.plainLyrics && Array.isArray(list)
        ? list.filter(c => c?.syncedLyrics &&
            LyricsMatcher.clean(c.trackName) === LyricsMatcher.clean(song.title) &&
            LyricsMatcher.clean(c.artistName) === LyricsMatcher.clean(song.artist))
        : list;
      const best = LyricsMatcher.pickBest(candidates, song);
      if (best) return { ...best, label: "LRCLIB (расширенный)" };
      return exact?.plainLyrics ? { ...exact, label: "LRCLIB" } : null;
    },

    _tryDeezerDomLyrics() {
      const nodes = [...document.querySelectorAll('[data-testid="lyrics_line"]')];
      const text = nodes.map((n) => n.textContent.trim()).filter(Boolean).join("\n");
      return text ? { plainLyrics: text, label: "Deezer" } : null;
    },

    async _loadTrack(song) {
      const request = this._request = Symbol();
      this._stopSyllableRaf();
      this._trackId = song.id;
      this._currentSong = song;
      this._rawLrc = "";
      this._lines = [];
      this._isSyllable = false;
      this._activeIdx = -1;

      const bgEl = this._overlay.querySelector("#cd-lyr-bg");
      const coverEl = this._overlay.querySelector("#cd-lyr-cover");
      const titleEl = this._overlay.querySelector("#cd-lyr-track");
      const artistEl = this._overlay.querySelector("#cd-lyr-artist");
      const metaEl = this._overlay.querySelector("#cd-lyr-meta");
      const bodyEl = this._overlay.querySelector("#cd-lyr-body");

      const coverUrl = this._CD.dz.coverUrl(song.cover, 500);
      coverEl.src = coverUrl;
      coverEl.style.visibility = coverUrl ? "visible" : "hidden";
      if (bgEl) bgEl.style.backgroundImage = coverUrl ? `url("${coverUrl}")` : "none";
      titleEl.textContent = song.title || "Без названия";
      artistEl.textContent = song.artist || "";
      if (metaEl) metaEl.textContent = "";
      bodyEl.innerHTML = `<div class="cd-muted">Поиск текста...</div>`;

      const wantSyllable = this._CD.getSetting("lyrics:karaoke", true) !== false;
      const pref = this._CD.getSetting("lyrics:source", "lrclib-first");
      const mode = this._CD.getSetting("lyrics:searchMode", "extended");

      const applySyllable = (spicy) => {
        if (this._request !== request || this._trackId !== song.id) return;
        this._isSyllable = true;
        this._activeIdx = -1;
        this._lines = spicy.lines;
        this._rawLrc = spicy.lines.map((l) => {
          const m = Math.floor(l.time / 60);
          const s = (l.time % 60).toFixed(2).padStart(5, "0");
          return `[${String(m).padStart(2, "0")}:${s}] ${l.text}`;
        }).join("\n");
        if (metaEl) metaEl.textContent = `${spicy.source} · пословная синхронизация`;
        this._updateOffsetUi();
        this._renderSyllableLines(bodyEl, spicy.lines);
        if (this._open) {
          this._animateSyllables(this._getSmoothPosition() + this._getOffset() + 0.08);
          this._startSyllableRaf();
        }
      };

      const applyStandard = (data) => {
        if (this._request !== request || this._trackId !== song.id || this._isSyllable) return;
        if (data?.syncedLyrics) {
          this._rawLrc = data.syncedLyrics;
          this._lines = this._parseLrc(data.syncedLyrics);
          this._activeIdx = -1;
          if (metaEl) metaEl.textContent = data.label || "LRCLIB";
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
          this._tick(false);
        } else if (data?.plainLyrics) {
          this._rawLrc = data.plainLyrics;
          if (metaEl) metaEl.textContent = data.label || "";
          this._updateOffsetUi();
          bodyEl.innerHTML = "";
          for (const row of data.plainLyrics.split(/\r?\n/)) {
            const div = document.createElement("div");
            div.className = "cd-lyr-line plain";
            div.textContent = row || "\u00A0";
            bodyEl.appendChild(div);
          }
        }
      };

      // Fetch Spicy Lyrics and standard LRCLIB/Deezer in parallel so standard lyrics appear immediately
      const fetchStandard = async () => {
        if (pref === "deezer-first") {
          return this._tryDeezerDomLyrics() || (await this._fetchLrclib(song, mode));
        }
        if (pref === "lrclib-only") {
          return this._fetchLrclib(song, mode);
        }
        return (await this._fetchLrclib(song, mode)) || this._tryDeezerDomLyrics();
      };

      const spicyPromise = (pref !== "lrclib-only" && wantSyllable && window.CleanDeezerSpicyLyrics)
        ? window.CleanDeezerSpicyLyrics.fetch(this._CD, song).catch(() => null)
        : Promise.resolve(null);
      const stdPromise = fetchStandard().catch(() => null);

      let showedStandard = false;
      stdPromise.then((data) => {
        if (this._request !== request || this._trackId !== song.id || this._isSyllable) return;
        if (data?.syncedLyrics || data?.plainLyrics) {
          showedStandard = true;
          applyStandard(data);
        }
      });

      // Bound the wait for karaoke even when the provider tries several endpoints.
      let timer;
      const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(null), 3000); });
      const spicy = await Promise.race([spicyPromise, deadline]);
      clearTimeout(timer);
      if (this._request !== request || this._trackId !== song.id) return;
      if (spicy?.mode === "syllable" && Array.isArray(spicy.lines) && spicy.lines.length) {
        applySyllable(spicy);
        return;
      }

      const std = await stdPromise;
      if (this._request !== request || this._trackId !== song.id) return;
      if (!showedStandard) {
        if (std?.syncedLyrics || std?.plainLyrics) {
          applyStandard(std);
        } else {
          this._updateOffsetUi();
          bodyEl.innerHTML = `<div class="cd-muted">Текст не найден</div>`;
        }
      }
    },

    _renderSyllableLines(bodyEl, lines) {
      bodyEl.innerHTML = "";
      lines.forEach((line, idx) => {
        const div = document.createElement("div");
        div.className = "cd-lyr-line syllable" + (line.opposite ? " duet" : "");
        div.dataset.idx = String(idx);
        const sylEls = [];
        for (const word of line.words || []) {
          const wSpan = document.createElement("span");
          wSpan.className = "cd-lyr-word" + (word.spaceAfter ? " sp" : "");
          for (const syl of word.syllables || []) {
            const sSpan = document.createElement("span");
            sSpan.className = "cd-lyr-syl";
            sSpan.textContent = syl.text;
            wSpan.appendChild(sSpan);
            sylEls.push({ el: sSpan, start: syl.start, end: syl.end });
          }
          div.appendChild(wSpan);
        }
        line._sylEls = sylEls;
        line._el = div;
        div.addEventListener("click", () => this._CD.dz.seek(Math.max(0, line.time - this._getOffset())));
        bodyEl.appendChild(div);
      });
    },

    _getSmoothPosition() {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!this._playing) return this._basePos;
      const dt = Math.max(0, Math.min(0.6, (now - this._posStamp) / 1000));
      return this._basePos + dt;
    },

    _startSyllableRaf() {
      if (this._sylRaf || typeof requestAnimationFrame !== "function") return;
      const step = () => {
        if (!this._open || !this._isSyllable) {
          this._sylRaf = 0;
          return;
        }
        const effPos = this._getSmoothPosition() + this._getOffset() + 0.08;
        this._animateSyllables(effPos);
        this._sylRaf = requestAnimationFrame(step);
      };
      this._sylRaf = requestAnimationFrame(step);
    },

    _stopSyllableRaf() {
      if (this._sylRaf && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this._sylRaf);
      }
      this._sylRaf = 0;
    },

    _animateSyllables(effPos) {
      if (!this._isSyllable || !this._lines.length) return;
      let idx = -1;
      for (let i = 0; i < this._lines.length; i++) {
        if (effPos >= this._lines[i].time) idx = i;
        else break;
      }
      if (idx !== this._activeIdx) {
        const prevIdx = this._activeIdx;
        this._activeIdx = idx;
        for (let i = 0; i < this._lines.length; i++) {
          const el = this._lines[i]._el;
          if (!el) continue;
          el.classList.toggle("active", i === idx);
          el.classList.toggle("near", idx >= 0 && Math.abs(i - idx) === 1);
        }
        if (prevIdx >= 0 && this._lines[prevIdx]?._sylEls) {
          for (const s of this._lines[prevIdx]._sylEls) {
            s.el.style.removeProperty("--p");
            s.el.style.removeProperty("--y");
            s.el.style.removeProperty("--s");
            s.el.style.removeProperty("--g");
            s.el.style.removeProperty("--ga");
          }
        }
        if (idx >= 0 && this._lines[idx]?._el) {
          this._smoothScrollToLine(this._lines[idx]._el);
        }
      }
      if (idx < 0) return;
      const line = this._lines[idx];
      for (const s of line._sylEls || []) {
        const dur = Math.max(0.06, s.end - s.start);
        if (effPos <= s.start) {
          s.el.style.setProperty("--p", "0%");
          s.el.style.setProperty("--y", "0px");
          s.el.style.setProperty("--s", "1");
          s.el.style.setProperty("--g", "0px");
          s.el.style.setProperty("--ga", "0");
        } else if (effPos >= s.end) {
          s.el.style.setProperty("--p", "116%");
          s.el.style.setProperty("--y", "-0.6px");
          s.el.style.setProperty("--s", "1");
          s.el.style.setProperty("--g", "4px");
          s.el.style.setProperty("--ga", "0.14");
        } else {
          const p = (effPos - s.start) / dur;
          // Bell-curve lift & bloom peaking while syllable is actively sung (Spicy Lyrics style)
          const arc = Math.sin(p * Math.PI);
          const emph = Math.min(1.6, 0.75 + dur * 0.9);
          const lift = (-2.6 * arc * Math.min(1.25, emph)).toFixed(2);
          const scale = (1 + 0.032 * arc * Math.min(1.2, emph)).toFixed(4);
          const glowR = (10 * arc * emph).toFixed(1);
          const glowA = (0.42 * arc * Math.min(1.3, emph)).toFixed(3);
          s.el.style.setProperty("--p", `${(p * 116).toFixed(1)}%`);
          s.el.style.setProperty("--y", `${lift}px`);
          s.el.style.setProperty("--s", scale);
          s.el.style.setProperty("--g", `${glowR}px`);
          s.el.style.setProperty("--ga", glowA);
        }
      }
    },

    currentLine(trackId, position) {
      if (!this.active || trackId !== this._trackId) return "";
      const time = position + this._getOffset() + 0.25;
      return this._lines.findLast(line => line.time <= time)?.text || "";
    },

    _applyFontSize() {
      const size = Math.max(18, Math.min(42, Number(this._CD?.getSetting("lyrics:fontSize", 28)) || 28));
      this._overlay?.style?.setProperty?.("--cd-lyr-size", `${size}px`);
    },

    _adjustFontSize(delta) {
      const cur = Number(this._CD.getSetting("lyrics:fontSize", 28)) || 28;
      const next = Math.max(18, Math.min(42, cur + delta));
      this._CD.setSetting("lyrics:fontSize", next);
      this._applyFontSize();
      this._CD.toast(`Размер шрифта: ${next} px`);
    },

    _closeFloatWin() {
      try { this._floatWin?.close(); } catch {}
      this._floatWin = null;
    },

    _toggleFloatWin() {
      if (this._floatWin && !this._floatWin.closed) {
        this._closeFloatWin();
        return;
      }
      try {
        const win = window.open("about:blank", "cd-lyrics-pip", "width=460,height=148,resizable=yes");
        if (!win) return this._CD.toast("Не удалось открыть плавающее окно текста");
        this._floatWin = win;
        if (!win.document.head || !win.document.body) {
          win.document.open();
          win.document.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
          win.document.close();
        }
        win.document.title = "Deezer · Текст";
        const style = win.document.createElement("style");
        style.textContent = `
          * { box-sizing: border-box; margin: 0; padding: 0; }
          html, body {
            width: 100%; height: 100%; overflow: hidden;
            background: rgba(16, 16, 22, 0.96); color: #f4f4f6;
            font-family: 'Segoe UI', system-ui, sans-serif;
            user-select: none; display: flex; flex-direction: column;
            border: 1px solid rgba(255,255,255,0.1);
          }
          .bar {
            height: 28px; flex-shrink: 0; display: flex; align-items: center;
            justify-content: space-between; padding: 0 10px;
            border-bottom: 1px solid rgba(255,255,255,0.07);
            -webkit-app-region: drag; font-size: 11px; color: rgba(255,255,255,0.55);
          }
          .bar-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 82%; }
          .bar-close {
            -webkit-app-region: no-drag; background: transparent; border: none;
            color: rgba(255,255,255,0.7); width: 24px; height: 24px; border-radius: 6px;
            cursor: pointer; font-size: 14px; line-height: 1;
          }
          .bar-close:hover { background: #e81123; color: #fff; }
          .body {
            flex: 1; display: flex; flex-direction: column; align-items: center;
            justify-content: center; text-align: center; padding: 10px 18px; gap: 6px; cursor: pointer;
          }
          .cur { font-size: 19px; font-weight: 700; line-height: 1.25; color: #fff; text-shadow: 0 2px 16px rgba(162,56,255,0.45); }
          .nxt { font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.45); }
        `;
        win.document.head.appendChild(style);
        win.document.body.innerHTML = `
          <div class="bar"><span class="bar-title" id="fl-track">Deezer · Текст</span><button type="button" class="bar-close" id="fl-close">×</button></div>
          <div class="body" id="fl-body" title="Клик — пауза / играть"><div class="cur" id="fl-cur">…</div><div class="nxt" id="fl-nxt"></div></div>
        `;
        win.document.getElementById("fl-close").addEventListener("click", () => this._closeFloatWin());
        win.document.getElementById("fl-body").addEventListener("click", () => this._CD.dz.togglePlay());
        const onClose = () => { this._floatWin = null; };
        win.addEventListener("pagehide", onClose);
        win.addEventListener("beforeunload", onClose);
        this._tick(true);
      } catch {
        this._CD.toast("Не удалось открыть плавающее окно текста");
      }
    },

    _syncFloatWin(song, idx) {
      const win = this._floatWin;
      if (!win || win.closed) return;
      const doc = win.document;
      const tr = doc.getElementById("fl-track");
      const cur = doc.getElementById("fl-cur");
      const nxt = doc.getElementById("fl-nxt");
      if (tr && song) tr.textContent = `${song.artist ? song.artist + " — " : ""}${song.title || ""}`;
      if (cur) cur.textContent = idx >= 0 && this._lines[idx] ? this._lines[idx].text : (this._lines.length ? "♪" : "Нет синхронного текста");
      if (nxt) nxt.textContent = idx >= 0 && this._lines[idx + 1] ? this._lines[idx + 1].text : "";
    },

    _tick(force = false, state) {
      const pipOpen = this._CD.modules.get("miniplayer")?.isOpen?.();
      const floatOpen = Boolean(this._floatWin && !this._floatWin.closed);
      if (!this._open && !pipOpen && !floatOpen) return;
      const st = state === undefined ? this._CD.dz.state() : state;
      if (!st?.song?.id) return;
      if (st.song.id !== this._trackId || (force && !this._lines.length && !this._rawLrc)) {
        this._loadTrack(st.song);
        return;
      }
      this._basePos = Number(st.position) || 0;
      this._posStamp = typeof performance !== "undefined" ? performance.now() : Date.now();
      this._playing = Boolean(st.playing);

      const lead = this._isSyllable ? 0.08 : 0.25;
      const effPos = this._basePos + this._getOffset() + lead;
      let idx = -1;
      for (let i = 0; i < this._lines.length; i++) {
        if (effPos >= this._lines[i].time) idx = i;
        else break;
      }
      if (floatOpen) this._syncFloatWin(st.song, idx);
      if (!this._open) return;
      this._applyFontSize();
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
      if (this._isSyllable) {
        this._animateSyllables(effPos);
        if (!this._sylRaf) this._startSyllableRaf();
        return;
      }
      const nodes = this._overlay.querySelectorAll(".cd-lyr-line");
      if (idx !== this._activeIdx) {
        this._activeIdx = idx;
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
