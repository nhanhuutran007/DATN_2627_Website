import type { Metadata } from "next";

import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Quản trị hệ thống") };
}

// Nội dung do AdminDashboard trong layout hiển thị.
export default function AdminPage() {
  return null;
}
