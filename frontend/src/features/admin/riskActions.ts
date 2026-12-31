import type { Translator } from "@/lib/i18n/translate";
import type { AdminRiskAlert, RiskReason } from "@/lib/api/admin";

/** Lý do nói về chính chủ dự án: xem hồ sơ chủ dự án hoặc tạm dừng dự án. */
const OWNER_GROUPS: ReadonlySet<string> = new Set(["RULE_NEW_ACCOUNT", "RULE_SUDDEN_PROFILE_CHANGE", "RULE_IP_CHANGES", "ML_SUSPENSION_PATTERN"]);
/** Lý do về chủ dự án nhưng hộp thoại người liên quan vẫn có minh chứng (các lần đổi quốc gia IP). */
const OWNER_GROUPS_WITH_EVIDENCE: ReadonlySet<string> = new Set(["RULE_IP_CHANGES"]);

type AlertForButtons = Pick<AdminRiskAlert, "entityType" | "entityId" | "method" | "campaign" | "account"> & { reasons: ReadonlyArray<{ group: string; weight: number }> };

export type AlertButtons = {
  /** Nút "Tài khoản nghi vấn": người ủng hộ liên quan tới cảnh báo. */
  people: boolean;
  /** Chủ dự án để mở hồ sơ; null khi lý do không thuộc về chủ dự án. */
  ownerId: string | null;
  /** Nút "Tạm dừng dự án": chỉ dự án đang gây quỹ và không phải của chính admin (máy chủ cũng chặn). */
  pause: boolean;
  /** Nút "Khóa tài khoản": chỉ tài khoản đang hoạt động, không phải quản trị viên hay chính mình (máy chủ cũng chặn). */
  lock: boolean;
};

/** Các thao tác trên thẻ cảnh báo, theo đối tượng và lý do của cảnh báo. */
export function alertButtons(alert: AlertForButtons, currentUserId: string | undefined): AlertButtons {
  if (alert.entityType === "user") {
    const { account } = alert;
    return {
      people: false,
      ownerId: null,
      pause: false,
      lock: account?.status === "active" && account.role !== "admin" && currentUserId !== undefined && alert.entityId !== currentUserId,
    };
  }
  // Chứng từ do chủ dự án nộp nên việc cần làm là xem chủ dự án, không phải người ủng hộ.
  const receipt = alert.method === "receipt";
  // Cảnh báo cũ còn lưu cả luật điểm 0.
  const groups = alert.reasons.filter((reason) => reason.weight > 0).map((reason) => reason.group);
  const people = !receipt && (groups.length === 0 || groups.some((group) => !OWNER_GROUPS.has(group) || OWNER_GROUPS_WITH_EVIDENCE.has(group)));
  const ownerId = receipt || groups.some((group) => OWNER_GROUPS.has(group)) ? (alert.campaign?.ownerId ?? null) : null;
  return {
    people,
    ownerId,
    pause: ownerId !== null && alert.campaign?.status === "active" && currentUserId !== undefined && ownerId !== currentUserId,
    lock: false,
  };
}

/** Kết quả của cảnh báo đã đóng: phân biệt quản trị viên quyết định với lần quét tự đóng vì hết dấu hiệu. */
export function closedText(alert: Pick<AdminRiskAlert, "status" | "resolvedBy">, t: Translator): string {
  if (!alert.resolvedBy) return t("Hệ thống tự đóng");
  return alert.status === "dismissed" ? t("Đã bỏ qua") : t("Đã xác nhận");
}

/** Câu nêu tài khoản đứng sau một lý do; `name` null khi tài khoản đã xóa (chỉ còn mã, không mở xem được). */
export function subjectText(group: string, subject: NonNullable<RiskReason["subject"]>, t: Translator): { prefix: string; name: string | null } {
  const banEvasion = group === "ban_evasion";
  if (subject.deleted) {
    return {
      prefix: banEvasion
        ? t("Trùng với tài khoản đã xóa, mã {id}", { id: subject.userId })
        : t("Cam kết của tài khoản đã xóa, mã {id}", { id: subject.userId }),
      name: null,
    };
  }
  return { prefix: banEvasion ? t("Trùng với tài khoản") : t("Cam kết của"), name: subject.name || subject.userId };
}
