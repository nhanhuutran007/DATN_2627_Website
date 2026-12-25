import Image from "next/image";
import Link from "next/link";

import { Icon } from "@/components/ui/Icon";
import { FollowCampaignButton } from "@/features/follows/FollowCampaignButton";
import { ShareCampaignButton } from "@/features/follows/ShareCampaignButton";
import { ReferralTracker } from "@/features/campaigns/ReferralTracker";
import { coverFor } from "@/lib/covers";
import type { Campaign } from "@/lib/data/campaigns";
import { getT } from "@/lib/i18n/server";

/**
 * Trang "Sắp ra mắt" (như pre-launch page của Kickstarter): dự án đã được duyệt, chủ dự án bật trang này
 * trước khi phát hành. Chỉ có ảnh, giới thiệu ngắn, người tổ chức và nút "Báo tôi khi mở gây quỹ";
 * chưa nhận ủng hộ, chưa có sổ cái hay bình luận.
 */
export async function PrelaunchCampaignView({ campaign }: { campaign: Campaign }) {
  const t = await getT();
  const cover = coverFor(campaign);
  const ownerHref = campaign.ownerId ? `/nguoi-tao/${encodeURIComponent(campaign.ownerId)}` : null;

  return (
    <main className="detail-page prelaunch-page">
      <ReferralTracker campaignId={campaign.slug} />
      <div className="container prelaunch-layout">
        <figure className="detail-cover prelaunch-cover">
          <Image src={cover.src} alt={t(cover.alt)} fill priority sizes="(max-width: 960px) 100vw, 640px" unoptimized={!cover.illustrative} />
          <span className="detail-cover-status">{t("Sắp ra mắt")}</span>
        </figure>

        <section className="prelaunch-body" aria-labelledby="prelaunch-title">
          <p className="prelaunch-eyebrow"><Icon name="rocket" size={15} /> {t("Sắp ra mắt")} · {t(campaign.category)}</p>
          <h1 id="prelaunch-title" className="detail-title" lang="vi">{t(campaign.title)}</h1>
          <p className="prelaunch-summary">{campaign.summary}</p>
          <p className="prelaunch-owner">
            {t("bởi")}{" "}
            {ownerHref ? <Link href={ownerHref}>{campaign.owner}</Link> : <b>{campaign.owner}</b>}
            {campaign.organization && (
              <> · {t("cho {name}", { name: campaign.organization.name })}</>
            )}
            <span className="prelaunch-location"><Icon name="location" size={14} /> {campaign.location}</span>
          </p>

          <div className="prelaunch-card">
            <p className="prelaunch-lead">
              {t("Dự án đã được Góp Mầm duyệt và sẽ sớm mở gây quỹ. Đăng ký để là người đầu tiên biết khi dự án mở.")}
            </p>
            <FollowCampaignButton campaignId={campaign.slug} prelaunch />
            <ShareCampaignButton campaignId={campaign.slug} title={campaign.title} className="button button-outline button-block" />
          </div>
        </section>
      </div>
    </main>
  );
}
