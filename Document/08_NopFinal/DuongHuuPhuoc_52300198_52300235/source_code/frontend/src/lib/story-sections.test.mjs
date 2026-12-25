// Kiểm thử tách mục "Rủi ro và phương án ứng phó" khỏi câu chuyện. Chạy: npm test (frontend).
import assert from "node:assert/strict";
import { test } from "node:test";

import { splitRisks } from "./story-sections.ts";

test("không có mục rủi ro thì giữ nguyên câu chuyện", () => {
  assert.deepEqual(splitRisks("<p>Câu chuyện</p>"), { story: "<p>Câu chuyện</p>", risks: null });
});

test("mục rủi ro ở cuối được tách riêng", () => {
  const html = "<p>Câu chuyện</p><h3>Rủi ro và phương án ứng phó</h3><p>Mưa lũ làm chậm thi công.</p>";
  assert.deepEqual(splitRisks(html), { story: "<p>Câu chuyện</p>", risks: "<p>Mưa lũ làm chậm thi công.</p>" });
});

test("mục rủi ro ở giữa chỉ lấy tới tiêu đề kế tiếp", () => {
  const html = "<p>A</p><h3>Rủi ro và phương án ứng phó</h3><p>R</p><h3>Dự toán</h3><p>B</p>";
  assert.deepEqual(splitRisks(html), { story: "<p>A</p><h3>Dự toán</h3><p>B</p>", risks: "<p>R</p>" });
});

test("tiêu đề rủi ro rỗng nội dung thì giữ nguyên", () => {
  const html = "<p>A</p><h3>Rủi ro và phương án ứng phó</h3>";
  assert.deepEqual(splitRisks(html), { story: html, risks: null });
});
