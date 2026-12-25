import Link from "next/link";
import { getT } from "@/lib/i18n/server";

type Crumb = { href?: string; label: string };

/** Đường dẫn phân cấp nhỏ ở đầu nội dung (vd. "Khám phá dự án / Giáo dục"); mục cuối là trang hiện tại. */
export async function Breadcrumbs({ items }: { items: Crumb[] }) {
  const t = await getT();
  return (
    <nav className="crumbs" aria-label={t("Đường dẫn")}>
      <ol>
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`}>
            {item.href && index < items.length - 1 ? (
              <Link href={item.href}>{t(item.label)}</Link>
            ) : (
              <span aria-current="page">{t(item.label)}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
