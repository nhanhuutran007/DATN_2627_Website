import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CampaignCard } from "@/components/campaign/CampaignCard";
import { CreatorBadges } from "@/components/campaign/CreatorBadges";
import { Icon } from "@/components/ui/Icon";
import { ApiError, resolveMediaUrl } from "@/lib/api";
import { apiCampaignToView, spreadCategoryImages } from "@/lib/api/campaigns";
import { fetchCreatorProfile, type CreatorProfile } from "@/lib/api/creators";
import { isLiveId } from "@/lib/format";
import { getLocale, getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

type CreatorPageProps = { params: Promise<{ id: string }> };

/** `null` = không tồn tại / chưa phát hành dự án nào (API trả 404); lỗi khác thì ném để hiện trang lỗi. */
async function loadCreator(id: string): Promise<CreatorProfile | null> {
  if (!isLiveId(id)) return null;
  try {
    return await fetchCreatorProfile(id);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) return null;
    throw err;
  }
}

export async function generateMetadata({ params }: CreatorPageProps): Promise<Metadata> {
  const { id } = await params;
  const creator = await loadCreator(id).catch(() => null);
  const t = await getT();
  if (!creator) return { title: t("Không tìm thấy người tạo dự án"), robots: { index: false } };
  return {
    title: creator.name,
    description: creator.bio ?? t("Các dự án {name} đã tạo trên Góp Mầm", { name: creator.name }),
    alternates: { canonical: `/nguoi-tao/${creator.id}` },
  };
}

/**
 * Hồ sơ công khai của người tạo dự án (như trang profile Kickstarter): huy hiệu uy tín, số liệu và các
 * dự án đã phát hành. Không có email, số điện thoại hay các khoản ủng hộ ẩn danh.
 */
export default async function CreatorProfilePage({ params }: CreatorPageProps) {
  const t = await getT();
  const locale = await getLocale();
  const { id } = await params;
  const creator = await loadCreator(id);
  if (!creator) notFound();

  const campaigns = spreadCategoryImages(creator.campaigns.map(apiCampaignToView));
  const joined = new Date(creator.joinedAt).toLocaleDateString(locale === "en" ? "en-US" : "vi-VN", {
    month: "long",
    year: "numeric",
  });
  const stats = [
    { value: creator.stats.launched, label: t("dự án đã phát hành") },
    { value: creator.stats.successful, label: t("dự án đạt mục tiêu") },
    { value: creator.stats.updates, label: t("bài cập nhật đã đăng") },
  ];

  return (
    <main className="creator-page">
      <section className="container creator-head">
        <span className="creator-avatar" aria-hidden="true">
          {creator.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- ảnh đại diện tải lên, kích thước nhỏ cố định
            <img src={resolveMediaUrl(creator.avatar)} alt="" width={96} height={96} />
          ) : (
            creator.name.charAt(0).toUpperCase()
          )}
        </span>
        <div className="creator-intro">
          <p className="eyebrow">{t("Người tạo dự án")}</p>
          <h1>{creator.name}</h1>
          <p className="creator-joined">
            <Icon name="clock" size={14} /> {t("Tham gia Góp Mầm từ {date}", { date: joined })}
          </p>
          <CreatorBadges badges={creator.badges} />
          {creator.bio && <p className="creator-bio">{creator.bio}</p>}
          {creator.organizations.length > 0 && (
            <p className="creator-orgs">
              <Icon name="shield" size={14} /> {t("Đại diện")}{" "}
              {creator.organizations.map((org, index) => (
                <span key={org.slug}>
                  {index > 0 && ", "}
                  <Link href={`/to-chuc/${encodeURIComponent(org.slug)}`}>{org.name}</Link>
                </span>
              ))}
            </p>
          )}
        </div>
        <dl className="creator-stats">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd className="num">{stat.value.toLocaleString("vi-VN")}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="container creator-campaigns" aria-labelledby="creator-campaigns-title">
        <h2 id="creator-campaigns-title">{t("Dự án đã tạo")}</h2>
        <div className="card-grid">
          {campaigns.map((campaign) => (
            <CampaignCard campaign={campaign} key={campaign.slug} />
          ))}
        </div>
      </section>
    </main>
  );
}
