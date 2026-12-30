"use client";

import type { ReactNode } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { useManualRefundDialog } from "@/features/admin/ManualRefundDialog";
import { needsManualRefund, refundDonationDirectly } from "@/lib/api/finance";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

export type RefundTarget = {
  id: string;
  amount: number | string;
  paymentMethod?: string | null;
  /** Mã nội dung chuyển khoản của khoản ủng hộ gốc (khoản qua SePay). */
  transferCode?: string | null;
  campaignTitle?: string | null;
};

/**
 * Hoàn trực tiếp một khoản đã thanh toán (cần OTP): khoản SePay phải chuyển khoản tay rồi nhập mã giao dịch, khoản khác
 * hoàn qua cổng. Trả về `[phần tử cần render, hàm hoàn]`; hàm hoàn trả câu thông báo khi xong, null khi admin hủy, và ném
 * lỗi khi máy chủ từ chối.
 */
export function useDirectRefund(): [ReactNode, (target: RefundTarget, onStart?: () => void) => Promise<string | null>] {
  const t = useT();
  const dialog = useDialog();
  const [manualRefundDialog, openManualRefund] = useManualRefundDialog();

  const refund = async (target: RefundTarget, onStart?: () => void): Promise<string | null> => {
    const amount = formatVnd(Number(target.amount));
    if (needsManualRefund(target.paymentMethod)) {
      const manual = await openManualRefund({
        title: t("Hoàn tiền trực tiếp (thủ công)"),
        amount,
        notesLabel: t("Lý do hoàn tiền (lưu nhật ký và gửi người ủng hộ)"),
        confirmLabel: t("Đã chuyển khoản — ghi nhận hoàn"),
        bank: null,
        transferCode: target.transferCode,
      });
      if (!manual) return null;
      onStart?.();
      await refundDonationDirectly(target.id, manual.notes, {
        transferReference: manual.transferReference,
        proofMediaId: manual.proofMediaId,
      });
      return t("Đã ghi nhận hoàn {v1} qua chuyển khoản (mã {transferReference}).", { v1: amount, transferReference: manual.transferReference });
    }
    const result = await dialog.prompt({
      title: t("Hoàn tiền trực tiếp"),
      message: (
        <>
          {t("Hoàn")} <b>{amount}</b> {t("cho khoản ủng hộ vào")} <b>{target.campaignTitle ?? t("chiến dịch")}</b> {t("qua cổng thanh toán. Số tiền của chiến dịch sẽ giảm tương ứng; thao tác không hoàn tác được.")}
        </>
      ),
      label: t("Lý do hoàn tiền (lưu nhật ký và gửi người ủng hộ)"),
      minLength: 5,
      maxLength: 500,
      confirmLabel: t("Hoàn tiền"),
      tone: "danger",
    });
    if (!result) return null;
    onStart?.();
    await refundDonationDirectly(target.id, result.value);
    return t("Đã hoàn {v1} qua cổng thanh toán sandbox.", { v1: amount });
  };

  return [manualRefundDialog, refund];
}
