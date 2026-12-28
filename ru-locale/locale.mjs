import { copyFile, readFile, rename, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const testedVersion = "1.3.2";
const localeMap = /(?<=\bnl: "nl-NL")(?= \}\)\[BD\.lang\(\)\])/g;
const dictionaryLine = /^const __BD_I18N__ = (\{[^\r\n]+\});$/gm;
const backupSuffix = ".ru-addon-backup";
const additionalKeys = ["Modules"];
const placeholderList = (value) => [...new Set(value.match(/\{\w+\}/g) ?? [])].sort().join();

export async function loadTranslations() {
  const contents = await readFile(new URL("ru.tsv", import.meta.url), "utf8");
  const entries = Object.create(null);
  for (const [index, raw] of contents.split(/\r?\n/).entries()) {
    if (!raw) continue;
    const [key, translation, ...extra] = raw.split("\t");
    if (!key || !translation?.trim() || extra.length || Object.hasOwn(entries, key)) {
      throw new Error(`Проверьте строку ${index + 1} в ru.tsv.`);
    }
    if (placeholderList(key) !== placeholderList(translation)) {
      throw new Error(`Строка ${index + 1}: набор подстановок должен совпадать.`);
    }
    entries[key] = translation;
  }
  return entries;
}

export function localize(source, translations) {
  const version = source.match(/^\/\/ @version\s+([^\s]+)$/m)?.[1];
  if (version !== testedVersion) {
    throw new Error(`Поддерживается Better Deezer ${testedVersion}. Найдена версия ${version ?? "неизвестна"}.`);
  }
  const [match, ...duplicates] = source.matchAll(dictionaryLine);
  if (!match || duplicates.length) {
    throw new Error("Структура файла Better Deezer изменилась.");
  }
  const dictionary = JSON.parse(match[1]);
  if (dictionary.ru) throw new Error("Русский язык уже добавлен.");
  if ([...source.matchAll(localeMap)].length !== 1) {
    throw new Error("Структура файла Better Deezer изменилась.");
  }
  const known = new Set(Object.values(dictionary).flatMap(Object.keys));
  const unknown = Object.keys(translations).filter((key) => !known.has(key) && !additionalKeys.includes(key));
  if (unknown.length) throw new Error(`Незнакомые ключи перевода: ${unknown.join(", ")}`);
  const updated = source
    .replace(dictionaryLine, () => `const __BD_I18N__ = ${JSON.stringify({ ...dictionary, ru: translations })};`)
    .replace(localeMap, ', ru: "ru-RU"');
  return {
    updated,
    translated: Object.keys(translations).filter((key) => key !== "_name" && known.has(key)).length,
    total: known.size - 1
  };
}

async function replaceFile(path, contents) {
  const scratch = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(scratch, contents, { flag: "wx" });
    await rename(scratch, path);
  } finally {
    await rm(scratch, { force: true });
  }
}

async function currentFile(path) {
  return readFile(path, "utf8");
}

async function main([command, input, output]) {
  const defaultPath = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "BetterDeezer", "better-deezer.user.js");
  if (!["check", "build", "install", "restore"].includes(command) || (!input && !defaultPath)) {
    throw new Error("Команды: check [файл], build <файл> <выход>, install [файл], restore [файл].");
  }
  if ((command === "build" && (!input || !output)) || (output && command !== "build")) {
    throw new Error("Укажите отдельный выходной файл для команды build.");
  }
  const path = resolve(input ?? defaultPath);
  const backup = path + backupSuffix;
  const source = await currentFile(path);
  const translations = await loadTranslations();
  if (command === "restore") {
    const original = await currentFile(backup);
    if (localize(original, translations).updated !== source) {
      throw new Error("Установленный файл больше не совпадает с этой сборкой. Восстановление отменено.");
    }
    await replaceFile(path, original);
    await rm(backup);
    console.log("Исходный файл Better Deezer восстановлен.");
    return;
  }
  const result = localize(source, translations);
  if (command === "build") {
    await writeFile(resolve(output), result.updated, { flag: "wx" });
  }
  if (command === "install") {
    try {
      await copyFile(path, backup, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST" || await currentFile(backup) !== source) throw error;
    }
    if (await currentFile(backup) !== source || await currentFile(path) !== source) {
      throw new Error("Файл изменился во время подготовки. Проверьте копию перед повторным запуском.");
    }
    await replaceFile(path, result.updated);
    console.log(`Резервная копия: ${backup}`);
  }
  console.log(`Переведено ${result.translated} из ${result.total} строк словаря.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
