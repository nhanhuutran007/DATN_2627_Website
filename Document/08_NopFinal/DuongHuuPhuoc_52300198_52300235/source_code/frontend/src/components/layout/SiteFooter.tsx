import Link from "next/link";

import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { LogoMark } from "@/components/ui/LogoMark";
import { getT } from "@/lib/i18n/server";

type FooterLink = { href: string; label: string };

const COLUMNS: Array<{ id: string; title: string; links: FooterLink[] }> = [
  {
    id: "footer-ung-ho",
    title: "Ủng hộ",
    links: [
      { href: "/du-an", label: "Khám phá dự án" },
      { href: "/to-chuc", label: "Tổ chức đã xác minh" },
      ...["Giáo dục", "Môi trường", "Y tế", "Khởi nghiệp"].map((name) => ({
        href: `/du-an?category=${encodeURIComponent(name)}`,
        label: name,
      })),
    ],
  },
  {
    id: "footer-gay-quy",
    title: "Gây quỹ",
    links: [
      { href: "/tao-chien-dich", label: "Tạo chiến dịch" },
      { href: "/bat-dau-gay-quy", label: "Cách bắt đầu gây quỹ" },
      { href: "/gay-quy-cho-to-chuc", label: "Gây quỹ cho tổ chức" },
      { href: "/danh-cho-to-chuc", label: "Dành cho tổ chức" },
      { href: "/dashboard", label: "Trang của tôi" },
    ],
  },
  {
    id: "footer-gioi-thieu",
    title: "Giới thiệu",
    links: [
      { href: "/#quy-trinh", label: "Cách hoạt động" },
      { href: "/#minh-bach", label: "Cam kết minh bạch" },
      { href: "/lien-he", label: "Liên hệ hỗ trợ" },
      { href: "/nguon-anh", label: "Nguồn ảnh" },
      { href: "/chinh-sach-bao-mat", label: "Quyền riêng tư" },
    ],
  },
  {
    id: "footer-tai-khoan",
    title: "Tài khoản",
    links: [
      { href: "/dang-nhap", label: "Đăng nhập" },
      { href: "/dang-ky", label: "Đăng ký" },
      { href: "/ho-so", label: "Cài đặt tài khoản" },
    ],
  },
];

/** Footer gọn: 4 cột liên kết, dòng dưới có logo, ô chọn ngôn ngữ và bản quyền. */
export async function SiteFooter() {
  const t = await getT();
  return (
    <footer className="site-footer">
      <div className="container footer-cols">
        {COLUMNS.map((column) => (
          <nav key={column.id} aria-labelledby={column.id}>
            <h2 id={column.id}>{t(column.title)}</h2>
            <ul>
              {column.links.map((link) => (
                <li key={link.href + link.label}>
                  <Link href={link.href}>{t(link.label)}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container footer-bottom">
        <div className="footer-bottom-row">
          <Link className="logo footer-logo" href="/" aria-label={t("Góp Mầm – Trang chủ")}>
            <LogoMark className="logo-mark" />
            <span className="logo-text">{t("GÓP")} <b>{t("MẦM")}</b></span>
          </Link>
          <LanguageSwitcher />
        </div>
        <p className="footer-copy">{t("© 2026 Góp Mầm")}</p>
      </div>
    </footer>
  );
}
