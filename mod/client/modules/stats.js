  /* ---------- Pure Statistics Aggregator (testable in Node) ---------- */
  const StatsEngine = {
    aggregate(records, { sinceMs = 0, topN = 10 } = {}) {
      const filtered = (records || []).filter((r) => r && r.trackId && (Number(r.at) || 0) >= sinceMs && r.outcome !== "skip");
      const artistMap = new Map();
      const trackMap = new Map();
      let totalSec = 0;

      for (const r of filtered) {
        const sec = Math.max(0, Number(r.playedSec) || 0);
        totalSec += sec;

        const aid = String(r.artistId || r.artist || "unknown");
        const a = artistMap.get(aid) || { id: aid, name: r.artist || "Неизвестный артист", plays: 0, seconds: 0 };
        a.plays++;
        a.seconds += sec;
        artistMap.set(aid, a);

        const tid = String(r.trackId);
        const t = trackMap.get(tid) || {
          id: tid,
          title: r.title || "Без названия",
          artist: r.artist || "",
          plays: 0,
          seconds: 0
        };
        t.plays++;
        t.seconds += sec;
        trackMap.set(tid, t);
      }

      const topArtists = [...artistMap.values()]
        .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays)
        .slice(0, topN);

      const topTracks = [...trackMap.values()]
        .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
        .slice(0, topN);

      return {
        totalPlays: filtered.length,
        totalMinutes: Math.round(totalSec / 60),
        uniqueArtists: artistMap.size,
        uniqueTracks: trackMap.size,
        topArtists,
        topTracks
      };
    }
  };

  window.CleanDeezerStatsEngine = StatsEngine;

  window.CleanDeezer.register({
    id: "stats",
    title: "Статистика прослушиваний",
    description: "Локальная сводка прослушиваний за 7 дней, 30 дней и всё время на основе журнала в IndexedDB",
    defaultEnabled: true,
    ownTab: true,

    _period: "30d",

    setup(CD) {
      this._CD = CD;
      CD.addStyle(
        "stats",
        `
        .cd-stats-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 12px;
        }
        .cd-stat-card {
          background: #19191b;
          border: 1px solid rgba(237, 237, 237, 0.08);
          border-radius: 12px;
          padding: 16px 20px;
        }
        .cd-stat-val {
          font-size: 28px;
          font-weight: 500;
          line-height: 1.1;
          color: #ededed;
          font-variant-numeric: tabular-nums;
          margin-top: 8px;
        }
        .cd-bar-row {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 8px 0;
          border-top: 1px solid rgba(237, 237, 237, 0.06);
        }
        .cd-bar-row:first-child { border-top: none; padding-top: 0; }
        .cd-bar-track {
          height: 4px;
          border-radius: 2px;
          background: #232325;
          overflow: hidden;
        }
        .cd-bar-fill {
          height: 100%;
          border-radius: 2px;
          background: #52525b;
        }
        .cd-bar-fill.lead { background: #a238ff; }
        @media (max-width: 640px) {
          .cd-stats-grid { grid-template-columns: 1fr; }
        }
        `
      );

      CD.registerTab("stats", {
        title: "Статистика",
        group: "Рекомендации",
        order: 20,
        render: (el) => this._render(el)
      });
    },

    teardown(CD) {
      CD.removeStyle("stats");
      CD.tabs.delete("stats");
    },

    async _readHistory() {
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve([]), 2500);
        try {
          const req = indexedDB.open("CleanDeezerReco", 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("history")) {
              db.createObjectStore("history", { keyPath: "uid", autoIncrement: true });
            }
          };
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("history", "readonly");
            const getAll = tx.objectStore("history").getAll();
            getAll.onsuccess = () => { clearTimeout(timer); resolve(getAll.result || []); };
            getAll.onerror = () => { clearTimeout(timer); resolve([]); };
          };
          req.onerror = () => { clearTimeout(timer); resolve([]); };
        } catch {
          clearTimeout(timer);
          resolve([]);
        }
      });
    },

    _formatTime(minutes) {
      if (minutes < 60) return `${minutes} мин`;
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      return m ? `${h} ч ${m} мин` : `${h} ч`;
    },

    async _render(el) {
      const CD = this._CD;
      el.innerHTML = `<div class="cd-card"><div class="cd-muted">Загрузка локальной статистики...</div></div>`;
      const records = await this._readHistory();

      const now = Date.now();
      const day = 24 * 60 * 60 * 1000;
      const sinceMs = this._period === "7d" ? now - 7 * day : this._period === "30d" ? now - 30 * day : 0;
      const stats = StatsEngine.aggregate(records, { sinceMs, topN: 10 });

      el.innerHTML = "";

      /* Period switcher */
      const bar = document.createElement("div");
      bar.className = "cd-row";
      bar.style.marginBottom = "12px";
      bar.innerHTML = `
        <div style="display:flex;gap:8px">
          <button type="button" class="cd-btn ${this._period === "7d" ? "" : "secondary"}" data-p="7d">7 дней</button>
          <button type="button" class="cd-btn ${this._period === "30d" ? "" : "secondary"}" data-p="30d">30 дней</button>
          <button type="button" class="cd-btn ${this._period === "all" ? "" : "secondary"}" data-p="all">Всё время</button>
        </div>
        <span class="cd-muted" style="font-variant-numeric:tabular-nums">Записей в базе: ${records.length}</span>
      `;
      bar.querySelectorAll("button[data-p]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this._period = btn.dataset.p;
          this._render(el);
        });
      });
      el.appendChild(bar);

      /* 3 summary stat cards */
      const grid = document.createElement("div");
      grid.className = "cd-stats-grid";
      grid.innerHTML = `
        <div class="cd-stat-card">
          <div class="cd-muted">Прослушиваний</div>
          <div class="cd-stat-val">${stats.totalPlays}</div>
        </div>
        <div class="cd-stat-card">
          <div class="cd-muted">Время прослушивания</div>
          <div class="cd-stat-val">${this._formatTime(stats.totalMinutes)}</div>
        </div>
        <div class="cd-stat-card">
          <div class="cd-muted">Уникальных артистов</div>
          <div class="cd-stat-val">${stats.uniqueArtists}</div>
        </div>
      `;
      el.appendChild(grid);

      if (!stats.totalPlays) {
        const empty = document.createElement("div");
        empty.className = "cd-card";
        empty.innerHTML = `<div class="cd-muted">За выбранный период прослушиваний пока нет</div>`;
        el.appendChild(empty);
        return;
      }

      /* Top artists */
      const artCard = document.createElement("div");
      artCard.className = "cd-card";
      artCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:12px">Топ артистов</div>`;
      const maxSec = Math.max(1, stats.topArtists[0]?.seconds || 1);
      stats.topArtists.forEach((a, idx) => {
        const pct = Math.max(4, Math.round((a.seconds / maxSec) * 100));
        const row = document.createElement("div");
        row.className = "cd-bar-row";
        row.innerHTML = `
          <div class="cd-row">
            <span style="font-size:13px;color:#ededed">${idx + 1}. ${CD.esc(a.name)}</span>
            <span class="cd-num">${a.plays} · ${this._formatTime(Math.round(a.seconds / 60))}</span>
          </div>
          <div class="cd-bar-track"><div class="cd-bar-fill ${idx === 0 ? "lead" : ""}" style="width:${pct}%"></div></div>
        `;
        artCard.appendChild(row);
      });
      el.appendChild(artCard);

      /* Top tracks */
      const trkCard = document.createElement("div");
      trkCard.className = "cd-card";
      trkCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:12px">Топ треков</div>`;
      stats.topTracks.forEach((t, idx) => {
        const row = document.createElement("div");
        row.className = "cd-row";
        row.style.cssText = "padding:8px 0;border-top:1px solid rgba(237,237,237,0.06)";
        if (idx === 0) row.style.borderTop = "none";
        row.innerHTML = `
          <div class="cd-field-copy">
            <div style="font-size:13px;color:#ededed;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${idx + 1}. ${CD.esc(t.title)}</div>
            <div class="cd-muted">${CD.esc(t.artist)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:12px;flex-shrink:0">
            <span class="cd-num">${t.plays}</span>
            <button type="button" class="cd-btn secondary" style="height:28px;padding:0 10px">Играть</button>
          </div>
        `;
        row.querySelector("button").addEventListener("click", () => {
          CD.dz.play(stats.topTracks.map((x) => x.id), idx);
        });
        trkCard.appendChild(row);
      });
      el.appendChild(trkCard);
    }
  });
