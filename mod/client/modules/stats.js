  /* ---------- Pure Statistics Aggregator (testable in Node) ---------- */
  const StatsEngine = {
    timeline(records, sinceMs, monthly) {
      const buckets = new Map();
      for (const row of records) {
        if (!row?.trackId || row.outcome === "skip" || row.outcome === "like" || !row.at || row.at < sinceMs) continue;
        const date = new Date(row.at);
        const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0")];
        if (!monthly) key.push(String(date.getDate()).padStart(2, "0"));
        const label = key.join("-");
        buckets.set(label, (buckets.get(label) || 0) + Math.max(0, Number(row.playedSec) || 0));
      }
      return [...buckets].sort(([a], [b]) => b.localeCompare(a));
    },

    aggregate(records, { sinceMs = 0, topN = 10 } = {}) {
      const filtered = (records || []).filter((r) => r && r.trackId && (Number(r.at) || 0) >= sinceMs && r.outcome !== "skip" && r.outcome !== "like");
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

    _exportWrappedCard(stats) {
      const CD = this._CD;
      const canvas = document.createElement("canvas");
      const W = 900, H = 1120;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return CD.toast("Canvas недоступен");

      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, "#0f0e17");
      grad.addColorStop(0.55, "#191326");
      grad.addColorStop(1, "#0c0c10");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      const glow1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 420);
      glow1.addColorStop(0, "rgba(162, 56, 255, 0.38)");
      glow1.addColorStop(1, "rgba(162, 56, 255, 0)");
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, W, H);

      const glow2 = ctx.createRadialGradient(760, 880, 20, 760, 880, 380);
      glow2.addColorStop(0, "rgba(255, 64, 152, 0.24)");
      glow2.addColorStop(1, "rgba(255, 64, 152, 0)");
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, W, H);

      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
      };
      const trunc = (text, maxW) => {
        let s = String(text || "");
        if (ctx.measureText(s).width <= maxW) return s;
        while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
        return s + "…";
      };

      const periodLabel = this._period === "7d" ? "ЗА 7 ДНЕЙ" : this._period === "30d" ? "ЗА 30 ДНЕЙ" : "ЗА ВСЁ ВРЕМЯ";
      ctx.font = "600 16px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "rgba(162, 56, 255, 0.24)";
      roundRect(56, 56, 172, 36, 18);
      ctx.fill();
      ctx.strokeStyle = "rgba(162, 56, 255, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#e7d4ff";
      ctx.fillText(periodLabel, 82, 80);

      ctx.font = "700 44px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("Мои итоги Deezer", 56, 150);

      // 3 KPI cards
      const kpis = [
        ["ПРОСЛУШИВАНИЙ", String(stats.totalPlays)],
        ["ВРЕМЯ В МУЗЫКЕ", this._formatTime(stats.totalMinutes)],
        ["АРТИСТОВ", String(stats.uniqueArtists)]
      ];
      kpis.forEach(([label, val], i) => {
        const x = 56 + i * 268;
        ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
        roundRect(x, 184, 252, 114, 18);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
        ctx.fillText(label, x + 22, 218);
        ctx.font = "700 32px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = i === 0 ? "#c88bff" : "#ffffff";
        ctx.fillText(trunc(val, 210), x + 22, 270);
      });

      // Top 5 Artists
      ctx.font = "700 22px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("Топ артистов", 56, 356);
      const topA = stats.topArtists.slice(0, 5);
      const maxSec = Math.max(1, topA[0]?.seconds || 1);
      topA.forEach((a, i) => {
        const y = 382 + i * 62;
        ctx.font = "600 18px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "#f4f4f8";
        ctx.fillText(trunc(`${i + 1}. ${a.name}`, 560), 56, y + 18);
        ctx.font = "500 15px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
        const meta = `${a.plays} · ${this._formatTime(Math.round(a.seconds / 60))}`;
        ctx.fillText(meta, W - 56 - ctx.measureText(meta).width, y + 18);
        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        roundRect(56, y + 30, W - 112, 8, 4);
        ctx.fill();
        const barW = Math.max(24, Math.round((a.seconds / maxSec) * (W - 112)));
        const bg = ctx.createLinearGradient(56, 0, 56 + barW, 0);
        bg.addColorStop(0, i === 0 ? "#a238ff" : "#7c5cff");
        bg.addColorStop(1, i === 0 ? "#ff4d9e" : "#b18cff");
        ctx.fillStyle = bg;
        roundRect(56, y + 30, barW, 8, 4);
        ctx.fill();
      });

      // Top 5 Tracks
      ctx.font = "700 22px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("Топ треков", 56, 734);
      const topT = stats.topTracks.slice(0, 5);
      topT.forEach((t, i) => {
        const y = 758 + i * 56;
        ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
        roundRect(56, y, W - 112, 46, 12);
        ctx.fill();
        ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(trunc(`${i + 1}. ${t.title}`, 440), 74, y + 29);
        ctx.font = "400 15px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
        ctx.fillText(trunc(t.artist, 220), 530, y + 29);
        ctx.font = "600 16px 'Segoe UI', system-ui, sans-serif";
        ctx.fillStyle = "#c88bff";
        const cnt = String(t.plays);
        ctx.fillText(cnt, W - 74 - ctx.measureText(cnt).width, y + 29);
      });

      // Footer
      ctx.font = "500 15px 'Segoe UI', system-ui, sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
      ctx.fillText(`DeezerPulse v${CD.version} · ${new Date().toLocaleDateString()}`, 56, H - 36);

      canvas.toBlob((blob) => {
        if (!blob) return CD.toast("Не удалось сохранить PNG");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `deezerpulse-stats-${this._period}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        CD.toast("Карточка статистики сохранена (PNG)");
      }, "image/png");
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

      /* Period switcher + Wrapped PNG export */
      const bar = document.createElement("div");
      bar.className = "cd-row";
      bar.style.cssText = "margin-bottom:12px;flex-wrap:wrap;gap:8px";
      bar.innerHTML = `
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="cd-btn ${this._period === "7d" ? "" : "secondary"}" data-p="7d">7 дней</button>
          <button type="button" class="cd-btn ${this._period === "30d" ? "" : "secondary"}" data-p="30d">30 дней</button>
          <button type="button" class="cd-btn ${this._period === "all" ? "" : "secondary"}" data-p="all">Всё время</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px">
          <span class="cd-muted" style="font-variant-numeric:tabular-nums">Записей: ${records.length}</span>
          ${stats.totalPlays ? '<button type="button" class="cd-btn" id="cd-stats-export">Карточка PNG</button>' : ""}
        </div>
      `;
      bar.querySelectorAll("button[data-p]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this._period = btn.dataset.p;
          this._render(el);
        });
      });
      bar.querySelector("#cd-stats-export")?.addEventListener("click", () => {
        this._exportWrappedCard(stats);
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
      for (const item of records.filter(row => row.outcome !== "like" && row.at >= sinceMs)
        .sort((a, b) => b.at - a.at).slice(0, 10)) {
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
