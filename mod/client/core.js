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
    version: window.__CLEAN_DEEZER_VERSION__ || "2.11.0",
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

    _scheduleSample() {
      if (this._sampleQueued) return;
      this._sampleQueued = true;
      Promise.resolve().then(() => {
        this._sampleQueued = false;
        try { this._samplePlayer(); } catch (error) { this.diag("player", error); }
      });
    },

    _bindAudioEvents(root = document) {
      if (!root) return;
      this._boundAudios ??= new WeakSet();
      const onAudio = () => this._scheduleSample();
      const audios = root.tagName === "AUDIO"
        ? [root]
        : (typeof root.querySelectorAll === "function" ? [...root.querySelectorAll("audio")] : []);
      for (const el of audios) {
        if (!el || this._boundAudios.has(el) || typeof el.addEventListener !== "function") continue;
        this._boundAudios.add(el);
        for (const ev of ["play", "pause", "ended", "volumechange", "loadedmetadata", "emptied"]) {
          el.addEventListener(ev, onAudio, { passive: true });
        }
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
        for (const rec of records) {
          for (const node of rec.addedNodes || []) {
            if (node?.nodeType === 1 && (node.tagName === "AUDIO" || node.querySelector?.("audio"))) {
              this._bindAudioEvents(node);
            }
          }
        }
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
      this._bindAudioEvents(document);
      this.every(2000, () => this.syncTheme(), true);
      const poll = () => {
        this._saving = document.hidden && this.getSetting("system:eco", true);
        this._bindAudioEvents(document);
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

    /* ---------- window.dzPlayer adapter (mounted by core/adapter.js) ---------- */
    dz: null,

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
      const scope = this.createScope ? this.createScope(mod.id) : null;
      mod._scope = scope;
      try {
        mod.setup?.(this, scope);
        mod.active = true;
        const setupMs = Date.now() - t0;
        const prev = this._moduleHealth?.get(mod.id);
        this._moduleHealth?.set(mod.id, {
          status: "active",
          setupMs,
          errors: prev?.errors || 0,
          lastError: prev?.lastError || null
        });
        this.diag(`setup ${mod.id} (${setupMs}ms)`);
      } catch (err) {
        try { scope?.dispose(); } catch (cleanup) { this.diag("scope cleanup", cleanup); }
        mod._scope = null;
        try { mod.teardown?.(this); } catch (cleanup) { this.diag("cleanup", cleanup); }
        const prev = this._moduleHealth?.get(mod.id);
        this._moduleHealth?.set(mod.id, {
          status: "error",
          setupMs: Date.now() - t0,
          errors: (prev?.errors || 0) + 1,
          lastError: { at: Date.now(), context: "setup", message: String(err?.message || err) }
        });
        this.log("Ошибка запуска модуля", mod.id, err);
      }
    },

    _stopModule(mod) {
      if (!mod.active) return;
      try {
        mod._scope?.dispose();
        mod._scope = null;
        mod.teardown?.(this);
        this.diag(`teardown ${mod.id}`);
      } catch (err) {
        this.recordModuleError?.(mod.id, "teardown", err);
      }
      mod.active = false;
      const prev = this._moduleHealth?.get(mod.id);
      if (prev) prev.status = "stopped";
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
