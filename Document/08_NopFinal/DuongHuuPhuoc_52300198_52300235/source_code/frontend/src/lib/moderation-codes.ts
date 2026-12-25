/** Quy tắc admin dẫn chiếu khi từ chối / yêu cầu bổ sung / tạm dừng / đình chỉ (khớp `MODERATION_CODES` ở backend). */
export const MODERATION_CODE_LABEL = {
  incomplete: "Hồ sơ thiếu hoặc chưa rõ thông tin",
  unclear_budget: "Kế hoạch sử dụng tiền chưa rõ ràng",
  unrealistic_goal: "Mục tiêu hoặc thời hạn không thực tế",
  prohibited: "Thuộc nhóm nội dung không được gây quỹ",
  misleading: "Thông tin sai lệch hoặc gây hiểu lầm",
  duplicate: "Trùng lặp với dự án khác",
  identity: "Chưa xác minh được người tạo hoặc đơn vị thụ hưởng",
  fraud: "Có dấu hiệu gian lận",
  other: "Lý do khác",
} as const;

export type ModerationCode = keyof typeof MODERATION_CODE_LABEL;

/** Ghi chú tối thiểu (khớp `MIN_MODERATION_REASON` ở backend). */
export const MIN_MODERATION_REASON = 10;

export function moderationCodeLabel(code: string | null | undefined): string | null {
  return code && code in MODERATION_CODE_LABEL ? MODERATION_CODE_LABEL[code as ModerationCode] : null;
}
