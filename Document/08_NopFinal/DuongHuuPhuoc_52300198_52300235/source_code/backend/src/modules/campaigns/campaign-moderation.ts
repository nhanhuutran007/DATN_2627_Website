/**
 * Quy tắc xét duyệt mà admin dẫn chiếu khi từ chối, yêu cầu bổ sung, tạm dừng hay đình chỉ chiến dịch
 * (như Kickstarter nêu rõ điều khoản bị vi phạm). Mã lưu ở `campaigns.moderation_code` để thống kê lý do;
 * ghi chú tự do của admin vẫn đi kèm.
 */
export const MODERATION_CODES = [
  "incomplete",
  "unclear_budget",
  "unrealistic_goal",
  "prohibited",
  "misleading",
  "duplicate",
  "identity",
  "fraud",
  "other",
] as const;

export type ModerationCode = (typeof MODERATION_CODES)[number];

export const MODERATION_CODE_LABEL: Record<ModerationCode, string> = {
  incomplete: "Hồ sơ thiếu hoặc chưa rõ thông tin",
  unclear_budget: "Kế hoạch sử dụng tiền chưa rõ ràng",
  unrealistic_goal: "Mục tiêu hoặc thời hạn không thực tế",
  prohibited: "Thuộc nhóm nội dung không được gây quỹ",
  misleading: "Thông tin sai lệch hoặc gây hiểu lầm",
  duplicate: "Trùng lặp với dự án khác",
  identity: "Chưa xác minh được người tạo hoặc đơn vị thụ hưởng",
  fraud: "Có dấu hiệu gian lận",
  other: "Lý do khác",
};

/** Ghi chú tối thiểu khi từ chối/yêu cầu bổ sung/tạm dừng/đình chỉ, để chủ dự án biết cần sửa gì. */
export const MIN_MODERATION_REASON = 10;

/** Ai hủy chiến dịch: chủ dự án tự hủy hay admin đình chỉ do vi phạm. */
export type CancelledBy = "owner" | "admin";

export function moderationCodeLabel(code: string | null | undefined): string | null {
  return code && code in MODERATION_CODE_LABEL ? MODERATION_CODE_LABEL[code as ModerationCode] : null;
}
