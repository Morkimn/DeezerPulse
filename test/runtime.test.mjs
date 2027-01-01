import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readdirSync, readFileSync } from "node:fs";

function runtime(...names) {
  const document = { querySelectorAll: () => [], getElementById: () => null };
  const ctx = vm.createContext({ window: {}, document, console, clearTimeout, setTimeout, clearInterval, URL });
  for (const file of ["core", ...names.map(name => "modules/" + name)]) {
    vm.runInContext(readFileSync(new URL("../mod/client/" + file + ".js", import.meta.url), "utf8"), ctx);
    const subDir = new URL("../mod/client/" + file + "/", import.meta.url);
    let files;
    try { files = readdirSync(subDir); }
    catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const sub of files.filter(f => f.endsWith(".js")).sort()) {
      const url = new URL(sub, subDir);
      vm.runInContext(readFileSync(url, "utf8"), ctx, { filename: url.href });
    }
  }
  const cd = ctx.window.CleanDeezer;
  const settings = new Map();
  const st = { song: { id: "1", gain: null }, volume: .8, duration: 180, playing: true, position: 15 };
  cd.getSetting = (key, fallback) => settings.get(key) ?? fallback;
  cd.setSetting = (key, value) => settings.set(key, value);
  cd.dz.state = () => st;
  cd.dz.setVolume = value => { st.volume = value; return true; };
  cd.toast = cd.renderPanel = cd.removeStyle = cd.syncTheme = () => {};
  const mod = name => cd.modules.get(name);
  return { cd, st, mod, ctx };
}

test("panel and module styles load before setup and keep their original IDs", () => {
  const { cd, mod } = runtime("flow", "lyrics");
  const styles = new Map();
  cd.addStyle = (id, css) => styles.set(id, css);
  cd._injectCoreStyles();
  mod("flow")._CD = cd;
  mod("flow")._injectStyles();
  mod("lyrics")._injectLyricsStyles(cd);
  assert.match(styles.get("core"), /\.cd-profile-entry/);
  assert.match(styles.get("flow"), /\.cd-flow-host-active/);
  assert.match(styles.get("lyrics"), /data-cd-orig-lyrics/);

  const render = () => {};
  cd.registerTab("mixes", { title: "Test", render });
  assert.equal(cd.tabs.get("mixes").title, "Flow+");
  assert.equal(cd.tabs.get("mixes").render, render);
});

test("sleep uses live volume, respects manual changes and restores on cancel", () => {
  const { cd, st, mod } = runtime("sleep-timer");
  const timer = mod("sleep-timer");
  timer._CD = cd;
  timer._startMinutes(15);
  st.volume = .1;
  timer._state.endAt = Date.now() + 59000;
  timer._tick();
  assert.ok(st.volume <= .1 && st.volume > .09);
  st.volume = .05;
  timer._tick();
  timer._cancel();
  assert.equal(st.volume, .05);
});

test("sleep retries a failed pause without claiming success and restores volume", () => {
  const { cd, st, mod } = runtime("sleep-timer");
  const timer = mod("sleep-timer");
  timer._CD = cd;
  timer._startMinutes(15);
  timer._state.endAt = Date.now() + 30000;
  timer._tick();
  assert.ok(st.volume < .5);
  timer._state.endAt = 0;
  const notices = [];
  cd.toast = message => notices.push(message);
  let calls = 0;
  cd.dz.raw = () => ({ control: { pause() { calls++; return false; } } });
  for (let i = 0; i < 4; i++) timer._tick();
  assert.equal(calls, 3);
  assert.equal(timer._state, null);
  assert.equal(st.volume, .8);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /не удалось/);
});

test("sleep and history distinguish consecutive identical IDs from a seek", () => {
  const { cd, st, mod } = runtime("sleep-timer", "reco");
  const timer = mod("sleep-timer"), reco = mod("reco");
  timer._CD = reco._CD = cd;
  let pauses = 0;
  cd.dz.pause = () => ++pauses;
  st.index = 0;
  timer._startEndOfTrack();
  timer._tick(null);
  reco._trackTick();
  st.position = 0;
  timer._tick();
  reco._trackTick();
  assert.equal(pauses, 0);
  assert.equal(reco._activeTrack.playedSec, 2);
  st.index = 1;
  timer._tick();
  reco._trackTick();
  assert.equal(pauses, 1);
  assert.equal(reco._activeTrack.playedSec, 1);
  assert.ok(timer._state);
  st.playing = false;
  timer._tick();
  assert.equal(timer._state, null);
  assert.equal(pauses, 1);
});

test("audio teardown preserves manual volume and normalization leaves zero silent", () => {
  const { cd, st, mod } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  a._tick();
  st.volume = .2;
  a._tick();
  a.teardown(cd);
  assert.equal(st.volume, .2);
  cd.setSetting("audio:normalize", true);
  st.volume = 0;
  a._tick();
  assert.equal(st.volume, 0);
});

test("dislike works without an initialized recommendation module", () => {
  const { cd, mod } = runtime("player-controls", "reco");
  const controls = mod("player-controls");
  controls._CD = cd;
  controls._findNativeDislike = () => null;
  let next = 0;
  cd.dz.next = () => next++;
  controls._onDislike();
  assert.equal(next, 1);
  assert.equal(cd.getSetting("reco:blockedTracks"), undefined);
});

test("blocked track first observed on pause is skipped once when playing", () => {
  const { cd, st, mod } = runtime("reco");
  const reco = mod("reco");
  reco._CD = cd;
  cd.setSetting("reco:blockedTracks", ["1"]);
  cd.setSetting("reco:autoSkipBlocked", true);
  let next = 0;
  cd.dz.next = () => ++next;
  st.playing = false;
  reco._trackTick();
  st.playing = true;
  reco._trackTick();
  reco._trackTick();
  assert.equal(next, 1);
});

test("skip-only history does not qualify as discovery", () => {
  const { ctx } = runtime("reco");
  const engine = vm.runInContext("RecoEngine", ctx);
  const profile = engine.buildProfile([{ trackId: "1", outcome: "skip", at: Date.now() - 86400000 }]);
  assert.equal(engine.rankCandidates([{ id: "1" }, { id: "2" }], { profile, rnd: () => .5 })[0].id, "2");
});

test("system teardown releases display lock and cancels pending update", async () => {
  const { cd, mod } = runtime("system");
  const calls = [];
  cd.setSetting("system:preventSleep", true);
  cd.bridge = async (path, opts) => { calls.push([path, opts.body?.enabled]); return { ok: true, hasUpdate: true }; };
  const system = mod("system");
  system.setup(cd);
  const pending = system._checkAndMaybeAutoUpdate();
  system.teardown(cd);
  await pending;
  assert.deepEqual(calls, [["/power-save", true], ["/git-update-check", undefined], ["/power-save", false]]);
});

test("playlist loader follows page offsets and rejects partial responses", async () => {
  const { cd, mod } = runtime("playlist-sort");
  const playlist = mod("playlist-sort");
  playlist._CD = cd;
  cd.net.json = async url => ({ total: 3, data: url.endsWith("index=0") ? [1, 2] : [3] });
  assert.deepEqual([...await playlist._tracks("1")], [1, 2, 3]);
  cd.net.json = async () => ({ total: 3, data: [] });
  await assert.rejects(playlist._tracks("1"));
});

test("one player sample combines gain and sleep without overwriting manual mute", () => {
  const { cd, st } = runtime();
  let writes = 0;
  cd.dz.setVolume = value => { st.volume = value; writes++; return true; };
  cd.on("player:state", state => cd.volume.apply("audio", .5, state.volume));
  cd.on("player:state", state => cd.volume.apply("sleep", .5, state.volume));
  cd._samplePlayer();
  assert.equal(writes, 1);
  assert.equal(st.volume, .2);
  cd._samplePlayer();
  assert.equal(st.volume, .2);
  st.volume = 0;
  cd._samplePlayer();
  assert.equal(st.volume, 0);
});

test("shared player events emit transitions once, listeners detach", () => {
  const { cd, st } = runtime();
  const events = [];
  const off = cd.on("player:track", state => events.push(state.song.id));
  cd.on("player:playing", state => events.push(state.playing));
  cd.dz.state = () => ({ ...st });
  cd._samplePlayer();
  cd._samplePlayer();
  st.playing = false;
  cd._samplePlayer();
  off();
  st.song = { id: "2" };
  cd._samplePlayer();
  assert.deepEqual(events, ["1", true, false]);
});

test("power curve is applied only to audio and can be removed live", () => {
  const { cd, ctx, mod } = runtime("audio");
  class Media {
    isConnected = true;
    value = .5;
    get volume() { return this.value; }
    set volume(v) { this.value = v; }
  }
  ctx.HTMLMediaElement = Media;
  const audio = new Media();
  const video = new Media();
  ctx.document.querySelectorAll = selector => selector === "audio" ? [audio] : [audio, video];
  const a = mod("audio");
  a._CD = cd;
  a._installLogVolume();
  assert.equal(audio.value, Math.pow(.5, 2.5));
  assert.equal(video.value, .5);
  assert.equal(audio.volume, .5);
  cd.setSetting("audio:logVolumeExp", 1.5);
  a._reapplyLogVolume();
  assert.equal(audio.value, Math.pow(.5, 1.5));
  cd.setSetting("audio:logVolume", false);
  a._reapplyLogVolume();
  assert.equal(audio.value, .5);
  assert.equal(Object.hasOwn(audio, "volume"), false);
});

test("native buttons remain when transport controls are missing", () => {
  const { mod } = runtime("player-controls");
  const pc = mod("player-controls");
  const native = { setAttribute: () => assert.fail("hidden"), closest: () => null };
  pc._findNativeLike = () => native;
  pc._findNativeDislike = pc._findTransportAnchors = () => null;
  pc._mount();
});

test("RPC setup respects daemon publication preference", async () => {
  const { cd, mod } = runtime("discord-rpc");
  const rpc = mod("discord-rpc");
  rpc._fetchStatus = async () => ({ enabled: false });
  rpc._patch = rpc._serviceAction = () => assert.fail("changed RPC state");
  cd._startModule(rpc);
  await Promise.resolve();
  assert.equal(rpc.active, true);
});

test("update waits for pause and runs once", async () => {
  const { cd, st, mod } = runtime("system");
  const system = mod("system");
  system._CD = cd;
  system._run = Symbol();
  system._checkUpdates = async () => ({ ok: true, hasUpdate: true });
  let calls = 0;
  system._applyUpdate = () => calls++;
  await system._checkAndMaybeAutoUpdate();
  cd.emit("player:state", st);
  assert.equal(calls, 0);
  st.playing = false;
  cd.emit("player:state", st);
  cd.emit("player:state", st);
  assert.equal(calls, 1);
});

test("post-update notice persists version and shows once after restart", async () => {
  const { cd, mod } = runtime("system");
  const system = mod("system");
  const toasts = [];
  cd.toast = (msg) => toasts.push(msg);
  cd.bridge = async (path) => {
    if (path === "/git-update-apply") return { ok: true, mode: "relaunch", version: "2.4.0", sha: "abcdef12" };
    return { ok: true, hasUpdate: false };
  };
  system._CD = cd;
  system._run = Symbol();
  const ok = await system._applyUpdate(false, { target: "abcdef1234567890" });
  assert.equal(ok, true);
  const saved = cd.getSetting("system:justUpdated", null);
  assert.equal(saved.version, "2.4.0");
  assert.equal(saved.sha, "abcdef12");

  toasts.length = 0;
  system.setup(cd);
  assert.equal(cd.getSetting("system:justUpdated", null), null);
  await new Promise(r => setTimeout(r, 1300));
  system.teardown(cd);
  assert.ok(toasts.some(t => t.includes("2.4.0") && t.includes("abcdef12") && t.includes("установлено")));
});

test("dark visual presets do not apply over Deezer light theme and activate in dark theme", () => {
  const { cd, mod, ctx } = runtime("visuals");
  const styles = new Map();
  const toasts = [];
  cd.addStyle = (id, css) => styles.set(id, css);
  cd.removeStyle = (id) => styles.delete(id);
  cd.toast = (msg) => toasts.push(msg);

  let theme = "light";
  ctx.document.documentElement = { getAttribute: (k) => k === "data-theme" ? theme : null };
  const visuals = mod("visuals");
  visuals._CD = cd;

  cd.setSetting("visuals:preset", "amoled");
  visuals._applyPreset(true);
  assert.equal(styles.has("visuals-preset"), false);
  assert.ok(toasts.some(t => t.includes("тёмную тему")));

  theme = "dark";
  visuals._syncPresetForTheme();
  assert.equal(styles.has("visuals-preset"), true);
  assert.ok(styles.get("visuals-preset").includes("--tempo-colors-background-primary: #000000"));
});

test("crossfade survives buffering pause on track change and fades in smoothly", () => {
  const { cd, st, mod } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeSec", 4);
  st.volume = 0.8;
  st.duration = 120;
  st.position = 118; // 2s remaining -> mid fade-out
  a._tick(st);
  assert.ok(st.volume < 0.7 && st.volume > 0.01);

  // Track changes while buffering (playing=false)
  st.song = { id: "2", gain: null };
  st.position = 0;
  st.playing = false;
  a._tick(st);
  assert.equal(a._pendingFadeIn, true);
  assert.ok(st.volume < 0.05);

  // Track starts playing -> fade-in begins from low volume
  st.playing = true;
  a._tick(st);
  assert.equal(a._pendingFadeIn, false);
  assert.ok(st.volume < 0.3);

  // After fade-in finishes -> restores original base volume 0.8
  st.position = 5;
  a._tick(st);
  assert.ok(Math.abs(st.volume - 0.8) < 0.001);
});

test("manual switch mid-song keeps the selected volume through buffering", () => {
  const { cd, st, mod } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeSec", 5);
  a._tick(st);
  Object.assign(st, { song: { id: "2" }, position: 0, playing: false });
  a._tick(st);
  assert.equal(st.volume, .8);
  st.playing = true;
  a._tick(st);
  assert.equal(st.volume, .8);
  assert.equal(a._fadeIn, false);
});

test("fade follows the last fractions of a second even when Deezer rounds the position", () => {
  const { cd, st, mod, ctx } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeMode", "fade");
  cd.setSetting("audio:crossfadeSec", 5);
  const main = { currentSrc: "blob:a", currentTime: 119.45, duration: 119.5, paused: false, readyState: 4 };
  ctx.document.querySelectorAll = () => [main];
  Object.assign(st, { duration: 120, position: 119 });
  a._tick(st);
  assert.ok(st.volume < .02);
  Object.assign(st, { song: { id: "2" }, position: 0 });
  Object.assign(main, { currentSrc: "blob:b", currentTime: .2 });
  a._tick(st);
  const first = st.volume;
  main.currentTime = .4;
  a._tick(st);
  assert.ok(first > .02 && first < st.volume && st.volume < .15);
});

test("URL copy fades by its actual end when metadata is longer", async () => {
  const { cd, a } = overlapRuntime();
  await Promise.resolve();
  const copy = a._shadow.audio;
  copy.duration = 119.5;
  cd._samplePlayer();
  const initial = copy.volume;
  assert.ok(initial > 0);
  copy.currentTime = 119.45;
  cd._samplePlayer();
  assert.ok(copy.volume < initial * .03);
});

function overlapRuntime({ play = () => Promise.resolve(), next = () => true } = {}) {
  const { cd, st, mod, ctx } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeMode", "overlap");
  cd.setSetting("audio:crossfadeSec", 5);

  let shadowPlayed = false;
  let shadowTime = -1;
  ctx.Audio = class MockAudio {
    constructor() { this.volume = 0; this.currentTime = 0; this.ended = false; this._listeners = new Map(); }
    addEventListener(ev, fn) { this._listeners.set(ev, fn); }
    set src(v) { this._src = v; this._listeners.get("canplay")?.(); }
    get src() { return this._src; }
    play() { shadowPlayed = true; shadowTime = this.currentTime; return play(); }
    pause() {}
    removeAttribute() {}
    load() {}
  };
  const mainAudio = { paused: false, readyState: 4, currentSrc: "https://cdn.example/track1.mp3", currentTime: 115 };
  ctx.document.querySelectorAll = (sel) => sel === "audio" ? [mainAudio] : [];

  let nextCalled = 0;
  cd.dz.raw = () => ({ control: { nextSong() { nextCalled++; return next(); } } });
  cd.on("player:state", state => a._tick(state));

  st.volume = 0.8;
  st.duration = 120;
  st.position = 113.5; // 6.5s left -> arms shadow deck
  cd._samplePlayer();
  assert.ok(a._shadow && a._shadow.ready === true);
  assert.equal(nextCalled, 0);

  st.position = 115; // 5.0s left -> triggers true overlap handoff!
  cd._samplePlayer();
  assert.equal(shadowPlayed, true);
  assert.equal(shadowTime, 115);
  mainAudio.currentTime += .06;
  a._shadow.audio.currentTime += .06;
  return { cd, a, st, ctx, calls: () => nextCalled };
}

test("a late copy catches up silently before taking over the outgoing track", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  await Promise.resolve();
  const main = a._findActiveAudio();
  const copy = a._shadow.audio;
  main.currentTime = st.position = copy.currentTime + .08;
  cd._samplePlayer();
  assert.equal(calls(), 0);
  assert.equal(copy.volume, 0);
  assert.ok(copy.playbackRate > 1);
  main.currentTime = st.position = copy.currentTime = main.currentTime + .24;
  cd._samplePlayer();
  assert.equal(calls(), 1);
  assert.equal(copy.playbackRate, 1);
  assert.ok(copy.volume > 0);
});

test("an unsynchronised copy never becomes audible or skips the track", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  await Promise.resolve();
  const copy = a._shadow.audio;
  a._findActiveAudio().currentTime = st.position = copy.currentTime + .10;
  cd._samplePlayer();
  a._shadow.deadline = Date.now() - 1;
  cd._samplePlayer();
  assert.equal(calls(), 0);
  assert.equal(copy.volume, 0);
  assert.equal(a._shadow, null);
  assert.ok(st.volume > .7);
});

test("overlap waits for playback and keeps A quiet until B has a duration", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  assert.equal(calls(), 0);
  await Promise.resolve();
  cd._samplePlayer();
  assert.equal(calls(), 1);
  assert.ok(st.volume < .05);
  Object.assign(st, { song: { id: "2" }, duration: 0, position: 0, playing: false });
  cd._samplePlayer();
  assert.equal(a._pendingFadeIn, true);
  assert.ok(a._shadow?.fading && st.volume < .05);
  Object.assign(st, { duration: 8, position: 1.5, playing: true });
  cd._samplePlayer();
  assert.ok(Math.abs(st.volume - .8 * Math.SQRT1_2) < .001);
  st.playing = false;
  cd._samplePlayer();
  assert.equal(a._shadow, null);
  assert.ok(Math.abs(st.volume - .8 * Math.SQRT1_2) < .001);
  Object.assign(st, { song: { id: "1" }, duration: 120, position: 114, playing: true });
  cd._samplePlayer();
  assert.ok(a._shadow?.ready);
});

test("stale position and late queue index during handoff do not cut off A", async () => {
  const { cd, a, st } = overlapRuntime();
  await Promise.resolve();
  cd._samplePlayer();
  const copy = a._shadow.audio;
  st.song = { id: "2" };
  cd._samplePlayer();
  assert.equal(a._shadow.audio, copy);
  assert.ok(st.volume < .05);
  Object.assign(st, { index: 1, position: .5, duration: 160 });
  cd._samplePlayer();
  assert.equal(a._shadow.audio, copy);
  assert.ok(copy.volume > 0 && st.volume > .05);
  const main = a._findActiveAudio();
  Object.assign(main, { volume: .2, currentTime: .5 });
  cd._samplePlayer();
  main.currentTime += .06;
  cd._samplePlayer();
  assert.ok(!a._shadow.confirmed);
  main.currentTime += .06;
  copy.currentTime += .06;
  cd._samplePlayer();
  assert.ok(a._shadow.confirmed);
});

test("stale end position cannot fade or skip a newly loaded track", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  const main = a._findActiveAudio();
  st.song = { id: "2" };
  Object.assign(main, { currentSrc: "blob:new", currentTime: 0, duration: 200 });
  st.position = 119;
  cd._samplePlayer();
  await Promise.resolve();
  main.currentTime = .06;
  if (a._shadow) a._shadow.audio.currentTime = .06;
  cd._samplePlayer();
  assert.equal(calls(), 0);
  assert.equal(a._shadow, null);
  assert.equal(st.volume, .8);
  Object.assign(st, { duration: 200, position: 194 });
  main.currentTime = 194;
  cd._samplePlayer();
  assert.ok(a._shadow?.ready);
});

test("slow copy starts buffering early, without advancing playback or changing the fade window", () => {
  const { cd, a, st, calls } = overlapRuntime();
  const main = a._findActiveAudio();
  st.song = { id: "2" };
  main.currentTime = st.position = 108;
  cd._samplePlayer();
  const copy = a._shadow;
  assert.ok(copy?.ready && !copy.starting);
  assert.equal(st.volume, .8);
  copy.ready = false;
  main.currentTime = st.position = 117.5;
  cd._samplePlayer();
  assert.equal(a._shadow, copy);
  assert.ok(Math.abs(st.volume - .8 * Math.SQRT1_2) < .001);
  main.currentTime = st.position = 119.9;
  cd._samplePlayer();
  assert.equal(a._shadow, null);
  assert.match(a._lastTransition, /не успел/);
  assert.equal(calls(), 0);
});

test("overlap tolerates a common offset on the media timeline", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  const main = a._findActiveAudio();
  Object.assign(main, { currentSrc: "blob:offset", currentTime: 135, duration: 140 });
  cd._samplePlayer();
  await Promise.resolve();
  assert.equal(a._shadow?.seekPosition, 135);
  main.currentTime += .06;
  a._shadow.audio.currentTime += .06;
  st.position += .06;
  cd._samplePlayer();
  assert.equal(calls(), 1);
});

test("uncertain media timing still fades the outgoing track without skipping", async () => {
  const { cd, a, st, calls } = overlapRuntime();
  await Promise.resolve();
  Object.assign(a._findActiveAudio(), { currentTime: 107, duration: 132 });
  st.position = 117.5;
  cd._samplePlayer();
  assert.equal(calls(), 0);
  assert.equal(a._shadow, null);
  assert.ok(Math.abs(st.volume - .8 * Math.SQRT1_2) < .001);
});

test("resolved play with a stalled media clock cannot trigger next", async () => {
  const { cd, a, calls } = overlapRuntime();
  a._shadow.audio.currentTime = 115;
  await Promise.resolve();
  cd._samplePlayer();
  assert.equal(calls(), 0);
});

test("detached audio is discoverable and the play hook is reversible", () => {
  const { cd, mod, ctx } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  class Media {
    tagName = "AUDIO";
    readyState = 4;
    currentSrc = "blob:local";
    play() { this.paused = false; }
  }
  ctx.HTMLMediaElement = Media;
  const original = Media.prototype.play;
  a._watchPlayback();
  const main = new Media();
  main.play();
  assert.equal(a._findActiveAudio(), main);
  a._restorePlayback();
  assert.equal(Media.prototype.play, original);
});

test("detached playback survives preload, source replacement and copy cleanup", () => {
  const { cd, mod, ctx } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  class Media {
    tagName = "AUDIO";
    readyState = 4;
    paused = true;
    currentTime = 0;
    get src() { return this.url; }
    set src(url) { this.url = url; }
    play() { this.paused = false; }
    load() {}
  }
  ctx.HTMLMediaElement = Media;
  const original = Object.getOwnPropertyDescriptor(Media.prototype, "src");
  const load = Media.prototype.load;
  a._watchPlayback();
  const first = new Media();
  first.src = "blob:first";
  first.currentTime = 115;
  first.play();
  const next = new Media();
  next.src = "blob:next";
  next.play();
  assert.equal(a._findActiveAudio(115), first);
  assert.equal(a._findActiveAudio(0), next);
  next.paused = true;
  for (let i = 0; i < 12; i++) new Media().load();
  assert.ok(a._sources.size <= 6);
  assert.equal(a._findActiveAudio(115), first);
  const copy = new Media();
  a._copies = new WeakSet([copy]);
  copy.src = "blob:copy";
  copy.play();
  copy.load();
  assert.ok(!a._sources.has(copy));
  a._restorePlayback();
  assert.equal(a._sources.size, 0);
  assert.equal(Object.getOwnPropertyDescriptor(Media.prototype, "src").set, original.set);
  assert.equal(Media.prototype.load, load);
});

test("revoking a URL leaves a live MediaSource associated until teardown", () => {
  const { cd, mod, ctx } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  let revoked = false;
  ctx.URL = { createObjectURL: () => "blob:test", revokeObjectURL: () => { revoked = true; } };
  ctx.SourceBuffer = class { appendBuffer() {} };
  ctx.MediaSource = class { addSourceBuffer() { return new ctx.SourceBuffer(); } };
  a._installCrossfadeCapture();
  const source = new ctx.MediaSource();
  const url = ctx.URL.createObjectURL(source);
  ctx.URL.revokeObjectURL(url);
  source.addSourceBuffer("audio/mp4");
  assert.equal(revoked, true);
  assert.equal(a._mseUrls.get(url).deref().mimeType, "audio/mp4");
  a._uninstallCrossfadeCapture();
  assert.equal(a._mseUrls, null);
});

test("overlap preserves per-segment offsets after a seek instead of overwriting time zero", async () => {
  const { cd, ctx, mod, st } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeSec", 5);
  // Buffered segments extend past the track's metadata duration (331 s).
  const offsets = [], main = { currentSrc: "blob:main", currentTime: 326.28, duration: 355.66, readyState: 4, paused: false };
  let open, skips = 0;
  cd.dz.next = () => { skips++; return true; };
  ctx.document.querySelectorAll = () => [main];
  ctx.URL = { createObjectURL: ms => ms.__cdShadow ? "blob:copy" : main.currentSrc, revokeObjectURL() {} };
  ctx.SourceBuffer = class {
    timestampOffset = 0;
    mode = "segments";
    addEventListener(name, fn) { if (name === "updateend") this.done = fn; }
    appendBuffer(data) {
      if (!data[0]) throw Error("rejected");
      if (this.done) { offsets.push(this.timestampOffset); this.done(); }
    }
  };
  ctx.MediaSource = class {
    readyState = "open";
    addEventListener(name, fn) { if (name === "sourceopen") open = fn; }
    addSourceBuffer() { return new ctx.SourceBuffer(); }
    endOfStream() {}
  };
  ctx.Audio = class {
    buffered = { length: 1, start: () => offsets[0], end: () => offsets.at(-1) + .84 };
    set src(value) { open(); }
    play() { return Promise.resolve(); }
  };
  a._installCrossfadeCapture();
  const source = new ctx.MediaSource();
  ctx.URL.createObjectURL(source);
  const sb = source.addSourceBuffer("audio/mp4");
  assert.throws(() => sb.appendBuffer(new Uint8Array([0])), /rejected/);
  assert.equal(a._mseUrls.get(main.currentSrc).deref().chunks.length, 0);
  const starts = Array.from({ length: 31 }, (_, i) => 324.96 + i * (354.82 - 324.96) / 30);
  for (const t of starts) {
    sb.timestampOffset = t;
    sb.appendBuffer(new Uint8Array([1]));
  }
  Object.assign(st, { duration: 331, position: 326.28 });
  a._tick(st);
  assert.equal(offsets[0], 324.96);
  assert.deepEqual(offsets, starts);
  await Promise.resolve();
  main.currentTime += .06;
  a._shadow.audio.currentTime += .06;
  a._tick(st);
  assert.equal(skips, 1);
  assert.ok(a._shadow.fading);
  a._uninstallCrossfadeCapture();
});

test("overlap accepts a late final segment and uses media time despite rounded player duration", async () => {
  const { cd, ctx, mod, st } = runtime("audio");
  const a = mod("audio");
  a._CD = cd;
  a._syncEq = a._ensureBadgeMounted = () => {};
  cd.setSetting("audio:crossfadeSec", 5);
  const main = { currentSrc: "blob:main", currentTime: 115, duration: 119.5, readyState: 4, paused: false };
  ctx.document.querySelectorAll = () => [main];
  const info = { mimeType: "audio/mp4", chunks: [{ data: 117, mode: "segments", offset: 0 }] };
  a._mseUrls = new Map([[main.currentSrc, new WeakRef(info)]]);
  let end = 0, finished = 0, skips = 0, open;
  cd.dz.next = () => { skips++; return true; };
  ctx.URL = { createObjectURL: () => "blob:copy", revokeObjectURL() {} };
  ctx.MediaSource = class {
    readyState = "open";
    addEventListener(name, fn) { if (name === "sourceopen") open = fn; }
    addSourceBuffer() {
      return {
        addEventListener(name, fn) { if (name === "updateend") this.done = fn; },
        appendBuffer(value) { end = value; this.done(); }
      };
    }
    endOfStream() { finished++; }
  };
  ctx.Audio = class {
    buffered = { length: 1, start: () => 0, end: () => end };
    set src(value) { open(); }
    play() { return Promise.resolve(); }
  };
  Object.assign(st, { duration: 120, position: 115 });
  a._tick(st);
  assert.equal(finished, 0);
  assert.equal(skips, 0);
  assert.match(a._lastTransition, /2\.0 .*4\.5/);
  assert.match(a._lastTransition, /0\.00–117\.00/);
  assert.ok(!a._lastTransition.includes("blob:"));
  info.chunks.push({ data: 119.5, mode: "segments", offset: 0 });
  a._tick(st);
  assert.equal(finished, 1);
  await Promise.resolve();
  main.currentTime += .06;
  a._shadow.audio.currentTime += .06;
  a._tick(st);
  assert.equal(skips, 1);
  assert.ok(a._shadow.fading);
});

test("failed shadow playback or refused next leaves A playing normally", async () => {
  for (const failPlay of [true, false]) {
    const { cd, a, st, calls } = overlapRuntime({
      play: () => failPlay ? Promise.reject(Error("blocked")) : Promise.resolve(),
      next: () => false
    });
    await Promise.resolve();
    cd._samplePlayer();
    assert.equal(calls(), failPlay ? 0 : 1);
    assert.equal(a._shadow, null);
    assert.equal(st.volume, .8);
  }
});

test("disabled next button does not report a successful skip", () => {
  const { cd, ctx } = runtime();
  cd.dz.raw = () => null;
  for (const button of [{ disabled: true }, { getAttribute: () => "true" }]) {
    ctx.document.querySelector = () => ({ ...button, click: () => assert.fail() });
    assert.equal(cd.dz.next(), false);
  }
});

test("fast polling only runs near transitions and during an active overlap", () => {
  const { cd, st, mod } = runtime("audio");
  const a = mod("audio");
  a.active = true;
  cd.setSetting("audio:crossfadeSec", 5);
  cd._lastState = st;
  assert.equal(cd._playerPollDelay(), 250);
  cd._saving = true;
  assert.equal(cd._playerPollDelay(), 1000);
  st.position = 173;
  assert.equal(cd._playerPollDelay(), 60);
  st.playing = false;
  assert.equal(cd._playerPollDelay(), 1000);
  a._shadow = { fading: true };
  cd._lastState = null;
  assert.equal(cd._playerPollDelay(), 60);
});

test("buffered A briefly pausing before B's ID arrives does not cut its fade", async () => {
  const { cd, st, a } = overlapRuntime();
  await Promise.resolve();
  cd._samplePlayer();
  const copy = a._shadow.audio;
  const initial = copy.volume;
  a._findActiveAudio().paused = true;
  st.playing = false;
  copy.currentTime += .06;
  cd._samplePlayer();
  assert.equal(a._shadow?.audio, copy);
  assert.ok(st.volume < .05 && copy.volume > 0 && copy.volume < initial);
  Object.assign(st, { song: { id: "2" }, position: .1, playing: true });
  copy.currentTime = a._shadow.start + a._shadow.duration / 2;
  cd._samplePlayer();
  assert.equal(a._shadow?.audio, copy);
  assert.ok(Math.abs(copy.volume / initial - Math.SQRT1_2) < .001);
});

test("sustained pause on buffered A during handoff stops its copy and restores volume", async () => {
  const { cd, st, a } = overlapRuntime();
  await Promise.resolve();
  cd._samplePlayer();
  assert.ok(a._shadow.waiting);
  let pauses = 0;
  a._shadow.audio.pause = () => pauses++;
  a._findActiveAudio().paused = true;
  st.playing = false;
  cd._samplePlayer();
  assert.equal(pauses, 0);
  a._shadow.pausedSince -= 401;
  cd._samplePlayer();
  assert.equal(pauses, 1);
  assert.equal(a._shadow, null);
  assert.equal(st.volume, .8);
});

test("explicit pause stops the copy even while B is buffering", async () => {
  const { cd, st, a } = overlapRuntime();
  await Promise.resolve();
  cd._samplePlayer();
  Object.assign(st, { song: { id: "2" }, duration: 0, position: 0, playing: false });
  cd._samplePlayer();
  assert.ok(a._shadow?.fading);
  cd.addStyle = () => {};
  a.setup(cd);
  let accepted = false;
  cd.dz.raw = () => ({ control: { pause: () => accepted } });
  assert.equal(cd.dz.pause(), false);
  assert.ok(a._shadow?.fading);
  accepted = true;
  assert.equal(cd.dz.pause(), true);
  assert.equal(a._shadow, null);
  a.teardown(cd);
});

test("sleep gain and manual mute apply to both decks", async () => {
  const { cd, a, st } = overlapRuntime();
  cd.volume.apply("sleep", .1);
  await Promise.resolve();
  cd._samplePlayer();
  assert.ok(Math.abs(a._shadow.audio.volume - a._computeDeckVolume(.08)) < 1e-6);
  st.volume = 0;
  cd._samplePlayer();
  assert.equal(a._shadow.audio.volume, 0);
  cd.volume.apply("sleep", 1);
  cd.volume.apply("audio", 1);
  assert.equal(st.volume, 0);
});

test("a stalled play cannot skip a song even after late resolution", async () => {
  let resolve;
  const { cd, a, calls } = overlapRuntime({ play: () => new Promise(done => { resolve = done; }) });
  a._shadow.deadline = Date.now() - 1;
  cd._samplePlayer();
  resolve();
  await Promise.resolve();
  cd._samplePlayer();
  assert.equal(calls(), 0);
  assert.equal(a._shadow, null);
});

test("missing metadata keeps the old deck fading and honours mute", async () => {
  const { cd, a, st } = overlapRuntime();
  await Promise.resolve();
  cd._samplePlayer();
  const shadow = a._shadow.audio;
  const initial = shadow.volume;
  st.song = null;
  shadow.currentTime += 2.5;
  cd._samplePlayer();
  assert.ok(Math.abs(shadow.volume / initial - Math.SQRT1_2) < .001);
  st.volume = 0;
  cd._samplePlayer();
  assert.equal(shadow.volume, 0);
  shadow.ended = true;
  cd._samplePlayer();
  assert.equal(a._shadow, null);
});

test("equal-power fade survives the logarithmic media volume setter", () => {
  const { cd, a, st, ctx } = overlapRuntime({ play: () => new Promise(() => {}) });
  cd.setSetting("audio:crossfadeMode", "fade");
  const main = a._findActiveAudio();
  ctx.HTMLMediaElement = class {
    get volume() { return this.output ?? .8; }
    set volume(v) { this.output = v; }
  };
  a._installLogVolume();
  st.position = 117.5;
  cd._samplePlayer();
  assert.equal(st.volume, .8);
  assert.equal(main.volume, .8);
  const ratio = main.output / a._computeDeckVolume(.8);
  assert.ok(Math.abs(ratio - Math.SQRT1_2) < .001);
  main.volume = .35;
  assert.ok(Math.abs(main.output / a._computeDeckVolume(.35) - Math.SQRT1_2) < .001);
  st.position = 30;
  cd._samplePlayer();
  assert.equal(main.output, a._computeDeckVolume(.35));
  a._uninstallLogVolume();
  assert.equal(main.output, .35);
});

test("independent fade leaves player volume alone and records confirmed overlap", async () => {
  const { cd, a, st, ctx } = overlapRuntime();
  const main = a._findActiveAudio();
  ctx.HTMLMediaElement = class {
    get volume() { return this.output ?? .8; }
    set volume(v) { this.output = v; }
  };
  a._volumeLimit = .5;
  cd.setSetting("audio:logVolume", false);
  a._installLogVolume();
  await Promise.resolve();
  cd._samplePlayer();
  const copy = a._shadow.audio;
  assert.equal(st.volume, .8);
  assert.ok(main.output < .01 && copy.volume > .39);
  Object.assign(st, { song: { id: "2" }, position: .1 });
  main.currentTime = .1;
  cd._samplePlayer();
  for (let i = 1; i <= 51; i++) {
    main.currentTime = st.position = .1 + i * .1;
    copy.currentTime += .1;
    cd._samplePlayer();
    assert.equal(st.volume, .8);
  }
  assert.equal(a._shadow, null);
  assert.equal(main.output, .4);
  assert.match(a._transitions[0], /наложение 4\./);
});

test("local block undo and expiring snooze stay independent", () => {
  const { cd, mod } = runtime("reco");
  const reco = mod("reco");
  reco._CD = cd;
  reco._blockTrack({ id: "12", title: "Test" });
  reco._snooze({ id: "15" });
  reco._undoBlock();
  assert.deepEqual([...reco._getBlocked().tracks], ["15"]);
  cd.setSetting("reco:snoozed", { 15: Date.now() - 1 });
  assert.equal(reco._getBlocked().tracks.size, 0);
});

test("queue keeps order, repeats and active index, rejects missing IDs", () => {
  const { cd, mod } = runtime("queues");
  const q = mod("queues");
  q._CD = cd;
  const list = [{ SNG_ID: 1 }, { id: 2 }, { SNG_ID: 1 }];
  cd.dz.raw = () => ({ getTrackList: () => list, getIndexSong: () => 2 });
  const result = q._capture("test");
  assert.deepEqual([...result.ids], ["1", "2", "1"]);
  assert.equal(result.index, 2);
  list.push({});
  assert.equal(q._capture("invalid"), null);
});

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

test("timeline groups active days, excludes skips and filters dates", () => {
  const { ctx } = runtime("stats");
  const engine = vm.runInContext("StatsEngine", ctx);
  const records = [1, 2, 3].map(day => ({ trackId: "1", playedSec: 60, at: new Date(2026, 0, day).getTime() }));
  records.push({ ...records[2], outcome: "skip" });
  assert.equal(engine.timeline(records, records[1].at, false).length, 2);
  assert.equal(engine.timeline(records, 0, true)[0][1], 180);
});

test("settings invoke field callbacks after persisting the value", () => {
  const { cd, ctx } = runtime();
  let fire;
  ctx.document.createElement = () => ({
    appendChild() {}, append() {}, addEventListener(type, cb) {
      if (type === "change") fire = value => cb({ target: { checked: value } });
    },
    querySelector: () => ctx.document.createElement()
  });
  let calls = 0;
  cd.renderSettingsSchema(ctx.document.createElement(), [{
    key: "test", type: "toggle", onChange(value) {
      calls++;
      assert.equal(cd.getSetting("test"), value);
    }
  }]);
  fire(true);
  assert.equal(calls, 1);
});

test("all built-in modules start and stop twice without leftover subscriptions", () => {
  const names = readdirSync(new URL("../mod/client/modules/", import.meta.url)).filter(f => f.endsWith(".js")).map(f => f.slice(0, -3));
  const { ctx, cd } = runtime(...names);
  const errors = [];
  cd.log = (...args) => errors.push(args.map(String).join(" "));
  const listeners = new Set();
  const events = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
  function element() {
    return { addEventListener() {}, remove() {}, appendChild() {}, querySelector: element, querySelectorAll: () => [],
      style: {}, classList: { toggle() {}, remove() {} } };
  }
  Object.assign(ctx.document, events, { createElement: element, body: element(), documentElement: element(), querySelector: () => null });
  Object.assign(ctx.window, events);
  Object.assign(ctx, { requestAnimationFrame: () => 1, cancelAnimationFrame() {}, location: { pathname: "/" } });
  cd.addStyle = () => {};
  cd.setSetting("system:checkUpdatesOnBoot", false);
  assert.equal(cd.modules.size, names.length);
  for (let cycle = 0; cycle < 2; cycle++) {
    for (const mod of cd.modules.values()) cd._startModule(mod);
    assert.deepEqual(errors, []);
    assert.ok([...cd.modules.values()].every(mod => mod.active));
    cd.emit("dom:layout");
    cd._samplePlayer();
    for (const mod of cd.modules.values()) cd._stopModule(mod);
    assert.deepEqual(errors, []);
    assert.equal(cd.tabs.size, 0);
    assert.equal(listeners.size, 0);
    assert.ok([...cd.listeners.values()].every(set => !set.size));
  }
});

test("Flow playback skips the analyser when audio is disabled", () => {
  const { cd, mod } = runtime("audio", "flow");
  const audio = mod("audio"), flow = mod("flow");
  flow._CD = cd;
  audio.active = false;
  let plays = 0, graphs = 0;
  flow._startNativeFlow = () => plays++;
  audio._findActiveAudio = () => ({ src: "blob:test" });
  audio._ensureAudioGraph = () => { graphs++; return true; };
  flow._onHeroPlayClick();
  assert.equal(plays, 1);
  assert.equal(graphs, 0);
  audio.active = true;
  flow._onHeroPlayClick();
  assert.equal(plays, 2);
  assert.equal(graphs, 1);
});

test("EQ attaches to detached audio and local gain matches filename format", () => {
  const { cd, ctx } = runtime("audio");
  const mod = cd.modules.get("audio");
  const detached = { tagName: "AUDIO", paused: false, readyState: 4, currentSrc: "blob:https://www.deezer.com/1", volume: 0.8 };
  let sourceEl = null;
  const filters = [];
  ctx.window.AudioContext = class {
    constructor() { this.state = "running"; this.destination = {}; }
    createMediaElementSource(el) { sourceEl = el; return { connect() {} }; }
    createBiquadFilter() {
      const f = { type: "", frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect() {} };
      filters.push(f);
      return f;
    }
  };
  ctx.HTMLMediaElement = { prototype: { play() { return Promise.resolve(); } } };
  Object.defineProperty(ctx.HTMLMediaElement.prototype, "volume", {
    configurable: true,
    get() { return this._v ?? 0.8; },
    set(v) { this._v = v; }
  });
  ctx.location = { origin: "https://www.deezer.com" };
  ctx.document.querySelector = () => null;
  ctx.document.querySelectorAll = () => [];

  cd.addStyle = () => {};
  cd.setSetting("audio:eqEnabled", true);
  cd.setSetting("audio:eqGains", [4, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  cd.setSetting("audio:normalize", true);
  cd.setSetting("audio:localGains", { "daft punk - one more time": -6 });
  let setVol = null;
  cd.dz.setVolume = v => { setVol = v; return true; };

  mod.setup(cd);
  ctx.HTMLMediaElement.prototype.play.call(detached);
  mod._tick({ song: { id: "1", title: "One More Time", artist: "Daft Punk", gain: null }, position: 10, duration: 200, playing: true, volume: 0.8, index: 0 });
  assert.equal(sourceEl, detached);
  assert.equal(filters.length, 10);
  assert.equal(filters[0].gain.value, 4);
  const firstSource = mod._eqSource;
  assert.ok(mod._ensureAudioGraph({ src: "blob:second" }));
  assert.ok(mod._ensureAudioGraph(detached));
  assert.equal(mod._eqSource, firstSource);
  assert.equal(filters.length, 10);
  assert.ok(setVol !== null && setVol < 0.8);
  mod.teardown(cd);
});

test("Alt+P toggles the miniplayer from either window without repeating across focus changes", () => {
  const { cd, ctx, mod } = runtime("miniplayer");
  const mp = mod("miniplayer");
  const main = new EventTarget();
  ctx.document = Object.assign(main, { querySelector: () => null, getElementById: () => null });
  ctx.getComputedStyle = () => ({ fontFamily: "sans-serif" });
  ctx.window.open = () => Object.assign(new EventTarget(), {
    document: {
      head: { appendChild() {} }, body: {}, createElement: () => ({}),
      getElementById: () => new EventTarget()
    },
    focus() {},
    close() { this.closed = true; this.dispatchEvent(new Event("pagehide")); }
  });
  cd.addStyle = mp._sync = () => {};
  const press = (target, repeat = false) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { altKey: true, code: "KeyP", repeat });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  mp.setup(cd);
  assert.ok(press(main));
  const mini = mp._pipWin;
  assert.ok(mp.isOpen());
  press(mini, true);
  assert.ok(mp.isOpen());
  assert.ok(press(mini));
  assert.ok(mini.closed);
  press(main, true);
  assert.ok(!mp.isOpen());
  press(main);
  assert.ok(mp.isOpen());
  press(main);
  assert.ok(!mp.isOpen());
  mp.teardown(cd);
  assert.ok(!press(main));
});

test("miniplayer dislike fallback blocks track via reco and skips", () => {
  const { cd, ctx } = runtime("reco", "miniplayer");
  cd.addStyle = () => {};
  ctx.document.querySelector = () => null;
  ctx.document.getElementById = () => null;
  ctx.document.addEventListener = ctx.document.removeEventListener = () => {};
  ctx.window.addEventListener = ctx.window.removeEventListener = () => {};
  const reco = cd.modules.get("reco");
  const mp = cd.modules.get("miniplayer");
  reco.setup(cd);
  reco.active = true;
  mp.setup(cd);
  let skipped = 0;
  cd.dz.state = () => ({ song: { id: "42", title: "Skip Me", artist: "A" } });
  cd.dz.next = () => { skipped++; return true; };

  mp._triggerDislike();
  assert.deepEqual([...cd.getSetting("reco:blockedTracks", [])], ["42"]);
  assert.equal(skipped, 1);
  mp.teardown(cd);
  reco.teardown(cd);
});

test("sleep duration timer completes cleanly when queue ends", () => {
  const { cd } = runtime("sleep-timer");
  const mod = cd.modules.get("sleep-timer");
  const toasts = [];
  cd.toast = msg => toasts.push(msg);
  let pauses = 0;
  cd.dz.pause = () => { pauses++; return true; };
  mod.setup(cd);
  mod._state = { mode: "duration", endAt: Date.now() - 1000, fading: true };
  mod._tick({ song: null, playing: false, volume: 0.5 });
  assert.equal(mod._state, null);
  assert.equal(pauses, 0);
  assert.ok(toasts.some(t => t.includes("остановлено")));
  mod.teardown(cd);
});

test("logs tab is hidden by default and collects mod and crossfade logs", () => {
  const { cd } = runtime("system", "audio");
  cd.setSetting("system:checkUpdatesOnBoot", false);
  const sys = cd.modules.get("system");
  sys.setup(cd);
  const tab = cd.tabs.get("logs");
  assert.ok(tab);
  assert.equal(tab.hidden(), true);
  cd.setSetting("system:verboseDiag", true);
  assert.equal(tab.hidden(), false);
  cd.log("hello", 123);
  cd.diag("crossfade", "ok");
  assert.equal(cd._logs[0].level, "diag");
  assert.equal(cd._logs[0].text, "crossfade ok");
  assert.equal(cd._logs[1].level, "info");
  assert.equal(cd._logs[1].text, "hello 123");
  sys.teardown(cd);
  assert.equal(cd.tabs.has("logs"), false);
});

test("home section sorting pins chosen blocks first and preserves custom order", () => {
  const { cd, ctx } = runtime("visuals");
  const mod = cd.modules.get("visuals");
  mod._CD = cd;
  const keys = ["recent", "made-for-you", "flow", "charts"];
  // Default: flowFirst puts flow to top
  const def = mod._getHomeConfig();
  assert.deepEqual([...mod._sortHomeKeys(keys, def.order)], ["flow", "recent", "made-for-you", "charts"]);

  // Custom order preserves user arrangement and appends unknown blocks
  const sorted = [...mod._sortHomeKeys(keys, ["charts", "made-for-you", "recent"])];
  assert.deepEqual(sorted, ["charts", "made-for-you", "recent", "flow"]);

  // Home route guard
  ctx.location = { pathname: "/ru/" };
  assert.equal(mod._isHomeRoute(), true);
  ctx.location = { pathname: "/ru/profile/123/loved" };
  assert.equal(mod._isHomeRoute(), false);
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

test("Flow+ RecoEngine applies language, character, mood filters and weights Flow learning", () => {
  const { ctx } = runtime("reco");
  const engine = ctx.window.CleanDeezerRecoEngine;
  assert.ok(engine);

  // Flow source boosts passive learning signal
  assert.ok(engine.outcomeWeight("complete", "flow") > engine.outcomeWeight("complete", "other"));
  assert.ok(engine.outcomeWeight("like", "flow") > engine.outcomeWeight("like", "other"));

  // Language matcher
  assert.equal(engine.matchesLanguage({ title: "Кино", artist: "Виктор Цой" }, "ru"), true);
  assert.equal(engine.matchesLanguage({ title: "Starboy", artist: "The Weeknd" }, "ru"), false);
  assert.equal(engine.matchesLanguage({ title: "Starboy", artist: "The Weeknd" }, "foreign"), true);
  assert.equal(engine.matchesLanguage({ title: "Midnight Lo-Fi Beat", artist: "Chill" }, "instrumental"), true);

  // Ranking with mood + ru filters prioritizes matching candidates
  const now = 1_700_000_000_000;
  const profile = engine.buildProfile([], now);
  const ranked = engine.rankCandidates(
    [
      { id: "1", title: "English Pop", artist: "Artist A", artistId: "a1", rank: 200000 },
      { id: "2", title: "Бодрый трек", artist: "Артист Б", artistId: "a2", moodTag: "energetic", rank: 150000 }
    ],
    { profile, filters: { mood: "energetic", language: "ru" }, now, rnd: () => 0.5 }
  );
  assert.equal(ranked[0].id, "2");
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

test("settings import preserves previous data on invalid JSON shape or failed storage", () => {
  const { ctx, cd } = runtime();
  let raw = '{"audio:normalize":true}', notifications = 0;
  ctx.localStorage = { getItem: () => raw, setItem() { throw Error("quota"); } };
  cd.on("settings:imported", () => notifications++);
  for (const bad of [[], null, {}, { unrelated: 1 }]) assert.throws(() => cd.importSettings(bad));
  assert.throws(() => cd.importSettings({ "audio:normalize": false }));
  assert.equal(raw, '{"audio:normalize":true}');
  assert.equal(notifications, 0);
  ctx.localStorage.setItem = (_, value) => { raw = value; };
  cd.importSettings({ "audio:normalize": false });
  assert.equal(notifications, 1);
  assert.equal(JSON.parse(raw)["audio:normalize"], false);
});

test("Alt+Shift+M triggers only the mix, Alt+M opens settings", () => {
  const { ctx, cd, mod } = runtime("hotkeys", "reco");
  const handlers = [], actions = [];
  ctx.document.getElementById = () => ({});
  ctx.document.addEventListener = (name, fn) => { if (name === "keydown") handlers.push(fn); };
  cd.addStyle = cd._watchProfileMenu = () => {};
  cd.openPanel = () => actions.push("settings");
  cd._injectCoreUI();
  mod("hotkeys").setup(cd);
  mod("reco").generateMix = () => actions.push("mix");
  for (const shiftKey of [true, false]) {
    for (const fn of handlers) fn({ altKey: true, shiftKey, code: "KeyM", preventDefault() {} });
  }
  assert.deepEqual(actions, ["mix", "settings"]);
});

test("a notified update can be installed after enabling automatic updates", async () => {
  const { cd, mod } = runtime("system");
  const system = mod("system");
  system._CD = cd;
  system._run = Symbol();
  system._checkUpdates = async () => ({ ok: true, target: "new", hasUpdate: true });
  let calls = 0;
  system._applyUpdate = () => calls++;
  cd.setSetting("system:autoUpdate", false);
  await system._checkAndMaybeAutoUpdate();
  cd.setSetting("system:autoUpdate", true);
  await system._checkAndMaybeAutoUpdate();
  assert.equal(calls, 0);
  cd.emit("player:state", { playing: false });
  assert.equal(calls, 1);
});

test("the latest playlist wins even when an older response arrives last", async () => {
  const { cd, mod } = runtime("playlist-sort");
  const p = mod("playlist-sort");
  p._CD = cd;
  const first = Promise.withResolvers(), played = [];
  cd.net.json = url => url.includes("/11/") ? first.promise : Promise.resolve({ data: [{ id: 22 }] });
  cd.dz.raw = () => ({ play: options => played.push(options.id[0]) });
  const slow = p._sortAndPlay("11", "title");
  await p._sortAndPlay("22", "title");
  first.resolve({ data: [{ id: 11 }] });
  await slow;
  assert.deepEqual(played, ["22"]);
});

function mixRuntime(...names) {
  const env = runtime("reco", "flow", ...names);
  const { cd, mod, ctx } = env;
  const reco = mod("reco"), flow = mod("flow");
  reco._CD = flow._CD = cd;
  reco.active = flow.active = true;
  reco._run = Symbol();
  const rows = [], store = vm.runInContext("RecoStore", ctx);
  store.all = async () => rows;
  store.add = async row => rows.push(row);
  return { ...env, reco, flow, rows, store };
}

test("empty queue ends both the timer and history session while a missing sample does not", () => {
  const { cd, st, mod, reco, rows } = mixRuntime("sleep-timer");
  const timer = mod("sleep-timer");
  timer._CD = cd;
  cd.dz.pause = () => assert.fail("paused a new session");
  timer._startEndOfTrack();
  for (let i = 0; i < 5; i++) reco._trackTick();
  for (const state of [null, { song: null, playing: false, count: 0 }]) {
    reco._trackTick(state);
    timer._tick(state);
    assert.equal(rows.length, state ? 1 : 0);
  }
  assert.equal(timer._state, null);
  timer._tick({ ...st, song: { id: "2" } });
  reco._trackTick();
  assert.equal(reco._activeTrack.playedSec, 1);
});

test("history uses the source at track start and excludes likes from listening time", async () => {
  const { ctx, st, rows, reco } = mixRuntime("stats");
  for (let i = 0; i < 5; i++) reco._trackTick();
  reco._flowPlusActive = true;
  reco._trackTick({ ...st, song: { id: "2" } });
  assert.equal(rows[0].source, "other");
  rows.length = 0;
  reco.recordLike({ id: "3", duration: 240 });
  const stats = ctx.window.CleanDeezerStatsEngine;
  assert.equal(stats.aggregate(rows).totalMinutes, 0);
  assert.equal(stats.timeline(rows, 0, false).length, 0);
  const summary = await reco.getHistorySummary();
  assert.equal(summary.likedCount, 1);
  assert.equal(summary.recent.length, 0);
});

test("only an add-favorite action inside the player records its current song", () => {
  const { cd, ctx, reco, rows } = mixRuntime();
  ctx.window.addEventListener = ctx.window.removeEventListener = () => {};
  ctx.setTimeout = () => 0;
  reco.setup(cd);
  const click = (player, id) => reco._onLikeClick({ target: { closest: () => ({
    closest: () => player, getAttribute: name => name === "data-testid" ? id : null
  }) } });
  click(false, "add_to_favorite_button_off");
  click(true, "add_to_favorite_button_on");
  assert.equal(rows.length, 0);
  click(true, "add_to_favorite_button_off");
  assert.equal(rows[0].trackId, "1");
  reco.teardown(cd);
});

test("recent tracks use event time even when cloud history was appended later", async () => {
  const { reco, rows } = mixRuntime();
  rows.push({ trackId: "1", outcome: "complete", at: 1700000000000 },
    { trackId: "2", outcome: "complete", at: 1600000000000 });
  assert.equal((await reco.getHistorySummary(1)).recent[0].id, "1");
});

test("IndexedDB retries after failure and orders records before trimming", async () => {
  const { ctx } = runtime("reco");
  const store = vm.runInContext("RecoStore", ctx);
  let calls = 0;
  const getAll = () => {
    const req = { result: [{ at: 2 }, { at: 1 }] };
    queueMicrotask(() => req.onsuccess());
    return req;
  };
  ctx.indexedDB = { open() {
    if (++calls === 1) throw Error("temporary");
    const req = { result: { transaction: () => ({ objectStore: () => ({ getAll }) }) } };
    queueMicrotask(() => req.onsuccess());
    return req;
  } };
  await assert.rejects(store.all(), /temporary/);
  assert.equal((await store.all(1))[0].at, 2);
  assert.equal(calls, 2);
});

test("cloud playback timestamps are stable, missing dates skipped and failed writes not counted", async () => {
  const { cd, reco, store, rows, ctx } = mixRuntime();
  cd.log = () => {};
  const data = [{ SNG_ID: 1, DATE_ADD: "2026-12-01 10:00:00" }, { SNG_ID: 2 }];
  reco._gwCall = async method => method === "deezer.getUserData"
    ? { USER: { USER_ID: 1 }, checkForm: "ok" } : { TAB: { history: { data } } };
  assert.equal(await reco.syncCloudHistory(true), 1);
  vm.runInContext("Date.now = () => 1900000000000", ctx);
  assert.equal(await reco.syncCloudHistory(true), 0);
  assert.equal(rows[0].at, Date.parse("2026-12-01T10:00:00"));
  data.push({ SNG_ID: 3, TS: 1700000000000 });
  store.add = async () => { throw Error("quota"); };
  assert.equal(await reco.syncCloudHistory(true), 0);
  assert.equal(reco._mapGwTrack(data[2], "complete", "cloud_history").at, 1700000000000);
});

test("disabled recommendations ignore pending sync", async () => {
  const { cd, reco, rows } = mixRuntime();
  const user = Promise.withResolvers();
  reco._gwCall = method => method === "deezer.getUserData" ? user.promise :
    Promise.resolve({ TAB: { history: { data: [{ SNG_ID: 1, TS: 1700000000 }] } } });
  const sync = reco.syncCloudHistory(true);
  cd._stopModule(reco);
  user.resolve({ USER: { USER_ID: 1 }, checkForm: "ok" });
  await sync;
  assert.equal(rows.length, 0);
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

test("Flow+ popular starts on an empty profile", async () => {
  const { cd, reco } = mixRuntime();
  let song;
  cd.net.json = async url => url.includes("/chart/") ? { data: [{ id: 42, artist: { id: 5 } }] } : null;
  cd.dz.raw = () => ({ play: options => { song = options.id[0]; } });
  await reco.generateMix("foryou", { filters: { character: "popular" } });
  assert.equal(song, "42");
});

test("pause cancels pending playlist, Flow and Flow+ starts", async () => {
  for (const kind of ["playlist", "genre", "popular"]) {
    const { cd, flow, reco, mod, st } = mixRuntime("playlist-sort");
    const sort = mod("playlist-sort");
    sort._CD = cd;
    sort._tracks = async () => [{ id: 77 }];
    const played = [];
    cd.dz.raw = () => ({
      control: { pause() { st.playing = false; } },
      play(options) { played.push(options); }
    });
    cd.net.json = async () => ({ data: [{ id: 42, artist: { id: 5 } }] });
    const job = kind === "playlist" ? sort._sortAndPlay(1, "title")
      : kind === "genre" ? flow._startNativeFlow({ genre: "1" })
      : reco.generateMix("foryou", { filters: { character: "popular" } });
    assert.equal(cd.dz.pause(), true);
    await job;
    assert.deepEqual(played, [], kind);
    assert.equal(st.playing, false);
  }
});

test("superseded genre and mood searches skip secondary requests", async () => {
  for (const filters of [{ genre: "1" }, { mood: "test" }]) {
    const { cd, flow, reco } = mixRuntime();
    reco._gwCall = null;
    flow._getNativeMoodMeta = () => ({ query: "test" });
    let calls = 0;
    cd.net.json = async () => {
      calls++;
      return { data: [1, 2, 3, 4].map(id => ({ id })) };
    };
    const job = flow._startNativeFlow(filters);
    cd.dz.beginPlayback();
    assert.equal(await job, false);
    assert.equal(calls, 1);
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

test("JSON cache coalesces identical requests, retries errors and bounds positive and negative entries", async () => {
  const { cd, ctx } = runtime();
  let now = 0, calls = 0;
  const base = "https://api.deezer.com/track/";
  Object.assign(ctx, { AbortController, Date: { now: () => now }, fetch: async url => {
    calls++;
    if (url.endsWith("fail")) throw Error("offline");
    if (url.endsWith("missing")) return { status: 404 };
    return { ok: true, json: async () => ({ url }) };
  } });
  await Promise.all(Array.from({ length: 20 }, () => cd.net.json(base + 1)));
  assert.equal(calls, 1);
  await cd.net.json(base + 1, { fresh: true });
  await Promise.all([500, 900].map(timeoutMs => cd.net.json(base + 2, { timeoutMs })));
  assert.equal(calls, 4);
  for (let i = 0; i < 2; i++) await assert.rejects(cd.net.json(base + "fail"), /offline/);
  assert.equal(calls, 6);
  await assert.rejects(cd.net.json("https://example.invalid/"));
  for (let i = 0; i < 300; i++) await cd.net.json(base + i);
  assert.equal(cd._cache.size, 256);
  await cd.net.json(base + 44);
  assert.equal(await cd.net.json(base + "missing"), null);
  assert.ok(cd._cache.has(base + 44));
  assert.ok(!cd._cache.has(base + 45));
  now += 600001;
  await cd.net.json(base + 1);
  assert.equal(cd._cache.size, 1);
  assert.equal(cd.net._pending.size, 0);
});

test("Flow throttles offline retries, coalesces history reads and leaves an empty result idle", async () => {
  const { cd, flow, ctx, store } = mixRuntime();
  let now = 0, reads = 0, requests = 0, offline = true, retry;
  Object.assign(ctx, { Date: { now: () => now }, setTimeout: () => 0, clearTimeout() {} });
  cd.addStyle = flow._ensureSidebarItem = flow._syncDynamicUi = () => {};
  flow.setup(cd);
  flow._isOpen = true;
  const wrap = { children: [1], querySelector: () => ({ addEventListener: (_, fn) => { retry = fn; } }) };
  flow._pageEl = { querySelector: key => key === "#cd-flow-artists-wrap" ? wrap : null };
  flow._findUserId = () => "123";
  store.all = async () => { reads++; return []; };
  cd.net.json = async () => { requests++; if (offline) throw Error("offline"); return { data: [] }; };
  const tick = async () => {
    now += 1000;
    cd.emit("player:state", {});
    await flow._lowerJob?.promise;
  };
  await Promise.all([tick(), flow._renderLowerBlocks()]);
  for (let i = 1; i < 60; i++) await tick();
  assert.equal(reads, 3);
  assert.equal(requests, 9);
  offline = false;
  retry();
  await flow._lowerJob.promise;
  now += 300000;
  await tick();
  assert.equal(reads, 4);
  assert.equal(requests, 12);
  cd.emit("player:track", {});
  await flow._lowerJob.promise;
  assert.equal(reads, 5);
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
  assert.equal(draws, 36);
  assert.equal(reads, 0);
  flow._stopVisualizer();
});

test("bidirectional dislike syncs Flow+ bans to Deezer gateway, prunes mix, and imports native exclusions", async () => {
  const { cd, reco, rows, st } = mixRuntime("player-controls");
  st.song = { id: "10", artistId: "50" };
  const gwCalls = [];
  reco._gwToken = "tok123";
  reco._gwCall = async (method, body) => {
    gwCalls.push({ method, body });
    if (method === "deezer.pageProfile" && body?.tab === "exclusions") {
      return {
        TAB: {
          exclusions: {
            tracks: [{ SNG_ID: "701" }],
            artists: [{ ART_ID: "801", ART_NAME: "Native Banned" }]
          }
        }
      };
    }
    return true;
  };

  let skips = 0;
  cd.dz.next = () => { skips++; return true; };
  reco._flowPlusActive = true;
  reco._flowPlusIds = new Set(["10", "11", "12"]);
  reco._lastMix = {
    tracks: [
      { id: "10", artistId: "50", title: "Bad Song", artist: "Artist A" },
      { id: "11", artistId: "50", title: "Other Song", artist: "Artist A" },
      { id: "12", artistId: "60", title: "Good Song", artist: "Artist B" }
    ]
  };

  // Dislike track -> blocks locally, records dislike, prunes track, pushes to gateway, skips
  reco.dislikeTrack({ id: "10", artistId: "50", title: "Bad Song", artist: "Artist A" });
  await Promise.resolve();
  assert.ok(reco._getBlocked().tracks.has("10"));
  assert.equal(rows.at(-1)?.outcome, "dislike");
  assert.deepEqual(reco._lastMix.tracks.map(t => t.id), ["11", "12"]);
  assert.equal(skips, 1);
  assert.ok(gwCalls.some(c => c.method === "song.ban" && c.body?.SNG_ID === "10"));

  // Dislike artist -> blocks artist, prunes remaining tracks of artist 50, pushes artist ban
  reco.dislikeArtist({ id: "11", artistId: "50", title: "Other Song", artist: "Artist A" });
  await Promise.resolve();
  assert.ok(reco._getBlocked().artists.has("50"));
  assert.deepEqual(reco._lastMix.tracks.map(t => t.id), ["12"]);
  assert.ok(gwCalls.some(c => c.method === "artist.ban" && c.body?.ART_ID === "50"));

  // Sync native exclusions from Deezer into Flow+
  const imported = await reco.syncNativeExclusions("42", "tok123");
  assert.equal(imported, 2);
  assert.ok(reco._getBlocked().tracks.has("701"));
  assert.ok(reco._getBlocked().artists.has("801"));

  // Passive gw-light.php observation learns custom ban method and mirrors to Flow+
  reco._observeOutgoingRequest(
    "https://www.deezer.com/ajax/gw-light.php?method=user.banTrackCustom&api_token=freshTok",
    JSON.stringify({ sng_id: "909" }),
    true
  );
  assert.equal(reco._gwToken, "freshTok");
  assert.ok(reco._getBlocked().tracks.has("909"));
  assert.equal(cd.getSetting("reco:learnedGwBan")?.track?.method, "user.banTrackCustom");
});

test("Flow+ session adaptation penalizes dislikes/skips, boosts favorites, and rotates style clusters", () => {
  const { cd, ctx, reco, mod } = mixRuntime("player-controls");
  const engine = ctx.window.CleanDeezerRecoEngine;
  const now = Date.now();
  const profile = engine.buildProfile([
    { trackId: "1", artistId: "A1", artist: "One", outcome: "complete", at: now - 10 * 86400000 },
    { trackId: "2", artistId: "A2", artist: "Two", outcome: "like", at: now - 10 * 86400000 },
    { trackId: "3", artistId: "A3", artist: "Three", outcome: "complete", at: now - 10 * 86400000 },
    { trackId: "4", artistId: "A4", artist: "Four", outcome: "complete", at: now - 10 * 86400000 },
    { trackId: "5", artistId: "A5", artist: "Five", outcome: "complete", at: now - 10 * 86400000 },
    { trackId: "6", artistId: "A6", artist: "Six", outcome: "complete", at: now - 10 * 86400000 }
  ], now);

  const session = reco._resetSessionState();
  reco._recordSessionFeedback("like", { id: "20", artistId: "A2", artist: "Two" });
  reco._recordSessionFeedback("skip", { id: "30", artistId: "A3", artist: "Three" });
  reco._recordSessionFeedback("dislike", { id: "40", artistId: "A4", artist: "Four" });

  const ranked = engine.rankCandidates([
    { id: "101", artistId: "A4", baseScore: 1 },
    { id: "102", artistId: "A3", baseScore: 1 },
    { id: "103", artistId: "A2", baseScore: 1 }
  ], { profile, session, rnd: () => 0.5 });

  assert.equal(ranked[0].id, "103");
  assert.equal(ranked.at(-1).id, "101");

  // Style change rotates seed cluster and clears vibe anchor
  const beforeSeeds = reco._pickClusterSeeds(profile, reco._getBlocked(), session, [], 3).map(a => a.id);
  reco.adjustWave("change_style", { regenerate: false, silent: true });
  const afterSeeds = reco._pickClusterSeeds(profile, reco._getBlocked(), session, [], 3).map(a => a.id);
  assert.notDeepEqual(beforeSeeds, afterSeeds);

  // Player dislike menu actions route to Flow+ wave adjustments
  const pc = mod("player-controls");
  pc._CD = cd;
  reco._flowPlusActive = true;
  let adjusted = null;
  reco.adjustWave = (act) => { adjusted = act; };
  pc._handleDislikeMenuAction("more_favorites");
  assert.equal(adjusted, "more_favorites");
  pc._handleDislikeMenuAction("change_style");
  assert.equal(adjusted, "change_style");
});

test("exclusions observer ignores own requests, rejects gateway error responses, and keeps row scraping track-only", async () => {
  const { cd, ctx, reco, rows } = mixRuntime();
  ctx.location = { hostname: "www.deezer.com", pathname: "/account/exclusions" };
  let serverError = true;
  const baseFetch = async () => ({
    ok: true,
    clone() { return this; },
    async json() {
      return serverError
        ? { error: { GATEWAY_ERROR: "invalid method" }, results: {} }
        : { error: [], results: true };
    }
  });
  ctx.window.fetch = baseFetch;
  reco._installExclusionsHooks();
  ctx.fetch = ctx.window.fetch;
  reco._gwToken = "tok";
  reco._flowPlusActive = true;
  cd.dz.next = () => true;

  // 1. Dislike with server gateway error: only 1 record, 1 skip, method NOT learned, push marked unconfirmed
  reco.dislikeTrack({ id: "100", artistId: "200", title: "Track 100", artist: "Art" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(rows.filter(r => r.trackId === "100").length, 1);
  assert.equal(reco._session.consecutiveSkips, 1);
  assert.equal(cd.getSetting("reco:learnedGwBan"), undefined);
  assert.equal(reco._syncDiag?.lastPushOk, false);
  assert.match(reco._syncDiag?.lastError || "", /invalid method|server_unconfirmed/);

  // 2. Native Deezer request that fails with gateway error does NOT learn or ban
  await ctx.window.fetch(
    "https://www.deezer.com/ajax/gw-light.php?method=user.badBan&api_token=t1",
    { method: "POST", body: JSON.stringify({ sng_id: "333" }) }
  );
  await new Promise(r => setTimeout(r, 10));
  assert.equal(reco._getBlocked().tracks.has("333"), false);
  assert.equal(cd.getSetting("reco:learnedGwBan"), undefined);

  // 3. Confirmed native Deezer request DOES learn and ban
  serverError = false;
  await reco._gwCall("song.ban", { SNG_ID: "555" }, "tok");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reco._getBlocked().tracks.has("555"), false);
  assert.equal(cd.getSetting("reco:learnedGwBan"), undefined);
  await ctx.window.fetch(
    "https://www.deezer.com/ajax/gw-light.php?method=user.realBan&api_token=t2",
    { method: "POST", body: JSON.stringify({ sng_id: "444" }) }
  );
  await new Promise(r => setTimeout(r, 10));
  assert.equal(reco._getBlocked().tracks.has("444"), true);
  assert.equal(cd.getSetting("reco:learnedGwBan")?.track?.method, "user.realBan");

  // 4. Exclusions page scrape: track row with /track/40 + /artist/50 must NOT ban artist 50
  const makeLink = (href, text) => ({ getAttribute: () => href, textContent: text });
  const trackRow = { querySelectorAll: () => [makeLink("/track/40", "Song"), makeLink("/artist/50", "Artist 50")] };
  const artistRow = { querySelectorAll: () => [makeLink("/artist/60", "Artist 60")] };
  const nested = { parentElement: trackRow, querySelectorAll: () => [makeLink("/artist/50", "Artist 50")] };
  ctx.document.querySelector = () => ({ querySelectorAll: () => [trackRow, nested, artistRow] });
  const scraped = reco._scrapeExclusionsPage();
  assert.equal(scraped, 2);
  assert.equal(reco._getBlocked().tracks.has("40"), true);
  assert.equal(reco._getBlocked().artists.has("50"), false);
  assert.equal(reco._getBlocked().artists.has("60"), true);

  reco._uninstallExclusionsHooks();
});

test("one dislike never counts its own transition as a second skip", () => {
  for (const seconds of [1, 5]) {
    for (const action of ["dislikeTrack", "dislikeArtist"]) {
      const { cd, reco, rows, st } = mixRuntime();
      st.song = { id: "1", artistId: "7" };
      reco._flowPlusActive = true;
      reco._flowPlusIds = new Set(["1", "2"]);
      reco._lastMix = { tracks: [st.song, { id: "2" }] };
      reco.generateMix = () => assert.fail("unexpected pivot");
      cd.dz.next = () => { st.song = { id: "2", artistId: "8" }; return true; };
      for (let i = 0; i < seconds; i++) reco._trackTick();
      reco[action](st.song);
      reco._trackTick();
      assert.deepEqual(rows.map(row => row.outcome), ["dislike"]);
      assert.equal(reco._session.consecutiveSkips, 1);
      assert.equal(reco._activeTrack.id, "2");
    }
  }
});

test("native and direct bans require positive server acknowledgement", async () => {
  const { cd, ctx, reco } = mixRuntime();
  ctx.location = { hostname: "www.deezer.com" };
  let result;
  ctx.window.fetch = async () => ({
    ok: true, clone() { return this; }, json: async () => ({ error: [], results: result })
  });
  reco._installExclusionsHooks();
  ctx.fetch = ctx.window.fetch;
  reco._gwToken = "mock";
  for (result of [false, {}, { success: false }, { ok: false }, { unknown: 1 }]) {
    await ctx.fetch("https://www.deezer.com/ajax/gw-light.php?method=user.customBan", { body: '{"SNG_ID":"44"}' });
    const push = await reco.pushNativeExclusion("track", { id: "22" }, () => true);
    assert.equal(push.ok, false);
    assert.equal(reco._syncDiag.lastPushOk, false);
    assert.equal(reco._getBlocked().tracks.has("44"), false);
    assert.equal(cd.getSetting("reco:learnedGwBan"), undefined);
  }
  result = { success: true };
  assert.equal((await reco.pushNativeExclusion("track", { id: "22" })).ok, true);
});

test("failed profile sync preserves diagnosis and excludes credentials", async () => {
  const { reco, ctx } = mixRuntime();
  ctx.location = { hostname: "www.deezer.com" };
  ctx.fetch = async url => ({ ok: true, json: async () => url.includes("getUserData")
    ? { results: { USER: { USER_ID: 1 }, checkForm: "mock_secret" } }
    : { error: { METHOD: "mock_secret" }, results: {} } });
  await reco.syncCloudHistory(true);
  assert.match(reco._syncDiag.syncError, /история.*исключения/);
  assert.doesNotMatch(JSON.stringify(reco._syncDiag), /mock_secret/);
  assert.ok(!reco._cloudSyncAt);
});

test("fallback skip is independent of gateway latency and respects a changed song", async () => {
  for (const moved of [false, true]) {
    const { cd, reco, st } = mixRuntime();
    const pending = Promise.withResolvers();
    reco._gwToken = "mock";
    reco._gwCall = () => pending.promise;
    let skips = 0;
    cd.dz.next = () => ++skips;
    reco.dislikeTrack(st.song, { triggerNative: async () => false });
    if (moved) st.song = { id: "2" };
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(skips, moved ? 0 : 1);
    pending.resolve(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(skips, moved ? 0 : 1);
  }
});

test("undo survives repeated imports and restores rediscover and favorite candidates", async () => {
  const { cd, reco, rows } = mixRuntime();
  const song = { id: "77", artistId: "7", title: "Test", artist: "A" };
  rows.push({ ...song, trackId: song.id, outcome: "like", at: Date.now() - 10 * 86400000 });
  reco._blockTrack(song);
  reco._undoBlock();
  reco._blockArtist("8", "B");
  reco._unblockArtist("8");
  assert.equal(reco._mergeNativeExclusions(["77"], [{ id: "8" }]), 0);
  cd.net.json = async () => ({ data: [] });
  const played = [];
  cd.dz.play = ids => { played.push(...ids); return true; };
  await reco.generateMix("rediscover");
  await reco.generateMix("foryou");
  assert.deepEqual(played, ["77", "77"]);
  reco._blockTrack(song);
  reco._blockArtist("8", "B");
  assert.ok(reco._getBlocked().tracks.has("77"));
  assert.ok(reco._getBlocked().artists.has("8"));
});

test("Desktop routes exclusions through the locale hash and never bans artists on the tracks tab", async () => {
  const { ctx, reco, mod, cd } = mixRuntime("player-controls");
  const pc = mod("player-controls");
  pc._CD = cd;
  pc._triggerNativeFlowMenuAction = () => assert.fail("exclusions must not open the native player popover");
  mod("flow").close = () => {};
  ctx.location = ctx.window.location = { pathname: "/ru/", hash: "#/ru/" };
  await pc._openExclusionsPage();
  assert.equal(ctx.location.hash, "#/ru/exclusions/tracks");
  const artist = { getAttribute: () => "/ru/#/ru/artist/123" };
  ctx.document.querySelector = () => ({ querySelectorAll: () => [{ querySelectorAll: () => [artist] }] });
  assert.equal(reco._scrapeExclusionsPage(), 0);
  ctx.location.hash = "#/ru/exclusions/artists";
  assert.equal(reco._scrapeExclusionsPage(), 1);
});

test("Desktop reads paginated recommendation edges and checks mutation ids and flags", async () => {
  const { ctx, reco, cd } = mixRuntime();
  const calls = [];
  let bad = "";
  const client = {
    cache: {},
    async query({ query, fetchPolicy }) {
      assert.equal(fetchPolicy, "no-cache");
      const list = query.definitions[0].selectionSet.selections[0].selectionSet.selections[1].selectionSet.selections[0];
      const kind = list.name.value;
      const more = kind === "tracks" && list.arguments.length === 1;
      calls.push(kind);
      return { data: { me: { bannedFromRecommendation: { [kind]: {
        pageInfo: { hasNextPage: more, endCursor: "next" },
        edges: [{ node: { id: kind === "artists" ? "99" : more ? "2" : "3", name: "Artist", isBannedFromRecommendation: true } }]
      } } } } };
    },
    async mutate({ mutation }) {
      const action = mutation.definitions[0].selectionSet.selections[0];
      const kind = action.selectionSet.selections[0].name.value;
      assert.equal(action.arguments[0].name.value, kind + "Id");
      calls.push(action.name.value);
      const banned = action.name.value.startsWith("ban");
      return { data: { [action.name.value]: { [kind]: {
        id: bad === "id" ? "404" : action.arguments[0].value.value,
        isBannedFromRecommendation: bad === "flag" ? !banned : banned
      } } } };
    }
  };
  ctx.document.querySelector = () => ({ __reactFiber$test: { return: { memoizedProps: { value: { client } } } } });
  assert.equal(await reco.syncNativeExclusions("1", "mock"), 3);
  assert.deepEqual([...reco._getBlocked().tracks], ["2", "3"]);
  assert.equal(cd.getSetting("reco:blockedArtistNames")["99"], "Artist");
  assert.equal((await reco.pushNativeExclusion("track", { id: "2" })).ok, true);
  assert.equal((await reco._unblockArtist("99")).ok, true);
  assert.deepEqual(calls.slice(-2), ["banTrackFromRecommendation", "unbanArtistFromRecommendation"]);
  for (bad of ["id", "flag"]) assert.equal((await reco.pushNativeExclusion("track", { id: "2" }, null, true)).ok, false);
});

test("native GraphQL ban and undo are reflected without echo", () => {
  const { reco, rows } = mixRuntime();
  reco._observeRecommendationData({ banTrackFromRecommendation: { track: { id: "33", isBannedFromRecommendation: true } } });
  assert.ok(reco._getBlocked().tracks.has("33"));
  reco._observeRecommendationData({ unbanTrackFromRecommendation: { track: { id: "33", isBannedFromRecommendation: false } } });
  assert.equal(reco._getBlocked().tracks.has("33"), false);
  assert.equal(reco._exclusionWrites.size, 0);
  assert.equal(rows.length, 1);
});

test("track undo waits for an in-flight ban and falls back to typed removal", async () => {
  const { reco, cd } = mixRuntime();
  const pending = Promise.withResolvers();
  const calls = [];
  reco._gwToken = "mock";
  reco._gwCall = async (method, body) => {
    calls.push([method, { ...body }]);
    if (method === "song.ban") return pending.promise;
    return method === "user.removeExclusion" ? { success: true } : false;
  };
  reco._blockTrack({ id: "77" });
  const undo = reco._undoBlock();
  assert.equal(reco._getBlocked().tracks.has("77"), false);
  assert.equal(calls.length, 1);
  pending.resolve(true);
  assert.equal((await undo).ok, true);
  assert.deepEqual(calls, [
    ["song.ban", { SNG_ID: "77" }],
    ["song.unban", { SNG_ID: "77" }],
    ["user.removeExclusion", { type: "song", id: "77" }]
  ]);
  assert.equal(reco._syncDiag.lastPushRemove, true);
  assert.equal(reco._syncDiag.lastPushOk, true);
  assert.equal(cd.getSetting("reco:lastBlock", null), null);
  assert.equal(reco._exclusionWrites.size, 0);
});

test("artist removal stays local on gateway rejection and never issues a ban", async () => {
  const { reco, cd } = mixRuntime();
  cd.setSetting("reco:blockedArtists", ["8", "9"]);
  reco._gwToken = "mock";
  const calls = [];
  reco._gwCall = async (method, body) => {
    calls.push([method, { ...body }]);
    return { success: false };
  };
  assert.equal((await reco._unblockArtist("8")).ok, false);
  assert.deepEqual(calls, [["artist.unban", { ART_ID: "8" }], ["user.removeExclusion", { type: "artist", id: "8" }]]);
  assert.deepEqual([...reco._getBlocked().artists], ["9"]);
  assert.equal(reco._syncDiag.lastPushRemove, true);
  assert.equal(reco._syncDiag.lastPushOk, false);
});

test("confirmed native removals are mirrored without echo and learned separately per kind", async () => {
  const { reco, cd, ctx } = mixRuntime();
  cd.setSetting("reco:blockedTracks", ["45", "46"]);
  cd.setSetting("reco:lastBlock", { id: "46" });
  cd.setSetting("reco:blockedArtists", ["8", "9"]);
  const calls = [];
  let success = false;
  ctx.location = { hostname: "www.deezer.com" };
  ctx.window.fetch = async (url, opts) => {
    calls.push([new URL(url).searchParams.get("method"), JSON.parse(opts.body)]);
    return { ok: true, clone() { return this; }, json: async () => ({ results: success }) };
  };
  reco._installExclusionsHooks();
  ctx.fetch = ctx.window.fetch;
  const remove = async (method, body) => {
    await ctx.fetch("https://www.deezer.com/ajax/gw-light.php?api_token=mock&method=" + method, { body: JSON.stringify(body) });
    await new Promise(resolve => setImmediate(resolve));
  };
  await remove("user.removeExclusion", { type: "song", id: "45" });
  assert.ok(reco._getBlocked().tracks.has("45"));
  assert.equal(cd.getSetting("reco:learnedGwUnban"), undefined);
  success = true;
  await remove("user.removeExclusion", { type: "song", id: "45" });
  await remove("user.unbanArtist", { artist_id: "8" });
  assert.equal(calls.length, 3);
  assert.deepEqual([...reco._getBlocked().tracks], ["46"]);
  assert.deepEqual([...reco._getBlocked().artists], ["9"]);
  assert.equal(cd.getSetting("reco:lastBlock").id, "46");
  assert.equal(cd.getSetting("reco:learnedGwBan"), undefined);
  await reco._undoBlock();
  await reco._unblockArtist("9");
  assert.deepEqual(calls.slice(3), [
    ["user.removeExclusion", { type: "song", id: "46" }],
    ["user.unbanArtist", { artist_id: "9" }]
  ]);
});

test("immediate artist reblock follows the pending removal", async () => {
  const { reco, cd } = mixRuntime();
  cd.setSetting("reco:blockedArtists", ["8"]);
  reco._gwToken = "mock";
  const pending = Promise.withResolvers();
  const calls = [];
  reco._gwCall = async method => {
    calls.push(method);
    return method === "artist.unban" ? pending.promise : true;
  };
  const undo = reco._unblockArtist("8");
  reco._blockArtist("8", "B");
  assert.deepEqual(calls, ["artist.unban"]);
  pending.resolve(true);
  await undo;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["artist.unban", "artist.ban"]);
  assert.ok(reco._getBlocked().artists.has("8"));
  assert.equal(reco._syncDiag.lastPushRemove, false);
});

test("pivot inserts the generated selection after the current song in the player and mix", async () => {
  const { cd, reco, st, rows } = mixRuntime();
  const ids = ["1", "2", "3", "4", "5"];
  st.index = 2;
  st.song = { id: "3" };
  reco._flowPlusActive = true;
  reco._flowPlusIds = new Set(ids);
  reco._lastMix = { tracks: ids.map(id => ({ id })) };
  rows.push({ trackId: "77", artistId: "7", artist: "A", outcome: "like", at: Date.now() - 86400000 });
  cd.net.json = async () => ({ data: [] });
  const calls = [];
  cd.dz.raw = () => ({ getIndexSong: () => st.index, play: opts => calls.push(opts) });
  await reco.adjustWave("auto_pivot");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].insertIndex, 3);
  assert.equal(calls[0].autoplay, false);
  assert.equal(calls[0].addNext, true);
  assert.deepEqual([...calls[0].id], ["77"]);
  assert.deepEqual(Array.from(reco._lastMix.tracks, t => t.id), ["1", "2", "3", "77", "4", "5"]);
});

test("undo block restores track ranking, failed native trigger still skips once, and fast 1s skips pivot upcoming queue", async () => {
  const { cd, ctx, reco, st } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;

  // 1. Undo block makes previously disliked track rankable again
  reco._gwCall = async () => null;
  reco._blockTrack({ id: "77", artistId: "7", title: "Undo Me", artist: "A" });
  assert.equal(reco._getBlocked().tracks.has("77"), true);
  reco._undoBlock();
  assert.equal(reco._getBlocked().tracks.has("77"), false);
  const profile = engine.buildProfile([{ trackId: "77", artistId: "7", outcome: "dislike", at: Date.now() - 86400000 }]);
  const ranked = engine.rankCandidates([{ id: "77", artistId: "7", baseScore: 1 }], {
    profile,
    blockedTracks: reco._getBlocked().tracks,
    unblockedTracks: new Set(cd.getSetting("reco:unblockedTracks", [])),
    rnd: () => 0.5
  });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, "77");

  // 2. Native Flow dislike with triggerNative returning false still calls next() once
  let nexts = 0;
  cd.dz.next = () => { nexts++; return true; };
  reco._flowPlusActive = false;
  st.song = { id: "88", artistId: "8", title: "S88", artist: "A8" };
  reco.dislikeTrack(st.song, { triggerNative: async () => false });
  await new Promise(r => setTimeout(r, 15));
  assert.equal(nexts, 1);

  // 3. Two fast 1-second manual skips trigger auto_pivot with insertNext: true
  reco._resetSessionState();
  reco._flowPlusActive = true;
  reco._flowPlusIds = new Set(["1", "2", "3"]);
  let pivotOpts = null;
  reco.generateMix = (_kind, opts) => { pivotOpts = opts; };
  st.playing = true;
  st.song = { id: "1", artistId: "A1", duration: 180 };
  st.index = 0;
  reco._trackTick(st); // 1s played
  st.song = { id: "2", artistId: "A2", duration: 180 };
  st.index = 1;
  reco._trackTick(st); // flushes track 1 as fast skip #1, plays 1s of track 2
  st.song = { id: "3", artistId: "A3", duration: 180 };
  st.index = 2;
  reco._trackTick(st); // flushes track 2 as fast skip #2 -> auto_pivot!
  assert.equal(pivotOpts?.append, true);
  assert.equal(pivotOpts?.insertNext, true);

  // 4. Small artist pool (<= 5) still rotates seeds when clusterOffset > 0
  const smallProfile = engine.buildProfile([
    { trackId: "1", artistId: "A1", artist: "One", outcome: "complete", at: Date.now() - 86400000 },
    { trackId: "2", artistId: "A2", artist: "Two", outcome: "complete", at: Date.now() - 86400000 },
    { trackId: "3", artistId: "A3", artist: "Three", outcome: "complete", at: Date.now() - 86400000 }
  ]);
  const s = reco._resetSessionState();
  const initialSeeds = reco._pickClusterSeeds(smallProfile, reco._getBlocked(), s, [], 5).map(a => a.id);
  reco.adjustWave("change_style", { regenerate: false, silent: true });
  const rotatedSeeds = reco._pickClusterSeeds(smallProfile, reco._getBlocked(), s, [], 5).map(a => a.id);
  assert.notDeepEqual(initialSeeds, rotatedSeeds);
});

test("miniplayer dislike skips directly even when player-controls menu is active", () => {
  const { cd, ctx } = runtime("reco", "player-controls", "miniplayer");
  cd.addStyle = () => {};
  ctx.document.addEventListener = ctx.document.removeEventListener = () => {};
  ctx.window.addEventListener = ctx.window.removeEventListener = () => {};
  let menuClicks = 0;
  const menuBtn = { id: "cd-dislike-btn", click() { menuClicks++; } };
  ctx.document.getElementById = id => (id === "cd-dislike-btn" ? menuBtn : null);
  ctx.document.querySelector = () => null;
  ctx.document.querySelectorAll = () => [];

  const reco = cd.modules.get("reco");
  const pc = cd.modules.get("player-controls");
  const mp = cd.modules.get("miniplayer");
  reco.setup(cd);
  reco.active = true;
  reco._gwCall = async () => null;
  pc._CD = cd;
  pc.active = true;
  mp.setup(cd);

  let skipped = 0;
  cd.dz.state = () => ({ index: 0, song: { id: "55", artistId: "5", title: "Track 55", artist: "A" } });
  cd.dz.next = () => { skipped++; return true; };

  mp._triggerDislike();
  assert.equal(menuClicks, 0);
  assert.deepEqual([...cd.getSetting("reco:blockedTracks", [])], ["55"]);
  assert.equal(skipped, 1);

  mp.teardown(cd);
  reco.teardown(cd);
});

test("unblocking artist clears dislike penalty, hotkey block avoids double skip, and reco-off artist ban waits for native action", async () => {
  const { cd, reco, st, rows } = mixRuntime();
  reco._gwCall = async () => null;

  // 1. Unblocking an artist removes its dislike record from profile & ranking
  const oldAt = Date.now() - 10 * 24 * 60 * 60 * 1000;
  rows.push({ trackId: "90", artistId: "9", title: "Keep Me", artist: "Art9", duration: 180, playedSec: 180, outcome: "complete", at: oldAt });
  reco.dislikeArtist({ id: "90", artistId: "9", title: "Keep Me", artist: "Art9" }, { skip: false, silent: true });
  await reco._unblockArtist("9", true);
  let played = null;
  cd.dz.play = ids => { played = ids; return true; };
  await reco.generateMix("rediscover", { silent: true });
  assert.deepEqual([...played], ["90"]);

  // 2. _blockTrack (hotkey/panel path with skip: false) marks active track disliked so switching does not count as a skip
  reco._resetSessionState();
  reco._flowPlusActive = true;
  reco._flowPlusIds = new Set(["101", "102"]);
  st.playing = true;
  st.song = { id: "101", artistId: "11", title: "One", artist: "A11", duration: 180 };
  st.index = 0;
  reco._trackTick(st);
  reco._blockTrack(st.song);
  assert.equal(reco._session.consecutiveSkips, 1);
  st.song = { id: "102", artistId: "12", title: "Two", artist: "A12", duration: 180 };
  st.index = 1;
  reco._trackTick(st);
  assert.equal(reco._session.consecutiveSkips, 1);

  // 3. player-controls ban_artist with reco inactive waits for native trigger before calling next()
  const { cd: pcCd, mod } = runtime("player-controls");
  const pc = mod("player-controls");
  pc._CD = pcCd;
  pc.active = true;
  const order = [];
  let resolveTrigger;
  pc._triggerNativeFlowMenuAction = () => new Promise(r => {
    order.push("trigger-start");
    resolveTrigger = val => { order.push("trigger-done"); r(val); };
  });
  pcCd.dz.state = () => ({ index: 2, song: { id: "301", artistId: "31", title: "S", artist: "A" } });
  pcCd.dz.next = () => { order.push("next"); return true; };
  pc._handleDislikeMenuAction("ban_artist", { id: "301", artistId: "31", title: "S", artist: "A" });
  assert.deepEqual(order, ["trigger-start"]);
  resolveTrigger(false);
  await new Promise(r => setTimeout(r, 15));
  assert.deepEqual(order, ["trigger-start", "trigger-done", "next"]);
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

