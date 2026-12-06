// Kiểm tra từ điển tiếng Anh: mọi câu gọi t("…") trong giao diện phải có bản dịch,
// và bản dịch giữ đúng các chỗ điền {tên} của câu gốc.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const KEY = /\bt\(\s*"((?:[^"\\]|\\.)*)"/g;
const ENTRY = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*\n?\s*("(?:[^"\\]|\\.)*")/gm;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name) && name !== "en.ts") out.push(path);
  }
  return out;
}

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

const dictionary = new Map();
for (const m of readFileSync(join(SRC, "lib/i18n/en.ts"), "utf8").matchAll(ENTRY)) {
  dictionary.set(JSON.parse(m[1]), JSON.parse(m[2]));
}

const used = new Map();
for (const file of walk(SRC)) {
  for (const m of readFileSync(file, "utf8").matchAll(KEY)) used.set(JSON.parse(`"${m[1]}"`), file);
}

test("mọi câu t(\"…\") đều có bản dịch tiếng Anh", () => {
  const missing = [...used.keys()].filter((key) => !dictionary.has(key));
  assert.deepEqual(missing, []);
});

test("bản dịch giữ đủ chỗ điền {tên}", () => {
  const wrong = [...dictionary].filter(([vi, en]) => placeholders(vi).join() !== placeholders(en).join());
  assert.deepEqual(wrong, []);
});
