import Image from "next/image";
import Link from "next/link";

import { CampaignCard } from "@/components/campaign/CampaignCard";
import { Icon } from "@/components/ui/Icon";
import { api } from "@/lib/api";
import { apiCampaignToView, fetchCampaigns, spreadCategoryImages } from "@/lib/api/campaigns";
import { categoryCover, categoryIcon } from "@/lib/covers";
import { campaigns as mockCampaigns, type Campaign } from "@/lib/data/campaigns";
import { getLocale, getT } from "@/lib/i18n/server";

const PER_CATEGORY = 3;

type CategoryGroup = { name: string; imageUrl?: string | null; total: number; items: Campaign[] };

type HubData = { live: boolean; groups: CategoryGroup[] };

export function categoryHref(name: string): string {
  return `/du-an?category=${encodeURIComponent(name)}`;
}

async function loadHub(): Promise<HubData> {
  try {
    const categories = await api.get<Array<{ name: string; imageUrl?: string | null }>>("/categories");
    const groups = await Promise.all(
      categories.map(async ({ name, imageUrl }) => {
        const response = await fetchCampaigns({ category: name, sort: "popular", limit: PER_CATEGORY });
        return { name, imageUrl, total: response.total, items: response.items.map(apiCampaignToView) };
      }),
    );
    return { live: true, groups };
  } catch {
    const names = Array.from(new Set(mockCampaigns.map((campaign) => campaign.category)));
    const groups = names.map((name) => {
      const items = mockCampaigns.filter((campaign) => campaign.category === name);
      return { name, total: items.length, items: items.slice(0, PER_CATEGORY) };
    });
    return { live: false, groups };
  }
}

/** Trang khám phá kiểu GoFundMe Discover: lưới lĩnh vực, rồi vài dự án tiêu biểu của từng lĩnh vực. */
export async function DiscoverHub() {
  const t = await getT();
  const locale = await getLocale();
  const lower = (name: string) => (locale === "en" ? t(name).toLocaleLowerCase("en") : name.toLocaleLowerCase("vi"));
  const { live, groups } = await loadHub();
  const withProjects = groups.filter((group) => group.items.length > 0);

  return (
    <>
      <section className="container discover-hero" aria-labelledby="discover-title">
        {/* Giữ "dự án" trên cùng một dòng để tiêu đề ngắt thành "Khám phá dự án / theo lĩnh vực". */}
        <h1 id="discover-title">{t("Khám phá dự án theo lĩnh vực").replace("dự án", "dự\u00a0án")}</h1>
        <p>
          {t("Cộng đồng đang gây quỹ cho những điều họ tâm huyết. Mọi dự án ở đây đều đã được quản trị viên duyệt trước khi công khai.")}
        </p>
        <div className="discover-hero-actions">
          <Link className="hero-button hero-button-primary" href="/tao-chien-dich">{t("Tạo chiến dịch")}</Link>
          <Link className="hero-button hero-button-outline" href="/tim-kiem">{t("Xem tất cả dự án")}</Link>
        </div>
        {!live && <p className="sample-flag">{t("Dữ liệu mẫu — không kết nối được máy chủ")}</p>}
      </section>

      <nav className="container discover-cats" aria-label={t("Lĩnh vực")}>
        <ul>
          {groups.map((group) => {
            const cover = categoryCover(group.name, group.imageUrl);
            return (
            <li key={group.name}>
              <Link className="discover-cat" href={categoryHref(group.name)}>
                {cover ? (
                  <span className="discover-cat-photo">
                    <Image src={cover.src} alt="" fill sizes="(max-width: 700px) 30vw, 200px" unoptimized={cover.uploaded} />
                    <span className="discover-cat-badge"><Icon name={categoryIcon(group.name)} size={22} /></span>
                  </span>
                ) : (
                  <span className="discover-cat-icon"><Icon name={categoryIcon(group.name)} size={44} /></span>
                )}
                <span className="discover-cat-name">{t(group.name)}</span>
              </Link>
            </li>
            );
          })}
        </ul>
      </nav>

      <div className="container discover-groups">
        {withProjects.length === 0 ? (
          <p className="muted-center">{t("Chưa có dự án nào được công khai.")}</p>
        ) : (
          withProjects.map((group, index) => (
            <section className="discover-group" key={group.name} aria-labelledby={`nhom-${index}`}>
              <h2 id={`nhom-${index}`}>{t("Dự án {category}", { category: lower(group.name) })}</h2>
              <div className="card-grid">
                {spreadCategoryImages(group.items).map((campaign) => <CampaignCard campaign={campaign} key={campaign.slug} />)}
              </div>
              <div className="discover-more">
                <Link className="button button-outline" href={categoryHref(group.name)}>
                  {group.total > group.items.length
                    ? t("Xem tất cả {v1} dự án", { v1: group.total.toLocaleString("vi-VN") })
                    : t("Xem lĩnh vực {v1}", { v1: lower(group.name) })}
                </Link>
              </div>
            </section>
          ))
        )}
      </div>
    </>
  );
}
