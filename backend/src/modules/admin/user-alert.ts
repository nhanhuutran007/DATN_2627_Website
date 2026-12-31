import type { RiskReason } from "./entities/risk-alert.entity";

/** Điểm khi tài khoản dùng số tài khoản ngân hàng của tài khoản đã bị khóa (mức Cao). */
export const BAN_EVASION_SCORE = 0.9;

/**
 * Mỗi tài khoản chỉ có một cảnh báo đang mở, có thể mang cả hai dấu hiệu: lách lệnh cấm và tự hủy nhiều dự án.
 * Dấu hiệu nặng hơn quyết định toàn bộ điểm, dấu hiệu kia vẫn được nêu nhưng góp 0. Có dấu hiệu lách lệnh cấm thì
 * mức luôn là Cao (nơi gọi đặt).
 */
export function combineUserReasons(ban: RiskReason[], cancels: RiskReason[], cancelScore: number): { score: number; reasons: RiskReason[] } {
  const muted = (reasons: RiskReason[]) => reasons.map((reason) => ({ ...reason, contribution: 0 }));
  if (cancelScore > BAN_EVASION_SCORE) return { score: cancelScore, reasons: [...cancels, ...muted(ban)] };
  return { score: BAN_EVASION_SCORE, reasons: [...muted(cancels), ...ban.map((reason) => ({ ...reason, contribution: BAN_EVASION_SCORE }))] };
}
