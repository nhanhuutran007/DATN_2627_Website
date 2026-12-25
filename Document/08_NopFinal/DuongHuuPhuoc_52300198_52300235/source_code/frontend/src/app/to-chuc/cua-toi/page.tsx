import type { Metadata } from "next";
import { Suspense } from "react";

import { MyOrganizations } from "@/features/organizations/MyOrganizations";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Tổ chức của tôi"),
    robots: { index: false },
  };
}

export default function MyOrganizationsPage() {
  return (
    <Suspense fallback={null}>
      <MyOrganizations />
    </Suspense>
  );
}
