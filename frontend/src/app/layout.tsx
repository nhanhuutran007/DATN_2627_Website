import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";

import { ChromeGate } from "@/components/layout/ChromeGate";
import { RouteTransition } from "@/components/layout/RouteTransition";
import { ScrollReset } from "@/components/layout/ScrollReset";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { DialogProvider } from "@/components/ui/DialogProvider";
import { AiConsentBanner } from "@/features/ai-consent/AiConsentBanner";
import { SessionEndedNotice } from "@/features/auth/SessionEndedNotice";
import { StepUpDialog } from "@/features/auth/StepUpDialog";
import { PrivacyNotice } from "@/features/privacy/PrivacyNotice";
import { FaqChat } from "@/features/support/FaqChat";
import { I18nProvider } from "@/lib/i18n/client";
import { getLocale, getT } from "@/lib/i18n/server";
import { siteUrl } from "@/lib/site";

import "./theme.css";

/** Inter (variable, có dấu tiếng Việt) dùng chung cho nội dung, tiêu đề và số liệu. */
const inter = Inter({
  subsets: ["vietnamese", "latin"],
  variable: "--font-inter",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  const title = t("Góp Mầm – Nền tảng gây quỹ cộng đồng minh bạch");
  const description = t(
    "Góp Mầm là nền tảng gây quỹ cộng đồng cho dự án xã hội và khởi nghiệp: hồ sơ được kiểm duyệt, giao dịch được xác nhận và chi tiêu báo cáo theo từng mốc.",
  );
  return {
    metadataBase: new URL(siteUrl),
    title: { default: title, template: "%s | Góp Mầm" },
    description,
    applicationName: "Góp Mầm",
    keywords: ["gây quỹ cộng đồng", "crowdfunding", "dự án xã hội", "khởi nghiệp", "từ thiện minh bạch"],
    alternates: { canonical: "/" },
    openGraph: {
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
      siteName: "Góp Mầm",
      title,
      description,
      images: [{ url: "/images/cover-mangrove.webp", width: 1280, height: 853, alt: t("Tình nguyện viên trồng cây ngập mặn trên bãi bồi") }],
    },
    robots: { index: true, follow: true },
  };
}

export const viewport: Viewport = {
  themeColor: "#141c33",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const t = await getT();
  return (
    // data-scroll-behavior: Next tạm tắt cuộn mượt (theme.css) khi chuyển trang, tránh trang dừng lệch giữa chừng.
    <html lang={locale} className={inter.variable} data-scroll-behavior="smooth">
      <body>
        <I18nProvider locale={locale}>
        <DialogProvider>
          <ChromeGate>
            <a className="skip-link" href="#noi-dung">{t("Bỏ qua điều hướng")}</a>
            <SiteHeader />
            <AiConsentBanner />
          </ChromeGate>
          <div id="noi-dung">{children}</div>
          <ChromeGate>
            <SiteFooter />
            <FaqChat />
          </ChromeGate>
          <StepUpDialog />
          <SessionEndedNotice />
          <PrivacyNotice />
          <RouteTransition />
          <Suspense fallback={null}>
            <ScrollReset />
          </Suspense>
        </DialogProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
