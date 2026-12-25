import Link from "next/link";

import { jsonLdString } from "@/lib/json-ld";
import { getT } from "@/lib/i18n/server";

type Crumb = { href?: string; label: string };

type DocHeaderProps = {
  eyebrow?: string;
  title: string;
  crumbs: Crumb[];
  children?: React.ReactNode;
};

/**
 * Đầu trang dạng tài liệu (trợ giúp, chính sách): nền sáng, chữ lớn, không ảnh nền,
 * giữ breadcrumb và schema BreadcrumbList như PageBanner.
 */
export async function DocHeader({ eyebrow, title, crumbs, children }: DocHeaderProps) {
  const t = await getT();
  const jsonLd = {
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
    <section className="doc-header">
      <div className="container doc-header-inner">
        <nav className="doc-crumbs" aria-label={t("Vị trí trang")}>
          {crumbs.map((crumb, index) => (
            <span key={crumb.label}>
              {crumb.href ? <Link href={crumb.href}>{t(crumb.label)}</Link> : <span aria-current="page">{t(crumb.label)}</span>}
              {index < crumbs.length - 1 && <span aria-hidden="true"> / </span>}
            </span>
          ))}
        </nav>
        {eyebrow && <p className="doc-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {children}
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
    </section>
  );
}
