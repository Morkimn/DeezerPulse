  Object.assign(window.CleanDeezer.modules.get("flow"), {
    _historyOpen: false,
    _artistsLoaded: false,
    _artistsBusy: false,
    _retryAt: 0,
    _retryDelay: 0,

    _openLovedPage() {
      const lovedLink = document.querySelector?.('a[href*="/loved"]');
      if (lovedLink) {
        this.close();
        lovedLink.click();
        return;
      }
      const uid = this._findUserId();
      if (uid) {
        this.close();
        window.location.href = `/profile/${uid}/loved`;
      } else {
        this._CD.toast("Откройте «Любимые треки» в левом меню");
      }
    },

    _refreshLowerBlocks() {
      this._artistsLoaded = false;
      this._artistsBusy = false;
      this._lowerJob = null;
      this._retryAt = this._retryDelay = 0;
      return this._renderLowerBlocks();
    },

    async _renderLowerBlocks() {
      const page = this._pageEl;
      if (!page || !this._isOpen) return;
      if (this._lowerJob) return this._lowerJob.promise;
      const job = this._lowerJob = {};
      job.promise = this._loadLowerBlocks(page, job);
      try { await job.promise; }
      finally { if (this._lowerJob === job) this._lowerJob = null; }
    },

    async _loadLowerBlocks(page, job) {
      const CD = this._CD;
      const reco = CD.modules.get("reco");
      const summary = await reco?.getHistorySummary?.(12).catch(() => null) || {
        totalRecords: 0,
        likedCount: 0,
        lastLikedCover: "",
        recent: [],
        recentArtists: [],
        topArtists: []
      };

      if (!this._isOpen || page !== this._pageEl || this._lowerJob !== job) return;
      this._renderHistory(page, summary);
      await this._renderArtistsSection(summary);
    },

    _renderHistory(page, summary) {
      const CD = this._CD;
      const shortcutsEl = page.querySelector("#cd-flow-shortcuts");
      const drawerEl = page.querySelector("#cd-flow-history-drawer");
      if (shortcutsEl) {
        const likedCover = summary.lastLikedCover ? CD.dz.coverUrl(summary.lastLikedCover, 120) : "";
        const histCover = summary.recent[0]?.cover ? CD.dz.coverUrl(summary.recent[0].cover, 120) : "";
        const histSub = summary.recentArtists.length
          ? summary.recentArtists.join(", ")
          : "Пока нет прослушиваний в журнале";
        const likedSub = summary.likedCount > 0
          ? `Избранные треки · отмечено: ${summary.likedCount}`
          : "Ваши любимые треки Deezer";

        shortcutsEl.innerHTML = `
          <div class="cd-flow-shortcuts-grid">
            <div class="cd-flow-shortcut" id="cd-flow-sc-loved" role="button" tabindex="0">
              <div class="cd-flow-sc-icon cd-flow-sc-heart">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="#ffffff">
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                </svg>
              </div>
              <div class="cd-flow-sc-body">
                <div class="cd-flow-sc-title">Мне нравится <span class="cd-flow-sc-arrow">›</span></div>
                <div class="cd-flow-muted cd-flow-sc-sub">${CD.esc(likedSub)}</div>
              </div>
              ${likedCover ? `<img class="cd-flow-sc-thumb" src="${CD.esc(likedCover)}" alt="">` : ""}
            </div>

            <div class="cd-flow-shortcut ${this._historyOpen ? "active" : ""}" id="cd-flow-sc-history" role="button" tabindex="0">
              <div class="cd-flow-sc-icon cd-flow-sc-clock">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9"></circle>
                  <polyline points="12 7 12 12 15.5 14"></polyline>
                </svg>
              </div>
              <div class="cd-flow-sc-body">
                <div class="cd-flow-sc-title">История <span class="cd-flow-sc-arrow">${this._historyOpen ? "⌄" : "›"}</span></div>
                <div class="cd-flow-muted cd-flow-sc-sub">${CD.esc(histSub)}</div>
              </div>
              ${histCover ? `<img class="cd-flow-sc-thumb" src="${CD.esc(histCover)}" alt="">` : ""}
            </div>
          </div>
        `;

        shortcutsEl.querySelector("#cd-flow-sc-loved")?.addEventListener("click", () => this._openLovedPage());
        shortcutsEl.querySelector("#cd-flow-sc-history")?.addEventListener("click", () => {
          this._historyOpen = !this._historyOpen;
          this._renderHistory(page, summary);
        });
      }

      if (drawerEl) {
        if (this._historyOpen && summary.recent.length) {
          drawerEl.style.display = "";
          drawerEl.innerHTML = `
            <div class="cd-flow-card">
              <div class="cd-flow-card-head" style="margin-bottom:8px">
                <span>Недавно прослушанные (${summary.recent.length})</span>
                <button type="button" class="cd-flow-act-btn" id="cd-flow-hist-play-all">▶ Включить все</button>
              </div>
              <div class="cd-flow-queue-list" id="cd-flow-hist-list"></div>
            </div>
          `;
          drawerEl.querySelector("#cd-flow-hist-play-all")?.addEventListener("click", () => {
            CD.dz.play(summary.recent.map((t) => t.id), 0);
          });
          const list = drawerEl.querySelector("#cd-flow-hist-list");
          summary.recent.forEach((t, idx) => {
            const row = document.createElement("div");
            row.className = "cd-flow-q-row";
            const cover = t.cover ? CD.dz.coverUrl(t.cover, 56) : "";
            row.innerHTML = `
              <span class="cd-flow-q-num">${idx + 1}</span>
              ${cover ? `<img class="cd-flow-q-img" src="${CD.esc(cover)}" alt="">` : `<span class="cd-flow-q-img"></span>`}
              <div class="cd-flow-q-meta">
                <div class="cd-flow-q-title">${CD.esc(t.title)}</div>
                <div class="cd-flow-muted">${CD.esc(t.artist)}</div>
              </div>
              <button type="button" class="cd-flow-act-btn cd-flow-q-play">▶</button>
            `;
            row.querySelector(".cd-flow-q-play").addEventListener("click", () => {
              CD.dz.play(summary.recent.map((x) => x.id), idx);
            });
            list.appendChild(row);
          });
        } else {
          drawerEl.style.display = "none";
          drawerEl.innerHTML = "";
        }
      }
    }
  });
