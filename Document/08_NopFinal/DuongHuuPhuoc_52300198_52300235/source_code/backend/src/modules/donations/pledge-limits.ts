/**
 * Giới hạn một khoản cam kết. Cam kết không giữ tiền trước (chỉ trả khi dự án đạt mục tiêu) nên
 * cần trần số tiền: một tài khoản không thể một mình "đẩy" dự án qua mục tiêu bằng con số ảo.
 * Kickstarter cũng giới hạn số tiền mỗi lượt ủng hộ.
 */
export const MIN_PLEDGE_AMOUNT = 20_000;
export const MAX_PLEDGE_AMOUNT = 100_000_000;

/**
 * Như Kickstarter: trong 24 giờ cuối, người ủng hộ không được rút hay giảm cam kết nếu việc đó
 * làm dự án đang đạt mục tiêu rơi xuống dưới mục tiêu.
 */
export const PLEDGE_FINAL_LOCK_HOURS = 24;

const HOUR_MS = 3_600_000;

/** Rút/giảm `reduceBy` có bị chặn vì 24 giờ cuối không? */
export function finalHoursLockApplies(
  campaign: { endDate: Date | string; currentAmount: number | string; goalAmount: number | string; status?: string },
  reduceBy: number,
  now = new Date(),
): boolean {
  // Đang tạm dừng để xem xét: đồng hồ gây quỹ dừng (hạn được bù khi cho tiếp tục) và người ủng hộ luôn rút được.
  if (campaign.status === "paused") return false;
  const msLeft = new Date(campaign.endDate).getTime() - now.getTime();
  if (msLeft > PLEDGE_FINAL_LOCK_HOURS * HOUR_MS) return false;
  const current = Number(campaign.currentAmount);
  const goal = Number(campaign.goalAmount);
  return current >= goal && current - reduceBy < goal;
}
