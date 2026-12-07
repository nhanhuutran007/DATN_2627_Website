"use client";

import { Icon, type IconName } from "@/components/ui/Icon";
import type { CreatorBadge } from "@/lib/api/creators";
import { useT } from "@/lib/i18n/client";

/** Nhãn + giải thích ngắn (hiện khi rê chuột) của từng huy hiệu; ngưỡng khớp `BADGE_RULES` ở backend. */
const BADGES: Record<CreatorBadge, { label: string; hint: string; icon: IconName }> = {
  verified_organization: {
    label: "Tổ chức đã xác minh",
    hint: "Đại diện một tổ chức đã được Góp Mầm xác minh giấy phép.",
    icon: "shield",
  },
  funded_creator: {
    label: "Đã gây quỹ thành công",
    hint: "Có ít nhất một dự án đạt mục tiêu trên Góp Mầm.",
    icon: "check",
  },
  repeat_creator: {
    label: "Người tạo quay lại",
    hint: "Đã phát hành từ 2 dự án trở lên trên Góp Mầm.",
    icon: "rocket",
  },
  regular_updates: {
    label: "Cập nhật đều đặn",
    hint: "Đã đăng từ 3 bài cập nhật tiến độ cho người ủng hộ.",
    icon: "send",
  },
  superbacker: {
    label: "Người ủng hộ tích cực",
    hint: "Đã ủng hộ công khai từ 10 dự án trong 12 tháng qua.",
    icon: "hand-heart",
  },
};

/** Huy hiệu uy tín của người tạo dự án (như Repeat Creator / Superbacker của Kickstarter). */
export function CreatorBadges({ badges, size = "md" }: { badges: CreatorBadge[]; size?: "sm" | "md" }) {
  const t = useT();
  if (badges.length === 0) return null;
  return (
    <ul className={`creator-badges creator-badges-${size}`} aria-label={t("Huy hiệu người tạo dự án")}>
      {badges.map((badge) => (
        <li key={badge} className={`creator-badge is-${badge}`} title={t(BADGES[badge].hint)}>
          <Icon name={BADGES[badge].icon} size={size === "sm" ? 12 : 14} /> {t(BADGES[badge].label)}
        </li>
      ))}
    </ul>
  );
}
