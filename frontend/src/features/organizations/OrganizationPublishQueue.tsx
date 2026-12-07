"use client";

import Link from "next/link";
import { useState } from "react";

import { PublishCampaignPanel } from "@/features/dashboard/PublishCampaignPanel";
import type { ApiCampaign } from "@/lib/api/campaigns";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type Props = {
  /** Dự án đã duyệt của tổ chức này, do cộng tác viên tạo (`GET /campaigns/awaiting-publish`). */
  campaigns: ApiCampaign[];
  onPublished: (campaign: ApiCampaign) => Promise<void> | void;
};

/**
 * Trong thẻ của từng tổ chức: dự án cộng tác viên tạo đã được admin duyệt, chờ người đại diện xem lại
 * và phát hành (cộng tác viên không tự phát hành dự án mang danh tổ chức).
 */
export function OrganizationPublishQueue({ campaigns, onPublished }: Props) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);

  if (campaigns.length === 0) return null;

  return (
    <div className="collab-campaigns">
      <h3>{t("Dự án chờ bạn phát hành")} ({campaigns.length})</h3>
      <p className="hint">{t("Cộng tác viên tạo các dự án này cho tổ chức và đã được duyệt. Chỉ bạn, người đại diện, mới phát hành được.")}</p>
      <ul>
        {campaigns.map((campaign) => (
          <li key={campaign.id}>
            <div className="collab-campaign-head">
              <span>
                <Link href={`/du-an/${encodeURIComponent(campaign.id)}`} target="_blank">{campaign.title}</Link>
                <br />
                <small className="hint">
                  {t("Người tạo:")} {campaign.owner?.name ?? "—"} · {t("Mục tiêu")} {formatVnd(Number(campaign.goalAmount) || 0)}
                </small>
              </span>
              <div className="own-actions">
                <Link className="button button-ghost button-sm" href={`/du-an/${encodeURIComponent(campaign.id)}`} target="_blank">
                  {t("Xem trước")}
                </Link>
                <button
                  className="button button-primary button-sm"
                  type="button"
                  aria-expanded={openId === campaign.id}
                  onClick={() => setOpenId((current) => (current === campaign.id ? null : campaign.id))}
                >
                  {t("Phát hành")}
                </button>
              </div>
            </div>
            {openId === campaign.id && (
              <PublishCampaignPanel
                campaign={campaign}
                onCancel={() => setOpenId(null)}
                onPublished={async () => {
                  setOpenId(null);
                  await onPublished(campaign);
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
