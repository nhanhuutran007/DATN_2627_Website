import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";
import { getT } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/translate";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Dành cho tổ chức"),
    description:
      t("Đăng ký trang tổ chức trên Góp Mầm: được xác minh, nhận gây quỹ từ cộng đồng và công khai tiến độ, chi tiêu cho người ủng hộ."),
    alternates: { canonical: "/danh-cho-to-chuc" },
  };
}

type Step = { title: string; text: string; mock: ReactNode };

function buildSteps(t: Translator): Step[] {
  return [
  {
    title: t("Gửi hồ sơ tổ chức"),
    text: t("Điền thông tin tổ chức, sứ mệnh, liên hệ và tải ảnh giấy phép hoặc quyết định thành lập."),
    mock: (
      <div className="start-mock">
        <p className="start-mock-label">{t("Số giấy phép")}</p>
        <p className="start-mock-big">{t("123/QĐ-UBND")}</p>
      </div>
    ),
  },
  {
    title: t("Quản trị viên xác minh"),
    text: t("Quản trị viên đối chiếu giấy tờ rồi xác minh, yêu cầu bổ sung hoặc từ chối kèm lý do rõ ràng."),
    mock: (
      <div className="start-mock">
        <p className="start-mock-label">{t("Trạng thái hồ sơ")}</p>
        <div className="start-mock-row">
          <span className="start-mock-badge"><Icon name="shield" size={18} /></span>
          <span><b>{t("Đã xác minh")}</b><small>{t("Hiển thị công khai")}</small></span>
          <span className="start-mock-ok"><Icon name="check" size={14} /></span>
        </div>
      </div>
    ),
  },
  {
    title: t("Cộng đồng gây quỹ giúp bạn"),
    text: t("Tổ chức có trang riêng; bất kỳ ai cũng có thể mở chiến dịch gây quỹ cho tổ chức nhân dịp sinh nhật, sự kiện hay tưởng nhớ."),
    mock: (
      <div className="start-mock start-mock-share">
        <span className="start-mock-float start-mock-float-a" aria-hidden="true"><Icon name="heart" size={14} /></span>
        <p className="start-mock-label">{t("Gây quỹ cho tổ chức")}</p>
        <p className="start-mock-big">{t("Chạy 21 km vì trẻ em")}</p>
      </div>
    ),
  },
  {
    title: t("Minh bạch với người ủng hộ"),
    text: t("Mỗi chiến dịch có sổ cái công khai, cập nhật tiến độ và chứng từ chi tiêu như mọi dự án trên Góp Mầm."),
    mock: (
      <div className="start-mock">
        <p className="start-mock-title">{t("Sổ cái công khai")}</p>
        <div className="start-mock-row">
          <span className="start-mock-badge"><Icon name="receipt" size={18} /></span>
          <span><b>{t("Đã xác nhận")}</b><small>{t("Theo giao dịch thật")}</small></span>
          <span className="start-mock-ok"><Icon name="check" size={14} /></span>
        </div>
      </div>
    ),
  },
  ];
}

const benefits: Array<{ icon: IconName; title: string; text: string }> = [
  { icon: "shield", title: "Huy hiệu đã xác minh", text: "Người ủng hộ thấy tổ chức đã được quản trị viên đối chiếu giấy tờ pháp lý, tăng niềm tin khi đóng góp." },
  { icon: "users", title: "Người ủng hộ gây quỹ thay bạn", text: "Tình nguyện viên, nhà hảo tâm mở chiến dịch riêng cho tổ chức, đưa sứ mệnh của bạn đến những người chưa biết tới." },
  { icon: "chart", title: "Theo dõi mọi chiến dịch", text: "Trang tổ chức tổng hợp số chiến dịch và số tiền đã huy động (chỉ tính giao dịch đã được xác nhận)." },
  { icon: "receipt", title: "Minh bạch dòng tiền", text: "Sổ cái, tiến độ theo mốc và chứng từ chi tiêu công khai — điều người ủng hộ cần để yên tâm." },
];

const faqs: Array<{ question: string; answer: string }> = [
  {
    question: "Tổ chức nào có thể đăng ký?",
    answer:
      "Quỹ xã hội, quỹ từ thiện, tổ chức phi chính phủ hoặc phi lợi nhuận, doanh nghiệp xã hội, trường học và cơ sở y tế có giấy phép hoặc quyết định thành lập hợp lệ.",
  },
  {
    question: "Cần chuẩn bị giấy tờ gì?",
    answer:
      "Số giấy phép/quyết định thành lập, cơ quan cấp và một ảnh chụp rõ giấy tờ đó. Ảnh giấy phép chỉ người đại diện và quản trị viên xem được, không hiển thị công khai.",
  },
  {
    question: "Đăng ký trang tổ chức có mất phí không?",
    answer: "Không. Góp Mầm không thu phí đăng ký hay duy trì trang tổ chức.",
  },
  {
    question: "Ai được phép gây quỹ cho tổ chức của tôi?",
    answer:
      "Sau khi tổ chức được xác minh, mọi tài khoản đều có thể tạo chiến dịch gây quỹ cho tổ chức. Chiến dịch vẫn phải qua kiểm duyệt như mọi dự án khác trước khi công khai.",
  },
  {
    question: "Nếu hồ sơ bị yêu cầu bổ sung thì sao?",
    answer:
      "Bạn sẽ nhận thông báo kèm ghi chú của quản trị viên. Sửa hồ sơ trong trang “Tổ chức của tôi” và lưu lại là hồ sơ được gửi xét lại.",
  },
];

export default async function ForOrganizationsPage() {
  const t = await getT();
  return (
    <main className="start-page">
      <section className="start-hero" aria-labelledby="org-title">
        <div className="container start-hero-inner">
          <div className="start-hero-copy">
            <h1 id="org-title">{t("Mở rộng tầm ảnh hưởng của tổ chức bạn")
              // Khoảng trắng không ngắt: giữ trọn cụm từ khi xuống dòng.
              .replace("tầm ảnh hưởng", "tầm\u00a0ảnh\u00a0hưởng")
              .replace("của tổ chức bạn", "của\u00a0tổ\u00a0chức\u00a0bạn")}</h1>
            <p>
              {t("Đăng ký trang tổ chức miễn phí để được xác minh, nhận gây quỹ từ cộng đồng và cho người ủng hộ thấy rõ từng đồng được dùng vào đâu.")}
            </p>
            <div className="start-hero-cta">
              <Link className="button button-primary button-lg" href="/to-chuc/dang-ky">{t("Đăng ký tổ chức")}</Link>
              <Link className="start-hero-link" href="/to-chuc/cua-toi">{t("Tổ chức của tôi")}</Link>
            </div>
          </div>
          <div className="start-hero-media">
            <Image
              src="/images/cover-health.webp"
              alt={t("Khám mắt miễn phí cho người dân tại một điểm khám cộng đồng")}
              fill
              priority
              sizes="(max-width: 900px) 100vw, 560px"
            />
          </div>
        </div>
      </section>

      <section className="start-why" aria-labelledby="loi-ich-title">
        <div className="container">
          <div className="start-head">
            <span className="start-badge"><Icon name="check" size={14} /> {t("Miễn phí cho tổ chức")}</span>
            <h2 id="loi-ich-title">{t("Công cụ gây quỹ dành cho tổ chức")}</h2>
            <p>{t("Mọi điều cần để cộng đồng đồng hành cùng sứ mệnh của bạn, trên một nền tảng minh bạch.")}</p>
          </div>
          <ul className="start-reasons org-benefits">
            {benefits.map((item) => (
              <li key={item.title}>
                <Icon name={item.icon} size={40} />
                <h3>{t(item.title)}</h3>
                <p>{t(item.text)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="start-steps" aria-labelledby="quy-trinh-title">
        <div className="container">
          <div className="start-head">
            <h2 id="quy-trinh-title">{t("Bốn bước để bắt đầu")}</h2>
            <p>{t("Hồ sơ được con người xem xét — không có quyết định tự động nào.")}</p>
          </div>
          <ol className="start-step-grid">
            {buildSteps(t).map((step, index) => (
              <li key={step.title}>
                <div className="start-step-visual">{step.mock}</div>
                <span className="start-step-no">{t("Bước")} {index + 1}</span>
                <h3>{t(step.title)}</h3>
                <p>{t(step.text)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="start-faq" aria-labelledby="org-faq-title">
        <div className="container start-faq-inner">
          <h2 id="org-faq-title">{t("Câu hỏi thường gặp")}</h2>
          {faqs.map((faq) => (
            <details key={faq.question}>
              <summary>
                {t(faq.question)}
                <Icon name="chevron-down" size={18} />
              </summary>
              <p>{t(faq.answer)}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="cta-band" aria-labelledby="org-cta-title">
        <div className="container cta-inner">
          <div>
            <h2 id="org-cta-title">{t("Sẵn sàng đưa tổ chức của bạn lên Góp Mầm?")}</h2>
            <p>{t("Chuẩn bị số giấy phép và ảnh chụp giấy tờ, việc đăng ký chỉ mất vài phút.")}</p>
          </div>
          <Link className="button button-white button-lg" href="/to-chuc/dang-ky">{t("Đăng ký tổ chức")}</Link>
        </div>
      </section>
    </main>
  );
}
