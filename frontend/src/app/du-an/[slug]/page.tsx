import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { jsonLdString } from "@/lib/json-ld";
import { CampaignCard } from "@/components/campaign/CampaignCard";
import { CollapsibleStory } from "@/components/campaign/CollapsibleStory";
import { ProgressBar } from "@/components/campaign/ProgressBar";
import { Icon } from "@/components/ui/Icon";
import { CampaignComments } from "@/features/comments/CampaignComments";
import { DonateLink } from "@/features/donations/DonateLink";
import { DonorHighlights } from "@/features/donations/DonorHighlights";
import { WordsOfSupport } from "@/features/donations/WordsOfSupport";
import { FollowCampaignButton } from "@/features/follows/FollowCampaignButton";
import { MilestoneRevisions } from "@/features/progress/MilestoneRevisions";
import { RewardCard } from "@/features/rewards/RewardCard";
import { CampaignPosts } from "@/features/posts/CampaignPosts";
import { ProgressTimeline } from "@/features/progress/ProgressTimeline";
import { TransparencyScoreCard } from "@/features/progress/TransparencyScoreCard";
import { ContactOrganizerButton } from "@/features/campaigns/ContactOrganizerButton";
import { CoverVideo } from "@/components/campaign/CoverVideo";
import { DetailTabPanel, DetailTabsProvider } from "@/features/campaigns/DetailTabs";
import { DetailToc, type DetailTocItem } from "@/features/campaigns/DetailToc";
import { RelatedCarousel } from "@/features/campaigns/RelatedCarousel";
import { UnpublishedCampaignPreview } from "@/features/campaigns/UnpublishedCampaignPreview";
import { PrelaunchCampaignView } from "@/features/campaigns/PrelaunchCampaignView";
import { ReferralTracker } from "@/features/campaigns/ReferralTracker";
import { CreatorBadges } from "@/components/campaign/CreatorBadges";
import { fetchCreatorProfile, type CreatorProfile } from "@/lib/api/creators";
import { splitRisks } from "@/lib/story-sections";
import { ShareCampaignButton } from "@/features/follows/ShareCampaignButton";
import { ShareSpread } from "@/features/follows/ShareSpread";
import { CampaignViewTracker } from "@/features/campaign-stats/CampaignViewTracker";
import { ReportCampaignButton } from "@/features/moderation/ReportCampaignButton";
import { OrganizationLogo } from "@/features/organizations/OrganizationLogo";
import {
  apiCampaignToView,
  fetchCampaign,
  fetchCampaigns,
  isPublishedStatus,
  spreadCategoryImages,
} from "@/lib/api/campaigns";
import {
  fetchCampaignProgress,
  MILESTONE_STATE_LABEL,
  MILESTONE_STATE_TONE,
  TRANSPARENCY_GRADE_LABEL,
  TRANSPARENCY_LABEL,
  type CampaignProgress,
} from "@/lib/api/progress";
import { fetchCampaignFaqs, type CampaignFaq } from "@/lib/api/campaign-faqs";
import { fetchComments } from "@/lib/api/comments";
import { fetchSupportMessages } from "@/lib/api/donations";
import { fetchCampaignPosts } from "@/lib/api/posts";
import { fetchRewardTiers, isRewardAvailable, type RewardTier } from "@/lib/api/rewards";
import { coverFor } from "@/lib/covers";
import { campaignProgress, campaigns as mockCampaigns, findCampaign, type Campaign } from "@/lib/data/campaigns";
import { formatVnd, formatVndCompact, isLiveId } from "@/lib/format";
import { sanitizeRichText } from "@/lib/rich-text.server";
import { timeAgo } from "@/lib/time";
import { getLocale, getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Số dự án liên quan trong băng chuyền "Có thể bạn cũng quan tâm". */
const RELATED_LIMIT = 12;

type CampaignDetailPageProps = {
  params: Promise<{ slug: string }>;
};

type Loaded = { campaign: Campaign; live: boolean };

async function loadCampaign(slug: string): Promise<Loaded | undefined> {
  if (isLiveId(slug)) {
    try {
      return { campaign: apiCampaignToView(await fetchCampaign(slug)), live: true };
    } catch {
      return undefined;
    }
  }
  const sample = findCampaign(slug);
  return sample ? { campaign: sample, live: false } : undefined;
}

async function loadProgress(id: string): Promise<CampaignProgress | null> {
  try {
    return await fetchCampaignProgress(id);
  } catch {
    return null;
  }
}

async function loadRewardTiers(id: string): Promise<RewardTier[]> {
  try {
    return await fetchRewardTiers(id);
  } catch {
    return [];
  }
}

async function loadCampaignFaqs(id: string): Promise<CampaignFaq[]> {
  try {
    return await fetchCampaignFaqs(id);
  } catch {
    return [];
  }
}

/** Huy hiệu + link hồ sơ người tạo; lỗi hoặc 404 thì chỉ hiện tên như trước. */
async function loadCreator(ownerId: string | undefined): Promise<CreatorProfile | null> {
  if (!ownerId) return null;
  try {
    return await fetchCreatorProfile(ownerId);
  } catch {
    return null;
  }
}

type TabCounts = { posts?: number; support?: number; comments?: number };

/** Số mục hiện trên đầu các tab (như Kickstarter: Updates ⁵ · Comments ¹²); lỗi thì không hiện số. */
async function loadTabCounts(id: string): Promise<TabCounts> {
  const total = (request: Promise<{ total: number }>) => request.then((page) => page.total).catch(() => undefined);
  const [posts, support, comments] = await Promise.all([
    total(fetchCampaignPosts(id, 0, 1)),
    total(fetchSupportMessages(id, 0, 1)),
    total(fetchComments(id, 0, 1)),
  ]);
  return { posts, support, comments };
}

/** Dự án liên quan: cùng lĩnh vực trước, sau đó các dự án nổi bật khác. */
async function loadRelated(current: Campaign, live: boolean): Promise<Campaign[]> {
  if (!live) return mockCampaigns.filter((item) => item.slug !== current.slug).slice(0, RELATED_LIMIT);
  try {
    const response = await fetchCampaigns({ limit: 30, sort: "popular" });
    const others = response.items.map(apiCampaignToView).filter((item) => item.slug !== current.slug);
    const same = others.filter((item) => item.category === current.category);
    const rest = others.filter((item) => item.category !== current.category);
    return [...same, ...rest].slice(0, RELATED_LIMIT);
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: CampaignDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadCampaign(slug);
  if (!loaded) return { title: (await getT())("Không tìm thấy dự án"), robots: { index: false } };
  const { campaign, live } = loaded;
  const cover = coverFor(campaign);
  return {
    title: campaign.title,
    description: campaign.summary,
    alternates: { canonical: `/du-an/${campaign.slug}` },
    robots: live ? undefined : { index: false },
    openGraph: {
      type: "article",
      title: campaign.title,
      description: campaign.summary,
      images: [{ url: cover.src, alt: cover.alt }],
    },
  };
}

export default async function CampaignDetailPage({ params }: CampaignDetailPageProps) {
  const t = await getT();
  const locale = await getLocale();
  const { slug } = await params;
  const loaded = await loadCampaign(slug);
  // Hồ sơ chưa phát hành: API chỉ trả cho chủ dự án/admin, bản xem trước tải lại ở trình duyệt kèm token.
  if (!loaded && isLiveId(slug)) return <UnpublishedCampaignPreview id={slug} />;
  if (!loaded) notFound();

  const { campaign, live } = loaded;
  // Trang "Sắp ra mắt": đã duyệt, chủ dự án bật để mọi người đăng ký nhận tin trước khi phát hành.
  if (live && campaign.prelaunch) return <PrelaunchCampaignView campaign={campaign} />;
  const publishedStatus = live && isPublishedStatus(campaign.apiStatus);
  const [progress, related, rewardTiers, faqs, counts, creator] = await Promise.all([
    live ? loadProgress(campaign.slug) : Promise.resolve(null),
    loadRelated(campaign, live),
    publishedStatus ? loadRewardTiers(campaign.slug) : Promise.resolve([] as RewardTier[]),
    publishedStatus ? loadCampaignFaqs(campaign.slug) : Promise.resolve([] as CampaignFaq[]),
    publishedStatus ? loadTabCounts(campaign.slug) : Promise.resolve({} as TabCounts),
    publishedStatus ? loadCreator(campaign.ownerId) : Promise.resolve(null),
  ]);
  const creatorHref = creator ? `/nguoi-tao/${encodeURIComponent(creator.id)}` : null;
  // Mục rủi ro hiện riêng (như "Risks and challenges" của Kickstarter), không nằm trong câu chuyện thu gọn.
  const storySections = campaign.storyHtml ? splitRisks(campaign.storyHtml) : null;
  const percent = campaignProgress(campaign);
  // Tổ chức thụ hưởng bị tạm ngưng: máy chủ không nhận khoản mới nên ẩn nút ủng hộ.
  const open = campaign.status === "Đang gây quỹ" && !campaign.organizationSuspended;
  const statusLabel = campaign.organizationSuspended && campaign.status === "Đang gây quỹ" ? "Tạm dừng nhận ủng hộ" : campaign.status;
  // Hồ sơ chưa công khai: các API theo dõi/lượt xem/sổ cái/bình luận/báo cáo trả 404.
  const published = publishedStatus;
  const plannedBudget = campaign.milestones.reduce((sum, milestone) => sum + milestone.budget, 0);
  const totalMilestones = progress?.totalMilestones ?? campaign.milestones.length;
  const budget = progress?.totalBudget ?? plannedBudget;
  const cover = coverFor(campaign);
  const donateHref = `/du-an/${encodeURIComponent(campaign.slug)}/ung-ho`;
  const ownerInitial = campaign.owner.charAt(0).toUpperCase();
  const stateById = new Map((progress?.milestoneStates ?? []).map((item) => [item.id, item.state]));
  const transparencyScore = progress?.transparencyScore;
  // Tất cả hoặc không: dự án chưa kết thúc hoặc không đạt mục tiêu thì chưa thu tiền, nên không có khoản chi.
  const spendingNote = !progress || progress.canReportExpense
    ? t("Mỗi khoản chi kèm ảnh chứng từ; tổng chi không vượt số tiền đã được xác nhận.")
    : ["failed", "cancelled", "ended"].includes(campaign.apiStatus ?? "")
      ? t("Dự án không thu tiền của người ủng hộ nên không có khoản chi.")
      : t("Dự án chưa kết thúc gây quỹ nên chưa có khoản chi. Người ủng hộ chỉ trả tiền khi dự án đạt mục tiêu; sau đó mỗi khoản chi được đăng kèm ảnh chứng từ.");

  // Thanh tab ngang dưới tiêu đề (như Kickstarter): mỗi tab một nội dung riêng, chỉ các mục thực sự hiển thị.
  const tocItems: DetailTocItem[] = [
    { id: "cau-chuyen", label: t("Câu chuyện") },
    { id: "cap-nhat", label: t("Cập nhật"), count: counts.posts },
    { id: "nhat-ky", label: t("Chi tiêu") },
    ...(published ? [{ id: "chia-se", label: t("Chia sẻ") }] : []),
    { id: "nguoi-to-chuc", label: t("Người tổ chức") },
    ...(published ? [{ id: "loi-dong-vien", label: t("Lời động viên"), count: counts.support }] : []),
    { id: "ke-hoach-ngan-sach", label: t("Ngân sách") },
    { id: "hoi-dap", label: t("Bình luận"), count: counts.comments },
    { id: "cau-hoi-thuong-gap", label: t("Hỏi đáp"), count: faqs.length },
  ];
  const tabIds = tocItems.map((item) => item.id);

  const crumbs = [{ href: "/", label: t("Trang chủ") }, { href: "/du-an", label: t("Dự án") }, { label: t(campaign.category) }];
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.label,
      ...(crumb.href ? { item: crumb.href } : {}),
    })),
  };

  return (
    <main className="detail-page">
      <div className="container detail-head">
        <nav className="detail-crumbs" aria-label={t("Vị trí trang")}>
          {crumbs.map((crumb, index) => (
            <span key={crumb.label}>
              {crumb.href ? <Link href={crumb.href}>{t(crumb.label)}</Link> : <span aria-current="page">{t(crumb.label)}</span>}
              {index < crumbs.length - 1 && <span aria-hidden="true"> / </span>}
            </span>
          ))}
        </nav>
        {campaign.featured && (
          <p className="pick-badge" title={t("Dự án được đội ngũ Góp Mầm chọn giới thiệu")}>
            <Icon name="sparkles" size={14} /> {t("Góp Mầm chọn")}
          </p>
        )}
        <h1 className="detail-title" lang="vi">{t(campaign.title)}</h1>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd) }} />
      </div>

      <div className="container detail-hero">
        {published && <CampaignViewTracker campaignId={campaign.slug} />}
        {published && <ReferralTracker campaignId={campaign.slug} />}
        {!live && <p className="notice-sample">{t("Dữ liệu mẫu — không phải chiến dịch thật trên hệ thống.")}</p>}
        {campaign.apiStatus === "cancelled" && (
          <div className="detail-cancelled" role="status">
            {campaign.suspended
              ? <><b>{t("Dự án đã bị Góp Mầm đình chỉ")}</b> {t("do vi phạm quy định gây quỹ. Các khoản cam kết đã được hủy, khoản đã thanh toán được hoàn cho người ủng hộ.")}</>
              : <><b>{t("Dự án đã bị chủ dự án hủy")}</b> {t("và không còn nhận ủng hộ. Các khoản cam kết đã được hủy, người ủng hộ không bị trừ tiền.")}</>}
            {campaign.cancelReason && <span className="detail-cancelled-reason">{t("Lý do: {reason}", { reason: campaign.cancelReason })}</span>}
          </div>
        )}
        {live && !published && campaign.apiStatus !== "cancelled" && (
          <p className="notice-sample" role="status">
            {t("Hồ sơ chưa công khai ({status}): chưa hiển thị trong danh sách dự án, chưa nhận ủng hộ, theo dõi hay bình luận.", { status: t(campaign.status).toLowerCase() })}
          </p>
        )}

        <div className="detail-hero-media">
          <figure className="detail-cover">
            <Image src={cover.src} alt={t(cover.alt)} fill priority sizes="(max-width: 960px) 100vw, 720px" unoptimized={!cover.illustrative} />
            {!open && <span className="detail-cover-status">{t(statusLabel)}</span>}
            {cover.illustrative && !campaign.videoUrl && <figcaption>{t("Ảnh minh họa theo lĩnh vực")}</figcaption>}
            {campaign.videoUrl && <CoverVideo url={campaign.videoUrl} title={campaign.title} />}
          </figure>

          <a className="detail-organizer" href="#nguoi-to-chuc">
            <span className="organizer-avatar" aria-hidden="true">{ownerInitial}</span>
            <span>
              <b>{campaign.owner}</b>{" "}
              {campaign.organization ? <>{t("đang gây quỹ cho")} <b>{campaign.organization.name}</b></> : t("đang tổ chức gây quỹ")}
            </span>
          </a>

          {/* Như huy hiệu "Donation protected" của GoFundMe: nhãn ngắn, bấm mới xem giải thích (popover gốc của trình duyệt). */}
          <div className="detail-protected">
            <button className="protected-badge" type="button" popoverTarget="ung-ho-duoc-bao-ve">
              <Icon name="shield" size={16} />
              {published ? t("Ủng hộ được bảo vệ") : t("Chỉ thu tiền khi đạt mục tiêu")}
              <span className="protected-info" aria-hidden="true">i</span>
            </button>
            <div className="protected-pop" id="ung-ho-duoc-bao-ve" popover="auto">
              <ul>
                {published && <li>{t("Hồ sơ dự án đã được Góp Mầm kiểm duyệt trước khi công khai.")}</li>}
                <li>{t("Số tiền hiển thị là tổng cam kết. Tiền chỉ được thu khi dự án kết thúc và đạt mục tiêu.")}</li>
              </ul>
            </div>
          </div>

          {campaign.organization && (
            <Link className="detail-beneficiary" href={`/to-chuc/${encodeURIComponent(campaign.organization.slug)}`}>
              <OrganizationLogo organization={campaign.organization} size="sm" />
              <span>
                <span>{t("Bạn có thể tạo nên khác biệt bằng cách ủng hộ")} <b>{campaign.organization.name}</b> {t("qua chiến dịch này.")}</span>
                <small><Icon name="shield" size={13} /> {t("Tổ chức đã xác minh · Xem trang tổ chức")}</small>
              </span>
            </Link>
          )}
        </div>

        <aside className="detail-hero-side" id="the-gay-quy">
          <section className="panel fund-card" aria-label={t("Tiến độ gây quỹ")}>
            {/* Thanh tiến độ, số tiền, rồi lượt ủng hộ + ngày còn lại nằm cùng một hàng. */}
            <div className="fund-stats">
              <ProgressBar value={percent} label={t("Đạt {n}% mục tiêu", { n: percent })} />
              <div className="fund-stat">
                <p className="fund-amount" title={formatVnd(campaign.raised)}>{formatVndCompact(campaign.raised)}</p>
                <p className="fund-target">
                  {t("đã cam kết trên mục tiêu")} <abbr title={formatVnd(campaign.target)}>{formatVndCompact(campaign.target)}</abbr>
                  <span className="fund-percent num">{percent}%</span>
                </p>
              </div>
              <div className="fund-stat-row">
                <div className="fund-stat">
                  <p className="fund-stat-value num">{campaign.backers.toLocaleString("vi-VN")}</p>
                  <p className="fund-stat-label">{t("lượt ủng hộ")}</p>
                </div>
                <div className="fund-stat">
                  {open ? (
                    <>
                      <p className="fund-stat-value num">{campaign.daysLeft.toLocaleString("vi-VN")}</p>
                      <p className="fund-stat-label">{t("ngày còn lại")}</p>
                    </>
                  ) : (
                    <>
                      <p className="fund-stat-value">{t(statusLabel)}</p>
                      <p className="fund-stat-label">{t("trạng thái gây quỹ")}</p>
                    </>
                  )}
                </div>
              </div>
              {open && percent >= 100 && (
                <p className="fund-overfunded" role="status">
                  <Icon name="check" size={16} />{" "}
                  {campaign.endDate
                    ? t("Đã đạt mục tiêu! Dự án vẫn tiếp tục nhận ủng hộ đến hết ngày {date} — mọi khoản thêm giúp dự án làm được nhiều hơn.", { date: campaign.endDate })
                    : t("Đã đạt mục tiêu! Dự án vẫn tiếp tục nhận ủng hộ đến hết thời hạn gây quỹ — mọi khoản thêm giúp dự án làm được nhiều hơn.")}
                </p>
              )}
            </div>
            {campaign.organizationSuspended && published && (
              <p className="hint" role="status">{t("Tổ chức thụ hưởng đang bị tạm ngưng nên dự án tạm dừng nhận ủng hộ.")}</p>
            )}
            {open && published && (
              <div className="fund-actions">
                <DonateLink className="button button-primary button-block button-lg" href={donateHref}>{t("Ủng hộ ngay")}</DonateLink>
                <ShareCampaignButton
                  campaignId={campaign.slug}
                  title={campaign.title}
                  className="button button-dark button-block button-lg"
                />
              </div>
            )}
            {transparencyScore?.status === "rated" && (
              <a className={`fund-transparency fund-transparency-${transparencyScore.grade}`} href="#minh-bach">
                <Icon name="shield" size={16} />
                <span>{t("Điểm minh bạch")} <b>{transparencyScore.score}/100</b></span>
                <small>{t(TRANSPARENCY_GRADE_LABEL[transparencyScore.grade])}</small>
              </a>
            )}
            {/* key theo số lượt ủng hộ: tải lại khi trang làm mới sau một khoản ủng hộ mới. */}
            {published && <DonorHighlights key={campaign.backers} campaignId={campaign.slug} />}
          </section>
        </aside>
      </div>

      <DetailTabsProvider tabIds={tabIds}>
      <DetailToc
        items={tocItems}
        action={open && published ? <DonateLink className="button button-primary button-sm" href={donateHref}><Icon name="heart" size={15} /> {t("Ủng hộ")}</DonateLink> : null}
      />

      <div className={`container detail-layout${rewardTiers.length > 0 ? "" : " detail-layout-single"}`} data-detail-tabs-start>
        <div className="detail-main">
          <DetailTabPanel id="cau-chuyen">
          <section className="detail-story-block" id="cau-chuyen" aria-labelledby="gioi-thieu-du-an">
            <h2 id="gioi-thieu-du-an" className="sr-only">{t("Câu chuyện dự án")}</h2>
            {locale !== "vi" && (
              <p className="original-language" lang="en">
                <Icon name="globe" size={15} /> {t("Nội dung dự án do người tổ chức viết bằng tiếng Việt và được giữ nguyên bản gốc.")}
              </p>
            )}
            <CollapsibleStory>
              {storySections ? (
                <div className="detail-story rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(storySections.story) }} />
              ) : (
                <div className="detail-story">
                  {campaign.story.map((paragraph, index) => (
                    <p className={index === 0 ? "detail-lead" : undefined} key={paragraph}>{paragraph}</p>
                  ))}
                </div>
              )}
            </CollapsibleStory>

            {storySections?.risks && (
              <section className="detail-risks" id="rui-ro" aria-labelledby="rui-ro-title">
                <h3 id="rui-ro-title"><Icon name="alert" size={18} /> {t("Rủi ro và thách thức")}</h3>
                <div className="rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(storySections.risks) }} />
              </section>
            )}

            {published && (
              <div className="detail-actions">
                {open && <DonateLink className="button button-primary" href={donateHref}>{t("Ủng hộ")}</DonateLink>}
                <ContactOrganizerButton campaignId={campaign.slug} />
              </div>
            )}
          </section>
          </DetailTabPanel>

          <DetailTabPanel id="cap-nhat">
          <section className="detail-section" id="cap-nhat" aria-labelledby="cap-nhat-title">
            {live ? (
              <CampaignPosts
                campaignId={campaign.slug}
                organizer={campaign.owner}
                heading={{ id: "cap-nhat-title", title: t("Cập nhật") }}
              />
            ) : (
              <>
                <h2 id="cap-nhat-title">{t("Cập nhật")}</h2>
                <p className="hint">{t("Dữ liệu mẫu không có bài cập nhật.")}</p>
              </>
            )}
          </section>
          </DetailTabPanel>

          <DetailTabPanel id="nhat-ky">
          <section className="detail-section" id="nhat-ky" aria-labelledby="nhat-ky-title">
            {live ? (
              <ProgressTimeline
                campaignId={campaign.slug}
                initialSize={1}
                heading={{ id: "nhat-ky-title", title: t("Nhật ký tiến độ & chi tiêu") }}
                organizer={campaign.owner}
              />
            ) : (
              <>
                <h2 id="nhat-ky-title">{t("Nhật ký tiến độ & chi tiêu")}</h2>
                <p className="hint">{t("Dữ liệu mẫu không có nhật ký tiến độ.")}</p>
              </>
            )}
            <p className="section-note">{spendingNote}</p>
          </section>
          </DetailTabPanel>

          {published && (
            <DetailTabPanel id="chia-se">
            <section className="detail-section" id="chia-se" aria-labelledby="chia-se-title">
              <h2 id="chia-se-title">{t("Chia sẻ giúp nhiều hơn bạn nghĩ")}</h2>
              <p className="section-lead">
                {t("Mỗi lượt chia sẻ đưa dự án đến với nhiều người hơn — kể cả khi bạn chưa thể ủng hộ.")}
              </p>
              <ShareSpread
                campaignId={campaign.slug}
                title={campaign.title}
                owner={campaign.owner}
                raised={campaign.raised}
                percent={percent}
                cover={cover}
                open={open}
              />
            </section>
            </DetailTabPanel>
          )}

          <DetailTabPanel id="nguoi-to-chuc">
          <section className="detail-section" id="nguoi-to-chuc" aria-labelledby="nguoi-to-chuc-title">
            <h2 id="nguoi-to-chuc-title">{campaign.organization ? t("Người tổ chức và đơn vị thụ hưởng") : t("Người tổ chức")}</h2>
            <div className="organizer-pair">
              <div className="organizer-card">
                <span className="organizer-avatar organizer-avatar-lg" aria-hidden="true">{ownerInitial}</span>
                <div>
                  {creatorHref ? <Link className="organizer-name" href={creatorHref}>{campaign.owner}</Link> : <b>{campaign.owner}</b>}
                  <span>{t("Người tổ chức")}</span>
                  <span className="organizer-location"><Icon name="location" size={14} /> {campaign.location}</span>
                  {creator && (
                    <>
                      <span className="organizer-history">
                        {t("{launched} dự án đã phát hành · {successful} đạt mục tiêu", {
                          launched: creator.stats.launched,
                          successful: creator.stats.successful,
                        })}
                      </span>
                      <CreatorBadges badges={creator.badges} size="sm" />
                    </>
                  )}
                </div>
              </div>
              {campaign.organization && (
                <>
                  <span className="organizer-arrow" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
                  <div className="organizer-card organizer-beneficiary">
                    <OrganizationLogo organization={campaign.organization} size="lg" />
                    <div>
                      <b>{campaign.organization.name}</b>
                      <span className="organizer-verified"><Icon name="shield" size={14} /> {t("Tổ chức đã xác minh · Đơn vị thụ hưởng")}</span>
                      <Link href={`/to-chuc/${encodeURIComponent(campaign.organization.slug)}`}>{t("Xem trang tổ chức")}</Link>
                    </div>
                  </div>
                </>
              )}
            </div>
            {published && (
              <div className="detail-actions">
                <ContactOrganizerButton campaignId={campaign.slug} />
              </div>
            )}
          </section>
          </DetailTabPanel>

          {published && (
            <DetailTabPanel id="loi-dong-vien">
            <section className="detail-section" id="loi-dong-vien" aria-labelledby="loi-dong-vien-title">
              <WordsOfSupport campaignId={campaign.slug} titleId="loi-dong-vien-title" open={open} />
            </section>
            </DetailTabPanel>
          )}

          <DetailTabPanel id="ke-hoach-ngan-sach">
          <section className="detail-section" id="ke-hoach-ngan-sach" aria-labelledby="ke-hoach">
            <h2 id="ke-hoach">{t("Kế hoạch và ngân sách")}</h2>
            {transparencyScore && <TransparencyScoreCard id="minh-bach" score={transparencyScore} />}
            <ul className="plan-facts">
              <li>
                <span>{t("Tiến độ")}</span>
                <b>
                  {totalMilestones === 0
                    ? t("Chưa có mốc")
                    : progress
                      ? t("{done}/{total} mốc hoàn thành", { done: progress.completedMilestones, total: totalMilestones })
                      : t("{n} mốc", { n: totalMilestones })}
                </b>
              </li>
              {progress && (
                <li>
                  <span>{t("Tình trạng")}</span>
                  <b className={progress.transparency === "late" ? "fact-warn" : undefined}>{t(TRANSPARENCY_LABEL[progress.transparency])}</b>
                </li>
              )}
              {progress && progress.totalMilestones > 0 && (
                <li>
                  <span>{t("Cập nhật gần nhất")}</span>
                  <b>{progress.lastUpdateAt ? timeAgo(progress.lastUpdateAt, locale) : t("Chưa có")}</b>
                </li>
              )}
              <li><span>{t("Chi tiêu đã báo cáo")}</span><b>{progress && progress.totalExpense > 0 ? formatVnd(progress.totalExpense) : t("Chưa có")}</b></li>
              <li><span>{t("Ngân sách kế hoạch")}</span><b>{budget > 0 ? formatVnd(budget) : "—"}</b></li>
            </ul>
            {campaign.milestones.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">{t("Mốc công việc")}</th>
                      <th scope="col">{t("Hạn")}</th>
                      <th scope="col" className="num">{t("Ngân sách")}</th>
                      <th scope="col">{t("Tình trạng")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaign.milestones.map((milestone, index) => (
                      <tr key={`${milestone.title}-${index}`}>
                        <td>{index + 1}</td>
                        <td>{t(milestone.title)}</td>
                        <td className="nowrap">{milestone.date}</td>
                        <td className="num">{formatVnd(milestone.budget)}</td>
                        <td>
                          {(() => {
                            const state = milestone.id ? stateById.get(milestone.id) : undefined;
                            return state ? (
                              <span className={`tag ${MILESTONE_STATE_TONE[state]}`}>{t(MILESTONE_STATE_LABEL[state])}</span>
                            ) : (
                              <span className={`tag ${milestone.status === "Hoàn thành" ? "tag-green" : milestone.status === "Quá hạn" ? "tag-red" : ""}`}>{t(milestone.status)}</span>
                            );
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>{t("Tổng ngân sách dự kiến")}</td>
                      <td className="num">{formatVnd(plannedBudget)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="hint">{t("Chủ dự án chưa công bố kế hoạch theo mốc.")}</p>
            )}
            {progress && progress.overdueMilestones > 0 && (
              <p className="hint">
                {t("“Chậm tiến độ”: mốc đã quá hạn mà chưa hoàn thành. “Đã giải trình”: chủ dự án đã đăng cập nhật sau hạn — xem mục Cập nhật ở trên.")}
              </p>
            )}
            {live && progress && progress.revisionCount > 0 && <MilestoneRevisions campaignId={campaign.slug} />}
          </section>
          </DetailTabPanel>

          <DetailTabPanel id="hoi-dap">
          <section className="detail-section" id="hoi-dap" aria-labelledby="hoi-dap-title">
            <h2 id="hoi-dap-title">{t("Bình luận")}</h2>
            {published ? (
              <CampaignComments campaignId={campaign.slug} />
            ) : (
              <p className="hint">{live ? t("Hỏi đáp mở khi hồ sơ được duyệt và công khai.") : t("Dữ liệu mẫu không có bình luận.")}</p>
            )}
          </section>

          </DetailTabPanel>

          <DetailTabPanel id="cau-hoi-thuong-gap">
          <section className="detail-section detail-faq" id="cau-hoi-thuong-gap" aria-labelledby="cau-hoi-thuong-gap-title">
            <h2 id="cau-hoi-thuong-gap-title">{t("Câu hỏi thường gặp")}</h2>
            {faqs.length > 0 ? (
              <>
                <p className="hint">{t("Người tổ chức trả lời sẵn những câu người ủng hộ hay hỏi.")}</p>
                {faqs.map((faq) => (
                  <details key={faq.id}>
                    <summary>
                      {t(faq.question)}
                      <Icon name="chevron-down" size={18} />
                    </summary>
                    <p className="detail-faq-answer">{t(faq.answer)}</p>
                    <p className="detail-faq-updated">{t("Cập nhật {time}", { time: timeAgo(faq.updatedAt, locale) })}</p>
                  </details>
                ))}
              </>
            ) : (
              <p className="hint">{t("Người tổ chức chưa đăng câu hỏi thường gặp nào.")}</p>
            )}
            <div className="detail-faq-more">
              <p>{t("Không thấy câu trả lời bạn cần?")}</p>
              {published ? (
                <div className="detail-actions">
                  <a className="button button-outline" href="#hoi-dap">{t("Hỏi trong Bình luận")}</a>
                  <ContactOrganizerButton campaignId={campaign.slug} />
                </div>
              ) : (
                <p className="hint">{t("Hỏi đáp mở khi hồ sơ được duyệt và công khai.")}</p>
              )}
            </div>
          </section>
          </DetailTabPanel>

          <p className="detail-meta">
            {campaign.createdDate && <span>{t("Tạo ngày {date}", { date: campaign.createdDate })}</span>}
            <span><Link href={`/du-an?category=${encodeURIComponent(campaign.category)}`}>{t(campaign.category)}</Link></span>
            {campaign.endDate && <span>{t("Hạn gây quỹ {date}", { date: campaign.endDate })}</span>}
          </p>
          {published && (
            <div className="detail-report">
              <ReportCampaignButton campaignId={campaign.slug} campaignSlug={campaign.slug} />
              <FollowCampaignButton campaignId={campaign.slug} compact />
            </div>
          )}
        </div>

        {rewardTiers.length > 0 && (
          <aside className="detail-side">
            <section className="reward-side" aria-labelledby="phan-qua">
              <h2 id="phan-qua">{t("Chọn phần quà")}</h2>
              {rewardTiers.map((tier) => (
                <RewardCard
                  key={tier.id}
                  tier={tier}
                  action={
                    open && isRewardAvailable(tier) ? (
                      <DonateLink className="button button-primary button-block" href={`${donateHref}?qua=${encodeURIComponent(tier.id)}`}>
                        {t("Chọn quà này")}
                      </DonateLink>
                    ) : null
                  }
                />
              ))}
            </section>
          </aside>
        )}
      </div>
      </DetailTabsProvider>

      {related.length > 0 && (
        <section className="block block-soft" aria-labelledby="lien-quan">
          <div className="container">
            <div className="block-head block-head-split">
              <div>
                <span className="pill">{t("Dự án liên quan")}</span>
                <h2 id="lien-quan">{t("Có thể bạn cũng quan tâm")}</h2>
              </div>
              <Link className="button button-outline button-sm" href="/tim-kiem">{t("Xem tất cả dự án")}</Link>
            </div>
            <RelatedCarousel label={t("Dự án có thể bạn cũng quan tâm")}>
              {spreadCategoryImages(related).map((item) => <CampaignCard campaign={item} key={item.slug} />)}
            </RelatedCarousel>
          </div>
        </section>
      )}
    </main>
  );
}
