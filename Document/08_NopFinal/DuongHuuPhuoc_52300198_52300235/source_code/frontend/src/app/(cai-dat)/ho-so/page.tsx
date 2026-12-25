import type { Metadata } from "next";

import { ProfileForm } from "@/features/profile/ProfileForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Cài đặt tài khoản"),
    robots: { index: false, follow: false },
  };
}

export default function ProfilePage() {
  return <ProfileForm />;
}
