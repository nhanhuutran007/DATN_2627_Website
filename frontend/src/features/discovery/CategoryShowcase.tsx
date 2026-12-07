"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

import { campaignProgress, type Campaign } from "@/lib/data/campaigns";
import { coverFor } from "@/lib/covers";
import { useT } from "@/lib/i18n/client";

type CategoryShowcaseProps = {
  campaigns: Campaign[];
};

/** Lưới dự án có tab lọc theo lĩnh vực (chỉ những lĩnh vực đang có dự án). */
export function CategoryShowcase({ campaigns }: CategoryShowcaseProps) {
  const categories = useMemo(
    () => Array.from(new Set(campaigns.map((campaign) => campaign.category))),
    [campaigns],
  );
  const t = useT();
  const [active, setActive] = useState("");
  const shown = (active ? campaigns.filter((c) => c.category === active) : campaigns).slice(0, 6);

  return (
    <>
      <div className="tabs" role="tablist" aria-label={t("Lọc theo lĩnh vực")}>
        {["", ...categories].map((category) => (
          <button
            aria-selected={active === category}
            className="tab"
            key={category || "all"}
            role="tab"
            type="button"
            onClick={() => setActive(category)}
          >
            {category ? t(category) : t("Tất cả")}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="muted-center">{t("Chưa có dự án nào được phát hành.")}</p>
      ) : (
        // Khóa theo tab để lưới chạy lại hiệu ứng hiện dần khi đổi lĩnh vực, như kết quả lọc
        <div className="tile-grid results-enter" role="tabpanel" key={active || "all"}>
          {shown.map((campaign) => {
            const cover = coverFor(campaign);
            return (
              <Link className="tile" href={`/du-an/${campaign.slug}`} key={campaign.slug}>
                <Image src={cover.src} alt={t(cover.alt)} fill sizes="(max-width: 700px) 100vw, 33vw" unoptimized={!cover.illustrative} />
                <span className="tile-overlay">
                  <span className="tile-cat">{t(campaign.category)}</span>
                  <span className="tile-title">{t(campaign.title)}</span>
                  <span className="tile-pct">{t("Đã đạt {n}% mục tiêu", { n: campaignProgress(campaign) })}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
