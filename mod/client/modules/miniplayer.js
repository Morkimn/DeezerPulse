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
      this._observer = new MutationObserver(() => this._mountButton());
      this._observer.observe(document.body, { childList: true, subtree: true });

      this._onKey = (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyP") {
          e.preventDefault();
          this.toggle();
        }
      };
      document.addEventListener("keydown", this._onKey);
      this._timer = setInterval(() => this._sync(), 500);
    },

    teardown(CD) {
      clearInterval(this._timer);
      this._observer?.disconnect();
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

    async toggle() {
      if (this._pipWin && !this._pipWin.closed) {
        this._close();
        return;
      }

      if (!window.documentPictureInPicture?.requestWindow) {
        this._CD.toast("Document Picture-in-Picture не поддерживается в этой версии Electron");
        return;
      }

      try {
        const win = await window.documentPictureInPicture.requestWindow({ width: 356, height: 158 });
        this._pipWin = win;
        document.getElementById("cd-player-pip-btn")?.classList.add("active");

        win.document.title = "Deezer · Мини-плеер";
        const style = win.document.createElement("style");
        style.textContent = `
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            background: #141415;
            color: #ededed;
            font-family: ${getComputedStyle(document.body).fontFamily || "system-ui, sans-serif"};
            padding: 12px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            height: 100vh;
            overflow: hidden;
            user-select: none;
          }
          .top { display: flex; align-items: center; gap: 12px; min-width: 0; }
          .cover { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; background: #232325; flex-shrink: 0; }
          .meta { min-width: 0; flex: 1; }
          .title { font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .artist { font-size: 12px; color: #a1a1a6; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .controls { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
          button {
            background: #232325;
            color: #ededed;
            border: 1px solid rgba(237, 237, 237, 0.08);
            border-radius: 6px;
            height: 26px;
            padding: 0 10px;
            font-size: 12px;
            cursor: pointer;
          }
          button:hover { background: #2e2e32; }
          .bar { height: 4px; background: #232325; border-radius: 2px; overflow: hidden; }
          .fill { height: 100%; background: #a238ff; width: 0%; transition: width 250ms linear; }
          .lyric {
            font-size: 12px;
            color: #a1a1a6;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-height: 16px;
          }
        `;
        win.document.head.appendChild(style);
        win.document.body.innerHTML = `
          <div class="top">
            <img class="cover" id="p-cover" alt="">
            <div class="meta">
              <div class="title" id="p-title">Ничего не играет</div>
              <div class="artist" id="p-artist"></div>
              <div class="controls">
                <button type="button" id="p-prev">Назад</button>
                <button type="button" id="p-toggle">Пауза</button>
                <button type="button" id="p-next">Далее</button>
              </div>
            </div>
          </div>
          <div class="bar"><div class="fill" id="p-fill"></div></div>
          <div class="lyric" id="p-lyric"></div>
        `;

        win.document.getElementById("p-prev").addEventListener("click", () => this._CD.dz.prev());
        win.document.getElementById("p-next").addEventListener("click", () => this._CD.dz.next());
        win.document.getElementById("p-toggle").addEventListener("click", () => this._CD.dz.togglePlay());

        win.addEventListener("pagehide", () => {
          this._pipWin = null;
          document.getElementById("cd-player-pip-btn")?.classList.remove("active");
        });

        this._sync();
      } catch (err) {
        this._CD.log("miniplayer error:", err);
      }
    },

    _sync() {
      const win = this._pipWin;
      if (!win || win.closed) return;
      const st = this._CD.dz.state();
      const coverEl = win.document.getElementById("p-cover");
      const titleEl = win.document.getElementById("p-title");
      const artistEl = win.document.getElementById("p-artist");
      const toggleEl = win.document.getElementById("p-toggle");
      const fillEl = win.document.getElementById("p-fill");
      const lyricEl = win.document.getElementById("p-lyric");
      if (!st?.song) {
        titleEl.textContent = "Ничего не играет";
        artistEl.textContent = "";
        fillEl.style.width = "0%";
        if (lyricEl) lyricEl.textContent = "";
        return;
      }
      const nextSrc = this._CD.dz.coverUrl(st.song.cover, 120);
      if (coverEl.src !== nextSrc) coverEl.src = nextSrc;
      coverEl.style.visibility = nextSrc ? "visible" : "hidden";
      titleEl.textContent = st.song.title || "Без названия";
      artistEl.textContent = st.song.artist || "";
      toggleEl.textContent = st.playing ? "Пауза" : "Играть";
      const pct = st.duration > 0 ? Math.max(0, Math.min(100, (st.position / st.duration) * 100)) : 0;
      fillEl.style.width = `${pct.toFixed(1)}%`;

      if (lyricEl) {
        const lyrMod = this._CD.modules.get("lyrics");
        let lineText = "";
        if (lyrMod?._trackId === st.song.id && Array.isArray(lyrMod._lines) && lyrMod._lines.length) {
          const effPos = st.position + (typeof lyrMod._getOffset === "function" ? lyrMod._getOffset() : 0) + 0.25;
          for (let i = 0; i < lyrMod._lines.length; i++) {
            if (effPos >= lyrMod._lines[i].time) lineText = lyrMod._lines[i].text;
            else break;
          }
        }
        lyricEl.textContent = lineText;
      }
    }
  });
