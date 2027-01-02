  /* ---------- Bidirectional Native Exclusions & Flow <-> Flow+ Sync ---------- */
  Object.assign(window.CleanDeezer.modules.get("reco"), {
    _origFetch: null,
    _onNativeMenuClick: null,
    _exclusionsDomOff: null,
    _gwToken: "",
    _gwUserId: "",
    _recentDislikeKeys: null,
    _exclusionWrites: new Map(),

    _recordSyncDiag(patch) {
      this._syncDiag = {
        lastSyncAt: 0,
        historyAdded: 0,
        exclusionsAdded: 0,
        lastPushAt: 0,
        lastPushOk: null,
        lastPushKind: "",
        lastError: "",
        ...(this._syncDiag || {}),
        ...(patch || {})
      };
      return this._syncDiag;
    },

    _isDuplicateDislike(key, windowMs = 4000) {
      if (!key) return false;
      if (!this._recentDislikeKeys) this._recentDislikeKeys = new Map();
      const now = Date.now();
      for (const [k, at] of this._recentDislikeKeys) {
        if (now - at > windowMs) this._recentDislikeKeys.delete(k);
      }
      const prev = this._recentDislikeKeys.get(key);
      if (prev && now - prev < windowMs) return true;
      this._recentDislikeKeys.set(key, now);
      return false;
    },

    _parseGwBanRequest(url, rawBody) {
      const mMatch = String(url || "").match(/[?&]method=([^&]+)/i);
      const method = mMatch ? decodeURIComponent(mMatch[1]) : "";
      if (!method || !/(?:ban|exclu|dislike|not_interested|hate)/i.test(method)) return null;
      if (/(?:get|list)/i.test(method)) return null;

      let body = null;
      try { body = rawBody ? JSON.parse(rawBody) : null; } catch {}
      if (!body || typeof body !== "object") return null;

      // Only replay single-item removals with a known, complete request shape.
      if (/(?:remove|delete|unban|undislike)/i.test(method)) {
        if (!/^(?:song|track|artist|user)\.(?:unban|undislike|remove|delete)(?:song|track|artist|exclusion|dislike|ban)?$/i.test(method)) return null;
        const keys = Object.keys(body);
        const type = body.type;
        const key = keys.find(k => /^(?:SNG_ID|song_id|track_id|ART_ID|artist_id|id)$/i.test(k));
        if (!key || !/^\d+$/.test(String(body[key])) || keys.some(k => k !== key && k !== "type")) return null;
        if (type !== undefined && !["artist", "song", "track"].includes(type)) return null;
        const artist = /art/i.test(key) || type === "artist" || /artist/i.test(method);
        const track = /sng|song|track/i.test(key) || type === "song" || type === "track" || /song|track/i.test(method);
        if (artist === track) return null;
        return { remove: true, kind: artist ? "artist" : "track", id: String(body[key]), method, key, type };
      }

      const songId = String(body.SNG_ID || body.sng_id || body.song_id || body.track_id || "");
      const artistId = String(body.ART_ID || body.art_id || body.artist_id || "");
      if (/^\d+$/.test(songId)) {
        const key = Object.keys(body).find((k) => String(body[k]) === songId) || "SNG_ID";
        return { kind: "track", id: songId, method, key };
      }
      if (/^\d+$/.test(artistId)) {
        const key = Object.keys(body).find((k) => String(body[k]) === artistId) || "ART_ID";
        return { kind: "artist", id: artistId, method, key };
      }
      return null;
    },

    _installExclusionsHooks() {
      const CD = this._CD;
      if (!CD) return;

      // 1. Passive fetch observer for Deezer's own gw-light.php / GraphQL calls (never intercepts our own _gwCall)
      if (!this._origFetch && typeof window !== "undefined" && typeof window.fetch === "function") {
        const origFetch = window.fetch;
        const self = this;
        this._origFetch = origFetch;
        window.fetch = function cdObservedFetch(input, init) {
          if (self._ownGwDepth > 0) {
            return origFetch.apply(this, arguments);
          }

          let reqUrl = "";
          let reqBody = "";
          try {
            reqUrl = typeof input === "string" ? input : String(input?.url || "");
            if (typeof init?.body === "string") reqBody = init.body;
          } catch {}

          const isGw = /deezer\.com\/ajax\/gw-light\.php/i.test(reqUrl);
          const isPipe = /^https:\/\/pipe\.deezer\.com\/api(?:[?#]|$)/i.test(reqUrl);
          let pendingBan = null;

          if (isGw) {
            const tokMatch = reqUrl.match(/[?&]api_token=([^&]+)/i);
            if (tokMatch && tokMatch[1] && tokMatch[1] !== "null") {
              self._gwToken = decodeURIComponent(tokMatch[1]);
            }
            try { pendingBan = self._parseGwBanRequest(reqUrl, reqBody); } catch {}
          }

          const promise = origFetch.apply(this, arguments);
          if ((isGw || isPipe) && promise && typeof promise.then === "function") {
            promise.then((res) => {
              if (!res || !res.ok || typeof res.clone !== "function") return;
              const shouldInspect = Boolean(pendingBan) || (isPipe
                ? /exclu|ban|dislike/i.test(reqBody) && !reqBody.includes("FlowPlusExclusions")
                : /method=(deezer\.getUserData|deezer\.pageProfile|[^&]*(?:exclu|ban|dislike))/i.test(reqUrl));
              if (!shouldInspect) return;
              res.clone().json().then((json) => {
                if (!self.active) return;
                if (self._hasGwError(json)) return;
                if (isPipe) {
                  self._observeRecommendationData(json.data);
                  return;
                }
                if (pendingBan) {
                  if (!self._isGwConfirmed(json.results)) return;
                  self._applyConfirmedNativeBan(pendingBan);
                }
                self._observeResponsePayload(reqUrl, json);
              }).catch(() => {});
            }).catch(() => {});
          }
          return promise;
        };
      }

      // 2. Passive DOM click listener ONLY for Deezer's player Flow dislike popover
      // (track-list context menus for arbitrary rows are handled via confirmed network interception)
      if (!this._onNativeMenuClick && typeof document !== "undefined" && typeof document.addEventListener === "function") {
        this._onNativeMenuClick = (e) => {
          if (!this.active) return;
          const target = e.target?.closest?.('button, a, [role="menuitem"]');
          if (!target || target.closest?.("#cd-dislike-menu, #cd-panel-backdrop")) return;
          const txt = `${target.textContent || ""} ${target.getAttribute?.("aria-label") || ""}`.trim();
          if (!txt || txt.length > 120) return;

          const isTrackBan = /не предлагать этот трек|не рекомендовать этот трек|don['’]t recommend this track|do not recommend this track/i.test(txt);
          const isArtistBan = /не предлагать этого исполнителя|не рекомендовать этого исполнителя|don['’]t recommend this artist|do not recommend this artist/i.test(txt);
          if (!isTrackBan && !isArtistBan) return;

          // Verify this menu belongs to the player's Flow popover, not a different track's row menu
          const popover = target.closest?.('[data-popper-placement], [role="menu"], [role="dialog"], [class*="popover" i], #page_player');
          const popText = String(popover?.textContent || "");
          const isPlayerFlowPopover = Boolean(target.closest?.("#page_player")) ||
            /недовольны своим flow|not satisfied|хочу больше любимых|more favou?rite|изменить стиль|change style/i.test(popText);
          if (!isPlayerFlowPopover) return;

          const cur = this._CD?.dz?.state?.()?.song;
          if (!cur?.id) return;

          if (isTrackBan) {
            this.dislikeTrack(cur, { fromNative: true, skip: false, silent: true });
          } else if (isArtistBan) {
            this.dislikeArtist(cur, { fromNative: true, skip: false, silent: true });
          }
        };
        document.addEventListener("click", this._onNativeMenuClick, true);
      }

      // 3. Scrape native Exclusions page when user visits it
      if (!this._exclusionsDomOff) {
        this._exclusionsDomOff = CD.on("dom:layout", () => this._scrapeExclusionsPage());
      }
    },

    _uninstallExclusionsHooks() {
      if (this._origFetch && typeof window !== "undefined") {
        window.fetch = this._origFetch;
        this._origFetch = null;
      }
      if (this._onNativeMenuClick && typeof document !== "undefined") {
        document.removeEventListener?.("click", this._onNativeMenuClick, true);
        this._onNativeMenuClick = null;
      }
      this._exclusionsDomOff?.();
      this._exclusionsDomOff = null;
    },

    _applyConfirmedNativeBan(ban) {
      if (!this.active || !ban?.id) return;
      const CD = this._CD;
      if (ban.remove) {
        const { method, key, type, kind, id } = ban;
        CD.setSetting("reco:learnedGwUnban", {
          ...CD.getSetting("reco:learnedGwUnban", {}), [kind]: { method, key, type }
        });
        if (kind === "artist") this._unblockArtist(id, true);
        else this._undoBlock(id, true);
        this._finalizeConfirmedUnblock(kind, id).catch(() => {});
        return;
      }
      const learned = { ...(CD.getSetting("reco:learnedGwBan", {}) || {}) };
      if (ban.kind === "track") {
        learned.track = { method: ban.method, key: ban.key };
        CD.setSetting("reco:learnedGwBan", learned);
        const cur = CD.dz.state()?.song;
        const song = cur?.id === ban.id ? cur : { id: ban.id, title: `Трек #${ban.id}`, artistId: "", artist: "" };
        this.dislikeTrack(song, { fromNative: true, skip: false, silent: true });
      } else if (ban.kind === "artist") {
        learned.artist = { method: ban.method, key: ban.key };
        CD.setSetting("reco:learnedGwBan", learned);
        const cur = CD.dz.state()?.song;
        const song = cur?.artistId === ban.id ? cur : { id: "", artistId: ban.id, artist: `Артист #${ban.id}` };
        this.dislikeArtist(song, { fromNative: true, skip: false, silent: true });
      }
    },

    _observeOutgoingRequest(url, rawBody, isGw, confirmed = true) {
      if (!this.active || !isGw) return;
      const tokMatch = String(url || "").match(/[?&]api_token=([^&]+)/i);
      if (tokMatch && tokMatch[1] && tokMatch[1] !== "null") {
        this._gwToken = decodeURIComponent(tokMatch[1]);
      }
      if (!confirmed) return;
      const ban = this._parseGwBanRequest(url, rawBody);
      if (ban) this._applyConfirmedNativeBan(ban);
    },

    _observeResponsePayload(url, json) {
      if (!json || typeof json !== "object") return;
      const results = json.results || json.data || json;
      if (results?.USER?.USER_ID && /^\d+$/.test(String(results.USER.USER_ID))) {
        this._gwUserId = String(results.USER.USER_ID);
      }
      if (results?.checkForm) this._gwToken = String(results.checkForm);

      const imported = this._extractExclusionsFromPayload(results);
      if (imported.tracks.length || imported.artists.length) {
        this._mergeNativeExclusions(imported.tracks, imported.artists);
      }
    },

    _extractExclusionsFromPayload(payload) {
      const tracks = [];
      const artists = [];
      if (!payload || typeof payload !== "object") return { tracks, artists };

      const collectList = (arr, hint) => {
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
          if (typeof item === "string" || typeof item === "number") {
            const id = String(item);
            if (!/^\d+$/.test(id)) continue;
            if (hint === "artist") artists.push({ id, name: "" });
            else if (hint === "track") tracks.push(id);
            continue;
          }
          if (!item || typeof item !== "object") continue;
          const sngId = String(item.SNG_ID || item.sng_id || (hint === "track" ? item.id : "") || "");
          const artId = String(item.ART_ID || item.art_id || (hint === "artist" ? item.id : "") || "");
          const artName = String(item.ART_NAME || item.art_name || item.name || "");
          if (/^\d+$/.test(sngId) && hint !== "artist") {
            tracks.push(sngId);
          } else if (/^\d+$/.test(artId)) {
            artists.push({ id: artId, name: artName });
          }
        }
      };

      const scan = (node, depth = 0) => {
        if (!node || typeof node !== "object" || depth > 5) return;
        for (const [key, val] of Object.entries(node)) {
          const lk = key.toLowerCase();
          if (Array.isArray(val)) {
            if (/ban.*song|ban.*track|exclu.*song|exclu.*track|dislik.*track/i.test(lk)) {
              collectList(val, "track");
            } else if (/ban.*art|exclu.*art|dislik.*art/i.test(lk)) {
              collectList(val, "artist");
            } else if (lk === "data" && (node.EXCLUSION || node.exclusions || node.BANNED)) {
              collectList(val, "");
            }
          } else if (val && typeof val === "object") {
            if (/exclu|ban|dislik/i.test(lk)) {
              if (Array.isArray(val.data)) {
                const hint = /art/i.test(lk) ? "artist" : (/song|track/i.test(lk) ? "track" : "");
                collectList(val.data, hint);
              }
              if (Array.isArray(val.tracks?.data || val.tracks)) collectList(val.tracks?.data || val.tracks, "track");
              if (Array.isArray(val.songs?.data || val.songs)) collectList(val.songs?.data || val.songs, "track");
              if (Array.isArray(val.artists?.data || val.artists)) collectList(val.artists?.data || val.artists, "artist");
              scan(val, depth + 1);
            } else if (lk === "tab" || lk === "user" || lk === "user_options") {
              scan(val, depth + 1);
            }
          }
        }
      };

      scan(payload, 0);
      return { tracks, artists };
    },

    _mergeNativeExclusions(trackIds = [], artistEntries = []) {
      const CD = this._CD;
      if (!CD) return 0;
      let added = 0;

      if (trackIds.length) {
        const curTracks = new Set((CD.getSetting("reco:blockedTracks", []) || []).map(String));
        const restored = new Set((CD.getSetting("reco:unblockedTracks", []) || []).map(String));
        const before = curTracks.size;
        for (const id of trackIds) {
          const clean = String(id || "");
          if (/^\d+$/.test(clean) && !restored.has(clean)) curTracks.add(clean);
        }
        if (curTracks.size > before) {
          added += curTracks.size - before;
          CD.setSetting("reco:blockedTracks", [...curTracks]);
        }
      }

      if (artistEntries.length) {
        const curArtists = new Set((CD.getSetting("reco:blockedArtists", []) || []).map(String));
        const names = { ...(CD.getSetting("reco:blockedArtistNames", {}) || {}) };
        const restored = new Set((CD.getSetting("reco:unblockedArtists", []) || []).map(String));
        const before = curArtists.size;
        let namesChanged = false;
        for (const entry of artistEntries) {
          const id = String(typeof entry === "object" ? entry?.id : entry || "");
          const name = typeof entry === "object" ? String(entry?.name || "") : "";
          if (!/^\d+$/.test(id) || restored.has(id)) continue;
          curArtists.add(id);
          if (name && !names[id]) {
            names[id] = name;
            namesChanged = true;
          }
        }
        if (curArtists.size > before) {
          added += curArtists.size - before;
          CD.setSetting("reco:blockedArtists", [...curArtists]);
        }
        if (namesChanged) CD.setSetting("reco:blockedArtistNames", names);
      }

      if (added > 0) {
        CD.emit("reco:exclusions-synced", { added });
        CD.renderPanel();
      }
      return added;
    },

    // Use Deezer's mounted Apollo provider so the client owns authentication and refresh.
    _recommendationClient() {
      for (const selector of ["#page_player", "#topbar-search", "main", '[role="main"]', "a[href]"]) {
        const el = document.querySelector?.(selector);
        if (!el) continue;
        const key = Object.keys(el).find(k => k.startsWith("__reactFiber$"));
        for (let fiber = key && el[key]; fiber; fiber = fiber.return) {
          const props = fiber.memoizedProps;
          const client = props?.client || props?.value?.client;
          if (typeof client?.query === "function" && typeof client.mutate === "function" && client.cache) return client;
        }
      }
      return null;
    },

    // Apollo takes a GraphQL DocumentNode. Build the two small selections without a parser.
    _recommendationDocument(kind, { remove, id, cursor } = {}) {
      const name = value => ({ kind: "Name", value });
      const selection = selections => ({ kind: "SelectionSet", selections });
      const field = (value, children, args = {}) => ({
        kind: "Field", name: name(value),
        arguments: Object.entries(args).map(([key, val]) => ({
          kind: "Argument", name: name(key),
          value: { kind: typeof val === "number" ? "IntValue" : "StringValue", value: String(val) }
        })),
        ...(children ? { selectionSet: selection(children) } : {})
      });
      const entity = kind === "artist" ? "Artist" : "Track";
      const info = [field("id"), field("isBannedFromRecommendation")];
      let operationName, root;
      if (id) {
        operationName = (remove ? "Unban" : "Ban") + entity + "FromRecommendation";
        const action = operationName[0].toLowerCase() + operationName.slice(1);
        root = field(action, [field(kind, info)], { [kind + "Id"]: id });
      } else {
        operationName = entity + "ExclusionsTab";
        if (kind === "artist") info.push(field("name"));
        const items = field(kind + "s", [
          field("edges", [field("node", info)]),
          field("pageInfo", [field("hasNextPage"), field("endCursor")])
        ], { first: 50, ...(cursor ? { after: cursor } : {}) });
        root = field("me", [field("id"), field("bannedFromRecommendation", [items])]);
      }
      return { kind: "Document", definitions: [{
        kind: "OperationDefinition", operation: id ? "mutation" : "query",
        name: name("FlowPlusExclusions" + operationName), variableDefinitions: [], selectionSet: selection([root])
      }] };
    },

    _observeRecommendationData(data) {
      for (const kind of ["track", "artist"]) {
        const list = data?.me?.bannedFromRecommendation?.[kind + "s"];
        if (list?.edges) this._importRecommendationEdges(kind, list.edges);
        for (const remove of [false, true]) {
          const action = (remove ? "unban" : "ban") + (kind === "track" ? "Track" : "Artist") + "FromRecommendation";
          const item = data?.[action]?.[kind];
          const id = String(item?.id || "");
          if (!/^\d+$/.test(id) || item.isBannedFromRecommendation !== !remove || this._exclusionWrites.has(kind + ":" + id)) continue;
          if (remove) {
            if (kind === "track") this._undoBlock(id, true);
            else this._unblockArtist(id, true);
            this._finalizeConfirmedUnblock(kind, id).catch(() => {});
          } else {
            const options = { fromNative: true, skip: false, silent: true };
            const song = this._CD.dz.state()?.song;
            if (kind === "track") this.dislikeTrack(song?.id === id ? song : { id }, options);
            else this.dislikeArtist(song?.artistId === id ? song : { artistId: id }, options);
          }
        }
      }
    },

    _importRecommendationEdges(kind, edges) {
      const nodes = edges.map(edge => edge?.node).filter(node => node?.isBannedFromRecommendation === true);
      return kind === "artist" ? this._mergeNativeExclusions([], nodes)
        : this._mergeNativeExclusions(nodes.map(node => node.id), []);
    },

    async _readRecommendationList(client, kind, current) {
      const seen = new Set();
      let cursor, added = 0;
      while (current()) {
        const result = await client.query({
          query: this._recommendationDocument(kind, { cursor }), fetchPolicy: "no-cache"
        });
        const page = result?.data?.me?.bannedFromRecommendation?.[kind + "s"];
        if (!current()) return 0;
        if (this._hasGwError(result) || !Array.isArray(page?.edges) || !page.pageInfo) throw Error("missing_exclusions");
        added += this._importRecommendationEdges(kind, page.edges);
        if (!page.pageInfo.hasNextPage) return added;
        cursor = page.pageInfo.endCursor;
        if (!cursor || seen.has(cursor)) throw Error("invalid_exclusions_cursor");
        seen.add(cursor);
      }
      return added;
    },

    _scrapeExclusionsPage() {
      if (typeof location === "undefined") return 0;
      const route = location.hash?.startsWith("#/") ? location.hash.slice(1) : location.pathname;
      const match = route?.match(/\/exclusions(?:\/(tracks|artists))?\/?(?:[?#]|$)/i);
      if (!match) return 0;
      const tab = match[1]?.toLowerCase();
      const root = document.querySelector?.("#page_content, main, [role='main']") || document.body;
      if (!root) return 0;
      const tracks = [];
      const artists = [];

      // Group links by row so a track row (which also links to its artist) NEVER bans the artist
      const rows = [...(root.querySelectorAll?.('tr, li, [role="row"], [data-testid*="row" i], [data-testid*="item" i]') || [])];
      if (rows.length) {
        const trackRows = new Set();
        for (const row of rows) {
          // A nested artist item can match the row selector inside a track row.
          let parent = row.parentElement;
          while (parent && !trackRows.has(parent)) parent = parent.parentElement;
          if (parent) continue;
          const links = [...(row.querySelectorAll?.("a[href]") || [])];
          if (!links.length) continue;
          const rowTracks = [];
          const rowArtists = [];
          for (const a of links) {
            const href = a.getAttribute("href") || "";
            const tm = href.match(/\/track\/(\d+)/);
            if (tm) { rowTracks.push(tm[1]); continue; }
            const am = href.match(/\/artist\/(\d+)/);
            if (am) rowArtists.push({ id: am[1], name: (a.textContent || "").trim() });
          }
          if (rowTracks.length) {
            trackRows.add(row);
            tracks.push(...rowTracks);
          } else if (rowArtists.length === 1) {
            artists.push(rowArtists[0]);
          }
        }
      } else {
        // Fallback when no row elements exist: only import unambiguous single-kind lists
        const foundTracks = [];
        const foundArtists = [];
        for (const a of root.querySelectorAll?.("a[href]") || []) {
          const href = a.getAttribute("href") || "";
          const tm = href.match(/\/track\/(\d+)/);
          if (tm) { foundTracks.push(tm[1]); continue; }
          const am = href.match(/\/artist\/(\d+)/);
          if (am) foundArtists.push({ id: am[1], name: (a.textContent || "").trim() });
        }
        if (foundTracks.length) tracks.push(...foundTracks);
        else artists.push(...foundArtists);
      }

      return this._mergeNativeExclusions(tab === "artists" ? [] : tracks, tab === "tracks" ? [] : artists);
    },

    async syncNativeExclusions(uid, token, userData = null, current = () => true) {
      const client = this._recommendationClient();
      if (client) {
        const counts = await Promise.all(["track", "artist"].map(kind => this._readRecommendationList(client, kind, current)));
        return counts[0] + counts[1];
      }
      let added = 0;
      if (userData) {
        const fromUser = this._extractExclusionsFromPayload(userData);
        added += this._mergeNativeExclusions(fromUser.tracks, fromUser.artists);
      }
      if (!uid || !token || typeof this._gwCall !== "function") return added;

      const queries = [
        this._gwCall("deezer.pageProfile", { user_id: uid, tab: "exclusions", nb: 200 }, token).catch(() => null),
        this._gwCall("user.getExclude", {}, token).catch(() => null)
      ];
      const results = await Promise.all(queries);
      if (!current()) return 0;
      if (!results.some(res => res && typeof res === "object" && /exclu|banned|dislik/i.test(
        Object.keys(res).concat(Object.keys(res.TAB || {})).join(" ")
      ))) {
        throw new Error("exclusions_unavailable");
      }
      for (const res of results) {
        if (!res) continue;
        const extracted = this._extractExclusionsFromPayload(res);
        added += this._mergeNativeExclusions(extracted.tracks, extracted.artists);
      }
      return added;
    },

    _isGwConfirmed(res) {
      if (res === true || res === 1) return true;
      if (!res || typeof res !== "object" || this._hasGwError(res)) return false;
      const flags = [res.success, res.ok].filter(value => value !== undefined);
      return flags.length > 0 && flags.every(value => value === true || value === 1);
    },

    pushNativeExclusion(kind, song, triggerNative = null, remove = false) {
      const id = String(kind === "track" ? song?.id : song?.artistId);
      if (!["track", "artist"].includes(kind) || !/^\d+$/.test(id)) {
        return Promise.resolve({ ok: false, via: "none" });
      }
      const key = kind + ":" + id;
      const previous = this._exclusionWrites.get(key);
      const run = () => this._writeNativeExclusion(kind, id, triggerNative, remove);
      const job = previous ? previous.then(run, run) : run();
      this._exclusionWrites.set(key, job);
      const cleanup = () => {
        if (this._exclusionWrites.get(key) === job) this._exclusionWrites.delete(key);
      };
      job.then(cleanup, cleanup);
      return job;
    },

    async _finalizeConfirmedUnblock(kind, id) {
      const CD = this._CD;
      if (!CD || !/^\d+$/.test(String(id || ""))) return false;
      const cleanId = String(id);
      const cleaned = await RecoStore.removeWhere((row) =>
        row?.outcome === "dislike" &&
        (kind === "track" ? String(row.trackId) === cleanId : String(row.artistId) === cleanId)
      ).catch(() => false);
      if (!cleaned) return false;
      const key = kind === "artist" ? "reco:unblockedArtists" : "reco:unblockedTracks";
      const list = (CD.getSetting(key, []) || []).map(String);
      if (list.includes(cleanId)) {
        CD.setSetting(key, list.filter((x) => x !== cleanId));
      }
      return true;
    },

    async _syncUnblock(kind, id) {
      const CD = this._CD;
      CD.toast("Блокировка снята в Flow+. Отправляем отмену в Deezer…");
      const song = kind === "track" ? { id } : { artistId: id };
      const result = await this.pushNativeExclusion(kind, song, null, true);
      if (result.ok) {
        await this._finalizeConfirmedUnblock(kind, id);
      }
      if (this.active && !this._exclusionWrites.has(kind + ":" + id)) {
        CD.toast(result.ok ? "Deezer подтвердил снятие блокировки." :
          "Блокировка снята в Flow+. Deezer не подтвердил отмену. Проверь исключения в аккаунте.");
        CD.renderPanel();
      }
      return result;
    },

    async _writeNativeExclusion(kind, id, triggerNative, remove) {
      const CD = this._CD;
      if (!CD) return { ok: false, via: "none" };

      let triggeredUi = false;
      if (!this._flowPlusActive && typeof triggerNative === "function") {
        try { triggeredUi = Boolean(await triggerNative()); } catch {}
      }
      const unconfirmed = (reason) => {
        this._recordSyncDiag({ lastPushAt: Date.now(), lastPushOk: false, lastPushKind: kind, lastPushRemove: remove, lastError: reason });
        return { ok: false, via: triggeredUi ? "ui" : "local_only" };
      };
      const client = this._recommendationClient();
      if (client) {
        try {
          const mutation = this._recommendationDocument(kind, { id, remove });
          const result = await client.mutate({ mutation, fetchPolicy: "no-cache" });
          const field = mutation.definitions[0].selectionSet.selections[0].name.value;
          const item = result?.data?.[field]?.[kind];
          if (this._hasGwError(result) || String(item?.id) !== id || item.isBannedFromRecommendation !== !remove) {
            return unconfirmed("server_unconfirmed");
          }
          this._recordSyncDiag({ lastPushAt: Date.now(), lastPushOk: true, lastPushKind: kind, lastPushRemove: remove, lastError: "" });
          return { ok: true, via: "graphql" };
        } catch { return unconfirmed("graphql_unavailable"); }
      }
      if (typeof this._gwCall !== "function") return unconfirmed("gateway_unavailable");

      try {
        let token = this._gwToken || "";
        if (!token) {
          const ud = await this._gwCall("deezer.getUserData", {}, "null").catch(() => null);
          token = String(ud?.checkForm || "");
          if (token) this._gwToken = token;
        }
        if (!token) return unconfirmed("no_session_token");

        const learned = CD.getSetting(remove ? "reco:learnedGwUnban" : "reco:learnedGwBan", {})?.[kind];
        const track = kind === "track";
        const entity = track ? "song" : "artist";
        const key = track ? "SNG_ID" : "ART_ID";
        const attempts = [];
        if (learned?.method) {
          const body = { [learned.key || key]: id };
          if (remove && learned.type) body.type = learned.type;
          const parsed = this._parseGwBanRequest("?method=" + encodeURIComponent(learned.method), JSON.stringify(body));
          if (parsed?.kind === kind && Boolean(parsed.remove) === remove) attempts.push([learned.method, body]);
        }
        attempts.push([entity + (remove ? ".unban" : ".ban"), { [key]: id }],
          [remove ? "user.removeExclusion" : "user.addExclusion", { type: entity, id }]);

        const sent = new Set();
        for (const [method, body] of attempts) {
          const signature = method + JSON.stringify(body, Object.keys(body).sort());
          if (sent.has(signature)) continue;
          sent.add(signature);
          const res = await this._gwCall(method, body, token).catch(() => null);
          if (this._isGwConfirmed(res)) {
            this._recordSyncDiag({ lastPushAt: Date.now(), lastPushOk: true, lastPushKind: kind, lastPushRemove: remove, lastError: "" });
            return { ok: true, via: triggeredUi ? "ui+gw" : "gw" };
          }
        }
      } catch (err) {
        CD.diag?.("pushNativeExclusion error:", err);
      }

      return unconfirmed("server_unconfirmed");
    },

    _pruneBlockedFromMix(trackId = "", artistId = "") {
      if (!this._lastMix?.tracks?.length) return;
      const tid = String(trackId || "");
      const aid = String(artistId || "");
      const before = this._lastMix.tracks.length;
      const next = this._lastMix.tracks.filter((t) => {
        if (tid && String(t.id) === tid) return false;
        if (aid && String(t.artistId) === aid) return false;
        return true;
      });
      if (next.length !== before) {
        this._lastMix = { ...this._lastMix, tracks: next };
        if (tid) this._flowPlusIds?.delete?.(tid);
        this._CD?.emit("reco:mix-updated", this._lastMix);
      }
    },

    recordDislike(song) {
      if (!song?.id && !song?.artistId) return;
      const now = Date.now();
      RecoStore.add({
        trackId: String(song.id || `artist:${song.artistId}`),
        title: song.title || "",
        artistId: String(song.artistId || ""),
        artist: song.artist || "",
        album: song.album || "",
        cover: song.cover || "",
        duration: Number(song.duration) || 180,
        playedSec: 0,
        outcome: "dislike",
        source: this._detectSource?.() || "other",
        at: now
      }).catch(() => {});
    },

    _finishDislike(kind, song, triggerNative, skip, fromNative) {
      const CD = this._CD;
      const beforeIndex = CD.dz.state()?.index;
      const id = String(song.id || "");
      const aid = String(song.artistId || "");
      const matchesActive = (id && String(this._activeTrack?.id) === id) ||
        (kind === "artist" && aid && String(this._activeTrack?.artistId) === aid);
      if (matchesActive) this._activeTrack.disliked = true;
      const sameTrack = () => {
        const state = CD.dz.state();
        return this.active && id && String(state?.song?.id) === id &&
          state?.index === beforeIndex;
      };
      const advance = () => {
        if (sameTrack()) CD.dz.next();
      };
      const native = !fromNative && !this._flowPlusActive && typeof triggerNative === "function" && !this._recommendationClient();
      const click = async () => {
        let clicked = false;
        try { if (sameTrack()) clicked = Boolean(await triggerNative()); } catch {}
        if (skip) {
          if (clicked) setTimeout(advance, 220);
          else advance();
        }
        return clicked;
      };
      if (!fromNative) {
        this.pushNativeExclusion(kind, song, native ? click : null)
          .then(() => { if (this.active) CD.renderPanel(); }).catch(() => {});
      }
      if (skip && !native) advance();
    },

    dislikeTrack(song, { triggerNative = null, skip = true, fromNative = false, silent = false } = {}) {
      if (!song?.id) return false;
      const tid = String(song.id);
      if (this._isDuplicateDislike(`track:${tid}`)) return false;

      const CD = this._CD;
      const list = new Set((CD.getSetting("reco:blockedTracks", []) || []).map(String));
      const isNew = !list.has(tid);
      if (isNew) {
        const aid = String(song.artistId || "");
        CD.setSetting("reco:lastBlock", {
          id: tid, title: song.title || "", artistId: aid,
          alreadyDisliked: Boolean(this._session?.dislikedArtists?.has(aid)),
          wasLiked: Boolean(this._session?.likedArtists?.has(aid)),
          wasCompleted: Boolean(this._session?.completedArtists?.has(aid)),
          skipStreakId: this._session?.skipStreakId || 0
        });
      }
      list.add(tid);
      CD.setSetting("reco:blockedTracks", [...list]);
      if (song.title) {
        const tNames = { ...(CD.getSetting("reco:blockedTrackNames", {}) || {}), [tid]: song.artist ? `${song.artist} — ${song.title}` : song.title };
        CD.setSetting("reco:blockedTrackNames", tNames);
      }

      const unblocked = new Set((CD.getSetting("reco:unblockedTracks", []) || []).map(String));
      if (unblocked.delete(tid)) CD.setSetting("reco:unblockedTracks", [...unblocked]);

      this.recordDislike(song);
      this._recordSessionFeedback?.("dislike", song);
      this._pruneBlockedFromMix(tid, "");

      this._finishDislike("track", song, triggerNative, skip, fromNative);
      if (!silent) {
        CD.toast(`Трек «${song.title || tid}» скрыт в Flow+ (синхронизация с Flow…).`);
      }
      CD.renderPanel();

      return true;
    },

    dislikeArtist(song, { triggerNative = null, skip = true, fromNative = false, silent = false } = {}) {
      const artistId = String(song?.artistId || "");
      if (!artistId) return false;
      if (this._isDuplicateDislike(`artist:${artistId}`)) return false;

      const CD = this._CD;
      const artistName = song.artist || artistId;
      const list = new Set((CD.getSetting("reco:blockedArtists", []) || []).map(String));
      list.add(artistId);
      const names = { ...(CD.getSetting("reco:blockedArtistNames", {}) || {}), [artistId]: artistName };
      CD.setSetting("reco:blockedArtists", [...list]);
      CD.setSetting("reco:blockedArtistNames", names);

      const restored = (CD.getSetting("reco:unblockedArtists", []) || []).map(String);
      if (restored.includes(artistId)) CD.setSetting("reco:unblockedArtists", restored.filter(id => id !== artistId));
      this.recordDislike(song);
      this._recordSessionFeedback?.("dislike_artist", song);
      this._pruneBlockedFromMix("", artistId);

      this._finishDislike("artist", song, triggerNative, skip, fromNative);
      if (!silent) {
        CD.toast(`Исполнитель «${artistName}» скрыт в Flow+ (синхронизация с Flow…).`);
      }
      CD.renderPanel();

      return true;
    }
  });
