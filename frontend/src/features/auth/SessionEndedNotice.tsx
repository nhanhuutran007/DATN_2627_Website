"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { SESSION_REVOKED_EVENT } from "@/lib/api";
import { useT } from "@/lib/i18n/client";

/** Báo lý do khi máy chủ thu hồi phiên: mỗi tài khoản chỉ đăng nhập trên một thiết bị tại một thời điểm. */
export function SessionEndedNotice() {
  const t = useT();
  const dialog = useDialog();
  const router = useRouter();

  useEffect(() => {
    const onRevoked = async () => {
      const again = await dialog.confirm({
        title: t("Bạn đã bị đăng xuất"),
        message: t("Tài khoản vừa được đăng nhập ở thiết bị khác, đổi mật khẩu hoặc đăng xuất khỏi mọi thiết bị. Mỗi tài khoản chỉ dùng được trên một thiết bị tại một thời điểm. Nếu không phải bạn, hãy đổi mật khẩu ngay."),
        confirmLabel: t("Đăng nhập lại"),
        cancelLabel: t("Đóng"),
      });
      if (again) router.push("/dang-nhap");
    };
    window.addEventListener(SESSION_REVOKED_EVENT, onRevoked);
    return () => window.removeEventListener(SESSION_REVOKED_EVENT, onRevoked);
  }, [dialog, router, t]);

  return null;
}
