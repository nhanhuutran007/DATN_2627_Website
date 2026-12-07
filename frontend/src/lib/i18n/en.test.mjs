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

const sources = walk(SRC).map((file) => readFileSync(file, "utf8"));

const used = new Map();
for (const source of sources) {
  for (const m of source.matchAll(KEY)) used.set(JSON.parse(`"${m[1]}"`), true);
}

test("mọi câu t(\"…\") đều có bản dịch tiếng Anh", () => {
  const missing = [...used.keys()].filter((key) => !dictionary.has(key));
  assert.deepEqual(missing, []);
});

// Bảng nhãn dịch qua biến, vd. t(SCREENING_LEVEL_LABEL[level]): khóa là giá trị trong khai báo của bảng,
// nên kiểm tra ở trên (chỉ đọc t("…") viết thẳng) không thấy. Bỏ qua tên ngôn ngữ (luôn hiện bằng chính
// ngôn ngữ đó), giá trị kỹ thuật dạng mã và chuỗi rỗng.
const LABEL_MAP_EXEMPT = new Set(["LOCALE_NAMES"]);
const LABEL_MAP_USE = /\bt\(\s*([A-Z][A-Z0-9_]+)\s*\[/g;
const MAP_VALUE = /:\s*("(?:[^"\\]|\\.)*")/g;

function mapBody(source, name) {
  const start = source.search(new RegExp(`const ${name}\\b[^=]*=\\s*\\{`));
  if (start < 0) return null;
  const end = source.indexOf("\n}", start);
  return end < 0 ? null : source.slice(start, end);
}

test("mọi nhãn trong bảng hằng số dịch qua t(TÊN[…]) đều có bản dịch tiếng Anh", () => {
  const names = new Set();
  for (const source of sources) for (const m of source.matchAll(LABEL_MAP_USE)) names.add(m[1]);
  const missing = [];
  for (const name of names) {
    if (LABEL_MAP_EXEMPT.has(name)) continue;
    for (const source of sources) {
      const body = mapBody(source, name);
      if (!body) continue;
      for (const m of body.matchAll(MAP_VALUE)) {
        const text = JSON.parse(m[1]);
        // Giá trị kỹ thuật dạng mã (lớp CSS "tag-green", autoComplete "tel"/"street-address"…) không phải chữ hiển thị.
        if (text && !/^[a-z][a-z0-9_-]*$/.test(text) && !dictionary.has(text)) missing.push(`${name}: ${text}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("bản dịch giữ đủ chỗ điền {tên}", () => {
  const wrong = [...dictionary].filter(([vi, en]) => placeholders(vi).join() !== placeholders(en).join());
  assert.deepEqual(wrong, []);
});

// Thông báo lưu sẵn tiếng Việt được dịch bằng cách khớp mẫu câu (features/notifications/notificationText.ts):
// mọi mẫu, đoạn cuối và phần đổi mốc đều phải có bản dịch.
test("mọi mẫu câu thông báo đều có bản dịch tiếng Anh", () => {
  const source = readFileSync(join(SRC, "features/notifications/notificationText.ts"), "utf8");
  const templates = [];
  for (const name of ["NOTIFICATION_TEMPLATES", "NOTIFICATION_SUFFIXES", "MILESTONE_CHANGE_PARTS"]) {
    const start = source.indexOf(`export const ${name} = [`);
    assert.ok(start >= 0, name);
    const body = source.slice(start, source.indexOf("] as const;", start));
    for (const m of body.matchAll(/"((?:[^"\\]|\\.)*)"/g)) templates.push(JSON.parse(`"${m[1]}"`));
  }
  assert.ok(templates.length > 100);
  assert.deepEqual(templates.filter((text) => !dictionary.has(text)), []);
});
