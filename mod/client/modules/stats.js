  /* ---------- Pure Statistics Aggregator (testable in Node) ---------- */
  const StatsEngine = {
    timeline(records, sinceMs, monthly) {
      const buckets = new Map();
      for (const row of records) {
        if (!row?.trackId || row.outcome === "skip" || !row.at || row.at < sinceMs) continue;
        const date = new Date(row.at);
        const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0")];
        if (!monthly) key.push(String(date.getDate()).padStart(2, "0"));
        const label = key.join("-");
        buckets.set(label, (buckets.get(label) || 0) + Math.max(0, Number(row.playedSec) || 0));
      }
      return [...buckets].sort(([a], [b]) => b.localeCompare(a));
    },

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
          background: var(--cd-card);
          border: 1px solid var(--cd-line);
          border-radius: 12px;
          padding: 16px 20px;
        }
        .cd-stat-val {
          font-size: 28px;
          font-weight: 500;
          line-height: 1.1;
          color: var(--cd-text);
          font-variant-numeric: tabular-nums;
          margin-top: 8px;
        }
        .cd-bar-row {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 8px 0;
          border-top: 1px solid var(--cd-line);
        }
        .cd-bar-row:first-child { border-top: none; padding-top: 0; }
        .cd-bar-track {
          height: 4px;
          border-radius: 2px;
          background: var(--cd-surface-2);
          overflow: hidden;
        }
        .cd-bar-fill {
          height: 100%;
          border-radius: 2px;
          background: var(--cd-text-2);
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
            db.close();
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

      const monthly = this._period === "all";
      const timeline = StatsEngine.timeline(records, sinceMs, monthly);
      const chart = document.createElement("div");
      chart.className = "cd-card";
      chart.innerHTML = '<div class="cd-card-title">Время по ' + (monthly ? "месяцам" : "дням") + '</div>';
      const max = Math.max(1, ...timeline.map(([, seconds]) => seconds));
      const bars = document.createElement("div");
      bars.style.cssText = "max-height:230px;overflow:auto;margin-top:12px";
      for (const [label, seconds] of timeline) {
        const row = document.createElement("div");
        row.style.cssText = "display:grid;grid-template-columns:90px 1fr 95px;align-items:center;gap:8px;margin:6px 0;font-size:12px";
        row.innerHTML = '<span></span><div style="background:var(--cd-surface-2);border-radius:6px"><div style="height:8px;border-radius:6px;background:var(--cd-chart-accent, #a238ff)"></div></div><span></span>';
        row.firstChild.textContent = label;
        row.children[1].firstChild.style.width = (seconds * 100 / max) + "%";
        row.lastChild.textContent = seconds < 60 ? seconds + " сек" : this._formatTime(Math.round(seconds / 60));
        bars.appendChild(row);
      }
      chart.appendChild(bars);
      el.appendChild(chart);

      const recent = document.createElement("div");
      recent.className = "cd-card";
      recent.innerHTML = '<div class="cd-card-title">Последние прослушивания</div>';
      for (const item of records.filter(row => row.at >= sinceMs).slice(-10).reverse()) {
        const row = document.createElement("div");
        row.className = "cd-row";
        row.style.marginTop = "10px";
        const title = document.createElement("span");
        title.textContent = item.artist + " — " + item.title;
        const date = document.createElement("span");
        date.className = "cd-muted";
        date.textContent = new Date(item.at).toLocaleString() + (item.outcome === "skip" ? " · пропуск" : "");
        row.append(title, date);
        recent.appendChild(row);
      }
      el.appendChild(recent);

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
            <span style="font-size:13px;color:var(--cd-text)">${idx + 1}. ${CD.esc(a.name)}</span>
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
        row.style.cssText = "padding:8px 0;border-top:1px solid var(--cd-line)";
        if (idx === 0) row.style.borderTop = "none";
        row.innerHTML = `
          <div class="cd-field-copy">
            <div style="font-size:13px;color:var(--cd-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${idx + 1}. ${CD.esc(t.title)}</div>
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
