// Kiểm thử cách xác định nguồn ủng hộ (?ref= và trang trước). Chạy: npm test (frontend).
import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyReferral, isReferralSource, withReferral } from "./referral.ts";

const HOST = "gopmam.com";

test("?ref= hợp lệ được ưu tiên hơn trang trước", () => {
  assert.equal(classifyReferral("facebook", "https://google.com/", HOST), "facebook");
  assert.equal(classifyReferral("link", "", HOST), "link");
});

test("?ref= lạ bị bỏ qua, quay về đoán theo trang trước", () => {
  assert.equal(classifyReferral("<script>", "", HOST), "direct");
  assert.equal(classifyReferral("FACEBOOK", "https://gopmam.com/tim-kiem", HOST), "internal");
});

test("đoán nguồn theo trang trước", () => {
  assert.equal(classifyReferral(null, "", HOST), "direct");
  assert.equal(classifyReferral(null, "https://gopmam.com/", HOST), "internal");
  assert.equal(classifyReferral(null, "https://l.facebook.com/l.php?u=x", HOST), "facebook");
  assert.equal(classifyReferral(null, "https://m.facebook.com/", HOST), "facebook");
  assert.equal(classifyReferral(null, "https://t.co/abc", HOST), "x");
  assert.equal(classifyReferral(null, "https://www.linkedin.com/feed/", HOST), "linkedin");
  assert.equal(classifyReferral(null, "https://chat.zalo.me/", HOST), "zalo");
  assert.equal(classifyReferral(null, "https://mail.google.com/mail/u/0/", HOST), "email");
  assert.equal(classifyReferral(null, "https://www.google.com/", HOST), "external");
  assert.equal(classifyReferral(null, "không phải url", HOST), "external");
});

test("tên miền giả mạo có đuôi giống không bị nhận nhầm", () => {
  assert.equal(classifyReferral(null, "https://notfacebook.com/", HOST), "external");
  assert.equal(classifyReferral(null, "https://facebook.com.evil.io/", HOST), "external");
});

test("cổng khác vẫn là cùng trang khi host trùng", () => {
  assert.equal(classifyReferral(null, "http://localhost:8080/du-an", "localhost:8080"), "internal");
});

test("gắn ?ref= vào link chia sẻ", () => {
  assert.equal(withReferral("https://gopmam.com/du-an/1", "x"), "https://gopmam.com/du-an/1?ref=x");
  assert.equal(withReferral("https://gopmam.com/du-an/1?a=b", "email"), "https://gopmam.com/du-an/1?a=b&ref=email");
  assert.equal(isReferralSource("whatsapp"), true);
  assert.equal(isReferralSource("tiktok"), false);
});
