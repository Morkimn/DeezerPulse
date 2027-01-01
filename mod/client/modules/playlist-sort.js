  const PlaylistTools = {
    findDuplicates(tracks) {
      const seen = new Map();
      const dups = [];
      for (const t of tracks || []) {
        const title = String(t?.title || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
        const artist = String(t?.artist?.name || t?.artist || "").toLowerCase().trim();
        if (!title) continue;
        const key = `${artist}::${title}`;
        if (seen.has(key)) {
          dups.push({ track: t, original: seen.get(key) });
        } else {
          seen.set(key, t);
        }
      }
      return dups;
    }
  };

  window.CleanDeezerPlaylistTools = PlaylistTools;

  window.CleanDeezer.register({
    id: "playlist-sort",
    title: "Сортировка плейлистов",
    description: "Позволяет отсортировать открытый плейлист (по названию, артисту, длительности или случайно) и сразу запустить воспроизведение.",
    defaultEnabled: true,
    settingsSchema: [
      {
        key: "playlist-sort:showBar",
        type: "toggle",
        label: "Плавающая панель сортировки в плейлистах",
        hint: "Показывать панель сортировки и поиска дубликатов поверх открытого плейлиста",
        default: false
      },
      {
        key: "playlist-sort:fixLovedOrder",
        type: "toggle",
        label: "Автообновление сортировки в «Любимых треках»",
        hint: "При входе в «Любимые треки» перещёлкивает сортировку «Добавлено», чтобы новые треки сразу были сверху",
        default: true
      }
    ],

    _timer: null,
    _lovedTimer: null,
    _lovedFixed: false,
    _lastId: "",

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "playlist-sort",
        `
        #cd-pl-sort {
          position: fixed;
          left: 50%;
          bottom: 92px;
          transform: translateX(-50%);
          max-width: calc(100vw - 24px);
          flex-wrap: wrap;
          justify-content: center;
          z-index: 99985;
          display: none;
          align-items: center;
          gap: 6px;
          background: #19191b;
          border: 1px solid rgba(237, 237, 237, 0.1);
          border-radius: 10px;
          padding: 6px 10px;
          color: #ededed;
          font-family: inherit;
          font-size: 12px;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        }
        #cd-pl-sort.show { display: flex; }
        body.cd-flow-open #cd-pl-sort { display: none !important; }
        #cd-pl-sort.cd-light {
          background: #ffffff;
          color: #16161a;
          border-color: rgba(18, 18, 22, 0.12);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
        }
        #cd-pl-sort.cd-light button {
          background: #f0f0f4;
          border-color: rgba(18, 18, 22, 0.1);
          color: #16161a;
        }
        #cd-pl-sort.cd-light button:hover { background: #e4e4ec; }
        #cd-pl-sort button {
          background: #232325;
          border: 1px solid rgba(237, 237, 237, 0.08);
          color: #ededed;
          border-radius: 6px;
          padding: 4px 10px;
          font-family: inherit;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-pl-sort button:hover { background: #2e2e32; }
        `
      );

      const bar = document.createElement("div");
      bar.id = "cd-pl-sort";
      bar.innerHTML = `
        <span style="opacity:0.75;padding:0 4px">Сортировать плейлист:</span>
        <button type="button" data-sort="title">Название</button>
        <button type="button" data-sort="artist">Артист</button>
        <button type="button" data-sort="duration">Длительность</button>
        <button type="button" data-sort="shuffle">Случайно</button>
        <button type="button" data-action="dups" title="Найти повторяющиеся треки в плейлисте">Дубликаты</button>
      `;
      bar.addEventListener("click", (e) => {
        const dupBtn = e.target.closest('button[data-action="dups"]');
        if (dupBtn && this._lastId) {
          this._checkDuplicates(this._lastId);
          return;
        }
        const btn = e.target.closest("button[data-sort]");
        if (btn && this._lastId) this._sortAndPlay(this._lastId, btn.dataset.sort);
      });
      document.body.appendChild(bar);
      this._bar = bar;

      this._timer = CD.every(1000, st => this._checkRoute(), true);
      this._checkRoute();
    },

    teardown(CD) {
      this._run = Symbol();
      this._timer?.();
      clearTimeout(this._lovedTimer);
      this._lovedTimer = null;
      this._lovedFixed = false;
      this._bar?.remove();
      CD.removeStyle("playlist-sort");
    },

    _findAddedSortButton() {
      const root = document.querySelector?.("#page_content, main") || document;
      if (!root.querySelector?.('[data-testid="track_row"], [role="row"][aria-rowindex]')) return null;
      const nodes = root.querySelectorAll?.('button, [role="button"], [role="columnheader"] button') || [];
      for (const el of nodes) {
        if (el.closest?.("#cd-panel-backdrop, #cd-pl-sort, #page_player")) continue;
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (txt === "добавлено" || txt === "added" || txt === "ajouté") return el;
      }
      return null;
    },

    _readAriaSort(el) {
      const holder = el?.closest?.('[role="columnheader"], th') || el;
      return String(holder?.getAttribute?.("aria-sort") || "").toLowerCase();
    },

    _fixLovedSort() {
      const btn = this._findAddedSortButton();
      if (!btn) return;
      this._lovedFixed = true;
      const before = this._readAriaSort(btn);
      btn.click();
      clearTimeout(this._lovedTimer);
      this._lovedTimer = setTimeout(() => {
        this._lovedTimer = null;
        if (!this.active || !/\/loved(?:\b|\/|$)/i.test(location.pathname || "")) return;
        const nextBtn = this._findAddedSortButton() || btn;
        const after = this._readAriaSort(nextBtn);
        if (after === "ascending" || (after !== "descending" && (before === "descending" || !before))) {
          nextBtn.click();
        }
      }, 180);
    },

    _checkRoute() {
      const path = String(location.pathname || "");
      const m = path.match(/\/playlist\/(\d+)/);
      const id = m ? m[1] : "";
      this._lastId = id;
      const showBar = this._CD?.getSetting("playlist-sort:showBar", false) === true;
      const flowOpen = Boolean(this._CD?.modules?.get("flow")?._isOpen);
      if (this._bar) this._bar.classList.toggle("show", Boolean(id) && showBar && !flowOpen);

      const isLoved = /\/loved(?:\b|\/|$)/i.test(path);
      if (!isLoved) {
        this._lovedFixed = false;
        clearTimeout(this._lovedTimer);
        this._lovedTimer = null;
      } else if (!this._lovedFixed && this._CD?.getSetting("playlist-sort:fixLovedOrder", true) !== false) {
        this._fixLovedSort();
      }
    },

    async _tracks(id) {
      const tracks = [];
      const run = this._run;
      for (;;) {
        const page = await this._CD.net.json("https://api.deezer.com/playlist/" + id + "/tracks?limit=200&index=" + tracks.length, { ttl: 120000 });
        if (run !== this._run || !Array.isArray(page?.data)) throw Error("Playlist unavailable");
        if (!page.data.length && (tracks.length || page.total)) throw Error("Incomplete playlist");
        tracks.push(...page.data);
        if (!page.next && !(tracks.length < page.total)) return tracks;
        if (!page.data.length || tracks.length >= 100000) throw Error("Invalid pagination");
      }
    },

    async _sortAndPlay(playlistId, mode) {
      const CD = this._CD;
      const request = CD.dz.beginPlayback();
      const initialSong = CD.dz.state()?.song?.id;
      try {
        const tracks = await this._tracks(playlistId);
        if (request !== CD.dz.playbackRequest || CD.dz.state()?.song?.id !== initialSong) return;
        if (!tracks.length) {
          CD.toast("Не удалось загрузить треки плейлиста (возможно, он приватный).");
          return;
        }
        if (mode === "title") {
          tracks.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "ru"));
        } else if (mode === "artist") {
          tracks.sort((a, b) => String(a.artist?.name || "").localeCompare(String(b.artist?.name || ""), "ru"));
        } else if (mode === "duration") {
          tracks.sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0));
        } else if (mode === "shuffle") {
          for (let i = tracks.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
          }
        }
        const labels = {
          title: "по названию",
          artist: "по артисту",
          duration: "по длительности",
          shuffle: "в случайном порядке"
        };
        const ids = tracks.map((t) => String(t.id));
        if (CD.dz.play(ids, 0)) {
          CD.toast(`Запущено ${ids.length} треков (${labels[mode] || mode})`);
        } else {
          CD.toast("Плеер Deezer ещё не готов");
        }
      } catch (err) {
        if (request !== CD.dz.playbackRequest) return;
        CD.log("playlist-sort error:", err);
        CD.toast("Ошибка загрузки плейлиста.");
      }
    },

    async _checkDuplicates(playlistId) {
      const CD = this._CD;
      try {
        const tracks = await this._tracks(playlistId);
        if (!tracks.length) {
          CD.toast("Не удалось загрузить треки плейлиста (возможно, он приватный).");
          return;
        }
        const dups = PlaylistTools.findDuplicates(tracks);
        if (!dups.length) {
          CD.toast(`Дубликатов не найдено (проверено ${tracks.length} треков)`);
          return;
        }
        const preview = dups.slice(0, 3).map((d) => `${d.track.artist?.name || "?"} — ${d.track.title}`).join("; ");
        CD.toast(`Найдено дубликатов: ${dups.length} (${preview}${dups.length > 3 ? "…" : ""})`, 6000);
      } catch (err) {
        CD.log("playlist-dups error:", err);
        CD.toast("Ошибка проверки дубликатов.");
      }
    }
  });
