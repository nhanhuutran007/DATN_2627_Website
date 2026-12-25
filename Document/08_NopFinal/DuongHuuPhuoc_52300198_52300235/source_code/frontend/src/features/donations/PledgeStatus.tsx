"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { ShareCampaignButton } from "@/features/follows/ShareCampaignButton";
import { ApiError } from "@/lib/api";
import {
  cancelDonation,
  CHARGE_RETRY_DAYS,
  confirmDonation,
  createSepayCheckout,
  paymentDeadline,
  retryCharge,
  submitSepayCheckout,
  updatePledgeAmount,
  type ApiDonation,
  type PaymentOptions,
} from "@/lib/api/donations";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

type PledgeStatusProps = {
  donation: ApiDonation;
  campaignId: string;
  campaignTitle: string;
  rewardTitle?: string | null;
  /** Kênh thanh toán đang bật (SePay thật hay chỉ thanh toán thử ở môi trường demo). */
  options?: PaymentOptions | null;
  onChange: (donation: ApiDonation) => void;
  onStartOver: () => void;
};

const DAY_MS = 86_400_000;

function vnDate(value: string | Date): string {
  return new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Trạng thái khoản ủng hộ theo mô hình tất cả hoặc không: đã cam kết (chưa trừ tiền), chờ
 * thanh toán QR, trừ tiền thất bại (thử lại trong hạn), hoặc đã giải phóng.
 */
export function PledgeStatus({ donation, campaignId, campaignTitle, rewardTitle, options, onChange, onStartOver }: PledgeStatusProps) {
  const t = useT();
  const [busy, setBusy] = useState<"" | "retry" | "cancel" | "pay" | "edit">("");
  // Đổi số tiền cam kết tại chỗ (như "Manage pledge" của Kickstarter); máy chủ kiểm tra lại mọi giới hạn.
  const [editing, setEditing] = useState(false);
  const [editDigits, setEditDigits] = useState("");
  const amountInputId = useId();
  const [error, setError] = useState("");
  // Mốc "bây giờ" cố định lúc mở trang (so với hạn thanh toán) để render thuần.
  const [openedAt] = useState(() => Date.now());
  const amount = formatVnd(Number(donation.amount));

  const run = async (kind: Exclude<typeof busy, "">, action: () => Promise<void>, fallback: string) => {
    setBusy(kind);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setBusy("");
    }
  };

  const retry = () =>
    run("retry", async () => onChange(await retryCharge(donation.id)), "Chưa trừ được tiền. Vui lòng thử lại.");

  // Chuyển sang trang thanh toán SePay (hiện QR); kết quả về qua IPN, trang quay lại sẽ tự kiểm tra.
  const payNow = () =>
    run("pay", async () => {
      if (options?.sepay) {
        submitSepayCheckout(await createSepayCheckout(donation.id));
        return;
      }
      onChange(await confirmDonation({ donationId: donation.id, status: "completed" }));
    }, "Không mở được trang thanh toán. Vui lòng thử lại.");

  const withdraw = () =>
    run("cancel", async () => {
      onChange(await cancelDonation(donation.id));
    }, "Không rút được cam kết. Vui lòng thử lại.");

  const saveAmount = () =>
    run("edit", async () => {
      onChange(await updatePledgeAmount(donation.id, Number(editDigits)));
      setEditing(false);
    }, "Không đổi được số tiền. Vui lòng thử lại.");

  const details = (
    <dl className="receipt">
      <div><dt>{t("Số tiền cam kết")}</dt><dd className="num">{amount}</dd></div>
      {rewardTitle !== undefined && (
        <div><dt>{t("Phần quà")}</dt><dd>{donation.rewardTierId ? rewardTitle ?? t("Có") : t("Không kèm quà")}</dd></div>
      )}
      <div><dt>{t("Mã giao dịch")}</dt><dd className="mono">{donation.id.slice(0, 8).toUpperCase()}</dd></div>
    </dl>
  );
  const errorLine = error && <p className="form-error" role="alert">{error}</p>;

  if (donation.status === "pledged") {
    return (
      <div className="donate-result" aria-live="polite">
        <span className="donate-result-icon" aria-hidden="true"><Icon name="heart" size={28} /></span>
        <h2>{t("Bạn đã cam kết ủng hộ!")}</h2>
        <p>
          {t("Cam kết cho")} “{campaignTitle}{t("” đã được ghi nhận.")} <b>{t("Bạn chưa phải trả tiền.")}</b>{" "}
          <span className="donate-result-nowrap">{t("Chi tiết đã gửi qua email.")}</span>
        </p>
        {details}
        {editing && (
          <div className="field">
            <label htmlFor={amountInputId}>{t("Số tiền cam kết mới")}</label>
            <input
              id={amountInputId}
              inputMode="numeric"
              autoComplete="off"
              value={editDigits ? Number(editDigits).toLocaleString("vi-VN") : ""}
              onChange={(event) => setEditDigits(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12))}
            />
          </div>
        )}
        {errorLine}
        <div className="donate-result-actions">
          {editing ? (
            <>
              <button className="button button-dark button-lg" type="button" disabled={!!busy || !editDigits} onClick={saveAmount}>
                {busy === "edit" ? t("Đang lưu…") : t("Lưu số tiền")}
              </button>
              <button className="button button-outline button-lg" type="button" disabled={!!busy} onClick={() => setEditing(false)}>
                {t("Hủy")}
              </button>
            </>
          ) : (
            <>
              <ShareCampaignButton campaignId={campaignId} title={campaignTitle} className="button button-dark button-lg" label={t("Chia sẻ dự án")} />
              <button
                className="button button-outline button-lg"
                type="button"
                disabled={!!busy}
                onClick={() => {
                  setEditDigits(String(Math.round(Number(donation.amount))));
                  setError("");
                  setEditing(true);
                }}
              >
                {t("Đổi số tiền")}
              </button>
              <button className="button button-outline button-lg" type="button" disabled={!!busy} onClick={withdraw}>
                {busy === "cancel" ? t("Đang rút…") : t("Rút cam kết")}
              </button>
            </>
          )}
        </div>
        <Link className="donate-result-back" href={`/du-an/${encodeURIComponent(campaignId)}`}>{t("Quay lại trang dự án")}</Link>
      </div>
    );
  }

  if (donation.status === "awaiting_payment") {
    const deadline = paymentDeadline(donation);
    const overdue = deadline.getTime() < openedAt;
    const canPay = !!options?.sepay || !!options?.demoWallet;
    return (
      <div className="donate-result" aria-live="polite">
        <span className="donate-result-icon" aria-hidden="true"><Icon name="heart" size={28} /></span>
        <h2>{t("Dự án đã đạt mục tiêu — mời bạn thanh toán")}</h2>
        <p>
          “{campaignTitle}{t("” đã gây quỹ thành công. Vui lòng thanh toán khoản cam kết")} <b>{amount}</b> {t("bằng QR SePay trước")}{" "}
          <b>{vnDate(deadline)}</b>{t(". Quá hạn, cam kết sẽ tự hủy và không được tính cho dự án.")}
        </p>
        {details}
        {errorLine}
        {overdue ? (
          <p className="form-error" role="alert">{t("Đã quá hạn thanh toán; cam kết sẽ được hủy trong ít phút.")}</p>
        ) : canPay ? (
          <div className="donate-result-actions">
            <button className="button button-primary button-lg" type="button" disabled={!!busy} onClick={payNow}>
              {busy === "pay"
                ? options?.sepay ? t("Đang mở trang thanh toán…") : t("Đang xử lý…")
                : options?.sepay ? t("Thanh toán bằng QR SePay") : t("Thanh toán thử (môi trường demo)")}
            </button>
          </div>
        ) : (
          <p className="form-error" role="alert">{t("Cổng thanh toán đang bảo trì. Vui lòng thử lại sau, hạn trả vẫn được giữ nguyên.")}</p>
        )}
        <p className="hint">{t("Tiền được chuyển vào tài khoản Góp Mầm, gom lại và chuyển cho chủ dự án một lần sau khi hết hạn thanh toán.")}</p>
        <Link className="donate-result-back" href={`/du-an/${encodeURIComponent(campaignId)}`}>{t("Quay lại trang dự án")}</Link>
      </div>
    );
  }

  if (donation.status === "charge_failed") {
    const failedAt = donation.chargeFailedAt ? new Date(donation.chargeFailedAt) : new Date();
    const deadline = new Date(failedAt.getTime() + CHARGE_RETRY_DAYS * DAY_MS);
    return (
      <div className="donate-result" aria-live="polite">
        <h2>{t("Chưa trừ được tiền")}</h2>
        <p>
          “{campaignTitle}{t("” đã đạt mục tiêu nhưng chưa trừ được")} {amount}
          {donation.lastChargeError ? t(" (lý do: {lastChargeError})", { lastChargeError: donation.lastChargeError }) : ""}{t(". Hãy thử lại trước")}{" "}
          <b>{vnDate(deadline)}</b>{t(", nếu không cam kết sẽ bị hủy.")}
        </p>
        {details}
        {errorLine}
        <div className="donate-result-actions">
          <button className="button button-primary button-lg" type="button" disabled={!!busy} onClick={retry}>
            {busy === "retry" ? t("Đang thử…") : t("Thử trừ lại")}
          </button>
        </div>
      </div>
    );
  }

  // released (không đạt mục tiêu) hoặc trạng thái kết thúc khác của khoản cam kết.
  return (
    <div className="donate-result" aria-live="polite">
      <h2>{donation.status === "released" ? t("Bạn không bị trừ tiền") : t("Cam kết đã kết thúc")}</h2>
      <p>
        {donation.status === "released"
          ? t("“{campaignTitle}” không đạt mục tiêu nên cam kết {amount} của bạn đã được hủy. Không có khoản tiền nào bị trừ.", { campaignTitle, amount })
          : t("Khoản cam kết này không còn hiệu lực và bạn không bị trừ tiền.")}
      </p>
      {details}
      <div className="donate-result-actions">
        <button className="button button-primary button-lg" type="button" onClick={onStartOver}>{t("Tạo giao dịch mới")}</button>
      </div>
    </div>
  );
}
