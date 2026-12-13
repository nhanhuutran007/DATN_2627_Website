"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";

import { Icon } from "@/components/ui/Icon";
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, type Locale } from "@/lib/i18n/config";
import { useLocale, useT } from "@/lib/i18n/client";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Lưu ngôn ngữ vào cookie (máy chủ đọc khi render) và cập nhật thuộc tính lang của trang. */
function persistLocale(next: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  document.documentElement.lang = next;
}

/**
 * Chọn ngôn ngữ ở footer: lưu vào cookie rồi tải lại dữ liệu trang để máy chủ render đúng ngôn ngữ.
 * Đường dẫn giữ nguyên, nội dung do người dùng viết (câu chuyện dự án…) vẫn giữ tiếng Việt.
 * Dùng danh sách tự vẽ (mở lên trên, cùng kiểu menu của header) thay cho <select> gốc của trình duyệt.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useT();
  const router = useRouter();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Bấm ra ngoài thì đóng; mở ra thì đưa focus vào ngôn ngữ đang chọn.
  useEffect(() => {
    if (!open) return;
    optionRefs.current[LOCALES.indexOf(locale)]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, locale]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const choose = (next: Locale) => {
    close(true);
    if (next === locale) return;
    persistLocale(next);
    startTransition(() => router.refresh());
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = optionRefs.current.findIndex((node) => node === document.activeElement);
    const last = LOCALES.length - 1;
    const move = (index: number) => {
      event.preventDefault();
      optionRefs.current[index]?.focus();
    };
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") move(current >= last ? 0 : current + 1);
    else if (event.key === "ArrowUp") move(current <= 0 ? last : current - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(last);
    else if (event.key === "Tab") setOpen(false);
  };

  return (
    <div className="footer-locale" ref={rootRef}>
      <button
        ref={buttonRef}
        className="footer-locale-button"
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t("Ngôn ngữ: {name}", { name: LOCALE_NAMES[locale] })}
        disabled={pending}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="globe" size={16} />
        <span>{LOCALE_NAMES[locale]}</span>
        <Icon name="chevron-down" size={14} className={open ? "gh-caret is-open" : "gh-caret"} />
      </button>
      {open && (
        <div className="footer-locale-menu" id={menuId} onKeyDown={onMenuKey}>
          <p className="footer-locale-title">{t("Ngôn ngữ")}</p>
          <ul>
            {LOCALES.map((value, index) => {
              const selected = value === locale;
              return (
                <li key={value}>
                  <button
                    ref={(node) => {
                      optionRefs.current[index] = node;
                    }}
                    className={selected ? "footer-locale-option is-selected" : "footer-locale-option"}
                    type="button"
                    lang={value}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => choose(value)}
                  >
                    <span>{LOCALE_NAMES[value]}</span>
                    {selected && <Icon name="check" size={16} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
