import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import { discordText, formatDuration, sameActivity, toActivity } from "../discord-rpc/activity.mjs";
import { injectModule, removeModule } from "../discord-rpc/bd-module.mjs";
import { loadConfig, sanitizeConfig, saveConfig } from "../discord-rpc/config.mjs";
import { createMetadataLookup, createMetadataResolver, pickBestTrack } from "../discord-rpc/deezer-api.mjs";
import { encode, openIpc } from "../discord-rpc/ipc.mjs";
import { loadTranslations, localize } from "../ru-locale/locale.mjs";

test("Russian translations load and preserve all interpolation variables", async () => {
  const translations = await loadTranslations();
  assert.equal(translations._name, "Русский");
  assert.equal(translations.Modules, "Модули");
  assert.match(translations["Version {version} is available"], /\{version\}/);
});

test("localization registers a new language without running the upstream bundle", () => {
  const source = `// @version      1.3.2
const __BD_I18N__ = {"de":{"_name":"Deutsch","Theme":"Thema"}};
const BD = { lang: () => "ru" };
BD.locale = () => ({ nl: "nl-NL" })[BD.lang()];
`;
  const ru = { _name: "Русский", Theme: "Тема" };
  const { updated, translated, total } = localize(source, ru);
  const context = createContext();
  runInContext(updated, context);
  assert.equal(runInContext("BD.locale()", context), "ru-RU");
  assert.equal(runInContext("__BD_I18N__.ru.Theme", context), "Тема");
  assert.equal(runInContext("__BD_I18N__.de.Theme", context), "Thema");
  assert.equal(translated, total);
  assert.throws(() => localize(updated, ru), /уже добавлен/);
  assert.throws(() => localize(source.replace("1.3.2", "1.4.0"), ru), /Поддерживается/);
});

test("playing activity uses artist status_display_type, cover art, clickable links, and timestamps", () => {
  const now = 1_800_000_000_000;
  const metadata = {
    album: "White Light",
    coverUrl: "https://cdn-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg",
    trackUrl: "https://www.deezer.com/track/97125192",
    artistUrl: "https://www.deezer.com/artist/5186637",
    albumUrl: "https://www.deezer.com/album/9887642",
    duration: 206
  };
  const track = {
    status: "Playing",
    title: "Sleep Paralysis",
    artist: "Sidewalks And Skeletons",
    duration: 206,
    position: 14,
    metadata
  };
  const activity = toActivity(track, now);
  assert.equal(activity.type, 2);
  assert.equal(activity.status_display_type, 1);
  assert.equal(activity.details, "Sleep Paralysis");
  assert.equal(activity.details_url, metadata.trackUrl);
  assert.equal(activity.state, "Sidewalks And Skeletons");
  assert.equal(activity.state_url, metadata.artistUrl);
  assert.equal(activity.assets.large_image, metadata.coverUrl);
  assert.equal(activity.assets.large_text, "White Light");
  assert.equal(activity.assets.large_url, metadata.albumUrl);
  assert.match(activity.assets.small_text, /Воспроизведение · 3:26/);
  assert.equal(activity.buttons[0].url, metadata.trackUrl);
  assert.deepEqual(activity.timestamps, { start: 1_799_999_986, end: 1_800_000_192 });

  assert.equal(toActivity({ ...track, position: 206 }, now).timestamps, undefined);
  assert.equal(sameActivity(activity, toActivity({ ...track, position: 15 }, now + 1000)), true);
  assert.equal(sameActivity(activity, toActivity({ ...track, position: 40 }, now + 1000)), false);
  assert.equal(toActivity(track, now, { statusDisplay: "track" }).status_display_type, 2);
  assert.equal(toActivity(track, now, { statusDisplay: "app" }).status_display_type, 0);
});

test("paused activity hides timestamps, shows pause status and position/duration, and stopped clears", () => {
  const now = 1_800_000_000_000;
  const track = {
    status: "Paused",
    title: "Sleep Paralysis",
    artist: "Sidewalks And Skeletons",
    album: "White Light",
    duration: 206,
    position: 14
  };
  const paused = toActivity(track, now);
  assert.equal(paused.type, 2);
  assert.equal(paused.status_display_type, 1);
  assert.equal(paused.timestamps, undefined);
  assert.equal(paused.assets.large_text, "На паузе · 0:14 / 3:26 · White Light");
  assert.equal(paused.assets.small_text, "На паузе · 0:14 / 3:26");

  const playing = toActivity({ ...track, status: "Playing" }, now);
  assert.equal(sameActivity(paused, playing), false);
  assert.equal(toActivity({ ...track, status: "Stopped" }, now), null);
  assert.equal(toActivity({ ...track, status: "Absent" }, now), null);
});

test("discordText pads 1-character labels, truncates long strings, and formatDuration formats time", () => {
  assert.equal(discordText("A"), "A\u3164");
  assert.equal([...discordText("x".repeat(150))].length, 128);
  assert.ok(discordText("x".repeat(150)).endsWith("…"));
  assert.equal(formatDuration(14), "0:14");
  assert.equal(formatDuration(206), "3:26");
  assert.equal(formatDuration(3661), "1:01:01");
});

test("Deezer API metadata resolver picks best track and caches results", async () => {
  const items = [
    {
      id: 1,
      title: "Sleep Paralysis (Remix)",
      duration: 300,
      link: "https://www.deezer.com/track/1",
      artist: { id: 10, name: "Someone Else", link: "https://www.deezer.com/artist/10" },
      album: { id: 100, title: "Other", cover_big: "https://cdn-images.dzcdn.net/images/cover/1/500x500.jpg" }
    },
    {
      id: 97125192,
      title: "Sleep Paralysis",
      duration: 206,
      link: "https://www.deezer.com/track/97125192",
      artist: { id: 5186637, name: "Sidewalks and Skeletons", link: "https://www.deezer.com/artist/5186637" },
      album: { id: 9887642, title: "White Light", cover_big: "https://cdn-images.dzcdn.net/images/cover/af0e/500x500.jpg" }
    }
  ];

  const picked = pickBestTrack(items, {
    title: "Sleep Paralysis",
    artist: "Sidewalks And Skeletons",
    duration: 206
  });
  assert.equal(picked.id, 97125192);
  assert.equal(picked.album, "White Light");
  assert.equal(picked.coverUrl, "https://cdn-images.dzcdn.net/images/cover/af0e/500x500.jpg");

  let calls = 0;
  const resolver = createMetadataResolver({
    fetchImpl: async () => {
      calls++;
      return { ok: true, json: async () => ({ data: items }) };
    }
  });
  const media = { title: "Sleep Paralysis", artist: "Sidewalks And Skeletons", duration: 206 };
  const first = await resolver.resolve(media);
  const second = await resolver.resolve(media);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
  assert.deepEqual(resolver.getCached(media), first);
});

test("disabled RPC cancels pending metadata and restarting the same song ignores stale results", async () => {
  const requests = [];
  let ready = 0;
  const resolver = createMetadataResolver({
    fetchImpl: (_, { signal }) => {
      const request = Promise.withResolvers();
      requests.push({ ...request, signal });
      return request.promise;
    }
  });
  const lookup = createMetadataLookup(resolver, () => ready++, 350);
  const song = { title: "Test", artist: "A", status: "Playing" };
  lookup.update(song, false);
  assert.equal(requests.length, 0);
  const first = lookup.update(song, true);
  lookup.update(song, false);
  assert.ok(requests[0].signal.aborted);
  assert.equal(lookup.waitUntil, 0);
  const second = lookup.update(song, true);
  requests[0].resolve({ ok: false });
  await first;
  assert.ok(lookup.waitUntil > 0);
  assert.equal(ready, 0);
  const duplicate = resolver.resolve(song);
  assert.equal(requests.length, 2);
  requests[1].resolve({ ok: false });
  await Promise.all([second, duplicate]);
  assert.equal(ready, 1);
  assert.equal(lookup.waitUntil, 0);
  const next = lookup.update({ ...song, title: "B" }, true);
  lookup.update(song, true);
  assert.ok(requests[2].signal.aborted);
  requests[2].resolve({ ok: false });
  await next;
  assert.equal(ready, 1);
});

test("RPC metadata failures expire without flooding the provider", async () => {
  let time = 0, calls = 0;
  const resolver = createMetadataResolver({
    now: () => time,
    fetchImpl: async () => { calls++; throw Error("offline"); }
  });
  const song = { title: "Test", artist: "Test" };
  await resolver.resolve(song);
  await resolver.resolve(song);
  assert.equal(calls, 1);
  time += 15001;
  assert.equal(resolver.getCached(song), undefined);
  await resolver.resolve(song);
  assert.equal(calls, 2);
});

test("IPC parses split frames, answers ping, publishes and clears activity", { timeout: 8000 }, async (t) => {
  const id = randomUUID();
  const pipe = process.platform === "win32" ? `\\\\.\\pipe\\bd-addon-test-${id}` : join(tmpdir(), `bd-${id}.sock`);
  const seen = [];
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8) {
        const length = buffer.readUInt32LE(4);
        if (buffer.length < length + 8) break;
        const opcode = buffer.readUInt32LE();
        const payload = JSON.parse(buffer.toString("utf8", 8, length + 8));
        buffer = buffer.subarray(length + 8);
        seen.push([opcode, payload]);
        if (opcode === 0) {
          const ready = encode(1, { evt: "READY" });
          socket.write(ready.subarray(0, 5));
          socket.write(Buffer.concat([ready.subarray(5), encode(3, { ping: true })]));
        }
        if (opcode === 1) socket.write(encode(1, { cmd: payload.cmd, nonce: payload.nonce }));
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(pipe, resolve);
  });
  t.after(() => server.close());
  const client = await openIpc(pipe, "123456789012345678");
  try {
    const activity = toActivity({ status: "Playing", title: "Тестовый трек", artist: "Исполнитель" });
    await client.setActivity(activity);
    await client.setActivity(null);
    assert.deepEqual(seen[0], [0, { v: 1, client_id: "123456789012345678" }]);
    assert.deepEqual(seen.find(([opcode]) => opcode === 4), [4, { ping: true }]);
    assert.deepEqual(seen.filter(([, payload]) => payload.cmd === "SET_ACTIVITY").map(
      ([, payload]) => payload.args.activity
    ), [activity, null]);
  } finally {
    client.close();
  }
});

test("concurrent RPC settings survive restart and failed saves preserve the original", async t => {
  const file = join(tmpdir(), `bd-rpc-config-${randomUUID()}.json`);
  t.after(() => rm(file, { force: true }));
  const appId = "123456789012345678";
  await saveConfig({ appId }, file);
  await Promise.all([saveConfig({ enabled: false }, file), saveConfig({ locale: "en" }, file)]);
  assert.deepEqual(await loadConfig(file), sanitizeConfig({ appId, enabled: false, locale: "en" }));
  for (const broken of ['{"appId":"123456789012345678",}', "null", "[]"]) {
    await writeFile(file, broken);
    await assert.rejects(saveConfig({ locale: "ru" }, file));
    assert.equal(await readFile(file, "utf8"), broken);
  }
  await writeFile(file, "{}");
  assert.equal((await saveConfig({ appId }, file)).appId, appId);
});

test("config sanitizes values and round-trips through disk", async t => {
  const file = join(tmpdir(), `bd-rpc-config-${randomUUID()}.json`);
  t.after(() => rm(file, { force: true }));
  const saved = await saveConfig({ appId: "123456789012345678", statusDisplay: "track", pauseTimeout: 300 }, file);
  assert.equal(saved.appId, "123456789012345678");
  assert.equal(saved.statusDisplay, "track");
  assert.equal(saved.pauseTimeout, 300);
  const loaded = await loadConfig(file);
  assert.deepEqual(loaded, saved);
  assert.equal(sanitizeConfig({ appId: "bad", statusDisplay: "nope" }).appId, "");
  assert.equal(sanitizeConfig({ appId: "bad", statusDisplay: "nope" }).statusDisplay, "artist");
});

test("Better Deezer module injects cleanly, runs setup/teardown, and removes without trace", () => {
  const source = `(() => {
const __BD_CSS__ = "/* ---------- Settings > Modules ---------- */";
const BD = { features: [], feature(f) { this.features.push(f); } };
/* ---------- Settings > Modules ---------- */
BD.modulesUI = { render() {} };
globalThis.__features = BD.features;
})();
`;
  const { updated } = injectModule(source, 45721);
  const { updated: reapplied, replaced } = injectModule(updated, 45721);
  assert.equal(replaced, true);
  assert.equal(reapplied, updated);

  const requests = [];
  const context = createContext({
    fetch: (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return Promise.resolve({ ok: true });
    }
  });
  runInContext(updated, context);
  const mod = context.__features.find((f) => f.id === "discord-rpc");
  assert.equal(mod.module, true);
  assert.equal(mod.live, true);
  mod.setup();
  mod.teardown();
  assert.deepEqual(requests, [
    { url: "http://127.0.0.1:45721/config", body: { enabled: true } },
    { url: "http://127.0.0.1:45721/config", body: { enabled: false } }
  ]);

  const { updated: restored, removed } = removeModule(updated);
  assert.equal(removed, true);
  assert.equal(restored, source);
});
