import type { Metadata } from "next";
import Link from "next/link";

import { LogoMark } from "@/components/ui/LogoMark";
import { ChangePasswordForm } from "@/features/auth/ChangePasswordForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Đổi mật khẩu"),
    robots: { index: false, follow: false },
  };
}

/** Cùng khung thẻ toàn màn hình với đăng nhập/quên mật khẩu (không header/footer — xem ChromeGate). */
export default async function ChangePasswordPage() {
  const t = await getT();
  return (
    <main className="signin-page">
      <div className="signin-card signin-card-start">
        <Link className="logo signin-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <ChangePasswordForm />
      </div>
    </main>
  );
}
