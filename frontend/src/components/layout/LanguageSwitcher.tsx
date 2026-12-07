"use client";

import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";

import { Icon } from "@/components/ui/Icon";
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, isLocale } from "@/lib/i18n/config";
import { useLocale, useT } from "@/lib/i18n/client";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Chọn ngôn ngữ ở footer: lưu vào cookie rồi tải lại dữ liệu trang để máy chủ render đúng ngôn ngữ.
 * Đường dẫn giữ nguyên, nội dung do người dùng viết (câu chuyện dự án…) vẫn giữ tiếng Việt.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useT();
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();

  return (
    <div className="footer-locale">
      <Icon name="globe" size={16} />
      <label className="sr-only" htmlFor={id}>{t("Ngôn ngữ")}</label>
      <select
        id={id}
        className="footer-locale-select"
        value={locale}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value;
          if (!isLocale(next)) return;
          document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
          document.documentElement.lang = next;
          startTransition(() => router.refresh());
        }}
      >
        {LOCALES.map((value) => (
          <option key={value} value={value}>
            {t(LOCALE_NAMES[value])}
          </option>
        ))}
      </select>
    </div>
  );
}
