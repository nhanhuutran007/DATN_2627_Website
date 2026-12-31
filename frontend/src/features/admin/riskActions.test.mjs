// Kiểm thử: thẻ cảnh báo nào có nút xem người liên quan, nút về chủ dự án, và cách nêu tên tài khoản. Chạy: npm test (frontend).
import assert from "node:assert/strict";
import { test } from "node:test";

import { alertButtons, closedText, subjectText } from "./riskActions.ts";

const t = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ""));
const ADMIN = "admin-1";
const alert = (groups, extra = {}) => ({
  entityType: "campaign",
  method: "ai",
  reasons: groups.map((group) => ({ group, label: group, weight: 0.5 })),
  campaign: { ownerId: "owner-1", status: "active" },
  ...extra,
});

test("lỗi 4: mọi lý do liên quan tới người ủng hộ đều có nút Tài khoản nghi vấn", () => {
  for (const group of ["ML_BACKER_RING", "ML_CLASSIFIER", "RULE_HIGH_VOLUME", "RULE_MANY_FAILED", "RULE_BIG_JUMP", "frequency", "payment", "amount"]) {
    assert.equal(alertButtons(alert([group]), ADMIN).people, true, group);
  }
  // Dấu hiệu tài khoản clone và đổi quốc gia IP vẫn có nút như trước.
  for (const group of ["RULE_SHARED_IP_WITH_OWNER", "RULE_PLEDGE_BURST", "RULE_IP_CHANGES"]) {
    assert.equal(alertButtons(alert([group]), ADMIN).people, true, group);
  }
  assert.equal(alertButtons(alert([]), ADMIN).people, true);
});

test("cảnh báo chứng từ, cảnh báo người dùng và lý do chỉ thuộc về chủ dự án thì không có nút đó", () => {
  assert.equal(alertButtons(alert(["receipt"], { method: "receipt" }), ADMIN).people, false);
  assert.equal(alertButtons(alert(["ban_evasion"], { entityType: "user", method: "rule", campaign: undefined }), ADMIN).people, false);
  assert.equal(alertButtons(alert(["RULE_NEW_ACCOUNT"]), ADMIN).people, false);
});

test("lỗi 5: lý do thuộc về chủ dự án thì có lối xem chủ dự án và tạm dừng dự án", () => {
  for (const group of ["RULE_NEW_ACCOUNT", "RULE_SUDDEN_PROFILE_CHANGE", "RULE_IP_CHANGES", "ML_SUSPENSION_PATTERN"]) {
    const buttons = alertButtons(alert([group]), ADMIN);
    assert.equal(buttons.ownerId, "owner-1", group);
    assert.equal(buttons.pause, true, group);
  }
  assert.deepEqual(alertButtons(alert(["RULE_BIG_JUMP"]), ADMIN), { people: true, ownerId: null, pause: false, lock: false });
  // Luật điểm 0 trong cảnh báo cũ không tính là lý do.
  const old = alert(["RULE_BIG_JUMP"]);
  old.reasons.push({ group: "RULE_NEW_ACCOUNT", label: "x", weight: 0 });
  assert.equal(alertButtons(old, ADMIN).ownerId, null);
});

test("lỗi 5: chỉ tạm dừng dự án đang gây quỹ và không phải của chính admin đó", () => {
  for (const status of ["pending", "approved", "paused", "success", "failed"]) {
    const buttons = alertButtons(alert(["RULE_NEW_ACCOUNT"], { campaign: { ownerId: "owner-1", status } }), ADMIN);
    assert.equal(buttons.ownerId, "owner-1");
    assert.equal(buttons.pause, false, status);
  }
  assert.equal(alertButtons(alert(["RULE_NEW_ACCOUNT"], { campaign: { ownerId: ADMIN, status: "active" } }), ADMIN).pause, false);
  // Chưa biết admin là ai hoặc dự án không còn: không hiện nút tạm dừng.
  assert.equal(alertButtons(alert(["RULE_NEW_ACCOUNT"]), undefined).pause, false);
  assert.deepEqual(alertButtons(alert(["RULE_NEW_ACCOUNT"], { campaign: undefined }), ADMIN), { people: false, ownerId: null, pause: false, lock: false });
});

const userAlert = (account) => ({ entityType: "user", entityId: "u-1", method: "rule", reasons: [{ group: "ban_evasion", weight: 1 }], account });

test("cảnh báo về tài khoản: chỉ khóa tài khoản đang hoạt động, không phải quản trị viên hay chính mình", () => {
  const active = { email: "b@x.com", role: "user", status: "active" };
  assert.deepEqual(alertButtons(userAlert(active), ADMIN), { people: false, ownerId: null, pause: false, lock: true });
  assert.equal(alertButtons(userAlert({ ...active, status: "banned" }), ADMIN).lock, false);
  assert.equal(alertButtons(userAlert({ ...active, status: "inactive" }), ADMIN).lock, false);
  assert.equal(alertButtons(userAlert({ ...active, role: "admin" }), ADMIN).lock, false);
  assert.equal(alertButtons(userAlert(active), "u-1").lock, false);
  assert.equal(alertButtons(userAlert(active), undefined).lock, false);
  // Tài khoản không còn: không có gì để khóa.
  assert.equal(alertButtons(userAlert(undefined), ADMIN).lock, false);
});

test("cảnh báo chứng từ: mở được hồ sơ chủ dự án", () => {
  const buttons = alertButtons(alert(["receipt"], { method: "receipt", campaign: { ownerId: "owner-1", status: "success" } }), ADMIN);
  assert.equal(buttons.ownerId, "owner-1");
  assert.equal(buttons.people, false);
  assert.equal(buttons.pause, false);
});

test("cảnh báo đã đóng: nói đúng ai đóng, không ghi là đã xác nhận khi hệ thống tự đóng", () => {
  assert.equal(closedText({ status: "resolved", resolvedBy: "admin-1" }, t), "Đã xác nhận");
  assert.equal(closedText({ status: "dismissed", resolvedBy: "admin-1" }, t), "Đã bỏ qua");
  assert.equal(closedText({ status: "resolved", resolvedBy: null }, t), "Hệ thống tự đóng");
});

test("lỗi 6: nêu tên tài khoản trùng; tài khoản đã xóa chỉ ghi mã và không bấm mở được", () => {
  assert.deepEqual(subjectText("ban_evasion", { userId: "u-1", name: "Trần Bị Khóa" }, t), { prefix: "Trùng với tài khoản", name: "Trần Bị Khóa" });
  assert.deepEqual(subjectText("ban_evasion", { userId: "u-1", name: "", deleted: true }, t), {
    prefix: "Trùng với tài khoản đã xóa, mã u-1",
    name: null,
  });
  assert.deepEqual(subjectText("ML_CLASSIFIER", { userId: "u-2", name: "Lan" }, t), { prefix: "Cam kết của", name: "Lan" });
  assert.deepEqual(subjectText("RULE_HIGH_VOLUME", { userId: "u-2", name: "", deleted: true }, t), {
    prefix: "Cam kết của tài khoản đã xóa, mã u-2",
    name: null,
  });
  // Thiếu tên thì hiện mã để vẫn bấm mở được.
  assert.equal(subjectText("ML_CLASSIFIER", { userId: "u-3", name: "" }, t).name, "u-3");
});
