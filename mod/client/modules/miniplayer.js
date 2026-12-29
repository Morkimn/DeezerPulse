  window.CleanDeezer.register({
    id: "miniplayer",
    title: "Мини-плеер (поверх окон)",
    description: "Компактное окно Picture-in-Picture с обложкой, управлением и прогрессом трека (кнопка в плеере или Alt+P)",
    defaultEnabled: true,

    _pipWin: null,
    _fallbackEl: null,
    _timer: null,
    _observer: null,

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "miniplayer",
        `
        #cd-player-pip-btn {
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
          flex-shrink: 0;
          transition: opacity 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-player-pip-btn:hover { opacity: 1; background: rgba(128, 128, 128, 0.16); }
        #cd-player-pip-btn.active { opacity: 1; color: #a238ff; }
        #cd-player-pip-btn svg { width: 18px; height: 18px; display: block; }
        `
      );

      this._mountButton();
      this._observer = this._CD.on("dom:layout", () => this._mountButton());


      this._onKey = (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyP") {
          e.preventDefault();
          this.toggle();
        }
      };
      document.addEventListener("keydown", this._onKey);
      this._timer = CD.every(500, st => this._sync(st));
    },

    teardown(CD) {
      this._timer?.();
      this._observer?.();
      if (this._onKey) document.removeEventListener("keydown", this._onKey);
      this._close();
      document.getElementById("cd-player-pip-btn")?.closest("li[data-cd-pip-wrap]")?.remove();
      document.getElementById("cd-player-pip-btn")?.remove();
      CD.removeStyle("miniplayer");
    },

    _mountButton() {
      if (document.getElementById("cd-player-pip-btn")) return;
      const lyricsBtn = document.getElementById("cd-player-lyrics-btn");
      const queueBtn =
        document.querySelector('[data-testid="queue_list_button"]') ||
        document.querySelector('#page_player [aria-label*="Очеред"], #page_player [aria-label*="Queue"]');
      const anchor = lyricsBtn || queueBtn;
      if (!anchor) return;

      const refItem = anchor.closest("li") || anchor;
      const container = refItem.parentElement;
      if (!container) return;

      const btn = document.createElement("button");
      btn.id = "cd-player-pip-btn";
      btn.type = "button";
      btn.title = "Мини-плеер (Alt+P)";
      btn.setAttribute("aria-label", "Мини-плеер");
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2"></rect>
          <rect x="12" y="11" width="6" height="5" rx="1" fill="currentColor"></rect>
        </svg>
      `;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggle();
      });

      if (container.tagName === "UL" || container.tagName === "OL") {
        const li = document.createElement("li");
        li.setAttribute("data-cd-pip-wrap", "1");
        li.style.cssText = "display:inline-flex;align-items:center;list-style:none;";
        li.appendChild(btn);
        container.insertBefore(li, refItem);
      } else {
        container.insertBefore(btn, refItem);
      }
    },

    _close() {
      try {
        this._pipWin?.close();
      } catch {}
      this._pipWin = null;
      document.getElementById("cd-player-pip-btn")?.classList.remove("active");
    },

    _pinned: true,
    _lastNonZeroVol: 0.5,

    _getShuffle() {
      const p = this._CD.dz.raw();
      if (typeof p?.isShuffle === "function") return Boolean(p.isShuffle());
      return Boolean(document.querySelector('[data-testid="shuffle_button"][aria-pressed="true"]'));
    },

    _toggleShuffle() {
      const p = this._CD.dz.raw();
      if (typeof p?.control?.setShuffle === "function") {
        p.control.setShuffle(!this._getShuffle());
        return;
      }
      const btn = document.querySelector('[data-testid="shuffle_button"], [data-testid*="shuffle"]');
      btn?.click();
    },

    _getRepeat() {
      const p = this._CD.dz.raw();
      if (typeof p?.getRepeat === "function") return Number(p.getRepeat()) || 0;
      return 0;
    },

    _cycleRepeat() {
      const p = this._CD.dz.raw();
      if (typeof p?.control?.setRepeat === "function") {
        p.control.setRepeat((this._getRepeat() + 1) % 3);
        return;
      }
      const btn = document.querySelector('[data-testid="repeat_button"], [data-testid*="repeat"]');
      btn?.click();
    },

    _isLiked() {
      const cdLike = document.getElementById("cd-like-btn");
      if (cdLike) return cdLike.classList.contains("liked");
      const nativeLike =
        document.querySelector('#page_player [data-testid="add_to_favorite_button_on"]') ||
        document.querySelector('#page_player [data-testid*="favorite_button"][aria-pressed="true"]');
      return Boolean(nativeLike);
    },

    _toggleLike() {
      const btn =
        document.getElementById("cd-like-btn") ||
        document.querySelector('#page_player [data-testid="add_to_favorite_button_off"], #page_player [data-testid="add_to_favorite_button_on"], #page_player [data-testid*="favorite_button"]');
      btn?.click();
    },

    _triggerDislike() {
      const btn =
        document.getElementById("cd-dislike-btn") ||
        document.querySelector('#page_player [data-testid="dislike_button"], #page_player [data-testid="dont_recommend_button"], #page_player [data-testid*="dislike"]');
      if (btn) {
        btn.click();
        return;
      }
      const reco = this._CD.modules.get("reco");
      if (typeof reco?.dislikeCurrent === "function") reco.dislikeCurrent();
    },

    _setVol(val) {
      const v = Math.max(0, Math.min(1, Number(val) || 0));
      if (v > 0.01) this._lastNonZeroVol = v;
      if (this._CD.volume) {
        this._CD.volume.written = null;
        this._CD.volume.base = v;
      }
      this._CD.dz.setVolume(v);
      this._sync();
    },

    _toggleMute() {
      const cur = this._CD.dz.state()?.volume;
      if (Number.isFinite(cur) && cur > 0.005) {
        this._lastNonZeroVol = cur;
        this._setVol(0);
      } else {
        this._setVol(this._lastNonZeroVol > 0.05 ? this._lastNonZeroVol : 0.5);
      }
    },

    async toggle() {
      if (this._pipWin && !this._pipWin.closed) {
        this._close();
        return;
      }

      try {
        const win = window.open("about:blank", "cd-miniplayer", "width=280,height=368,resizable=yes");
        if (!win) {
          this._CD.toast("Не удалось открыть мини-плеер");
          return;
        }
        this._pipWin = win;
        this._pinned = true;
        document.getElementById("cd-player-pip-btn")?.classList.add("active");

        if (!win.document.head || !win.document.body) {
          win.document.open();
          win.document.write("<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>");
          win.document.close();
        }
        win.document.title = "Deezer · Мини-плеер";

        const ICONS = {
          pinOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M16 3l5 5-2 2-2-1-4 4 1 4-2 2-4-4-5 5-1-1 5-5-4-4 2-2 4 1 4-4-1-2 2-2z"/></svg>',
          pinOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
          close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
          volOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
          volMute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>',
          shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
          prev: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="4" y="5" width="2.6" height="14" rx="1"/><path d="M19.2 5.7a1 1 0 0 0-1.5-.85L8.4 11.15a1 1 0 0 0 0 1.7l9.3 6.3a1 1 0 0 0 1.5-.85V5.7z"/></svg>',
          next: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="17.4" y="5" width="2.6" height="14" rx="1"/><path d="M4.8 5.7a1 1 0 0 1 1.5-.85l9.3 6.3a1 1 0 0 1 0 1.7l-9.3 6.3a1 1 0 0 1-1.5-.85V5.7z"/></svg>',
          play: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7.5 4.9a1.2 1.2 0 0 1 1.82-1.02l11.2 7.1a1.2 1.2 0 0 1 0 2.04l-11.2 7.1A1.2 1.2 0 0 1 7.5 19.1V4.9z"/></svg>',
          pause: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4.5" width="4.4" height="15" rx="1.2"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.2"/></svg>',
          repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
          repeatOne: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><path d="M11.5 10.5l1-.8V14.5"/></svg>',
          like: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
          likeFilled: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
          dislike: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 12.57L12 20l-7.5-7.43A5 5 0 0 1 12 6.01a5 5 0 0 1 7.5 6.56z"/><line x1="3" y1="3" x2="21" y2="21"/></svg>'
        };
        this._icons = ICONS;

        const style = win.document.createElement("style");
        style.textContent = `
          * { box-sizing: border-box; margin: 0; padding: 0; }
          html, body {
            width: 100%;
            height: 100%;
            overflow: hidden;
            background: #242426;
            color: #f4f4f6;
            font-family: ${getComputedStyle(document.body).fontFamily || "'Segoe UI', system-ui, sans-serif"};
            user-select: none;
            -webkit-font-smoothing: antialiased;
          }
          body {
            display: flex;
            flex-direction: column;
            border: 1px solid rgba(255, 255, 255, 0.08);
          }
          .titlebar {
            height: 34px;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: flex-end;
            border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            -webkit-app-region: drag;
          }
          .tb-btn {
            -webkit-app-region: no-drag;
            width: 40px;
            height: 34px;
            border: none;
            background: transparent;
            color: rgba(255, 255, 255, 0.72);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background-color 120ms ease, color 120ms ease;
          }
          .tb-btn:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }
          .tb-btn.close:hover { background: #e81123; color: #ffffff; }
          .tb-btn.pinned { color: #ffffff; }
          .tb-btn svg { width: 15px; height: 15px; display: block; }

          .stage {
            flex: 1;
            min-height: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 14px 18px 16px;
          }
          .cover-wrap {
            position: relative;
            width: 100%;
            max-width: min(100%, calc(100vh - 134px));
            aspect-ratio: 1 / 1;
            border-radius: 12px;
            overflow: hidden;
            background: #18181a;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
            flex-shrink: 0;
          }
          .cover {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
          }
          .cover-overlay {
            position: absolute;
            inset: 0;
            background: rgba(0, 0, 0, 0.42);
            opacity: 0;
            transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            padding: 12px;
          }
          .cover-wrap:hover .cover-overlay,
          .cover-wrap.dragging .cover-overlay {
            opacity: 1;
          }

          .vol-pill {
            display: flex;
            align-items: center;
            gap: 8px;
            height: 36px;
            padding: 0 12px;
            border-radius: 999px;
            background: rgba(18, 18, 20, 0.72);
            backdrop-filter: blur(10px);
          }
          .vol-mute {
            border: none;
            background: transparent;
            color: rgba(255, 255, 255, 0.85);
            width: 22px;
            height: 22px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            flex-shrink: 0;
          }
          .vol-mute:hover { color: #ffffff; }
          .vol-mute svg { width: 17px; height: 17px; display: block; }
          .vol-pct {
            font-size: 12px;
            font-weight: 500;
            color: rgba(255, 255, 255, 0.78);
            font-variant-numeric: tabular-nums;
            min-width: 30px;
            text-align: right;
            flex-shrink: 0;
          }

          .slider {
            position: relative;
            flex: 1;
            height: 16px;
            display: flex;
            align-items: center;
            cursor: pointer;
          }
          .slider-track {
            width: 100%;
            height: 4px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.2);
            overflow: hidden;
          }
          .slider-fill {
            height: 100%;
            width: 0%;
            border-radius: 999px;
            background: #ffffff;
            transition: width 80ms linear;
          }

          .ov-transport {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
          }
          .ov-btn {
            border: none;
            border-radius: 50%;
            background: rgba(18, 18, 20, 0.74);
            backdrop-filter: blur(8px);
            color: rgba(255, 255, 255, 0.92);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: transform 110ms ease, background-color 140ms ease, color 140ms ease, opacity 140ms ease;
          }
          .ov-btn:hover { background: rgba(28, 28, 32, 0.9); color: #ffffff; }
          .ov-btn:active { transform: scale(0.92); }
          .ov-btn.sm { width: 34px; height: 34px; color: rgba(255, 255, 255, 0.56); }
          .ov-btn.sm svg { width: 15px; height: 15px; }
          .ov-btn.sm.active { color: #ffffff; }
          .ov-btn.md { width: 38px; height: 38px; }
          .ov-btn.md svg { width: 17px; height: 17px; }
          .ov-btn.lg { width: 48px; height: 48px; }
          .ov-btn.lg svg { width: 22px; height: 22px; }

          .ov-bottom {
            display: flex;
            align-items: center;
            justify-content: space-between;
          }
          .ov-btn.react { width: 40px; height: 40px; }
          .ov-btn.react svg { width: 18px; height: 18px; }
          .ov-btn.liked { color: #ff4d79; }

          .meta {
            width: 100%;
            margin-top: 11px;
            text-align: center;
            min-width: 0;
          }
          .title {
            font-size: 15px;
            font-weight: 600;
            color: #f4f4f6;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.25;
          }
          .artist {
            font-size: 13px;
            color: #9a9aa0;
            margin-top: 2px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.25;
          }

          .prog-wrap {
            width: 100%;
            margin-top: 8px;
          }
          .prog-wrap .slider { height: 16px; }

          .dock {
            display: none;
            width: 100%;
            flex-direction: column;
            gap: 12px;
            margin-top: 10px;
          }
          .dock-transport {
            display: flex;
            align-items: center;
            justify-content: space-between;
            width: 100%;
          }
          .dock-btn {
            border: none;
            background: transparent;
            color: rgba(255, 255, 255, 0.56);
            width: 34px;
            height: 34px;
            border-radius: 50%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: transform 110ms ease, color 140ms ease, background-color 140ms ease;
          }
          .dock-btn:hover { color: #ffffff; background: rgba(255, 255, 255, 0.08); }
          .dock-btn:active { transform: scale(0.92); }
          .dock-btn.active { color: #ffffff; }
          .dock-btn.liked { color: #ff4d79; }
          .dock-btn svg { width: 18px; height: 18px; display: block; }
          .dock-btn.play {
            width: 44px;
            height: 44px;
            background: #e8e8ec;
            color: #18181a;
          }
          .dock-btn.play:hover { background: #ffffff; color: #121214; }
          .dock-btn.play svg { width: 20px; height: 20px; }

          @media (min-height: 455px) {
            .cover-overlay { display: none !important; }
            .cover-wrap { max-width: min(100%, calc(100vh - 236px)); }
            .dock { display: flex; }
          }
        `;
        win.document.head.appendChild(style);

        win.document.body.innerHTML = `
          <div class="titlebar">
            <button type="button" class="tb-btn pinned" id="mp-pin" title="Поверх всех окон">${ICONS.pinOn}</button>
            <button type="button" class="tb-btn close" id="mp-close" title="Закрыть">${ICONS.close}</button>
          </div>
          <div class="stage">
            <div class="cover-wrap" id="mp-cover-wrap">
              <img class="cover" id="p-cover" alt="">
              <div class="cover-overlay">
                <div class="vol-pill">
                  <button type="button" class="vol-mute" id="ov-mute" title="Звук">${ICONS.volOn}</button>
                  <div class="slider" id="ov-vol"><div class="slider-track"><div class="slider-fill" id="ov-vol-fill"></div></div></div>
                  <span class="vol-pct" id="ov-vol-pct">50%</span>
                </div>
                <div class="ov-transport">
                  <button type="button" class="ov-btn sm" id="ov-shuffle" title="Перемешать">${ICONS.shuffle}</button>
                  <button type="button" class="ov-btn md" id="ov-prev" title="Предыдущий">${ICONS.prev}</button>
                  <button type="button" class="ov-btn lg" id="ov-toggle" title="Пауза / Играть">${ICONS.pause}</button>
                  <button type="button" class="ov-btn md" id="ov-next" title="Следующий">${ICONS.next}</button>
                  <button type="button" class="ov-btn sm" id="ov-repeat" title="Повтор">${ICONS.repeat}</button>
                </div>
                <div class="ov-bottom">
                  <button type="button" class="ov-btn react" id="ov-dislike" title="Не нравится">${ICONS.dislike}</button>
                  <button type="button" class="ov-btn react" id="ov-like" title="В избранное">${ICONS.like}</button>
                </div>
              </div>
            </div>
            <div class="meta">
              <div class="title" id="p-title">Ничего не играет</div>
              <div class="artist" id="p-artist"></div>
            </div>
            <div class="prog-wrap">
              <div class="slider" id="mp-prog" title="Перемотка"><div class="slider-track"><div class="slider-fill" id="p-fill"></div></div></div>
            </div>
            <div class="dock">
              <div class="dock-transport">
                <button type="button" class="dock-btn" id="dk-dislike" title="Не нравится">${ICONS.dislike}</button>
                <button type="button" class="dock-btn" id="dk-shuffle" title="Перемешать">${ICONS.shuffle}</button>
                <button type="button" class="dock-btn" id="dk-prev" title="Предыдущий">${ICONS.prev}</button>
                <button type="button" class="dock-btn play" id="dk-toggle" title="Пауза / Играть">${ICONS.pause}</button>
                <button type="button" class="dock-btn" id="dk-next" title="Следующий">${ICONS.next}</button>
                <button type="button" class="dock-btn" id="dk-repeat" title="Повтор">${ICONS.repeat}</button>
                <button type="button" class="dock-btn" id="dk-like" title="В избранное">${ICONS.like}</button>
              </div>
              <div class="slider" id="dk-vol" title="Громкость"><div class="slider-track"><div class="slider-fill" id="dk-vol-fill"></div></div></div>
            </div>
          </div>
        `;

        const bindSlider = (el, onChange, onDragState) => {
          const calc = (ev) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 ? Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) : 0;
          };
          el.addEventListener("mousedown", (ev) => {
            ev.preventDefault();
            onDragState?.(true);
            onChange(calc(ev));
            const move = (m) => onChange(calc(m));
            const up = () => {
              onDragState?.(false);
              win.removeEventListener("mousemove", move);
              win.removeEventListener("mouseup", up);
            };
            win.addEventListener("mousemove", move);
            win.addEventListener("mouseup", up);
          });
        };

        const coverWrap = win.document.getElementById("mp-cover-wrap");
        const setDragging = (d) => coverWrap?.classList.toggle("dragging", d);

        bindSlider(win.document.getElementById("ov-vol"), (v) => this._setVol(v), setDragging);
        bindSlider(win.document.getElementById("dk-vol"), (v) => this._setVol(v));
        bindSlider(win.document.getElementById("mp-prog"), (frac) => {
          const dur = this._CD.dz.state()?.duration || 0;
          if (dur > 0) this._CD.dz.seek(frac * dur);
        });

        const pinBtn = win.document.getElementById("mp-pin");
        pinBtn.addEventListener("click", () => {
          this._pinned = !this._pinned;
          pinBtn.classList.toggle("pinned", this._pinned);
          pinBtn.innerHTML = this._pinned ? ICONS.pinOn : ICONS.pinOff;
          this._CD.bridge("/miniplayer-pin", { method: "POST", body: { pinned: this._pinned } });
        });
        win.document.getElementById("mp-close").addEventListener("click", () => this._close());

        win.document.getElementById("ov-mute").addEventListener("click", () => this._toggleMute());
        for (const id of ["ov-prev", "dk-prev"]) {
          win.document.getElementById(id).addEventListener("click", () => this._CD.dz.prev());
        }
        for (const id of ["ov-next", "dk-next"]) {
          win.document.getElementById(id).addEventListener("click", () => this._CD.dz.next());
        }
        for (const id of ["ov-toggle", "dk-toggle"]) {
          win.document.getElementById(id).addEventListener("click", () => {
            this._CD.dz.togglePlay();
            setTimeout(() => this._sync(), 60);
          });
        }
        for (const id of ["ov-shuffle", "dk-shuffle"]) {
          win.document.getElementById(id).addEventListener("click", () => {
            this._toggleShuffle();
            setTimeout(() => this._sync(), 60);
          });
        }
        for (const id of ["ov-repeat", "dk-repeat"]) {
          win.document.getElementById(id).addEventListener("click", () => {
            this._cycleRepeat();
            setTimeout(() => this._sync(), 60);
          });
        }
        for (const id of ["ov-like", "dk-like"]) {
          win.document.getElementById(id).addEventListener("click", () => {
            this._toggleLike();
            setTimeout(() => this._sync(), 120);
          });
        }
        for (const id of ["ov-dislike", "dk-dislike"]) {
          win.document.getElementById(id).addEventListener("click", () => {
            this._triggerDislike();
            setTimeout(() => this._sync(), 120);
          });
        }

        win.addEventListener("wheel", (ev) => {
          ev.preventDefault();
          const cur = this._CD.dz.state()?.volume;
          const base = Number.isFinite(cur) ? cur : 0.5;
          this._setVol(base + (ev.deltaY < 0 ? 0.05 : -0.05));
        }, { passive: false });

        win.addEventListener("keydown", (ev) => {
          if (ev.code === "Space") {
            ev.preventDefault();
            this._CD.dz.togglePlay();
            setTimeout(() => this._sync(), 60);
          } else if (ev.key === "Escape") {
            this._close();
          }
        });

        const onClose = () => {
          this._pipWin = null;
          document.getElementById("cd-player-pip-btn")?.classList.remove("active");
        };
        win.addEventListener("pagehide", onClose);
        win.addEventListener("beforeunload", onClose);

        this._sync();
        try { win.focus(); } catch {}
      } catch (err) {
        this._CD.log("miniplayer error:", err);
      }
    },

    isOpen() { return Boolean(this._pipWin && !this._pipWin.closed); },

    _sync(state) {
      const win = this._pipWin;
      if (!win || win.closed) return;
      const doc = win.document;
      const st = state === undefined ? this._CD.dz.state() : state;
      const ICONS = this._icons;
      if (!ICONS) return;

      const coverEl = doc.getElementById("p-cover");
      const titleEl = doc.getElementById("p-title");
      const artistEl = doc.getElementById("p-artist");
      const fillEl = doc.getElementById("p-fill");
      if (!coverEl || !titleEl) return;

      const vol = Number.isFinite(st?.volume) ? Math.max(0, Math.min(1, st.volume)) : 0.5;
      const volPct = Math.round(vol * 100);
      const ovVolFill = doc.getElementById("ov-vol-fill");
      const dkVolFill = doc.getElementById("dk-vol-fill");
      const volPctEl = doc.getElementById("ov-vol-pct");
      const muteBtn = doc.getElementById("ov-mute");
      if (ovVolFill) ovVolFill.style.width = `${volPct}%`;
      if (dkVolFill) dkVolFill.style.width = `${volPct}%`;
      if (volPctEl) volPctEl.textContent = `${volPct}%`;
      if (muteBtn) muteBtn.innerHTML = vol <= 0.005 ? ICONS.volMute : ICONS.volOn;

      const playIcon = st?.playing ? ICONS.pause : ICONS.play;
      for (const id of ["ov-toggle", "dk-toggle"]) {
        const el = doc.getElementById(id);
        if (el && el.dataset.playing !== String(Boolean(st?.playing))) {
          el.dataset.playing = String(Boolean(st?.playing));
          el.innerHTML = playIcon;
        }
      }

      const shuf = this._getShuffle();
      for (const id of ["ov-shuffle", "dk-shuffle"]) {
        doc.getElementById(id)?.classList.toggle("active", shuf);
      }

      const rep = this._getRepeat();
      for (const id of ["ov-repeat", "dk-repeat"]) {
        const el = doc.getElementById(id);
        if (!el) continue;
        el.classList.toggle("active", rep > 0);
        if (el.dataset.rep !== String(rep)) {
          el.dataset.rep = String(rep);
          el.innerHTML = rep === 2 ? ICONS.repeatOne : ICONS.repeat;
        }
      }

      const liked = this._isLiked();
      for (const id of ["ov-like", "dk-like"]) {
        const el = doc.getElementById(id);
        if (!el) continue;
        el.classList.toggle("liked", liked);
        if (el.dataset.liked !== String(liked)) {
          el.dataset.liked = String(liked);
          el.innerHTML = liked ? ICONS.likeFilled : ICONS.like;
        }
      }

      if (!st?.song) {
        titleEl.textContent = "Ничего не играет";
        artistEl.textContent = "";
        fillEl.style.width = "0%";
        coverEl.style.visibility = "hidden";
        return;
      }

      const nextSrc = this._CD.dz.coverUrl(st.song.cover, 500);
      if (coverEl.src !== nextSrc) coverEl.src = nextSrc;
      coverEl.style.visibility = nextSrc ? "visible" : "hidden";
      titleEl.textContent = st.song.title || "Без названия";
      artistEl.textContent = st.song.artist || "";
      const pct = st.duration > 0 ? Math.max(0, Math.min(100, (st.position / st.duration) * 100)) : 0;
      fillEl.style.width = `${pct.toFixed(1)}%`;
    }
  });
