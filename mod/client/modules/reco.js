  /* ---------- Pure Recommendation Engine (profile, scoring, diversification) ---------- */
  const RecoEngine = {
    HALF_LIFE_MS: 21 * 24 * 60 * 60 * 1000,

    outcomeWeight(outcome) {
      if (outcome === "complete") return 1.4;
      if (outcome === "like") return 2.2;
      if (outcome === "partial") return 0.45;
      if (outcome === "skip") return -0.9;
      return 0;
    },

    buildProfile(records, now = Date.now()) {
      const artists = new Map();
      const tracks = new Map();

      for (const r of records || []) {
        if (!r || !r.trackId) continue;
        const age = Math.max(0, now - (Number(r.at) || now));
        const decay = Math.pow(0.5, age / this.HALF_LIFE_MS);
        const w = this.outcomeWeight(r.outcome) * decay;

        const tid = String(r.trackId);
        const t = tracks.get(tid) || {
          id: tid,
          title: r.title || "",
          artistId: String(r.artistId || ""),
          artist: r.artist || "",
          album: r.album || "",
          cover: r.cover || "",
          duration: Number(r.duration) || 0,
          score: 0,
          plays: 0,
          skips: 0,
          lastAt: 0
        };
        t.score += w;
        if (r.outcome === "complete" || r.outcome === "partial") t.plays++;
        if (r.outcome === "skip") t.skips++;
        if ((Number(r.at) || 0) > t.lastAt) t.lastAt = Number(r.at) || 0;
        tracks.set(tid, t);

        if (r.artistId) {
          const aid = String(r.artistId);
          const a = artists.get(aid) || {
            id: aid,
            name: r.artist || "",
            score: 0,
            plays: 0,
            skips: 0,
            lastAt: 0
          };
          a.score += w;
          if (r.outcome === "complete" || r.outcome === "partial") a.plays++;
          if (r.outcome === "skip") a.skips++;
          if ((Number(r.at) || 0) > a.lastAt) a.lastAt = Number(r.at) || 0;
          artists.set(aid, a);
        }
      }

      return { artists, tracks };
    },

    topArtists(profile, limit = 12, blockedArtists = new Set()) {
      return [...profile.artists.values()]
        .filter((a) => a.score > 0 && !blockedArtists.has(a.id))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    },

    rankCandidates(candidates, {
      profile,
      blockedTracks = new Set(),
      blockedArtists = new Set(),
      discovery = 0.35,
      limit = 30,
      artistLimit = Math.max(2, Math.ceil(limit / 10)),
      now = Date.now(),
      rnd = Math.random
    } = {}) {
      const seen = new Map();
      const recentWindowMs = 6 * 60 * 60 * 1000;

      for (const c of candidates || []) {
        const id = String(c.id || "");
        const aid = String(c.artistId || "");
        if (!id || blockedTracks.has(id) || (aid && blockedArtists.has(aid))) continue;

        const tHist = profile?.tracks?.get(id);
        const aHist = aid ? profile?.artists?.get(aid) : null;

        // Avoid repeating tracks played very recently
        if (tHist && now - tHist.lastAt < recentWindowMs) continue;

        let score = Number(c.baseScore) || 1;
        const isNovelArtist = !aHist;
        const isNovelTrack = !tHist;

        if (isNovelArtist) {
          score += discovery * 1.4;
        } else {
          score += Math.tanh(aHist.score / 4) * (1.2 - discovery * 0.6);
        }

        if (isNovelTrack) {
          score += discovery * 0.7;
        } else if (tHist.skips > tHist.plays) {
          score -= 1.2;
        } else {
          const daysAgo = (now - tHist.lastAt) / (24 * 60 * 60 * 1000);
          score += Math.min(0.8, daysAgo / 14) * (1 - discovery * 0.5);
        }

        // Small jitter so regenerating a mix feels fresh
        score += (rnd() - 0.5) * 0.35;

        const prev = seen.get(id);
        if (!prev || score > prev.score) {
          seen.set(id, { ...c, id, artistId: aid, score });
        }
      }

      const pool = [...seen.values()].sort((a, b) => b.score - a.score);

      // Diversity re-rank: avoid consecutive same artist and cap per-artist tracks
      const picked = [];
      const artistCounts = new Map();
      const maxPerArtist = Math.max(1, Math.min(10, Number(artistLimit) || 3));

      while (picked.length < limit && pool.length > 0) {
        let chosenIdx = -1;
        const lastArtist = picked[picked.length - 1]?.artistId || "";
        const prevArtist = picked[picked.length - 2]?.artistId || "";

        for (let i = 0; i < pool.length; i++) {
          const cand = pool[i];
          const aid = cand.artistId;
          const cnt = aid ? artistCounts.get(aid) || 0 : 0;
          if (aid && cnt >= maxPerArtist) continue;
          if (aid && (aid === lastArtist || aid === prevArtist)) continue;
          chosenIdx = i;
          break;
        }

        if (chosenIdx === -1) {
          chosenIdx = pool.findIndex(c => c.artistId !== lastArtist && (artistCounts.get(c.artistId) || 0) < maxPerArtist);
        }
        if (chosenIdx === -1) {
          // No other artist remains below the cap.
          chosenIdx = pool.findIndex((c) => !c.artistId || (artistCounts.get(c.artistId) || 0) < maxPerArtist);
          if (chosenIdx === -1) break;
        }

        const [item] = pool.splice(chosenIdx, 1);
        picked.push(item);
        if (item.artistId) {
          artistCounts.set(item.artistId, (artistCounts.get(item.artistId) || 0) + 1);
        }
      }

      return picked;
    }
  };

  window.CleanDeezerRecoEngine = RecoEngine;

  /* ---------- IndexedDB storage for local listening log ---------- */
  const RecoStore = {
    DB_NAME: "CleanDeezerReco",
    DB_VER: 1,
    _dbPromise: null,

    open() {
      if (this._dbPromise) return this._dbPromise;
      this._dbPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("IndexedDB timeout")), 2500);
        try {
          const req = indexedDB.open(this.DB_NAME, this.DB_VER);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("history")) {
              db.createObjectStore("history", { keyPath: "uid", autoIncrement: true });
            }
          };
          req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
          req.onerror = () => { clearTimeout(timer); reject(req.error); };
        } catch (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
      return this._dbPromise;
    },

    async add(record) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("history", "readwrite");
        tx.objectStore("history").add(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },

    async all(maxItems = 2000) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("history", "readonly");
        const req = tx.objectStore("history").getAll();
        req.onsuccess = () => {
          const rows = req.result || [];
          resolve(rows.length > maxItems ? rows.slice(-maxItems) : rows);
        };
        req.onerror = () => reject(req.error);
      });
    },

    async clear() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("history", "readwrite");
        tx.objectStore("history").clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  /* ---------- Main Recommendations Module ---------- */
  window.CleanDeezer.register({
    id: "reco",
    title: "Альтернативные рекомендации и миксы",
    description: "Локальный журнал прослушиваний, чёрный список «Не рекомендовать» и генерация персональных миксов по Deezer API.",
    defaultEnabled: true,

    _pollTimer: null,
    _activeTrack: null,
    _lastMix: null,
    _busy: false,

    setup(CD) {
      this._CD = CD;
      CD.registerTab("mixes", {
        title: "Персональные миксы",
        group: "Рекомендации",
        order: 10,
        render: (el) => this._render(el)
      });

      this._run = Symbol();
      this._pollTimer = CD.every(1000, st => this._trackTick(st));
      this._onHide = () => this._flushActive("stop");
      window.addEventListener("pagehide", this._onHide);
    },

    teardown(CD) {
      this._run = null;
      this._pollTimer?.();
      if (this._onHide) window.removeEventListener("pagehide", this._onHide);
      this._flushActive("stop");
      CD.tabs.delete("mixes");
    },

    _getBlocked() {
      const tracks = new Set((this._CD.getSetting("reco:blockedTracks", []) || []).map(String));
      for (const [id, until] of Object.entries(this._CD.getSetting("reco:snoozed", {}))) {
        if (until > Date.now()) tracks.add(id);
      }
      return {
        tracks,
        artists: new Set((this._CD.getSetting("reco:blockedArtists", []) || []).map(String)),
        artistNames: this._CD.getSetting("reco:blockedArtistNames", {}) || {}
      };
    },

    _blockTrack(song) {
      if (!song?.id) return;
      const list = new Set((this._CD.getSetting("reco:blockedTracks", []) || []).map(String));
      if (!list.has(String(song.id))) this._CD.setSetting("reco:lastBlock", { id: String(song.id), title: song.title });
      list.add(String(song.id));
      this._CD.setSetting("reco:blockedTracks", [...list]);
      this._CD.toast(`Трек «${song.title}» добавлен в «Не рекомендовать».`);
      this._CD.renderPanel();
    },

    _undoBlock() {
      const CD = this._CD;
      const last = CD.getSetting("reco:lastBlock", null);
      if (!last) return;
      CD.setSetting("reco:blockedTracks", CD.getSetting("reco:blockedTracks", []).filter(id => String(id) !== last.id));
      CD.setSetting("reco:lastBlock", null);
      CD.toast("Локальная блокировка снята");
      CD.renderPanel();
    },

    _snooze(song) {
      const now = Date.now();
      const items = Object.fromEntries(Object.entries(this._CD.getSetting("reco:snoozed", {})).filter(([, until]) => until > now));
      items[song.id] = now + 30 * 86400000;
      this._CD.setSetting("reco:snoozed", items);
      this._CD.toast("Трек скрыт из миксов на 30 дней");
      this._CD.renderPanel();
    },

    _blockArtist(artistId, artistName) {
      if (!artistId) return;
      const id = String(artistId);
      const list = new Set((this._CD.getSetting("reco:blockedArtists", []) || []).map(String));
      list.add(id);
      const names = { ...(this._CD.getSetting("reco:blockedArtistNames", {}) || {}), [id]: artistName || id };
      this._CD.setSetting("reco:blockedArtists", [...list]);
      this._CD.setSetting("reco:blockedArtistNames", names);
      this._CD.toast(`Артист «${artistName || id}» добавлен в «Не рекомендовать».`);
      this._CD.renderPanel();
    },

    _unblockArtist(artistId) {
      const id = String(artistId);
      const list = (this._CD.getSetting("reco:blockedArtists", []) || []).map(String).filter((x) => x !== id);
      this._CD.setSetting("reco:blockedArtists", list);
      this._CD.renderPanel();
    },

    _trackTick(state) {
      const st = state === undefined ? this._CD.dz.state() : state;
      if (!st?.song?.id) return;
      const s = st.song;

      const active = this._activeTrack;
      const moved = Number.isInteger(active?.index) && Number.isInteger(st.index) &&
        active.index !== st.index && st.position < 2;
      if (!active || active.id !== s.id || moved) {
        this._flushActive("switch");
        this._activeTrack = {
          ...s,
          index: st.index,
          startedAt: Date.now(),
          playedSec: 0
        };
      }

      if (st.playing) {
        if (!this._activeTrack.checked && this._CD.getSetting("reco:autoSkipBlocked", false)) {
          const blocked = this._getBlocked();
          if (blocked.tracks.has(s.id) || blocked.artists.has(s.artistId)) {
            const now = Date.now();
            if (now - (this._lastAutoSkipAt || 0) < 2500) return;
            this._lastAutoSkipAt = now;
            if (this._CD.dz.next()) {
              this._activeTrack.checked = true;
              this._CD.toast("Пропущен заблокированный трек: " + s.title);
            }
            return;
          }
          this._activeTrack.checked = true;
        }
        this._activeTrack.playedSec += 1;
        if (st.duration > 0) this._activeTrack.duration = st.duration;
      }
    },

    _flushActive(reason) {
      const cur = this._activeTrack;
      if (!cur) return;
      this._activeTrack = null;

      const dur = Math.max(1, Number(cur.duration) || 180);
      const ratio = cur.playedSec / dur;
      if (cur.playedSec < 3) return;

      let outcome = "partial";
      if (ratio >= 0.72 || cur.playedSec >= 120) outcome = "complete";
      else if (reason === "switch" && ratio < 0.22) outcome = "skip";

      RecoStore.add({
        trackId: cur.id,
        title: cur.title,
        artistId: cur.artistId,
        artist: cur.artist,
        album: cur.album,
        cover: cur.cover,
        duration: dur,
        playedSec: cur.playedSec,
        outcome,
        at: Date.now()
      }).catch(() => {});
    },

    _mapApiTrack(t, reason) {
      if (!t?.id) return null;
      return {
        id: String(t.id),
        title: String(t.title || ""),
        artistId: String(t.artist?.id || ""),
        artist: String(t.artist?.name || ""),
        album: String(t.album?.title || ""),
        cover: String(t.md5_image || t.album?.md5_image || ""),
        duration: Number(t.duration) || 0,
        reason,
        baseScore: 1
      };
    },

    async generateMix(kind = "foryou") {
      if (this._busy || !this.active) return;
      const run = this._run;
      this._busy = true;
      this._CD.renderPanel();

      try {
        const CD = this._CD;
        const records = await RecoStore.all();
        const profile = RecoEngine.buildProfile(records);
        const blocked = this._getBlocked();
        const discovery = Math.max(0, Math.min(100, Number(CD.getSetting("reco:discovery", 35)))) / 100;
        const currentSong = CD.dz.state()?.song || null;

        const candidates = [];

        if (kind === "rediscover") {
          const weekMs = 7 * 24 * 60 * 60 * 1000;
          const now = Date.now();
          for (const t of profile.tracks.values()) {
            if (t.score <= 0) continue;
            const oldEnough = now - t.lastAt > weekMs;
            candidates.push({
              id: t.id,
              title: t.title,
              artistId: t.artistId,
              artist: t.artist,
              album: t.album,
              cover: t.cover,
              duration: t.duration,
              reason: oldEnough ? "Давно не слушал" : "Часто дослушиваешь",
              baseScore: t.score + (oldEnough ? 1.5 : 0.2)
            });
          }
        } else {
          let seeds = [];
          if (kind === "seed" && currentSong?.artistId) {
            seeds = [{ id: currentSong.artistId, name: currentSong.artist, score: 5 }];
          } else {
            seeds = RecoEngine.topArtists(profile, 8, blocked.artists);
            if (!seeds.length && currentSong?.artistId) {
              seeds = [{ id: currentSong.artistId, name: currentSong.artist, score: 3 }];
            }
          }

          if (!seeds.length) {
            CD.toast("Пока мало данных — включите любой трек или послушайте пару песен.");
            return;
          }

          const effectiveDiscovery = kind === "discovery" ? Math.max(0.75, discovery) : discovery;
          const topSeedSlice = seeds.slice(0, kind === "seed" ? 1 : 5);

          await Promise.all(
            topSeedSlice.map(async (seed) => {
              // 1. Artist radio (diverse related tracks)
              const radio = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/radio?limit=20`).catch(() => null);
              for (const t of radio?.data || []) {
                const mapped = this._mapApiTrack(t, `Из радио ${seed.name}`);
                if (mapped) {
                  mapped.baseScore = 1.1;
                  candidates.push(mapped);
                }
              }

              // 2. Artist top tracks (more weight when discovery is lower)
              if (kind !== "discovery") {
                const top = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/top?limit=12`).catch(() => null);
                for (const t of top?.data || []) {
                  const mapped = this._mapApiTrack(t, `Топ треков ${seed.name}`);
                  if (mapped) {
                    mapped.baseScore = 1.2 - effectiveDiscovery * 0.5;
                    candidates.push(mapped);
                  }
                }
              }

              // 3. Related artists -> their top tracks
              const rel = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/related?limit=6`).catch(() => null);
              const relArtists = (rel?.data || []).filter((a) => !blocked.artists.has(String(a.id))).slice(0, 3);
              await Promise.all(
                relArtists.map(async (ra) => {
                  const rTop = await CD.net.json(`https://api.deezer.com/artist/${ra.id}/top?limit=8`).catch(() => null);
                  for (const t of rTop?.data || []) {
                    const mapped = this._mapApiTrack(t, `Похож на ${seed.name}`);
                    if (mapped) {
                      mapped.baseScore = 0.9 + effectiveDiscovery * 0.8;
                      candidates.push(mapped);
                    }
                  }
                })
              );
            })
          );
        }

        const effectiveDiscovery = kind === "discovery" ? Math.max(0.75, discovery) : discovery;
        if (!run || run !== this._run) return;
        const tracks = RecoEngine.rankCandidates(candidates, {
          artistLimit: CD.getSetting("reco:artistLimit", 3),
          profile,
          blockedTracks: this._getBlocked().tracks,
          blockedArtists: this._getBlocked().artists,
          discovery: effectiveDiscovery,
          limit: 30
        });

        if (!tracks.length) {
          CD.toast("Не удалось собрать треки для микса. Попробуйте другой режим.");
          return;
        }

        this._lastMix = { kind, at: Date.now(), tracks };
        const ids = tracks.map((t) => t.id);
        if (CD.dz.play(ids, 0)) {
          CD.toast(`Запущен микс: ${tracks.length} треков.`);
        } else {
          CD.toast(`Микс собран (${tracks.length} треков), но плеер Deezer ещё не готов.`);
        }
      } catch (err) {
        this._CD.log("reco generateMix error:", err);
        this._CD.toast("Ошибка генерации микса.");
      } finally {
        this._busy = false;
        this._CD.renderPanel();
      }
    },

    async _render(el) {
      const CD = this._CD;
      const records = await RecoStore.all().catch(() => []);
      const profile = RecoEngine.buildProfile(records);
      const blocked = this._getBlocked();
      const discovery = Number(CD.getSetting("reco:discovery", 35));
      const cur = CD.dz.state()?.song || null;

      el.innerHTML = "";

      /* 1. Mix controls */
      const topCard = document.createElement("div");
      topCard.className = "cd-card";
      topCard.innerHTML = `
        <div class="cd-row" style="margin-bottom:12px">
          <div>
            <div class="cd-card-title">Моя волна 2.0</div>
            <div class="cd-muted" style="font-variant-numeric:tabular-nums">В журнале ${records.length} прослушиваний · ${profile.artists.size} артистов</div>
          </div>
          ${this._busy ? `<span class="cd-status"><span class="cd-dot live"></span>Сборка микса</span>` : ""}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px">
          <button type="button" class="cd-btn" data-mix="foryou" ${this._busy ? "disabled" : ""}>Для тебя</button>
          <button type="button" class="cd-btn secondary" data-mix="discovery" ${this._busy ? "disabled" : ""}>Открытия</button>
          <button type="button" class="cd-btn secondary" data-mix="rediscover" ${this._busy ? "disabled" : ""}>Давно не слушал</button>
          <button type="button" class="cd-btn secondary" data-mix="seed" ${this._busy ? "disabled" : ""}>От текущего трека</button>
        </div>
        <div class="cd-row">
          <label for="cd-disc-range" class="cd-muted">Уровень открытий</label>
          <div class="cd-range-wrap">
            <input id="cd-disc-range" class="cd-range" type="range" min="0" max="100" step="5" value="${discovery}">
            <span class="cd-num" id="cd-disc-val">${discovery}%</span>
          </div>
        </div>
      `;
      topCard.querySelectorAll("button[data-mix]").forEach((btn) => {
        btn.addEventListener("click", () => this.generateMix(btn.dataset.mix));
      });
      const range = topCard.querySelector("#cd-disc-range");
      const valEl = topCard.querySelector("#cd-disc-val");
      range.addEventListener("input", () => {
        valEl.textContent = `${range.value}%`;
      });
      range.addEventListener("change", () => {
        CD.setSetting("reco:discovery", Number(range.value));
      });
      CD.renderSettingsSchema(topCard, [{ key: "reco:artistLimit", type: "range", label: "Максимум треков одного артиста", min: 1, max: 10, step: 1, default: 3 }]);
      const lastBlock = CD.getSetting("reco:lastBlock", null);
      if (lastBlock) {
        const undo = document.createElement("button");
        undo.className = "cd-btn secondary";
        undo.textContent = "Отменить локальный дизлайк · " + lastBlock.title;
        undo.onclick = () => this._undoBlock();
        topCard.appendChild(undo);
      }
      el.appendChild(topCard);

      /* 2. Quick block current track / artist */
      if (cur) {
        const curCard = document.createElement("div");
        curCard.className = "cd-card";
        curCard.innerHTML = `
          <div class="cd-row">
            <div style="min-width:0">
              <div class="cd-muted">Сейчас играет</div>
              <div class="cd-card-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${CD.esc(cur.title)} — ${CD.esc(cur.artist)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0">
              <button type="button" class="cd-btn danger" id="cd-blk-track">Скрыть трек</button>
              <button type="button" class="cd-btn danger" id="cd-blk-artist">Скрыть артиста</button>
            </div>
          </div>
        `;
        curCard.querySelector("#cd-blk-track").addEventListener("click", () => this._blockTrack(cur));
        curCard.querySelector("#cd-blk-artist").addEventListener("click", () => this._blockArtist(cur.artistId, cur.artist));
        el.appendChild(curCard);
      }

      /* 3. Last generated mix preview */
      if (this._lastMix?.tracks?.length) {
        const listCard = document.createElement("div");
        listCard.className = "cd-card";
        listCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:8px">Последний собранный микс (${this._lastMix.tracks.length} треков)</div>`;
        for (const [idx, t] of this._lastMix.tracks.entries()) {
          const row = document.createElement("div");
          row.className = "cd-row";
          row.style.padding = "6px 0";
          row.style.borderTop = "1px solid rgba(237,237,237,0.06)";
          row.innerHTML = `
            <div style="min-width:0">
              <div style="font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${idx + 1}. ${CD.esc(t.title)} — ${CD.esc(t.artist)}</div>
              <div class="cd-muted">${CD.esc(t.reason || "")}</div>
            </div>
            <button type="button" class="cd-btn secondary" style="height:28px;padding:0 10px">Играть</button>
          `;
          row.querySelector("button").addEventListener("click", () => {
            CD.dz.play(this._lastMix.tracks.map((x) => x.id), idx);
          });
          const skips = profile.tracks.get(t.id)?.skips || 0;
          row.querySelector(".cd-muted").textContent += " · Пропусков: " + skips;
          const snooze = document.createElement("button");
          snooze.className = "cd-btn secondary";
          snooze.textContent = blocked.tracks.has(t.id) ? "Скрыт" : "Скрыть на 30 дней";
          snooze.disabled = blocked.tracks.has(t.id);
          snooze.onclick = () => this._snooze(t);
          row.appendChild(snooze);
          row.style.flexWrap = "wrap";
          listCard.appendChild(row);
        }
        el.appendChild(listCard);
      }

      /* 4. Blocklist management */
      const blkCard = document.createElement("div");
      blkCard.className = "cd-card";
      blkCard.innerHTML = `<div class="cd-card-title" style="margin-bottom:4px">«Не рекомендовать» (артистов: ${blocked.artists.size}, треков: ${blocked.tracks.size})</div>`;
      CD.renderSettingsSchema(blkCard, [
        {
          key: "reco:autoSkipBlocked",
          type: "toggle",
          label: "Автопропуск чёрного списка везде",
          hint: "Автоматически пропускать скрытые треки и артистов даже в обычном Flow и чужих плейлистах",
          default: false
        }
      ]);
      if (blocked.artists.size > 0) {
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:12px";
        for (const aid of blocked.artists) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "cd-btn secondary";
          pill.textContent = `${blocked.artistNames[aid] || aid} ×`;
          pill.title = "Убрать из чёрного списка";
          pill.addEventListener("click", () => this._unblockArtist(aid));
          wrap.appendChild(pill);
        }
        blkCard.appendChild(wrap);
      }
      el.appendChild(blkCard);
    }
  });
