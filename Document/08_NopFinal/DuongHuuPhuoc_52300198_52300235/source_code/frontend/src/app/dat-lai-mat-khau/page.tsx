import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { LogoMark } from "@/components/ui/LogoMark";
import { ResetPasswordForm } from "@/features/auth/ResetPasswordForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Đặt lại mật khẩu"),
    robots: { index: false, follow: false },
    // URL chứa token đặt lại mật khẩu: không gửi nó sang trang khác qua Referer.
    referrer: "no-referrer",
  };
}

/** Mở từ link trong email; cùng khung thẻ với đăng nhập/quên mật khẩu (không header/footer). */
export default async function ResetPasswordPage() {
  const t = await getT();
  return (
    <main className="signin-page">
      <div className="signin-card signin-card-start">
        <Link className="logo signin-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <Suspense fallback={<p className="signin-lead">{t("Đang tải…")}</p>}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}
