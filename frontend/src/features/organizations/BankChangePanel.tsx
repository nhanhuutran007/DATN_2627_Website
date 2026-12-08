"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { BankFields, bankDraftError, bankPayload, EMPTY_BANK, maskAccount, type BankDraft } from "@/features/finance/BankFields";
import { ApiError, resolveMediaUrl } from "@/lib/api";
import { ACCEPTED_IMAGE_TYPES, uploadImage, validateImageFile } from "@/lib/api/media";
import {
  BANK_CHANGE_STATUS_LABEL,
  cancelBankChange,
  fetchLatestBankChange,
  requestBankChange,
  type BankAccount,
  type BankChangeRequest,
  type Organization,
} from "@/lib/api/organizations";
import { useT } from "@/lib/i18n/client";

const REASON_MIN = 10;
const REASON_MAX = 1000;

const describe = (account: BankAccount) => `${account.bankName} ${maskAccount(account.bankAccountNumber)} · ${account.bankAccountName}`;

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Đổi tài khoản ngân hàng của tổ chức đã xác minh: người đại diện gửi yêu cầu (kèm OTP và văn bản đề nghị có
 * dấu của tổ chức), quản trị viên duyệt. Trong lúc chờ, các dự án của tổ chức tạm dừng giải ngân.
 */
export function BankChangePanel({ organization, onApproved }: { organization: Organization; onApproved?: () => void }) {
  const t = useT();
  const dialog = useDialog();
  const [latest, setLatest] = useState<BankChangeRequest | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState<BankDraft>(EMPTY_BANK);
  const [documentUrl, setDocumentUrl] = useState("");
  const [reason, setReason] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetchLatestBankChange(organization.id)
      .then((change) => {
        if (!active) return;
        // Chưa có yêu cầu: server trả body rỗng (undefined) — coi là "không có", không phải "đang tải".
        setLatest(change ?? null);
        if (change?.status === "approved" && organization.bankAccountNumber !== change.newAccount.bankAccountNumber) onApproved?.();
      })
      .catch(() => {
        if (active) setLatest(null);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ tải lại khi đổi tổ chức
  }, [organization.id]);

  if (!organization.bankAccountNumber) return null;
  const current: BankAccount = {
    bankName: organization.bankName ?? "",
    bankAccountNumber: organization.bankAccountNumber,
    bankAccountName: organization.bankAccountName ?? "",
  };
  const pending = latest?.status === "pending" ? latest : null;
  const canRequest = organization.status === "verified" && !pending && latest !== undefined;

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const invalid = validateImageFile(file);
    if (invalid) {
      setError(t(invalid));
      return;
    }
    setUploading(true);
    setError("");
    try {
      setDocumentUrl((await uploadImage(file, "organization_document")).url);
    } catch (err) {
      setError(errorText(err, t("Không tải được ảnh.")));
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = bankDraftError(bank, t);
    if (problem) return setError(problem);
    if (!documentUrl) return setError(t("Tải lên ảnh văn bản đề nghị đổi tài khoản có chữ ký và dấu của tổ chức."));
    if (reason.trim().length < REASON_MIN) return setError(t("Lý do đổi tài khoản cần ít nhất {n} ký tự.", { n: REASON_MIN }));
    setBusy(true);
    setError("");
    try {
      const saved = await requestBankChange(organization.id, { ...bankPayload(bank), documentUrl, reason: reason.trim() });
      setLatest(saved);
      setOpen(false);
      setBank(EMPTY_BANK);
      setDocumentUrl("");
      setReason("");
      setNotice(t("Đã gửi yêu cầu. Quản trị viên sẽ đối chiếu văn bản và báo kết quả cho bạn."));
    } catch (err) {
      setError(errorText(err, t("Không gửi được yêu cầu.")));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    const ok = await dialog.confirm({
      title: t("Hủy yêu cầu đổi tài khoản"),
      message: t("Tổ chức tiếp tục nhận tiền vào tài khoản hiện tại và việc giải ngân được mở lại."),
      confirmLabel: t("Hủy yêu cầu"),
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await cancelBankChange(organization.id);
      setLatest(pending ? { ...pending, status: "cancelled" } : null);
      setNotice(t("Đã hủy yêu cầu đổi tài khoản."));
    } catch (err) {
      setError(errorText(err, t("Không hủy được yêu cầu.")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="org-bank-change" aria-label={t("Tài khoản ngân hàng của tổ chức")}>
      <div className="org-bank-change-head">
        <p>
          <Icon name="shield" size={16} /> <b>{t("Tài khoản nhận tiền:")}</b> {describe(current)}
        </p>
        {canRequest && !open && (
          <button className="button button-ghost button-sm" type="button" onClick={() => setOpen(true)}>
            {t("Yêu cầu đổi tài khoản")}
          </button>
        )}
      </div>

      {notice && <p className="form-notice" role="status">{notice}</p>}

      {latest && latest.status !== "cancelled" && (
        <div className="org-bank-change-status">
          <span className={`tag ${BANK_CHANGE_STATUS_LABEL[latest.status].tone}`}>{t(BANK_CHANGE_STATUS_LABEL[latest.status].label)}</span>
          <span>
            {t("Đổi sang")} <b>{describe(latest.newAccount)}</b> · {t("gửi ngày")} {new Date(latest.createdAt).toLocaleDateString("vi-VN")}
          </span>
          {latest.status === "pending" && (
            <>
              <small>{t("Trong lúc chờ duyệt, các dự án của tổ chức tạm dừng giải ngân để tiền không chuyển nhầm tài khoản.")}</small>
              <button className="button button-ghost button-sm" type="button" disabled={busy} onClick={() => void cancel()}>
                {t("Hủy yêu cầu")}
              </button>
            </>
          )}
          {latest.status === "rejected" && latest.reviewNotes && (
            <small><b>{t("Lý do:")}</b> {latest.reviewNotes}</small>
          )}
          {latest.status === "approved" && (
            <small>{t("{n} dự án chưa giải ngân đã chuyển sang tài khoản mới.", { n: latest.syncedCampaigns })}</small>
          )}
        </div>
      )}

      {organization.status === "suspended" && (
        <small className="hint">{t("Tổ chức đang bị tạm ngưng nên chưa đổi được tài khoản ngân hàng.")}</small>
      )}

      {open && (
        <form className="org-bank-change-form" onSubmit={(event) => void submit(event)} noValidate>
          <p className="hint">
            {t("Tài khoản mới phải đứng tên tổ chức. Bạn sẽ nhập mã xác minh gửi qua email; email liên hệ của tổ chức cũng nhận thông báo. Quản trị viên đối chiếu văn bản đề nghị rồi mới đổi.")}
          </p>
          <BankFields
            legend={t("Tài khoản ngân hàng mới")}
            value={bank}
            onChange={(next) => {
              setBank(next);
              setError("");
            }}
            hint={t("Sau khi được duyệt, mọi dự án chưa giải ngân của tổ chức sẽ nhận tiền vào tài khoản này.")}
          />
          <div className="org-upload">
            <span className="org-upload-preview org-upload-doc" aria-hidden="true">
              {documentUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- ảnh người dùng tải lên, đường dẫn động
                <img src={resolveMediaUrl(documentUrl)} alt="" />
              ) : (
                <Icon name="document" size={22} />
              )}
            </span>
            <div>
              <b>{t("Văn bản đề nghị đổi tài khoản")}</b>
              <p>{t("Ảnh văn bản của tổ chức ghi rõ tài khoản mới, có chữ ký người đại diện và dấu của tổ chức. Chỉ bạn và quản trị viên xem được.")}</p>
              <label className="account-pill org-upload-button">
                {uploading ? t("Đang tải…") : documentUrl ? t("Đổi ảnh") : t("Tải ảnh lên")}
                <input className="sr-only" type="file" accept={ACCEPTED_IMAGE_TYPES.join(",")} disabled={uploading} onChange={(event) => void upload(event)} />
              </label>
            </div>
          </div>
          <label className="field">
            <span>{t("Lý do đổi tài khoản")}</span>
            <textarea
              rows={3}
              value={reason}
              maxLength={REASON_MAX}
              placeholder={t("VD: Tổ chức chuyển tài khoản sang ngân hàng mới theo quyết định ngày…")}
              onChange={(event) => {
                setReason(event.target.value);
                setError("");
              }}
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="own-actions">
            <button className="button button-primary button-sm" type="submit" disabled={busy || uploading}>
              {busy ? t("Đang gửi…") : t("Gửi yêu cầu")}
            </button>
            <button className="button button-ghost button-sm" type="button" disabled={busy} onClick={() => setOpen(false)}>
              {t("Đóng")}
            </button>
          </div>
        </form>
      )}
      {!open && error && <p className="form-error" role="alert">{error}</p>}
    </section>
  );
}
