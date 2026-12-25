import type { Locale } from "./config";
import { EN } from "./en";

export type TranslateParams = Record<string, string | number>;

/** Dịch một câu: khóa là chính câu tiếng Việt, chưa có bản dịch thì giữ nguyên tiếng Việt. */
export type Translator = (text: string, params?: TranslateParams) => string;

const DICTIONARIES: Partial<Record<Locale, Readonly<Record<string, string>>>> = { en: EN };

/** Thay `{tên}` trong câu bằng giá trị tương ứng. */
function interpolate(text: string, params?: TranslateParams): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match));
}

export function createTranslator(locale: Locale): Translator {
  const dictionary = DICTIONARIES[locale];
  return (text, params) => interpolate(dictionary?.[text] ?? text, params);
}

/** Dịch câu có số đếm: tiếng Anh cần số ít/số nhiều ("1 day" / "3 days"), tiếng Việt thì không. */
export function plural(t: Translator, count: number, one: string, other: string): string {
  return t(count === 1 ? one : other, { n: count });
}
