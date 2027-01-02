  /* ---------- Pure Recommendation Engine (profile, scoring, diversification) ---------- */
  const RecoEngine = {
    HALF_LIFE_MS: 21 * 24 * 60 * 60 * 1000,
    HALF_SHORT_MS: 30 * 24 * 60 * 60 * 1000,
    HALF_LONG_MS: 365 * 24 * 60 * 60 * 1000,
    FATIGUE_WINDOW_MS: 14 * 24 * 60 * 60 * 1000,
    ONLINE_FEATURES: ["artist", "novelty", "context", "fatigue", "played", "favorite", "pop", "conv"],

    timeBucket(ts = Date.now()) {
      const d = new Date(Number(ts) || Date.now());
      const h = d.getHours();
      const day = d.getDay();
      const slot = h >= 5 && h < 11 ? "morning" : h >= 11 && h < 18 ? "day" : h >= 18 && h < 23 ? "evening" : "night";
      return `${slot}-${day === 0 || day === 6 ? "we" : "wd"}`;
    },

    contextFit(profile, artistId, bucket) {
      const a = artistId ? profile?.artists?.get(String(artistId)) : null;
      const total = profile?.ctxTotal?.[bucket] || 0;
      if (!a || (a.pos || 0) <= 0 || total < 6 || (profile?.posTotal || 0) <= 0) return 0;
      const inCtx = (a.ctx?.[bucket] || 0) / total;
      const overall = a.pos / profile.posTotal;
      return Math.max(-1, Math.min(1, (inCtx - overall) / Math.max(overall, 0.01)));
    },

    createOnlineModel() {
      return {
        w: Object.fromEntries(this.ONLINE_FEATURES.map((k) => [k, 0])),
        bias: 0,
        n: 0,
        minEvents: 20
      };
    },

    extractFeatures(c, { profile, favoriteArtists = null, bucket = null, convergence = 0 } = {}) {
      const id = String(c?.id || "");
      const aid = String(c?.artistId || "");
      const tHist = profile?.tracks?.get(id);
      const aHist = aid ? profile?.artists?.get(aid) : null;
      const rank = Number(c?.rank) || 0;
      return {
        artist: aHist ? Math.tanh(aHist.score / 4) : 0,
        novelty: !aHist ? 1 : !tHist ? 0.5 : 0,
        context: bucket ? this.contextFit(profile, aid, bucket) : 0,
        fatigue: aHist ? 1 - Math.exp(-(aHist.recentPlays || 0) / 10) : 0,
        played: tHist ? (tHist.plays || 0) / ((tHist.plays || 0) + 2) : 0,
        favorite: aid && favoriteArtists?.has(aid) ? 1 : 0,
        pop: rank > 0 ? Math.min(1, Math.log10(Math.max(10, rank)) / 6) : 0.3,
        conv: Math.min(1, Math.max(0, Number(convergence) || 0))
      };
    },

    onlineScore(features, model) {
      if (!model || (model.n || 0) < (model.minEvents ?? 20) || !model.w) return 0;
      let s = Number(model.bias) || 0;
      for (const k of this.ONLINE_FEATURES) {
        s += (Number(model.w[k]) || 0) * (Number(features?.[k]) || 0);
      }
      return Math.max(-1.5, Math.min(1.5, s));
    },

    learnOnline(model, features, y, { rate = 0.05, l2 = 0.01 } = {}) {
      const m = model && typeof model === "object"
        ? {
          w: { ...Object.fromEntries(this.ONLINE_FEATURES.map((k) => [k, 0])), ...(model.w || {}) },
          bias: Number(model.bias) || 0,
          n: Number(model.n) || 0,
          minEvents: Number(model.minEvents) || 20
        }
        : this.createOnlineModel();
      let z = m.bias;
      for (const k of this.ONLINE_FEATURES) {
        z += (Number(m.w[k]) || 0) * (Number(features?.[k]) || 0);
      }
      const p = 1 / (1 + Math.exp(-Math.max(-12, Math.min(12, z))));
      const g = (y ? 1 : 0) - p;
      for (const k of this.ONLINE_FEATURES) {
        const cur = Number(m.w[k]) || 0;
        const next = cur + rate * (g * (Number(features?.[k]) || 0) - l2 * cur);
        m.w[k] = Math.max(-1.5, Math.min(1.5, next));
      }
      m.bias = Math.max(-1.0, Math.min(1.0, m.bias + rate * (g - l2 * m.bias)));
      m.n += 1;
      return m;
    },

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
      else if (outcome === "dislike") base = -4.0;
      if (base && (source === "flow" || source === "flow_plus")) {
        return base * 1.2;
      }
      return base;
    },

    matchesLanguage(track, language) {
      if (!language) return true;
      const title = String(track?.title || "");
      const text = /\p{L}/u.test(title) ? title : String(track?.artist || "");
      const hasCyrillic = /[а-яё]/i.test(text);
      if (language === "ru") return hasCyrillic;
      if (language === "foreign") return !hasCyrillic;
      if (language === "instrumental") {
        if (/\b(vocals?|feat|ft|lyrics)\b|с вокалом/i.test(title) && !/\binstrumental\b/i.test(title)) return false;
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
      const ctxTotal = {};
      let posTotal = 0;

      for (const r of records || []) {
        if (!r || !r.trackId) continue;
        const at = Number(r.at) || now;
        const age = Math.max(0, now - at);
        const decay = Math.pow(0.5, age / this.HALF_LIFE_MS);
        const baseW = this.outcomeWeight(r.outcome, r.source);
        const w = baseW * decay;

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
          playWeight: 0,
          skips: 0,
          skipWeight: 0,
          likes: 0,
          dislikes: 0,
          lastAt: 0
        };
        t.score += w;
        if (r.outcome === "complete" || r.outcome === "partial") {
          t.plays++;
          t.playWeight += decay;
        }
        if (r.outcome === "skip") {
          t.skips++;
          t.skipWeight += decay;
        }
        if (r.outcome === "like") t.likes++;
        if (r.outcome === "dislike") t.dislikes++;
        if ((Number(r.at) || 0) > t.lastAt) t.lastAt = Number(r.at) || 0;
        tracks.set(tid, t);

        if (r.artistId) {
          const aid = String(r.artistId);
          const a = artists.get(aid) || {
            id: aid,
            name: r.artist || "",
            score: 0,
            short: 0,
            long: 0,
            pos: 0,
            recentPlays: 0,
            ctx: {},
            plays: 0,
            skips: 0,
            likes: 0,
            dislikes: 0,
            lastAt: 0
          };
          const decayShort = Math.pow(0.5, age / this.HALF_SHORT_MS);
          const decayLong = Math.pow(0.5, age / this.HALF_LONG_MS);
          a.short += baseW * decayShort;
          a.long += baseW * decayLong;
          if (r.outcome === "complete" || r.outcome === "partial") {
            a.plays++;
            if (age < this.FATIGUE_WINDOW_MS) a.recentPlays++;
          }
          if (r.outcome === "skip") a.skips++;
          if (r.outcome === "like") a.likes++;
          if (r.outcome === "dislike") a.dislikes++;
          if (baseW > 0) {
            a.pos += baseW;
            posTotal += baseW;
            const b = this.timeBucket(at);
            a.ctx[b] = (a.ctx[b] || 0) + baseW;
            ctxTotal[b] = (ctxTotal[b] || 0) + baseW;
          }
          if ((Number(r.at) || 0) > a.lastAt) a.lastAt = Number(r.at) || 0;
          artists.set(aid, a);
        }
      }

      for (const a of artists.values()) {
        a.score = 0.65 * a.short + 0.35 * a.long;
      }

      return { artists, tracks, ctxTotal, posTotal };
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
      unblockedTracks = null,
      unblockedArtists = null,
      favoriteArtists = null,
      session = null,
      discovery = 0.35,
      limit = 30,
      artistLimit = Math.max(2, Math.ceil(limit / 10)),
      filters = null,
      excludeIds = null,
      previousTracks = [],
      upcomingTracks = [],
      relatedArtists = null,
      balanceDiscovery = false,
      onlineModel = null,
      shake = false,
      now = Date.now(),
      rnd = Math.random
    } = {}) {
      const seen = new Map();
      const recentWindowMs = 6 * 60 * 60 * 1000;
      const f = filters && typeof filters === "object" ? filters : {};
      const bucket = this.timeBucket(now);
      let effDiscovery = discovery;
      if (f.character === "favorite" || session?.favoriteBoost) effDiscovery = Math.min(discovery, 0.12);
      else if (f.character === "unfamiliar") effDiscovery = Math.max(discovery, 0.85);
      const isShake = Boolean(shake || session?.shakeBoost);
      if (isShake) effDiscovery = Math.max(effDiscovery, Math.min(0.9, effDiscovery + 0.18));

      const hasMoodCands = Boolean(f.mood && (candidates || []).some((c) => c?.moodTag === f.mood));
      const hasActivityCands = Boolean(f.activity && (candidates || []).some((c) => c?.activityTag === f.activity));

      // Source convergence: artists recommended by multiple independent seeds/sources
      const artistSources = new Map();
      for (const c of candidates || []) {
        const aid = String(c?.artistId || "");
        const src = String(c?.sourceKey || c?.reason || "");
        if (!aid || !src) continue;
        let set = artistSources.get(aid);
        if (!set) {
          set = new Set();
          artistSources.set(aid, set);
        }
        set.add(src);
      }

      for (const c of candidates || []) {
        const id = String(c.id || "");
        const aid = String(c.artistId || "");
        if (!id || blockedTracks.has(id) || (aid && blockedArtists.has(aid))) continue;
        if (excludeIds && excludeIds.has(id)) continue;
        if (session?.recentTrackIds?.has(id)) continue;
        if (f.language === "instrumental" && !this.matchesLanguage(c, f.language)) continue;

        const tHist = profile?.tracks?.get(id);
        const aHist = aid ? profile?.artists?.get(aid) : null;
        const isUnblocked = Boolean(unblockedTracks?.has(id));
        const isArtistUnblocked = Boolean(aid && unblockedArtists?.has(aid));

        // Avoid repeating tracks played very recently
        if (tHist && tHist.plays > 0 && now - tHist.lastAt < recentWindowMs) continue;

        let score = Number(c.baseScore) || 1;
        const isNovelArtist = !aHist;
        const isNovelTrack = !tHist;

        if (isNovelArtist) {
          score += effDiscovery * 1.4;
        } else {
          score += Math.tanh(aHist.score / 4) * (1.2 - effDiscovery * 0.6);
          if (aHist.dislikes > 0 && !isUnblocked && !isArtistUnblocked) score -= Math.min(2.4, aHist.dislikes * 0.85);
        }

        if (isNovelTrack) {
          score += effDiscovery * 0.7;
        } else if (tHist.dislikes > 0 && !isUnblocked && !isArtistUnblocked) {
          score -= 1.8;
        } else if ((tHist.skipWeight ?? tHist.skips) > (tHist.playWeight ?? tHist.plays)) {
          score -= Math.min(3, 1.2 * (tHist.skipWeight ?? tHist.skips));
        } else {
          const daysAgo = (now - tHist.lastAt) / (24 * 60 * 60 * 1000);
          score += Math.min(0.8, daysAgo / 14) * (1 - effDiscovery * 0.5);
          if (tHist.likes > 0) score += 0.45 * (1 - effDiscovery * 0.4);
        }

        // Cloud favorite artist affinity
        if (aid && favoriteArtists?.has(aid)) {
          score += (f.character === "favorite" || session?.favoriteBoost) ? 1.1 : 0.55;
        }

        // Time-of-day context fit, source convergence, artist fatigue & online learned correction
        const conv = aid ? Math.min(1, Math.max(0, ((artistSources.get(aid)?.size || 1) - 1) / 2)) : 0;
        const features = this.extractFeatures({ ...c, id, artistId: aid }, { profile, favoriteArtists, bucket, convergence: conv });
        if (conv > 0) {
          score += conv * 0.4;
        }
        if (features.context) {
          score += features.context * 0.35;
        }
        if (features.fatigue > 0 && f.character !== "favorite" && !session?.favoriteBoost) {
          score -= features.fatigue * 0.45 * (0.5 + effDiscovery * 0.5);
        }
        if (onlineModel) {
          score += this.onlineScore(features, onlineModel);
        }

        // Live session momentum (My Wave style real-time adaptation + 1-hop graph propagation)
        if (session && aid) {
          const posScale = Number.isFinite(session.positiveScale) ? session.positiveScale : 1;
          if (session.dislikedArtists?.has(aid)) score -= 3.0;
          const sessSkips = session.skippedArtists?.get(aid) || 0;
          if (sessSkips > 0) score -= Math.min(3.2, sessSkips * 1.15);
          else if (session.avoidedArtists?.has(aid)) score -= 1.15;
          if (session.likedArtists?.has(aid)) score += 0.85 * posScale;
          else if (session.completedArtists?.has(aid)) score += 0.4 * posScale;
          else if (session.boostedNeighbors?.has(aid)) score += 0.45 * posScale;
        }

        // Character filter scoring
        if (f.character === "favorite" || session?.favoriteBoost) {
          if (tHist && (tHist.score > 0 || tHist.likes > 0)) score += 1.4;
          if (aHist && aHist.score > 0) score += 0.9;
        } else if (f.character === "unfamiliar") {
          if (isNovelTrack) score += 1.1;
          else score -= 1.2;
        } else if (f.character === "popular") {
          const rank = Number(c.rank) || 0;
          if (rank > 0) score += Math.min(1.6, Math.log10(Math.max(1000, rank)) * 0.28);
        }

        // Mood & activity tag boost (with soft penalty for untagged candidates when tagged pool exists)
        if (f.mood) {
          if (c.moodTag === f.mood) score += 2.2;
          else if (hasMoodCands) score -= 1.4;
        }
        if (f.activity) {
          if (c.activityTag === f.activity) score += 2.2;
          else if (hasActivityCands) score -= 1.4;
        }

        // Language preference
        if (f.language) {
          if (this.matchesLanguage(c, f.language)) score += 1.35;
          else score -= 1.65;
        }

        // Small jitter so regenerating a mix feels fresh (wider on Shake Flow+)
        score += (rnd() - 0.5) * (isShake ? 0.55 : 0.35);

        const prev = seen.get(id);
        if (!prev || score > prev.score) {
          const entry = { ...c, id, artistId: aid, score };
          Object.defineProperty(entry, "_features", { value: features, enumerable: false, configurable: true });
          seen.set(id, entry);
        }
      }

      const pool = [...seen.values()].sort((a, b) => b.score - a.score);

      // Keep the artist limit across refills, including the last 29 queued tracks.
      const picked = [];
      const recent = previousTracks.slice(-29).map(t => String(t.artistId || ""));
      let discoveries = 0;
      const maxPerArtist = Math.max(1, Math.min(10, Number(artistLimit) || 3));

      while (picked.length < limit && pool.length > 0) {
        let chosenIdx = -1;
        const lastArtist = recent.at(-1);
        const prevArtist = recent.at(-2);
        const wantNew = discoveries < Math.round((picked.length + 1) * effDiscovery);
        const artistCounts = new Map();
        for (const id of recent) artistCounts.set(id, (artistCounts.get(id) || 0) + 1);
        // A mid-queue insertion must also fit windows extending into the old queue.
        if (upcomingTracks.length) {
          const windowCounts = new Map(artistCounts);
          for (let j = 0; j < Math.min(29, upcomingTracks.length); j++) {
            const leaving = recent[recent.length - 29 + j];
            if (leaving) windowCounts.set(leaving, windowCounts.get(leaving) - 1);
            const entering = String(upcomingTracks[j].artistId || "");
            const count = (windowCounts.get(entering) || 0) + 1;
            windowCounts.set(entering, count);
            artistCounts.set(entering, Math.max(count, artistCounts.get(entering) || 0));
          }
        }
        let bestPriority = Infinity;
        let bestScore = -Infinity;

        for (let i = 0; i < pool.length; i++) {
          const cand = pool[i];
          const aid = cand.artistId;
          const cnt = aid ? artistCounts.get(aid) || 0 : 0;
          if (aid && cnt >= maxPerArtist) continue;
          // Prefer older tracks in rediscover. Keep score order within each group.
          const history = profile?.tracks?.get(cand.id);
          const matchesTarget = wantNew ? !history : history?.score > 0;
          const familiarArtist = !wantNew && Boolean(
            (aid && profile?.artists?.get(aid)?.score > 0) || (aid && favoriteArtists?.has(aid))
          );
          let priority = cand.oldEnough === false ? 16 : 0;
          if (aid && aid === lastArtist) priority += 8;
          else if (aid && aid === prevArtist) priority += 4;
          if (balanceDiscovery && !matchesTarget) priority += familiarArtist ? 1 : 2;
          if (priority > bestPriority) continue;
          const related = relatedArtists?.get(lastArtist)?.has(aid) || relatedArtists?.get(aid)?.has(lastArtist);
          const score = cand.score + (related ? 0.3 : 0);
          if (priority < bestPriority || score > bestScore) {
            bestPriority = priority;
            bestScore = score;
            chosenIdx = i;
            if (!priority && (related || !relatedArtists?.size)) break;
          }
        }
        if (chosenIdx === -1) break;

        const [item] = pool.splice(chosenIdx, 1);
        picked.push(item);
        if (!profile?.tracks?.has(item.id)) discoveries++;
        recent.push(item.artistId);
        if (recent.length > 29) recent.shift();
      }

      return picked;
    }
  };

  window.CleanDeezerRecoEngine = RecoEngine;

  /* ---------- IndexedDB storage for local listening log ---------- */
  const RecoStore = {
    DB_NAME: "CleanDeezerReco",
    DB_VER: 1,
    MAX_RECORDS: 5000,
    _dbPromise: null,
    _writesSincePrune: 0,
    _prunePromise: null,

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
      await new Promise((resolve, reject) => {
        const tx = db.transaction("history", "readwrite");
        tx.objectStore("history").add(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      this._writesSincePrune = (this._writesSincePrune || 0) + 1;
      if (this._writesSincePrune >= 50) {
        this._writesSincePrune = 0;
        this.prune().catch(() => {});
      }
    },

    async prune(maxItems = this.MAX_RECORDS) {
      if (this._prunePromise) return this._prunePromise;
      const limit = Math.max(100, Number(maxItems) || this.MAX_RECORDS);
      const run = (async () => {
        const db = await this.open();
        return new Promise((resolve, reject) => {
          const tx = db.transaction("history", "readwrite");
          const store = tx.objectStore("history");
          if (typeof store.delete !== "function") {
            resolve(0);
            return;
          }
          let removed = 0;
          const req = store.getAll();
          req.onsuccess = () => {
            const rows = req.result || [];
            const excess = rows.length - limit;
            if (excess <= 0) return;
            // Keep separate quotas so heavy like libraries never starve fresh plays/skips,
            // while zero-timestamp cloud_loved likes aren't evicted by ordinary plays.
            const nonLikes = rows.filter((r) => r?.outcome !== "like").sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
            const likes = rows.filter((r) => r?.outcome === "like").sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
            const maxLikes = Math.floor(limit * 0.3);
            const likeExcess = Math.max(0, likes.length - maxLikes);
            const keptLikes = likes.length - likeExcess;
            const maxNonLikes = Math.max(0, limit - keptLikes);
            const nonLikeExcess = Math.max(0, nonLikes.length - maxNonLikes);
            const drop = likes.slice(0, likeExcess).concat(nonLikes.slice(0, nonLikeExcess));
            for (const row of drop) {
              if (row?.uid !== undefined) {
                store.delete(row.uid);
                removed++;
              }
            }
          };
          req.onerror = () => reject(req.error);
          tx.oncomplete = () => resolve(removed);
          tx.onerror = () => reject(tx.error);
        });
      })();
      this._prunePromise = run;
      try {
        return await run;
      } finally {
        if (this._prunePromise === run) this._prunePromise = null;
      }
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

    async removeWhere(predicate) {
      if (typeof predicate !== "function") return false;
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("history", "readwrite");
        const store = tx.objectStore("history");
        if (typeof store.delete !== "function") {
          resolve(false);
          return;
        }
        const req = store.getAll();
        req.onsuccess = () => {
          for (const row of req.result || []) {
            if (row?.uid !== undefined && predicate(row)) store.delete(row.uid);
          }
        };
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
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
      this._loadArtistRelated?.();
      this._resetSessionState?.();
      CD.registerTab("mixes", {
        title: "Flow+",
        group: "Рекомендации",
        order: 10,
        render: (el) => this._render(el)
      });

      this._run = Symbol();
      this._trackOff = CD.on("player:track", st => this._onTrackChange?.(st));
      this._playingOff = CD.on("player:playing", st => this._onPlayingChange?.(st));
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

      this._installExclusionsHooks?.();

      // Initial cloud history + exclusions sync (includes mobile/web plays, loved tracks & native bans)
      this._cloudSyncTimer = setTimeout(() => {
        this.syncCloudHistory().catch(() => {});
      }, 2200);
    },

    teardown(CD) {
      this._run = null;
      this._busy = false;
      this._cloudSyncBusy = false;
      this._playlistSaveBusy = false;
      this._pendingAutoExport = null;
      this._playingMix = null;
      this._pollTimer?.();
      this._trackOff?.();
      this._trackOff = null;
      this._playingOff?.();
      this._playingOff = null;
      if (this._cloudSyncTimer) clearTimeout(this._cloudSyncTimer);
      this._cloudSyncTimer = null;
      if (this._onHide) window.removeEventListener("pagehide", this._onHide);
      if (this._onLikeClick) document.removeEventListener?.("click", this._onLikeClick, true);
      this._onLikeClick = null;
      this._uninstallExclusionsHooks?.();
      this._flowPlusActive = false;
      this._flowPlusIds?.clear?.();
      this._flushActive("stop");
      CD.tabs.delete("mixes");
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
        artistNames: CD?.getSetting("reco:blockedArtistNames", {}) || {},
        trackNames: CD?.getSetting("reco:blockedTrackNames", {}) || {}
      };
    },

    _blockTrack(song) {
      if (this.dislikeTrack(song, { skip: false, silent: true })) {
        this._CD.toast(`Трек «${song.title}» добавлен в «Не рекомендовать».`);
      }
    },

    _undoBlock(trackId = null, fromNative = trackId !== null) {
      const CD = this._CD;
      const last = CD.getSetting("reco:lastBlock", null);
      const id = String(trackId ?? last?.id ?? "");
      if (!/^\d+$/.test(id)) return;
      const isLast = String(last?.id) === id;
      CD.setSetting("reco:blockedTracks", CD.getSetting("reco:blockedTracks", []).filter(x => String(x) !== id));
      const unblocked = new Set((CD.getSetting("reco:unblockedTracks", []) || []).map(String));
      unblocked.add(id);
      CD.setSetting("reco:unblockedTracks", [...unblocked]);
      this._session?.recentTrackIds?.delete?.(id);
      if (isLast && last.artistId && !last.alreadyDisliked && !this._getBlocked().artists.has(last.artistId)) {
        this._session?.dislikedArtists?.delete(last.artistId);
        if (last.wasLiked) this._session?.likedArtists?.add(last.artistId);
        if (last.wasCompleted) this._session?.completedArtists?.add(last.artistId);
      }
      if (isLast && this._session && last.skipStreakId && this._session.skipStreakId === last.skipStreakId && this._session.consecutiveSkips > 0) {
        this._session.consecutiveSkips = Math.max(0, this._session.consecutiveSkips - 1);
      }
      this._recomputeSessionNeighbors?.();
      this._rollbackOnlineFeedback?.(id, "dislike");
      this._recentDislikeKeys?.delete?.(`track:${id}`);
      if (isLast) CD.setSetting("reco:lastBlock", null);
      CD.renderPanel();
      if (!fromNative) return this._syncUnblock("track", id);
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
      if (this.dislikeArtist({ artistId, artist: artistName }, { skip: false, silent: true })) {
        this._CD.toast(`Артист «${artistName || artistId}» добавлен в «Не рекомендовать».`);
      }
    },

    _unblockArtist(artistId, fromNative = false) {
      const id = String(artistId);
      if (!/^\d+$/.test(id)) return;
      const list = (this._CD.getSetting("reco:blockedArtists", []) || []).map(String).filter((x) => x !== id);
      this._CD.setSetting("reco:blockedArtists", list);
      const restored = new Set((this._CD.getSetting("reco:unblockedArtists", []) || []).map(String));
      restored.add(id);
      this._CD.setSetting("reco:unblockedArtists", [...restored]);
      this._session?.dislikedArtists?.delete?.(id);
      this._session?.skippedArtists?.delete?.(id);
      this._recomputeSessionNeighbors?.();
      this._rollbackOnlineFeedback?.(id, "dislike_artist");
      this._recentDislikeKeys?.delete?.(`artist:${id}`);
      this._CD.renderPanel();
      if (!fromNative) return this._syncUnblock("artist", id);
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
        { key: "reco:autoExportPlaylist", type: "toggle", label: "Автосохранение Flow+ в плейлист для телефона", hint: "Автоматически обновлять приватный плейлист «Flow+ Mix» в аккаунте Deezer при запуске нового микса Flow+", default: false },
        { key: "flow:openOnStart", type: "toggle", label: "Открывать вкладку Flow при запуске", hint: "Отключите, чтобы при старте открывалась стандартная Главная Deezer", default: true }
      ]);
      const savedPl = this.getExportedPlaylist?.();
      if (savedPl) {
        const plRow = document.createElement("div");
        plRow.className = "cd-row";
        plRow.style.marginTop = "10px";
        const timeStr = savedPl.updatedAt
          ? new Date(savedPl.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "";
        plRow.innerHTML = `
          <div class="cd-muted" style="font-size:12px">Плейлист для телефона: «${CD.esc(savedPl.title)}» (${savedPl.count} треков${timeStr ? " · " + timeStr : ""})</div>
          <button type="button" class="cd-btn secondary" style="height:28px;padding:0 10px" id="cd-open-export-pl">Открыть</button>
        `;
        plRow.querySelector("#cd-open-export-pl").addEventListener("click", () => {
          CD.closePanel?.();
          this.openExportedPlaylist?.();
        });
        topCard.appendChild(plRow);
      }
      const lastBlock = CD.getSetting("reco:lastBlock", null);
      if (lastBlock) {
        const undo = document.createElement("button");
        undo.className = "cd-btn secondary";
        undo.textContent = "Снять блокировку в Flow+ и Deezer · " + (lastBlock.title || lastBlock.id);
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
        const savingPl = Boolean(this._playlistSaveBusy);
        listCard.innerHTML = `
          <div class="cd-row" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">
            <div class="cd-card-title">Последний собранный микс (${this._lastMix.tracks.length} треков)</div>
            <button type="button" class="cd-btn secondary" id="cd-mix-save-pl" style="height:28px;padding:0 10px" ${savingPl ? "disabled" : ""}>${savingPl ? "Сохраняем…" : (savedPl ? `↻ В «${CD.esc(savedPl.title)}»` : "+ В плейлист Deezer")}</button>
          </div>
        `;
        listCard.querySelector("#cd-mix-save-pl").addEventListener("click", (e) => {
          this.saveMixToPlaylist?.({ createNew: Boolean(e.shiftKey) });
        });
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
          default: true
        }
      ]);
      const syncBtn = document.createElement("button");
      syncBtn.type = "button";
      syncBtn.className = "cd-btn secondary";
      syncBtn.style.marginTop = "8px";
      syncBtn.textContent = "↻ Синхронизировать исключения и историю Deezer";
      syncBtn.addEventListener("click", async () => {
        if (this._cloudSyncBusy) return CD.toast("Синхронизация уже идёт");
        if (CD.getSetting("reco:cloudSync", true) === false) return CD.toast("Синхронизация отключена");
        syncBtn.disabled = true;
        const n = await this.syncCloudHistory(true).catch(() => 0);
        const excl = Number(this._syncDiag?.exclusionsAdded) || 0;
        syncBtn.disabled = false;
        const total = n + excl;
        CD.toast(this._syncDiag?.syncError || (total > 0 ? `Синхронизировано: история ${n}, исключения ${excl}` : "История и исключения уже актуальны"));
        CD.renderPanel();
      });
      blkCard.appendChild(syncBtn);
      if (this._syncDiag && (this._syncDiag.lastSyncAt || this._syncDiag.lastPushAt || this._syncDiag.lastError || this._syncDiag.syncError)) {
        const d = this._syncDiag;
        const parts = [];
        if (d.lastSyncAt) {
          parts.push(`Синхр.: ${new Date(d.lastSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (ист. +${d.historyAdded || 0}, искл. +${d.exclusionsAdded || 0})`);
        }
        if (d.syncError) parts.push(d.syncError);
        if (d.lastPushAt) {
          const action = d.lastPushRemove ? "снятие блокировки" : "блокировку";
          parts.push((d.lastPushOk ? "Deezer подтвердил " : "Deezer не подтвердил ") + action);
        }
        if (d.lastError) parts.push(`Ошибка: ${d.lastError}`);
        const diagEl = document.createElement("div");
        diagEl.className = "cd-muted";
        diagEl.style.cssText = "font-size:11px;margin-top:6px";
        diagEl.textContent = parts.join(" · ");
        blkCard.appendChild(diagEl);
      }
      if (blocked.artists.size > 0) {
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:12px";
        for (const aid of blocked.artists) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "cd-btn secondary";
          pill.textContent = `${blocked.artistNames[aid] || aid} ×`;
          pill.title = "Снять блокировку исполнителя в Flow+ и Deezer";
          pill.addEventListener("click", () => this._unblockArtist(aid));
          wrap.appendChild(pill);
        }
        blkCard.appendChild(wrap);
      }
      const permBlockedTracks = (CD.getSetting("reco:blockedTracks", []) || []).map(String);
      if (permBlockedTracks.length > 0) {
        const det = document.createElement("details");
        det.style.marginTop = "10px";
        const sum = document.createElement("summary");
        sum.className = "cd-muted";
        sum.style.cssText = "cursor:pointer;font-size:12px;user-select:none";
        sum.textContent = `Скрытые треки (${permBlockedTracks.length})`;
        det.appendChild(sum);
        const tWrap = document.createElement("div");
        tWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:8px";
        for (const tid of permBlockedTracks.slice(0, 30)) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "cd-btn secondary";
          pill.textContent = `${blocked.trackNames[tid] || `#${tid}`} ×`;
          pill.title = "Снять блокировку трека в Flow+ и Deezer";
          pill.addEventListener("click", () => this._undoBlock(tid, false));
          tWrap.appendChild(pill);
        }
        if (permBlockedTracks.length > 30) {
          const more = document.createElement("div");
          more.className = "cd-muted";
          more.style.cssText = "font-size:11px;width:100%;margin-top:4px";
          more.textContent = `Показаны первые 30 из ${permBlockedTracks.length}`;
          tWrap.appendChild(more);
        }
        det.appendChild(tWrap);
        blkCard.appendChild(det);
      }
      el.appendChild(blkCard);
    }
  });
