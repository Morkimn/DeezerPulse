import assert from "node:assert/strict";
import vm from "node:vm";
import { readdirSync, readFileSync } from "node:fs";

export function runtime(...names) {
  const document = { querySelectorAll: () => [], getElementById: () => null };
  const styles = {};
  try {
    styles.tokens = readFileSync(new URL("../../mod/client/styles/tokens.css", import.meta.url), "utf8");
  } catch {}
  const ctx = vm.createContext({ window: { __CD_STYLES__: styles }, document, console, clearTimeout, setTimeout, clearInterval, URL });
  for (const file of ["core", ...names.map(name => "modules/" + name)]) {
    vm.runInContext(readFileSync(new URL("../../mod/client/" + file + ".js", import.meta.url), "utf8"), ctx);
    const subDir = new URL("../../mod/client/" + file + "/", import.meta.url);
    let files;
    try { files = readdirSync(subDir); }
    catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    const cssFiles = files.filter(f => f.endsWith(".css")).sort();
    if (cssFiles.length) {
      const key = file === "core" ? "core" : file.replace(/^modules\//, "");
      styles[key] = cssFiles.map(f => readFileSync(new URL(f, subDir), "utf8")).join("\n");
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

export function overlapRuntime({ play = () => Promise.resolve(), next = () => true } = {}) {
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

export function mixRuntime(...names) {
  const env = runtime("reco", "flow", ...names);
  const { cd, mod, ctx } = env;
  const reco = mod("reco"), flow = mod("flow");
  reco._CD = flow._CD = cd;
  reco.active = flow.active = true;
  reco._run = Symbol();
  const rows = [], store = vm.runInContext("RecoStore", ctx);
  store.all = async () => rows;
  store.add = async row => rows.push(row);
  store.removeWhere = async predicate => {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (predicate(rows[i])) rows.splice(i, 1);
    }
    return true;
  };
  return { ...env, reco, flow, rows, store };
}
