import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, rename, copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { Script } from "node:vm";

const run = promisify(execFile);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const bundle = join(root, "mod", "dist", "bundle.js");
const git = async (...args) => (await run("git", args, { cwd: root, windowsHide: true, timeout: 15000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trim();

export async function publish(file, source, backup = true) {
  new Script(source);
  if (await readFile(file, "utf8").catch(() => null) === source) return false;
  await mkdir(dirname(file), { recursive: true });
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp, source, { flag: "wx" });
    if (backup) {
      try { await copyFile(file, file + ".previous"); }
      catch (err) { if (err.code !== "ENOENT") throw err; }
    }
    await rename(tmp, file);
    return true;
  } finally { await rm(tmp, { force: true }); }
}

export async function revision() {
  return git("rev-parse", "HEAD").catch(() => "local");
}

async function installed(file) {
  const src = await readFile(file, "utf8").catch(() => "");
  return { sha: src.match(/^\/\/ @revision ([a-f0-9]{40,64})$/m)?.[1], version: src.match(/^\/\/ @version (.+)$/m)?.[1], exists: !!src };
}

export async function check() {
  const local = await installed(bundle);
  const previous = await installed(bundle + ".previous");
  const head = await revision();
  const status = { localSha: (local.sha || head).slice(0, 8), version: local.version, canRestore: previous.exists };
  try {
    if (await git("branch", "--show-current") !== "main") throw Error("Обновление доступно только в ветке main");
    await git("fetch", "--quiet", "origin", "refs/heads/main:refs/remotes/origin/main");
    const target = await git("rev-parse", "origin/main");
    const behind = Number(await git("rev-list", "--count", head + ".." + target));
    const ahead = Number(await git("rev-list", "--count", target + ".." + head));
    if (ahead) throw Error("В main есть локальные коммиты. Проверьте Git вручную.");
    return { ...status, ok: true, target, remoteSha: target.slice(0, 8), behind,
      hasUpdate: !!behind || local.sha !== target, latestMessage: await git("log", "-1", "--pretty=%s", target) };
  } catch (error) { return { ...status, ok: false, error: error.message }; }
}

export async function advance(target) {
  if (!/^[a-f0-9]{40,64}$/.test(target) || await git("rev-parse", "origin/main") !== target ||
      await git("branch", "--show-current") !== "main") throw Error("Повторите проверку обновлений");
  if (await git("status", "--porcelain", "--untracked-files=no")) throw Error("Сохраните локальные изменения перед обновлением");
  await git("merge", "--ff-only", target);
  if (await revision() !== target) throw Error("Версия изменилась, повторите проверку");
}

async function main(action, target) {
  if (action === "check") return check();
  if (action === "restore") {
    await publish(bundle, await readFile(bundle + ".previous", "utf8"), false);
    return { ok: true, mode: "reload" };
  }
  if (action !== "apply") throw Error("Unknown update action");
  const current = (await installed(bundle)).sha;
  await advance(target);
  const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
  const sha = target.slice(0, 8);
  const hook = !current || await git("diff", "--name-only", current, target, "--", "mod/asar.mjs", "mod/patcher.mjs");
  const { buildBundle } = await import("./build.mjs");
  if (hook) {
    await buildBundle({ validateOnly: true });
    return { ok: true, mode: "relaunch", version, sha };
  }
  await buildBundle();
  return { ok: true, mode: "reload", version, sha };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(...process.argv.slice(2)).catch(error => ({ ok: false, error: error.message })).then(result => console.log(JSON.stringify(result)));
}
