  const ALLOWED_HOSTS = new Set([
    "api.deezer.com",
    "lrclib.net",
    "lyricsplus.binimum.org",
    "lyrics.paxsenix.org",
    "api.spicylyrics.org",
    "accounts.spotify.com",
    "api.spotify.com",
    "api.listenbrainz.org",
    "labs.api.listenbrainz.org",
    "127.0.0.1",
    "localhost"
  ]);

  const STORAGE_KEY = "cd:settings:v1";

  const TAB_LAYOUT = {
    "Плеер": [
      ["audio", "Звук и громкость", "профили кривая нормализация кроссфейд переходы качество кодек"],
      ["equalizer", "Эквалайзер", "eq бас частоты полосы"],
      ["lyrics", "Тексты песен", "lrclib кэш синхронизация"],
      ["sleep", "Таймер сна"]
    ],
    "Моя музыка": [
      ["queues", "Очереди", "сохранённые"],
      ["mixes", "Flow+", "flow миксы рекомендации скрыть блокировка дизлайк"],
      ["stats", "Статистика", "история прослушивания артисты треки"]
    ],
    "Интерфейс и управление": [
      ["appearance", "Оформление", "акцент цвет тема css"],
      ["menu-hide", "Боковое меню", "разделы библиотека сайдбар плейлисты"],
      ["hotkeys", "Горячие клавиши", "хоткеи"]
    ],
    "Система": [
      ["system", "Приложение", "автозапуск резервные копии экспорт импорт экономия ресурсов"],
      ["rpc", "Discord RPC", "статус интеграция"],
      ["modules", "Модули", "включить выключить"],
      ["plugins-sec", "Плагины и безопасность"],
      ["updates", "Обновления", "git версия"],
      ["logs", "Логи", "диагностика кроссфейд журнал отладка"]
    ]
  };
  const GROUP_ORDER = Object.keys(TAB_LAYOUT);
  const TAB_ICONS = {
    audio: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>',
    equalizer: '<line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="2" y1="14" x2="6" y2="14"></line><line x1="10" y1="8" x2="14" y2="8"></line><line x1="18" y1="16" x2="22" y2="16"></line>',
    lyrics: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line>',
    sleep: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>',
    queues: '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>',
    mixes: '<path d="M2 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"></path><circle cx="12" cy="5" r="1.5"></circle><circle cx="12" cy="19" r="1.5"></circle>',
    stats: '<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>',
    appearance: '<circle cx="12" cy="12" r="9"></circle><circle cx="9.5" cy="9.5" r="1"></circle><circle cx="14.5" cy="9.5" r="1"></circle><circle cx="9.5" cy="14.5" r="1"></circle><path d="M15 15a2 2 0 1 0 0-4"></path>',
    "menu-hide": '<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line>',
    hotkeys: '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="6" y1="9" x2="6.01" y2="9"></line><line x1="10" y1="9" x2="10.01" y2="9"></line><line x1="14" y1="9" x2="14.01" y2="9"></line><line x1="18" y1="9" x2="18.01" y2="9"></line><line x1="7" y1="15" x2="17" y2="15"></line>',
    system: '<rect x="2" y="3" width="20" height="14" rx="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line>',
    rpc: '<rect x="2" y="6" width="20" height="12" rx="3"></rect><line x1="6" y1="12" x2="10" y2="12"></line><line x1="8" y1="10" x2="8" y2="14"></line><circle cx="15.5" cy="11" r="1"></circle><circle cx="17.5" cy="13" r="1"></circle>',
    modules: '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect>',
    "plugins-sec": '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
    updates: '<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>',
    logs: '<polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line>'
  };
  const DEFAULT_TAB_ICON = '<circle cx="12" cy="12" r="3"></circle><path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"></path>';

  const CD = (window.CleanDeezer = {
    version: window.__CLEAN_DEEZER_VERSION__ || "2.5.0",
    revision: window.__CLEAN_DEEZER_REVISION__ || "",

    volume: {
      base: null,
      written: null,
      audio: 1,
      sleep: 1,
      owns(current) {
        return this.written !== null && (current !== 0 || this.written === 0) &&
          Math.abs(current - this.written) < 0.011;
      },
      apply(source, factor, current = CD.dz.state()?.volume) {
        this[source] = Number.isFinite(factor) ? Math.max(0, factor) : 1;
        if (this.batching || !Number.isFinite(current)) return;
        const owned = this.owns(current);
        if (!owned || this.base === null) this.base = current;
        const gain = this.audio * this.sleep;
        const value = Math.min(1, Math.max(0, this.base * gain));
        if (Math.abs(current - value) > 0.0001 && (!owned || value !== this.written)) {
          if (CD.dz.setVolume(value)) this.written = value;
        }
        if (gain === 1) this.written = null;
      }
    },
    modules: new Map(),
    tabs: new Map(),
    listeners: new Map(),
    pluginPermissions: new Map(),
    _cache: new Map(),
    _logs: [],
    _panelOpen: false,
    _activeTab: "audio",
    _searchQuery: "",

    _pushLog(level, args) {
      const text = args.map(a => {
        if (a instanceof Error) return a.stack || a.message;
        if (typeof a === "object" && a !== null) {
          try { return JSON.stringify(a); } catch { return String(a); }
        }
        return String(a);
      }).join(" ");
      this._logs.unshift({ at: Date.now(), level, text });
      if (this._logs.length > 200) this._logs.length = 200;
    },

    log(...args) {
      this._pushLog("info", args);
      console.log("[CleanDeezer]", ...args);
    },

    diag(...args) {
      this._pushLog("diag", args);
      if (this.getSetting("system:verboseDiag", false)) {
        console.info("[CleanDeezer:diag]", ...args);
      }
    },

    getAllowedHosts() {
      return [...ALLOWED_HOSTS].sort();
    },

    esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    },

    registerPluginPermissions(pluginId, permissions = []) {
      const hosts = [];
      for (const perm of permissions) {
        if (typeof perm === "string" && perm.startsWith("net:")) {
          const host = perm.slice(4).trim().toLowerCase();
          if (host && /^[a-z0-9.-]+$/.test(host)) {
            ALLOWED_HOSTS.add(host);
            hosts.push(host);
          }
        }
      }
      this.pluginPermissions.set(pluginId, hosts);
    },

    /* ---------- Secure Main-Process Bridge ---------- */
    async bridge(path, { method = "GET", body, timeoutMs = 5000 } = {}) {
      const b = window.__CD_BRIDGE__;
      if (!b?.url || !b?.token) return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(`${b.url}${path}`, {
          method,
          mode: "cors",
          credentials: "omit",
          headers: {
            "X-CD-Token": b.token,
            ...(body ? { "Content-Type": "application/json" } : {})
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: ctrl.signal
        });
        if (!res.ok) return null;
        return await res.json().catch(() => null);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },

    /* ---------- Settings ---------- */
    _loadSettings() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY) || "{}";
        if (raw !== this._settingsRaw) {
          this._settings = JSON.parse(raw);
          this._settingsRaw = raw;
        }
        return this._settings;
      } catch {
        return {};
      }
    },

    _saveSettings(obj) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
        return true;
      } catch { return false; }
    },

    exportSettings() {
      return structuredClone(this._loadSettings());
    },

    importSettings(obj) {
      if (!obj || typeof obj !== "object" || Array.isArray(obj) ||
          !Object.keys(obj).some(key => key.includes(":"))) {
        throw new Error("Выберите резервную копию настроек DeezerPulse.");
      }
      if (!this._saveSettings(obj)) throw new Error("Не удалось сохранить настройки. Проверьте свободное место.");
      this.emit("settings:imported", obj);
      this.renderPanel();
    },

    getSetting(key, fallback) {
      const all = this._loadSettings();
      return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
    },

    setSetting(key, value) {
      const all = { ...this._loadSettings(), [key]: value };
      this._saveSettings(all);
      this.emit("setting:" + key, value);
    },

    /* ---------- Events ---------- */
    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event).add(fn);
      return () => this.listeners.get(event)?.delete(fn);
    },

    emit(event, payload) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of [...set]) {
        try {
          fn(payload);
        } catch (err) {
          this.log("event error", event, err);
        }
      }
    },

    every(ms, callback, visual = false) {
      let next = 0;
      return this.on("player:state", state => {
        const now = Date.now();
        if (now < next) return;
        next = now + (visual && this._saving ? Math.max(ms, 3000) : ms);
        callback(state);
      });
    },

    _samplePlayer() {
      const current = this.dz.state();
      const last = this._lastState;
      this._lastState = current;
      if (current?.song?.id !== last?.song?.id) this.emit("player:track", current);
      if (current?.playing !== last?.playing) this.emit("player:playing", current);
      this.volume.batching = true;
      try {
        this.emit("player:state", current);
      } finally {
        this.volume.batching = false;
        this.volume.apply("audio", this.volume.audio, current?.volume ?? null);
      }
    },

    _playerPollDelay() {
      const audio = this.modules.get("audio");
      const st = this._lastState;
      const seconds = audio?.active && Number(this.getSetting("audio:crossfadeSec", 0));
      if (seconds > 0 && (audio._shadow?.fading || (st?.playing &&
          (audio._pendingFadeIn || audio._fadeIn ||
            (st.duration > 4 && st.duration - st.position <= seconds + 3))))) return 60;
      return this._saving ? 1000 : 250;
    },

    _startMonitoring() {
      const observer = new MutationObserver(records => {
        this.emit("dom:changes", records);
        if (!this._layoutPending && records.some(record =>
          [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1 && node.namespaceURI !== "http://www.w3.org/2000/svg"))) {
          this._layoutPending = true;
          requestAnimationFrame(() => {
            this._layoutPending = false;
            this.emit("dom:layout");
          });
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      this.every(2000, () => this.syncTheme(), true);
      const poll = () => {
        this._saving = document.hidden && this.getSetting("system:eco", true);
        try { this._samplePlayer(); } catch (error) { this.diag("player", error); }
        setTimeout(poll, this._playerPollDelay());
      };
      poll();
    },

    /* ---------- Styles ---------- */
    addStyle(id, css) {
      const domId = "cd-style-" + id;
      let el = document.getElementById(domId);
      if (!el) {
        el = document.createElement("style");
        el.id = domId;
        (document.head || document.documentElement).appendChild(el);
      }
      el.textContent = css;
      return el;
    },

    removeStyle(id) {
      document.getElementById("cd-style-" + id)?.remove();
    },

    /* ---------- Strict-host cached JSON fetch ---------- */
    net: {
      async json(url, { ttl = 10 * 60 * 1000, fresh = false, timeoutMs = 9000 } = {}) {
        const parsed = new URL(url);
        if (!ALLOWED_HOSTS.has(parsed.hostname)) {
          throw new Error("Заблокированный хост: " + parsed.hostname);
        }
        const now = Date.now();
        if (!fresh) {
          const hit = CD._cache.get(url);
          if (hit && now - hit.at < hit.ttl) return hit.data;
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.max(500, Number(timeoutMs) || 9000));
        try {
          const res = await fetch(url, {
            credentials: "omit",
            signal: ctrl.signal,
            headers: { Accept: "application/json" }
          });
          if (res.status === 404) {
            CD._cache.set(url, { at: now, ttl: 5 * 60 * 1000, data: null });
            return null;
          }
          if (!res.ok) throw new Error("HTTP " + res.status);
          const data = await res.json();
          if (data?.error?.code === 800 || data?.error?.code === 801) {
            CD._cache.set(url, { at: now, ttl: 5 * 60 * 1000, data: null });
            return null;
          }
          CD._cache.set(url, { at: now, ttl, data });
          return data;
        } finally {
          clearTimeout(timer);
        }
      }
    },

    /* ---------- window.dzPlayer adapter ---------- */
    dz: {
      raw() {
        return typeof window.dzPlayer === "object" && window.dzPlayer ? window.dzPlayer : null;
      },

      song(s) {
        if (!s || !s.SNG_ID) return null;
        const gainVal = s.GAIN !== undefined && s.GAIN !== null && s.GAIN !== "" ? Number(s.GAIN) : null;
        return {
          id: String(s.SNG_ID),
          title: String(s.SNG_TITLE || ""),
          version: String(s.VERSION || ""),
          artistId: String(s.ART_ID || ""),
          artist: String(s.ART_NAME || ""),
          albumId: String(s.ALB_ID || ""),
          album: String(s.ALB_TITLE || ""),
          cover: /^[0-9a-f]{32}$/.test(s.ALB_PICTURE || "") ? s.ALB_PICTURE : "",
          duration: Number(s.DURATION) || 0,
          explicit: String(s.EXPLICIT_LYRICS) === "1",
          gain: Number.isFinite(gainVal) ? gainVal : null,
          filesizeFlac: Number(s.FILESIZE_FLAC) || 0,
          filesizeMp3_320: Number(s.FILESIZE_MP3_320) || 0,
          filesizeMp3_128: Number(s.FILESIZE_MP3_128) || 0,
          rawQuality: s.QUALITY ?? s.FORMAT ?? null
        };
      },

      coverUrl(md5, size = 250) {
        if (!md5) return "";
        return `https://cdn-images.dzcdn.net/images/cover/${md5}/${size}x${size}-000000-80-0-0.jpg`;
      },

      state() {
        const p = this.raw();
        if (!p) return null;
        const list = typeof p.getTrackList === "function" ? p.getTrackList() : [];
        const index = Number(p.getIndexSong?.()) || 0;
        const fmt = typeof p.getAudioQuality === "function"
          ? p.getAudioQuality()
          : (typeof p.getCurrentFormat === "function" ? p.getCurrentFormat() : null);
        return {
          song: this.song(p.getCurrentSong?.()),
          position: Number(p.getPosition?.()) || 0,
          duration: Number(p.getDuration?.()) || 0,
          playing: Boolean(p.isPlaying?.()),
          volume: typeof p.getVolume === "function" ? Number(p.getVolume()) : null,
          audioFormat: fmt,
          index,
          count: Array.isArray(list) ? list.length : 0
        };
      },

      // Only the latest user request may replace playback after an async lookup.
      beginPlayback() {
        return this.playbackRequest = Symbol();
      },

      play(ids, index = 0) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        this.beginPlayback();
        p.play({
          type: "track",
          id: clean,
          context: { ID: clean[0], TYPE: "track_page" },
          index: Math.max(0, Math.min(clean.length - 1, index)),
          autoplay: true,
          radio: false
        });
        return true;
      },

      queue(ids) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        p.play({
          type: "track",
          id: clean,
          context: { ID: clean[0], TYPE: "track_page" },
          addQueue: true,
          insertIndex: Number(p.getNbSongs?.()) || 0,
          autoplay: false,
          radio: false
        });
        return true;
      },

      pause() {
        const p = this.raw();
        if (p?.control?.pause) {
          if (p.control.pause() === false) return false;
          CD.emit("player:pause-request");
          return true;
        }
        const btn = document.querySelector('[data-testid="play_button_pause"]');
        if (btn && !btn.disabled && btn.getAttribute?.("aria-disabled") !== "true") {
          btn.click();
          CD.emit("player:pause-request");
          return true;
        }
        const audio = document.querySelector("audio");
        if (audio && !audio.paused) {
          audio.pause();
          CD.emit("player:pause-request");
          return true;
        }
        return false;
      },

      togglePlay() {
        const p = this.raw();
        const playing = Boolean(p?.isPlaying?.());
        if (playing) return this.pause();
        if (p?.control?.play) { p.control.play(); return true; }
        const btn = document.querySelector('[data-testid="play_button_play"]');
        if (btn) { btn.click(); return true; }
        const audio = document.querySelector("audio");
        if (audio) {
          if (audio.paused) audio.play().catch(() => {});
          else {
            audio.pause();
            CD.emit("player:pause-request");
          }
          return true;
        }
        return false;
      },

      prev() {
        const p = this.raw();
        if (p?.control?.prevSong) { p.control.prevSong(); return true; }
        const btn = document.querySelector('[data-testid="previous_track_button"]');
        if (btn) { btn.click(); return true; }
        return false;
      },

      next() {
        const p = this.raw();
        if (p?.control?.nextSong) return p.control.nextSong() !== false;
        const btn = document.querySelector('[data-testid="next_track_button"]');
        if (btn && !btn.disabled && btn.getAttribute?.("aria-disabled") !== "true") { btn.click(); return true; }
        return false;
      },

      setVolume(val) {
        const p = this.raw();
        const clamped = Math.max(0, Math.min(1, Number(val)));
        if (p?.control?.setVolume) {
          p.control.setVolume(clamped);
          return true;
        }
        const audio = document.querySelector("audio");
        if (audio) {
          audio.volume = clamped;
          return true;
        }
        return false;
      },

      seek(seconds) {
        const p = this.raw();
        const dur = Number(p?.getDuration?.()) || Number(document.querySelector("audio")?.duration) || 0;
        if (dur <= 0) return false;
        const targetSec = Math.max(0, Math.min(dur, Number(seconds) || 0));
        const frac = targetSec / dur;
        let acted = false;
        try {
          if (typeof p?.control?.seek === "function") {
            p.control.seek(frac);
            acted = true;
          } else if (typeof p?.seek === "function") {
            p.seek(frac);
            acted = true;
          }
        } catch {}
        // Fallback: native HTML audio element or Deezer's player range slider
        const audio = document.querySelector("audio");
        if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
          try {
            if (!acted || Math.abs(audio.currentTime - targetSec) > 1.5) {
              audio.currentTime = targetSec;
              acted = true;
            }
          } catch {}
        }
        if (!acted) {
          const slider = document.querySelector('#page_player input[type="range"], [data-testid="player_bar"] input[type="range"]');
          if (slider) {
            const max = Number(slider.max) || 100;
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
            if (setter) setter.call(slider, String(frac * max));
            else slider.value = String(frac * max);
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            slider.dispatchEvent(new Event("change", { bubbles: true }));
            acted = true;
          }
        }
        return acted;
      }
    },

    /* ---------- Toast ---------- */
    toast(message, durationMs = 2400) {
      let host = document.getElementById("cd-toast-host");
      if (!host) {
        host = document.createElement("div");
        host.id = "cd-toast-host";
        document.body.appendChild(host);
      }
      const item = document.createElement("div");
      item.className = "cd-toast";
      item.textContent = message;
      host.appendChild(item);
      setTimeout(() => item.classList.add("cd-toast-out"), Math.max(400, durationMs - 200));
      setTimeout(() => item.remove(), durationMs);
    },

    /* ---------- Declarative Settings Schema Renderer ---------- */
    renderSettingsSchema(container, schema) {
      if (!Array.isArray(schema) || !schema.length) return;
      const wrap = document.createElement("div");
      wrap.className = "cd-schema";

      for (const field of schema) {
        const row = document.createElement("div");
        row.className = "cd-row cd-schema-row";

        const left = document.createElement("div");
        left.className = "cd-field-copy";
        left.innerHTML = `<div class="cd-field-label">${field.label}</div>` +
          (field.hint ? `<div class="cd-muted">${field.hint}</div>` : "");
        row.appendChild(left);

        const cur = this.getSetting(field.key, field.default);
        const change = value => {
          this.setSetting(field.key, value);
          field.onChange?.(value);
        };

        if (field.type === "toggle") {
          const lbl = document.createElement("label");
          lbl.className = "cd-switch";
          lbl.innerHTML = `<input type="checkbox" ${cur ? "checked" : ""}><span class="cd-slider"></span>`;
          lbl.querySelector("input").addEventListener("change", (e) => {
            change(e.target.checked);
          });
          row.appendChild(lbl);
        } else if (field.type === "range") {
          const right = document.createElement("div");
          right.className = "cd-range-wrap";
          const valSpan = document.createElement("span");
          valSpan.className = "cd-num";
          valSpan.textContent = `${cur}${field.unit || ""}`;
          const input = document.createElement("input");
          input.type = "range";
          input.className = "cd-range";
          input.min = String(field.min ?? 0);
          input.max = String(field.max ?? 100);
          input.step = String(field.step ?? 1);
          input.value = String(cur);
          input.addEventListener("input", () => {
            valSpan.textContent = `${input.value}${field.unit || ""}`;
          });
          input.addEventListener("change", () => {
            change(Number(input.value));
          });
          right.append(input, valSpan);
          row.appendChild(right);
        } else if (field.type === "select") {
          const sel = document.createElement("select");
          sel.className = "cd-input";
          for (const opt of field.options || []) {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            if (String(cur) === String(opt.value)) o.selected = true;
            sel.appendChild(o);
          }
          sel.addEventListener("change", () => {
            change(sel.value);
          });
          row.appendChild(sel);
        } else if (field.type === "number") {
          const input = document.createElement("input");
          input.type = "number";
          input.className = "cd-input cd-num-input";
          if (field.min !== undefined) input.min = String(field.min);
          if (field.max !== undefined) input.max = String(field.max);
          input.value = String(cur ?? "");
          input.addEventListener("change", () => {
            const n = Number(input.value);
            if (Number.isFinite(n)) change(n);
          });
          row.appendChild(input);
        }

        wrap.appendChild(row);
      }

      container.appendChild(wrap);
    },

    /* ---------- Module registry ---------- */
    register(mod) {
      const entry = {
        defaultEnabled: true,
        ...mod,
        active: false
      };
      this.modules.set(entry.id, entry);
    },

    registerTab(id, { title, group = "Общие", order = 50, render, hidden }) {
      for (const [section, entries] of Object.entries(TAB_LAYOUT)) {
        const index = entries.findIndex(entry => entry[0] === id);
        if (index < 0) continue;
        const [, label, keywords = ""] = entries[index];
        this.tabs.set(id, { id, title: label, group: section, order: index, keywords, render, hidden });
        return;
      }
      this.tabs.set(id, { id, title, group, order, render, hidden });
    },

    isEnabled(id) {
      const mod = this.modules.get(id);
      if (!mod) return false;
      return this.getSetting("mod:" + id, mod.defaultEnabled) !== false;
    },

    setEnabled(id, enabled) {
      const mod = this.modules.get(id);
      if (!mod) return;
      const next = Boolean(enabled);
      this.setSetting("mod:" + id, next);
      if (next && !mod.active) {
        this._startModule(mod);
      } else if (!next && mod.active) {
        this._stopModule(mod);
      }
      this.renderPanel();
    },

    _startModule(mod) {
      if (mod.active) return;
      const t0 = Date.now();
      try {
        mod.setup?.(this);
        mod.active = true;
        this.diag(`setup ${mod.id} (${Date.now() - t0}ms)`);
      } catch (err) {
        try { mod.teardown?.(this); } catch (cleanup) { this.diag("cleanup", cleanup); }
        this.log("Ошибка запуска модуля", mod.id, err);
      }
    },

    _stopModule(mod) {
      if (!mod.active) return;
      try {
        mod.teardown?.(this);
        this.diag(`teardown ${mod.id}`);
      } catch (err) {
        this.log("Ошибка остановки модуля", mod.id, err);
      }
      mod.active = false;
    },

    /* ---------- Profile Dropdown Menu Injection ---------- */
    _watchProfileMenu() {
      const tryInject = (root) => {
        if (!root || root.nodeType !== 1) return;
        const menus = root.matches?.('[role="menu"], [data-testid*="popover"], [class*="popper"]')
          ? [root]
          : [...(root.querySelectorAll?.('[role="menu"], [data-testid*="popover"], ul') || [])];

        for (const menu of menus) {
          if (menu.querySelector(".cd-profile-entry")) continue;
          const text = (menu.textContent || "").toLowerCase();
          const looksLikeProfile =
            (text.includes("настройки аккаунта") || text.includes("account settings") || text.includes("paramètres du compte")) ||
            (text.includes("выйти") && (text.includes("профиль") || text.includes("аккаунт"))) ||
            (text.includes("log out") && (text.includes("account") || text.includes("settings")));
          if (!looksLikeProfile) continue;

          const closeAndOpen = (tab) => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
            document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
            setTimeout(() => this.openPanel(tab), 0);
          };

          const item = document.createElement("button");
          item.type = "button";
          item.className = "cd-profile-entry";
          item.dataset.cdProfileAction = "settings";
          item.innerHTML = `
            <span class="cd-profile-entry-left">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
                <line x1="4" y1="6" x2="20" y2="6"></line>
                <line x1="4" y1="12" x2="20" y2="12"></line>
                <line x1="4" y1="18" x2="20" y2="18"></line>
                <circle cx="9" cy="6" r="2" fill="currentColor"></circle>
                <circle cx="15" cy="12" r="2" fill="currentColor"></circle>
                <circle cx="11" cy="18" r="2" fill="currentColor"></circle>
              </svg>
              <span>Настройки мода</span>
            </span>
            <kbd class="cd-kbd">Alt+M</kbd>
          `;
          item.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            closeAndOpen(this._activeTab);
          });

          const statsItem = document.createElement("button");
          statsItem.type = "button";
          statsItem.className = "cd-profile-entry";
          statsItem.dataset.cdProfileAction = "stats";
          statsItem.innerHTML = `
            <span class="cd-profile-entry-left">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="16" height="16">
                <line x1="18" y1="20" x2="18" y2="10"></line>
                <line x1="12" y1="20" x2="12" y2="4"></line>
                <line x1="6" y1="20" x2="6" y2="14"></line>
              </svg>
              <span>Статистика</span>
            </span>
          `;
          statsItem.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            closeAndOpen("stats");
          });

          menu.prepend(item);
          menu.prepend(statsItem);
        }
      };

      this.on("dom:changes", (mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            tryInject(node);
          }
        }
      });
    },

    /* ---------- Crafted Graphite Settings Window (unslop) ---------- */
    _injectCoreUI() {
      this.addStyle(
        "core",
        `
        .cd-profile-entry {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 12px 16px;
          background: transparent;
          color: inherit;
          border: none;
          border-bottom: 1px solid rgba(128, 128, 128, 0.16);
          font-family: inherit;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          text-align: left;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-profile-entry:hover { background-color: rgba(128, 128, 128, 0.12); }
        .cd-profile-entry-left { display: inline-flex; align-items: center; gap: 10px; }
        .cd-profile-entry .cd-kbd {
          background: rgba(128, 128, 128, 0.14);
          border-color: rgba(128, 128, 128, 0.22);
          color: inherit;
          opacity: 0.75;
        }

        #cd-panel-backdrop {
          --cd-bg: #141415;
          --cd-sidebar: #0f0f10;
          --cd-card: #19191b;
          --cd-surface-2: #232325;
          --cd-surface-hover: #2c2c2f;
          --cd-line: rgba(237, 237, 237, 0.08);
          --cd-line-strong: rgba(237, 237, 237, 0.14);
          --cd-text: #ededed;
          --cd-text-2: #a1a1a6;
          --cd-muted: #85858b;
          --cd-btn-bg: #ededed;
          --cd-btn-fg: #141415;
          --cd-btn-hover: #ffffff;
          --cd-switch-off: #2c2c30;
          --cd-switch-knob: #ededed;
          --cd-shadow: rgba(0, 0, 0, 0.52);
          position: fixed;
          inset: 0;
          z-index: 2147483646;
          background: rgba(0, 0, 0, 0.56);
          display: none;
          align-items: center;
          justify-content: center;
          font-family: inherit;
          -webkit-app-region: no-drag !important;
        }
        #cd-panel-backdrop * {
          -webkit-app-region: no-drag !important;
        }
        #cd-panel-backdrop.cd-light,
        #cd-toast-host.cd-light {
          --cd-bg: #ffffff;
          --cd-sidebar: #f5f5f7;
          --cd-card: #f8f8fa;
          --cd-surface-2: #ececef;
          --cd-surface-hover: #e2e2e7;
          --cd-line: rgba(18, 18, 22, 0.1);
          --cd-line-strong: rgba(18, 18, 22, 0.18);
          --cd-text: #16161a;
          --cd-text-2: #4a4a52;
          --cd-muted: #6e6e77;
          --cd-btn-bg: #16161a;
          --cd-btn-fg: #ffffff;
          --cd-btn-hover: #2a2a30;
          --cd-switch-off: #d4d4dc;
          --cd-switch-knob: #ffffff;
          --cd-shadow: rgba(0, 0, 0, 0.22);
        }
        #cd-panel-backdrop.cd-light { background: rgba(18, 18, 22, 0.34); }
        #cd-panel-backdrop.open { display: flex; }

        @keyframes cd-enter {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        #cd-panel {
          width: min(920px, calc(100vw - 32px));
          height: min(680px, calc(100vh - 32px));
          background: var(--cd-bg);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 16px;
          box-shadow: 0 24px 64px var(--cd-shadow);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          font-family: inherit;
          animation: cd-enter 220ms cubic-bezier(0.22, 1, 0.36, 1);
        }

        .cd-head {
          height: 60px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 0 24px;
          background: var(--cd-bg);
          border-bottom: 1px solid var(--cd-line);
          flex-shrink: 0;
        }
        .cd-title {
          font-size: 18px;
          font-weight: 500;
          line-height: 1.2;
          color: var(--cd-text);
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .cd-head-right { display: flex; align-items: center; gap: 12px; flex-shrink: 0; position: relative; z-index: 2; }
        .cd-search-wrap { position: relative; display: flex; align-items: center; }
        .cd-search-wrap svg {
          position: absolute;
          left: 12px;
          width: 16px;
          height: 16px;
          color: var(--cd-muted);
          pointer-events: none;
        }
        #cd-search-input {
          width: 240px;
          height: 36px;
          background: var(--cd-card);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 8px;
          padding: 0 12px 0 36px;
          font-family: inherit;
          font-size: 13px;
          outline: none;
          transition: border-color 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-search-input::placeholder { color: var(--cd-muted); }
        #cd-search-input:focus {
          background: var(--cd-surface-2);
          border-color: var(--cd-line-strong);
        }
        #cd-panel-close {
          background: transparent;
          border: 1px solid transparent;
          color: var(--cd-muted);
          width: 32px;
          height: 32px;
          padding: 0;
          line-height: 0;
          border-radius: 8px;
          cursor: pointer;
          flex-shrink: 0;
          position: relative;
          z-index: 3;
          pointer-events: auto !important;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        #cd-panel-close svg { pointer-events: none; }
        #cd-panel-close:hover { background: var(--cd-surface-2); color: var(--cd-text); }

        .cd-layout {
          display: grid;
          grid-template-columns: 240px 1fr;
          flex: 1;
          min-height: 0;
        }
        .cd-sidebar {
          background: var(--cd-sidebar);
          border-right: 1px solid var(--cd-line);
          padding: 14px 12px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cd-sidebar > div {
          padding-top: 12px;
          border-top: 1px solid var(--cd-line);
        }
        .cd-sidebar > div:first-child {
          padding-top: 0;
          border-top: none;
        }
        .cd-nav-group-title {
          font-size: 11px;
          font-weight: 700;
          line-height: 16px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--cd-muted);
          opacity: 0.85;
          padding: 0 10px 6px;
          user-select: none;
        }
        .cd-nav-list { display: flex; flex-direction: column; gap: 2px; }
        .cd-nav-item {
          position: relative;
          width: 100%;
          min-height: 34px;
          display: flex;
          align-items: center;
          gap: 10px;
          text-align: left;
          background: transparent;
          border: none !important;
          color: var(--cd-text-2);
          padding: 0 12px 0 14px;
          border-radius: 8px;
          font-family: inherit;
          font-size: 14px;
          font-weight: 400;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-nav-icon {
          width: 15px;
          height: 15px;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          opacity: 0.72;
          transition: opacity 150ms ease, color 150ms ease;
        }
        .cd-nav-icon svg { width: 15px; height: 15px; display: block; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
        .cd-nav-item:hover .cd-nav-icon { opacity: 0.95; }
        .cd-nav-item.active .cd-nav-icon { opacity: 1; color: #a238ff; }
        .cd-nav-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .cd-nav-item:hover { background: var(--cd-line); color: var(--cd-text); }
        .cd-nav-item.active {
          background: var(--cd-surface-2);
          color: var(--cd-text);
          font-weight: 500;
        }
        .cd-nav-item.active::before {
          content: "";
          position: absolute;
          left: 0;
          top: 7px;
          bottom: 7px;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--cd-accent, #a238ff);
        }

        .cd-content {
          padding: 24px 28px;
          overflow-y: auto;
          min-width: 0;
          background: var(--cd-bg);
        }
        .cd-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 16px;
        }
        .cd-section-title {
          font-size: 16px;
          font-weight: 500;
          line-height: 22px;
          color: var(--cd-text);
        }

        .cd-card {
          background: var(--cd-card);
          border: 1px solid var(--cd-line);
          border-radius: 12px;
          padding: 16px 20px;
          margin-bottom: 12px;
        }
        .cd-card-title { font-size: 14px; font-weight: 500; line-height: 20px; color: var(--cd-text); }
        .cd-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .cd-field-copy { min-width: 0; }
        .cd-field-label { font-size: 14px; font-weight: 400; line-height: 20px; color: var(--cd-text); }
        .cd-muted { color: var(--cd-muted); font-size: 13px; line-height: 18px; }
        .cd-num {
          color: var(--cd-text-2);
          font-size: 13px;
          font-variant-numeric: tabular-nums;
          min-width: 52px;
          text-align: right;
        }
        .cd-range-wrap { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
        .cd-range { width: 144px; accent-color: #a238ff; cursor: pointer; }

        .cd-schema {
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid var(--cd-line);
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .cd-schema-row { min-height: 32px; }

        .cd-input {
          height: 32px;
          background: var(--cd-surface-2);
          color: var(--cd-text);
          border: 1px solid var(--cd-line);
          border-radius: 8px;
          padding: 0 10px;
          font-family: inherit;
          font-size: 13px;
          outline: none;
          transition: border-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-input:focus { border-color: var(--cd-line-strong); }
        .cd-num-input { width: 84px; font-variant-numeric: tabular-nums; }

        .cd-btn {
          height: 32px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          background: var(--cd-btn-bg);
          color: var(--cd-btn-fg);
          border: 1px solid transparent;
          border-radius: 8px;
          padding: 0 14px;
          font-family: inherit;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-btn:hover { background: var(--cd-btn-hover); }
        .cd-btn:active { transform: scale(0.98); }
        .cd-btn:disabled { opacity: 0.45; cursor: default; }
        .cd-btn.secondary {
          background: var(--cd-surface-2);
          color: var(--cd-text);
          border-color: var(--cd-line);
        }
        .cd-btn.secondary:hover { background: var(--cd-surface-hover); }
        .cd-btn.danger {
          background: rgba(229, 72, 77, 0.14);
          color: #e5484d;
          border-color: rgba(229, 72, 77, 0.26);
        }
        .cd-btn.danger:hover { background: rgba(229, 72, 77, 0.22); }

        .cd-status {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          color: var(--cd-text-2);
          font-variant-numeric: tabular-nums;
        }
        .cd-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--cd-muted);
          flex-shrink: 0;
        }
        .cd-dot.live { background: #30a46c; }

        .cd-kbd {
          display: inline-flex;
          align-items: center;
          height: 20px;
          padding: 0 6px;
          border-radius: 4px;
          background: var(--cd-surface-2);
          border: 1px solid var(--cd-line);
          color: var(--cd-text-2);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 11px;
          line-height: 1;
        }

        .cd-switch { position: relative; width: 40px; height: 22px; flex-shrink: 0; }
        .cd-switch input { opacity: 0; width: 0; height: 0; }
        .cd-slider {
          position: absolute;
          inset: 0;
          border-radius: 11px;
          background: var(--cd-switch-off, rgba(128, 128, 128, 0.32));
          border: 1px solid var(--cd-line, rgba(128, 128, 128, 0.22));
          cursor: pointer;
          transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 160ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-slider::before {
          content: "";
          position: absolute;
          width: 16px;
          height: 16px;
          left: 2px;
          top: 2px;
          border-radius: 50%;
          background: var(--cd-switch-knob, #ffffff);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-switch input:checked + .cd-slider {
          background: #a238ff;
          border-color: #a238ff;
        }
        .cd-switch input:checked + .cd-slider::before { transform: translateX(18px); }
        .cd-switch input:focus-visible + .cd-slider { outline: 2px solid #a238ff; outline-offset: 2px; }

        #cd-toast-host {
          --cd-card: #19191b;
          --cd-text: #ededed;
          --cd-line: rgba(237, 237, 237, 0.1);
          --cd-shadow: rgba(0, 0, 0, 0.45);
          position: fixed;
          right: 24px;
          bottom: 100px;
          z-index: 2147483647;
          display: flex;
          flex-direction: column;
          gap: 8px;
          pointer-events: none;
          font-family: inherit;
        }
        .cd-toast {
          background: var(--cd-card);
          color: var(--cd-text);
          padding: 10px 16px;
          border-radius: 10px;
          border: 1px solid var(--cd-line);
          font-size: 13px;
          box-shadow: 0 12px 32px var(--cd-shadow);
          transition: opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .cd-toast-out { opacity: 0; }

        @media (max-width: 720px) {
          .cd-layout { grid-template-columns: 1fr; }
          .cd-sidebar { border-right: none; border-bottom: 1px solid var(--cd-line); max-height: 180px; }
          #cd-search-input { width: 152px; }
        }
        `
      );

      if (!document.getElementById("cd-panel-backdrop")) {
        const bd = document.createElement("div");
        bd.id = "cd-panel-backdrop";
        bd.innerHTML = `
          <div id="cd-panel" role="dialog" aria-label="Настройки мода">
            <div class="cd-head">
              <div class="cd-title">Настройки мода</div>
              <div class="cd-head-right">
                <div class="cd-search-wrap">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="7"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  </svg>
                  <input id="cd-search-input" type="search" placeholder="Поиск">
                </div>
                <button type="button" id="cd-panel-close" title="Закрыть" aria-label="Закрыть">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" width="18" height="18">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            </div>
            <div class="cd-layout">
              <aside class="cd-sidebar" id="cd-panel-sidebar"></aside>
              <main class="cd-content">
                <div class="cd-section-head">
                  <div class="cd-section-title" id="cd-panel-section-title"></div>
                  <kbd class="cd-kbd">Esc</kbd>
                </div>
                <div id="cd-panel-body"></div>
              </main>
            </div>
          </div>
        `;
        bd.addEventListener("click", (e) => {
          if (e.target === bd || e.target?.closest?.("#cd-panel-close")) {
            e.preventDefault();
            e.stopPropagation();
            this.closePanel();
          }
        });
        bd.querySelector("#cd-panel-close").addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.closePanel();
        });
        const searchInput = bd.querySelector("#cd-search-input");
        const onSearch = () => {
          this._searchQuery = searchInput.value.trim().toLowerCase();
          this.renderPanel();
        };
        searchInput.addEventListener("input", onSearch);
        searchInput.addEventListener("search", onSearch);
        bd.querySelector(".cd-search-wrap")?.addEventListener("click", () => searchInput.focus());
        document.body.appendChild(bd);
      }

      this.registerTab("modules", {
        title: "Модули",
        group: "Система",
        order: 30,
        render: (container) => {
          container.innerHTML = "";
          const MOD_GROUP = {
            audio: "Плеер",
            lyrics: "Плеер",
            "sleep-timer": "Плеер",
            miniplayer: "Плеер",
            "player-controls": "Плеер",
            gestures: "Плеер",
            queues: "Моя музыка",
            reco: "Моя музыка",
            stats: "Моя музыка",
            "playlist-sort": "Моя музыка",
            visuals: "Интерфейс и управление",
            "menu-hide": "Интерфейс и управление",
            "hide-promos": "Интерфейс и управление",
            hotkeys: "Интерфейс и управление",
            "discord-rpc": "Система",
            system: "Система"
          };
          const order = ["Плеер", "Моя музыка", "Интерфейс и управление", "Система", "Плагины"];
          const grouped = new Map();
          for (const mod of this.modules.values()) {
            const g = MOD_GROUP[mod.id] || "Плагины";
            if (!grouped.has(g)) grouped.set(g, []);
            grouped.get(g).push(mod);
          }

          for (const gName of order) {
            const list = grouped.get(gName);
            if (!list?.length) continue;
            const card = document.createElement("div");
            card.className = "cd-card";
            card.innerHTML = `<div class="cd-card-title">${gName}</div>`;
            const schema = document.createElement("div");
            schema.className = "cd-schema";

            for (const mod of list) {
              const row = document.createElement("div");
              row.className = "cd-row cd-schema-row";
              row.innerHTML = `
                <div class="cd-field-copy">
                  <div class="cd-field-label">${this.esc(mod.title)}</div>
                  ${mod.description ? `<div class="cd-muted">${this.esc(mod.description)}</div>` : ""}
                </div>
                <label class="cd-switch">
                  <input type="checkbox" ${this.isEnabled(mod.id) ? "checked" : ""}>
                  <span class="cd-slider"></span>
                </label>
              `;
              row.querySelector("input").addEventListener("change", (e) => {
                this.setEnabled(mod.id, e.target.checked);
              });
              schema.appendChild(row);
              if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length && this.isEnabled(mod.id) && !mod.ownTab) {
                this.renderSettingsSchema(schema, mod.settingsSchema);
              }
            }
            card.appendChild(schema);
            container.appendChild(card);
          }
        }
      });

      this._watchProfileMenu();

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this._panelOpen) {
          this.closePanel();
        } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyM") {
          e.preventDefault();
          this._panelOpen ? this.closePanel() : this.openPanel(this._activeTab);
        }
      });
    },

    openPanel(tabId) {
      this._searchQuery = "";
      const input = document.getElementById("cd-search-input");
      if (input) input.value = "";
      if (tabId && this.tabs.has(tabId)) this._activeTab = tabId;
      else if (!this.tabs.has(this._activeTab)) this._activeTab = "modules";
      this._panelOpen = true;
      const bd = document.getElementById("cd-panel-backdrop");
      if (bd) {
        if (bd.nextElementSibling && document.body) document.body.appendChild(bd);
        bd.classList.add("open");
      }
      this.renderPanel();
    },

    closePanel() {
      this._panelOpen = false;
      document.getElementById("cd-panel-backdrop")?.classList.remove("open");
    },

    _renderSearchResults(bodyEl, q) {
      bodyEl.innerHTML = "";
      let found = 0;
      for (const tab of this.tabs.values()) {
        if (tab.hidden?.()) continue;
        if (![tab.group, tab.title, tab.keywords].join(" ").toLowerCase().includes(q)) continue;
        const link = document.createElement("button");
        link.className = "cd-nav-item";
        link.type = "button";
        link.textContent = tab.group + " › " + tab.title;
        link.onclick = () => this.openPanel(tab.id);
        bodyEl.appendChild(link);
        found++;
      }
      for (const mod of this.modules.values()) {
        const hay = `${mod.title} ${mod.description || ""} ${(mod.settingsSchema || []).map((f) => `${f.label} ${f.hint || ""}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) continue;
        found++;
        const card = document.createElement("div");
        card.className = "cd-card";
        card.innerHTML = `
          <div class="cd-row">
            <div class="cd-field-copy">
              <div class="cd-card-title">${mod.title}</div>
              <div class="cd-muted" style="margin-top:4px">${mod.description || ""}</div>
            </div>
            <label class="cd-switch">
              <input type="checkbox" ${this.isEnabled(mod.id) ? "checked" : ""}>
              <span class="cd-slider"></span>
            </label>
          </div>
        `;
        card.querySelector("input").addEventListener("change", (e) => this.setEnabled(mod.id, e.target.checked));
        if (Array.isArray(mod.settingsSchema) && mod.settingsSchema.length && this.isEnabled(mod.id)) {
          this.renderSettingsSchema(card, mod.settingsSchema);
        }
        bodyEl.appendChild(card);
      }
      if (!found) {
        bodyEl.innerHTML = `<div class="cd-card"><div class="cd-muted">По запросу «${this.esc(this._searchQuery)}» ничего не найдено</div></div>`;
      }
    },

    _detectPageBg() {
      try {
        if (typeof getComputedStyle !== "function") return null;
        const probes = [
          document.querySelector("#page_topbar"),
          document.querySelector("#page_content"),
          document.querySelector("main"),
          document.querySelector("#dzr-app"),
          document.body
        ].filter(Boolean);
        for (const el of probes) {
          const bg = getComputedStyle(el).backgroundColor || "";
          const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
          if (!m) continue;
          if (m[4] !== undefined && Number(m[4]) === 0) continue;
          const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
          const toHex = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
          return {
            hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
            lum: 0.299 * r + 0.587 * g + 0.114 * b
          };
        }
      } catch {}
      return null;
    },

    isLightTheme() {
      const info = this._detectPageBg();
      return Boolean(info && info.lum > 140);
    },

    syncTheme() {
      const info = this._detectPageBg();
      const light = Boolean(info && info.lum > 140);
      document.getElementById("cd-panel-backdrop")?.classList.toggle("cd-light", light);
      document.getElementById("cd-toast-host")?.classList.toggle("cd-light", light);
      document.getElementById("cd-pl-sort")?.classList.toggle("cd-light", light);

      const bg = this._lyricsOpen ? "#0e0e10" : (info?.hex || (light ? "#ffffff" : "#121216"));
      const fg = this._lyricsOpen ? "#ededed" : (light ? "#16161a" : "#ededed");
      const hover = this._lyricsOpen ? "#23232d" : (light ? "#e8e8ee" : "#23232d");
      const key = `${bg}|${fg}`;
      if (this._lastTitlebarKey !== key) {
        this._lastTitlebarKey = key;
        this.bridge("/titlebar-theme", { method: "POST", body: { bg, fg, hover } });
      }
      return light;
    },

    renderPanel() {
      if (!this._panelOpen) return;
      this.syncTheme();
      const sidebarEl = document.getElementById("cd-panel-sidebar");
      const titleEl = document.getElementById("cd-panel-section-title");
      const bodyEl = document.getElementById("cd-panel-body");
      if (!sidebarEl || !titleEl || !bodyEl) return;

      if (!this.tabs.has(this._activeTab) || this.tabs.get(this._activeTab)?.hidden?.()) this._activeTab = "modules";
      const groups = new Map();
      for (const tab of this.tabs.values()) {
        if (tab.hidden?.()) continue;
        const g = tab.group || "Общие";
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(tab);
      }

      const orderedGroups = [...groups.keys()].sort((a, b) => {
        const ia = GROUP_ORDER.indexOf(a);
        const ib = GROUP_ORDER.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

      sidebarEl.innerHTML = "";
      for (const gName of orderedGroups) {
        const gWrap = document.createElement("div");
        const gTitle = document.createElement("div");
        gTitle.className = "cd-nav-group-title";
        gTitle.textContent = gName;
        gWrap.appendChild(gTitle);

        const list = document.createElement("div");
        list.className = "cd-nav-list";
        const tabs = groups.get(gName).sort((a, b) => a.order - b.order);
        for (const tab of tabs) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cd-nav-item" + (!this._searchQuery && tab.id === this._activeTab ? " active" : "");
          const iconSvg = TAB_ICONS[tab.id] || DEFAULT_TAB_ICON;
          btn.innerHTML = `<span class="cd-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${iconSvg}</svg></span><span class="cd-nav-label">${this.esc(tab.title)}</span>`;
          btn.addEventListener("click", () => {
            this.openPanel(tab.id);
          });
          list.appendChild(btn);
        }
        gWrap.appendChild(list);
        sidebarEl.appendChild(gWrap);
      }

      if (this._searchQuery) {
        titleEl.textContent = "Результаты поиска";
        this._renderSearchResults(bodyEl, this._searchQuery);
        return;
      }

      const active = this.tabs.get(this._activeTab) || this.tabs.get("modules");
      if (active) {
        titleEl.textContent = active.title;
        const mount = document.createElement("div");
        bodyEl.replaceChildren(mount);
        bodyEl.parentElement.scrollTop = 0;
        Promise.resolve().then(() => {
          if (mount.isConnected) return active.render(mount);
        }).catch(error => {
          this.log("Ошибка вкладки", this._activeTab, error);
          mount.textContent = "Не удалось загрузить вкладку. Откройте её ещё раз.";
        });
      }
    },

    boot() {
      const start = () => {
        this._injectCoreUI();
        this.syncTheme();
        this._startMonitoring();
        for (const mod of this.modules.values()) {
          if (this.isEnabled(mod.id)) this._startModule(mod);
        }
        this.log("Готово. Активных модулей:", [...this.modules.values()].filter((m) => m.active).length);
      };
      if (document.body) start();
      else document.addEventListener("DOMContentLoaded", start, { once: true });
    }
  });
