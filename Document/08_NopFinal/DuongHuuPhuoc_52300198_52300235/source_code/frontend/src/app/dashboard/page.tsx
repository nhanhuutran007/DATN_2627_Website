import type { Metadata } from "next";

import { AccountDashboard } from "@/features/dashboard/AccountDashboard";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Trang của tôi"),
    robots: { index: false },
  };
}

export default function DashboardPage() {
  return <AccountDashboard />;
}
