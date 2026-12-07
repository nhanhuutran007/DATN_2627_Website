import type { Metadata } from "next";

import { NotificationCenter } from "@/features/notifications/NotificationCenter";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Thông báo"),
    description: t("Thông báo về xét duyệt chiến dịch, khoản ủng hộ và tiến độ dự án."),
    robots: { index: false, follow: false },
  };
}

export default function NotificationsPage() {
  return <NotificationCenter />;
}
