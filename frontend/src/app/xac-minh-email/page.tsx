import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthShell } from "@/features/auth/AuthShell";
import { VerifyEmailView } from "@/features/auth/VerifyEmailView";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Xác minh email"),
    robots: { index: false, follow: false },
    // URL chứa token xác minh: không gửi nó sang trang khác qua Referer.
    referrer: "no-referrer",
  };
}

export default async function VerifyEmailPage() {
  const t = await getT();
  return (
    <AuthShell
      title={t("Xác minh email")}
      lead={t("Xác nhận địa chỉ email giúp bảo vệ tài khoản và tăng độ tin cậy cho dự án của bạn.")}
      image={{ src: "/images/cover-mangrove.webp", alt: "" }}
    >
      <Suspense fallback={<p className="hint">{t("Đang tải…")}</p>}>
        <VerifyEmailView />
      </Suspense>
    </AuthShell>
  );
}
