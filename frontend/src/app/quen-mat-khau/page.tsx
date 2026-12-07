import type { Metadata } from "next";
import Link from "next/link";

import { LogoMark } from "@/components/ui/LogoMark";
import { ForgotPasswordForm } from "@/features/auth/ForgotPasswordForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Quên mật khẩu"),
    description: t("Nhận liên kết đặt lại mật khẩu tài khoản Góp Mầm qua email."),
    alternates: { canonical: "/quen-mat-khau" },
    robots: { index: false },
  };
}

/** Cùng khung toàn màn hình với trang đăng nhập (không header/footer — xem ChromeGate). */
export default async function ForgotPasswordPage() {
  const t = await getT();
  return (
    <main className="signin-page">
      <div className="signin-card signin-card-start">
        <Link className="logo signin-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
