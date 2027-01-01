import test from "node:test";
import assert from "node:assert/strict";
import { runtime, overlapRuntime } from "./helpers/runtime.mjs";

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
