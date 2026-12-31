  Object.assign(window.CleanDeezer.modules.get("reco"), {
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
    }
  });
