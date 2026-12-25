import type { Metadata } from "next";

import { RecommendationsPage } from "@/features/recommendations/RecommendationsPage";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Gợi ý cho bạn"),
    robots: { index: false },
  };
}

export default function RecommendationsRoute() {
  return <RecommendationsPage />;
}
