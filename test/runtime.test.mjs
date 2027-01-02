import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { runtime, mixRuntime } from "./helpers/runtime.mjs";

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

test("RPC settings tab validates and forwards Application ID on start and surfaces bridge errors", async () => {
  const { cd, ctx, mod } = runtime("discord-rpc");
  const rpc = mod("discord-rpc");
  rpc._CD = cd;
  ctx.window.__CD_BRIDGE__ = { url: "http://127.0.0.1:1234", token: "tok" };
  rpc._fetchStatus = async () => null;
  const bridgeCalls = [];
  const toasts = [];
  cd.toast = msg => toasts.push(msg);
  cd.bridge = async (path, opts) => {
    bridgeCalls.push({ path, opts });
    if (!opts.body.appId) return { ok: false, error: 'Сначала выполните настройку: npm.cmd run rpc -- setup --app-id "ВАШ_APPLICATION_ID"' };
    return { ok: true, output: "started" };
  };
  const appInput = { value: "bad", focused: false, focus() { this.focused = true; } };
  const errEl = { textContent: "", style: { display: "none" } };
  const startBtn = { disabled: false, textContent: "", addEventListener(ev, fn) { this[ev] = fn; } };
  const el = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#cd-rpc-app-id") return appInput;
      if (sel === "#cd-rpc-err") return errEl;
      if (sel === "#cd-rpc-start") return startBtn;
      return null;
    }
  };
  await rpc._render(el);
  await startBtn.click({ currentTarget: startBtn });
  assert.equal(bridgeCalls.length, 0);
  assert.equal(appInput.focused, true);
  assert.match(errEl.textContent, /17–20 цифр/);
  appInput.value = "";
  appInput.focused = false;
  await startBtn.click({ currentTarget: startBtn });
  assert.equal(bridgeCalls.length, 1);
  assert.equal(appInput.focused, true);
  assert.match(errEl.textContent, /Discord Developer Portal/);
  appInput.value = "123456789012345678";
  await startBtn.click({ currentTarget: startBtn });
  assert.equal(bridgeCalls.length, 2);
  assert.equal(bridgeCalls[1].opts.body.appId, "123456789012345678");
  assert.match(toasts.at(-1), /запущен/);
});

test("auto-update waits for 1 hour of true OS and app idle while paused, and runs once", async () => {
  const { cd, st, mod } = runtime("system");
  const system = mod("system");
  system._CD = cd;
  system._run = Symbol();
  system._IDLE_CHECK_MS = 60_000;
  system._lastActivityAt = Date.now();
  let osIdleSec = 0;
  cd.bridge = async (path) => (path === "/idle-time" ? { seconds: osIdleSec } : null);
  system._checkUpdates = async () => ({ ok: true, target: "sha1", hasUpdate: true, latestMessage: "v2.7.1" });
  let calls = 0;
  system._applyUpdate = async () => { calls++; return true; };
  try {
    // Playing: never installs even if OS idle is > 1h
    st.playing = true;
    osIdleSec = 4000;
    await system._checkAndMaybeAutoUpdate();
    assert.equal(calls, 0);

    // Paused, but OS idle < 1h (user is working in another app): must not install
    st.playing = false;
    system._lastActivityAt = Date.now() - 4000 * 1000;
    osIdleSec = 120;
    assert.equal(await system._tryIdleInstall(), false);
    assert.equal(calls, 0);

    // Paused, OS idle >= 1h, app idle >= 1h: installs once and stops monitor
    osIdleSec = 3700;
    assert.equal(await system._tryIdleInstall(), true);
    assert.equal(calls, 1);
    assert.equal(await system._tryIdleInstall(), false);
    assert.equal(calls, 1);
  } finally {
    system._stopIdleInstallMonitor();
  }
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
  const activeStyles = new Set();
  const events = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
  function element() {
    return { addEventListener() {}, remove() {}, appendChild() {}, querySelector: element, querySelectorAll: () => [],
      style: {}, classList: { toggle() {}, remove() {} } };
  }
  Object.assign(ctx.document, events, { createElement: element, body: element(), documentElement: element(), querySelector: () => null });
  Object.assign(ctx.window, events);
  Object.assign(ctx, { requestAnimationFrame: () => 1, cancelAnimationFrame() {}, location: { pathname: "/" } });
  cd.addStyle = (id) => { activeStyles.add(id); };
  cd.removeStyle = (id) => { activeStyles.delete(id); };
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
    assert.deepEqual([...activeStyles], []);
    assert.ok([...cd.listeners.values()].every(set => !set.size));
    const health = cd.getModuleHealth();
    assert.ok(Object.values(health).every(h => !h.active && h.scopeSize === 0 && h.errors === 0));
  }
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

test("hide-promos unmarks reused toast nodes on text change and when disabled", () => {
  const { cd, ctx, mod } = runtime("hide-promos");
  const hp = mod("hide-promos");
  cd.addStyle = () => {};
  cd.removeStyle = () => {};

  const toast = {
    nodeType: 1,
    tagName: "DIV",
    id: "",
    textContent: "Added to queue",
    dataset: {},
    attrs: new Map([["role", "status"]]),
    style: { setProperty() { assert.fail("should hide via data attribute CSS, not inline style"); } },
    children: [],
    parentElement: null,
    getAttribute(k) { return this.attrs.get(k) ?? null; },
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    removeAttribute(k) { this.attrs.delete(k); },
    matches(sel) { return sel.includes('[role="status"]') || (sel.includes('data-cd-hidden-toast') && this.dataset.cdHiddenToast === "1"); },
    closest(sel) { return sel.includes('data-cd-hidden-toast') && this.dataset.cdHiddenToast === "1" ? this : null; },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  ctx.document.body = { nodeType: 1, children: [toast] };
  ctx.document.querySelectorAll = (sel) => {
    if (sel.includes('data-cd-hidden-toast') && toast.dataset.cdHiddenToast === "1") return [toast];
    return [];
  };

  const observers = [];
  ctx.MutationObserver = class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.disconnected = false; this.opts = null; observers.push(this); }
    observe(target, opts) { this.target = target; this.opts = opts; }
    disconnect() { this.disconnected = true; }
  };

  cd._startModule(hp);
  assert.equal(toast.dataset.cdHiddenToast, "1");
  assert.equal(observers.length, 1);
  assert.equal(observers[0].opts.characterData, true);

  // In-place Text.data mutation caught by local MutationObserver -> unmarks & disconnects
  toast.textContent = "Playback error";
  observers[0].cb([]);
  assert.equal(toast.dataset.cdHiddenToast, undefined);
  assert.equal(observers[0].disconnected, true);

  // Hide again, then turn off setting -> must restore and disconnect
  toast.textContent = "Added to queue";
  cd.emit("dom:changes", [{ target: toast, addedNodes: [] }]);
  assert.equal(toast.dataset.cdHiddenToast, "1");
  cd.setSetting("hide-promos:hideQueueToast", false);
  cd.emit("setting:hide-promos:hideQueueToast", false);
  assert.equal(toast.dataset.cdHiddenToast, undefined);
  assert.equal(observers.at(-1).disconnected, true);

  // Re-enable, hide toast, then remove node from DOM without changing text -> observer disconnects and Map cleans up
  cd.setSetting("hide-promos:hideQueueToast", true);
  toast.isConnected = true;
  cd.emit("dom:changes", [{ target: toast, addedNodes: [] }]);
  assert.equal(hp._toastObservers.size, 1);
  toast.isConnected = false;
  cd.emit("dom:changes", [{ target: ctx.document.body, addedNodes: [], removedNodes: [toast] }]);
  assert.equal(hp._toastObservers.size, 0);
  assert.equal(observers.at(-1).disconnected, true);

  cd._stopModule(hp);
});

test("scope.guard catches async rejections and scope.timeout cleans up after firing", async () => {
  const { cd } = runtime();
  cd.log = () => {};
  const scope = cd.createScope("test-mod");

  const asyncHandler = scope.guard("async-op", async () => {
    throw new Error("boom");
  });
  await asyncHandler();
  assert.equal(cd._moduleHealth.get("test-mod")?.errors, 1);
  assert.equal(cd._moduleHealth.get("test-mod")?.lastError?.context, "async-op");

  let fired = 0;
  const cancels = [];
  for (let i = 0; i < 20; i++) {
    cancels.push(scope.timeout(() => { fired++; }, 5));
  }
  assert.equal(scope.size, 20);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(fired, 20);
  assert.equal(scope.size, 0);
  // Idempotent manual cancel after firing
  cancels.forEach(fn => fn());
  assert.equal(scope.size, 0);
  scope.dispose();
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

test("Disposable scope isolates callback errors and cleans up all resources on stop", () => {
  const { cd } = runtime();
  const styles = new Map();
  const removed = [];
  cd.addStyle = (id, css) => styles.set(id, css);
  cd.removeStyle = (id) => { styles.delete(id); removed.push(id); };
  cd.log = () => {};

  const target = new EventTarget();
  let ticks = 0;
  cd.register({
    id: "scoped-demo",
    title: "Demo",
    setup(_CD, scope) {
      scope.style("scoped-demo", ".x { color: red; }");
      scope.on("demo:boom", () => { throw new Error("kaboom"); });
      scope.on("demo:tick", () => { ticks++; });
      scope.listen(target, "ping", () => { ticks++; });
    }
  });
  const mod = cd.modules.get("scoped-demo");
  cd._startModule(mod);
  assert.equal(mod.active, true);
  assert.equal(styles.has("scoped-demo"), true);
  assert.equal(mod._scope.size, 4);

  cd.emit("demo:boom");
  cd.emit("demo:tick");
  target.dispatchEvent(new Event("ping"));
  assert.equal(ticks, 2);
  assert.equal(cd.getModuleHealth()["scoped-demo"].errors, 1);

  cd._stopModule(mod);
  assert.equal(mod.active, false);
  assert.equal(styles.has("scoped-demo"), false);
  assert.deepEqual(removed, ["scoped-demo"]);
  assert.equal(cd.getModuleHealth()["scoped-demo"].scopeSize, 0);

  cd.emit("demo:tick");
  target.dispatchEvent(new Event("ping"));
  assert.equal(ticks, 2);
});

test("event-driven audio binding coalesces native events and adapter reports health", async () => {
  const { cd, st, ctx } = runtime();
  assert.equal(cd.adapter, cd.dz);
  const audio = Object.assign(new EventTarget(), { tagName: "AUDIO" });
  ctx.document.querySelector = (sel) => sel === "audio" ? audio : null;
  ctx.document.querySelectorAll = (sel) => sel === "audio" ? [audio] : [];
  cd.dz.raw = () => ({ control: { play() {}, pause() {} } });

  const h = cd.dz.health();
  assert.equal(h.ok, true);
  assert.equal(h.player, true);
  assert.equal(h.control, true);
  assert.equal(h.audio, true);

  cd.dz.state = () => ({ ...st });
  let samples = 0;
  cd.on("player:playing", () => { samples++; });
  cd._samplePlayer();
  assert.equal(samples, 1);

  // Bind twice — WeakSet must prevent duplicate listeners
  cd._bindAudioEvents(ctx.document);
  cd._bindAudioEvents(ctx.document);

  st.playing = false;
  audio.dispatchEvent(new Event("pause"));
  audio.dispatchEvent(new Event("volumechange"));
  await Promise.resolve();
  assert.equal(samples, 2);
});

test("a notified update can be installed after enabling automatic updates and reaching idle threshold", async () => {
  const { cd, st, mod } = runtime("system");
  const system = mod("system");
  system._CD = cd;
  system._run = Symbol();
  system._IDLE_CHECK_MS = 60_000;
  system._lastActivityAt = Date.now() - 4000 * 1000;
  cd.bridge = async (path) => (path === "/idle-time" ? { seconds: 4000 } : null);
  system._checkUpdates = async () => ({ ok: true, target: "new", hasUpdate: true });
  let calls = 0;
  system._applyUpdate = async () => { calls++; return true; };
  cd.setSetting("system:autoUpdate", false);
  await system._checkAndMaybeAutoUpdate();
  assert.equal(calls, 0);
  cd.setSetting("system:autoUpdate", true);
  st.playing = true;
  await system._checkAndMaybeAutoUpdate();
  assert.equal(calls, 0);
  st.playing = false;
  system._lastActivityAt = Date.now() - 4000 * 1000;
  await system._tryIdleInstall();
  assert.equal(calls, 1);
  system._stopIdleInstallMonitor();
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
