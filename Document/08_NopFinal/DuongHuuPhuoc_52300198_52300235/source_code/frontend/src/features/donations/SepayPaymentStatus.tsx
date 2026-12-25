"use client";

import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api";
import {
  cancelDonation,
  createSepayCheckout,
  fetchDonation,
  submitSepayCheckout,
  syncSepayDonation,
  type ApiDonation,
} from "@/lib/api/donations";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

/** Kết quả SePay báo qua URL chuyển hướng — chỉ để hiển thị, không phải xác nhận thanh toán. */
export type SepayReturn = "success" | "error" | "cancel";

type SepayPaymentStatusProps = {
  donation: ApiDonation;
  result: SepayReturn;
  /** Trạng thái đơn thay đổi (đã xác nhận, hủy, hết hạn). */
  onChange: (donation: ApiDonation) => void;
};

/** Hỏi lại trạng thái đơn theo chu kỳ này cho tới khi IPN của SePay tới. */
const POLL_MS = 3000;
/** Cứ chừng này lần hỏi thì nhờ server tra thẳng SePay (phòng khi IPN bị lỡ). */
const SYNC_EVERY = 3;

const COPY: Record<SepayReturn, { title: string; text: string }> = {
  success: {
    title: "Đang chờ xác nhận thanh toán",
    text: "SePay đã nhận yêu cầu. Khoản ủng hộ được ghi nhận ngay khi ngân hàng xác nhận — thường chỉ vài giây. Trang sẽ tự cập nhật.",
  },
  cancel: {
    title: "Bạn đã dừng thanh toán",
    text: "Chưa có khoản tiền nào được ghi nhận. Bạn có thể quay lại trang thanh toán hoặc hủy giao dịch.",
  },
  error: {
    title: "Thanh toán chưa hoàn tất",
    text: "Chưa có khoản tiền nào được ghi nhận. Nếu bạn đã chuyển khoản, trang sẽ tự cập nhật khi ngân hàng xác nhận.",
  },
};

/**
 * Màn hình sau khi quay về từ trang SePay. Luôn hỏi server vì chỉ IPN có xác thực (hoặc
 * server tự tra SePay khi đối soát) mới đổi trạng thái đơn; người dùng đã chuyển khoản mà
 * quay về trang lỗi vẫn được cập nhật.
 */
export function SepayPaymentStatus({ donation, result, onChange }: SepayPaymentStatusProps) {
  const t = useT();
  // Mở lại trang SePay và hủy tách riêng: đang chuyển sang SePay vẫn hủy được (TC_DON_010).
  const [opening, setOpening] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let tick = 0;
    const timer = window.setInterval(() => {
      tick += 1;
      const check =
        tick % SYNC_EVERY === 0
          ? syncSepayDonation(donation.id).then((result) => result.donation, () => fetchDonation(donation.id))
          : fetchDonation(donation.id);
      check
        .then((latest) => {
          if (active && latest.status !== donation.status) onChange(latest);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [donation.id, donation.status, onChange]);

  const payAgain = async () => {
    setOpening(true);
    setError("");
    try {
      submitSepayCheckout(await createSepayCheckout(donation.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Không mở được trang thanh toán. Vui lòng thử lại."));
      setOpening(false);
    }
  };

  const cancel = async () => {
    setCancelling(true);
    setError("");
    try {
      onChange(await cancelDonation(donation.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Không hủy được giao dịch. Vui lòng thử lại."));
    } finally {
      setCancelling(false);
    }
  };

  const copy = COPY[result];
  return (
    <div className="donate-result" aria-live="polite">
      <h2>{t(copy.title)}</h2>
      <p>{t(copy.text)}</p>
      <dl className="receipt">
        <div><dt>{t("Số tiền")}</dt><dd className="num">{formatVnd(Number(donation.amount))}</dd></div>
        <div><dt>{t("Mã đơn")}</dt><dd className="mono">{donation.transferCode ?? donation.id}</dd></div>
      </dl>
      <p className="payment-waiting">
        <span className="payment-waiting-dot" aria-hidden="true" />
        {t("Đang kiểm tra trạng thái giao dịch…")}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="donate-result-actions">
        <button className="button button-primary button-lg" type="button" disabled={opening || cancelling} onClick={payAgain}>
          {opening ? t("Đang mở trang thanh toán…") : result === "success" ? t("Mở lại trang thanh toán") : t("Thanh toán lại")}
        </button>
        {/* Cam kết của dự án đã thành công không rút được; quá hạn chưa trả thì tự hủy. */}
        {donation.status === "pending" && (
          <button className="button button-outline button-lg" type="button" disabled={cancelling} onClick={cancel}>
            {cancelling ? t("Đang hủy…") : t("Hủy giao dịch")}
          </button>
        )}
      </div>
    </div>
  );
}
