"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Icon } from "@/components/ui/Icon";
import { useAuthUser, useIsAdmin } from "@/lib/auth";
import { OrganizationForm } from "./OrganizationForm";
import { useT } from "@/lib/i18n/client";

/** Trang gửi hồ sơ đăng ký tổ chức (người đại diện). */
export function OrganizationRegister() {
  const t = useT();
  const user = useAuthUser();
  const isAdmin = useIsAdmin();
  const router = useRouter();

  // Trước đây tài khoản quản trị bị đưa thẳng về /admin không lời giải thích (TC_ORG_006): nói rõ lý do.
  if (isAdmin) {
    return (
      <main className="container gate">
        <span className="gate-icon"><Icon name="shield" size={28} /></span>
        <h1>{t("Tài khoản quản trị không đăng ký tổ chức")}</h1>
        <p>
          {t("Tài khoản quản trị chỉ dùng để xét duyệt, nên không gửi hồ sơ tổ chức và không tự xét tổ chức mình đại diện. Hãy dùng một tài khoản người dùng thường để đăng ký.")}
        </p>
        <div className="gate-actions">
          <Link className="button button-primary" href="/admin/to-chuc">{t("Về mục Xác minh tổ chức")}</Link>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="container gate">
        <span className="gate-icon"><Icon name="shield" size={28} /></span>
        <h1>{t("Đăng nhập để đăng ký tổ chức")}</h1>
        <p>{t("Người đại diện của tổ chức đăng nhập (hoặc tạo tài khoản) rồi gửi hồ sơ để quản trị viên xác minh.")}</p>
        <div className="gate-actions">
          <Link className="button button-primary" href="/dang-nhap?next=/to-chuc/dang-ky">{t("Đăng nhập")}</Link>
          <Link className="button button-outline" href="/dang-ky">{t("Tạo tài khoản")}</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="org-page">
      <div className="org-page-inner">
        <Link className="org-back" href="/danh-cho-to-chuc"><Icon name="chevron-left" size={16} /> {t("Dành cho tổ chức")}</Link>
        <h1>{t("Đăng ký tổ chức")}</h1>
        <p className="org-lead">
          {t("Gửi hồ sơ để quản trị viên xác minh. Sau khi được xác minh, tổ chức có trang công khai và mọi người có thể mở chiến dịch gây quỹ cho tổ chức của bạn.")}
        </p>
        <OrganizationForm representativeName={user.name} onSaved={() => router.push("/to-chuc/cua-toi?da-gui=1")} />
      </div>
    </main>
  );
}
