"use client";

import Link from "next/link";
import { useState } from "react";

import { FaqManager } from "@/features/campaign-faqs/FaqManager";
import { PublishCampaignPanel } from "@/features/dashboard/PublishCampaignPanel";
import { PostManager } from "@/features/posts/PostManager";
import { ProgressManager } from "@/features/progress/ProgressManager";
import { RewardManager } from "@/features/rewards/RewardManager";
import type { ApiCampaign, ApiCampaignStatus } from "@/lib/api/campaigns";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type Props = {
  /** Dự án cộng tác viên tạo cho tổ chức này (`GET /campaigns/collaborator-campaigns`). */
  campaigns: ApiCampaign[];
  /** Tổ chức đang bị tạm ngưng: không phát hành được. */
  suspended?: boolean;
  onPublished: (campaign: ApiCampaign) => Promise<void> | void;
};

type PanelKind = "publish" | "posts" | "progress" | "rewards" | "faq";

const STATUS: Partial<Record<ApiCampaignStatus, { label: string; tone: string }>> = {
  draft: { label: "Bản nháp", tone: "" },
  needs_info: { label: "Cần bổ sung", tone: "tag-amber" },
  rejected: { label: "Bị từ chối", tone: "tag-red" },
  pending: { label: "Chờ duyệt", tone: "tag-amber" },
  approved: { label: "Đã duyệt · chờ bạn phát hành", tone: "tag-blue" },
  active: { label: "Đang gây quỹ", tone: "tag-green" },
  paused: { label: "Tạm dừng", tone: "tag-red" },
};

const EDITABLE: ApiCampaignStatus[] = ["draft", "needs_info", "rejected"];
const LIVE: ApiCampaignStatus[] = ["active", "paused"];

/**
 * Trong thẻ của từng tổ chức: dự án cộng tác viên tạo cho tổ chức. Người đại diện là người phát hành và chịu
 * trách nhiệm nên sửa được hồ sơ trước khi duyệt, phát hành khi đã duyệt và quản lý khi đang gây quỹ.
 */
export function OrganizationPublishQueue({ campaigns, suspended = false, onPublished }: Props) {
  const t = useT();
  const [panel, setPanel] = useState<{ id: string; kind: PanelKind } | null>(null);

  if (campaigns.length === 0) return null;

  const isOpen = (id: string, kind: PanelKind) => panel?.id === id && panel.kind === kind;
  const toggle = (id: string, kind: PanelKind) => setPanel(isOpen(id, kind) ? null : { id, kind });
  const awaiting = campaigns.filter((campaign) => campaign.status === "approved").length;

  return (
    <div className="collab-campaigns">
      <h3>
        {t("Dự án cộng tác viên tạo")} ({campaigns.length})
        {awaiting > 0 && <> · <span className="tag tag-blue">{t("{n} chờ bạn phát hành", { n: awaiting })}</span></>}
      </h3>
      {suspended && awaiting > 0 && (
        <p className="form-error" role="alert">{t("Tổ chức đang bị tạm ngưng nên chưa phát hành được dự án.")}</p>
      )}
      <ul>
        {campaigns.map((campaign) => {
          const status = STATUS[campaign.status];
          const live = LIVE.includes(campaign.status);
          return (
            <li key={campaign.id}>
              <div className="collab-campaign-head">
                <span>
                  <Link href={`/du-an/${encodeURIComponent(campaign.id)}`} target="_blank">{campaign.title}</Link>
                  {status && <> <span className={`tag ${status.tone}`}>{t(status.label)}</span></>}
                  <br />
                  <small className="hint">
                    {t("Người tạo:")} {campaign.owner?.name ?? "—"} · {t("Mục tiêu")} {formatVnd(Number(campaign.goalAmount) || 0)}
                  </small>
                  {campaign.rejectionReason && ["needs_info", "rejected", "paused"].includes(campaign.status) && (
                    <small className="own-reason"><b>{t("Lý do từ quản trị viên:")}</b> {campaign.rejectionReason}</small>
                  )}
                </span>
                <div className="own-actions">
                  <Link className="button button-ghost button-sm" href={`/du-an/${encodeURIComponent(campaign.id)}`} target="_blank">
                    {live ? t("Xem") : t("Xem trước")}
                  </Link>
                  {EDITABLE.includes(campaign.status) && (
                    <Link className="button button-outline button-sm" href={`/tao-chien-dich?sua=${encodeURIComponent(campaign.id)}`}>
                      {t("Sửa")}
                    </Link>
                  )}
                  {campaign.status === "approved" && (
                    <button
                      className="button button-primary button-sm"
                      type="button"
                      disabled={suspended}
                      aria-expanded={isOpen(campaign.id, "publish")}
                      onClick={() => toggle(campaign.id, "publish")}
                    >
                      {t("Phát hành")}
                    </button>
                  )}
                  {live && (
                    <>
                      <button className="button button-ghost button-sm" type="button" aria-expanded={isOpen(campaign.id, "posts")} onClick={() => toggle(campaign.id, "posts")}>
                        {t("Bài cập nhật")}
                      </button>
                      <button className="button button-ghost button-sm" type="button" aria-expanded={isOpen(campaign.id, "progress")} onClick={() => toggle(campaign.id, "progress")}>
                        {t("Tiến độ")}
                      </button>
                      <button className="button button-ghost button-sm" type="button" aria-expanded={isOpen(campaign.id, "rewards")} onClick={() => toggle(campaign.id, "rewards")}>
                        {t("Mức quà")}
                      </button>
                      <button className="button button-ghost button-sm" type="button" aria-expanded={isOpen(campaign.id, "faq")} onClick={() => toggle(campaign.id, "faq")}>
                        FAQ
                      </button>
                    </>
                  )}
                </div>
              </div>
              {isOpen(campaign.id, "publish") && !suspended && (
                <PublishCampaignPanel
                  campaign={campaign}
                  onCancel={() => setPanel(null)}
                  onPublished={async () => {
                    setPanel(null);
                    await onPublished(campaign);
                  }}
                />
              )}
              {isOpen(campaign.id, "posts") && <PostManager campaignId={campaign.id} />}
              {isOpen(campaign.id, "progress") && <ProgressManager campaignId={campaign.id} />}
              {isOpen(campaign.id, "rewards") && <RewardManager campaignId={campaign.id} closed={false} />}
              {isOpen(campaign.id, "faq") && <FaqManager campaignId={campaign.id} closed={false} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
