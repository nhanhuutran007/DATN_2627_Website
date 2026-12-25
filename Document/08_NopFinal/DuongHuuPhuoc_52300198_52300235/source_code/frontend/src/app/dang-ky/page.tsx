import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { LogoMark } from "@/components/ui/LogoMark";
import { LoginForm } from "@/features/auth/LoginForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Đăng ký tài khoản"),
    description: t("Tạo tài khoản Góp Mầm để ủng hộ các dự án cộng đồng hoặc gây quỹ cho dự án của bạn."),
    alternates: { canonical: "/dang-ky" },
  };
}

/** Đăng ký dùng chung thẻ với trang đăng nhập, mở thẳng bước "Tạo tài khoản". */
export default async function RegisterPage() {
  const t = await getT();
  return (
    <main className="signin-page">
      <div className="signin-card">
        <Link className="logo signin-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <Suspense fallback={<p className="signin-lead">{t("Đang tải…")}</p>}>
          <LoginForm mode="register" />
        </Suspense>
      </div>
    </main>
  );
}
