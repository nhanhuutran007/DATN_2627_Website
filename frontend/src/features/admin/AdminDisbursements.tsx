"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useManualRefundDialog } from "@/features/admin/ManualRefundDialog";
import { adminHref } from "@/features/admin/sections";
import { ApiError } from "@/lib/api";
import { disburseCampaign, fetchDisbursements, type DisbursementRow, type DisbursementState } from "@/lib/api/finance";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const STATE_LABEL: Record<DisbursementState, { label: string; tone: string }> = {
  ready: { label: "Chờ giải ngân", tone: "pending" },
  collecting: { label: "Đang thu tiền", tone: "dismissed" },
  disbursed: { label: "Đã giải ngân", tone: "resolved" },
};

/** Đã giải ngân nhưng có người ủng hộ trả muộn: cần chuyển bổ sung (hiện cả ở bộ lọc "Chờ giải ngân"). */
const LATE_LABEL = { label: "Cần chuyển bổ sung", tone: "pending" };

const COUNT_LABEL: Record<DisbursementState | "", string> = {
  ready: "chiến dịch chờ giải ngân",
  collecting: "chiến dịch đang chờ người ủng hộ thanh toán",
  disbursed: "chiến dịch đã giải ngân",
  "": "chiến dịch thành công",
};

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Giải ngân: Góp Mầm không giữ tiền của người dùng. Người ủng hộ trả cam kết (QR SePay) về tài khoản
 * Góp Mầm sau khi dự án đạt mục tiêu; hết hạn thanh toán thì admin gom tổng đã thu và chuyển khoản
 * tay MỘT lần cho chủ dự án, rồi ghi nhận mã giao dịch + chứng từ.
 */
export function AdminDisbursements() {
  const t = useT();
  const [manualDialog, openManual] = useManualRefundDialog();
  const [state, setState] = useState<DisbursementState | "">("ready");
  const [items, setItems] = useState<DisbursementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(notice, () => setNotice(null));

  const load = useCallback(async (next: DisbursementState | "") => {
    setLoading(true);
    try {
      setItems(await fetchDisbursements(next || undefined));
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không tải được danh sách giải ngân.")) });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    fetchDisbursements("ready")
      .then((rows) => active && setItems(rows))
      .catch((err: unknown) => active && setNotice({ tone: "error", text: errorText(err, t("Không tải được danh sách giải ngân.")) }))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [t]);

  const disburse = async (row: DisbursementRow) => {
    if (!row.payoutAccount) return;
    const amount = formatVnd(row.collected);
    const result = await openManual({
      title: t("Giải ngân cho “{title}”", { title: row.campaign.title }),
      amount,
      notesLabel: t("Ghi chú (lưu nhật ký)"),
      confirmLabel: t("Đã chuyển khoản — ghi nhận giải ngân"),
      bank: row.payoutAccount,
      transferCode: null,
    });
    if (!result) return;
    setBusy(row.campaign.id);
    setNotice(null);
    try {
      await disburseCampaign(row.campaign.id, {
        transferReference: result.transferReference,
        adminNotes: result.notes,
        ...(result.proofMediaId ? { proofMediaId: result.proofMediaId } : {}),
      });
      await load(state);
      setNotice({ tone: "ok", text: t("Đã ghi nhận chuyển {amount} cho {name} (mã {transferReference}).", { amount, name: row.owner.name, transferReference: result.transferReference }) });
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không ghi nhận được giải ngân.")) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {manualDialog}
      <section className="admin-card risk-card" id="giai-ngan">
        <div className="card-heading">
          <div>
            <p className="eyebrow">{t("Tài chính")}</p>
            <h2>{items.length} {t(COUNT_LABEL[state])}</h2>
          </div>
        </div>
        <p className="hint">
          {t("Mỗi chiến dịch thành công được giải ngân một lần, sau khi mọi cam kết đã thanh toán hoặc hết hạn trả. Chuyển khoản tay từ tài khoản Góp Mầm tới tài khoản chủ dự án đã khai báo, rồi nhập mã giao dịch.")}
        </p>
        <div className="admin-filter-bar">
          <select
            className="filter-button"
            aria-label={t("Lọc theo trạng thái giải ngân")}
            value={state}
            onChange={(event) => {
              const next = event.target.value as DisbursementState | "";
              setState(next);
              void load(next);
            }}
          >
            <option value="ready">{t("Chờ giải ngân")}</option>
            <option value="collecting">{t("Đang thu tiền")}</option>
            <option value="disbursed">{t("Đã giải ngân")}</option>
            <option value="">{t("Tất cả")}</option>
          </select>
        </div>
        {notice && (
          <p className={notice.tone === "ok" ? "admin-notice" : "admin-notice error"} role={notice.tone === "ok" ? "status" : "alert"}>
            {t(notice.text)}
          </p>
        )}
        <div className="risk-list">
          {loading ? (
            <article><p className="table-muted" role="status">{t("Đang tải…")}</p></article>
          ) : items.length === 0 ? (
            <article>
              <p className="table-muted">{state === "ready" ? t("Không có chiến dịch nào chờ giải ngân.") : t("Không có chiến dịch nào ở trạng thái này.")}</p>
            </article>
          ) : (
            items.map((row) => {
              const lateExtra = row.lateCollected;
              const label = lateExtra > 0 ? LATE_LABEL : STATE_LABEL[row.state];
              return (
                <article key={row.campaign.id}>
                  <span className={`report-status ${label.tone}`}>{t(label.label)}</span>
                  <div>
                    <div className="request-head">
                      <h3><a href={`/du-an/${row.campaign.id}`} target="_blank" rel="noreferrer">{t(row.campaign.title)}</a></h3>
                      <strong className="request-amount num">{formatVnd(row.disbursement?.amount ?? row.collected)}</strong>
                    </div>
                    <ul className="request-meta">
                      <li><span>{t("Chủ dự án")}</span> {row.owner.name} · {row.owner.email}</li>
                      <li><span>{t("Kết thúc")}</span> {formatDateTime(row.campaign.endDate)}</li>
                      <li><span>{t("Đã thu")}</span> {formatVnd(row.collected)} ({row.paidCount} {t("khoản)")}</li>
                      {row.outstandingCount > 0 && (
                        <li><span>{t("Chưa thanh toán")}</span> {formatVnd(row.outstanding)} ({row.outstandingCount} {t("cam kết)")}</li>
                      )}
                    </ul>
                    {row.disbursement ? (
                      <small>
                        <b>{t("Đã chuyển")}</b> {formatDateTime(row.disbursement.disbursedAt)} {t("tới")} {row.disbursement.bankName}{" "}
                        <span className="mono">{row.disbursement.bankAccountNumber}</span> {t("· mã")} <span className="mono">{row.disbursement.transferReference}</span>
                        {row.disbursement.proofUrl && <> · <a href={row.disbursement.proofUrl} target="_blank" rel="noreferrer">{t("chứng từ")}</a></>}
                      </small>
                    ) : row.payoutAccount ? (
                      <div className="refund-bank-info">
                        <span className="refund-manual-tag">{t("Chuyển khoản tới")}</span>
                        <dl className="bank-grid">
                          <div><dt>{t("Ngân hàng")}</dt><dd>{row.payoutAccount.bankName}</dd></div>
                          <div><dt>{t("Số tài khoản")}</dt><dd className="mono">{row.payoutAccount.bankAccountNumber}</dd></div>
                          <div><dt>{t("Chủ tài khoản")}</dt><dd>{row.payoutAccount.bankAccountName}</dd></div>
                        </dl>
                      </div>
                    ) : (
                      <small className="form-error">{t("Chủ dự án chưa khai báo tài khoản nhận tiền.")}</small>
                    )}
                    {!row.disbursement && row.openHighRisks > 0 && (
                      <small className="form-error">
                        {t("Còn")} {row.openHighRisks} {t("cảnh báo rủi ro mức Cao chưa xử lý —")}{" "}
                        <Link href={adminHref("rui-ro")}>{t("xem xét ở trang Cảnh báo rủi ro")}</Link> {t("trước khi giải ngân.")}
                      </small>
                    )}
                    {!row.disbursement && row.organizationHold && (
                      <small className="form-error">
                        {t(row.organizationHold)}{" "}
                        <Link href={adminHref("to-chuc")}>{t("Xem ở trang Tổ chức")}</Link>
                      </small>
                    )}
                    {lateExtra > 0 && (
                      <small className="form-error">
                        {t("Có")} {formatVnd(lateExtra)} ({row.lateCount} {t("khoản)")} {t("thanh toán muộn sau lần giải ngân — cần chuyển bổ sung ngoài hệ thống.")}
                      </small>
                    )}
                  </div>
                  <div className="risk-actions">
                    {row.state === "ready" && (
                      <button
                        className="resolve"
                        type="button"
                        disabled={busy === row.campaign.id || !row.payoutAccount || row.openHighRisks > 0 || Boolean(row.organizationHold)}
                        title={
                          !row.payoutAccount
                            ? t("Chờ chủ dự án khai báo tài khoản nhận tiền")
                            : row.openHighRisks > 0
                              ? t("Xử lý cảnh báo rủi ro mức Cao trước khi giải ngân")
                              : row.organizationHold
                                ? t(row.organizationHold)
                                : undefined
                        }
                        onClick={() => disburse(row)}
                      >
                        {t("Đã chuyển khoản")}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}
