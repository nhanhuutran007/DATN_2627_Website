"use client";

import Image from "next/image";

import { resolveMediaUrl } from "@/lib/api";
import { deliveryLabel, isRewardAvailable, type RewardTier } from "@/lib/api/rewards";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type RewardOptionProps = {
  /** `null` = lựa chọn "Ủng hộ không nhận quà". */
  tier: RewardTier | null;
  checked: boolean;
  onSelect: () => void;
};

/**
 * Một hàng chọn quà ở trang ủng hộ, theo bước chọn quà của Kickstarter: ô chọn, ảnh nhỏ (nếu có),
 * tên và mức tối thiểu cùng hàng (giá luôn sát phải), mô tả ngắn tối đa 2 dòng, một dòng thông tin phụ.
 */
export function RewardOption({ tier, checked, onSelect }: RewardOptionProps) {
  const t = useT();
  const available = tier ? isRewardAvailable(tier) : true;
  const className = `reward-row${checked ? " is-selected" : ""}${available ? "" : " is-unavailable"}`;

  if (!tier) {
    return (
      <label className={className}>
        <input type="radio" name="reward" value="" checked={checked} onChange={onSelect} />
        <span className="reward-row-body">
          <span className="reward-row-head"><b>{t("Ủng hộ không nhận quà")}</b></span>
          <span className="reward-row-desc">{t("Ủng hộ vì bạn tin vào dự án.")}</span>
        </span>
      </label>
    );
  }

  const delivery = deliveryLabel(tier.estimatedDelivery);
  const soldOut = tier.remaining === 0;
  const meta = [
    delivery ? t("Dự kiến giao {date}", { date: delivery }) : null,
    soldOut
      ? t("Đã hết suất")
      : tier.quantityLimit !== null
        ? t("Còn {left}/{limit} suất", { left: tier.remaining ?? 0, limit: tier.quantityLimit })
        : null,
    !available && !soldOut ? t("Ngừng nhận") : null,
  ].filter(Boolean);

  return (
    <label className={className}>
      <input type="radio" name="reward" value={tier.id} checked={checked} disabled={!available} onChange={onSelect} />
      {tier.imageUrl && (
        <span className="reward-row-thumb">
          <Image src={resolveMediaUrl(tier.imageUrl)} alt="" fill sizes="64px" unoptimized />
        </span>
      )}
      <span className="reward-row-body">
        <span className="reward-row-head">
          <b>{t(tier.title)}</b>
          <span className="num">{formatVnd(tier.minAmount)}</span>
        </span>
        {tier.description && <span className="reward-row-desc">{t(tier.description)}</span>}
        {meta.length > 0 && <span className="reward-row-meta">{meta.join(" · ")}</span>}
      </span>
    </label>
  );
}
