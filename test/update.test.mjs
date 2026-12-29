import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm, cp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { publish } from "../mod/update.mjs";

test("invalid script never replaces the working bundle", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "bundle.js");
  await publish(path, "true");
  assert.equal(await publish(path, "true"), false);
  await assert.rejects(publish(path, "let = ;"));
  assert.equal(await readFile(path, "utf8"), "true");
});

test("offline Git update, failed build, retry, restore and hook change", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-git-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const origin = join(dir, "upstream");
  const clone = join(dir, "local");
  const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, encoding: "utf8", windowsHide: true }).trim();
  const git = (...args) => run(origin, "git", ...args);
  const update = (...args) => JSON.parse(run(clone, process.execPath, "mod/update.mjs", ...args));
  const file = join(clone, "mod/dist/bundle.js");
  const read = () => readFile(file, "utf8");
  await mkdir(join(origin, "mod"), { recursive: true });
  for (const name of ["mod/build.mjs", "mod/update.mjs", "mod/client", "package.json", ".gitignore"]) {
    await cp(new URL("../" + name, import.meta.url), join(origin, name), { recursive: true });
  }
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Tester", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "test");
  };
  commit();
  git("clone", "-q", origin, clone);
  run(clone, process.execPath, "mod/build.mjs");
  const original = await read();
  assert.equal(update("check").hasUpdate, false);
  await writeFile(join(origin, "mod/client/modules/hotkeys.js"), "let = ;");
  commit();
  const broken = update("check");
  assert.equal(broken.behind, 1);
  assert.equal(update("apply", broken.target).ok, false);
  assert.equal(await read(), original);
  assert.equal(update("check").hasUpdate, true);
  await writeFile(join(origin, "mod/client/modules/hotkeys.js"), "void 0;");
  commit();
  const fixed = update("check");
  assert.equal(update("apply", broken.target).ok, false);
  assert.equal(update("apply", fixed.target).mode, "reload");
  assert.notEqual(await read(), original);
  assert.equal(update("check").hasUpdate, false);
  assert.equal(update("restore").ok, true);
  assert.equal(await read(), original);
  assert.equal(update("apply", fixed.target).ok, true);
  await writeFile(join(origin, "mod/asar.mjs"), "// changed");
  commit();
  const hook = update("check");
  assert.equal(update("apply", hook.target).mode, "relaunch");
  assert.equal(update("check").hasUpdate, true);
});
