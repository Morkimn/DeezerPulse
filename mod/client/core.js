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

  function storeJsonResponse(url, data, ttl) {
    const now = Date.now();
    const cache = CD._cache;
    for (const [key, entry] of cache) {
      if (now - entry.at >= entry.ttl) cache.delete(key);
    }
    cache.delete(url);
    if (ttl > 0) cache.set(url, { at: now, ttl, data });
    if (cache.size > 256) cache.delete(cache.keys().next().value);
    return data;
  }

  async function fetchJsonResponse(url, ttl, timeout) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        credentials: "omit",
        signal: ctrl.signal,
        headers: { Accept: "application/json" }
      });
      if (res.status === 404) return storeJsonResponse(url, null, 300000);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (data?.error?.code === 800 || data?.error?.code === 801) {
        return storeJsonResponse(url, null, 300000);
      }
      return storeJsonResponse(url, data, ttl);
    } finally {
      clearTimeout(timer);
    }
  }

  const CD = (window.CleanDeezer = {
    version: window.__CLEAN_DEEZER_VERSION__ || "2.9.0",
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
      _pending: new Map(),

      async json(url, { ttl = 10 * 60 * 1000, fresh = false, timeoutMs = 9000 } = {}) {
        const parsed = new URL(url);
        if (!ALLOWED_HOSTS.has(parsed.hostname)) {
          throw new Error("Заблокированный хост: " + parsed.hostname);
        }
        url = parsed.href;
        if (!fresh) {
          const hit = CD._cache.get(url);
          if (hit) {
            CD._cache.delete(url);
            if (Date.now() - hit.at < hit.ttl) {
              CD._cache.set(url, hit);
              return hit.data;
            }
          }
        }
        const timeout = Math.max(500, Number(timeoutMs) || 9000);
        if (fresh) return fetchJsonResponse(url, ttl, timeout);
        const key = JSON.stringify([url, ttl, timeout]);
        const pending = CD.net._pending;
        if (pending.has(key)) return pending.get(key);
        const job = fetchJsonResponse(url, ttl, timeout);
        pending.set(key, job);
        try { return await job; }
        finally { pending.delete(key); }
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
        this.playbackSession = Symbol();
        return this.playbackRequest = this.playbackSession;
      },

      _paused() {
        // Cancel pending starts while keeping the current queue resumable.
        this.playbackRequest = Symbol();
        CD.emit("player:pause-request");
        return true;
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

      queueNext(ids, onFallback) {
        const p = this.raw();
        const clean = (ids || []).map(String).filter((id) => /^\d{1,12}$/.test(id));
        if (!p || !clean.length || typeof p.play !== "function") return false;
        const curIdx = Number(p.getIndexSong?.());
        const insertIndex = Number.isFinite(curIdx) && curIdx >= 0 ? curIdx + 1 : 1;
        try {
          p.play({
            type: "track",
            id: clean,
            context: { ID: clean[0], TYPE: "track_page" },
            addNext: true,
            addQueue: false,
            insertIndex,
            autoplay: false,
            radio: false
          });
          CD.diag?.("queueNext:", clean.length, "tracks at index", insertIndex);
          return true;
        } catch (err) {
          CD.diag?.("queueNext failed, falling back to queue:", err);
          const queued = this.queue(clean);
          if (queued) onFallback?.();
          return queued;
        }
      },

      pause() {
        const p = this.raw();
        if (p?.control?.pause) {
          if (p.control.pause() === false) return false;
          return this._paused();
        }
        const btn = document.querySelector('[data-testid="play_button_pause"]');
        if (btn && !btn.disabled && btn.getAttribute?.("aria-disabled") !== "true") {
          btn.click();
          return this._paused();
        }
        const audio = document.querySelector("audio");
        if (audio && !audio.paused) {
          audio.pause();
          return this._paused();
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
            return this._paused();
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

    /* ---------- Module registry ---------- */
    register(mod) {
      const entry = {
        defaultEnabled: true,
        ...mod,
        active: false
      };
      this.modules.set(entry.id, entry);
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
      document.body?.classList?.toggle("cd-light-theme", light);
      document.getElementById("cd-panel-backdrop")?.classList.toggle("cd-light", light);
      document.getElementById("cd-toast-host")?.classList.toggle("cd-light", light);
      document.getElementById("cd-pl-sort")?.classList.toggle("cd-light", light);
      document.getElementById("cd-dislike-menu")?.classList.toggle("cd-light", light);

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
