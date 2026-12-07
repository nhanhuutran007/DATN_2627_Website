"use client";

import { MoneyInput } from "@/components/ui/MoneyInput";
import { ImageUploader } from "@/features/media/ImageUploader";
import { MAX_REWARD_ITEMS, MIN_REWARD_AMOUNT, type RewardTier, type RewardTierPayload } from "@/lib/api/rewards";
import { useT } from "@/lib/i18n/client";
import { createTranslator, type Translator } from "@/lib/i18n/translate";

/** Mặc định (không truyền `t`): thông báo tiếng Việt như cũ. */
const VI = createTranslator("vi");

export type DraftItem = { name: string; quantity: string };

export type DraftTier = {
  title: string;
  description: string;
  minAmount: string;
  limit: string;
  delivery: string;
  imageUrl: string;
  items: DraftItem[];
  /** Gửi tận nơi (hỏi địa chỉ) hay quà số/ghi danh. */
  shipping: boolean;
  /** Hạn chọn quà (yyyy-mm-dd), rỗng = đến hết chiến dịch. */
  until: string;
};

export const emptyTier: DraftTier = {
  title: "",
  description: "",
  minAmount: "",
  limit: "",
  delivery: "",
  imageUrl: "",
  items: [],
  shipping: true,
  until: "",
};

export const MAX_DRAFT_TIERS = 10;

const isBlank = (entry: DraftTier) =>
  !entry.title.trim() && !entry.description.trim() && !entry.minAmount && !entry.limit && !entry.delivery && !entry.imageUrl && entry.items.every((i) => !i.name.trim());

/** Mức quà đã lưu → bản nháp để sửa. */
export function tierToDraft(entry: RewardTier): DraftTier {
  return {
    title: entry.title,
    description: entry.description,
    minAmount: String(Number(entry.minAmount)),
    limit: entry.quantityLimit ? String(entry.quantityLimit) : "",
    delivery: entry.estimatedDelivery ? entry.estimatedDelivery.slice(0, 10) : "",
    imageUrl: entry.imageUrl ?? "",
    items: (entry.items ?? []).map((item) => ({ name: item.name, quantity: String(item.quantity) })),
    shipping: entry.requiresShipping ?? true,
    until: entry.availableUntil ? entry.availableUntil.slice(0, 10) : "",
  };
}

/** yyyy-mm-dd theo giờ địa phương (như ô `<input type="date">`). */
function toDateInput(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Ngày `value` (yyyy-mm-dd) cộng `days` ngày. */
function addDays(value: string, days: number) {
  const d = new Date(`${value}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toDateInput(d);
}

const formatDay = (value: string) => value.split("-").reverse().join("/");

/** Quà giao muộn nhất 2 năm sau khi kết thúc gây quỹ. */
const MAX_DELIVERY_DAYS = 730;

/**
 * Ràng buộc ngày theo thời gian gây quỹ (như Kickstarter): chỉ chọn quà trong lúc gây quỹ
 * (hạn chọn từ hôm nay tới ngày kết thúc), quà giao sau khi kết thúc (dự kiến giao từ ngày hôm sau).
 */
export type TierDateRules = {
  /** Ngày kết thúc gây quỹ (yyyy-mm-dd); rỗng = chưa chọn. */
  deadline?: string;
  /** Bắt buộc nhập ngày dự kiến giao (wizard tạo dự án, thêm mức mới). */
  requireDelivery?: boolean;
};

/** Khoảng ngày cho ô "Hạn chọn quà" và "Dự kiến giao". */
export function tierDateBounds(tier: Pick<DraftTier, "until">, rules: TierDateRules = {}) {
  const today = toDateInput(new Date());
  const deadline = rules.deadline || "";
  const deliveryFrom = deadline ? addDays(deadline, 1) : today;
  return {
    untilMin: today,
    untilMax: deadline || undefined,
    deliveryMin: tier.until && tier.until > deliveryFrom ? tier.until : deliveryFrom,
    deliveryMax: deadline ? addDays(deadline, MAX_DELIVERY_DAYS) : undefined,
  };
}

/** Kiểm tra các mức đã nhập (bỏ qua mức để trống hoàn toàn). Trả thông báo lỗi đầu tiên hoặc "". */
export function validateTiers(tiers: DraftTier[], rules: TierDateRules = {}, t: Translator = VI): string {
  for (const [i, tier] of tiers.entries()) {
    if (isBlank(tier)) continue;
    const label = tiers.length > 1 ? t("Mức quà {n}", { n: i + 1 }) : t("Mức quà");
    if (tier.title.trim().length < 3) return t("{label}: tên cần ít nhất 3 ký tự.", { label });
    if (tier.description.trim().length < 10) return t("{label}: mô tả phần quà cần ít nhất 10 ký tự.", { label });
    if (!(Number(tier.minAmount) >= MIN_REWARD_AMOUNT)) {
      return t("{label}: số tiền tối thiểu từ {amount}.", { label, amount: `${MIN_REWARD_AMOUNT.toLocaleString("vi-VN")}\u00A0₫` });
    }
    if (tier.limit && !(Number(tier.limit) >= 1 && Number.isInteger(Number(tier.limit)))) return t("{label}: số suất phải là số nguyên ≥ 1.", { label });
    for (const item of tier.items) {
      if (!item.name.trim()) continue;
      if (item.name.trim().length < 2) return t("{label}: tên món quà cần ít nhất 2 ký tự.", { label });
      const qty = Number(item.quantity || "1");
      if (!(Number.isInteger(qty) && qty >= 1 && qty <= 1000)) return t("{label}: số lượng mỗi món từ 1 đến 1000.", { label });
    }
    const bounds = tierDateBounds(tier, rules);
    if (tier.until) {
      if (tier.until < bounds.untilMin) return t("{label}: hạn chọn quà không được ở quá khứ.", { label });
      if (bounds.untilMax && tier.until > bounds.untilMax) {
        return t("{label}: hạn chọn quà không được muộn hơn ngày kết thúc gây quỹ ({date}).", { label, date: formatDay(bounds.untilMax) });
      }
    }
    if (!tier.delivery) {
      if (rules.requireDelivery) return t("{label}: vui lòng chọn thời gian dự kiến giao quà.", { label });
    } else if (rules.deadline) {
      if (tier.delivery < bounds.deliveryMin) {
        return t("{label}: dự kiến giao phải sau ngày kết thúc gây quỹ, từ {date} trở đi.", { label, date: formatDay(bounds.deliveryMin) });
      }
      if (bounds.deliveryMax && tier.delivery > bounds.deliveryMax) {
        return t("{label}: dự kiến giao không quá 2 năm sau khi kết thúc gây quỹ (muộn nhất {date}).", { label, date: formatDay(bounds.deliveryMax) });
      }
    }
  }
  return "";
}

/** Bản nháp → dữ liệu gửi API (hạn chọn quà tính hết ngày theo giờ Việt Nam). */
export function draftToPayload(entry: DraftTier, sortOrder?: number): RewardTierPayload {
  return {
    title: entry.title.trim(),
    description: entry.description.trim(),
    minAmount: Number(entry.minAmount),
    quantityLimit: entry.limit ? Number(entry.limit) : null,
    estimatedDelivery: entry.delivery || null,
    imageUrl: entry.imageUrl || null,
    items: entry.items
      .filter((item) => item.name.trim())
      .map((item) => ({ name: item.name.trim(), quantity: Number(item.quantity || "1") })),
    requiresShipping: entry.shipping,
    availableUntil: entry.until ? `${entry.until}T23:59:59+07:00` : null,
    ...(sortOrder !== undefined ? { sortOrder } : {}),
  };
}

export function tiersToPayloads(tiers: DraftTier[]): RewardTierPayload[] {
  return tiers.filter((entry) => !isBlank(entry)).map((entry, index) => draftToPayload(entry, index));
}

type FieldsProps = {
  tier: DraftTier;
  onChange: (tier: DraftTier) => void;
  /** Sau khi phát hành: số tiền tối thiểu không đổi được. */
  lockAmount?: boolean;
  /** Ràng buộc ngày theo thời gian gây quỹ. */
  dateRules?: TierDateRules;
};

/** Các trường của một mức quà kiểu Kickstarter (dùng trong wizard và trang quản lý). */
export function RewardTierFields({ tier, onChange, lockAmount = false, dateRules = {} }: FieldsProps) {
  const t = useT();
  const bounds = tierDateBounds(tier, dateRules);
  const set = <K extends keyof DraftTier>(key: K, value: DraftTier[K]) => onChange({ ...tier, [key]: value });
  const setItem = (index: number, patch: Partial<DraftItem>) =>
    set("items", tier.items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="reward-fields">
      <div className="field-row">
        <label className="field field-span-2">
          <span>{t("Tên mức quà")}</span>
          <input value={tier.title} maxLength={120} placeholder={t("Ví dụ: Bộ sổ tay và thư cảm ơn")} onChange={(e) => set("title", e.target.value)} />
        </label>
        <label className="field">
          <span>{t("Ủng hộ từ (VNĐ)")}</span>
          <MoneyInput value={tier.minAmount} placeholder={t("200.000đ")} disabled={lockAmount} onChange={(digits) => set("minAmount", digits)} />
          {lockAmount && <small className="hint">{t("Không đổi được sau khi phát hành.")}</small>}
        </label>
        <label className="field">
          <span>{t("Số suất")}</span>
          <input type="number" min={1} value={tier.limit} placeholder={t("Không giới hạn")} onChange={(e) => set("limit", e.target.value)} />
        </label>
        <label className="field field-span-4">
          <span>{t("Mô tả")}</span>
          <textarea rows={2} value={tier.description} maxLength={1000} placeholder={t("Lời cảm ơn và ý nghĩa của phần quà")} onChange={(e) => set("description", e.target.value)} />
        </label>
      </div>

      <fieldset className="reward-items-field">
        <legend>{t("Bao gồm")} <small>{t("(mỗi món một dòng)")}</small></legend>
        {tier.items.map((item, index) => (
          <div className="reward-item-row" key={index}>
            <input
              aria-label={t("Tên món {v1}", { v1: index + 1 })}
              value={item.name}
              maxLength={120}
              placeholder={t("Ví dụ: Sổ tay dự án")}
              onChange={(e) => setItem(index, { name: e.target.value })}
            />
            <input
              aria-label={t("Số lượng món {v1}", { v1: index + 1 })}
              type="number"
              min={1}
              max={1000}
              value={item.quantity}
              placeholder="1"
              onChange={(e) => setItem(index, { quantity: e.target.value })}
            />
            <button className="link-danger" type="button" onClick={() => set("items", tier.items.filter((_, i) => i !== index))}>
              {t("Xóa")}<span className="sr-only"> {t("món")} {index + 1}</span>
            </button>
          </div>
        ))}
        {tier.items.length < MAX_REWARD_ITEMS && (
          <button className="button button-outline button-sm" type="button" onClick={() => set("items", [...tier.items, { name: "", quantity: "1" }])}>
            {t("+ Thêm món")}
          </button>
        )}
      </fieldset>

      <div className="field-row">
        <label className="field">
          <span>{t("Hạn chọn quà")}</span>
          <input type="date" min={bounds.untilMin} max={bounds.untilMax} value={tier.until} onChange={(e) => set("until", e.target.value)} />
          <small className="hint">
            {bounds.untilMax ? t("Bỏ trống = đến hết ngày kết thúc ({v1})", { v1: formatDay(bounds.untilMax) }) : t("Bỏ trống = đến hết thời gian gây quỹ")}
          </small>
        </label>
        <label className="field">
          <span>{t("Dự kiến giao")}{dateRules.requireDelivery && <span className="required-mark" aria-hidden="true"> *</span>}</span>
          <input
            type="date"
            min={dateRules.deadline ? bounds.deliveryMin : undefined}
            max={bounds.deliveryMax}
            value={tier.delivery}
            onChange={(e) => set("delivery", e.target.value)}
          />
          <small className="hint">
            {dateRules.deadline ? t("Sau khi kết thúc gây quỹ, từ {v1}", { v1: formatDay(bounds.deliveryMin) }) : t("Sau khi kết thúc gây quỹ")}
          </small>
        </label>
        <fieldset className="field field-span-2 reward-shipping">
          <legend>{t("Hình thức nhận quà")}</legend>
          <label>
            <input type="radio" checked={tier.shipping} onChange={() => set("shipping", true)} />
            <span>{t("Gửi tận nơi")} <small>{t("— hỏi tên, số điện thoại, địa chỉ người nhận")}</small></span>
          </label>
          <label>
            <input type="radio" checked={!tier.shipping} onChange={() => set("shipping", false)} />
            <span>{t("Không cần giao")} <small>{t("— quà số, ghi danh, thư điện tử")}</small></span>
          </label>
        </fieldset>
      </div>

      <ImageUploader label={t("Ảnh phần quà (không bắt buộc)")} value={tier.imageUrl} purpose="campaign_image" onChange={(url) => set("imageUrl", url)} />
    </div>
  );
}

type Props = {
  tiers: DraftTier[];
  onChange: (tiers: DraftTier[]) => void;
  dateRules?: TierDateRules;
};

/** Soạn danh sách mức ủng hộ & phần quà (dùng trong wizard tạo dự án). */
export function RewardTiersEditor({ tiers, onChange, dateRules }: Props) {
  const t = useT();
  return (
    <div className="reward-editor">
      <h3>{t("Mức ủng hộ & phần quà")} <small>{t("(tùy chọn)")}</small></h3>
      <p className="hint">
        {t("Mỗi mức nêu rõ số tiền, các món bao gồm, thời gian dự kiến giao và hình thức nhận quà. Sau khi dự án phát hành, số tiền tối thiểu của mỗi mức không thay đổi được để giữ đúng cam kết với người đã ủng hộ.")}
      </p>
      {tiers.map((tier, index) => (
        <fieldset className="milestone" key={index}>
          <legend>{t("Mức quà")} {index + 1}</legend>
          <RewardTierFields tier={tier} dateRules={dateRules} onChange={(next) => onChange(tiers.map((entry, i) => (i === index ? next : entry)))} />
          <button className="link-danger" type="button" onClick={() => onChange(tiers.filter((_, i) => i !== index))}>
            {t("Xóa mức này")}
          </button>
        </fieldset>
      ))}
      {tiers.length < MAX_DRAFT_TIERS && (
        <div className="milestone-foot">
          <button className="button button-outline" type="button" onClick={() => onChange([...tiers, { ...emptyTier, items: [] }])}>
            {t("+ Thêm mức quà")}
          </button>
        </div>
      )}
    </div>
  );
}
