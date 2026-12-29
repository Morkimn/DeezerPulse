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

    _timer: null,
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
      this._bar?.remove();
      CD.removeStyle("playlist-sort");
    },

    _checkRoute() {
      const m = location.pathname.match(/\/playlist\/(\d+)/);
      const id = m ? m[1] : "";
      this._lastId = id;
      if (this._bar) this._bar.classList.toggle("show", Boolean(id));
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
      try {
        const tracks = await this._tracks(playlistId);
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
