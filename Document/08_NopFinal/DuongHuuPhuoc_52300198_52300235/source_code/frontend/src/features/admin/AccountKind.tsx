"use client";

import { VerifiedTick } from "@/components/ui/VerifiedTick";
import { accountKindLabel } from "@/features/admin/labels";
import type { AdminUser } from "@/lib/api/admin";
import { useT } from "@/lib/i18n/client";

/** Loại tài khoản ở trang admin: "Thành viên" kèm tick xanh khi đã xác minh người tạo dự án. */
export function AccountKind({ user, className }: { user: Pick<AdminUser, "role" | "creatorVerifiedAt">; className?: string }) {
  const t = useT();
  return (
    <span className={className ? `account-kind ${className}` : "account-kind"}>
      {t(accountKindLabel(user))}
      {user.role !== "admin" && user.creatorVerifiedAt && <VerifiedTick label={t("Đã xác minh là tài khoản tạo dự án")} />}
    </span>
  );
}
