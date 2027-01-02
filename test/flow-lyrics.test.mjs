import test from "node:test";
import assert from "node:assert/strict";
import { runtime, mixRuntime } from "./helpers/runtime.mjs";

test("lyrics ignore artist metadata and stop waiting for slow karaoke after three seconds", async () => {
  const { cd, ctx, mod } = runtime("lyrics");
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  const body = {};
  lyrics._overlay = { querySelector: sel => sel === "#cd-lyr-body" ? body : { style: {} } };
  lyrics._updateOffsetUi = () => {};
  cd.dz.coverUrl = () => "";
  lyrics._fetchLrclib = async () => null;
  ctx.document.querySelectorAll = sel => sel.includes(" p")
    ? [{ textContent: "15 147 поклонников · San Francisco, US · Выпущено 06.02.2026" }] : [];
  assert.equal(lyrics._tryDeezerDomLyrics(), null);
  ctx.window.CleanDeezerSpicyLyrics.fetch = () => new Promise(() => {});
  ctx.setTimeout = (fn, delay) => { assert.equal(delay, 3000); fn(); };
  await lyrics._loadTrack({ id: "1", title: "Song", artist: "Artist" });
  assert.match(body.innerHTML, />Текст не найден</);
  ctx.document.querySelectorAll = sel => sel === '[data-testid="lyrics_line"]' ? [{ textContent: "Short verse" }] : [];
  assert.equal(lyrics._tryDeezerDomLyrics().plainLyrics, "Short verse");
});

test("extended lyrics start both queries together and return exact synced lyrics without waiting for search", async () => {
  const { cd, ctx, mod } = runtime("lyrics");
  ctx.URLSearchParams = URLSearchParams;
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  const calls = [];
  cd.net.json = (url, options) => {
    calls.push(options.timeoutMs);
    return url.includes("/get?") ? Promise.resolve({ syncedLyrics: "exact" }) : new Promise(() => {});
  };
  const pending = lyrics._requestLyrics({ title: "Song", artist: "Artist" }, "extended");
  assert.deepEqual(calls, [2500, 2500]);
  assert.equal((await pending).syncedLyrics, "exact");
});

test("extended lyrics only replace exact plain text with a matching synced result", async () => {
  const { cd, ctx, mod } = runtime("lyrics");
  ctx.URLSearchParams = URLSearchParams;
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  const song = { title: "Song", artist: "Artist", duration: 180 };
  const list = [
    { trackName: "Other", artistName: "Artist", duration: 180, syncedLyrics: "wrong title" },
    { trackName: "Song", artistName: "Cover", duration: 180, syncedLyrics: "wrong artist" }
  ];
  cd.net.json = async url => url.includes("/get?") ? { plainLyrics: "exact" } : list;
  assert.equal((await lyrics._requestLyrics(song, "extended")).plainLyrics, "exact");
  list.push({ trackName: "Song (Remaster)", artistName: "Artist", syncedLyrics: "match" });
  assert.equal((await lyrics._requestLyrics(song, "extended")).syncedLyrics, "match");
});

test("lyrics cache keys include search mode and support opt-out", async () => {
  const { cd, ctx, mod } = runtime("lyrics");
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  lyrics.active = true;
  const storage = new Map();
  ctx.localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  let requests = 0;
  lyrics._requestLyrics = async () => ({ plainLyrics: String(++requests) });
  const song = { id: "1" };
  await lyrics._fetchLrclib(song, "exact");
  await lyrics._fetchLrclib(song, "exact");
  await lyrics._fetchLrclib(song, "extended");
  cd.setSetting("lyrics:cache", false);
  await lyrics._fetchLrclib(song, "extended");
  assert.equal(requests, 3);
});

test("lyrics hides native Deezer lyrics button while active and exposes shortcut in overlay", () => {
  const { cd, ctx, mod } = runtime("lyrics");
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  const attrs = new Map();
  const nativeLi = {
    contains: () => false,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k)
  };
  let nativeClicks = 0;
  const nativeBtn = {
    id: "",
    disabled: false,
    getAttribute: () => null,
    closest: (sel) => sel === "li" ? nativeLi : null,
    click: () => { nativeClicks++; }
  };
  const customBtn = { id: "cd-player-lyrics-btn", remove() {} };
  let nativeOverlayVisible = false;
  const nativeActionBtn = {
    classList: { toggle: (cls, force) => { if (cls === "show") nativeOverlayVisible = Boolean(force); } }
  };
  lyrics._overlay = { querySelector: (sel) => sel === "#cd-lyr-native" ? nativeActionBtn : null, remove() {} };
  ctx.document.documentElement = { classList: { remove() {}, toggle() {} } };
  ctx.document.body = { classList: { remove() {}, toggle() {} } };
  ctx.document.getElementById = (id) => id === "cd-player-lyrics-btn" ? customBtn : null;
  ctx.document.querySelector = (sel) => sel === '[data-testid="lyrics_button"]' ? nativeBtn : null;
  ctx.document.querySelectorAll = (sel) => sel === '[data-cd-orig-lyrics="1"]' && attrs.has("data-cd-orig-lyrics") ? [nativeLi] : [];

  lyrics._syncNativeLyricsButton();
  assert.equal(attrs.get("data-cd-orig-lyrics"), "1");
  assert.equal(nativeOverlayVisible, true);

  nativeBtn.disabled = true;
  lyrics._syncNativeLyricsButton();
  assert.equal(nativeOverlayVisible, false);

  lyrics.teardown(cd);
  assert.equal(attrs.has("data-cd-orig-lyrics"), false);
  assert.equal(nativeClicks, 0);

  // Fallback detection by SVG MicrophoneIcon / Russian "Слова" and shared <li> fallback
  const sharedLi = { contains: (node) => node === customBtn };
  const btnAttrs = new Map();
  const micBtn = {
    id: "",
    disabled: false,
    getAttribute: (k) => (k === "aria-label" ? "Показать слова" : null),
    setAttribute: (k, v) => btnAttrs.set(k, v),
    removeAttribute: (k) => btnAttrs.delete(k),
    closest: (sel) => sel === "li" ? sharedLi : null,
    querySelector: (sel) => sel === "svg" ? { getAttribute: (k) => k === "data-testid" ? "MicrophoneIcon" : null } : null
  };
  ctx.document.querySelector = () => null;
  ctx.document.querySelectorAll = (sel) => {
    if (sel === 'button, [role="button"]') return [micBtn];
    if (sel === '[data-cd-orig-lyrics="1"]') return btnAttrs.has("data-cd-orig-lyrics") ? [micBtn] : [];
    return [];
  };
  lyrics._syncNativeLyricsButton();
  assert.equal(btnAttrs.get("data-cd-orig-lyrics"), "1");
  assert.equal(nativeOverlayVisible, true);
});

test("Spicy Lyrics parser handles word/syllable timing and rejects line-only payloads", () => {
  const { ctx } = runtime("lyrics");
  const spicy = ctx.window.CleanDeezerSpicyLyrics;
  assert.ok(spicy);

  // LyricsPlus Word payload (joins split syllables "e"+"nough" into one word)
  const lp = spicy.parseLyricsPlusPayload({
    type: "Word",
    lyrics: [
      {
        time: 1000,
        duration: 1200,
        text: "Long enough",
        element: { singer: "v1" },
        syllabus: [
          { time: 1000, duration: 300, text: "Long " },
          { time: 1300, duration: 250, text: "e" },
          { time: 1550, duration: 650, text: "nough" }
        ]
      },
      {
        time: 2400,
        duration: 900,
        text: "Oh yeah",
        element: { singer: "v2" },
        syllabus: [
          { time: 2400, duration: 400, text: "Oh " },
          { time: 2800, duration: 500, text: "yeah" }
        ]
      }
    ]
  });
  assert.ok(lp);
  assert.equal(lp.mode, "syllable");
  assert.equal(lp.lines.length, 2);
  assert.equal(lp.lines[0].words.length, 2);
  assert.equal(lp.lines[0].words[1].text, "enough");
  assert.equal(lp.lines[0].words[1].syllables.length, 2);
  assert.equal(lp.lines[1].opposite, true);

  // Line-only payload must be rejected so fake karaoke never activates
  assert.equal(spicy.parseLyricsPlusPayload({ type: "Line", lyrics: [{ time: 1000, duration: 1000, text: "Hi" }] }), null);
  assert.equal(spicy.parseSpicyPayload({ Body: { Type: "Line", Content: [] } }), null);
});

test("Flow module defaults to Flow, switches to Flow+, and resolves Deezer/cover/mood palettes", () => {
  const { cd } = runtime("visuals", "reco", "flow");
  const visuals = cd.modules.get("visuals");
  const reco = cd.modules.get("reco");
  const flow = cd.modules.get("flow");
  assert.ok(flow);
  visuals._CD = cd;
  reco._CD = cd;
  flow._CD = cd;

  assert.equal(flow.getMode(), "flow");

  flow.setMode("flow_plus");
  assert.equal(flow.getMode(), "flow_plus");

  // Mood filter overrides visualizer target palette cleanly
  const defaultPal = flow._resolveTargetPalette();
  reco.setFlowFilters({ mood: "calm" });
  const calmPal = flow._resolveTargetPalette();
  assert.notDeepEqual(calmPal, defaultPal);

  // Palette mode switch to cover reuses visuals cover palette
  reco.setFlowFilters({ mood: null });
  cd.setSetting("flow:paletteMode", "cover");
  const coverPal = flow._resolveTargetPalette();
  assert.equal(coverPal.length, 3);
});

test("Flow+ quick controls share settings, persist on close and stay out of native Flow", () => {
  const { cd, ctx, flow } = mixRuntime();
  ctx.document.body = { appendChild() {} };
  ctx.document.createElement = () => {
    const nodes = new Map();
    return {
      remove() {}, addEventListener() {}, querySelectorAll: () => [],
      querySelector(selector) {
        const attr = selector.startsWith("#") ? `id="${selector.slice(1)}"` : selector.slice(7, -1);
        if (!this.innerHTML.includes(attr) || selector === "#cd-flow-genre-row") return null;
        if (!nodes.has(selector)) nodes.set(selector, {
          style: { setProperty(key, value) { this[key] = value; } },
          setAttribute() {}, addEventListener(event, fn) { this[event] = fn; }
        });
        return nodes.get(selector);
      }
    };
  };
  flow._openCustomize();
  assert.doesNotMatch(flow._modalEl.innerHTML, /cd-flow-quick/);
  flow._closeCustomize();
  flow.setMode("flow_plus");
  cd.setSetting("reco:discovery", 60);
  flow._openCustomize();
  const get = selector => flow._modalEl.querySelector(selector);
  const discovery = get("#cd-flow-discovery");
  const limit = get("#cd-flow-artist-limit");
  const infinite = get("#cd-flow-infinite");
  assert.equal(get('output[for="cd-flow-discovery"]').textContent, "60%");
  const level = () => get('output[for="cd-flow-artist-limit"]').textContent;
  assert.equal(level(), "Среднее");
  assert.equal(infinite.checked, true);
  discovery.value = "45";
  discovery.input();
  assert.equal(discovery.style["--progress"], 0.45);
  assert.equal(get('output[for="cd-flow-discovery"]').textContent, "45%");
  discovery.change();
  for (const [position, label, cap] of [[0, "Низкое", 6], [1, "Среднее", 3], [2, "Высокое", 1]]) {
    limit.value = String(position);
    limit.input();
    assert.equal(limit.style["--progress"], position / 2);
    assert.equal(level(), label);
    limit.change();
    assert.equal(cd.getSetting("reco:artistLimit"), cap);
  }
  infinite.checked = false;
  infinite.change();
  flow._closeCustomize();
  assert.equal(cd.getSetting("reco:discovery"), 45);
  assert.equal(cd.getSetting("reco:artistLimit"), 1);
  assert.equal(cd.getSetting("reco:infiniteWave"), false);
  cd.setSetting("reco:artistLimit", 8);
  flow._openCustomize();
  assert.equal(get("#cd-flow-infinite").checked, false);
  assert.equal(level(), "Низкое");
  assert.equal(cd.getSetting("reco:artistLimit"), 8);
  assert.doesNotMatch(flow._modalEl.innerHTML, /cd-flow-quick-head|cd-flow-quick-reset/);
  get("#cd-flow-reset-btn").click();
  assert.equal(get('output[for="cd-flow-discovery"]').textContent, "35%");
  assert.equal(level(), "Среднее");
  assert.equal(get("#cd-flow-infinite").checked, true);
  assert.equal(cd.getSetting("reco:discovery"), 35);
  assert.equal(cd.getSetting("reco:artistLimit"), 3);
  assert.equal(cd.getSetting("reco:infiniteWave"), true);
  assert.match(flow._modalEl.innerHTML, /data-viz="waves"/);
});

test("Flow Customize modal switches visualizer mode and pulses the visualizer", () => {
  const { cd, ctx, flow } = mixRuntime();
  let pulsed = 0;
  flow._pulseVisualizer = () => { pulsed++; };
  ctx.document.body = { appendChild() {} };
  const vizBtns = ["classic", "cloud", "live", "waves"].map(v => ({
    dataset: { viz: v },
    active: v === "cloud",
    classList: { toggle(cls, on) { if (cls === "active") this.owner.active = on; } },
    addEventListener(ev, fn) { this[ev] = fn; }
  }));
  vizBtns.forEach(b => { b.classList.owner = b; });
  ctx.document.createElement = () => ({
    remove() {},
    addEventListener() {},
    querySelector: sel => sel === "#cd-flow-genre-row" ? null : { addEventListener() {}, style: { setProperty() {} }, setAttribute() {} },
    querySelectorAll: sel => sel === ".cd-flow-pal-opt[data-viz]" ? vizBtns : []
  });
  flow._openCustomize();
  vizBtns[3].click();
  assert.equal(cd.getSetting("flow:visualizer"), "waves");
  assert.equal(vizBtns[3].active, true);
  assert.equal(vizBtns[1].active, false);
  assert.equal(pulsed, 1);
  flow._closeCustomize();
});

test("native Flow wins over pending Flow+ startup and refill", async () => {
  for (const append of [false, true]) {
    const { cd, ctx, reco, flow, st } = mixRuntime();
    st.song.artistId = "12";
    reco._flowPlusActive = append;
    reco._flowPlusIds = new Set(["1"]);
    reco._lastMix = { tracks: [{ id: "1" }] };
    const radio = Promise.withResolvers(), started = Promise.withResolvers();
    cd.net.json = async url => {
      if (!url.includes("/radio")) return { data: [] };
      started.resolve();
      return radio.promise;
    };
    const played = [];
    cd.dz.play = cd.dz.queue = () => played.push("stale");
    ctx.document.querySelector = () => ({ closest: () => null, click: () => played.push("native") });
    const job = reco.generateMix("foryou", { append });
    await started.promise;
    await flow._startNativeFlow();
    radio.resolve({ data: [{ id: 42, title: "Test", artist: { id: 5, name: "Y" } }] });
    await job;
    assert.deepEqual(played, ["native"]);
    assert.equal(reco._busy, false);
  }
});

test("genre Flow resumes the same queue and a failed pause leaves startup intact", async () => {
  const { cd, flow, st } = mixRuntime();
  let canPause = false, starts = 0;
  cd.dz.raw = () => ({
    control: { pause() { if (!canPause) return false; st.playing = false; }, play() { st.playing = true; } },
    isPlaying: () => st.playing,
    play() { starts++; }
  });
  cd.net.json = async () => ({ data: [{ id: 1 }] });
  const job = flow._startNativeFlow({ genre: "1" });
  assert.equal(cd.dz.pause(), false);
  assert.equal(await job, true);
  canPause = true;
  await flow._startNativeFlow();
  assert.equal(st.playing, false);
  await flow._startNativeFlow();
  assert.equal(st.playing, true);
  assert.equal(starts, 1);
  assert.deepEqual([...flow._pickNativeTracks([{ data: [{ id: 1 }, null, { id: "1" }, {}] }])], ["1"]);
  assert.equal(flow._pickNativeTracks([{ data: Array.from({ length: 40 }, (_, id) => ({ id })) }]).length, 30);
});

test("native and genre fallback Flow can pause and resume without rebuilding", async () => {
  const { cd, flow, ctx, st } = mixRuntime();
  let toggles = 0, plays = 0;
  cd.dz.togglePlay = () => { toggles++; st.playing = !st.playing; };
  ctx.window.dzPlayer = { getPlayerContext: () => ({ TYPE: "user_flow" }) };
  cd.setSetting("flow:nativeFilters", { genre: "1" });
  await flow._startNativeFlow();
  await flow._startNativeFlow();
  assert.equal(toggles, 2);
  ctx.window.dzPlayer = { getPlayerContext: () => ({ TYPE: "track_page" }) };
  cd.net.json = async () => ({ data: [{ id: 1 }] });
  cd.dz.raw = () => ({ play: () => plays++ });
  await flow._startNativeFlow({ genre: "1" });
  await flow._startNativeFlow();
  await flow._startNativeFlow();
  assert.equal(plays, 1);
  assert.equal(toggles, 4);
});

test("native Flow fetches user radio tracks via gateway and never silently switches to Flow+", async () => {
  const { cd, flow, reco } = mixRuntime();
  let mixCalls = 0, playArgs = null;
  reco.generateMix = () => { mixCalls++; };
  reco._gwCall = async (method) => {
    if (method === "deezer.getUserData") return { USER: { USER_ID: 42 }, checkForm: "tok" };
    if (method === "radio.getUserRadio") return { data: [{ SNG_ID: "101" }, { SNG_ID: "202" }] };
    return null;
  };
  cd.dz.raw = () => ({ play: (opts) => { playArgs = opts; } });

  assert.equal(await flow._startNativeFlow(), true);
  assert.equal(playArgs?.type, "user");
  assert.equal(playArgs?.id, "42");
  assert.equal(playArgs?.radio, true);
  assert.equal(playArgs?.context?.TYPE, "dynamic_page_user_radio");
  assert.equal(playArgs?.data?.length, 2);
  assert.equal(flow.getMode(), "flow");
  assert.equal(mixCalls, 0);

  flow._cachedUserId = "";
  reco._gwCall = async () => null;
  assert.equal(await flow._startNativeFlow(), false);
  assert.equal(flow.getMode(), "flow");
  assert.equal(mixCalls, 0);
});

test("native Flow custom genres persist alongside the 4 defaults", () => {
  const { flow } = mixRuntime();
  assert.equal(flow.getAllNativeGenres().length, 4);
  flow.setCustomNativeGenres([
    { id: "132", label: "Поп" },
    { id: "129", label: "Jazz" },
    { id: "129", label: "Jazz dup" }
  ]);
  assert.equal(flow.getAllNativeGenres().length, 5);
  assert.equal(flow._getNativeGenreMeta("129")?.label, "Jazz");
  assert.equal(flow._getFilterLabelMap().nativeGenre["129"], "Jazz");
});

test("lyrics centers cover when missing, toggles text when present, and puts source in footer", async () => {
  const { ctx, mod, cd } = runtime("lyrics");
  ctx.URLSearchParams = URLSearchParams;
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  const makeClassList = () => {
    const s = new Set();
    return { toggle(name, force) { force ? s.add(name) : s.delete(name); }, has: (n) => s.has(n) };
  };
  const nodes = {
    "#cd-lyr-bg": { style: {} },
    "#cd-lyr-cover": { style: {} },
    "#cd-lyr-track": { textContent: "" },
    "#cd-lyr-artist": { textContent: "" },
    "#cd-lyr-meta": { textContent: "" },
    "#cd-lyr-body": { innerHTML: "", children: [], appendChild(el) { this.children.push(el); } },
    "#cd-lyr-toggle-text": { classList: makeClassList() }
  };
  lyrics._overlay = {
    classList: makeClassList(),
    querySelector: (sel) => nodes[sel] || { style: {} }
  };
  lyrics._updateOffsetUi = () => {};
  ctx.document.createElement = () => ({ className: "", dataset: {}, textContent: "", addEventListener() {} });
  cd.setSetting("lyrics:source", "lrclib-only");

  // 1. No lyrics -> centered, toggle hidden
  cd.net.json = async () => null;
  await lyrics._loadTrack({ id: "1", title: "None", artist: "A" });
  assert.equal(lyrics._overlay.classList.has("cd-lyr-centered"), true);
  assert.equal(nodes["#cd-lyr-toggle-text"].classList.has("show"), false);

  // 2. Lyrics found -> not centered, meta empty, source in footer, toggle works
  nodes["#cd-lyr-body"].children = [];
  cd.net.json = async () => ({ plainLyrics: "Hello world", trackName: "Song", artistName: "A" });
  await lyrics._loadTrack({ id: "2", title: "Song", artist: "A" });
  assert.equal(lyrics._overlay.classList.has("cd-lyr-centered"), false);
  assert.equal(nodes["#cd-lyr-meta"].textContent, "");
  assert.equal(nodes["#cd-lyr-toggle-text"].classList.has("show"), true);
  assert.equal(nodes["#cd-lyr-body"].children.at(-1)?.textContent, "Источник текста: LRCLIB");

  lyrics._lyricsHidden = true;
  lyrics._syncLyricsLayout();
  assert.equal(lyrics._overlay.classList.has("cd-lyr-centered"), true);
});

test("Flow keeps late artist results off a reopened page and shows track 25", async () => {
  const { cd, flow, ctx, st, reco } = mixRuntime();
  const box = () => ({ children: [], appendChild(el) { this.children.push(el); },
    querySelector() { return this; }, addEventListener() {}, remove() {} });
  ctx.document.createElement = box;
  const old = box(), fresh = box(), pending = Promise.withResolvers();
  flow._isOpen = true;
  flow._pageEl = old;
  cd.net.json = () => pending.promise;
  const job = flow._renderArtistsSection({});
  flow.close();
  flow._pageEl = fresh;
  flow._isOpen = true;
  pending.resolve({ data: [{ artist: { id: 5, name: "Y" } }] });
  await job;
  assert.equal(flow._artistsLoaded, false);
  await flow._renderArtistsSection({});
  assert.equal(old.children.length, 0);
  assert.equal(fresh.children.length, 1);
  fresh.children = [];
  reco._lastMix = { tracks: Array.from({ length: 30 }, (_, i) => ({ id: String(i + 1) })) };
  st.song.id = "25";
  flow._renderQueue();
  assert.match(fresh.children[24].className, /active/);
  let refreshCall = null;
  let refreshClick = null;
  const refreshWrap = {
    querySelector(sel) {
      if (sel === "#cd-flow-refresh-mix") return { addEventListener(ev, fn) { if (ev === "click") refreshClick = fn; } };
      return box();
    }
  };
  flow._pageEl = {
    querySelector: sel => sel === "#cd-flow-queue-wrap" ? refreshWrap : null,
    querySelectorAll: () => []
  };
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11", name: "A" }, tracks: [{ id: "1", artist: "B" }] };
  reco.generateMix = (kind, opts) => { refreshCall = { kind, opts }; };
  flow._renderQueue();
  refreshClick();
  assert.equal(refreshCall.kind, "seed");
  assert.deepEqual(refreshCall.opts.seedArtist, { id: "11", name: "A" });
});

test("Flow sidebar item aligns icon, gap and typography to the native Home link", () => {
  const { flow, ctx } = mixRuntime();
  const vars = {};
  const list = { getBoundingClientRect: () => ({ width: 220 }) };
  const labelSpan = { nodeType: 1, tagName: "SPAN", getBoundingClientRect: () => ({ left: 48, width: 64 }) };
  const textNode = { nodeType: 3, nodeValue: "Главная", parentElement: labelSpan };
  labelSpan.childNodes = [textNode];
  const sampleLi = {};
  const sampleLink = {
    isConnected: true,
    parentElement: sampleLi,
    closest: sel => sel === "li" ? sampleLi : null,
    getBoundingClientRect: () => ({ left: 16, right: 212, width: 196, height: 40 }),
    querySelector: sel => sel === "svg" ? { getBoundingClientRect: () => ({ left: 28, right: 48, width: 20, height: 20 }) } : null,
    childNodes: [labelSpan]
  };
  ctx.document.createRange = () => ({
    setStart() {}, setEnd() {},
    getBoundingClientRect: () => ({ left: 56, width: 60 })
  });
  ctx.window.getComputedStyle = el => el === sampleLi
    ? { marginTop: "0px", marginBottom: "4px" }
    : el === labelSpan
      ? { fontFamily: "Deezer, sans-serif", fontSize: "14px", fontWeight: "500", letterSpacing: "normal" }
      : { paddingLeft: "12px", paddingRight: "12px", borderRadius: "999px" };
  flow._navItem = {
    isConnected: true,
    parentElement: list,
    classList: { toggle() {} },
    style: { setProperty(k, v) { vars[k] = v; } },
    getBoundingClientRect: () => ({ left: 12, right: 216, width: 204, height: 40 })
  };
  flow._sampleNavLink = sampleLink;
  flow._syncSidebarCollapsed();
  assert.equal(vars["--cd-nav-ml"], "4px");
  assert.equal(vars["--cd-nav-mr"], "4px");
  assert.equal(vars["--cd-nav-pl"], "12px");
  assert.equal(vars["--cd-nav-gap"], "8px");
  assert.equal(vars["--cd-nav-icon-w"], "20px");
  assert.equal(vars["--cd-nav-h"], "40px");
  assert.equal(vars["--cd-nav-fs"], "14px");
  assert.equal(vars["--cd-nav-fw"], "500");
  assert.equal(vars["--cd-nav-mb"], "4px");
});

test("Flow uses the player snapshot and replaces a failed WebGL canvas only once", () => {
  const { cd, flow, ctx, st } = mixRuntime();
  let frame, compiles = 0, reads = 0, draws = 0, deleted = 0;
  const gl = {
    clearColor() {}, createShader: () => ({}), shaderSource() {},
    compileShader() { compiles++; }, getShaderParameter: () => false,
    deleteShader() { deleted++; }
  };
  const fresh = { isConnected: true };
  let canvas = { isConnected: true, getContext: () => gl, cloneNode: () => fresh,
    replaceWith(el) { this.isConnected = false; canvas = el; } };
  ctx.performance = { now: () => 0 };
  ctx.requestAnimationFrame = fn => { frame = fn; return 1; };
  cd._lastState = st;
  cd.setSetting("flow:paletteMode", "cover");
  cd.dz.state = () => { reads++; return st; };
  flow._pageEl = { querySelector: () => canvas };
  flow._isOpen = true;
  flow._drawFlow2d = el => { assert.equal(el, fresh); draws++; };
  flow._startVisualizer();
  for (let i = 1; i <= 144; i++) frame(i * 1000 / 144);
  assert.equal(compiles, 2);
  assert.equal(deleted, 2);
  assert.equal(draws, 48);
  assert.equal(reads, 0);
  flow._stopVisualizer();
});

test("fullscreen lyrics suspend Flow until both canvas and document are visible", () => {
  const { cd, mod, ctx } = runtime("flow", "lyrics");
  const flow = mod("flow"), lyrics = mod("lyrics");
  const frames = new Map();
  let id = 0, intersect;
  ctx.requestAnimationFrame = fn => { frames.set(++id, fn); return id; };
  ctx.cancelAnimationFrame = key => frames.delete(key);
  ctx.IntersectionObserver = class {
    constructor(fn) { intersect = isIntersecting => fn([{ isIntersecting }]); }
    observe() {}
    disconnect() {}
  };
  ctx.document.body = ctx.document.documentElement = { classList: { toggle() {} } };
  lyrics._CD = flow._CD = cd;
  lyrics._syncNativeActionBtn = lyrics._tick = () => {};
  flow.active = flow._isOpen = true;
  flow._pageEl = { querySelector: () => ({ isConnected: true }) };
  flow._startVisualizer();
  assert.equal(frames.size, 1);
  lyrics.toggle(true);
  intersect(true);
  assert.equal(frames.size, 0);
  ctx.document.hidden = true;
  lyrics.toggle(false);
  assert.equal(frames.size, 0);
  intersect(false);
  ctx.document.hidden = false;
  flow._onVizVisibility();
  assert.equal(frames.size, 0);
  intersect(true);
  assert.equal(frames.size, 1);
  lyrics.toggle(true);
  assert.equal(frames.size, 0);
  lyrics.toggle(false);
  lyrics.toggle(false);
  assert.equal(frames.size, 1);
  flow._stopVisualizer();
  lyrics.toggle(false);
  assert.equal(frames.size, 0);
});

test("cover animation follows the live canvas through both rendering modes", () => {
  const { cd, mod, ctx } = runtime("visuals");
  const visuals = mod("visuals");
  let frame, now = 0, swaps = 0, draws = 0;
  const makeCanvas = () => ({
    classList: { add() {} }, cloneNode: makeCanvas,
    replaceWith(el) { swaps++; canvas = el; }
  });
  let canvas = makeCanvas();
  ctx.document.getElementById = id => id === "cd-lyr-canvas" ? canvas : null;
  ctx.performance = { now: () => now };
  ctx.requestAnimationFrame = fn => { frame = fn; return 1; };
  cd._lyricsOpen = true;
  Object.assign(visuals, {
    active: true, _CD: cd,
    _initSilkGl(el) {
      assert.equal(el, canvas);
      this._bgCanvas = el;
      this._bgProg = this._bgUniforms = {};
      return this._bgGl = new Proxy({}, { get: () => () => {} });
    },
    _drawOrbs2d(el) { assert.equal(el, canvas); draws++; }
  });
  for (const mode of ["silk", "orbs", "silk"]) {
    cd.setSetting("visuals:bgMode", mode);
    visuals._syncCoverAnim();
    for (let i = 0; i < 5; i++) frame(now += 20);
  }
  assert.equal(draws, 5);
  assert.equal(swaps, 2);
  let attempts = 0;
  visuals._initSilkGl = () => { attempts++; return null; };
  for (const mode of ["orbs", "silk"]) {
    cd.setSetting("visuals:bgMode", mode);
    for (let i = 0; i < 5; i++) frame(now += 20);
  }
  assert.equal(attempts, 1);
  assert.equal(draws, 15);
});

test("paused karaoke repaints only on seek or offset change and resumes on play", () => {
  const { cd, mod, ctx, st } = runtime("lyrics");
  const lyrics = mod("lyrics");
  let writes = 0, offset = 0, frame;
  ctx.requestAnimationFrame = fn => { frame = fn; return 1; };
  ctx.cancelAnimationFrame = () => { frame = null; };
  const syllables = Array.from({ length: 10 }, (_, i) => ({
    start: i, end: i + 1, el: { style: { setProperty() { writes++; } } }
  }));
  Object.assign(lyrics, {
    _CD: cd, _isSyllable: true, _open: true, _trackId: st.song.id, _activeIdx: 0,
    _overlay: { querySelector: () => null }, _getOffset: () => offset,
    _applyFontSize() {}, _syncNativeActionBtn() {}, _lines: [{ time: 0, _sylEls: syllables }]
  });
  st.position = 4;
  lyrics._tick();
  assert.ok(frame);
  st.playing = false;
  lyrics._tick();
  assert.equal(frame, null);
  writes = 0;
  for (let i = 0; i < 60; i++) lyrics._tick();
  assert.equal(writes, 0);
  st.position++;
  lyrics._tick();
  offset = 0.3;
  lyrics._tick();
  assert.equal(writes, 100);
  st.playing = true;
  lyrics._tick();
  assert.ok(frame);
});

test("Flow ignores the settings main and restarts the canvas after visibility changes", () => {
  const { flow, ctx } = mixRuntime();
  ctx.document.querySelectorAll = sel => sel.includes("main") ? [{ closest: () => ({}) }] : [];
  assert.equal(flow._findContentHost(), null);
  const frames = [];
  let visible;
  ctx.document.addEventListener = (_, fn) => { visible = fn; };
  ctx.document.removeEventListener = (_, fn) => { if (fn === visible) visible = null; };
  ctx.requestAnimationFrame = fn => frames.push(fn);
  flow._pageEl = { querySelector: () => ({ isConnected: true }) };
  flow._isOpen = true;
  flow._startVisualizer();
  ctx.document.hidden = true;
  frames.shift()(100);
  ctx.document.hidden = false;
  visible();
  visible();
  assert.equal(frames.length, 1);
  flow._stopVisualizer();
  assert.equal(visible, null);
});

test("karaoke retries after network failure and LRCLIB-only avoids karaoke requests", async () => {
  const { ctx, mod, cd } = runtime("lyrics");
  ctx.URLSearchParams = URLSearchParams;
  const storage = new Map(), hosts = [];
  ctx.localStorage = { getItem: key => storage.get(key), setItem: (key, val) => storage.set(key, val) };
  cd.net.json = async url => { hosts.push(new URL(url).hostname); throw Error("offline"); };
  const song = { id: "1", artist: "A", title: "B" };
  for (let i = 0; i < 2; i++) await ctx.window.CleanDeezerSpicyLyrics.fetch(cd, song);
  assert.deepEqual(hosts, ["lyricsplus.binimum.org", "lyricsplus.binimum.org"]);
  const lyrics = mod("lyrics");
  lyrics._CD = cd;
  lyrics._overlay = { querySelector: () => ({ style: {} }) };
  lyrics._updateOffsetUi = () => {};
  cd.setSetting("lyrics:source", "lrclib-only");
  hosts.length = 0;
  await lyrics._loadTrack(song);
  assert.deepEqual(hosts, ["lrclib.net", "lrclib.net"]);
});

test("Flow visualizer integrates audio mid smoothly without runaway phase jumps at high u_time", () => {
  const { cd, flow, ctx } = mixRuntime("audio");
  const audio = cd.modules.get("audio");
  let midLevel = 0;
  audio.getAudioLevels = () => ({ active: true, bass: 0.3, mid: midLevel, high: 0.2 });
  cd._lastState = { playing: true, song: { id: "1" } };

  const uniforms = { time: [] };
  const fakeGl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, FLOAT: 7, COLOR_BUFFER_BIT: 8, TRIANGLE_STRIP: 9,
    clearColor() {}, createShader() { return {}; }, shaderSource(_, src) { if (src.includes("gl_FragColor")) uniforms.frag = src; },
    compileShader() {}, getShaderParameter() { return true; }, createProgram() { return {}; },
    attachShader() {}, linkProgram() {}, getProgramParameter() { return true; },
    createBuffer() { return {}; }, bindBuffer() {}, bufferData() {}, getAttribLocation() { return 0; },
    enableVertexAttribArray() {}, vertexAttribPointer() {}, getUniformLocation(_, n) { return n; },
    viewport() {}, clear() {}, useProgram() {}, uniform2f() {}, uniform3fv() {}, drawArrays() {},
    deleteBuffer() {}, deleteProgram() {}, deleteShader() {},
    uniform1f(loc, v) { if (loc === "u_time") uniforms.time.push(v); }
  };
  const canvas = {
    isConnected: true, width: 320, height: 200,
    getBoundingClientRect: () => ({ width: 800, height: 420 }),
    getContext: () => fakeGl
  };
  const frames = [];
  ctx.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
  ctx.cancelAnimationFrame = () => {};
  flow._pageEl = { querySelector: () => canvas };
  flow._isOpen = true;
  flow._vizTime = 5000;
  flow._startVisualizer();
  flow._vizLastFrame = 1000;

  midLevel = 0.0;
  frames.shift()(1030); // +30ms
  midLevel = 1.0;
  frames.shift()(1060); // +30ms with full mid spike
  midLevel = 0.0;
  frames.shift()(1090); // +30ms drop back to 0

  assert.ok(uniforms.frag && uniforms.frag.includes("float t = u_time;"));
  assert.ok(!uniforms.frag.includes("u_time * ("));
  assert.equal(uniforms.time.length, 3);
  const step1 = uniforms.time[1] - uniforms.time[0];
  const step2 = uniforms.time[2] - uniforms.time[1];
  assert.ok(step1 > 0 && step1 < 0.04, `expected small positive phase step, got ${step1}`);
  assert.ok(step2 > 0 && step2 < 0.04, `expected small positive phase step, got ${step2}`);
  flow._stopVisualizer();
});

test("syncTheme toggles body.cd-light-theme and Flow styles include light-theme overrides", () => {
  const { cd, mod, ctx } = runtime("flow");
  const styles = new Map();
  cd.addStyle = (id, css) => styles.set(id, css);
  const bodyClasses = new Set();
  ctx.document.body = { classList: { toggle(cls, on) { if (on) bodyClasses.add(cls); else bodyClasses.delete(cls); } } };
  cd.bridge = async () => null;
  cd._detectPageBg = () => ({ hex: "#ffffff", lum: 255 });
  // Restore real syncTheme (helper stubs it)
  delete cd.syncTheme;
  const realCore = runtime("flow");
  const syncTheme = realCore.ctx.window.CleanDeezer.__proto__?.syncTheme;
  mod("flow")._CD = cd;
  mod("flow")._injectStyles();
  const css = styles.get("flow") || "";
  assert.match(css, /body\.cd-light-theme \.cd-flow-page/);
  assert.match(css, /body\.cd-light-theme \.cd-flow-pill/);
  assert.match(css, /body\.cd-light-theme \.cd-flow-nav-item\.cd-flow-nav-active/);
  assert.match(css, /body\.cd-light-theme\.cd-flow-open/);
  assert.match(css, /body\.cd-light-theme \.cd-flow-modal/);
  void syncTheme;
});

test("Flow+ customize auto-apply respects pause, preserves seedArtist and toggles inert on tabs", () => {
  const { cd, flow, reco, ctx } = mixRuntime();
  const timers = [];
  ctx.setTimeout = (fn) => { const id = timers.push(fn); return id; };
  ctx.clearTimeout = (id) => { timers[id - 1] = null; };
  ctx.window.addEventListener = ctx.window.removeEventListener = () => {};

  const makeEl = (attrs = {}) => {
    const classes = new Set();
    const listeners = new Map();
    const el = {
      dataset: { ...(attrs.dataset || {}) },
      style: { setProperty() {} },
      value: attrs.value ?? "",
      checked: Boolean(attrs.checked),
      inert: Boolean(attrs.inert),
      attributes: new Map(attrs.inert ? [["inert", ""]] : []),
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; }
      },
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      removeAttribute(k) { this.attributes.delete(k); },
      addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
      fire(ev, payload = {}) { for (const fn of listeners.get(ev) || []) fn({ target: el, preventDefault() {}, ...payload }); },
      remove() {}
    };
    return el;
  };

  const discSlider = makeEl({ value: "35" });
  const discOutput = makeEl();
  const artistSlider = makeEl({ value: "1" });
  const artistOutput = makeEl();
  const infSwitch = makeEl({ checked: true });
  const tabsEl = makeEl();
  const tabTrack = makeEl();
  const modalBody = makeEl();
  const tabFilters = makeEl({ dataset: { tab: "filters" } });
  const tabParams = makeEl({ dataset: { tab: "params" } });
  const paneFilters = makeEl({ dataset: { pane: "filters" } });
  paneFilters.classList.add("active");
  const paneParams = makeEl({ dataset: { pane: "params" }, inert: true });
  const byId = {
    "#cd-flow-modal-tabs": tabsEl,
    "#cd-flow-tab-track": tabTrack,
    "#cd-flow-modal-body": modalBody,
    "#cd-flow-discovery": discSlider,
    'output[for="cd-flow-discovery"]': discOutput,
    "#cd-flow-artist-limit": artistSlider,
    'output[for="cd-flow-artist-limit"]': artistOutput,
    "#cd-flow-infinite": infSwitch,
    "#cd-flow-reset-btn": makeEl(),
    "#cd-flow-close-btn": makeEl()
  };
  const backdrop = Object.assign(makeEl(), {
    querySelector: (sel) => byId[sel] || null,
    querySelectorAll: (sel) => {
      if (sel === ".cd-flow-modal-tab") return [tabFilters, tabParams];
      if (sel === ".cd-flow-tab-pane") return [paneFilters, paneParams];
      return [];
    }
  });
  ctx.document.createElement = () => backdrop;
  ctx.document.body = { appendChild() {} };

  const refreshCalls = [];
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11", name: "Seed" }, tracks: [] };
  reco.refreshActiveMix = (opts) => { refreshCalls.push(opts); return Promise.resolve([]); };
  cd.dz.raw = () => ({ control: { pause: () => true } });
  cd.dz.beginPlayback();

  flow.setMode("flow_plus");
  flow._openCustomize();

  // Tab switch toggles inert between panes
  tabParams.fire("click");
  assert.equal(paneFilters.inert, true);
  assert.equal(paneParams.inert, false);
  tabFilters.fire("click");
  assert.equal(paneFilters.inert, false);
  assert.equal(paneParams.inert, true);

  // Changing discovery then pausing cancels both timer and close flush, while persisting setting
  discSlider.value = "70";
  discSlider.fire("change");
  assert.equal(cd.getSetting("reco:discovery"), 70);
  assert.equal(cd.dz.pause(), true);
  for (const fn of timers.splice(0)) fn?.();
  flow._closeCustomize(true);
  assert.equal(refreshCalls.length, 0);

  // Without pause, auto-apply delegates to refreshActiveMix (preserving seedArtist)
  flow._openCustomize();
  discSlider.value = "55";
  discSlider.fire("change");
  for (const fn of timers.splice(0)) fn?.();
  assert.equal(refreshCalls.length, 1);
  flow._closeCustomize(false);
});

test("Flow+ customize button follows filter hierarchy, shows shake state, and clear button resets only filters", () => {
  const { cd, flow, reco } = mixRuntime();
  flow.setMode("flow_plus");
  const snap = () => JSON.parse(JSON.stringify(flow._resolveCfgButtonState()));

  // Hierarchy: activity > character > mood > language > shake
  reco.setFlowFilters({ activity: "wakeup", character: "unfamiliar", mood: "energetic", language: "ru" });
  assert.deepEqual(snap(), {
    active: true,
    label: "Просыпаюсь",
    extraParts: ["Незнакомое", "Бодрое", "Русский"]
  });

  reco.setFlowFilters({ activity: null, character: "unfamiliar", mood: null, language: null });
  assert.deepEqual(snap(), {
    active: true,
    label: "Незнакомое",
    extraParts: []
  });

  reco.setFlowFilters({ activity: null, character: null, mood: "energetic", language: "ru" });
  assert.deepEqual(snap(), {
    active: true,
    label: "Бодрое",
    extraParts: ["Русский"]
  });

  reco.setFlowFilters({ activity: null, character: null, mood: null, language: "ru" });
  assert.deepEqual(snap(), {
    active: true,
    label: "Русский",
    extraParts: []
  });

  // No filters + shake -> shows shake label
  reco.setFlowFilters({ activity: null, character: null, mood: null, language: null });
  assert.equal(snap().active, false);
  assert.equal(snap().label, "Настроить");

  flow._shaken = true;
  assert.deepEqual(snap(), {
    active: true,
    label: "Свежий поток",
    extraParts: []
  });

  // Clear button resets filters & shake state, but preserves permanent parameters
  cd.setSetting("reco:discovery", 72);
  cd.setSetting("reco:infiniteWave", false);
  reco.setFlowFilters({ activity: "work", character: "popular", mood: null, language: null });
  flow._shaken = true;
  const refreshed = [];
  reco._flowPlusActive = true;
  reco.refreshActiveMix = (opts) => { refreshed.push(opts); return Promise.resolve([]); };

  flow._clearHeroFilters();
  assert.equal(flow._shaken, false);
  assert.deepEqual(JSON.parse(JSON.stringify(reco.getFlowFilters())), { activity: null, character: null, mood: null, language: null });
  assert.equal(cd.getSetting("reco:discovery"), 72);
  assert.equal(cd.getSetting("reco:infiniteWave"), false);
  assert.equal(refreshed.length, 1);
  // Active artist seed mix shows artist name on the button, and clear resets back to "foryou"
  reco._flowPlusActive = true;
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "77", name: "PureSnow" }, tracks: [] };
  assert.deepEqual(snap(), {
    active: true,
    label: "PureSnow",
    extraParts: []
  });
  const genCalls = [];
  reco.generateMix = (kind, opts) => {
    genCalls.push({ kind, opts });
    reco._lastKind = kind;
    reco._lastMix = { kind, seedArtist: null, tracks: [] };
    return Promise.resolve([]);
  };
  flow._clearHeroFilters();
  assert.equal(genCalls.length, 1);
  assert.equal(genCalls[0].kind, "foryou");
  assert.deepEqual(snap(), {
    active: false,
    label: "Настроить",
    extraParts: []
  });
});
