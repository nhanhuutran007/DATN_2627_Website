"use client";

import { useEffect } from "react";

import { captureReferral } from "@/lib/referral";

/** Ghi nguồn đưa người xem tới dự án (lần đầu trong phiên) để gửi kèm khi ủng hộ. Không hiển thị gì. */
export function ReferralTracker({ campaignId }: { campaignId: string }) {
  useEffect(() => captureReferral(campaignId), [campaignId]);
  return null;
}
