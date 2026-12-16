"use client";

import { useEffect, useState } from "react";

import { fetchCampaignLedger, type CampaignLedger as Ledger, type LedgerEntry } from "@/lib/api/donations";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type CampaignLedgerProps = {
  campaignId: string;
  /** "recent": mới nhất trước; "top": số tiền lớn nhất trước. */
  sort?: "recent" | "top";
};

/** Số dòng hiển thị ban đầu; bấm "Xem tất cả" để tải tối đa FULL_ROWS (giới hạn của API). */
const PREVIEW_ROWS = 10;
const FULL_ROWS = 50;

const STATUS_LABEL: Record<LedgerEntry["status"], string> = {
  pledged: "Đang cam kết",
  awaiting_payment: "Chờ thanh toán",
  completed: "Đã thu",
};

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
    return (
      <p className="empty-line">
        {ledger.summary.phase === "released"
          ? t("Dự án không đạt mục tiêu nên mọi cam kết đã được hủy, không ai bị trừ tiền.")
          : t("Chưa có cam kết ủng hộ nào.")}
      </p>
    );
  }

  const { summary } = ledger;
  return (
    <>
      <dl className="ledger-summary">
        <div><dt>{t("Đã cam kết")}</dt><dd className="num">{formatVnd(summary.committedAmount)}</dd></div>
        <div><dt>{t("Đã thu")}</dt><dd className="num">{formatVnd(summary.collectedAmount)}</dd></div>
      </dl>
      {summary.phase === "pledging" && (
        <p className="fineprint">{t("Tiền chỉ được thu khi dự án kết thúc và đạt mục tiêu.")}</p>
      )}
      <div className="table-wrap fade-swap">
        <table className="plain-table ledger-table">
          <caption className="sr-only">{sort === "top" ? t("Các khoản cam kết ủng hộ, lớn nhất trước") : t("Các khoản cam kết ủng hộ, mới nhất trước")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("Thời điểm cam kết")}</th>
              <th scope="col">{t("Người ủng hộ")}</th>
              <th scope="col" className="num">{t("Số tiền")}</th>
              <th scope="col">{t("Trạng thái")}</th>
              <th scope="col">{t("Tham chiếu")}</th>
            </tr>
          </thead>
          <tbody>
            {ledger.items.map((entry) => (
              <tr key={entry.id}>
                <td className="mono nowrap">{formatDateTime(entry.pledgedAt)}</td>
                <td>{entry.donorName ?? <i>{t("Ẩn danh")}</i>}</td>
                <td className="num">{formatVnd(entry.amount)}</td>
                <td>
                  <span className={`ledger-status ledger-status-${entry.status}`}>{t(STATUS_LABEL[entry.status])}</span>
                  {entry.completedAt && <small className="ledger-paid-at">{formatDateTime(entry.completedAt)}</small>}
                </td>
                <td className="mono">{entry.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!expanded && ledger.total > ledger.items.length && (
        <button className="button button-outline button-sm ledger-more" type="button" onClick={() => setExpanded(true)}>
          {t("Xem tất cả {n} khoản", { n: ledger.total.toLocaleString("vi-VN") })}
        </button>
      )}
      <p className="fineprint">
        {t("Hiển thị {shown} / {total} khoản ủng hộ. Mã tham chiếu được rút gọn; người chọn ẩn danh không hiện tên.", { shown: ledger.items.length, total: ledger.total })}
      </p>
    </>
  );
}
