  /* ---------- Flow+ Cloud Playlist Export (for Mobile Deezer Sync) ---------- */
  Object.assign(window.CleanDeezer.modules.get("reco"), {
    _playlistSaveBusy: false,

    _extractPlaylistId(res) {
      if (typeof res === "number" && Number.isFinite(res) && res > 0) return String(Math.trunc(res));
      if (typeof res === "string" && /^\d+$/.test(res.trim())) return res.trim();
      if (!res || typeof res !== "object") return "";
      for (const cand of [res.PLAYLIST_ID, res.playlist_id, res.id, res.DATA?.PLAYLIST_ID, res.DATA?.playlist_id]) {
        const clean = String(cand ?? "").trim();
        if (/^\d+$/.test(clean)) return clean;
      }
      return "";
    },

    _playlistDescription(kind, filters) {
      const kindLabels = {
        foryou: "Для тебя",
        discovery: "Открытия",
        rediscover: "Давно не слушал",
        seed: "От трека"
      };
      const parts = ["Собрано в Flow+ (DeezerPulse)"];
      if (kind && kindLabels[kind]) parts.push(kindLabels[kind]);
      if (filters && typeof filters === "object") {
        const active = ["mood", "activity", "character", "language"].filter((k) => Boolean(filters[k]));
        if (active.length) parts.push("фильтры: " + active.length);
      }
      return parts.join(" · ");
    },

    getExportedPlaylist() {
      const raw = this._CD?.getSetting("reco:exportPlaylist", null);
      if (!raw || typeof raw !== "object" || !/^\d+$/.test(String(raw.id || ""))) return null;
      return {
        id: String(raw.id),
        userId: String(raw.userId || ""),
        title: String(raw.title || "Flow+ Mix"),
        ids: Array.isArray(raw.ids) ? raw.ids : null,
        count: Number(raw.count) || 0,
        updatedAt: Number(raw.updatedAt) || 0
      };
    },

    openExportedPlaylist(playlistId = null) {
      const saved = this.getExportedPlaylist();
      const id = String(playlistId || saved?.id || "");
      if (!/^\d+$/.test(id)) return false;
      this._CD?.modules?.get("flow")?.close?.();
      if (typeof window !== "undefined" && window.location) {
        const locale = window.location.pathname?.match(/^\/([a-z]{2}(?:-[a-z]{2})?)\//i)?.[1];
        window.location.href = (locale ? `/${locale}` : "") + `/playlist/${id}`;
        return true;
      }
      return false;
    },

    async _loadPlaylistTrackIds(playlistId, token, current, allowMissing = false) {
      const ids = [], seen = new Set();
      let total = null;
      while (current()) {
        const page = await this._gwCall("playlist.getSongs", {
          PLAYLIST_ID: playlistId, start: ids.length, nb: 500
        }, token).catch(() => null);
        if (allowMissing && !ids.length && page?.playlistNotFound === true) return "missing";
        if (!Array.isArray(page?.data)) return null;
        if (page.total != null) {
          const count = Number(page.total);
          if (!Number.isSafeInteger(count) || count < 0 || (total !== null && total !== count)) return null;
          total = count;
        }
        for (const item of page.data) {
          const id = String(item?.SNG_ID || "");
          // Repeated pages and duplicate tracks cannot safely be deleted by ID.
          if (!/^\d{1,12}$/.test(id) || seen.has(id)) return null;
          seen.add(id);
          ids.push(id);
        }
        if (total !== null ? ids.length === total : page.data.length < 500 && !page.next) return ids;
        if (!page.data.length || (total !== null && ids.length > total)) return null;
      }
      return null;
    },

    async _checkPlaylistTarget(saved, uid, token, current) {
      if (saved.userId !== uid) return "conflict";
      let start = 0;
      const seen = new Set();
      while (current()) {
        const page = await this._gwCall("deezer.pageProfile", {
          user_id: uid, tab: "playlists", start, nb: 100
        }, token).catch(() => null);
        const list = page?.TAB?.playlists;
        if (!Array.isArray(list?.data)) return "unavailable";
        for (const item of list.data) {
          const id = String(item?.PLAYLIST_ID || "");
          if (!id || seen.has(id)) return "unavailable";
          seen.add(id);
          if (id !== saved.id) continue;
          const owner = String(item.PARENT_USER_ID || item.USER_ID || "");
          const status = String(item.STATUS ?? item.PLAYLIST_STATUS ?? "");
          return owner === uid && status === "1" && item.TITLE === saved.title ? "owned" : "conflict";
        }
        start += list.data.length;
        if (list.total != null && Number(list.total) === start && !list.next) return "missing";
        if (!list.data.length || (list.total == null && !list.next && list.data.length < 100)) break;
      }
      return "unavailable";
    },

    async _writePlaylistOrder(id, before, target, token, current, checkpoint) {
      // Append new songs first. Keep the longest prefix already in the right order.
      const have = new Set(before);
      const missing = target.filter(song => !have.has(song));
      let state = before.slice();
      const write = async (method, songs) => {
        for (let i = 0; i < songs.length; i += 50) {
          if (!current()) return false;
          const chunk = songs.slice(i, i + 50);
          const adding = method === "playlist.addSongs";
          if (!adding) {
            const actual = await this._loadPlaylistTrackIds(id, token, current);
            if (!current() || !actual || actual.length !== state.length || !actual.every((song, i) => song === state[i])) return false;
          }
          const next = adding ? state.concat(chunk) : state.filter(song => !chunk.includes(song));
          checkpoint(state, next);
          const body = { PLAYLIST_ID: id, songs: chunk.map(song => [song, 0]) };
          if (adding) body.offset = -1;
          const result = await this._gwCall(method, body, token).catch(() => null);
          if (!result || !current()) return false;
          state = next;
        }
        return true;
      };
      if (!await write("playlist.addSongs", missing)) return false;
      let keep = 0;
      const remove = [];
      for (const song of state) {
        if (song === target[keep]) keep++;
        else remove.push(song);
      }
      if (!await write("playlist.deleteSongs", remove)) return false;
      return write("playlist.addSongs", target.slice(keep));
    },

    _collectValidTrackIds(sourceTracks) {
      const ids = [];
      const seen = new Set();
      for (const t of sourceTracks || []) {
        const id = String(typeof t === "object" ? (t?.id || t?.SNG_ID || "") : (t || ""));
        if (/^\d{1,12}$/.test(id) && !seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
      return ids;
    },

    async saveMixToPlaylist({ tracks = null, title = null, createNew = false, generateIfEmpty = false, silent = false, automatic = false } = {}) {
      const CD = this._CD;
      if (!this.active || !CD) return { ok: false, reason: "inactive" };
      if (this._playlistSaveBusy) {
        if (automatic) this._pendingAutoExport = tracks;
        if (!silent) CD.toast("Плейлист уже сохраняется…");
        return { ok: false, reason: "busy" };
      }

      const sourceTracks = Array.isArray(tracks) ? tracks : (this._lastMix?.tracks || []);
      let ids = this._collectValidTrackIds(sourceTracks);
      if (!ids.length && !(generateIfEmpty && !Array.isArray(tracks) && typeof this.generateMix === "function")) {
        if (!silent) CD.toast("Сначала запустите Flow+, чтобы собрать очередь треков");
        return { ok: false, reason: "empty" };
      }
      if (typeof this._gwCall !== "function") {
        if (!silent) CD.toast("Синхронизация с Deezer недоступна");
        return { ok: false, reason: "gateway_unavailable" };
      }

      const run = this._run;
      const current = () => this.active && this._run === run;
      this._playlistSaveBusy = true;
      CD.emit("reco:playlist-saving", true);
      CD.renderPanel();

      try {
        if (!ids.length && generateIfEmpty && typeof this.generateMix === "function") {
          if (!silent) CD.toast("Собираем микс Flow+ для плейлиста…");
          const generated = await this.generateMix(this._lastKind || "foryou", { autoPlay: false, silent: true }).catch(() => []);
          if (!current()) return { ok: false, reason: "cancelled" };
          ids = this._collectValidTrackIds(generated?.length ? generated : (this._lastMix?.tracks || []));
          if (!ids.length) {
            if (!silent) CD.toast("Не удалось собрать треки — включите любой трек или выберите настроение в «Настроить»");
            return { ok: false, reason: "empty" };
          }
        }

        const userData = await this._gwCall("deezer.getUserData", {}, "null").catch(() => null);
        if (!current()) return { ok: false, reason: "cancelled" };
        const uid = String(userData?.USER?.USER_ID || "");
        const token = String(userData?.checkForm || "");
        if (!/^\d+$/.test(uid) || !token) {
          if (!silent) CD.toast("Не удалось получить сессию Deezer — проверьте авторизацию");
          return { ok: false, reason: "no_session" };
        }
        this._gwUserId = uid;
        this._gwToken = token;

        const baseTitle = String(title || CD.getSetting("reco:exportPlaylistTitle", "Flow+ Mix") || "Flow+ Mix").trim() || "Flow+ Mix";
        let playlistTitle = createNew
          ? `${baseTitle} (${new Date().toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })})`
          : baseTitle;
        const description = this._playlistDescription(this._lastMix?.kind || this._lastKind, this._lastMix?.filters);

        const saved = createNew ? null : this.getExportedPlaylist();
        const key = "reco:exportPlaylist";
        const pendingKey = "reco:pendingPlaylist:" + uid;
        const pending = createNew ? null : CD.getSetting(pendingKey, null);
        const same = (a, b) => Array.isArray(a) && Array.isArray(b) &&
          a.length === b.length && a.every((song, i) => song === b[i]);
        const fail = (reason, message, warn = false) => {
          if (current() && (!silent || warn)) CD.toast(message, 5000);
          return { ok: false, reason };
        };
        const conflict = () => fail("conflict", "Плейлист изменён или не удалось подтвердить его приватность. Shift+клик сохранит отдельную копию.");
        const unavailable = () => fail("unavailable", "Не удалось проверить плейлист Deezer. Попробуйте позже.");
        const remember = value => {
          CD.setSetting(pendingKey, value);
          return JSON.stringify(CD.getSetting(pendingKey, null)) === JSON.stringify(value);
        };
        let playlistId = "";
        let before = [];
        let created = false;
        let unchanged = false;
        let target = saved;
        if (saved && saved.userId !== uid) return conflict();

        if (pending?.creating) {
          if (!pending.id) {
            if (automatic || silent || !window.confirm?.("Deezer не подтвердил создание плейлиста. Проверьте свои плейлисты. Создать новый, даже если прошлый запрос уже прошёл?")) {
              return fail("create_unknown", "Создание не подтверждено. Проверьте плейлисты в Deezer.");
            }
            target = null;
          } else {
            target = pending;
            created = true;
          }
        }
        if (target) {
          const status = await this._checkPlaylistTarget(target, uid, token, current);
          if (!current()) return { ok: false, reason: "cancelled" };
          if (status === "unavailable") return unavailable();
          if (status === "conflict") return conflict();
          if (status === "missing") {
            // A missing profile entry alone can also mean a stale profile page.
            if (pending || await this._loadPlaylistTrackIds(target.id, token, current, true) !== "missing") return unavailable();
          } else {
            playlistId = target.id;
            playlistTitle = target.title;
            before = await this._loadPlaylistTrackIds(playlistId, token, current);
            if (!current()) return { ok: false, reason: "cancelled" };
            if (!before) return unavailable();
            const knownPartial = pending?.id === playlistId &&
              (same(before, pending.before) || same(before, pending.after));
            if (!knownPartial && !same(before, target.ids) && !same(before, ids)) return conflict();
            unchanged = same(before, ids);
          }
        }

        if (!current()) return { ok: false, reason: "cancelled" };
        if (!playlistId) {
          const first = ids.slice(0, 50);
          const intent = { creating: true, title: playlistTitle, userId: uid, ids: first };
          if (!createNew && !remember(intent)) return fail("storage", "Не удалось сохранить данные экспорта.");
          const result = await this._gwCall("playlist.create", {
            title: playlistTitle, status: 1, description, songs: first.map(song => [song, 0])
          }, token).catch(() => null);
          playlistId = this._extractPlaylistId(result);
          if (!playlistId) return fail("create_unknown", "Deezer не подтвердил создание. Проверьте свои плейлисты.", true);
          if (!current()) return { ok: false, reason: "cancelled" };
          created = true;
          if (!createNew && !remember({ ...intent, id: playlistId })) return fail("storage", "Плейлист создан, но привязку сохранить не удалось.", true);
          before = await this._loadPlaylistTrackIds(playlistId, token, current);
          if (!same(before, first)) return fail("unverified", "Плейлист создан, но состав не подтверждён.", true);
        }

        if (!same(before, ids)) {
          const checkpoint = (from, to) => {
            if (createNew) return;
            const entry = { id: playlistId, userId: uid, title: playlistTitle, creating: created, before: from, after: to };
            if (!remember(entry)) throw Error("Could not save playlist recovery state");
          };
          const write = async (from, to) => {
            await this._writePlaylistOrder(playlistId, from, to, token, current, checkpoint);
            return this._loadPlaylistTrackIds(playlistId, token, current);
          };
          const actual = await write(before, ids);
          if (!current()) return { ok: false, reason: "cancelled" };
          if (!same(actual, ids)) {
            const step = CD.getSetting(pendingKey, null);
            const known = step?.id === playlistId && (same(actual, step.before) || same(actual, step.after));
            // Never undo a concurrent edit from another device.
            if (!created && known && (same(actual, before) || same(await write(actual, before), before))) {
              if (current() && !pending) remember(null);
              return fail("write_failed", "Обновление не удалось. Прежний состав плейлиста сохранён.", true);
            }
            return fail("unverified", "Не удалось проверить запись. Плейлист может быть обновлён частично.", true);
          }
        }
        if (!current()) return { ok: false, reason: "cancelled" };

        const meta = {
          id: playlistId,
          userId: uid,
          title: playlistTitle,
          count: ids.length,
          updatedAt: Date.now()
        };
        if (!createNew) {
          CD.setSetting(key, { ...meta, ids });
          const stored = this.getExportedPlaylist();
          if (stored?.id !== playlistId || !same(stored.ids, ids)) {
            return fail("storage", "Не удалось сохранить привязку плейлиста.", true);
          }
          remember(null);
        }
        CD.emit("reco:playlist-saved", { ...meta, created, unchanged, createNew });

        if (!silent) {
          if (created) {
            CD.toast(`Создан приватный плейлист «${playlistTitle}» (${ids.length} треков) — уже доступен на телефоне`, 3600);
          } else if (unchanged) {
            CD.toast(`Плейлист «${playlistTitle}» уже актуален (${ids.length} треков)`);
          } else {
            CD.toast(`Плейлист «${playlistTitle}» обновлён (${ids.length} треков) — доступен на телефоне`, 3600);
          }
        }
        return { ok: true, id: playlistId, title: playlistTitle, count: ids.length, created, unchanged };
      } catch (err) {
        if (current()) {
          CD.log("reco saveMixToPlaylist error:", err);
          if (!silent) CD.toast("Ошибка сохранения плейлиста Flow+");
        }
        return { ok: false, reason: "error" };
      } finally {
        if (this._run === run) {
          this._playlistSaveBusy = false;
          const next = this._pendingAutoExport;
          this._pendingAutoExport = null;
          CD.emit("reco:playlist-saving", false);
          CD.renderPanel();
          if (next && this.active && CD.getSetting("reco:autoExportPlaylist", false) === true) {
            this.saveMixToPlaylist({ tracks: next, silent: true, automatic: true }).catch(err => CD.log("Flow+ export:", err));
          }
        }
      }
    }
  });
