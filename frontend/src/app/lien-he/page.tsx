import type { Metadata } from "next";
import Link from "next/link";

import { DocHeader } from "@/components/layout/DocHeader";
import { Icon, type IconName } from "@/components/ui/Icon";
import { keepWords } from "@/lib/keep-words";
import { fetchSupportContact, hasSupportContact, type SupportContact } from "@/lib/api/support";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Liên hệ hỗ trợ"),
    description: t("Kênh liên hệ đội ngũ quản trị Góp Mầm: hỗ trợ tài khoản, ủng hộ, hoàn tiền, báo cáo vi phạm."),
    alternates: { canonical: "/lien-he" },
  };
}

// Thông tin do quản trị viên cập nhật trong trang quản trị: luôn đọc bản mới nhất.
export const dynamic = "force-dynamic";

async function loadContact(): Promise<SupportContact | null> {
  try {
    return await fetchSupportContact();
  } catch {
    return null;
  }
}

const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, "")}`;

/**
 * Địa chỉ chỉ xuống dòng sau dấu phẩy, không tách giữa một cụm (P.Tân Hưng),
 * và hai cụm cuối (phường + tỉnh/thành) luôn đi cùng nhau.
 */
function keepAddressTail(address: string): string {
  const parts = address.split(/,\s*/).map((part) => part.trim().replace(/\s+/g, " "));
  if (parts.length < 2) return parts.join("");
  const tail = parts.splice(-2).join(", ");
  return [...parts, tail].join(", ");
}

/** Tên miền của link mạng xã hội (facebook.com/gopmam) để thẻ không hiện cả URL dài. */
function socialName(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname.replace(/^www\./, "")}${pathname === "/" ? "" : pathname}`;
  } catch {
    return url;
  }
}

type Topic = { icon: IconName; title: string; text: string; links: { href: string; label: string }[] };

/** Bốn nhóm chủ đề theo người dùng, như trung tâm trợ giúp của Kickstarter. */
const TOPICS: Topic[] = [
  {
    icon: "heart",
    title: "Người ủng hộ",
    text: "Cam kết, thanh toán khi dự án đạt mục tiêu và hoàn tiền.",
    links: [
      { href: "/dashboard", label: "Khoản ủng hộ của tôi" },
      { href: "/du-an", label: "Khám phá dự án" },
      { href: "/#quy-trinh", label: "Cách hoạt động" },
    ],
  },
  {
    icon: "sprout",
    title: "Người gây quỹ",
    text: "Tạo chiến dịch, xác minh người tạo, xét duyệt và giải ngân.",
    links: [
      { href: "/tao-chien-dich", label: "Tạo chiến dịch" },
      { href: "/bat-dau-gay-quy", label: "Cách bắt đầu gây quỹ" },
      { href: "/gay-quy-cho-to-chuc", label: "Gây quỹ cho tổ chức" },
    ],
  },
  {
    icon: "user",
    title: "Tài khoản",
    text: "Đăng nhập, mật khẩu, thông tin cá nhân và xóa tài khoản.",
    links: [
      { href: "/ho-so", label: "Cài đặt tài khoản" },
      { href: "/quen-mat-khau", label: "Quên mật khẩu" },
      { href: "/dang-nhap", label: "Đăng nhập" },
    ],
  },
  {
    icon: "shield",
    title: "Tin cậy và an toàn",
    text: "Báo cáo chiến dịch đáng ngờ, minh bạch tài chính và quyền riêng tư.",
    links: [
      { href: "/#minh-bach", label: "Cam kết minh bạch" },
      { href: "/to-chuc", label: "Tổ chức đã xác minh" },
      { href: "/chinh-sach-bao-mat", label: "Chính sách quyền riêng tư" },
    ],
  },
];

/** Trang liên hệ hỗ trợ (TC_CAMP_016): thông tin do admin cập nhật ở mục "Liên hệ hỗ trợ". */
export default async function SupportContactPage() {
  const t = await getT();
  const contact = await loadContact();
  const ready = hasSupportContact(contact);

  return (
    <main className="help-page">
      <DocHeader
        eyebrow={t("Trung tâm hỗ trợ")}
        title={t("Chúng tôi có thể giúp gì cho bạn?")}
        crumbs={[{ href: "/", label: "Trang chủ" }, { label: "Liên hệ hỗ trợ" }]}
      >
        <p className="doc-lead">
          <span className="doc-lead-line">{t("Chọn chủ đề gần với câu hỏi của bạn.")}</span>{" "}
          <span className="doc-lead-line">{keepWords(t("Nếu vẫn cần hỗ trợ, đội ngũ quản trị Góp Mầm phản hồi qua các kênh ở cuối trang."))}</span>
        </p>
      </DocHeader>

      <div className="container help-body">
        <section aria-labelledby="help-topics">
          <h2 className="help-section-title" id="help-topics">{t("Chủ đề hỗ trợ")}</h2>
          <ul className="help-topics">
            {TOPICS.map((topic) => (
              <li className="help-topic" key={topic.title}>
                <span className="help-topic-icon" aria-hidden="true"><Icon name={topic.icon} size={22} /></span>
                <h3>{t(topic.title)}</h3>
                <p>{keepWords(t(topic.text))}</p>
                <ul className="help-topic-links">
                  {topic.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href}>{t(link.label)}<Icon name="arrow-right" size={15} /></Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>

        <section className="help-faq-section" aria-labelledby="help-faq">
          <h2 className="help-section-title" id="help-faq">{t("Câu hỏi thường gặp")}</h2>
          <div className="help-faq">
            <details>
              <summary>{t("Khi nào tôi bị trừ tiền?")}</summary>
              <p>{keepWords(t("Chỉ khi dự án đạt mục tiêu lúc kết thúc. Khi đó bạn nhận thông báo và email mời thanh toán bằng QR SePay. Dự án không đạt mục tiêu thì cam kết tự hủy, bạn không mất đồng nào."))}</p>
            </details>
            <details>
              <summary>{t("Tôi đổi ý sau khi cam kết thì sao?")}</summary>
              <p>
                {t("Đổi ý trước khi dự án kết thúc: rút cam kết trong")} <Link href="/dashboard">{t("khoản ủng hộ của tôi")}</Link> {t("(chưa trừ tiền nên không cần hoàn).")}
              </p>
            </details>
            <details>
              <summary>{t("Tôi muốn báo cáo một chiến dịch đáng ngờ")}</summary>
              <p>
                {t("Vấn đề với một chiến dịch (thông tin sai, nghi lừa đảo): dùng nút")} <b>{t("Báo cáo chiến dịch")}</b> {t("ở trang dự án để quản trị viên xử lý nhanh hơn.")}
              </p>
            </details>
            <details>
              <summary>{t("Tôi có câu hỏi cho người tạo dự án")}</summary>
              <p>
                {t("Hỏi về một dự án cụ thể: bấm")} <b>{t("Liên hệ")}</b> {t("ở trang dự án để xem liên hệ của người tổ chức.")}
              </p>
            </details>
            <details>
              <summary>{t("Tôi muốn khóa hoặc xóa tài khoản")}</summary>
              <p>{keepWords(t("Yêu cầu khóa tài khoản: gửi email từ chính địa chỉ email đăng nhập để chúng tôi xác minh. Muốn xóa tài khoản, bạn tự xóa trong Cài đặt tài khoản."))}</p>
            </details>
          </div>
        </section>

        <section className="help-contact-section" aria-labelledby="help-contact-title">
          <h2 className="help-section-title" id="help-contact-title">{t("Vẫn cần hỗ trợ?")}</h2>
          {ready ? (
            <>
              <p className="help-contact-lead">
                {keepWords(t("Gửi cho chúng tôi mô tả vấn đề, kèm tên dự án hoặc mã giao dịch nếu có."))}
                {contact.workingHours && (
                  <>
                    {" "}<span className="help-contact-hours"><Icon name="clock" size={16} /> {t("Giờ làm việc")}: {contact.workingHours}</span>
                  </>
                )}
              </p>
              <ul className="help-channels">
                {contact.email && (
                  <li className="help-channel help-channel-primary">
                    <Icon name="mail" size={20} />
                    <span className="help-channel-label">Email</span>
                    <span className="help-channel-value">{contact.email}</span>
                    <a className="button button-primary help-channel-action" href={`mailto:${contact.email}`}>{t("Gửi email")}</a>
                  </li>
                )}
                {contact.phone && (
                  <li className="help-channel">
                    <Icon name="phone" size={20} />
                    <span className="help-channel-label">{t("Điện thoại")}</span>
                    <span className="help-channel-value">{contact.phone}</span>
                    <a className="help-channel-link" href={telHref(contact.phone)}>{t("Gọi ngay")}<Icon name="arrow-right" size={16} /></a>
                  </li>
                )}
                {contact.address && (
                  <li className="help-channel">
                    <Icon name="location" size={20} />
                    <span className="help-channel-label">{t("Địa chỉ")}</span>
                    <span className="help-channel-value">{keepAddressTail(contact.address)}</span>
                    <a
                      className="help-channel-link"
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("Xem bản đồ")}<Icon name="arrow-right" size={16} />
                    </a>
                  </li>
                )}
                {contact.socialUrl && (
                  <li className="help-channel">
                    <Icon name="share" size={20} />
                    <span className="help-channel-label">{t("Mạng xã hội")}</span>
                    <span className="help-channel-value">{socialName(contact.socialUrl)}</span>
                    <a className="help-channel-link" href={contact.socialUrl} target="_blank" rel="noopener noreferrer nofollow">
                      {t("Mở trang")}<Icon name="arrow-right" size={16} />
                    </a>
                  </li>
                )}
              </ul>
              {contact.note && <p className="help-contact-note pre-line">{t(contact.note)}</p>}
            </>
          ) : (
            <p className="help-contact-lead">{keepWords(t("Thông tin liên hệ đang được cập nhật. Trong lúc chờ, bạn có thể dùng hộp hỏi đáp nhanh ở góc màn hình."))}</p>
          )}
        </section>
      </div>
    </main>
  );
}
