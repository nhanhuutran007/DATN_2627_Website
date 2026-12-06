"use client";

import { useEffect, useState } from "react";

import { fetchCampaignLedger, type CampaignLedger as Ledger } from "@/lib/api/donations";
import { formatDateTime, formatVnd, paymentMethodLabel } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type CampaignLedgerProps = {
  campaignId: string;
  /** "recent": mới nhất trước; "top": số tiền lớn nhất trước. */
  sort?: "recent" | "top";
};

/** Số dòng hiển thị ban đầu; bấm "Xem tất cả" để tải tối đa FULL_ROWS (giới hạn của API). */
const PREVIEW_ROWS = 10;
const FULL_ROWS = 50;

export function CampaignLedger({ campaignId, sort = "recent" }: CampaignLedgerProps) {
  const t = useT();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchCampaignLedger(campaignId, expanded ? FULL_ROWS : PREVIEW_ROWS, sort)
      .then((result) => {
        if (active) setLedger(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, expanded, sort]);

  if (failed) return <p className="empty-line">{t("Không tải được sổ cái giao dịch.")}</p>;
  if (!ledger) return <p className="empty-line" aria-live="polite">{t("Đang tải sổ cái…")}</p>;
  if (ledger.items.length === 0) {
    return <p className="empty-line">{t("Chưa có khoản ủng hộ nào được xác nhận.")}</p>;
  }

  return (
    <>
      <div className="table-wrap fade-swap">
        <table className="plain-table ledger-table">
          <caption className="sr-only">{sort === "top" ? t("Các khoản ủng hộ đã được xác nhận, lớn nhất trước") : t("Các khoản ủng hộ đã được xác nhận, mới nhất trước")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("Thời điểm xác nhận")}</th>
              <th scope="col">{t("Người ủng hộ")}</th>
              <th scope="col">{t("Kênh")}</th>
              <th scope="col" className="num">{t("Số tiền")}</th>
              <th scope="col">{t("Tham chiếu")}</th>
            </tr>
          </thead>
          <tbody>
            {ledger.items.map((entry) => (
              <tr key={entry.id}>
                <td className="mono nowrap">{formatDateTime(entry.completedAt)}</td>
                <td>{entry.donorName ?? <i>{t("Ẩn danh")}</i>}</td>
                <td>{paymentMethodLabel(entry.paymentMethod)}</td>
                <td className="num">
                  {formatVnd(entry.amount)}
                  {entry.status === "pledged" && <small className="ledger-pledged">{t("cam kết · chưa thanh toán")}</small>}
                </td>
                <td className="mono">{entry.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!expanded && ledger.total > ledger.items.length && (
        <button className="button button-outline button-sm ledger-more" type="button" onClick={() => setExpanded(true)}>
          {t("Xem tất cả {n} giao dịch", { n: ledger.total.toLocaleString("vi-VN") })}
        </button>
      )}
      <p className="fineprint">
        {t("Hiển thị {shown} / {total} giao dịch đã xác nhận. Mã tham chiếu được rút gọn; người chọn ẩn danh không hiện tên.", { shown: ledger.items.length, total: ledger.total })}
      </p>
    </>
  );
}
