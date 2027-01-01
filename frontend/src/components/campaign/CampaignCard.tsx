"use client";

import Link from "next/link";

import { ProgressBar } from "@/components/campaign/ProgressBar";
import { FadeInImage } from "@/components/ui/FadeInImage";
import { Icon } from "@/components/ui/Icon";
import { campaignProgress, campaignTimeLabel, type Campaign } from "@/lib/data/campaigns";
import { coverFor } from "@/lib/covers";
import { useT } from "@/lib/i18n/client";

type CampaignCardProps = {
  campaign: Campaign;
  /** Hiện lý do gợi ý từ AI (chỉ khi có). */
  showAiReason?: boolean;
  /** Gọi khi người dùng bấm mở dự án (vd. ghi hành vi "search" ở trang tìm kiếm). */
  onOpen?: () => void;
};

/**
 * Thẻ dự án tối giản: ảnh, tên, người tổ chức, thanh tiến độ, thời gian còn lại và % đã đạt (kiểu Kickstarter).
 * Chi tiết (lĩnh vực, địa điểm, mục tiêu, hạn…) để ở trang dự án.
 */
export function CampaignCard({ campaign, showAiReason = false, onOpen }: CampaignCardProps) {
  const t = useT();
  const progress = campaignProgress(campaign);
  const cover = coverFor(campaign);
  const open = campaign.status === "Đang gây quỹ";
  const href = `/du-an/${campaign.slug}`;

  return (
    <article className="c-card">
      <Link className="c-card-media" href={href} tabIndex={-1} aria-hidden="true" onClick={onOpen}>
        <FadeInImage src={cover.src} alt="" fill sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 380px" unoptimized={!cover.illustrative} />
        {!open && <span className="c-card-status">{t(campaign.status)}</span>}
        {campaign.featured && (
          <span className="c-card-pick" title={t("Dự án được đội ngũ Góp Mầm chọn giới thiệu")}>
            <Icon name="sparkles" size={12} /> {t("Góp Mầm chọn")}
          </span>
        )}
      </Link>
      <div className="c-card-body">
        <h3 className="c-card-title"><Link href={href} onClick={onOpen}>{t(campaign.title)}</Link></h3>
        <p className="c-card-by">
          {campaign.organization ? (
            <><Icon name="shield" size={13} /> {t("cho {name}", { name: campaign.organization.name })}</>
          ) : (
            <>{t("bởi {name}", { name: campaign.owner })}</>
          )}
        </p>
        {showAiReason && campaign.aiReason && (
          <p className="c-card-reason">
            <Icon name="sparkles" size={14} />
            <span>
              {campaign.aiMatchPercent != null && (
                <b title={t("Điểm gợi ý của dự án này so với điểm tối đa")}>
                  {t("Phù hợp với bạn {n}%", { n: campaign.aiMatchPercent })}
                </b>
              )}
              {campaign.aiReason}
            </span>
          </p>
        )}
        {campaign.prelaunch ? (
          <p className="c-card-stats">
            <span className="c-card-time"><Icon name="rocket" size={14} /> {t("Sắp ra mắt")}</span>
            <span className="c-card-pct">{t("Nhận tin khi mở")}</span>
          </p>
        ) : (
        <>
        <ProgressBar value={progress} label={t("Đạt {n}% mục tiêu", { n: progress })} />
        {/* Như thẻ Kickstarter: thời gian bên trái, % đã đạt bên phải (có thể vượt 100%). */}
        <p className="c-card-stats">
          <span className="c-card-time" title={campaign.endDate ? t("Kết thúc {date}", { date: campaign.endDate }) : undefined}>
            <Icon name="clock" size={14} /> {campaignTimeLabel(campaign, t)}
          </span>
          <span className={`c-card-pct${progress >= 100 ? " is-funded" : ""}`}>
            <b>{progress.toLocaleString("vi-VN")}%</b> {t("đã đạt")}
          </span>
        </p>
        </>
        )}
      </div>
    </article>
  );
}
