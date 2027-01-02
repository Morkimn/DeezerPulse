  Object.assign(window.CleanDeezer.modules.get("flow"), {
    _extractDomArtists(limit = 6) {
      const out = [];
      const seen = new Set();
      const links = document.querySelectorAll?.('a[href*="/artist/"]') || [];
      for (const a of links) {
        if (a.closest("#cd-flow-page, #cd-panel-backdrop")) continue;
        const m = (a.getAttribute("href") || "").match(/\/artist\/(\d+)/);
        if (!m || seen.has(m[1])) continue;
        const name = (a.textContent || a.getAttribute("title") || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        if (!name || name.length < 2 || name.length > 48) continue;
        const card = a.closest("li, article, figure, div");
        const img = card?.querySelector?.("img[src]")?.getAttribute("src") || "";
        seen.add(m[1]);
        out.push({ id: m[1], name, pictureUrl: img, sub: "Из вашей ленты" });
        if (out.length >= limit) break;
      }
      return out;
    },

    async _renderArtistsSection(summary) {
      const wrap = this._pageEl?.querySelector("#cd-flow-artists-wrap");
      if (!wrap || !this._isOpen || this._artistsBusy) return;
      const job = this._artistsBusy = Symbol();
      const current = () => this._isOpen && this._artistsBusy === job;
      let failed = false;
      const load = url => this._CD.net.json(url).catch(() => { failed = true; return null; });
      try {
        const CD = this._CD;
        const reco = CD.modules.get("reco");
        const blockedArtists = new Set((CD.getSetting("reco:blockedArtists", []) || []).map(String));

        // Show subtle skeleton immediately if empty so the section never looks missing
        if (!wrap.children.length) {
          wrap.innerHTML = `
            <div class="cd-flow-sec-heading">Миксы для вас</div>
            <div class="cd-flow-artist-grid">
              ${Array.from({ length: 6 }, () => `
                <div class="cd-flow-artist-card cd-flow-skel">
                  <div class="cd-flow-artist-art"></div>
                  <div class="cd-flow-skel-line"></div>
                  <div class="cd-flow-skel-line short"></div>
                </div>
              `).join("")}
            </div>
          `;
        }

        const byId = new Map();
        const addArtist = (a) => {
          const id = String(a?.id || "");
          if (!id || !a?.name || blockedArtists.has(id) || byId.has(id)) return;
          byId.set(id, {
            id,
            name: String(a.name),
            cover: a.cover || "",
            pictureUrl: a.pictureUrl || "",
            sub: a.sub || "Микс артиста"
          });
        };

        const topList = (summary?.topArtists || []).map((a) => ({
          id: a.id,
          name: a.name,
          cover: a.cover,
          sub: "Часто слушаете"
        }));

        const recentList = [];
        const seenRec = new Set();
        for (const t of summary?.recent || []) {
          if (!t.artistId || seenRec.has(t.artistId)) continue;
          seenRec.add(t.artistId);
          recentList.push({
            id: t.artistId,
            name: t.artist,
            cover: t.cover,
            sub: "Недавно слушали"
          });
        }

        // 1. Interleave user's top artists with recently played artists
        const maxLen = Math.max(topList.length, recentList.length);
        for (let i = 0; i < maxLen && byId.size < 6; i++) {
          if (topList[i]) addArtist(topList[i]);
          if (byId.size < 6 && recentList[i]) addArtist(recentList[i]);
        }

        // 2. Pull current track & active player queue artists
        const curSong = CD.dz.state()?.song;
        if (byId.size < 6 && curSong?.artistId) {
          addArtist({ id: curSong.artistId, name: curSong.artist, cover: curSong.cover, sub: "Сейчас играет" });
        }
        if (byId.size < 6) {
          let qList = [];
          try {
            const rawList = CD.dz.raw()?.getTrackList?.();
            if (Array.isArray(rawList)) qList = rawList;
          } catch {}
          for (const raw of qList) {
            if (byId.size >= 6) break;
            const s = CD.dz.song(raw);
            if (s?.artistId) {
              addArtist({ id: s.artistId, name: s.artist, cover: s.cover, sub: "Из очереди" });
            }
          }
        }

        // 3. Instant local fallback: artists already rendered in Deezer's Home/Sidebar DOM (0ms, no network)
        if (byId.size < 6) {
          for (const da of this._extractDomArtists(6)) {
            if (byId.size >= 6) break;
            addArtist(da);
          }
        }

        // 4. Try user's public Deezer favorite artists / tracks in parallel
        const uid = this._findUserId();
        if (byId.size < 6 && uid) {
          const [uArtists, uTracks] = await Promise.all([
            load(`https://api.deezer.com/user/${encodeURIComponent(uid)}/artists?limit=10`),
            load(`https://api.deezer.com/user/${encodeURIComponent(uid)}/tracks?limit=20`)
          ]);
          if (!current()) return;
          const uaList = uArtists?.data || [];
          const utList = uTracks?.data || [];
          const maxU = Math.max(uaList.length, utList.length);
          for (let i = 0; i < maxU && byId.size < 6; i++) {
            const ua = uaList[i];
            if (ua?.id) {
              addArtist({
                id: ua.id,
                name: ua.name,
                pictureUrl: ua.picture_medium || ua.picture_big || "",
                sub: "Из любимых"
              });
            }
            const ut = utList[i];
            if (byId.size < 6 && ut?.artist?.id) {
              addArtist({
                id: ut.artist.id,
                name: ut.artist.name,
                cover: ut.md5_image || ut.album?.md5_image || "",
                sub: "Из любимых"
              });
            }
          }
        }

        // 5. Fill remaining slots with related artists based on user's actual taste
        if (byId.size > 0 && byId.size < 6) {
          const seeds = [...byId.values()].slice(0, 2);
          const rels = await Promise.all(
            seeds.map((seed) =>
              load(`https://api.deezer.com/artist/${encodeURIComponent(seed.id)}/related?limit=6`)
                .then((r) => ({ seed, data: r?.data || [] }))
            )
          );
          if (!current()) return;
          for (const { seed, data } of rels) {
            for (const ra of data) {
              if (byId.size >= 6) break;
              addArtist({
                id: ra.id,
                name: ra.name,
                pictureUrl: ra.picture_medium || ra.picture_big || "",
                sub: `Похож на ${seed.name}`
              });
            }
          }
        }

        // 6. Fallback when history & profile are empty: real music tracks chart (no kids audiobooks)
        if (byId.size < 6) {
          const chart = await load("https://api.deezer.com/chart/0/tracks?limit=20");
          for (const t of chart?.data || []) {
            if (byId.size >= 6) break;
            if (t?.artist?.id) {
              addArtist({
                id: t.artist.id,
                name: t.artist.name,
                pictureUrl: t.artist.picture_medium || t.artist.picture_big || "",
                cover: t.md5_image || t.album?.md5_image || "",
                sub: "Популярный микс"
              });
            }
          }
        }

        const items = [...byId.values()].slice(0, 6);
        if (!current()) return;
        if (!items.length) {
          this._artistsLoaded = !failed;
          if (failed) {
            this._scheduleArtistRetry();
          }
          wrap.innerHTML = `
            <div class="cd-flow-sec-heading">Миксы для вас</div>
            <div class="cd-flow-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
              <span class="cd-flow-muted">Включите любой трек или нажмите «Обновить», чтобы собрать миксы по вашему вкусу</span>
              <button type="button" class="cd-flow-act-btn" id="cd-flow-retry-artists">↻ Обновить</button>
            </div>
          `;
          wrap.querySelector("#cd-flow-retry-artists")?.addEventListener("click", () => {
            this._refreshLowerBlocks();
          });
          return;
        }
        this._artistsLoaded = true;

        wrap.innerHTML = `
          <div class="cd-flow-sec-heading">Миксы для вас</div>
          <div class="cd-flow-artist-grid" id="cd-flow-artist-grid"></div>
        `;
        const grid = wrap.querySelector("#cd-flow-artist-grid");

        items.forEach((a) => {
          const imgUrl = a.pictureUrl || (a.cover ? CD.dz.coverUrl(a.cover, 250) : "");
          const card = document.createElement("button");
          card.type = "button";
          card.className = "cd-flow-artist-card";
          if (card.dataset) card.dataset.artistId = String(a.id);
          card.setAttribute?.("data-artist-id", String(a.id));
          card.innerHTML = `
            <div class="cd-flow-artist-art">
              ${imgUrl ? `<img src="${CD.esc(imgUrl)}" alt="" loading="lazy">` : `<div class="cd-flow-artist-ph">${CD.esc((a.name || "?").slice(0, 1).toUpperCase())}</div>`}
              <span class="cd-flow-artist-play" aria-hidden="true">▶</span>
            </div>
            <div class="cd-flow-artist-name">${CD.esc(a.name)}</div>
            <div class="cd-flow-muted cd-flow-artist-sub">${CD.esc(a.sub)}</div>
          `;
          card.addEventListener("click", () => {
            if (!reco?.active) {
              CD.toast("Модуль Flow+ отключён");
              return;
            }
            const isSameSeed = Boolean(
              reco._flowPlusActive &&
              reco._lastKind === "seed" &&
              String(reco._lastMix?.seedArtist?.id || "") === String(a.id)
            );
            this.setMode("flow_plus");
            CD.modules.get("audio")?.attachAnalyser?.();
            if (isSameSeed && CD.dz.state()?.song?.id) {
              const st = CD.dz.state();
              this._setOptimisticPlayState?.(st?.playing ? "play" : "pause");
              CD.dz.togglePlay();
              this._syncDynamicUi?.();
              return;
            }
            this._shaken = false;
            reco.generateMix("seed", { seedArtist: { id: a.id, name: a.name } });
            this._syncDynamicUi?.();
          });
          grid.appendChild(card);
        });
        this._syncDynamicUi?.();
      } catch (err) {
        if (current()) this._scheduleArtistRetry();
        this._CD?.log?.("flow artists render error:", err);
      } finally {
        if (this._artistsBusy === job) this._artistsBusy = false;
      }
    },

    _scheduleArtistRetry() {
      this._artistsLoaded = false;
      this._retryDelay = Math.min(300000, this._retryDelay * 2 || 15000);
      this._retryAt = Date.now() + this._retryDelay;
    }
  });
