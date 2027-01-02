import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { runtime, mixRuntime } from "./helpers/runtime.mjs";

test("Flow+ keeps the seed and artist cap when the radio moves to another artist", async () => {
  const { cd, reco, st } = mixRuntime();
  const requests = [];
  cd.dz.play = cd.dz.queue = () => true;
  cd.net.json = async url => {
    if (!url.includes("/radio")) return { data: [] };
    requests.push(url);
    return { data: Array.from({ length: 8 }, (_, i) => ({
      id: 100 + i, title: "Song", artist: { id: 22, name: "B" }
    })) };
  };
  await reco.generateMix("seed", { seedArtist: { id: 11, name: "A" } });
  st.song = { id: reco._lastMix.tracks[0].id, artistId: "22", artist: "B" };
  await reco.generateMix("seed", { append: true });
  assert.equal(requests.length, 2);
  assert.ok(requests.every(url => url.includes("/artist/11/")));
  assert.equal(reco._lastMix.tracks.length, 3);
});

test("Flow+ allows an artist back after 29 intervening tracks", () => {
  const engine = runtime("reco").ctx.window.CleanDeezerRecoEngine;
  const previousTracks = Array.from({ length: 29 }, (_, i) => ({ artistId: String(i + 1) }));
  const ranked = engine.rankCandidates([
    { id: "a", artistId: "1", baseScore: 10 }, { id: "b", artistId: "30" }
  ], { previousTracks, artistLimit: 1 });
  assert.deepEqual(Array.from(ranked, t => t.id), ["b", "a"]);
});

test("Flow+ respects both sides of an insertion and favors related artists on close scores", () => {
  const engine = runtime("reco").ctx.window.CleanDeezerRecoEngine;
  const ranked = engine.rankCandidates([
    { id: "1", artistId: "B", baseScore: 5 },
    { id: "2", artistId: "C", baseScore: 1.1 },
    { id: "3", artistId: "D", baseScore: 1 }
  ], {
    previousTracks: [{ artistId: "A" }, { artistId: "X" }],
    upcomingTracks: [{ artistId: "B" }, { artistId: "B" }],
    relatedArtists: new Map([["X", new Set(["D"])]]),
    artistLimit: 2, rnd: () => 0.5
  });
  assert.deepEqual(Array.from(ranked, t => t.id), ["3", "2"]);
});

test("repeated skips weigh more, fade over time, and outweigh older plays", () => {
  const engine = runtime("reco").ctx.window.CleanDeezerRecoEngine;
  const now = Date.now();
  const rec = (trackId, outcome, age) => ({ trackId, outcome, at: now - age * engine.HALF_LIFE_MS });
  const profile = engine.buildProfile([
    rec("a", "skip", 0), rec("a", "skip", 0),
    rec("b", "skip", 0),
    rec("c", "skip", 2),
    rec("d", "complete", 3), rec("d", "skip", 0.05),
    rec("e", "complete", 3)
  ], now);
  const ranked = engine.rankCandidates(["a", "b", "c", "d", "e"].map(id => ({ id })), { profile, now, rnd: () => 0.5 });
  assert.deepEqual(Array.from(ranked, t => t.id), ["e", "c", "d", "b", "a"]);
});

test("discovery ignores favoriteBoost and favorite character filter, and more_favorites exits discovery", async () => {
  const { cd, reco, rows } = mixRuntime();
  cd.dz.play = () => true;
  const radio = [
    ...Array.from({ length: 30 }, (_, i) => ({ id: i + 1, artist: { id: i + 1 } })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: i + 100, artist: { id: i + 100 } }))
  ];
  cd.net.json = async url => ({ data: url.includes("/radio") ? radio : [] });
  for (let i = 1; i <= 30; i++) rows.push({ trackId: i, artistId: i, outcome: "like", at: Date.now() });
  cd.setSetting("reco:discovery", 20);
  reco.setFlowFilters({ character: "favorite" });
  reco.adjustWave("more_favorites", { regenerate: false, silent: true });
  await reco.generateMix("discovery");
  assert.equal(reco._session.favoriteBoost, false);
  assert.equal(reco._lastMix.tracks.length, 30);
  assert.ok(reco._lastMix.tracks.filter(t => Number(t.id) >= 100).length >= 22);
  await reco.adjustWave("more_favorites", { silent: true });
  assert.equal(reco._lastKind, "foryou");
  assert.equal(reco._session.favoriteBoost, true);
  assert.ok(reco._lastMix.tracks.filter(t => Number(t.id) < 100).length >= 24);
});

test("rediscover puts a week-old listen ahead of yesterday's repeats", async () => {
  const { cd, reco, rows } = mixRuntime();
  cd.dz.play = () => true;
  for (let i = 1; i <= 30; i++) {
    for (const days of [1, 2, 3]) rows.push({
      trackId: i, artistId: i, at: Date.now() - days * 86400000, outcome: "complete"
    });
  }
  rows.push({ trackId: 99, artistId: 99, at: Date.now() - 9 * 86400000, outcome: "complete" });
  await reco.generateMix("rediscover");
  assert.equal(reco._lastMix.tracks[0].id, "99");
  assert.equal(reco._lastMix.tracks.length, 30);
});

test("Flow+ balances discoveries when possible and fills a sparse queue", async () => {
  const { cd, reco, rows } = mixRuntime();
  cd.dz.play = () => true;
  const data = Array.from({ length: 30 }, (_, i) => ({ id: i + 100, artist: { id: i + 100 } }));
  cd.net.json = async url => ({ data: url.includes("/radio") ? data : [] });
  for (let i = 1; i <= 30; i++) rows.push({ trackId: i, artistId: i, outcome: "like", at: Date.now() });
  for (const percent of [0, 40, 100]) {
    cd.setSetting("reco:discovery", percent);
    await reco.generateMix("foryou");
    const tracks = reco._lastMix.tracks;
    assert.equal(tracks.length, 30);
    assert.equal(tracks.filter(t => Number(t.id) >= 100).length, percent * 30 / 100);
  }
  data.length = 2;
  await reco.generateMix("foryou");
  assert.equal(reco._lastMix.tracks.length, 30);
});

test("instrumental excludes unmarked tracks and explicit vocal versions", () => {
  const engine = runtime("reco").ctx.window.CleanDeezerRecoEngine;
  assert.equal(engine.matchesLanguage({ title: "Yesterday", artist: "Артист" }, "ru"), false);
  const ranked = engine.rankCandidates([
    { id: 1, title: "Yesterday" }, { id: 2, title: "Yesterday (Instrumental)" },
    { id: 3, title: "Yesterday (Vocal Mix)", isInstrumental: true }
  ], { filters: { language: "instrumental" } });
  assert.deepEqual(Array.from(ranked, t => t.id), ["2"]);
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

test("timeline groups active days, excludes skips and filters dates", () => {
  const { ctx } = runtime("stats");
  const engine = vm.runInContext("StatsEngine", ctx);
  const records = [1, 2, 3].map(day => ({ trackId: "1", playedSec: 60, at: new Date(2026, 0, day).getTime() }));
  records.push({ ...records[2], outcome: "skip" });
  assert.equal(engine.timeline(records, records[1].at, false).length, 2);
  assert.equal(engine.timeline(records, 0, true)[0][1], 180);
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

test("RecoStore.prune drops oldest non-like rows first and preserves zero-timestamp likes", async () => {
  const { ctx } = runtime("reco");
  const store = vm.runInContext("RecoStore", ctx);
  const rows = [
    { uid: 1, outcome: "like", at: 0 },
    ...Array.from({ length: 105 }, (_, i) => ({ uid: i + 2, outcome: "complete", at: 1000 + i }))
  ];
  const deleted = [];
  ctx.indexedDB = {
    open() {
      const req = {
        result: {
          transaction() {
            const tx = {
              objectStore: () => ({
                getAll() {
                  const r = { result: rows.slice() };
                  queueMicrotask(() => {
                    r.onsuccess();
                    tx.oncomplete?.();
                  });
                  return r;
                },
                delete(uid) { deleted.push(uid); }
              })
            };
            return tx;
          }
        }
      };
      queueMicrotask(() => req.onsuccess());
      return req;
    }
  };
  const removed = await store.prune(100);
  assert.equal(removed, 6);
  assert.equal(deleted.includes(1), false);
  assert.deepEqual(deleted, [2, 3, 4, 5, 6, 7]);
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

test("Flow+ popular starts on an empty profile", async () => {
  const { cd, reco } = mixRuntime();
  let song;
  cd.net.json = async url => url.includes("/chart/") ? { data: [{ id: 42, artist: { id: 5 } }] } : null;
  cd.dz.raw = () => ({ play: options => { song = options.id[0]; } });
  await reco.generateMix("foryou", { filters: { character: "popular" } });
  assert.equal(song, "42");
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
  assert.equal(rows.length, 0);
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

test("Flow+ groups seeds by related-artist graph into distinct style clusters", () => {
  const { ctx, reco } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const now = Date.now() - 86400000;
  const profile = engine.buildProfile([
    { trackId: "1", artistId: "R1", artist: "Rock1", outcome: "complete", at: now },
    { trackId: "2", artistId: "R2", artist: "Rock2", outcome: "complete", at: now },
    { trackId: "3", artistId: "S1", artist: "Synth1", outcome: "complete", at: now },
    { trackId: "4", artistId: "S2", artist: "Synth2", outcome: "complete", at: now }
  ]);
  reco._recordArtistRelated("R1", ["R2", "M1"]);
  reco._recordArtistRelated("S1", ["S2", "E1"]);
  const s = reco._resetSessionState();
  const cluster0 = reco._pickClusterSeeds(profile, reco._getBlocked(), s, [], 5).map(a => a.id);
  reco.adjustWave("change_style", { regenerate: false, silent: true });
  const cluster1 = reco._pickClusterSeeds(profile, reco._getBlocked(), s, [], 5).map(a => a.id);
  assert.deepEqual([...cluster0], ["R1", "R2"]);
  assert.deepEqual([...cluster1], ["S1", "S2"]);
});

test("confirmed server unblock cleans RecoStore dislikes and unblocked list so future remote dislikes import again", async () => {
  const { cd, reco, rows } = mixRuntime();
  reco._gwToken = "tok";
  reco._gwCall = async (method) => (method === "song.unban" || method === "song.ban" ? true : null);
  reco.dislikeTrack({ id: "505", artistId: "50", title: "Retry Me", artist: "Art50" }, { skip: false, silent: true });
  assert.equal(rows.some(r => r.trackId === "505" && r.outcome === "dislike"), true);
  await reco._undoBlock("505", false);
  assert.equal(rows.some(r => r.trackId === "505" && r.outcome === "dislike"), false);
  assert.deepEqual([...cd.getSetting("reco:unblockedTracks", [])], []);
  assert.equal(reco._mergeNativeExclusions(["505"], []), 1);
  assert.ok(reco._getBlocked().tracks.has("505"));
});

test("dz.queueNext falls back to dz.queue when player.play throws", () => {
  const { cd } = runtime();
  let calls = 0;
  let fallback = null;
  cd.dz.raw = () => ({
    getIndexSong: () => 2,
    getNbSongs: () => 5,
    play(opts) {
      calls++;
      if (opts.addNext) throw new Error("unsupported");
      fallback = opts;
    }
  });
  assert.equal(cd.dz.queueNext(["11", "22"]), true);
  assert.equal(calls, 2);
  assert.equal(fallback.addQueue, true);
  assert.deepEqual([...fallback.id], ["11", "22"]);
});

test("Flow+ playlist export creates a private playlist, reuses and updates it, and recreates if deleted", async () => {
  const { cd, reco } = mixRuntime();
  const gwLog = [];
  let remoteSongs = null;
  let profilePlaylists = [];
  let nextPlaylistId = 9001;

  reco._gwCall = async (method, body) => {
    gwLog.push({ method, body });
    if (method === "deezer.getUserData") return { USER: { USER_ID: "42" }, checkForm: "tok42" };
    if (method === "deezer.pageProfile" && body.tab === "playlists") return { TAB: { playlists: { data: profilePlaylists, total: profilePlaylists.length } } };
    if (method === "playlist.getSongs") {
      if (!remoteSongs) return { playlistNotFound: true };
      return { data: remoteSongs.map(id => ({ SNG_ID: id })) };
    }
    if (method === "playlist.create") {
      const id = String(nextPlaylistId++);
      remoteSongs = (body.songs || []).map(([s]) => String(s));
      profilePlaylists = [{ PLAYLIST_ID: id, TITLE: body.title, STATUS: body.status, PARENT_USER_ID: "42" }];
      return { PLAYLIST_ID: id };
    }
    if (method === "playlist.deleteSongs") {
      const del = new Set((body.songs || []).map(([s]) => String(s)));
      remoteSongs = (remoteSongs || []).filter(id => !del.has(id));
      return true;
    }
    if (method === "playlist.addSongs") {
      remoteSongs = [...(remoteSongs || []), ...(body.songs || []).map(([s]) => String(s))];
      return true;
    }
    return null;
  };

  // Empty queue returns cleanly without calling Deezer
  const emptyRes = await reco.saveMixToPlaylist({ silent: true });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.reason, "empty");
  assert.equal(gwLog.length, 0);

  // First save creates private Flow+ Mix with deduplicated tracks
  reco._lastMix = {
    kind: "discovery",
    filters: { mood: "energetic" },
    tracks: [{ id: "101" }, { id: "102" }, { id: "101" }, { id: "bad" }]
  };
  const first = await reco.saveMixToPlaylist({ silent: true });
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.equal(first.id, "9001");
  assert.deepEqual([...remoteSongs], ["101", "102"]);
  const createCall = gwLog.find(c => c.method === "playlist.create");
  assert.equal(createCall.body.status, 1);
  assert.equal(createCall.body.title, "Flow+ Mix");
  assert.equal(reco.getExportedPlaylist().id, "9001");

  // Repeating identical save skips delete/add
  gwLog.length = 0;
  const same = await reco.saveMixToPlaylist({ silent: true });
  assert.equal(same.ok, true);
  assert.equal(same.unchanged, true);
  assert.equal(gwLog.some(c => c.method === "playlist.deleteSongs" || c.method === "playlist.addSongs"), false);

  // Updated mix replaces old tracks in place
  gwLog.length = 0;
  reco._lastMix = { kind: "foryou", filters: {}, tracks: [{ id: "201" }, { id: "202" }, { id: "203" }] };
  const updated = await reco.saveMixToPlaylist({ silent: true });
  assert.equal(updated.ok, true);
  assert.equal(updated.created, false);
  assert.equal(updated.id, "9001");
  assert.deepEqual([...remoteSongs], ["201", "202", "203"]);
  assert.equal(gwLog.some(c => c.method === "playlist.deleteSongs"), true);
  assert.equal(gwLog.some(c => c.method === "playlist.addSongs"), true);

  // createNew makes a separate snapshot without overwriting the linked Flow+ Mix
  const snap = await reco.saveMixToPlaylist({ createNew: true, silent: true });
  assert.equal(snap.ok, true);
  assert.equal(snap.created, true);
  assert.equal(snap.id, "9002");
  assert.equal(reco.getExportedPlaylist().id, "9001");

  // If saved playlist was deleted on phone, recreate cleanly
  remoteSongs = null;
  profilePlaylists = [];
  const recreated = await reco.saveMixToPlaylist({ silent: true });
  assert.equal(recreated.ok, true);
  assert.equal(recreated.created, true);
  assert.equal(recreated.id, "9003");
  assert.equal(reco.getExportedPlaylist().id, "9003");
});

test("Flow+ auto-export setting triggers silent playlist sync only when enabled", async () => {
  const { cd, reco, rows } = mixRuntime();
  cd.dz.play = () => true;
  cd.net.json = async url => ({
    data: url.includes("/radio") ? [{ id: 501, title: "T", artist: { id: 50, name: "A" } }] : []
  });
  rows.push({ trackId: "500", artistId: "50", artist: "A", outcome: "like", at: Date.now() });

  const calls = [];
  reco.saveMixToPlaylist = async (opts) => { calls.push(opts); return { ok: true }; };

  await reco.generateMix("foryou", { silent: true });
  assert.equal(calls.length, 0);

  cd.setSetting("reco:autoExportPlaylist", true);
  await reco.generateMix("foryou", { silent: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].silent, true);
  assert.ok(calls[0].tracks.length > 0);
});

test("Flow+ playlist export can generate a mix without interrupting playback when generateIfEmpty is set", async () => {
  const { cd, reco, rows } = mixRuntime();
  let playCalls = 0;
  cd.dz.play = () => { playCalls++; return true; };
  cd.net.json = async url => ({
    data: url.includes("/radio") ? [{ id: 701, title: "Track", artist: { id: 70, name: "Art" } }] : []
  });
  rows.push({ trackId: "700", artistId: "70", artist: "Art", outcome: "like", at: Date.now() });

  let createdSongs = null;
  reco._gwCall = async (method, body) => {
    if (method === "deezer.getUserData") return { USER: { USER_ID: "42" }, checkForm: "tok42" };
    if (method === "deezer.pageProfile") return { TAB: { playlists: { data: [] } } };
    if (method === "playlist.getSongs") return { data: createdSongs.map(SNG_ID => ({ SNG_ID })) };
    if (method === "playlist.create") {
      createdSongs = (body.songs || []).map(([s]) => String(s));
      return { PLAYLIST_ID: "9100" };
    }
    return null;
  };

  const res = await reco.saveMixToPlaylist({ generateIfEmpty: true, silent: true });
  assert.equal(res.ok, true);
  assert.equal(res.created, true);
  assert.equal(res.id, "9100");
  assert.equal(playCalls, 0);
  assert.ok(createdSongs.includes("701"));
});

function exportRuntime(initial = ["1", "2"]) {
  const env = mixRuntime();
  const { cd, reco } = env;
  const remote = {
    ids: [...initial], calls: [],
    info: { PLAYLIST_ID: "9", PARENT_USER_ID: "42", STATUS: 1, TITLE: "Flow+ Mix" }
  };
  cd.setSetting("reco:exportPlaylist", { id: "9", userId: "42", title: remote.info.TITLE, ids: [...initial] });
  reco._gwCall = async (method, body) => {
    remote.calls.push(method);
    if (method === "deezer.getUserData") return { USER: { USER_ID: "42" }, checkForm: "test" };
    if (method === "deezer.pageProfile") return { TAB: { playlists: { data: [remote.info], total: 1 } } };
    if (method === "playlist.getSongs") {
      const data = remote.ids.slice(body.start, body.start + body.nb).map(SNG_ID => ({ SNG_ID }));
      return { data, total: remote.ids.length };
    }
    const ids = Array.from(body.songs, ([id]) => id);
    if (method === "playlist.create") {
      remote.ids = ids;
      return { PLAYLIST_ID: "10" };
    }
    if (method === "playlist.addSongs") remote.ids.push(...ids);
    if (method === "playlist.deleteSongs") remote.ids = remote.ids.filter(id => !ids.includes(id));
    return true;
  };
  return { ...env, remote, save: tracks => reco.saveMixToPlaylist({ tracks, silent: true }) };
}

test("Flow+ never adopts a namesake or overwrites a changed, public or unowned playlist", async () => {
  const { cd, remote, save } = exportRuntime();
  cd.setSetting("reco:exportPlaylist", null);
  assert.equal((await save(["3"])).id, "10");
  assert.ok(!remote.calls.includes("playlist.deleteSongs"));
  for (const patch of [{ STATUS: 0 }, { PARENT_USER_ID: "" }, { PARENT_USER_ID: "7" }, { TITLE: "renamed" }, {}]) {
    const env = exportRuntime();
    Object.assign(env.remote.info, patch);
    if (!Object.keys(patch).length) env.remote.ids.push("55");
    assert.equal((await env.save(["4"])).reason, "conflict");
    assert.ok(!env.remote.calls.some(m => /deleteSongs|addSongs|create/.test(m)));
  }
});

test("Flow+ handles a lost create response and incomplete reads without creating duplicates", async () => {
  const { cd, reco, remote, save } = exportRuntime();
  const gw = reco._gwCall;
  reco._gwCall = async (m, b) => {
    if (m === "playlist.getSongs") return null;
    const result = await gw(m, b);
    if (m === "playlist.create") throw Error("response lost");
    return result;
  };
  assert.equal((await save(["3"])).reason, "unavailable");
  assert.equal(cd.getSetting("reco:exportPlaylist").id, "9");
  assert.ok(!remote.calls.includes("playlist.create"));
  cd.setSetting("reco:exportPlaylist", null);
  for (let i = 0; i < 2; i++) assert.equal((await save(["3"])).reason, "create_unknown");
  assert.equal(remote.calls.filter(m => m === "playlist.create").length, 1);
});

test("Flow+ refuses to treat a failed lookup as confirmation of deletion", async () => {
  const { reco, remote, save } = exportRuntime();
  const gw = reco._gwCall;
  reco._gwCall = async (m, b) => {
    if (m === "deezer.pageProfile") return { TAB: { playlists: { data: [], total: 0 } } };
    if (m === "playlist.getSongs") throw Error("offline");
    return gw(m, b);
  };
  assert.equal((await save(["3"])).reason, "unavailable");
  assert.equal(reco.getExportedPlaylist().id, "9");
  assert.ok(!remote.calls.includes("playlist.create"));
});

test("Flow+ stops before deleting when another device edits the playlist during export", async () => {
  const { reco, remote, save } = exportRuntime();
  const gw = reco._gwCall;
  reco._gwCall = async (m, b) => {
    const result = await gw(m, b);
    if (m === "playlist.addSongs") remote.ids.push("99");
    return result;
  };
  assert.equal((await save(["3"])).reason, "unverified");
  assert.deepEqual(remote.ids, ["1", "2", "3", "99"]);
  assert.ok(!remote.calls.includes("playlist.deleteSongs"));
  assert.equal((await save(["3"])).reason, "conflict");
});

test("Flow+ verifies writes, restores interrupted reorders and keeps the previous binding", async () => {
  for (const failure of ["offline", "false", "ignored"]) {
    const { cd, reco, remote, save } = exportRuntime();
    const gw = reco._gwCall;
    let failed = false;
    reco._gwCall = async (m, b) => {
      if (!failed && m === "playlist.addSongs") {
        failed = true;
        if (failure === "offline") throw Error("offline");
        return failure === "ignored";
      }
      return gw(m, b);
    };
    assert.equal((await save(["2", "1"])).ok, false);
    assert.deepEqual(remote.ids, ["1", "2"]);
    assert.deepEqual(cd.getSetting("reco:exportPlaylist").ids, ["1", "2"]);
  }
});

test("Flow+ reads beyond 500 songs and aborts on a truncated second page", async () => {
  const ids = Array.from({ length: 501 }, (_, i) => String(i + 1));
  const { reco, remote, save } = exportRuntime(ids);
  const gw = reco._gwCall;
  reco._gwCall = async (m, b) => b.start === 500 ? { data: [], total: 501 } : gw(m, b);
  assert.equal((await save(["777"])).reason, "unavailable");
  assert.deepEqual(remote.ids, ids);
  reco._gwCall = gw;
  assert.equal((await save(["777"])).ok, true);
  assert.deepEqual(remote.ids, ["777"]);
});

test("Flow+ rolls back a failed second batch and resumes a verified partial export", async () => {
  const { reco, remote, save } = exportRuntime();
  const ids = Array.from({ length: 60 }, (_, i) => String(i + 10));
  const gw = reco._gwCall;
  let adds = 0;
  reco._gwCall = async (m, b) => m === "playlist.addSongs" && ++adds === 2 ? false : gw(m, b);
  assert.equal((await save(ids)).ok, false);
  assert.deepEqual(remote.ids, ["1", "2"]);
  let offline = false;
  reco._gwCall = async (m, b) => {
    if (offline) throw Error("offline");
    const result = await gw(m, b);
    if (m === "playlist.addSongs") offline = true;
    return result;
  };
  assert.equal((await save(ids)).reason, "unverified");
  reco._gwCall = gw;
  assert.equal((await save(ids)).ok, true);
  assert.deepEqual(remote.ids, ids);
});

test("Flow+ keeps only the latest pending auto-export", async () => {
  const { cd, reco, remote } = exportRuntime();
  cd.setSetting("reco:autoExportPlaylist", true);
  const gate = Promise.withResolvers(), done = Promise.withResolvers();
  const gw = reco._gwCall;
  reco._gwCall = async (m, b) => { await gate.promise; return gw(m, b); };
  let saves = 0;
  cd.on("reco:playlist-saved", () => { if (++saves === 2) done.resolve(); });
  const auto = id => reco.saveMixToPlaylist({ tracks: [id], automatic: true, silent: true });
  const first = auto("3");
  await auto("4");
  await auto("5");
  gate.resolve();
  await first;
  await done.promise;
  assert.deepEqual(remote.ids, ["5"]);
  assert.equal(remote.calls.filter(m => m === "playlist.addSongs").length, 2);
});

test("saving the first Flow+ mix shares an in-flight play request", async () => {
  const { cd, reco, store, remote } = exportRuntime();
  const gate = Promise.withResolvers();
  store.all = () => gate.promise;
  const plays = [];
  cd.dz.play = ids => { plays.push([...ids]); return true; };
  cd.net.json = async url => ({ data: url.includes("/radio") ? [{ id: 33, title: "Song", artist: { id: 9 } }] : [] });
  const play = reco.generateMix("seed", { seedArtist: { id: "11" } });
  const save = reco.saveMixToPlaylist({ generateIfEmpty: true, silent: true });
  gate.resolve([]);
  await play;
  assert.equal((await save).ok, true);
  assert.deepEqual(plays, [["33"]]);
  assert.deepEqual(remote.ids, ["33"]);
});

test("late background generation cannot replace the playing mix", async () => {
  const { cd, reco, store } = mixRuntime();
  const gate = Promise.withResolvers();
  store.all = () => gate.promise;
  cd.dz.play = () => true;
  cd.net.json = async url => ({ data: url.includes("/radio") ?
    [{ id: url.includes("/11/") ? 33 : 44, title: "Song", artist: { id: 9 } }] : [] });
  const background = reco.generateMix("seed", { seedArtist: { id: "11" }, autoPlay: false });
  store.all = async () => [];
  await reco.generateMix("seed", { seedArtist: { id: "22" } });
  gate.resolve([]);
  assert.equal((await background)[0].id, "33");
  assert.equal(reco._lastMix.tracks[0].id, "44");
  assert.deepEqual([...reco._flowPlusIds], ["44"]);
});

test("Flow+ fallback appends to both the player and the exported queue", async () => {
  const { cd, reco, st } = mixRuntime();
  const queue = ["1", "2", "3"];
  st.song.artistId = "11";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11" }, tracks: queue.map(id => ({ id, artistId: "11" })) };
  reco._flowPlusIds = new Set(queue);
  reco._flowPlusActive = true;
  cd.dz.raw = () => ({
    getIndexSong: () => 0, getNbSongs: () => queue.length,
    play(opts) {
      if (opts.addNext) throw Error("unsupported");
      queue.splice(opts.insertIndex, 0, ...opts.id);
    }
  });
  cd.net.json = async url => ({ data: url.includes("/radio") ? [{ id: 4, title: "Song", artist: { id: 22 } }] : [] });
  await reco.generateMix("seed", { append: true, insertNext: true });
  assert.deepEqual(queue, ["1", "2", "3", "4"]);
  assert.deepEqual(Array.from(reco._lastMix.tracks, t => t.id), queue);
});

test("Flow+ offline benchmark: seeded ranking is reproducible, diverse and avoids skipped tracks", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const now = 1700000000000;
  const history = [];
  for (let a = 1; a <= 15; a++) {
    history.push({ trackId: `${a}01`, artistId: String(a), artist: `Art ${a}`, outcome: "like", at: now - 86400000 });
    history.push({ trackId: `${a}02`, artistId: String(a), artist: `Art ${a}`, outcome: "skip", at: now - 3600000 });
    history.push({ trackId: `${a}02`, artistId: String(a), artist: `Art ${a}`, outcome: "skip", at: now - 1800000 });
  }
  const profile = engine.buildProfile(history, now);
  const candidates = [];
  for (let a = 1; a <= 15; a++) {
    for (let k = 1; k <= 5; k++) {
      candidates.push({ id: `${a}0${k}`, artistId: String(a), artist: `Art ${a}`, title: `Track ${a}-${k}`, baseScore: 1 });
    }
  }

  const opts = { profile, limit: 20, artistLimit: 2, discovery: 0.4, balanceDiscovery: true, now };
  const run1 = engine.rankCandidates(candidates, { ...opts, rnd: engine.createRng(42) });
  const run2 = engine.rankCandidates(candidates, { ...opts, rnd: engine.createRng(42) });
  assert.deepEqual(run1.map(t => t.id), run2.map(t => t.id));

  const m = engine.evaluateMixMetrics(run1, profile);
  assert.equal(m.count, 20);
  assert.equal(m.uniqueTracks, 20);
  assert.ok(m.maxArtistCount <= 2, `expected <= 2 tracks per artist, got ${m.maxArtistCount}`);
  assert.ok(m.artistDiversity >= 0.5, `expected artistDiversity >= 0.5, got ${m.artistDiversity}`);
  assert.ok(m.discoveryRatio >= 0.3 && m.discoveryRatio <= 0.5, `expected discoveryRatio near 0.4, got ${m.discoveryRatio}`);
  assert.equal(m.skippedOverlap, 0, "heavily skipped tracks should not surface in top 20");
});

test("evaluateMixMetrics treats only unseen tracks as discoveries and counts skipped overlap", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const now = 1700000000000;
  const profile = engine.buildProfile([
    { trackId: "1", artistId: "a1", outcome: "like", at: now - 1000 },
    { trackId: "2", artistId: "a2", outcome: "play", at: now - 1000 },
    { trackId: "3", artistId: "a3", outcome: "skip", at: now - 1000 },
    { trackId: "4", artistId: "a4", outcome: "dislike", at: now - 1000 }
  ], now);

  assert.equal(engine.evaluateMixMetrics([{ id: "1", artistId: "a1" }], profile).discoveryRatio, 0);
  assert.equal(engine.evaluateMixMetrics([{ id: "2", artistId: "a2" }], profile).discoveryRatio, 0);
  const skipped = engine.evaluateMixMetrics([{ id: "3", artistId: "a3" }], profile);
  assert.equal(skipped.discoveryRatio, 0);
  assert.equal(skipped.skippedOverlap, 1);
  assert.equal(engine.evaluateMixMetrics([{ id: "4", artistId: "a4" }], profile).discoveryRatio, 0);
  assert.equal(engine.evaluateMixMetrics([{ id: "99", artistId: "a9" }], profile).discoveryRatio, 1);
});

test("refreshActiveMix preserves seedArtist while explicit seed mix uses current song artist", async () => {
  const { cd, reco } = mixRuntime();
  const urls = [];
  cd.dz.state = () => ({ song: { id: "5", artistId: "22", artist: "Current" }, playing: true });
  cd.dz.play = () => true;
  cd.net.json = async url => {
    urls.push(url);
    return { data: [{ id: 99, title: "Hit", artist: { id: 11, name: "Seed" } }] };
  };
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11", name: "Seed" }, tracks: [] };

  await reco.refreshActiveMix({ filters: { mood: "chill" }, silent: true });
  assert.ok(urls.some(u => u.includes("/artist/11/")), `expected seed artist 11, got ${urls}`);
  assert.ok(!urls.some(u => u.includes("/artist/22/")), `unexpected current artist 22 in ${urls}`);

  urls.length = 0;
  await reco.generateMix("seed", { silent: true });
  assert.ok(urls.some(u => u.includes("/artist/22/")), `expected current artist 22, got ${urls}`);
});

test("Flow+ dual decay retains long-term favorites and fatigue penalizes overplayed artists", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const day = 86400000;
  const now = new Date(2026, 4, 13, 14, 0, 0).getTime(); // Wed 14:00
  const history = [
    // Long-term favorite from 120 days ago
    { trackId: "old1", artistId: "aOld", artist: "OldFav", outcome: "like", at: now - 120 * day },
    { trackId: "old2", artistId: "aOld", artist: "OldFav", outcome: "complete", at: now - 115 * day }
  ];
  // Overplayed artist (15 plays in last 10 days) vs fresh-feeling favorite (same score via likes, 0 recent plays)
  for (let i = 0; i < 15; i++) {
    history.push({ trackId: `fat${i}`, artistId: "aFat", artist: "Fatigued", outcome: "complete", at: now - (i % 10 + 1) * day });
  }
  for (let i = 0; i < 10; i++) {
    history.push({ trackId: `fr${i}`, artistId: "aFresh", artist: "Fresh", outcome: "like", at: now - (20 + i) * day });
  }
  const profile = engine.buildProfile(history, now);
  assert.ok(profile.artists.get("aOld").score > 0.5, "120-day favorite should keep positive long-term affinity");
  assert.equal(profile.artists.get("aFat").recentPlays, 15);
  assert.equal(profile.artists.get("aFresh").recentPlays, 0);

  const ranked = engine.rankCandidates([
    { id: "c1", artistId: "aFat", artist: "Fatigued", title: "New1", baseScore: 1 },
    { id: "c2", artistId: "aFresh", artist: "Fresh", title: "New2", baseScore: 1 }
  ], { profile, discovery: 0.5, now, rnd: () => 0.5 });
  assert.equal(ranked[0].artistId, "aFresh", "fatigued artist should rank below equally strong non-fatigued artist");
});

test("Flow+ time-of-day context boosts artists matching the current time bucket", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const history = [];
  // 8 morning weekday plays for MorningArt, 8 night weekday plays for NightArt
  for (let d = 1; d <= 8; d++) {
    const morningTs = new Date(2026, 4, 4, 8, 0, 0).getTime() - d * 7 * 86400000; // Mondays 08:00
    const nightTs = new Date(2026, 4, 4, 23, 30, 0).getTime() - d * 7 * 86400000; // Mondays 23:30
    history.push({ trackId: `m${d}`, artistId: "aMorn", artist: "MorningArt", outcome: "complete", at: morningTs });
    history.push({ trackId: `n${d}`, artistId: "aNight", artist: "NightArt", outcome: "complete", at: nightTs });
  }
  const morningNow = new Date(2026, 4, 11, 8, 15, 0).getTime(); // Monday 08:15
  const nightNow = new Date(2026, 4, 11, 23, 45, 0).getTime(); // Monday 23:45
  const profile = engine.buildProfile(history, nightNow);

  const cands = [
    { id: "candM", artistId: "aMorn", artist: "MorningArt", title: "Sun", baseScore: 1 },
    { id: "candN", artistId: "aNight", artist: "NightArt", title: "Moon", baseScore: 1 }
  ];
  const morningRank = engine.rankCandidates(cands, { profile, discovery: 0.35, now: morningNow, rnd: () => 0.5 });
  const nightRank = engine.rankCandidates(cands, { profile, discovery: 0.35, now: nightNow, rnd: () => 0.5 });
  assert.equal(morningRank[0].artistId, "aMorn");
  assert.equal(nightRank[0].artistId, "aNight");
});

test("Flow+ online SGD model learns feature preferences after minEvents and updates on feedback", () => {
  const { cd, reco, ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  let model = engine.createOnlineModel();
  const novelFeat = { artist: 0, novelty: 1, context: 0, fatigue: 0, played: 0, favorite: 0, pop: 0.3 };
  const famFeat = { artist: 0.8, novelty: 0, context: 0, fatigue: 0.5, played: 0.7, favorite: 1, pop: 0.6 };

  // Below minEvents (20) -> onlineScore is strictly 0
  for (let i = 0; i < 10; i++) model = engine.learnOnline(model, novelFeat, 1);
  assert.equal(engine.onlineScore(novelFeat, model), 0);

  // Reach 30 events: user consistently likes novel tracks and skips familiar ones
  for (let i = 0; i < 10; i++) {
    model = engine.learnOnline(model, novelFeat, 1);
    model = engine.learnOnline(model, famFeat, 0);
  }
  assert.ok(model.w.novelty > 0.1, `expected positive novelty weight, got ${model.w.novelty}`);
  assert.ok(engine.onlineScore(novelFeat, model) > engine.onlineScore(famFeat, model));

  // Wiring: _recordSessionFeedback learns once per track in _lastMix.tracks and persists setting
  const ranked = engine.rankCandidates([
    { id: "t1", artistId: "a1", artist: "Art", title: "Song", baseScore: 1 }
  ], { profile: engine.buildProfile([]), rnd: () => 0.5 });
  reco._lastMix = { kind: "foryou", tracks: ranked };
  reco._recordSessionFeedback("like", { id: "t1", artistId: "a1", artist: "Art" });
  const saved1 = cd.getSetting("reco:onlineModel", null);
  assert.equal(saved1?.n, 1);
  // Second feedback on the same mix track does not double-count
  reco._recordSessionFeedback("complete", { id: "t1", artistId: "a1", artist: "Art" });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);
});

test("Flow+ source convergence boosts artists recommended by multiple independent seeds", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const profile = engine.buildProfile([]);
  const ranked = engine.rankCandidates([
    { id: "s1", artistId: "aSingle", artist: "Single", title: "T1", reason: "Из радио Seed 1", baseScore: 1 },
    { id: "m1", artistId: "aMulti", artist: "Multi", title: "T2", reason: "Из радио Seed 1", baseScore: 1 },
    { id: "m2", artistId: "aMulti", artist: "Multi", title: "T3", reason: "Похоже на Seed 2", baseScore: 1 },
    { id: "m3", artistId: "aMulti", artist: "Multi", title: "T4", reason: "Из радио Seed 3", baseScore: 1 }
  ], { profile, discovery: 0.5, rnd: () => 0.5 });
  assert.equal(ranked[0].artistId, "aMulti");
});

test("Flow+ shake reports success only after play, never leaks shakeBoost and preserves seedArtist", async () => {
  const { cd, reco } = mixRuntime();
  const toasts = [];
  cd.toast = (msg) => toasts.push(msg);

  // 1. Empty profile without current song -> must not report "волна встряхнута" or leak shakeBoost
  cd.dz.state = () => ({ song: null, playing: false });
  await reco.adjustWave("shake");
  assert.ok(!toasts.some(t => t.includes("встряхнута")), `unexpected success toast: ${toasts}`);
  assert.equal(reco._lastMix, null);
  assert.equal(reco._session?.shakeBoost, undefined);

  // 2. Active seed mix (artist 11) while player is on artist 22 -> preserves seedArtist 11 and clears pivotAvoidCluster
  const urls = [];
  toasts.length = 0;
  cd.dz.state = () => ({ song: { id: "5", artistId: "22", artist: "Other" }, playing: true });
  cd.dz.play = () => true;
  cd.net.json = async (url) => {
    urls.push(url);
    return { data: [{ id: 101, title: "Hit", artist: { id: 11, name: "Seed" } }] };
  };
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11", name: "Seed" }, tracks: [{ id: "1", artistId: "22" }] };
  await reco.adjustWave("shake");
  assert.ok(urls.some(u => u.includes("/artist/11/")), `expected artist 11, got ${urls}`);
  assert.ok(!urls.some(u => u.includes("/artist/22/")), `unexpected artist 22 in ${urls}`);
  assert.equal(reco._session?.pivotAvoidCluster, null);
  assert.ok(toasts.some(t => t.includes("встряхнута")), `expected success toast after play, got ${toasts}`);
});

test("Flow+ shake preserves 100% discovery setting without clamping down to 90%", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const now = 1700000000000;
  const history = [];
  const candidates = [];
  for (let i = 1; i <= 60; i++) {
    candidates.push({ id: String(i), artistId: `a${i}`, artist: `Art ${i}`, title: `Song ${i}`, baseScore: 1 });
    if (i > 30) {
      history.push({ trackId: String(i), artistId: `a${i}`, artist: `Art ${i}`, outcome: "like", at: now - 10 * 86400000 });
    }
  }
  const profile = engine.buildProfile(history, now);
  const ranked = engine.rankCandidates(candidates, {
    profile, limit: 30, artistLimit: 2, discovery: 1, balanceDiscovery: true, shake: true, now, rnd: () => 0.5
  });
  const metrics = engine.evaluateMixMetrics(ranked, profile);
  assert.equal(metrics.discoveryRatio, 1, `expected 100% discovery to be preserved, got ${metrics.discoveryRatio}`);
});

test("undoing a dislike rolls back onlineModel and preserves subsequent reactions", () => {
  const { cd, reco, ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const ranked = engine.rankCandidates([
    { id: "101", artistId: "a1", artist: "Art 1", title: "T1", baseScore: 1 },
    { id: "102", artistId: "a2", artist: "Art 2", title: "T2", baseScore: 1 }
  ], { profile: engine.buildProfile([]), rnd: () => 0.5 });
  reco._lastMix = { kind: "foryou", tracks: ranked };
  reco._syncExclusion = async () => true;

  // Single dislike then undo -> onlineModel returns to null
  reco.dislikeTrack({ id: "101", artistId: "a1", artist: "Art 1", title: "T1" }, { skip: false, silent: true });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);
  reco._undoBlock("101", true);
  assert.equal(cd.getSetting("reco:onlineModel", null), null);

  // Dislike 101, then like 102, then undo 101 -> model keeps only 102's positive step
  reco.dislikeTrack({ id: "101", artistId: "a1", artist: "Art 1", title: "T1" }, { skip: false, silent: true });
  reco._recordSessionFeedback("like", { id: "102", artistId: "a2", artist: "Art 2" });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 2);
  reco._undoBlock("101", true);
  const after = cd.getSetting("reco:onlineModel", null);
  assert.equal(after?.n, 1);
  assert.ok(after.bias > 0, `expected positive bias from remaining like, got ${after.bias}`);
});

test("online learning avoids double-counting across shake, preserves skips on dislike undo, and rolls back artist unblock", () => {
  const { cd, reco, ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const ranked = engine.rankCandidates([
    { id: "101", artistId: "22", artist: "Art 22", title: "T1", baseScore: 1 },
    { id: "102", artistId: "33", artist: "Art 33", title: "T2", baseScore: 1 }
  ], { profile: engine.buildProfile([]), rnd: () => 0.5 });
  reco._lastMix = { kind: "foryou", at: 1000, tracks: ranked };
  reco._syncExclusion = async () => true;

  // 1. Like during listen, shake updates _lastMix, then complete finalizes same listen -> counted once
  reco._activeTrack = { id: "101", artistId: "22", startedAt: 5000 };
  reco._recordSessionFeedback("like", { id: "101", artistId: "22" });
  reco._lastMix = { kind: "foryou", at: 2000, tracks: [ranked[1]] };
  reco._recordSessionFeedback("complete", { id: "101", artistId: "22", startedAt: 5000 });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);

  // 2. Skip 102, then dislike 102, then undo dislike -> skip step is NOT erased
  cd.setSetting("reco:onlineModel", null);
  reco._onlineHistory = [];
  reco._onlineLearnedIds = new Set();
  reco._activeTrack = { id: "102", artistId: "33", startedAt: 6000 };
  reco._recordSessionFeedback("skip", { id: "102", artistId: "33", startedAt: 6000 });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);
  reco.dislikeTrack({ id: "102", artistId: "33", artist: "Art 33", title: "T2" }, { skip: false, silent: true });
  reco._undoBlock("102", true);
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);

  // 3. Dislike artist 22 from track 101, then unblock artist 22 -> rolls back dislike_artist step
  cd.setSetting("reco:onlineModel", null);
  reco._onlineHistory = [];
  reco._onlineLearnedIds = new Set();
  reco._activeTrack = null;
  reco._lastMix = { kind: "foryou", at: 3000, tracks: ranked };
  reco.dislikeArtist({ id: "101", artistId: "22", artist: "Art 22" }, { skip: false, silent: true });
  assert.equal(cd.getSetting("reco:onlineModel", null)?.n, 1);
  reco._unblockArtist("22", true);
  assert.equal(cd.getSetting("reco:onlineModel", null), null);
});

test("evaluateRankingQuality computes Recall@K and NDCG@K accurately", () => {
  const { ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  const perfect = engine.evaluateRankingQuality(["a", "b", "c", "d"], new Set(["a", "b"]), 4);
  assert.equal(perfect.recallAtK, 1);
  assert.equal(perfect.ndcgAtK, 1);

  const partial = engine.evaluateRankingQuality([{ id: "x" }, { id: "a" }, { id: "y" }, { id: "b" }], ["a", "b", "z"], 4);
  assert.equal(partial.hits, 2);
  assert.ok(Math.abs(partial.recallAtK - 2 / 3) < 1e-9);
  assert.ok(partial.ndcgAtK > 0.4 && partial.ndcgAtK < 0.7);
});

test("pausing Flow+ stops follow-up artist and playlist requests", async () => {
  const { cd, reco } = mixRuntime();
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  const urls = [];
  cd.dz.raw = () => ({ control: { pause: () => true } });
  cd.net.json = async url => {
    urls.push(url);
    if (urls.length === 2) started.resolve();
    await gate.promise;
    return { data: [{ id: 11 }] };
  };
  const play = reco.generateMix("seed", { seedArtist: { id: "11" }, filters: { language: "instrumental" } });
  await started.promise;
  cd.dz.pause();
  gate.resolve();
  await play;
  assert.equal(urls.length, 2);
});

test("wave replacement (shake and regenerate) avoids false skips, keeps earned completes, and decays session positives", async () => {
  const { cd, reco, rows, ctx } = mixRuntime();
  const engine = ctx.window.CleanDeezerRecoEngine;
  cd.dz.state = () => ({ song: { id: "10", artistId: "11", artist: "Seed" }, playing: true });
  cd.net.json = async () => ({ data: [{ id: 201, title: "Next", artist: { id: 22, name: "Other" } }] });
  reco._lastKind = "seed";
  reco._lastMix = { kind: "seed", seedArtist: { id: "11", name: "Seed" }, tracks: [{ id: "10", artistId: "11" }] };

  const makeActive = (id, playedSec) => ({
    id, artistId: "11", artist: "Seed", title: `Song ${id}`, duration: 180,
    playedSec, wasPlaying: true, startedAt: Date.now() - playedSec * 1000, playStartedAt: Date.now() - playedSec * 1000, playedMs: playedSec * 1000
  });

  // 1. Shake at 1s (fast skip window) and 5s -> neutral, no skip, no negative learning
  cd.dz.play = () => true;
  reco._activeTrack = makeActive("t1", 1);
  await reco.adjustWave("shake", { silent: true });
  reco._activeTrack = makeActive("t2", 5);
  await reco.adjustWave("shake", { silent: true });
  // 2. Shake at 60s -> neutral, no partial/skip recorded
  reco._activeTrack = makeActive("t3", 60);
  await reco.adjustWave("shake", { silent: true });
  assert.equal(rows.length, 0);
  assert.equal(reco._session.skippedArtists.size, 0);
  assert.equal(cd.getSetting("reco:onlineModel", null), null);

  // 3. Shake at 160s -> earned complete is preserved without restoring vibeAnchor or positiveScale
  reco._activeTrack = makeActive("t4", 160);
  const scaleBefore = reco._session.positiveScale;
  await reco.adjustWave("shake", { silent: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].trackId, "t4");
  assert.equal(rows[0].outcome, "complete");
  assert.equal(reco._session.completedArtists.has("11"), true);
  assert.equal(reco._session.vibeAnchor, null);
  assert.ok(reco._session.positiveScale <= scaleBefore);

  // 4. Synchronous track switch inside CD.dz.play during non-shake regenerate (change_style / replace) also avoids false skip
  cd.dz.play = () => {
    reco._flushActive("switch");
    return true;
  };
  reco._activeTrack = makeActive("t5", 5);
  await reco.generateMix("seed", { seedArtist: { id: "11", name: "Seed" }, silent: true });
  assert.equal(rows.length, 1);
  assert.equal(reco._session.skippedArtists.size, 0);

  // 5. Session positive preferences are damped rather than cleared, and recover on new like
  const s = reco._resetSessionState();
  reco._recordSessionFeedback("like", { id: "300", artistId: "A1", artist: "Art1" });
  const profile = engine.buildProfile([]);
  const cands = [
    { id: "c1", artistId: "A1", artist: "Art1", title: "T1", baseScore: 1 },
    { id: "c2", artistId: "A2", artist: "Art2", title: "T2", baseScore: 1.5 }
  ];
  // Before shake: liked artist A1 (1 + 0.85 = 1.85) beats A2 (1.5)
  let ranked = engine.rankCandidates(cands, { profile, session: s, discovery: 0.35, rnd: () => 0.5 });
  assert.equal(ranked[0].artistId, "A1");

  reco.adjustWave("shake", { regenerate: false, silent: true });
  assert.equal(s.likedArtists.has("A1"), true);
  assert.ok(s.positiveScale < 0.5 && s.positiveScale > 0);
  // After shake: damped bonus (1 + 0.85 * 0.35 = 1.2975) yields to A2 (1.5), while still remembering A1
  ranked = engine.rankCandidates(cands, { profile, session: s, discovery: 0.35, rnd: () => 0.5 });
  assert.equal(ranked[0].artistId, "A2");

  reco._recordSessionFeedback("like", { id: "301", artistId: "A3", artist: "Art3" });
  assert.equal(s.positiveScale, 1);
});
