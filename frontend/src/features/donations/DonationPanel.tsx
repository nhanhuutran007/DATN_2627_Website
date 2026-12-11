"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, type ReactNode, useCallback, useEffect, useId, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { PledgeStatus } from "@/features/donations/PledgeStatus";
import { RewardOption } from "@/features/donations/RewardOption";
import { SepayPaymentStatus, type SepayReturn } from "@/features/donations/SepayPaymentStatus";
import { ShareCampaignButton } from "@/features/follows/ShareCampaignButton";
import { ApiError, hasSession } from "@/lib/api";
import { useAuthUser, useIsAdmin } from "@/lib/auth";
import {
  cancelDonation,
  createDonation,
  fetchDonation,
  fetchPaymentOptions,
  fetchPledgeStanding,
  generateIdempotencyKey,
  PAYMENT_WINDOW_DAYS,
  type ApiDonation,
  type ApiDonationStatus,
  type PaymentOptions,
  type PledgeStanding,
  syncSepayDonation,
} from "@/lib/api/donations";
import { formatVnd, paymentMethodLabel } from "@/lib/format";
import { isRewardAvailable, type RewardTier } from "@/lib/api/rewards";
import { useT } from "@/lib/i18n/client";
import { captureReferral, readReferral } from "@/lib/referral";

type DonationPanelProps = {
  campaignId: string;
  campaignTitle: string;
  /** false khi chiến dịch chưa công khai/đã đóng — không cho gửi giao dịch. */
  enabled?: boolean;
  /** Mức quà đang nhận của chiến dịch. */
  rewardTiers?: RewardTier[];
  /**
   * `?donation=…` (từ thông báo mời thanh toán, `result` = null) hoặc quay về từ SePay
   * (`&payment=…`): hiện trạng thái khoản đó.
   */
  sepayReturn?: { donationId: string; result: SepayReturn | null } | null;
  /** Ngày kết thúc gây quỹ (đã định dạng dd/mm/yyyy): mốc trừ tiền các khoản cam kết nếu đạt mục tiêu. */
  endDate?: string;
  /** Mức quà chọn sẵn từ nút "Chọn quà này" ở trang dự án (`?qua=`). */
  initialRewardId?: string;
  /** Chủ dự án và người đại diện tổ chức: không được tự cam kết (máy chủ cũng chặn). */
  creatorIds?: string[];
  /** Ảnh, tên và tiến độ dự án (render ở server): đầu thẻ tóm tắt bên phải, hoặc đầu thẻ kết quả. */
  summaryHead?: ReactNode;
};

/** Trạng thái riêng của khoản cam kết (tất cả hoặc không), hiển thị bằng `PledgeStatus`. */
const PLEDGE_STATES: ApiDonationStatus[] = ["pledged", "awaiting_payment", "charge_failed", "released"];

const PRESETS = [50_000, 100_000, 200_000, 500_000, 1_000_000, 2_000_000];
const MIN_AMOUNT = 20_000;
/** Khớp `MAX_PLEDGE_AMOUNT` ở máy chủ. */
const MAX_AMOUNT = 100_000_000;
const PHONE_PATTERN = /^\+?[0-9 .-]{8,20}$/;

/** Kiểm tra thông tin nhận quà giống máy chủ (`RewardRecipientDto`); trả lỗi đầu tiên hoặc "". */
function recipientError(recipient: { name: string; phone: string; address: string }): string {
  if (recipient.name.trim().length < 2) return "Vui lòng nhập họ tên người nhận quà.";
  if (!PHONE_PATTERN.test(recipient.phone.trim())) return "Số điện thoại người nhận quà không hợp lệ.";
  if (recipient.address.trim().length < 10) return "Vui lòng nhập địa chỉ nhận quà đầy đủ (số nhà, đường, phường/xã, tỉnh/thành).";
  return "";
}
/** Khớp `@MaxLength(500)` của `CreateDonationDto.message`. */
const MESSAGE_MAX = 500;
const MAX_DIGITS = 12;

const vnNumber = new Intl.NumberFormat("vi-VN");

/**
 * Form ủng hộ trên trang /du-an/[id]/ung-ho, bố cục theo bước thanh toán của Kickstarter: cột trái
 * chọn quà (nếu có) → số tiền → lời động viên (thu gọn); cột phải là thẻ tóm tắt dính khi cuộn với
 * tổng cam kết và nút cam kết. Góp Mầm không thu tiền lúc ủng hộ: dự án đạt mục tiêu mới mời quét QR SePay.
 * Các trạng thái sau khi cam kết hiện trong một thẻ hẹp ở giữa.
 */
export function DonationPanel({
  campaignId,
  campaignTitle,
  enabled = true,
  rewardTiers = [],
  sepayReturn = null,
  endDate,
  initialRewardId,
  creatorIds = [],
  summaryHead = null,
}: DonationPanelProps) {
  const t = useT();
  const router = useRouter();
  const isAdmin = useIsAdmin();
  // Quà chọn sẵn từ trang dự án: chỉ khi còn chọn được; số tiền bắt đầu bằng mức tối thiểu của quà.
  const initialTier = rewardTiers.find((tier) => tier.id === initialRewardId && isRewardAvailable(tier)) ?? null;
  const [digits, setDigits] = useState(initialTier ? String(initialTier.minAmount) : "");
  const [anonymous, setAnonymous] = useState(true);
  const [message, setMessage] = useState("");
  const user = useAuthUser();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Hủy có trạng thái riêng: người dùng vẫn hủy được khi "Thanh toán lại" đang chạy (TC_DON_010).
  const [cancelling, setCancelling] = useState(false);
  const [donation, setDonation] = useState<ApiDonation | null>(null);
  const [rewardTierId, setRewardTierId] = useState(initialTier?.id ?? "");
  // Người nhận quà (TC_DON_007): chỉ hỏi khi chọn mức quà, gửi cho chủ dự án để gửi quà.
  const [recipient, setRecipient] = useState({ name: "", phone: "", address: "" });
  const [options, setOptions] = useState<PaymentOptions | null>(null);
  const [standing, setStanding] = useState<PledgeStanding | null>(null);
  const amountId = useId();
  const selectedTier = rewardTiers.find((tier) => tier.id === rewardTierId) ?? null;
  // Quà số/ghi danh không cần địa chỉ; mức quà cũ (API chưa có trường) coi như gửi tận nơi.
  const needsAddress = !!selectedTier && (selectedTier.requiresShipping ?? true);
  const amount = digits ? Number(digits) : 0;
  // Như Kickstarter: phần vượt mức tối thiểu của quà là "ủng hộ thêm".
  const bonus = selectedTier ? Math.max(0, amount - selectedTier.minAmount) : 0;

  // Người vào thẳng trang ủng hộ (không qua trang dự án) vẫn được ghi nguồn.
  useEffect(() => captureReferral(campaignId), [campaignId]);

  useEffect(() => {
    let active = true;
    fetchPaymentOptions()
      .then((data) => {
        if (active) setOptions(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Quyền cam kết: đủ giới hạn thì khóa nút cam kết và giải thích lý do.
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !enabled) return;
    let active = true;
    fetchPledgeStanding()
      .then((data) => {
        if (active) setStanding(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId, enabled]);
  const pledgeFull = !!standing && !standing.canPledge;
  const isCreator = !!userId && creatorIds.includes(userId);

  // Mở từ thông báo hoặc quay về từ SePay: tải lại khoản đó (trạng thái thật do IPN quyết định, không theo URL).
  const returnDonationId = sepayReturn?.donationId;
  const returnedFromSepay = !!sepayReturn?.result;
  useEffect(() => {
    if (!returnDonationId || !hasSession()) return;
    let active = true;
    fetchDonation(returnDonationId)
      // Vừa quay về từ SePay mà chưa ghi nhận: hỏi thẳng SePay một lần phòng IPN bị lỡ.
      .then((found) => {
        const unpaid = ["pending", "awaiting_payment", "expired", "cancelled"].includes(found.status);
        if (returnedFromSepay && found.paymentMethod === "sepay" && unpaid) {
          return syncSepayDonation(found.id).then((result) => result.donation, () => found);
        }
        return found;
      })
      .then((found) => {
        if (active) setDonation(found);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [returnDonationId, returnedFromSepay]);

  const handleStatusChange = useCallback((next: ApiDonation) => setDonation(next), []);

  // Giao dịch vừa xác nhận hoặc vừa cam kết: tải lại số liệu tiến độ ở đầu trang từ server.
  const counted = donation?.status === "completed" || donation?.status === "pledged";
  // Đổi số tiền cam kết cũng làm đổi tiến độ: tải lại theo cả số tiền.
  const countedAmount = counted ? Number(donation?.amount) : 0;
  useEffect(() => {
    if (countedAmount > 0) router.refresh();
  }, [countedAmount, router]);

  const setAmount = (value: number) => setDigits(String(value));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!hasSession()) {
      setError("login");
      return;
    }
    if (amount < MIN_AMOUNT) {
      setError(t("Số tiền tối thiểu là {amount}.", { amount: formatVnd(MIN_AMOUNT) }));
      return;
    }
    if (amount > MAX_AMOUNT) {
      setError(t("Mỗi khoản cam kết tối đa {amount}.", { amount: formatVnd(MAX_AMOUNT) }));
      return;
    }
    if (selectedTier && amount < selectedTier.minAmount) {
      setError(t("Mức quà “{title}” cần ủng hộ tối thiểu {amount}.", { title: selectedTier.title, amount: formatVnd(selectedTier.minAmount) }));
      return;
    }
    if (needsAddress) {
      const missing = recipientError(recipient);
      if (missing) {
        setError(missing);
        return;
      }
    }

    setLoading(true);
    const refSource = readReferral(campaignId);
    try {
      const created = await createDonation({
        campaignId,
        amount,
        paymentMethod: "sepay",
        isAnonymous: anonymous,
        ...(message.trim() ? { message: message.trim() } : {}),
        idempotencyKey: generateIdempotencyKey(),
        ...(refSource ? { refSource } : {}),
        ...(selectedTier ? { rewardTierId: selectedTier.id } : {}),
        ...(needsAddress
          ? { rewardRecipient: { name: recipient.name.trim(), phone: recipient.phone.trim(), address: recipient.address.trim() } }
          : {}),
      });
      // Máy chủ ghi nhận cam kết ngay (không có bước thanh toán lúc này).
      setDonation(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Không kết nối được máy chủ. Vui lòng thử lại."));
    } finally {
      setLoading(false);
    }
  };

  const cancelPending = async () => {
    if (!donation) return;
    setCancelling(true);
    setError("");
    try {
      setDonation(await cancelDonation(donation.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("Không hủy được giao dịch. Vui lòng thử lại."));
    } finally {
      setCancelling(false);
    }
  };

  const startOver = () => {
    setDonation(null);
    setRewardTierId("");
    setError("");
  };

  // Các trạng thái ngoài form: một thẻ hẹp ở giữa, đầu thẻ là dự án đang ủng hộ.
  const shell = (node: ReactNode) => (
    <div className="donate-card donate-card-narrow">
      {summaryHead}
      {node}
    </div>
  );

  // Tài khoản quản trị chỉ dùng để quản trị (backend cũng từ chối tạo khoản ủng hộ).
  if (isAdmin) {
    return shell(
      <div className="form-notice" role="status">
        {t("Tài khoản quản trị không thể ủng hộ. Hãy dùng một tài khoản người dùng thường.")}{" "}
        <Link href="/admin">{t("Về trang quản trị")}</Link>
      </div>
    );
  }

  // Vừa quay về từ SePay (hoặc đơn SePay cũ đang chờ): chờ IPN xác nhận.
  const waitingSepay =
    donation?.paymentMethod === "sepay" &&
    (donation.status === "pending" ||
      (donation.status === "awaiting_payment" && sepayReturn?.donationId === donation.id && !!sepayReturn.result));
  if (donation && waitingSepay) {
    return shell(
      <SepayPaymentStatus
        donation={donation}
        result={sepayReturn?.donationId === donation.id && sepayReturn.result ? sepayReturn.result : "error"}
        onChange={handleStatusChange}
      />
    );
  }

  if (donation && PLEDGE_STATES.includes(donation.status)) {
    return shell(
      <PledgeStatus
        donation={donation}
        campaignId={campaignId}
        campaignTitle={campaignTitle}
        options={options}
        rewardTitle={donation.rewardTierId ? rewardTiers.find((tier) => tier.id === donation.rewardTierId)?.title ?? null : undefined}
        onChange={handleStatusChange}
        onStartOver={startOver}
      />
    );
  }

  if (donation && donation.status !== "completed") {
    const pending = donation.status === "pending";
    const outcomes: Partial<Record<ApiDonationStatus, { title: string; text: string }>> = {
      pending: { title: t("Giao dịch đang chờ thanh toán"), text: t("Giao dịch chưa thanh toán sẽ tự hết hạn sau 30 phút.") },
      cancelled: { title: t("Đã hủy cam kết"), text: t("Không có khoản tiền nào được ghi nhận.") },
      expired: { title: t("Cam kết đã hết hạn"), text: t("Khoản này không được thanh toán trong {n} ngày sau khi dự án đạt mục tiêu nên đã tự hủy. Bạn không bị trừ tiền.", { n: PAYMENT_WINDOW_DAYS }) },
      failed: { title: t("Thanh toán không thành công"), text: t("Không có khoản tiền nào được ghi nhận. Bạn có thể thử lại.") },
      refunded: { title: t("Khoản ủng hộ đã được hoàn tiền"), text: "" },
    };
    const outcome = outcomes[donation.status] ?? { title: t("Giao dịch đã kết thúc"), text: "" };
    return shell(
      <div className="donate-result" aria-live="polite">
        <h2>{t(outcome.title)}</h2>
        <p>{t(outcome.text)}</p>
        <dl className="receipt">
          <div><dt>{t("Số tiền")}</dt><dd className="num">{formatVnd(Number(donation.amount) || amount)}</dd></div>
          <div><dt>{t("Mã giao dịch")}</dt><dd className="mono">{donation.transactionId ?? donation.id}</dd></div>
        </dl>
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <div className="donate-result-actions">
          {pending ? (
            <button className="button button-outline button-lg" type="button" disabled={cancelling} onClick={cancelPending}>
              {cancelling ? t("Đang hủy…") : t("Hủy giao dịch")}
            </button>
          ) : (
            <button className="button button-primary button-lg" type="button" onClick={startOver}>{t("Tạo giao dịch mới")}</button>
          )}
        </div>
      </div>
    );
  }

  if (donation) {
    return shell(
      <div className="donate-result" aria-live="polite">
        <span className="donate-result-icon" aria-hidden="true"><Icon name="heart" size={28} /></span>
        <h2>{t("Cảm ơn bạn đã ủng hộ!")}</h2>
        <p>
          {t("Khoản ủng hộ cho “{title}” đã được xác nhận và ghi vào sổ cái công khai của dự án. Biên nhận cũng được gửi tới email của bạn. Bạn đã được tự động theo dõi dự án để nhận các bài cập nhật.", { title: campaignTitle })}
        </p>
        <dl className="receipt">
          <div><dt>{t("Số tiền")}</dt><dd className="num">{formatVnd(Number(donation.amount) || amount)}</dd></div>
          <div><dt>{t("Mã giao dịch")}</dt><dd className="mono">{donation.transactionId ?? donation.id}</dd></div>
          <div><dt>{t("Kênh")}</dt><dd>{t(paymentMethodLabel(donation.paymentMethod))}</dd></div>
          <div><dt>{t("Hiển thị trên sổ cái")}</dt><dd>{donation.isAnonymous ? t("Ẩn danh") : user?.name ?? t("Tên tài khoản của bạn")}</dd></div>
          {selectedTier && <div><dt>{t("Phần quà")}</dt><dd>{donation.rewardTierId ? selectedTier.title : t("Hết suất — ghi nhận không kèm quà")}</dd></div>}
        </dl>
        <p className="donate-result-share">{t("Chia sẻ dự án để thêm nhiều người biết đến — đó cũng là một cách ủng hộ.")}</p>
        <div className="donate-result-actions">
          <ShareCampaignButton campaignId={campaignId} title={campaignTitle} className="button button-dark button-lg" label={t("Chia sẻ dự án")} />
          <Link className="button button-outline button-lg" href={`/bien-nhan/${donation.id}`}>{t("Xem biên nhận")}</Link>
        </div>
        <Link className="donate-result-back" href={`/du-an/${encodeURIComponent(campaignId)}`}>{t("Quay lại trang dự án")}</Link>
      </div>
    );
  }

  return (
    <form className="donate-form donate-layout" onSubmit={submit} noValidate>
      <div className="donate-card donate-choose">
        {rewardTiers.length > 0 && (
          <fieldset className="donate-step">
            <legend className="donate-step-title">{t("Chọn phần quà")}</legend>
            <div className="reward-rows">
              <RewardOption tier={null} checked={!rewardTierId} onSelect={() => setRewardTierId("")} />
              {rewardTiers.map((tier) => (
                <RewardOption
                  key={tier.id}
                  tier={tier}
                  checked={rewardTierId === tier.id}
                  onSelect={() => {
                    setRewardTierId(tier.id);
                    if (amount < tier.minAmount) setAmount(tier.minAmount);
                  }}
                />
              ))}
            </div>
            {needsAddress && (
              <div className="reward-recipient">
                <p className="donate-step-sub">{t("Địa chỉ nhận quà")} <small>{t("(chỉ chủ dự án thấy)")}</small></p>
                <label className="field">
                  <span>{t("Họ tên người nhận")}</span>
                  <input
                    value={recipient.name}
                    maxLength={120}
                    autoComplete="name"
                    onChange={(e) => setRecipient((r) => ({ ...r, name: e.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>{t("Số điện thoại")}</span>
                  <input
                    value={recipient.phone}
                    maxLength={20}
                    inputMode="tel"
                    autoComplete="tel"
                    onChange={(e) => setRecipient((r) => ({ ...r, phone: e.target.value }))}
                  />
                </label>
                <label className="field reward-recipient-address">
                  <span>{t("Địa chỉ nhận quà")}</span>
                  <input
                    value={recipient.address}
                    maxLength={300}
                    autoComplete="street-address"
                    placeholder={t("Số nhà, đường, phường/xã, tỉnh/thành")}
                    onChange={(e) => setRecipient((r) => ({ ...r, address: e.target.value }))}
                  />
                </label>
              </div>
            )}
          </fieldset>
        )}

        <fieldset className="donate-step">
          <legend className="donate-step-title">{t("Số tiền cam kết")}</legend>
          <div className="donate-presets">
            {PRESETS.map((preset) => (
              <button aria-pressed={amount === preset} key={preset} type="button" onClick={() => setAmount(preset)}>
                <span className="num">{vnNumber.format(preset)}</span>
              </button>
            ))}
          </div>
          <div className="donate-amount">
            <label htmlFor={amountId}>
              <b>₫</b>
              <span className="sr-only">{t("Số tiền cam kết")}</span>
            </label>
            <input
              id={amountId}
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              aria-describedby={`${amountId}-hint`}
              value={digits ? vnNumber.format(amount) : ""}
              onChange={(event) => setDigits(event.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, MAX_DIGITS))}
            />
          </div>
          <p className="donate-amount-hint" id={`${amountId}-hint`}>
            {selectedTier
              ? t("Tối thiểu {amount} cho phần quà đã chọn", { amount: formatVnd(selectedTier.minAmount) })
              : t("Tối thiểu {amount}", { amount: formatVnd(MIN_AMOUNT) })}
          </p>
        </fieldset>

        <details className="donate-note" open={message.length > 0 || undefined}>
          <summary>{t("Thêm lời động viên")}</summary>
          <textarea
            id={`${amountId}-message`}
            aria-label={t("Lời động viên")}
            rows={3}
            maxLength={MESSAGE_MAX}
            placeholder={t("Gửi vài lời tới người tổ chức và dự án…")}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <small className="num">{message.length}/{MESSAGE_MAX}</small>
        </details>

        <label className="donate-check">
          <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
          <span>{t("Ủng hộ ẩn danh")}</span>
        </label>
      </div>

      <aside className="donate-card donate-checkout" aria-label={t("Tóm tắt")}>
        {summaryHead}
        <dl className="donate-total">
          {selectedTier && <div><dt>{t(selectedTier.title)}</dt><dd className="num">{formatVnd(selectedTier.minAmount)}</dd></div>}
          {selectedTier && bonus > 0 && <div><dt>{t("Ủng hộ thêm")}</dt><dd className="num">{formatVnd(bonus)}</dd></div>}
          <div className="donate-total-row"><dt>{t("Tổng cam kết")}</dt><dd className="num">{formatVnd(amount)}</dd></div>
        </dl>

        {standing && <PledgeStandingNotice standing={standing} />}
        {isCreator && (
          <p className="form-error" role="status">{t("Đây là dự án của bạn nên bạn không thể tự cam kết ủng hộ.")}</p>
        )}
        {error === "login" ? (
          <p className="form-error" role="alert">
            {t("Bạn cần")} <Link href={`/dang-nhap?next=/du-an/${encodeURIComponent(campaignId)}/ung-ho`}>{t("đăng nhập")}</Link> {t("để ủng hộ.")}
          </p>
        ) : error ? (
          <p className="form-error" role="alert">{t(error)}</p>
        ) : null}

        <button className="button button-primary button-block button-lg" type="submit" disabled={loading || !enabled || pledgeFull || isCreator}>
          {loading ? t("Đang xử lý…") : t("Cam kết ủng hộ")}
        </button>
        {enabled ? (
          <p className="donate-aon">
            <Icon name="shield" size={15} />
            <span>
              {endDate
                ? t("Hôm nay bạn chưa bị trừ tiền. Chỉ thanh toán bằng QR SePay nếu dự án đạt mục tiêu vào {date}.", { date: endDate })
                : t("Hôm nay bạn chưa bị trừ tiền. Chỉ thanh toán bằng QR SePay nếu dự án đạt mục tiêu.")}
            </span>
          </p>
        ) : (
          <p className="fineprint">{t("Dự án hiện không nhận ủng hộ.")}</p>
        )}
        <p className="fineprint">
          {t("Khi cam kết, bạn đồng ý với")} <Link href="/chinh-sach-bao-mat">{t("chính sách quyền riêng tư")}</Link> {t("của Góp Mầm.")}
        </p>
      </aside>
    </form>
  );
}

/** Nhắc về quyền cam kết trả sau: đã bỏ cam kết, đang bị giới hạn, hoặc phải thanh toán ngay. */
function PledgeStandingNotice({ standing }: { standing: PledgeStanding }) {
  const t = useT();
  if (standing.tier === "blocked") {
    return (
      <p className="form-error" role="alert">
        {t("Bạn đã bỏ {n} cam kết không thanh toán nên không thể cam kết thêm. Vui lòng liên hệ quản trị viên Góp Mầm.", { n: standing.abandoned })}
      </p>
    );
  }
  if (!standing.canPledge) {
    return (
      <p className="form-notice" role="status">
        {t("Bạn đang có {open}/{max} cam kết chưa thanh toán", { open: standing.openCampaigns, max: standing.maxOpenCampaigns })}
        {standing.tier === "limited" ? t(" (bị giới hạn vì đã bỏ cam kết)") : standing.newAccount ? t(" (mức của tài khoản mới)") : ""}
        {t(". Hãy thanh toán hoặc chờ các dự án đó kết thúc rồi cam kết tiếp.")}
      </p>
    );
  }
  if (standing.tier === "limited" || standing.tier === "warned") {
    return (
      <p className="form-notice" role="status">
        {t("Bạn từng bỏ {n} cam kết không thanh toán. Bỏ nhiều lần sẽ bị giới hạn rồi khóa tài khoản; mỗi cam kết thanh toán đủ sẽ xóa bớt một lần bỏ.", { n: standing.abandoned })}
      </p>
    );
  }
  return null;
}
