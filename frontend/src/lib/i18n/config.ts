/** Ngôn ngữ giao diện. Tiếng Việt là ngôn ngữ gốc; tiếng Anh dịch phần khung trang (xem `en.ts`). */
export const LOCALES = ["vi", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "vi";

/** Cookie lưu ngôn ngữ người dùng chọn ở footer (đọc được cả ở máy chủ khi render trang). */
export const LOCALE_COOKIE = "gm_lang";

export const LOCALE_NAMES: Record<Locale, string> = { vi: "Tiếng Việt", en: "English" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}
