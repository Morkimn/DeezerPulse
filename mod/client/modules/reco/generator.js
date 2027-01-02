  Object.assign(window.CleanDeezer.modules.get("reco"), {
    _session: null,
    _artistRelated: null,

    _loadArtistRelated() {
      const raw = this._CD?.getSetting("reco:artistRelated", null);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const map = new Map();
      for (const [aid, list] of Object.entries(raw)) {
        if (!aid || !Array.isArray(list) || !list.length) continue;
        const set = new Set(list.map((x) => String(x || "")).filter((x) => x && x !== aid).slice(0, 12));
        if (set.size) map.set(String(aid), set);
        if (map.size >= 200) break;
      }
      if (map.size) this._artistRelated = map;
    },

    _saveArtistRelated() {
      if (!this._CD || !this._artistRelated?.size) return;
      const obj = {};
      for (const [aid, set] of this._artistRelated) {
        if (set?.size) obj[aid] = [...set].slice(0, 12);
      }
      this._CD.setSetting("reco:artistRelated", obj);
    },

    _getRelatedNeighbors(artistId) {
      const aid = String(artistId || "");
      const out = new Set();
      const rel = this._artistRelated;
      if (!aid || !rel?.size) return out;
      const direct = rel.get(aid);
      if (direct) for (const id of direct) out.add(id);
      for (const [other, set] of rel) {
        if (other !== aid && set?.has(aid)) out.add(other);
      }
      return out;
    },

    _recordArtistRelated(artistId, relatedIds) {
      const aid = String(artistId || "");
      if (!aid || !Array.isArray(relatedIds) || !relatedIds.length) return;
      if (!this._artistRelated) this._artistRelated = new Map();
      const prev = this._artistRelated.get(aid);
      const prevArr = prev ? [...prev] : [];
      const next = new Set();
      for (const rid of relatedIds) {
        const clean = String(rid || "");
        if (clean && clean !== aid) next.add(clean);
        if (next.size >= 12) break;
      }
      for (const oldId of prevArr) {
        if (next.size >= 12) break;
        if (oldId && oldId !== aid) next.add(oldId);
      }
      if (!next.size) return;
      const nextArr = [...next];
      const changed = nextArr.length !== prevArr.length || nextArr.some((id, idx) => id !== prevArr[idx]);
      this._artistRelated.set(aid, next);
      if (this._artistRelated.size > 200) {
        const first = this._artistRelated.keys().next().value;
        this._artistRelated.delete(first);
      }
      if (changed) {
        this._saveArtistRelated();
        this._recomputeSessionNeighbors?.();
      }
    },

    _groupSeedClusters(pool) {
      const rel = this._artistRelated;
      if (!rel || !rel.size || pool.length < 2) return null;
      const connected = (aId, bId) => {
        const ra = rel.get(aId);
        const rb = rel.get(bId);
        if (ra?.has(bId) || rb?.has(aId)) return true;
        if (ra && rb) {
          for (const x of ra) {
            if (rb.has(x)) return true;
          }
        }
        return false;
      };
      const visited = new Set();
      const clusters = [];
      let hasAnyEdge = false;
      for (let i = 0; i < pool.length; i++) {
        if (visited.has(i)) continue;
        visited.add(i);
        const cluster = [pool[i]];
        const queue = [i];
        while (queue.length) {
          const cur = queue.shift();
          for (let j = 0; j < pool.length; j++) {
            if (visited.has(j)) continue;
            if (connected(pool[cur].id, pool[j].id)) {
              hasAnyEdge = true;
              visited.add(j);
              cluster.push(pool[j]);
              queue.push(j);
            }
          }
        }
        clusters.push(cluster);
      }
      return hasAnyEdge && clusters.length > 1 ? clusters : null;
    },

    _nextSkipStreakId() {
      if (!this._sessionEpoch) {
        this._sessionEpoch = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      }
      return `${this._sessionEpoch}:${(this._skipStreakSeq = (this._skipStreakSeq || 0) + 1)}`;
    },

    _resetSessionState() {
      this._session = {
        likedArtists: new Set(),
        completedArtists: new Set(),
        skippedArtists: new Map(),
        dislikedArtists: new Set(),
        avoidedArtists: new Set(),
        boostedNeighbors: new Set(),
        recentTrackIds: new Set(),
        vibeAnchor: null,
        consecutiveSkips: 0,
        skipStreakId: this._nextSkipStreakId(),
        favoriteBoost: false,
        positiveScale: 1,
        clusterOffset: 0
      };
      return this._session;
    },

    _ensureSession() {
      return this._session || this._resetSessionState();
    },

    _recomputeSessionNeighbors() {
      const s = this._session;
      if (!s) return;
      s.boostedNeighbors = new Set();
      s.avoidedArtists = new Set();
      for (const aid of s.likedArtists || []) {
        for (const nid of this._getRelatedNeighbors(aid)) s.boostedNeighbors.add(nid);
      }
      for (const aid of s.completedArtists || []) {
        for (const nid of this._getRelatedNeighbors(aid)) s.boostedNeighbors.add(nid);
      }
      const addNegative = (aid) => {
        if (!aid) return;
        s.boostedNeighbors.delete(aid);
        if (!s.likedArtists?.has(aid) && !s.completedArtists?.has(aid)) s.avoidedArtists.add(aid);
        for (const nid of this._getRelatedNeighbors(aid)) {
          if (!s.likedArtists?.has(nid) && !s.completedArtists?.has(nid)) {
            s.avoidedArtists.add(nid);
            s.boostedNeighbors.delete(nid);
          }
        }
      };
      for (const [aid, count] of s.skippedArtists || []) {
        if (count > 0) addNegative(aid);
      }
      for (const aid of s.dislikedArtists || []) {
        addNegative(aid);
      }
    },

    _cloneOnlineModel(m) {
      if (!m || typeof m !== "object") return null;
      return {
        w: { ...(m.w || {}) },
        bias: Number(m.bias) || 0,
        n: Number(m.n) || 0,
        minEvents: Number(m.minEvents) || 20
      };
    },

    _learnFromFeedback(kind, song) {
      const tid = String(song?.id || "");
      const aid = String(song?.artistId || "");
      if (!tid || !this._CD) return;
      const y = (kind === "like" || kind === "complete") ? 1
        : (kind === "skip" || kind === "dislike" || kind === "dislike_artist") ? 0
          : null;
      if (y === null) return;
      const active = this._activeTrack;
      const startedAt = song?.startedAt || (active && String(active.id) === tid ? active.startedAt : 0);
      const learnKey = startedAt ? `listen:${tid}:${startedAt}` : `mix:${this._lastMix?.at || 0}:${tid}`;
      if (!this._onlineLearnedIds) this._onlineLearnedIds = new Set();
      if (this._onlineLearnedIds.has(learnKey)) return;
      const track = this._lastMix?.tracks?.find((t) => String(t?.id || "") === tid);
      const features = track?._features || this._trackFeatures?.get(tid);
      if (!features) return;
      if (!this._trackFeatures) this._trackFeatures = new Map();
      this._trackFeatures.set(tid, { ...features });
      if (this._trackFeatures.size > 80) {
        const oldest = this._trackFeatures.keys().next().value;
        this._trackFeatures.delete(oldest);
      }
      this._onlineLearnedIds.add(learnKey);
      if (this._onlineLearnedIds.size > 64) {
        const oldestKey = this._onlineLearnedIds.values().next().value;
        this._onlineLearnedIds.delete(oldestKey);
      }
      const prev = this._cloneOnlineModel(this._CD.getSetting("reco:onlineModel", null));
      const next = RecoEngine.learnOnline(prev, features, y);
      if (!Array.isArray(this._onlineHistory)) this._onlineHistory = [];
      this._onlineHistory.push({ tid, aid, kind, learnKey, prevModel: prev, features: { ...features }, y });
      if (this._onlineHistory.length > 32) this._onlineHistory.shift();
      this._CD.setSetting("reco:onlineModel", next);
    },

    _rollbackOnlineFeedback(id, targetKind = "dislike") {
      if (!id || !this._CD || !Array.isArray(this._onlineHistory) || !this._onlineHistory.length) return;
      const keyId = String(id);
      let idx = -1;
      for (let i = this._onlineHistory.length - 1; i >= 0; i--) {
        const h = this._onlineHistory[i];
        if (targetKind === "dislike_artist") {
          if (h.kind === "dislike_artist" && h.aid === keyId) { idx = i; break; }
        } else if (h.kind === targetKind && h.tid === keyId) {
          idx = i;
          break;
        }
      }
      if (idx === -1) return;
      const removed = this._onlineHistory[idx];
      const baseModel = this._cloneOnlineModel(removed.prevModel);
      const tail = this._onlineHistory.slice(idx + 1);
      this._onlineHistory.splice(idx, 1);
      let model = baseModel;
      for (const step of tail) {
        step.prevModel = this._cloneOnlineModel(model);
        model = RecoEngine.learnOnline(model, step.features, step.y);
      }
      if (removed.learnKey) this._onlineLearnedIds?.delete(removed.learnKey);
      this._CD.setSetting("reco:onlineModel", model);
    },

    _recordSessionFeedback(kind, song, { fromReplace = false } = {}) {
      const s = this._ensureSession();
      const aid = String(song?.artistId || "");
      const tid = String(song?.id || "");
      if (tid && kind !== "dislike_artist") s.recentTrackIds.add(tid);
      this._learnFromFeedback(kind, song);

      if (kind === "like") {
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        s.positiveScale = 1;
        if (aid) {
          s.likedArtists.add(aid);
          s.skippedArtists.delete(aid);
          this._recomputeSessionNeighbors();
          s.vibeAnchor = { id: aid, name: String(song?.artist || ""), score: 6 };
        }
        return 0;
      }
      if (kind === "complete") {
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        if (!fromReplace) {
          const curScale = Number.isFinite(s.positiveScale) ? s.positiveScale : 1;
          s.positiveScale = Math.min(1, curScale + 0.35);
        }
        if (aid) {
          s.completedArtists.add(aid);
          this._recomputeSessionNeighbors();
          if (!fromReplace && !s.vibeAnchor) s.vibeAnchor = { id: aid, name: String(song?.artist || ""), score: 4 };
        }
        return 0;
      }
      if (kind === "skip") {
        s.consecutiveSkips = (s.consecutiveSkips || 0) + 1;
        if (aid) {
          s.skippedArtists.set(aid, (s.skippedArtists.get(aid) || 0) + 1);
          this._recomputeSessionNeighbors();
          if (s.vibeAnchor?.id === aid) s.vibeAnchor = null;
        }
        return s.consecutiveSkips;
      }
      if (kind === "dislike" || kind === "dislike_artist") {
        s.consecutiveSkips = (s.consecutiveSkips || 0) + 1;
        if (aid) {
          s.dislikedArtists.add(aid);
          s.likedArtists.delete(aid);
          s.completedArtists.delete(aid);
          this._recomputeSessionNeighbors();
          if (s.vibeAnchor?.id === aid) s.vibeAnchor = null;
        }
        return s.consecutiveSkips;
      }
      return s.consecutiveSkips;
    },

    adjustWave(action, { regenerate = true, silent = false } = {}) {
      const CD = this._CD;
      const s = this._ensureSession();

      if (action === "more_favorites") {
        s.favoriteBoost = true;
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        if (!silent) CD?.toast("Flow+: подбираем больше любимых треков");
        if (regenerate && this._flowPlusActive) {
          const nextKind = this._lastKind === "discovery" ? "foryou" : (this._lastKind || "foryou");
          return this.generateMix(nextKind, { silent: true, seedArtist: this._lastMix?.seedArtist });
        }
        return true;
      }

      if (action === "change_style") {
        s.favoriteBoost = false;
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        s.clusterOffset = (s.clusterOffset || 0) + 1;
        s.vibeAnchor = null;
        s.positiveScale = Math.max(0.15, (Number.isFinite(s.positiveScale) ? s.positiveScale : 1) * 0.35);
        s.pivotAvoidCluster = s.lastClusterIds?.size ? new Set(s.lastClusterIds) : null;
        this._recomputeSessionNeighbors();
        if (!silent) CD?.toast("Flow+: меняем стиль волны");
        if (regenerate && this._flowPlusActive) {
          return this.generateMix(this._lastKind || "foryou", { silent: true });
        }
        return true;
      }

      if (action === "shake") {
        s.favoriteBoost = false;
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        s.clusterOffset = (s.clusterOffset || 0) + 1;
        s.vibeAnchor = null;
        s.positiveScale = Math.max(0.15, (Number.isFinite(s.positiveScale) ? s.positiveScale : 1) * 0.35);
        const isSeedMode = (this._lastKind || "foryou") === "seed";
        if (isSeedMode) {
          s.pivotAvoidCluster = null;
        } else {
          const avoid = new Set(s.lastClusterIds || []);
          for (const t of this._lastMix?.tracks || []) {
            if (t?.artistId) avoid.add(String(t.artistId));
          }
          s.pivotAvoidCluster = avoid.size ? avoid : null;
        }
        this._recomputeSessionNeighbors();
        if (regenerate) {
          return this.refreshActiveMix({ shake: true, silent });
        }
        return true;
      }

      if (action === "reset_shake") {
        s.clusterOffset = 0;
        s.positiveScale = 1;
        s.pivotAvoidCluster = null;
        s.vibeAnchor = null;
        this._recomputeSessionNeighbors();
        return true;
      }

      if (action === "auto_pivot") {
        s.consecutiveSkips = 0;
        s.skipStreakId = this._nextSkipStreakId();
        s.clusterOffset = (s.clusterOffset || 0) + 1;
        s.vibeAnchor = null;
        s.pivotAvoidCluster = s.lastClusterIds?.size ? new Set(s.lastClusterIds) : null;
        if (regenerate && this._flowPlusActive && !this._busy) {
          return this.generateMix(this._lastKind || "foryou", { append: true, insertNext: true, silent: true });
        }
        return true;
      }

      return false;
    },

    _pickClusterSeeds(profile, blocked, session, favArtistsList, count = 5) {
      const pool = [];
      const seen = new Set();

      // 1. Live vibe anchor from recent like/complete in this session
      if (session?.vibeAnchor?.id && !blocked.artists.has(session.vibeAnchor.id) && !session.dislikedArtists?.has(session.vibeAnchor.id)) {
        seen.add(session.vibeAnchor.id);
        pool.push(session.vibeAnchor);
      }

      // 2. Top artists from local + cloud history
      for (const a of RecoEngine.topArtists(profile, 24, blocked.artists)) {
        if (seen.has(a.id) || session?.dislikedArtists?.has(a.id)) continue;
        if ((session?.skippedArtists?.get(a.id) || 0) >= 2) continue;
        seen.add(a.id);
        pool.push(a);
      }

      // 3. Cloud favorite artists (broadens taste beyond recent plays)
      for (const fa of favArtistsList || []) {
        const id = String(fa?.id || "");
        if (!id || seen.has(id) || blocked.artists.has(id) || session?.dislikedArtists?.has(id)) continue;
        seen.add(id);
        pool.push({ id, name: String(fa.name || ""), score: 2.5 });
      }

      if (!pool.length) return [];

      // Prefer real style clusters built from related-artist graph, ranked by a session bandit
      const clusters = this._groupSeedClusters(pool);
      if (clusters) {
        const baseIdx = (session?.clusterOffset || 0) % clusters.length;
        const avoidCluster = session?.pivotAvoidCluster?.size ? session.pivotAvoidCluster : null;
        if (session) session.pivotAvoidCluster = null;
        const overlapsAvoid = (cluster) => Boolean(avoidCluster && cluster.some((a) => avoidCluster.has(a.id)));
        const hasAlternative = Boolean(avoidCluster && clusters.some((c) => !overlapsAvoid(c)));
        const scoreCluster = (cluster) => {
          if (!session) return 0.5;
          const posScale = Number.isFinite(session.positiveScale) ? session.positiveScale : 1;
          let wins = 0;
          let losses = 0;
          for (const a of cluster) {
            if (session.likedArtists?.has(a.id)) wins += 2.5 * posScale;
            if (session.completedArtists?.has(a.id)) wins += 1.2 * posScale;
            if (session.boostedNeighbors?.has(a.id)) wins += 0.6 * posScale;
            const skips = session.skippedArtists?.get(a.id) || 0;
            if (skips > 0) losses += skips * 2.0;
            if (session.dislikedArtists?.has(a.id)) losses += 4.0;
            if (session.avoidedArtists?.has(a.id)) losses += 0.8;
          }
          return (wins + 1) / (wins + losses + 2);
        };
        let bestIdx = -1;
        let bestScore = -1;
        for (let step = 0; step < clusters.length; step++) {
          const i = (baseIdx + step) % clusters.length;
          if (hasAlternative && overlapsAvoid(clusters[i])) continue;
          const sc = scoreCluster(clusters[i]);
          if (sc > bestScore + 1e-6) {
            bestScore = sc;
            bestIdx = i;
          }
        }
        const chosen = clusters[bestIdx >= 0 ? bestIdx : baseIdx];
        if (session) session.lastClusterIds = new Set(chosen.map((a) => a.id));
        return chosen.slice(0, count);
      }

      // Fallback when no related-artist graph is cached yet: rotate window across the pool
      const step = pool.length <= count ? 1 : Math.max(2, count - 1);
      const offset = ((session?.clusterOffset || 0) * step) % pool.length;
      const take = Math.min(pool.length, pool.length <= count && (session?.clusterOffset || 0) > 0 ? Math.max(1, Math.min(2, pool.length)) : count);
      const picked = [];
      for (let i = 0; i < take; i++) {
        picked.push(pool[(offset + i) % pool.length]);
      }
      return picked;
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

    async _fetchTaggedPlaylists(queries, tagKey, tagVal, reasonLabel, candidates, current) {
      const CD = this._CD;
      const q = queries[Math.floor(Math.random() * queries.length)];
      if (!q) return;
      const found = await CD.net.json(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=6`).catch(() => null);
      const playlists = (found?.data || []).slice(0, 3);
      if (!current()) return;
      await Promise.all(
        playlists.map(async (pl) => {
          const res = await CD.net.json(`https://api.deezer.com/playlist/${pl.id}/tracks?limit=25`).catch(() => null);
          for (const t of res?.data || []) {
            const extra = tagKey ? { [tagKey]: tagVal } : {};
            if (tagVal === "instrumental") extra.isInstrumental = true;
            const mapped = this._mapApiTrack(t, reasonLabel, extra);
            if (mapped) {
              mapped.baseScore = 1.45;
              candidates.push(mapped);
            }
          }
        })
      );
    },

    async generateMix(kind = "foryou", options = {}) {
      if (options.autoPlay === false) {
        if (this._playingMix) return this._playingMix;
        return this._generateMix(kind, { ...options, append: false });
      }
      if (options.append) return this._generateMix(kind, options);
      const task = this._playingMix = this._generateMix(kind, options);
      try {
        return await task;
      } finally {
        if (this._playingMix === task) this._playingMix = null;
      }
    },

    refreshActiveMix(options = {}) {
      if (!this.active) return Promise.resolve([]);
      const kind = options.kind || this._lastKind || "foryou";
      const seedArtist = options.seedArtist !== undefined
        ? options.seedArtist
        : (kind === "seed" ? this._lastMix?.seedArtist || null : null);
      return this.generateMix(kind, { ...options, seedArtist });
    },

    async _generateMix(kind, { filters = null, append = false, insertNext = false, silent = false, seedArtist = null, autoPlay = true, shake = false }) {
      if (!this.active || (append && (this._busy || !this._flowPlusActive || !this._lastMix))) return [];
      const run = this._run;
      const CD = this._CD;
      const request = (!autoPlay || append) ? CD.dz.playbackRequest : CD.dz.beginPlayback();
      const job = autoPlay ? (this._busy = Symbol()) : null;
      const initialSong = CD.dz.state()?.song?.id;
      const current = () => run && run === this._run && (!autoPlay || (
          this._busy === job && CD.dz.playbackRequest === request && (append
              ? this._flowPlusActive && this._flowPlusIds?.has(String(CD.dz.state()?.song?.id))
              : CD.dz.state()?.song?.id === initialSong)
      ));
      if (autoPlay) {
        CD.emit("reco:busy", true);
        CD.renderPanel();
      }

      try {
        const session = autoPlay ? this._ensureSession() : { ...this._ensureSession() };
        if (kind === "discovery") session.favoriteBoost = false;
        const activeFilters = filters || this.getFlowFilters();
        const rankFilters = kind === "discovery" && activeFilters.character === "favorite"
          ? { ...activeFilters, character: null }
          : activeFilters;
        const records = await RecoStore.all();
        if (!current()) return;
        const unblockedTracks = new Set((CD.getSetting("reco:unblockedTracks", []) || []).map(String));
        const unblockedArtists = new Set((CD.getSetting("reco:unblockedArtists", []) || []).map(String));
        // Ignore undone dislikes before computing scores, recency and seed eligibility.
        const profile = RecoEngine.buildProfile(records.filter(row =>
          row?.outcome !== "dislike" ||
          (!unblockedTracks.has(String(row.trackId)) && !unblockedArtists.has(String(row.artistId)))
        ));
        const blocked = this._getBlocked();
        const favArtistsList = CD.getSetting("reco:favoriteArtists", []) || [];
        const favoriteArtists = new Set(favArtistsList.map((a) => String(a?.id || "")).filter(Boolean));
        const discovery = Math.max(0, Math.min(100, Number(CD.getSetting("reco:discovery", 35)))) / 100;
        const currentSong = CD.dz.state()?.song || null;
        const anchor = kind === "seed"
          ? seedArtist || (append && this._lastMix?.seedArtist) ||
            (currentSong?.artistId ? { id: currentSong.artistId, name: currentSong.artist } : null)
          : null;

        const candidates = [];

        if (kind === "rediscover") {
          const weekMs = 7 * 24 * 60 * 60 * 1000;
          const now = Date.now();
          for (const t of profile.tracks.values()) {
            if (t.score <= 0 || t.dislikes > 0) continue;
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
              oldEnough,
              baseScore: t.score + (oldEnough ? 1.5 : 0.2)
            });
          }
        } else {
          let seeds = [];
          if (anchor?.id && !blocked.artists.has(String(anchor.id))) {
            seeds = [{ id: String(anchor.id), name: String(anchor.name || ""), score: 6 }];
            session.pivotAvoidCluster = null;
          } else {
            seeds = this._pickClusterSeeds(profile, blocked, session, favArtistsList, 5);
            if (!seeds.length && currentSong?.artistId) {
              seeds = [{ id: currentSong.artistId, name: currentSong.artist, score: 3 }];
            }
          }

          const hasMoodOrActivity = Boolean(activeFilters.activity || activeFilters.mood);
          const hasCuratedFilter = Boolean(hasMoodOrActivity || activeFilters.language === "instrumental");
          if (!seeds.length && !hasCuratedFilter && activeFilters.character !== "popular") {
            if (!silent) CD.toast("Пока мало данных — включите любой трек или выберите настроение в «Настроить».");
            return;
          }

          // Anchor the wave with familiar loved / positive-score tracks (My Wave blend)
          if (kind !== "discovery" && activeFilters.character !== "unfamiliar") {
            const now = Date.now();
            const minAgeMs = 6 * 60 * 60 * 1000;
            const activeClusterIds = new Set();
            for (const s of seeds) {
              activeClusterIds.add(String(s.id));
              for (const nid of this._getRelatedNeighbors(s.id)) activeClusterIds.add(nid);
            }
            const hasGraph = Boolean(this._artistRelated?.size);
            const lovedCands = [...profile.tracks.values()]
              .filter((t) => (t.likes > 0 || t.score > 0) && t.dislikes === 0 && (t.plays === 0 || now - t.lastAt > minAgeMs))
              .sort((a, b) => b.score - a.score)
              .filter(t => kind !== "seed" || String(t.artistId) === String(anchor?.id))
              .filter(t => !append || !this._flowPlusIds.has(t.id))
              .filter(t => !insertNext || !session.avoidedArtists?.has(String(t.artistId)) || activeClusterIds.has(String(t.artistId)))
              .slice(0, hasMoodOrActivity ? 25 : 60);
            for (const t of lovedCands) {
              const strong = t.likes > 0 || t.score >= 2.2;
              const inCluster = hasGraph && activeClusterIds.has(String(t.artistId));
              candidates.push({
                id: t.id,
                title: t.title,
                artistId: t.artistId,
                artist: t.artist,
                album: t.album,
                cover: t.cover,
                duration: t.duration,
                reason: t.likes > 0 ? "Из любимых треков" : (strong ? "Часто слушаешь" : "Из твоей истории"),
                baseScore: (strong ? (session.favoriteBoost ? 1.55 : 1.05) : (session.favoriteBoost ? 1.1 : 0.9)) + (inCluster ? 0.35 : 0)
              });
            }
          }

          const effectiveDiscovery = kind === "discovery" ? Math.max(0.75, discovery) : discovery;
          const topSeedSlice = seeds.slice(0, kind === "seed" ? 1 : (hasMoodOrActivity ? 3 : 5));
          const tasks = [];

          for (const seed of topSeedSlice) {
            tasks.push((async () => {
              const radio = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/radio?limit=20`).catch(() => null);
              if (!current()) return;
              for (const t of radio?.data || []) {
                const mapped = this._mapApiTrack(t, `Из радио ${seed.name}`);
                if (mapped) {
                  mapped.baseScore = 1.1;
                  candidates.push(mapped);
                }
              }

              if (kind !== "discovery" && activeFilters.character !== "unfamiliar") {
                const top = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/top?limit=12`).catch(() => null);
                if (!current()) return;
                for (const t of top?.data || []) {
                  const mapped = this._mapApiTrack(t, `Топ треков ${seed.name}`);
                  if (mapped) {
                    mapped.baseScore = 1.2 - effectiveDiscovery * 0.5;
                    candidates.push(mapped);
                  }
                }
              }

              const rel = await CD.net.json(`https://api.deezer.com/artist/${seed.id}/related?limit=6`).catch(() => null);
              if (!current()) return;
              if (Array.isArray(rel?.data) && rel.data.length) {
                this._recordArtistRelated(seed.id, rel.data.map((a) => a?.id).filter(Boolean));
              }
              const relArtists = (rel?.data || [])
                .filter((a) => !blocked.artists.has(String(a.id)) && !session.dislikedArtists?.has(String(a.id)))
                .slice(0, 3);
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
                candidates, current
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
                candidates, current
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
                candidates, current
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
        const previous = append ? this._lastMix.tracks : [];
        const curId = String(CD.dz.state()?.song?.id || "");
        const splitAt = insertNext ? previous.findIndex(t => String(t.id) === curId) + 1 : previous.length;
        const tracks = RecoEngine.rankCandidates(candidates, {
          previousTracks: previous.slice(0, splitAt),
          upcomingTracks: previous.slice(splitAt, splitAt + 29),
          relatedArtists: this._artistRelated,
          balanceDiscovery: (kind === "foryou" || kind === "discovery") && !activeFilters.activity && !activeFilters.mood,
          artistLimit: CD.getSetting("reco:artistLimit", 3),
          profile,
          blockedTracks: this._getBlocked().tracks,
          blockedArtists: this._getBlocked().artists,
          unblockedTracks,
          unblockedArtists,
          favoriteArtists,
          session,
          discovery: effectiveDiscovery,
          filters: rankFilters,
          onlineModel: CD.getSetting("reco:onlineModel", null),
          shake,
          excludeIds,
          limit: append ? 20 : 30
        });

        if (!tracks.length) {
          if (!silent) CD.toast("Не удалось собрать треки для микса. Попробуйте ослабить фильтры или выбрать другой режим.");
          return;
        }

        if (!autoPlay) return tracks;
        const ids = tracks.map((t) => t.id);
        this._lastKind = kind;

        if (append && this._lastMix?.tracks) {
          let inserted = insertNext && typeof CD.dz.queueNext === "function";
          const queued = inserted
            ? CD.dz.queueNext(ids, () => { inserted = false; })
            : CD.dz.queue(ids);
          if (queued) {
            let nextTracks;
            if (inserted) {
              const overflow = Math.max(0, previous.length + tracks.length - 60);
              const start = Math.min(overflow, Math.max(0, splitAt - 30));
              nextTracks = [
                ...previous.slice(start, splitAt),
                ...tracks,
                ...previous.slice(splitAt)
              ].slice(0, 60);
            } else {
              nextTracks = [...this._lastMix.tracks, ...tracks].slice(-60);
            }
            this._lastMix = {
              kind,
              seedArtist: anchor,
              at: Date.now(),
              filters: activeFilters,
              tracks: nextTracks
            };
            for (const id of ids) this._flowPlusIds.add(id);
            CD.emit("reco:mix-updated", this._lastMix);
          }
        } else {
          this._lastMix = { kind, seedArtist: anchor, at: Date.now(), filters: activeFilters, tracks };
          this._flowPlusIds = new Set(ids);
          const activeBeforePlay = this._activeTrack;
          const flushReason = shake ? "shake" : "replace";
          if (activeBeforePlay) activeBeforePlay.replaceReason = flushReason;
          if (CD.dz.play(ids, 0)) {
            if (this._activeTrack === activeBeforePlay) {
              this._flushActive?.(flushReason);
            }
            this._flowPlusActive = true;
            if (!silent) CD.toast(shake ? "Flow+: волна встряхнута" : `Flow+: запущено ${tracks.length} треков.`);
            if (CD.getSetting("reco:autoExportPlaylist", false) === true && typeof this.saveMixToPlaylist === "function") {
              this.saveMixToPlaylist({ tracks, silent: true, automatic: true }).catch(err => CD.log("Flow+ export:", err));
            }
          } else {
            if (activeBeforePlay && activeBeforePlay.replaceReason === flushReason) {
              delete activeBeforePlay.replaceReason;
            }
            this._flowPlusActive = false;
            if (!silent) CD.toast(`Микс собран (${tracks.length} треков), но плеер Deezer ещё не готов.`);
          }
          CD.emit("reco:mix-updated", this._lastMix);
          return tracks;
        }
      } catch (err) {
        if (!current()) return;
        this._CD.log("reco generateMix error:", err);
        if (!silent) this._CD.toast("Ошибка генерации микса Flow+.");
      } finally {
        if (autoPlay && this._busy === job) {
          this._busy = false;
          this._CD.emit("reco:busy", false);
          this._CD.renderPanel();
        }
      }
    }
  });
