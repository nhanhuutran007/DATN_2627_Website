/**
 * Số ngày phải chờ sau khi đổi email/điện thoại liên hệ của tổ chức mới gửi được yêu cầu đổi tài khoản ngân
 * hàng: email cũ kịp nhận cảnh báo và báo lại nếu tổ chức không thực hiện thay đổi đó.
 */
export const CONTACT_COOLDOWN_DAYS = 7;
const DAY_MS = 86_400_000;

/** Ngày được gửi yêu cầu đổi tài khoản, hoặc null nếu không bị chặn. */
export function bankChangeBlockedUntil(contactChangedAt: Date | null | undefined, now = new Date()): Date | null {
  if (!contactChangedAt) return null;
  const until = new Date(new Date(contactChangedAt).getTime() + CONTACT_COOLDOWN_DAYS * DAY_MS);
  return until.getTime() > now.getTime() ? until : null;
}
