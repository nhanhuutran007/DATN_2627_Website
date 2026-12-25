"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "./config";
import { createTranslator, type Translator } from "./translate";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

/** Đặt ở layout gốc: ngôn ngữ đọc từ cookie ở máy chủ nên trang hiện đúng ngôn ngữ ngay từ đầu. */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** Hàm dịch cho Client Component. */
export function useT(): Translator {
  const locale = useLocale();
  return useMemo(() => createTranslator(locale), [locale]);
}
