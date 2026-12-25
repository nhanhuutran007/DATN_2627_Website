import { cookies } from "next/headers";

import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./config";
import { createTranslator, type Translator } from "./translate";

/** Ngôn ngữ của yêu cầu hiện tại (cookie `gm_lang`), mặc định tiếng Việt. */
export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Hàm dịch cho Server Component. */
export async function getT(): Promise<Translator> {
  return createTranslator(await getLocale());
}
