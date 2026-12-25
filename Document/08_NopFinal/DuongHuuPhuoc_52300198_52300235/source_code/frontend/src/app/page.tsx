import Image from "next/image";
import Link from "next/link";

import { jsonLdString } from "@/lib/json-ld";

import { SuccessStories } from "@/components/home/SuccessStories";
import { CampaignCard } from "@/components/campaign/CampaignCard";
import { HeroMarquee } from "@/components/home/HeroMarquee";
import { Icon, type IconName } from "@/components/ui/Icon";
import { CategoryShowcase } from "@/features/discovery/CategoryShowcase";
import { FAQ_ITEMS } from "@/features/support/faq";
import {
  apiCampaignToView,
  fetchCampaigns,
  fetchPlatformStats,
  spreadCategoryImages,
  type PlatformStats,
} from "@/lib/api/campaigns";
import { campaigns as mockCampaigns, type Campaign } from "@/lib/data/campaigns";
import { formatVndShort } from "@/lib/format";
import { getLocale, getT } from "@/lib/i18n/server";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Câu hỏi chung của người ủng hộ (lấy từ bộ hỏi đáp của hộp hỗ trợ); trang dự án dùng FAQ riêng của chủ dự án. */
const HOME_FAQ_IDS = ["cach-ung-ho", "ung-ho-chi-tiet", "thanh-toan", "cho-xac-nhan", "minh-bach", "hoan-tien", "bao-cao"];
const HOME_FAQS = HOME_FAQ_IDS.flatMap((id) => FAQ_ITEMS.filter((item) => item.id === id));

type HomeData = {
  live: boolean;
  stats: PlatformStats | null;
  featured: Campaign[];
  all: Campaign[];
  newest: Campaign[];
  stories: Campaign[];
};

async function loadHome(): Promise<HomeData> {
  try {
    const [featured, all, newest, stats] = await Promise.all([
      // Admin chọn tối đa 6 dự án nổi bật (`MAX_FEATURED` ở backend): hiện đủ cả 6.
      fetchCampaigns({ sort: "featured", limit: 6 }),
      fetchCampaigns({ sort: "latest", limit: 24 }),
      fetchCampaigns({ sort: "newest", limit: 3 }),
      fetchPlatformStats().catch(() => null),
    ]);
    // Câu chuyện thành công: dự án thật đã đạt mục tiêu (backend đã loại dữ liệu mô phỏng).
    const stories = await fetchCampaigns({ status: ["success", "ended"], minProgress: 100, sort: "popular", limit: 4 }).catch(() => null);
    return {
      live: true,
      stats,
      featured: featured.items.map(apiCampaignToView),
      all: all.items.map(apiCampaignToView),
      newest: newest.items.map(apiCampaignToView),
      stories: stories ? stories.items.map(apiCampaignToView) : [],
    };
  } catch {
    return {
      live: false,
      stats: null,
      featured: mockCampaigns.slice(0, 3),
      all: mockCampaigns,
      newest: mockCampaigns.slice(0, 3),
      stories: [],
    };
  }
}

const aboutPoints = [
  "Hồ sơ được kiểm duyệt trước khi phát hành",
  "Tiền chỉ ghi nhận khi thanh toán được xác nhận",
  "Chi tiêu báo cáo theo từng mốc",
  "Sổ cái giao dịch công khai",
  "Người dùng có thể báo cáo vi phạm",
  "Gợi ý AI luôn kèm lý do",
];

const steps = [
  { title: "Cam kết ủng hộ, chưa trừ tiền", text: "Chọn dự án và số tiền. Bạn chưa phải trả đồng nào, và vẫn đổi số tiền hoặc rút cam kết được trước khi dự án kết thúc." },
  { title: "Đạt mục tiêu mới thanh toán", text: "Dự án đạt mục tiêu: bạn nhận email và có 7 ngày để quét QR SePay, quá hạn cam kết tự hủy. Không đạt: cam kết tự hủy, bạn không mất đồng nào." },
  { title: "Giải ngân và báo cáo theo mốc", text: "Số tiền đã thu được chuyển một lần cho chủ dự án. Mỗi mốc có ngân sách dự kiến, bài cập nhật và khoản chi kèm chứng từ." },
  { title: "Quản trị viên giám sát", text: "Mọi thao tác duyệt, tạm dừng, xử lý báo cáo đều được ghi nhật ký." },
];

const features: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: "shield", title: "Kiểm duyệt hồ sơ", text: "Quản trị viên duyệt, yêu cầu bổ sung hoặc từ chối kèm lý do trước khi dự án được công khai." },
  { icon: "receipt", title: "Minh bạch dòng tiền", text: "Mỗi khoản cam kết và khoản đã thu đều hiện trong sổ cái của chiến dịch." },
  { icon: "chart", title: "Theo dõi tiến độ", text: "Kế hoạch chia theo mốc, có ngân sách và báo cáo chi tiêu thực tế." },
  { icon: "compass", title: "AI hỗ trợ có giải thích", text: "Gợi ý dự án và ước lượng khả năng thành công chỉ để tham khảo, không thay con người quyết định." },
];

export default async function Home() {
  const { live, stats, featured, all, stories } = await loadHome();
  const t = await getT();

  const organizationLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Góp Mầm",
    url: siteUrl,
    description: t("Nền tảng gây quỹ cộng đồng cho dự án xã hội và khởi nghiệp."),
  };

  const statItems: Array<{ icon: IconName; value: string; label: string }> = stats
    ? [
        { icon: "wallet", value: formatVndShort(stats.totalRaised, await getLocale()), label: t("Đã được cam kết ủng hộ") },
        { icon: "users", value: stats.totalBackers.toLocaleString("vi-VN"), label: t("Lượt ủng hộ") },
        { icon: "document", value: String(stats.publicCampaigns), label: t("Chiến dịch công khai") },
        { icon: "check", value: String(stats.successfulCampaigns), label: t("Chiến dịch đạt mục tiêu") },
      ]
    : [];

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(organizationLd) }} />

      <section className="hero" aria-labelledby="hero-title">
        <div className="container hero-inner">
          <span className="hero-tag">{t("Nền tảng gây quỹ cộng đồng")}</span>
          <h1 id="hero-title">{t("Chung tay gieo mầm cho dự án cộng đồng")}</h1>
          <p>
            {t("Góp Mầm kết nối các dự án xã hội và khởi nghiệp với những người sẵn lòng ủng hộ. Mọi chiến dịch đều được kiểm duyệt, mọi khoản ủng hộ đều có trong sổ cái công khai.")}
          </p>
          <div className="hero-cta">
            <Link className="hero-button hero-button-primary" href="/du-an">{t("Khám phá dự án")}</Link>
            <Link className="hero-button hero-button-outline" href="/tao-chien-dich">{t("Tạo chiến dịch")}</Link>
          </div>
        </div>
        <HeroMarquee campaigns={spreadCategoryImages(all)} />
      </section>

      {!live && (
        <div className="container"><p className="notice-sample">{t("Không kết nối được máy chủ — đang hiển thị dữ liệu mẫu.")}</p></div>
      )}

      <section className="block" id="gioi-thieu" aria-labelledby="gioi-thieu-title">
        <div className="container about">
          <div className="about-media">
            <div className="about-img about-img-a">
              <Image src="/images/cover-library.webp" alt={t("Học sinh vùng cao trong lớp học ở Bát Xát, Lào Cai")} fill sizes="(max-width: 900px) 60vw, 300px" />
            </div>
            <div className="about-img about-img-b">
              <Image src="/images/cover-startup.webp" alt={t("Nhóm bạn trẻ làm việc tại không gian làm việc chung ở Hà Nội")} fill sizes="(max-width: 900px) 60vw, 300px" />
            </div>
            {stats && (
              <p className="about-stamp"><b>{stats.activeCampaigns}</b> {t("chiến dịch đang gây quỹ")}</p>
            )}
          </div>
          <div className="about-copy">
            <span className="pill">{t("Về Góp Mầm")}</span>
            <h2 id="gioi-thieu-title">{t("Kết nối dự án tử tế với cộng đồng sẵn lòng chung tay")}</h2>
            <p>
              {t("Các nhóm làm dự án giáo dục, môi trường, y tế và khởi nghiệp nhỏ có thể đăng hồ sơ gây quỹ. Người ủng hộ theo dõi được tiền đã nhận, kế hoạch sử dụng và báo cáo chi tiêu của từng chiến dịch.")}
            </p>
            <ul className="check-grid">
              {aboutPoints.map((point) => (
                <li key={point}><Icon name="check" size={15} /> {t(point)}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="block block-soft" aria-labelledby="noi-bat">
        <div className="container">
          <div className="block-head block-head-split">
            <div>
              <span className="pill">{t("Dự án nổi bật")}</span>
              <h2 id="noi-bat">{t("Các chiến dịch đang được quan tâm")}</h2>
            </div>
          </div>
          {featured.length > 0 ? (
            <div className="card-grid">
              {spreadCategoryImages(featured).map((campaign) => <CampaignCard campaign={campaign} key={campaign.slug} />)}
            </div>
          ) : (
            <p className="muted-center">{t("Chưa có chiến dịch nào được phát hành.")}</p>
          )}
          <div className="block-more"><Link className="button button-outline" href="/tim-kiem">{t("Xem tất cả dự án")}</Link></div>
        </div>
      </section>

      {statItems.length > 0 && (
        <section className="stats-band" id="minh-bach" aria-label={t("Số liệu toàn nền tảng")}>
          <Image className="stats-band-img" src="/images/cover-health.webp" alt="" fill sizes="100vw" />
          <div className="container stats-grid">
            {statItems.map((item) => (
              <div className="stat" key={item.label}>
                <span className="stat-ico"><Icon name={item.icon} size={26} /></span>
                <strong>{item.value}</strong>
                <span>{t(item.label)}</span>
              </div>
            ))}
          </div>
          <p className="container stats-note">{t("Số liệu được cập nhật liên tục và chỉ ghi nhận những khoản ủng hộ đã được cổng thanh toán xác nhận.")}</p>
        </section>
      )}

      <section className="block" aria-labelledby="linh-vuc">
        <div className="container">
          <div className="block-head block-head-center">
            <span className="pill">{t("Lĩnh vực")}</span>
            <h2 id="linh-vuc">{t("Khám phá dự án theo lĩnh vực")}</h2>
            <p>{t("Chọn lĩnh vực bạn quan tâm để xem các chiến dịch đang gây quỹ.")}</p>
          </div>
          <CategoryShowcase campaigns={all} />
        </div>
      </section>

      <section className="block block-soft" id="quy-trinh" aria-labelledby="quy-trinh-title">
        <div className="container process">
          <div className="process-media">
            <Image src="/images/cover-health.webp" alt={t("Khám mắt miễn phí cho người dân tại một điểm khám cộng đồng")} fill sizes="(max-width: 900px) 100vw, 520px" />
          </div>
          <div>
            <span className="pill">{t("Quy trình minh bạch")}</span>
            <h2 id="quy-trinh-title">{t("Một khoản ủng hộ đi qua những bước nào?")}</h2>
            <p className="process-lead">{t("Từ lúc bạn cam kết đến khi tiền được dùng, mỗi bước đều có dấu vết để kiểm tra lại.")}</p>
            <ol className="steps">
              {steps.map((step, index) => (
                <li key={step.title}>
                  <span className="step-no">{index + 1}</span>
                  <div><h3>{t(step.title)}</h3><p>{t(step.text)}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="features-dark" aria-labelledby="vi-sao">
        <div className="container features">
          <div className="features-intro">
            <span className="pill">{t("Vì sao chọn Góp Mầm")}</span>
            <h2 id="vi-sao">{t("Gây quỹ minh bạch, có trách nhiệm")}</h2>
            <p>{t("Góp Mầm được xây dựng để người ủng hộ luôn biết tiền của mình đang ở đâu và được dùng vào việc gì.")}</p>
            <Link className="button button-primary" href="/du-an">{t("Ủng hộ một dự án")}</Link>
          </div>
          <div className="features-grid">
            {features.map((feature) => (
              <article key={feature.title}>
                <span className="feature-icon"><Icon name={feature.icon} size={20} /></span>
                <h3>{t(feature.title)}</h3>
                <p>{t(feature.text)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <SuccessStories campaigns={stories} />

      <section className="cta-band" aria-labelledby="cta-title">
        <div className="container cta-inner">
          <div>
            <h2 id="cta-title">{t("Bạn có một dự án cần gây quỹ?")}</h2>
            <p>{t("Soạn hồ sơ từng bước, lưu nháp bất cứ lúc nào và gửi để quản trị viên xét duyệt.")}</p>
          </div>
          <Link className="button button-white button-lg" href="/tao-chien-dich">{t("Tạo chiến dịch ngay")}</Link>
        </div>
      </section>

      <section className="block home-faq" id="cau-hoi-thuong-gap" aria-labelledby="home-faq-title">
        <div className="container home-faq-inner">
          <div className="block-head">
            <span className="pill">{t("Hỏi đáp")}</span>
            <h2 id="home-faq-title">{t("Câu hỏi thường gặp")}</h2>
            <p>{t("Những điều người ủng hộ hay thắc mắc khi ủng hộ dự án trên Góp Mầm.")}</p>
          </div>
          <div className="detail-faq">
            {HOME_FAQS.map((faq) => (
              <details key={faq.id}>
                <summary>
                  {t(faq.question)}
                  <Icon name="chevron-down" size={18} />
                </summary>
                <p>{t(faq.answer)}</p>
                {faq.link && <p><Link href={faq.link.href}>{t(faq.link.label)}</Link></p>}
              </details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
