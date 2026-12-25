import type { Metadata } from "next";

import { ReceiptView } from "@/features/finance/ReceiptView";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Biên nhận ủng hộ"),
    robots: { index: false, follow: false },
  };
}

type ReceiptPageProps = { params: Promise<{ id: string }> };

export default async function ReceiptPage({ params }: ReceiptPageProps) {
  const { id } = await params;
  return <ReceiptView donationId={id} />;
}
