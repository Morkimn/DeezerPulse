  /* ---------- Pure Recommendation Engine (profile, scoring, diversification) ---------- */
  const RecoEngine = {
    HALF_LIFE_MS: 21 * 24 * 60 * 60 * 1000,

    ACTIVITY_QUERIES: {
      wakeup: ["morning coffee acoustic", "wake up feel good"],
      commute: ["driving hits road trip", "indie pop commute"],
      work: ["deep focus lofi beats", "work concentration"],
      workout: ["workout motivation gym", "cardio high energy"],
      sleep: ["sleep ambient piano", "calm night sleep"]
    },

    MOOD_QUERIES: {
      energetic: ["energetic dance workout", "electronic energy"],
      cheerful: ["happy feel good hits", "summer upbeat pop"],
      calm: ["chill lounge acoustic", "calm relaxing"],
      sad: ["sad acoustic melancholy", "emotional indie"]
    },

    outcomeWeight(outcome, source) {
      let base = 0;
      if (outcome === "complete") base = 1.4;
      else if (outcome === "like") base = 2.2;
      else if (outcome === "partial") base = 0.45;
      else if (outcome === "skip") base = -0.9;
      if (base && (source === "flow" || source === "flow_plus")) {
        return base * 1.2;
      }
      return base;
    },

    matchesLanguage(track, language) {
      if (!language) return true;
      const text = `${track?.title || ""} ${track?.artist || ""}`;
      const hasCyrillic = /[а-яё]/i.test(text);
      if (language === "ru") return hasCyrillic;
      if (language === "foreign") return !hasCyrillic;
      if (language === "instrumental") {
        if (track?.isInstrumental) return true;
        return /\b(instrumental|lo-?fi|ambient|piano|beat|beats|ost|soundtrack|orchestral|synthwave)\b/i.test(
          `${text} ${track?.album || ""} ${track?.reason || ""}`
        );
      }
      return true;
    },

    buildProfile(records, now = Date.now()) {
      const artists = new Map();
      const tracks = new Map();

      for (const r of records || []) {
        if (!r || !r.trackId) continue;
        const age = Math.max(0, now - (Number(r.at) || now));
        const decay = Math.pow(0.5, age / this.HALF_LIFE_MS);
        const w = this.outcomeWeight(r.outcome, r.source) * decay;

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
      filters = null,
      excludeIds = null,
      now = Date.now(),
      rnd = Math.random
    } = {}) {
      const seen = new Map();
      const recentWindowMs = 6 * 60 * 60 * 1000;
      const f = filters && typeof filters === "object" ? filters : {};
      let effDiscovery = discovery;
      if (f.character === "favorite") effDiscovery = Math.min(discovery, 0.12);
      else if (f.character === "unfamiliar") effDiscovery = Math.max(discovery, 0.85);

      for (const c of candidates || []) {
        const id = String(c.id || "");
        const aid = String(c.artistId || "");
        if (!id || blockedTracks.has(id) || (aid && blockedArtists.has(aid))) continue;
        if (excludeIds && excludeIds.has(id)) continue;

        const tHist = profile?.tracks?.get(id);
        const aHist = aid ? profile?.artists?.get(aid) : null;

        // Avoid repeating tracks played very recently
        if (tHist && now - tHist.lastAt < recentWindowMs) continue;

        let score = Number(c.baseScore) || 1;
        const isNovelArtist = !aHist;
        const isNovelTrack = !tHist;

        if (isNovelArtist) {
          score += effDiscovery * 1.4;
        } else {
          score += Math.tanh(aHist.score / 4) * (1.2 - effDiscovery * 0.6);
        }

        if (isNovelTrack) {
          score += effDiscovery * 0.7;
        } else if (tHist.skips > tHist.plays) {
          score -= 1.2;
        } else {
          const daysAgo = (now - tHist.lastAt) / (24 * 60 * 60 * 1000);
          score += Math.min(0.8, daysAgo / 14) * (1 - effDiscovery * 0.5);
        }

        // Character filter scoring
        if (f.character === "favorite") {
          if (tHist && tHist.score > 0) score += 1.4;
          if (aHist && aHist.score > 0) score += 0.9;
        } else if (f.character === "unfamiliar") {
          if (isNovelTrack) score += 1.1;
          else score -= 1.2;
        } else if (f.character === "popular") {
          const rank = Number(c.rank) || 0;
          if (rank > 0) score += Math.min(1.6, Math.log10(Math.max(1000, rank)) * 0.28);
        }

        // Mood & activity tag boost
        if (f.mood && c.moodTag === f.mood) score += 1.15;
        if (f.activity && c.activityTag === f.activity) score += 1.15;

        // Language preference
        if (f.language) {
          if (this.matchesLanguage(c, f.language)) score += 1.35;
          else score -= 1.65;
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
      this._dbPromise.catch(() => { this._dbPromise = null; });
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
          resolve(rows.length > maxItems ? rows.sort((a, b) => a.at - b.at).slice(-maxItems) : rows);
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
    _flowPlusActive: false,
    _flowPlusIds: null,
    _lastRefillAt: 0,
    _lastKind: "foryou",
    _onLikeClick: null,
    _cloudSyncAt: 0,
    _cloudSyncBusy: false,
    _cloudSyncTimer: null,
    _cloudLovedTotal: 0,

    setup(CD) {
      this._CD = CD;
      this._flowPlusIds = new Set();
      CD.registerTab("mixes", {
        title: "Flow+",
        group: "Рекомендации",
        order: 10,
        render: (el) => this._render(el)
      });

      this._run = Symbol();
      this._pollTimer = CD.every(1000, st => this._trackTick(st));
      this._onHide = () => this._flushActive("stop");
      window.addEventListener("pagehide", this._onHide);

      // Passive learning: capture native Deezer favorite/like clicks
      this._onLikeClick = (e) => {
        const btn = e.target?.closest?.(
          '[data-testid*="add_to_favorite" i], [data-testid*="favorite" i], button[aria-label*="любим" i], button[aria-label*="favorite" i]'
        );
        if (!btn || !btn.closest('#page_player, [data-testid="player_bar"]')) return;
        const pressed = btn.getAttribute("aria-pressed");
        if (pressed === "true" || btn.getAttribute("data-testid")?.endsWith("_on") ||
            /remove from favou?rite|удалить из|убрать из/i.test(btn.getAttribute("aria-label") || "")) return;
        const cur = this._CD?.dz?.state?.()?.song;
        if (cur?.id) this.recordLike(cur);
      };
      document.addEventListener?.("click", this._onLikeClick, true);

      // Initial cloud history sync (includes mobile/web plays & loved tracks)
      this._cloudSyncTimer = setTimeout(() => {
        this.syncCloudHistory().catch(() => {});
      }, 2200);
    },

    teardown(CD) {
      this._run = null;
      this._busy = false;
      this._cloudSyncBusy = false;
      this._pollTimer?.();
      if (this._cloudSyncTimer) clearTimeout(this._cloudSyncTimer);
      this._cloudSyncTimer = null;
      if (this._onHide) window.removeEventListener("pagehide", this._onHide);
      if (this._onLikeClick) document.removeEventListener?.("click", this._onLikeClick, true);
      this._onLikeClick = null;
      this._flowPlusActive = false;
      this._flowPlusIds?.clear?.();
      this._flushActive("stop");
      CD.tabs.delete("mixes");
    },

    async _gwCall(method, body = {}, token = "null") {
      if (typeof fetch !== "function" || typeof location === "undefined") return null;
      if (!/deezer\.com$/i.test(String(location.hostname || ""))) return null;
      const url = `https://www.deezer.com/ajax/gw-light.php?method=${encodeURIComponent(method)}&input=3&api_version=1.0&api_token=${encodeURIComponent(token || "null")}`;
      const res = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(body || {})
      });
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      return json?.results || null;
    },

    _mapGwTrack(raw, outcome, source) {
      if (!raw || !raw.SNG_ID) return null;
      let at = 0;
      for (const value of [raw.TS, raw.TIMESTAMP, raw.DATE_ADD]) {
        const n = Number(value);
        const time = n > 0 ? (n < 1e12 ? n * 1000 : n)
          : typeof value === "string" && /^\d{4}-\d\d-\d\d/.test(value)
            ? Date.parse(value.replace(" ", "T")) : NaN;
        if (Number.isFinite(time) && time > 0 && time <= 8.64e15) {
          at = time;
          break;
        }
      }
      if (!at && outcome !== "like") return null;
      const dur = Math.max(1, Number(raw.DURATION) || 180);
      return {
        trackId: String(raw.SNG_ID),
        title: String(raw.SNG_TITLE || ""),
        artistId: String(raw.ART_ID || ""),
        artist: String(raw.ART_NAME || ""),
        album: String(raw.ALB_TITLE || ""),
        cover: /^[0-9a-f]{32}$/i.test(raw.ALB_PICTURE || "") ? String(raw.ALB_PICTURE) : "",
        duration: dur,
        playedSec: dur,
        outcome,
        source,
        at
      };
    },

    async syncCloudHistory(force = false) {
      const CD = this._CD;
      if (!this.active || !CD || this._cloudSyncBusy) return 0;
      if (CD.getSetting("reco:cloudSync", true) === false) return 0;
      const now = Date.now();
      if (!force && now - (this._cloudSyncAt || 0) < 180_000) return 0;

      const run = this._run;
      const current = () => this.active && this._run === run && CD.getSetting("reco:cloudSync", true) !== false;
      let added = 0;
      this._cloudSyncBusy = true;
      try {
        const userData = await this._gwCall("deezer.getUserData", {}, "null");
        const uid = String(userData?.USER?.USER_ID || "");
        const token = String(userData?.checkForm || "");
        if (!current() || !uid || !/^\d+$/.test(uid) || !token) return 0;

        const [histPage, lovedPage] = await Promise.all([
          this._gwCall("deezer.pageProfile", { user_id: uid, tab: "history", nb: 50 }, token).catch(() => null),
          this._gwCall("deezer.pageProfile", { user_id: uid, tab: "loved", nb: 50 }, token).catch(() => null)
        ]);

        const histRaw =
          histPage?.TAB?.history?.data ||
          histPage?.TAB?.listening_history?.data ||
          [];
        const lovedRaw = lovedPage?.TAB?.loved?.data || [];
        const lovedTotal = Number(lovedPage?.TAB?.loved?.total) || lovedRaw.length || 0;
        if (!current()) return 0;
        const existing = await RecoStore.all(Infinity);
        if (!current()) return 0;
        if (lovedPage?.TAB?.loved) this._cloudLovedTotal = lovedTotal;
        const seenPlay = new Set();
        const seenLike = new Set();
        for (const r of existing) {
          if (!r?.trackId) continue;
          const bucket = Math.floor((Number(r.at) || 0) / 120_000);
          if (r.outcome !== "like") seenPlay.add(`${r.trackId}:${bucket}`);
          if (r.outcome === "like") seenLike.add(String(r.trackId));
        }

        // Insert oldest -> newest so chronological order in IndexedDB is preserved
        const histSorted = [...histRaw].reverse();
        for (const raw of histSorted) {
          const rec = this._mapGwTrack(raw, "complete", "cloud_history");
          if (!rec) continue;
          const bucket = Math.floor(rec.at / 120_000);
          const key = `${rec.trackId}:${bucket}`;
          if (seenPlay.has(key)) continue;
          seenPlay.add(key);
          if (!current()) return added;
          await RecoStore.add(rec);
          added++;
        }

        for (const raw of [...lovedRaw].reverse()) {
          const rec = this._mapGwTrack(raw, "like", "cloud_loved");
          if (!rec || seenLike.has(rec.trackId)) continue;
          seenLike.add(rec.trackId);
          if (!current()) return added;
          await RecoStore.add(rec);
          added++;
        }

        if (!current()) return added;
        this._cloudSyncAt = Date.now();
        if (added > 0 || lovedTotal > 0) {
          CD.emit("reco:history-synced", { added, lovedTotal });
        }
        return added;
      } catch (err) {
        CD.log("reco cloudSync error:", err);
        return added;
      } finally {
        if (run === this._run) this._cloudSyncBusy = false;
      }
    },

    getFlowFilters() {
      const raw = this._CD?.getSetting("reco:flowFilters", null);
      return {
        activity: raw?.activity || null,
        character: raw?.character || null,
        mood: raw?.mood || null,
        language: raw?.language || null
      };
    },

    setFlowFilters(next) {
      const clean = {
        activity: next?.activity || null,
        character: next?.character || null,
        mood: next?.mood || null,
        language: next?.language || null
      };
      this._CD?.setSetting("reco:flowFilters", clean);
      this._CD?.emit("reco:filters-changed", clean);
      return clean;
    },

    _detectSource() {
      if (this._flowPlusActive) return "flow_plus";
      try {
        const ctx = window.dzPlayer?.getPlayerContext?.();
        const type = String(ctx?.TYPE || ctx?.type || "").toLowerCase();
        if (type.includes("flow") || type.includes("smartradio") || type.includes("radio")) {
          return "flow";
        }
      } catch {}
      return "other";
    },

    recordLike(song) {
      if (!song?.id) return;
      const now = Date.now();
      if (this._lastLikedId === song.id && now - (this._lastLikedAt || 0) < 5000) return;
      this._lastLikedId = song.id;
      this._lastLikedAt = now;
      RecoStore.add({
        trackId: String(song.id),
        title: song.title || "",
        artistId: String(song.artistId || ""),
        artist: song.artist || "",
        album: song.album || "",
        cover: song.cover || "",
        duration: Number(song.duration) || 180,
        playedSec: Number(song.duration) || 180,
        outcome: "like",
        source: this._detectSource(),
        at: now
      }).catch(() => {});
    },

    _getBlocked() {
      const CD = this._CD || window.CleanDeezer;
      const tracks = new Set((CD?.getSetting("reco:blockedTracks", []) || []).map(String));
      const snoozed = CD?.getSetting("reco:snoozed", {}) || {};
      if (snoozed && typeof snoozed === "object") {
        for (const [id, until] of Object.entries(snoozed)) {
          if (until > Date.now()) tracks.add(id);
        }
      }
      return {
        tracks,
        artists: new Set((CD?.getSetting("reco:blockedArtists", []) || []).map(String)),
        artistNames: CD?.getSetting("reco:blockedArtistNames", {}) || {}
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
      if (st?.playing === false && st.count === 0 && !st.song?.id) {
        this._flushActive("stop");
        this._flowPlusActive = false;
        return;
      }
      if (!st?.song?.id) return;
      const s = st.song;
      if (this._flowPlusActive && this._flowPlusIds?.size && !this._flowPlusIds.has(String(s.id))) {
        this._flowPlusActive = false;
      }

      const active = this._activeTrack;
      const moved = Number.isInteger(active?.index) && Number.isInteger(st.index) &&
        active.index !== st.index && st.position < 2;
      if (!active || active.id !== s.id || moved) {
        this._flushActive("switch");
        this._activeTrack = {
          ...s,
          index: st.index,
          source: this._detectSource(),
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

        // Infinite Flow+ wave auto-refill when <= 3 tracks remain
        if (this._flowPlusActive) {
          if (
            !this._busy &&
            st.count > 0 &&
            st.count - 1 - st.index <= 3 &&
            Date.now() - (this._lastRefillAt || 0) > 12000 &&
            this._CD.getSetting("reco:infiniteWave", true) !== false
          ) {
            this._lastRefillAt = Date.now();
            this.generateMix(this._lastKind || "foryou", { append: true, silent: true });
          }
        }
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
        source: cur.source,
        at: Date.now()
      }).catch(() => {});
    },

    _mapApiTrack(t, reason, extra = null) {
      if (!t?.id) return null;
      return {
        id: String(t.id),
        title: String(t.title || ""),
        artistId: String(t.artist?.id || ""),
        artist: String(t.artist?.name || ""),
        album: String(t.album?.title || ""),
        cover: String(t.md5_image || t.album?.md5_image || ""),
        duration: Number(t.duration) || 0,
        rank: Number(t.rank) || 0,
        reason,
        baseScore: 1,
        ...(extra || {})
      };
    },

    async _fetchTaggedPlaylists(queries, tagKey, tagVal, reasonLabel, candidates) {
      const CD = this._CD;
      const q = queries[Math.floor(Math.random() * queries.length)];
      if (!q) return;
      const found = await CD.net.json(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=4`).catch(() => null);
      const playlists = (found?.data || []).slice(0, 2);
      await Promise.all(
        playlists.map(async (pl) => {
          const res = await CD.net.json(`https://api.deezer.com/playlist/${pl.id}/tracks?limit=20`).catch(() => null);
          for (const t of res?.data || []) {
            const extra = tagKey ? { [tagKey]: tagVal } : null;
            if (tagVal === "instrumental") extra.isInstrumental = true;
            const mapped = this._mapApiTrack(t, reasonLabel, extra);
            if (mapped) {
              mapped.baseScore = 1.15;
              candidates.push(mapped);
            }
          }
        })
      );
    },

    async getHistorySummary(recentLimit = 12) {
      const records = await RecoStore.all(Infinity).catch(() => []);
      records.sort((a, b) => a.at - b.at);
      const profile = RecoEngine.buildProfile(records.slice(-2000));
      const blocked = this._getBlocked();

      const recent = [];
      const seenTrack = new Set();
      const recentArtists = [];
      const seenArtistName = new Set();
      let lastLikedCover = "";
      let likedCount = 0;

      for (let i = records.length - 1; i >= 0; i--) {
        const r = records[i];
        if (!r?.trackId) continue;
        if (r.outcome === "like") {
          likedCount++;
          if (!lastLikedCover && r.cover) lastLikedCover = r.cover;
          continue;
        }
        if (r.outcome === "skip") continue;
        const tid = String(r.trackId);
        if (!seenTrack.has(tid) && recent.length < recentLimit) {
          seenTrack.add(tid);
          recent.push({
            id: tid,
            title: r.title || "",
            artistId: String(r.artistId || ""),
            artist: r.artist || "",
            cover: r.cover || "",
            at: Number(r.at) || 0
          });
        }
        if (r.artist && !seenArtistName.has(r.artist) && recentArtists.length < 3) {
          seenArtistName.add(r.artist);
          recentArtists.push(r.artist);
        }
      }

      const artistCovers = new Map();
      for (const t of profile.tracks.values()) {
        if (t.artistId && t.cover && !artistCovers.has(t.artistId)) {
          artistCovers.set(t.artistId, t.cover);
        }
      }

      const topArtists = RecoEngine.topArtists(profile, 6, blocked.artists).map((a) => ({
        id: a.id,
        name: a.name,
        cover: artistCovers.get(a.id) || "",
        plays: a.plays
      }));

      return {
        totalRecords: records.length,
        likedCount: Math.max(likedCount, this._cloudLovedTotal || 0),
        lastLikedCover: lastLikedCover || recent[0]?.cover || "",
        recent,
        recentArtists,
        topArtists
      };
    },

    async generateMix(kind = "foryou", { filters = null, append = false, silent = false, seedArtist = null } = {}) {
      if (!this.active || (append && (this._busy || !this._flowPlusActive || !this._lastMix))) return;
      const run = this._run;
      const CD = this._CD;
      const request = append ? CD.dz.playbackRequest : CD.dz.beginPlayback();
      const job = this._busy = Symbol();
      const initialSong = CD.dz.state()?.song?.id;
      const current = () => run && run === this._run && this._busy === job &&
        CD.dz.playbackRequest === request && (append
          ? this._flowPlusActive && this._flowPlusIds?.has(String(CD.dz.state()?.song?.id))
          : CD.dz.state()?.song?.id === initialSong);
      this._CD.emit("reco:busy", true);
      this._CD.renderPanel();

      try {
        const activeFilters = filters || this.getFlowFilters();
        const records = await RecoStore.all();
        if (!current()) return;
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
          if (seedArtist?.id) {
            seeds = [{ id: String(seedArtist.id), name: String(seedArtist.name || ""), score: 6 }];
          } else if (kind === "seed" && currentSong?.artistId) {
            seeds = [{ id: currentSong.artistId, name: currentSong.artist, score: 5 }];
          } else {
            seeds = RecoEngine.topArtists(profile, 8, blocked.artists);
            if (!seeds.length && currentSong?.artistId) {
              seeds = [{ id: currentSong.artistId, name: currentSong.artist, score: 3 }];
            }
          }

          const hasCuratedFilter = Boolean(activeFilters.activity || activeFilters.mood || activeFilters.language === "instrumental");
          if (!seeds.length && !hasCuratedFilter && activeFilters.character !== "popular") {
            if (!silent) CD.toast("Пока мало данных — включите любой трек или выберите настроение в «Настроить».");
            return;
          }

          const effectiveDiscovery = kind === "discovery" ? Math.max(0.75, discovery) : discovery;
          const topSeedSlice = seeds.slice(0, kind === "seed" ? 1 : 5);
          const tasks = [];

          for (const seed of topSeedSlice) {
            tasks.push((async () => {
              const radio = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/radio?limit=20`).catch(() => null);
              for (const t of radio?.data || []) {
                const mapped = this._mapApiTrack(t, `Из радио ${seed.name}`);
                if (mapped) {
                  mapped.baseScore = 1.1;
                  candidates.push(mapped);
                }
              }

              if (kind !== "discovery" && activeFilters.character !== "unfamiliar") {
                const top = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/top?limit=12`).catch(() => null);
                for (const t of top?.data || []) {
                  const mapped = this._mapApiTrack(t, `Топ треков ${seed.name}`);
                  if (mapped) {
                    mapped.baseScore = 1.2 - effectiveDiscovery * 0.5;
                    candidates.push(mapped);
                  }
                }
              }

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
            })());
          }

          if (activeFilters.activity && RecoEngine.ACTIVITY_QUERIES[activeFilters.activity]) {
            tasks.push(
              this._fetchTaggedPlaylists(
                RecoEngine.ACTIVITY_QUERIES[activeFilters.activity],
                "activityTag",
                activeFilters.activity,
                "Под занятие",
                candidates
              )
            );
          }
          if (activeFilters.mood && RecoEngine.MOOD_QUERIES[activeFilters.mood]) {
            tasks.push(
              this._fetchTaggedPlaylists(
                RecoEngine.MOOD_QUERIES[activeFilters.mood],
                "moodTag",
                activeFilters.mood,
                "По настроению",
                candidates
              )
            );
          }
          if (activeFilters.language === "instrumental") {
            tasks.push(
              this._fetchTaggedPlaylists(
                ["instrumental lofi beats", "ambient instrumental focus"],
                "langTag",
                "instrumental",
                "Без слов",
                candidates
              )
            );
          }
          if (activeFilters.character === "popular" && !seeds.length) {
            tasks.push((async () => {
              const chart = await CD.net.json("https://api.deezer.com/chart/0/tracks?limit=30").catch(() => null);
              for (const t of chart?.data || []) {
                const mapped = this._mapApiTrack(t, "Популярное сейчас");
                if (mapped) {
                  mapped.baseScore = 1.2;
                  candidates.push(mapped);
                }
              }
            })());
          }

          await Promise.all(tasks);
        }

        const effectiveDiscovery = kind === "discovery" ? Math.max(0.75, discovery) : discovery;
        if (!current()) return;
        const excludeIds = append && this._flowPlusIds ? new Set(this._flowPlusIds) : null;
        const tracks = RecoEngine.rankCandidates(candidates, {
          artistLimit: CD.getSetting("reco:artistLimit", 3),
          profile,
          blockedTracks: this._getBlocked().tracks,
          blockedArtists: this._getBlocked().artists,
          discovery: effectiveDiscovery,
          filters: activeFilters,
          excludeIds,
          limit: append ? 20 : 30
        });

        if (!tracks.length) {
          if (!silent) CD.toast("Не удалось собрать треки для микса. Попробуйте ослабить фильтры или выбрать другой режим.");
          return;
        }

        const ids = tracks.map((t) => t.id);
        this._lastKind = kind;

        if (append && this._lastMix?.tracks) {
          if (CD.dz.queue(ids)) {
            this._lastMix = {
              kind,
              at: Date.now(),
              filters: activeFilters,
              tracks: [...this._lastMix.tracks, ...tracks].slice(-60)
            };
            for (const id of ids) this._flowPlusIds.add(id);
            CD.emit("reco:mix-updated", this._lastMix);
          }
        } else {
          this._lastMix = { kind, at: Date.now(), filters: activeFilters, tracks };
          this._flowPlusIds = new Set(ids);
          if (CD.dz.play(ids, 0)) {
            this._flowPlusActive = true;
            if (!silent) CD.toast(`Flow+: запущено ${tracks.length} треков.`);
          } else {
            this._flowPlusActive = false;
            if (!silent) CD.toast(`Микс собран (${tracks.length} треков), но плеер Deezer ещё не готов.`);
          }
          CD.emit("reco:mix-updated", this._lastMix);
        }
      } catch (err) {
        if (!current()) return;
        this._CD.log("reco generateMix error:", err);
        if (!silent) this._CD.toast("Ошибка генерации микса Flow+.");
      } finally {
        if (this._busy === job) {
          this._busy = false;
          this._CD.emit("reco:busy", false);
          this._CD.renderPanel();
        }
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
            <div class="cd-card-title">Flow+</div>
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
      CD.renderSettingsSchema(topCard, [
        { key: "reco:artistLimit", type: "range", label: "Максимум треков одного артиста", min: 1, max: 10, step: 1, default: 3 },
        { key: "reco:infiniteWave", type: "toggle", label: "Бесконечный поток Flow+", hint: "Автоматически добавлять новые треки в очередь, когда до конца микса остаётся 3 песни", default: true },
        { key: "reco:cloudSync", type: "toggle", label: "Синхронизация истории с аккаунтом Deezer", hint: "Подтягивает прослушивания с телефона и других устройств, а также любимые треки", default: true },
        { key: "flow:openOnStart", type: "toggle", label: "Открывать вкладку Flow при запуске", hint: "Отключите, чтобы при старте открывалась стандартная Главная Deezer", default: true }
      ]);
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
