import type { Metadata } from "next";

import { OrganizationRegister } from "@/features/organizations/OrganizationRegister";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Đăng ký tổ chức"),
    robots: { index: false },
  };
}

export default function OrganizationRegisterPage() {
  return <OrganizationRegister />;
}
