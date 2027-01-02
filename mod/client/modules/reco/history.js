  Object.assign(window.CleanDeezer.modules.get("reco"), {
    _ownGwDepth: 0,
    _syncDiag: null,

    _hasGwError(json) {
      if (!json || typeof json !== "object") return true;
      return [json.error, json.errors].some(err =>
        err && typeof err === "object" ? Object.keys(err).length > 0 : Boolean(err)
      );
    },

    async _gwCall(method, body = {}, token = "null") {
      if (typeof fetch !== "function" || typeof location === "undefined") return null;
      if (!/deezer\.com$/i.test(String(location.hostname || ""))) return null;
      const url = `https://www.deezer.com/ajax/gw-light.php?method=${encodeURIComponent(method)}&input=3&api_version=1.0&api_token=${encodeURIComponent(token || "null")}`;
      this._ownGwDepth = (this._ownGwDepth || 0) + 1;
      let reqPromise;
      try {
        reqPromise = fetch(url, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify(body || {})
        });
      } finally {
        this._ownGwDepth = Math.max(0, (this._ownGwDepth || 1) - 1);
      }
      const res = await reqPromise;
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      if (this._hasGwError(json)) {
        if (method === "playlist.getSongs" && (json?.error?.PLAYLIST_NOT_FOUND || json?.errors?.PLAYLIST_NOT_FOUND)) {
          return { playlistNotFound: true };
        }
        return null;
      }
      return json?.results ?? null;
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
      this._recordSyncDiag({ historyAdded: 0, exclusionsAdded: 0, syncError: "" });
      try {
        const userData = await this._gwCall("deezer.getUserData", {}, "null");
        const uid = String(userData?.USER?.USER_ID || "");
        const token = String(userData?.checkForm || "");
        if (!current()) return 0;
        if (!uid || !/^\d+$/.test(uid) || !token) {
          this._recordSyncDiag({ syncError: "Не удалось получить данные сессии Deezer" });
          return 0;
        }
        this._gwUserId = uid;
        this._gwToken = token;

        const [histPage, lovedPage, artistsPage, exclusionsAdded] = await Promise.all([
          this._gwCall("deezer.pageProfile", { user_id: uid, tab: "history", nb: 100 }, token).catch(() => null),
          this._gwCall("deezer.pageProfile", { user_id: uid, tab: "loved", nb: 200 }, token).catch(() => null),
          this._gwCall("deezer.pageProfile", { user_id: uid, tab: "artists", nb: 60 }, token).catch(() => null),
          this.syncNativeExclusions(uid, token, userData, current).catch(() => null)
        ]);

        if (!current()) return 0;
        const failed = [];
        if (!histPage?.TAB?.history && !histPage?.TAB?.listening_history) failed.push("история");
        if (!lovedPage?.TAB?.loved) failed.push("любимые треки");
        if (!artistsPage?.TAB?.artists) failed.push("артисты");
        if (exclusionsAdded === null) failed.push("исключения");
        const favArtistsRaw = artistsPage?.TAB?.artists?.data || [];
        if (favArtistsRaw.length) {
          const favArtists = favArtistsRaw
            .filter((a) => a && /^\d+$/.test(String(a.ART_ID || "")))
            .map((a) => ({ id: String(a.ART_ID), name: String(a.ART_NAME || "") }));
          if (favArtists.length) CD.setSetting("reco:favoriteArtists", favArtists.slice(0, 80));
        }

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
        if (!failed.length) this._cloudSyncAt = Date.now();
        const exclCount = Number(exclusionsAdded) || 0;
        this._recordSyncDiag?.({
          lastSyncAt: Date.now(),
          historyAdded: added,
          exclusionsAdded: exclCount,
          syncError: failed.length ? `Не удалось загрузить: ${failed.join(", ")}` : ""
        });
        if (added > 0 || exclCount > 0 || lovedTotal > 0) {
          CD.emit("reco:history-synced", { added, exclusionsAdded: exclCount, lovedTotal });
        }
        return added;
      } catch (err) {
        if (current()) this._recordSyncDiag({ syncError: "Ошибка синхронизации Deezer", historyAdded: added });
        CD.log("reco cloudSync error:", err);
        return added;
      } finally {
        if (run === this._run) this._cloudSyncBusy = false;
      }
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
      this._recordSessionFeedback?.("like", song);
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

    _onPlayingChange(state) {
      const cur = this._activeTrack;
      if (!cur) return;
      const now = Date.now();
      if (state?.playing) {
        cur.wasPlaying = true;
        if (!cur.playStartedAt) cur.playStartedAt = now;
      } else if (cur.playStartedAt) {
        cur.playedMs = (cur.playedMs || 0) + Math.max(0, now - cur.playStartedAt);
        cur.playStartedAt = 0;
      }
    },

    _activePlayedMs(cur) {
      if (!cur) return 0;
      return (cur.playedMs || 0) + (cur.playStartedAt ? Math.max(0, Date.now() - cur.playStartedAt) : 0);
    },

    _onTrackChange(state) {
      const st = state === undefined ? this._CD?.dz?.state?.() : state;
      if (!st?.song?.id) return;
      const s = st.song;
      if (this._flowPlusActive && this._flowPlusIds?.size && !this._flowPlusIds.has(String(s.id))) {
        this._flowPlusActive = false;
      }
      const active = this._activeTrack;
      if (active && active.id === s.id) return;
      this._flushActive("switch");
      const now = Date.now();
      this._activeTrack = {
        ...s,
        index: st.index,
        source: this._detectSource(),
        startedAt: now,
        playStartedAt: st.playing ? now : 0,
        playedMs: 0,
        wasPlaying: Boolean(st.playing),
        fromTrackEvent: true,
        playedSec: 0
      };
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
        const now = Date.now();
        this._activeTrack = {
          ...s,
          index: st.index,
          source: this._detectSource(),
          startedAt: now,
          playStartedAt: st.playing ? now : 0,
          playedMs: 0,
          wasPlaying: Boolean(st.playing),
          playedSec: 0
        };
      }

      if (st.playing) {
        this._activeTrack.wasPlaying = true;
        if (!this._activeTrack.playStartedAt) this._activeTrack.playStartedAt = Date.now();
        this._session?.recentTrackIds?.add?.(String(s.id));
        if (!this._activeTrack.checked && this._CD.getSetting("reco:autoSkipBlocked", true) !== false) {
          const blocked = this._getBlocked();
          if (blocked.tracks.has(s.id) || blocked.artists.has(s.artistId)) {
            const now = Date.now();
            if (now - (this._lastAutoSkipAt || 0) < 2500) return;
            this._lastAutoSkipAt = now;
            if (this._CD.dz.next()) {
              this._activeTrack.checked = true;
              this._activeTrack.autoSkipped = true;
              this._CD.toast("Пропущен заблокированный трек: " + s.title);
            }
            return;
          }
          this._activeTrack.checked = true;
        }
        if (this._activeTrack.fromTrackEvent) {
          if (this._activePlayedMs(this._activeTrack) < 900) return;
          this._activeTrack.fromTrackEvent = false;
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
      const effectiveReason = (reason === "switch" && cur.replaceReason) ? cur.replaceReason : reason;
      const isWaveReplace = effectiveReason === "shake" || effectiveReason === "replace";
      // The dislike has already supplied feedback for this playback.
      if (cur.disliked) return;

      const dur = Math.max(1, Number(cur.duration) || 180);
      const ratio = cur.playedSec / dur;
      const elapsedMs = this._activePlayedMs(cur);
      const isFastManualSkip = effectiveReason === "switch" && !cur.autoSkipped && (
        (cur.playedSec >= 1 && cur.playedSec < 3) ||
        (cur.playedSec === 0 && cur.wasPlaying && elapsedMs >= 400)
      );
      if (isFastManualSkip) {
        const skipsInRow = this._recordSessionFeedback?.("skip", cur) || 0;
        if (this._flowPlusActive && skipsInRow >= 2 && !this._busy) {
          this.adjustWave?.("auto_pivot", { silent: true });
        }
        return;
      }
      if (cur.playedSec < 3) return;

      let outcome = "partial";
      if (ratio >= 0.72 || cur.playedSec >= 120) outcome = "complete";
      else if (isWaveReplace) return;
      else if (effectiveReason === "switch" && !cur.autoSkipped && ratio < 0.22) outcome = "skip";

      if (outcome === "complete") {
        this._recordSessionFeedback?.("complete", cur, isWaveReplace ? { fromReplace: true } : undefined);
      } else if (outcome === "skip") {
        const skipsInRow = this._recordSessionFeedback?.("skip", cur) || 0;
        if (this._flowPlusActive && skipsInRow >= 2 && !this._busy) {
          this.adjustWave?.("auto_pivot", { silent: true });
        }
      }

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
        if (r.outcome === "skip" || r.outcome === "dislike") continue;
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
    }
  });
