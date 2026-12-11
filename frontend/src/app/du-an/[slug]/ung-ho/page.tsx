import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProgressBar } from "@/components/campaign/ProgressBar";
import { Icon } from "@/components/ui/Icon";
import { LogoMark } from "@/components/ui/LogoMark";
import { DonationPanel } from "@/features/donations/DonationPanel";
import type { SepayReturn } from "@/features/donations/SepayPaymentStatus";
import { apiCampaignToView, fetchCampaign, isPublishedStatus } from "@/lib/api/campaigns";
import { fetchRewardTiers, type RewardTier } from "@/lib/api/rewards";
import { coverFor } from "@/lib/covers";
import { campaignProgress, type Campaign } from "@/lib/data/campaigns";
import { getT } from "@/lib/i18n/server";
import { formatVnd, formatVndCompact, isLiveId } from "@/lib/format";

export const dynamic = "force-dynamic";

type DonatePageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ donation?: string; payment?: string; qua?: string }>;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEPAY_RESULTS: readonly SepayReturn[] = ["success", "error", "cancel"];

/**
 * `?donation=<uuid>&payment=success|error|cancel` do SePay chuyển hướng về, hoặc chỉ
 * `?donation=<uuid>` từ thông báo "mời thanh toán" (result = null: mở trang thanh toán cam kết).
 */
function parseSepayReturn(query: { donation?: string; payment?: string }) {
  if (!query.donation || !UUID_PATTERN.test(query.donation)) return null;
  const result = SEPAY_RESULTS.find((value) => value === query.payment) ?? null;
  return { donationId: query.donation, result };
}

async function loadCampaign(slug: string): Promise<Campaign | undefined> {
  if (!isLiveId(slug)) return undefined;
  try {
    return apiCampaignToView(await fetchCampaign(slug));
  } catch {
    return undefined;
  }
}

async function loadRewardTiers(id: string): Promise<RewardTier[]> {
  try {
    return await fetchRewardTiers(id);
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: DonatePageProps): Promise<Metadata> {
  const { slug } = await params;
  const campaign = await loadCampaign(slug);
  const t = await getT();
  return {
    title: campaign ? t("Ủng hộ {title}", { title: campaign.title }) : t("Ủng hộ dự án"),
    robots: { index: false },
  };
}

/**
 * Trang ủng hộ toàn màn hình (không header/footer — xem ChromeGate), theo trang donate
 * của GoFundMe: một thẻ ở giữa gồm tiến độ + form, bên dưới là khối cam kết minh bạch.
 */
export default async function DonatePage({ params, searchParams }: DonatePageProps) {
  const t = await getT();
  const { slug } = await params;
  const query = await searchParams;
  const sepayReturn = parseSepayReturn(query);
  // "Chọn quà này" ở trang dự án → `?qua=<id mức quà>` chọn sẵn mức đó.
  const initialRewardId = query.qua && UUID_PATTERN.test(query.qua) ? query.qua : undefined;
  const campaign = await loadCampaign(slug);
  if (!campaign) notFound();

  const rewardTiers = await loadRewardTiers(campaign.slug);
  const percent = campaignProgress(campaign);
  const remaining = campaign.target - campaign.raised;
  const accepting = isPublishedStatus(campaign.apiStatus) && campaign.status === "Đang gây quỹ" && !campaign.organizationSuspended;
  const backHref = `/du-an/${encodeURIComponent(campaign.slug)}`;

  const cover = coverFor(campaign);
  const statusLine = campaign.organizationSuspended
    ? t("Tổ chức thụ hưởng đang bị tạm ngưng nên dự án tạm dừng nhận ủng hộ.")
    : !accepting
      ? t("Dự án hiện không nhận ủng hộ ({status}).", { status: t(campaign.status).toLowerCase() })
      : remaining > 0
        ? t("Còn {amount} để đạt mục tiêu", { amount: formatVndCompact(remaining) })
        : t("Đã đạt mục tiêu");

  // Đầu thẻ tóm tắt (cột phải) — như Kickstarter ghi rõ đang ủng hộ dự án nào ngay cạnh nút cam kết.
  const summaryHead = (
    <div className="donate-project">
      <div className="donate-project-head">
        <span className="donate-project-thumb" aria-hidden="true">
          <Image src={cover.src} alt="" fill sizes="64px" unoptimized={!cover.illustrative} />
        </span>
        <div>
          <p className="donate-project-kicker">{t("Bạn đang ủng hộ")}</p>
          <h1>{t(campaign.title)}</h1>
          {campaign.beneficiary && (
            <p className="donate-beneficiary">
              <b>{campaign.beneficiary.name}</b>
              {/* Khiên xanh: tổ chức đã xác minh; khiên bạc: chưa xác minh. Chữ chỉ cho trình đọc màn hình + tooltip. */}
              <span
                className={`donate-shield${campaign.beneficiary.verified ? " is-verified" : ""}`}
                title={campaign.beneficiary.verified ? t("Tổ chức thụ hưởng đã xác minh") : t("Tổ chức thụ hưởng chưa xác minh")}
              >
                <Icon name="shield" size={15} />
                <span className="sr-only">{campaign.beneficiary.verified ? t("Tổ chức thụ hưởng đã xác minh") : t("Tổ chức thụ hưởng chưa xác minh")}</span>
              </span>
            </p>
          )}
        </div>
      </div>
      <div className="donate-progress">
        <ProgressBar value={percent} label={t("Đạt {n}% mục tiêu", { n: percent })} />
        <p className="donate-progress-figures">
          <span><b title={formatVnd(campaign.raised)}>{formatVndCompact(campaign.raised)}</b> / <span title={formatVnd(campaign.target)}>{formatVndCompact(campaign.target)}</span> · {statusLine}</span>
          <b className="num">{percent}%</b>
        </p>
      </div>
    </div>
  );

  return (
    <div className="donate-page">
      <header className="donate-topbar">
        <Link className="donate-back" href={backHref}>
          <Icon name="chevron-left" size={20} /> {t("Dự án")}
        </Link>
        <Link className="logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
          <LogoMark className="logo-mark" />
          <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
        </Link>
        <span aria-hidden="true" />
      </header>

      <main className="donate-main">
        <DonationPanel
          campaignId={campaign.slug}
          campaignTitle={campaign.title}
          enabled={accepting}
          rewardTiers={rewardTiers}
          sepayReturn={sepayReturn}
          endDate={campaign.endDate}
          initialRewardId={initialRewardId}
          creatorIds={[campaign.ownerId, campaign.representativeId].filter((id): id is string => Boolean(id))}
          summaryHead={summaryHead}
        />
      </main>
    </div>
  );
}
