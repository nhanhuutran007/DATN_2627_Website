"use client";

import { useEffect, useState } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { ApiError, resolveMediaUrl } from "@/lib/api";
import {
  BANK_CHANGE_STATUS_LABEL,
  fetchAdminBankChanges,
  reviewBankChange,
  type BankAccount,
  type BankChangeRequest,
  type BankChangeStatus,
} from "@/lib/api/organizations";
import { useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const MIN_NOTES = 10;

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

function AccountFacts({ title, account, highlight }: { title: string; account: BankAccount | null; highlight?: boolean }) {
  const t = useT();
  return (
    <div className={highlight ? "is-new" : undefined}>
      <b>{title}</b>
      {account ? (
        <dl>
          <dt>{t("Ngân hàng")}</dt>
          <dd>{account.bankName}</dd>
          <dt>{t("Số tài khoản")}</dt>
          <dd>{account.bankAccountNumber}</dd>
          <dt>{t("Chủ tài khoản")}</dt>
          <dd>{account.bankAccountName}</dd>
        </dl>
      ) : (
        <p className="table-muted">{t("Chưa khai báo")}</p>
      )}
    </div>
  );
}

/**
 * Yêu cầu đổi tài khoản ngân hàng của tổ chức: admin so tài khoản cũ/mới, xem văn bản đề nghị có dấu của tổ
 * chức rồi duyệt (cần OTP) hoặc từ chối có lý do. Duyệt thì mọi dự án chưa giải ngân của tổ chức chuyển sang
 * tài khoản mới; trong lúc chờ, các dự án đó tạm khóa giải ngân.
 */
export function OrganizationBankChangeReview() {
  const t = useT();
  const dialog = useDialog();
  const [status, setStatus] = useState<BankChangeStatus>("pending");
  const [items, setItems] = useState<BankChangeRequest[] | null>(null);
  const [requestKey, setRequestKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(notice, () => setNotice(null));

  useEffect(() => {
    let active = true;
    fetchAdminBankChanges(status)
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((err: unknown) => {
        if (active) setNotice({ tone: "error", text: errorText(err, t("Không tải được yêu cầu đổi tài khoản.")) });
      });
    return () => {
      active = false;
    };
  }, [status, requestKey, t]);

  const decide = async (change: BankChangeRequest, decision: "approved" | "rejected") => {
    let notes: string | undefined;
    if (decision === "approved") {
      const ok = await dialog.confirm({
        title: t("Duyệt đổi tài khoản"),
        message: (
          <>
            {t("Đã đối chiếu văn bản đề nghị của")} <b>{change.organization.name}</b>
            {t("? Tài khoản tổ chức và tài khoản nhận tiền của mọi dự án chưa giải ngân sẽ đổi sang")}{" "}
            <b>{change.newAccount.bankName} {change.newAccount.bankAccountNumber}</b>.
          </>
        ),
        confirmLabel: t("Duyệt"),
      });
      if (!ok) return;
    } else {
      const result = await dialog.prompt({
        title: t("Từ chối đổi tài khoản: {name}", { name: change.organization.name }),
        message: t("Người đại diện sẽ thấy lý do; tổ chức tiếp tục dùng tài khoản cũ và việc giải ngân được mở lại."),
        label: t("Lý do (lưu nhật ký thao tác)"),
        placeholder: t("VD: Văn bản đề nghị không có dấu của tổ chức…"),
        minLength: MIN_NOTES,
        maxLength: 1000,
        confirmLabel: t("Từ chối"),
        tone: "danger",
      });
      if (!result) return;
      notes = result.value.trim();
    }
    setBusy(change.id);
    setNotice(null);
    try {
      const saved = await reviewBankChange(change.id, decision, notes);
      setNotice({
        tone: "ok",
        text:
          decision === "approved"
            ? t("Đã đổi tài khoản của “{name}”; {n} dự án chưa giải ngân đã chuyển sang tài khoản mới.", {
                name: change.organization.name,
                n: saved.syncedCampaigns,
              })
            : t("Đã từ chối yêu cầu của “{name}”.", { name: change.organization.name }),
      });
      setRequestKey((key) => key + 1);
    } catch (err) {
      setNotice({ tone: "error", text: errorText(err, t("Không lưu được quyết định.")) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="admin-card admin-table-card" id="doi-tai-khoan-to-chuc">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t("Tổ chức")}</p>
          <h2>{t("Yêu cầu đổi tài khoản ngân hàng")}</h2>
        </div>
        <select
          className="filter-button"
          aria-label={t("Lọc theo trạng thái")}
          value={status}
          onChange={(event) => {
            setItems(null);
            setStatus(event.target.value as BankChangeStatus);
          }}
        >
          <option value="pending">{t("Chờ duyệt")}</option>
          <option value="approved">{t("Đã duyệt")}</option>
          <option value="rejected">{t("Không được duyệt")}</option>
          <option value="cancelled">{t("Đã hủy")}</option>
        </select>
      </div>
      <div className="admin-policy">
        <Icon name="shield" size={22} />
        <p>
          <b>{t("Đổi nơi nhận tiền là cách chiếm tiền phổ biến")}</b>
          <span>{t("Đối chiếu văn bản đề nghị (chữ ký, dấu, tài khoản mới đứng tên tổ chức) và nên gọi xác nhận qua số điện thoại của tổ chức trước khi duyệt. Trong lúc chờ, các dự án của tổ chức tạm khóa giải ngân.")}</span>
        </p>
      </div>
      {notice && (
        <p className={notice.tone === "ok" ? "admin-notice" : "form-error"} role={notice.tone === "ok" ? "status" : "alert"}>{notice.text}</p>
      )}
      {items === null ? (
        <p className="table-muted">{t("Đang tải…")}</p>
      ) : items.length === 0 ? (
        <p className="table-muted">{t("Không có yêu cầu nào.")}</p>
      ) : (
        <div className="risk-list">
          {items.map((change) => (
            <article key={change.id}>
              <div className="org-review-detail">
                <div>
                  <h3>
                    {change.organization.name}{" "}
                    <span className={`tag ${BANK_CHANGE_STATUS_LABEL[change.status].tone}`}>{t(BANK_CHANGE_STATUS_LABEL[change.status].label)}</span>
                  </h3>
                  <p className="table-cell-note">
                    {t("Người gửi:")} {change.requester?.name ?? "—"} ({change.requester?.email ?? "—"}) · {t("Email tổ chức:")} {change.organization.email} ·{" "}
                    {new Date(change.createdAt).toLocaleString("vi-VN")}
                  </p>
                  {change.organization.contactChangedAt &&
                    new Date(change.createdAt).getTime() - new Date(change.organization.contactChangedAt).getTime() < 30 * 86_400_000 && (
                      <p className="form-error">
                        {t("Cảnh báo: tổ chức đổi email hoặc số điện thoại liên hệ ngày {date}, chưa đầy 30 ngày trước yêu cầu này. Xác minh qua liên hệ cũ trước khi duyệt.", {
                          date: new Date(change.organization.contactChangedAt).toLocaleDateString("vi-VN"),
                        })}
                      </p>
                    )}
                  <p className="table-cell-note">{t("Gọi xác nhận:")} {change.organization.phone}</p>
                  <div className="org-bank-compare">
                    <AccountFacts title={t("Tài khoản hiện tại")} account={change.oldAccount} />
                    <AccountFacts title={t("Tài khoản mới")} account={change.newAccount} highlight />
                  </div>
                  <p><b>{t("Lý do:")}</b> {change.reason}</p>
                  {change.reviewNotes && <p className="own-reason"><b>{t("Ghi chú của quản trị viên:")}</b> {change.reviewNotes}</p>}
                  {change.status === "approved" && (
                    <p className="table-cell-note">{t("{n} dự án chưa giải ngân đã chuyển sang tài khoản mới.", { n: change.syncedCampaigns })}</p>
                  )}
                  {change.status === "pending" && (
                    <div className="admin-actions">
                      <button type="button" disabled={busy === change.id} onClick={() => void decide(change, "approved")}>
                        {t("Duyệt")}
                      </button>
                      <button className="table-danger-action" type="button" disabled={busy === change.id} onClick={() => void decide(change, "rejected")}>
                        {t("Từ chối")}
                      </button>
                    </div>
                  )}
                </div>
                <a className="org-review-doc" href={resolveMediaUrl(change.documentUrl)} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- ảnh văn bản do người dùng tải lên */}
                  <img src={resolveMediaUrl(change.documentUrl)} alt={t("Văn bản đề nghị của {name}", { name: change.organization.name })} />
                  <span>{t("Mở văn bản đề nghị")}</span>
                </a>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
