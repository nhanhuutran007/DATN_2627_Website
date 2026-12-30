"use client";

import { useEffect, useRef, useState } from "react";

import { useDialog } from "@/components/ui/DialogProvider";
import { Icon } from "@/components/ui/Icon";
import { fetchPledgeSuspects, voidSuspectPledges, type PledgeIntegrity, type BankUse, type PledgeSuspect, type PledgeSuspectSignal, type SuspectNetwork, type SuspectPaidDonation } from "@/lib/api/admin";
import { formatDateTime, formatDay, formatVnd, paymentMethodLabel } from "@/lib/format";
import { riskReasonText } from "@/features/admin/riskReasons";
import { useDirectRefund } from "@/features/admin/useDirectRefund";
import { useLocale, useT } from "@/lib/i18n/client";
import { useAutoDismiss } from "@/lib/use-auto-dismiss";

const SIGNAL_LABEL: Record<PledgeSuspectSignal, string> = {
  shared_ip_owner: "Chung IP với chủ dự án",
  same_bank_owner: "Trùng tài khoản ngân hàng với chủ dự án",
  shared_ip_group: "Chung IP với nhiều người cam kết khác",
  shared_device: "Đăng nhập luân phiên với tài khoản khác trên cùng thiết bị",
  dormant: "Tài khoản tạo sẵn, không hoạt động trước khi cam kết",
  shared_nat_owner: "Chung IP dùng chung (4G, wifi công cộng) với chủ dự án",
  same_subnet: "Cùng dải mạng với nhiều người cam kết khác",
  hosting_ip: "Chỉ truy cập từ trung tâm dữ liệu / VPN",
  new_account: "Tài khoản tạo dưới 7 ngày trước khi cam kết",
  single_campaign: "Chưa ủng hộ dự án nào khác",
  burst: "Cam kết trong đợt dồn dập",
  unpaid: "Đã bỏ cam kết không thanh toán",
  large_amount: "Khoản ủng hộ lớn bất thường",
  high_volume: "Ủng hộ nhiều lần trong 1 giờ",
  failed_payments: "Có thanh toán thất bại",
  model_flagged: "Có cam kết bị mô hình chấm đáng ngờ nhất",
};

const STRONG: PledgeSuspectSignal[] = ["shared_ip_owner", "same_bank_owner"];

/** "VNPT Corp (AS45899, VN)" */
function networkText({ org, asn, country }: SuspectNetwork): string {
  const detail = [asn === null ? null : `AS${asn}`, country].filter(Boolean).join(", ");
  return org ? `${org}${detail ? ` (${detail})` : ""}` : detail;
}

/** Số tên nêu ra trong mỗi dòng minh chứng; còn lại gộp thành "+N". */
const PEERS_SHOWN = 3;

const BANK_SOURCE_LABEL: Record<BankUse["source"], string> = {
  profile: "hồ sơ cá nhân",
  payout: "nhận giải ngân",
  refund: "yêu cầu hoàn tiền",
};

function peerNames(peers: Array<{ name: string }>): string {
  const rest = peers.length - PEERS_SHOWN;
  return peers.slice(0, PEERS_SHOWN).map((peer) => peer.name).join(", ") + (rest > 0 ? ` +${rest}` : "");
}

/** Minh chứng của từng nhãn: khoản lớn bất thường, chung IP, cùng dải mạng, trung tâm dữ liệu, trùng ngân hàng. */
function SuspectEvidence({ suspect }: { suspect: PledgeSuspect }) {
  const t = useT();
  const locale = useLocale();
  const time = (value: string | null) => (value ? formatDateTime(value) : "—");
  const bankUses = (uses: BankUse[]) =>
    uses.map(({ bankName, source }) => [bankName, `(${t(BANK_SOURCE_LABEL[source])})`].filter(Boolean).join(" ")).join(", ");
  const lines: Array<{ key: string; text: string; title?: string }> = [];

  const { highVolume, failedPayments } = suspect.named ?? {};
  if (highVolume) lines.push({ key: "volume", text: t("Ủng hộ {count} lần trong 1 giờ, đếm lúc quét.", { count: highVolume }) });
  if (failedPayments) {
    lines.push({
      key: "failed",
      text: t("{count} lần thanh toán thất bại, gần nhất {at}.", { count: failedPayments.count, at: time(failedPayments.lastAt) }),
    });
  }
  if (suspect.largeAmount) {
    const { amount, median, ratio } = suspect.largeAmount;
    lines.push({
      key: "amount",
      text: t("Khoản {amount} gấp {ratio} lần một khoản ủng hộ thông thường của dự án (trung vị {median}).", {
        amount: formatVnd(amount),
        ratio: ratio.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { maximumFractionDigits: 1 }),
        median: formatVnd(median),
      }),
    });
  }
  suspect.sharedBanks.forEach((bank, index) =>
    lines.push({
      key: `bank-${index}`,
      text: t("Trùng số tài khoản ••••{last4}: chủ dự án {owner}; người này {backer}.", {
        last4: bank.last4,
        owner: bankUses(bank.owner),
        backer: bankUses(bank.backer),
      }),
    }),
  );
  suspect.sharedIps.forEach((ip, index) => {
    const place = ip.network ? `${ip.range}, ${networkText(ip.network)}` : ip.range;
    if (ip.withOwner) {
      const values = { place, owner: time(ip.ownerLastUsedAt), backer: time(ip.lastUsedAt) };
      lines.push({
        key: `owner-${index}`,
        text: ip.publicNetwork
          ? t("Chung một IP công cộng (dải {place}) với chủ dự án, không tính điểm. Lần dùng gần nhất: chủ dự án {owner}, người này {backer}.", values)
          : t("Chung một IP (dải {place}) với chủ dự án. Lần dùng gần nhất: chủ dự án {owner}, người này {backer}.", values),
      });
    }
    if (ip.peers.length > 0 && !ip.publicNetwork) {
      lines.push({
        key: `group-${index}`,
        text: t("Chung một IP (dải {place}) với {count} người cam kết khác: {names}.", { place, count: ip.peers.length, names: peerNames(ip.peers) }),
        title: ip.peers.map((peer) => peer.name).join(", "),
      });
    }
  });
  for (const { range, addresses, peers } of suspect.subnets) {
    lines.push({
      key: `subnet-${range}`,
      text: t("Dải mạng {range}: {people} người cam kết, {addresses} IP khác nhau. Cùng dải với {names}.", {
        range,
        people: peers.length + 1,
        addresses,
        names: peerNames(peers),
      }),
      title: peers.map((peer) => peer.name).join(", "),
    });
  }
  if (suspect.hosting) {
    lines.push({
      key: "hosting",
      text: t("Cả {count} IP đã dùng đều của trung tâm dữ liệu / VPN: {networks}. Lần gần nhất: {at}.", {
        count: suspect.hosting.addresses,
        networks: suspect.networks.map(networkText).join(" · "),
        at: time(suspect.hosting.lastUsedAt),
      }),
    });
  }
  if (lines.length === 0) return null;
  return (
    <ul className="suspect-evidence" aria-label={t("Minh chứng")}>
      {lines.map(({ key, text, title }) => (
        <li key={key} title={title}>{text}</li>
      ))}
    </ul>
  );
}

const STATUS_LABEL = { open: "Đang cam kết", expired: "Đã bỏ (hết hạn)", paid: "Đã thanh toán", none: "Chưa có khoản thành công" } as const;

/** Cảnh báo không chỉ ra được từng người: nói rõ danh sách này lấy từ đâu. */
const BASIS_NOTE = {
  ring: "Mô hình chấm cách cam kết của cả dự án, không chỉ ra từng người. Dưới đây là những người có ít nhất một dấu hiệu.",
  combined: "Cảnh báo do nhiều dấu hiệu nhỏ cộng lại, không dấu hiệu nào đủ mạnh để chỉ ra một người. Dưới đây là những người có ít nhất một dấu hiệu.",
  everyone: "Cảnh báo đến từ cách cam kết của cả dự án, không ai có dấu hiệu riêng. Dưới đây là những người đã cam kết, số tiền lớn xếp trước.",
} as const;

/** Số khoản đã trả hiện sẵn của mỗi người, còn lại bấm "Xem thêm". */
const PAID_SHOWN = 3;

/** Từng khoản đã thanh toán của một người, mỗi khoản một nút hoàn. */
function PaidDonations({ suspect, disbursed, busy, onRefund }: { suspect: PledgeSuspect; disbursed: boolean; busy: boolean; onRefund: (donation: SuspectPaidDonation) => void }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const donations = suspect.paidDonations;
  if (donations.length === 0) return null;
  const hidden = donations.length - PAID_SHOWN;
  return (
    <>
      <ul className="suspect-paid" aria-label={t("Khoản đã thanh toán")}>
        {(expanded ? donations : donations.slice(0, PAID_SHOWN)).map((donation) => (
          <li key={donation.id}>
            <span>
              {t("Đã trả")} <b>{formatVnd(donation.amount)}</b> · {t(paymentMethodLabel(donation.paymentMethod))}
              {donation.paidAt && <> · {formatDay(donation.paidAt)}</>}
            </span>
            <button
              type="button"
              disabled={busy || disbursed}
              title={disbursed ? t("Dự án đã giải ngân cho chủ dự án nên không hoàn tiền qua hệ thống được nữa.") : undefined}
              aria-label={t("Hoàn {amount} cho {name}", { amount: formatVnd(donation.amount), name: suspect.name })}
              onClick={() => onRefund(donation)}
            >
              {t("Hoàn tiền")}
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 && !expanded && (
        <button className="link-inline suspect-paid-more" type="button" onClick={() => setExpanded(true)}>
          {t("Xem thêm {count} khoản đã trả", { count: hidden })}
        </button>
      )}
    </>
  );
}

type Props = {
  campaignId: string;
  campaignTitle: string;
  onClose: () => void;
  onViewUser: (userId: string) => void;
  onChanged: () => void;
};

/**
 * Danh sách tài khoản nghi là clone cam kết thổi phồng một chiến dịch, kèm dấu hiệu của từng
 * tài khoản. Admin tự quyết: hủy cam kết chưa trả của các tài khoản đã chọn (có thể khóa luôn), hoặc hoàn
 * từng khoản đã trả khi dự án chưa giải ngân.
 */
export function PledgeSuspectsDialog({ campaignId, campaignTitle, onClose, onViewUser, onChanged }: Props) {
  const t = useT();
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const dialog = useDialog();
  const [data, setData] = useState<PledgeIntegrity | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [refundDialog, refundDirectly] = useDirectRefund();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  useAutoDismiss(message, () => setMessage(null));

  useEffect(() => {
    const element = ref.current;
    if (element && !element.open) element.showModal();
  }, []);

  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let active = true;
    fetchPledgeSuspects(campaignId)
      .then((loaded) => {
        if (!active) return;
        setError("");
        setData(loaded);
        // Chọn sẵn tài khoản có tín hiệu mạnh và còn cam kết để hủy.
        setSelected(new Set(loaded.suspects.filter((s) => s.openPledges > 0 && s.signals.some((x) => STRONG.includes(x))).map((s) => s.userId)));
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : t("Không tải được danh sách.")));
    return () => {
      active = false;
    };
  }, [campaignId, reloadKey, t]);

  const toggle = (userId: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });

  async function handleVoid() {
    if (selected.size === 0) return;
    const result = await dialog.prompt({
      title: t("Hủy cam kết của {size} tài khoản", { size: selected.size }),
      message: (
        <>
          {t("Các cam kết")} <b>{t("chưa thanh toán")}</b> {t("của những tài khoản đã chọn cho “")}{campaignTitle}{t("” sẽ bị hủy và trừ khỏi tiến độ. Khoản đã thanh toán không bị ảnh hưởng. Cần nhập mã xác minh gửi qua email.")}
        </>
      ),
      label: t("Lý do (lưu nhật ký thao tác)"),
      placeholder: t("VD: Cùng IP và tạo cùng ngày với chủ dự án, không thanh toán…"),
      minLength: 5,
      maxLength: 500,
      checkbox: { label: t("Khóa luôn các tài khoản này"), hint: t("Thu hồi phiên đăng nhập; mở khóa được ở trang người dùng.") },
      confirmLabel: t("Hủy cam kết"),
      tone: "danger",
    });
    if (!result) return;
    setBusy(true);
    setMessage(null);
    try {
      const done = await voidSuspectPledges(campaignId, { userIds: [...selected], lockAccounts: result.checked, reason: result.value });
      setMessage({
        tone: "ok",
        text: t("Đã hủy {count} cam kết ({amount}){extra}.", { count: done.cancelled, amount: formatVnd(done.amount), extra: result.checked ? t(", khóa {locked} tài khoản", { locked: done.locked }) : "" }),
      });
      onChanged();
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("Không hủy được cam kết.") });
    } finally {
      setBusy(false);
    }
  }

  // Không ai có dấu hiệu riêng thì danh sách chỉ là người đã cam kết, không gọi là nghi vấn.
  const suspectCount = !data || data.basis === "everyone" ? 0 : data.suspects.length;

  async function handleRefund(donation: SuspectPaidDonation) {
    setMessage(null);
    try {
      const done = await refundDirectly({ ...donation, campaignTitle }, () => setBusy(true));
      if (!done) return;
      setMessage({ tone: "ok", text: done });
      onChanged();
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("Không hoàn được giao dịch") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    {refundDialog}
    <dialog
      ref={ref}
      className="app-dialog review-dialog suspect-dialog"
      aria-labelledby="pledge-suspects-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="review-head">
        <div>
          <p className="eyebrow">{t("Tài khoản nghi vấn")}</p>
          <h2 id="pledge-suspects-title">{campaignTitle}</h2>
        </div>
        <button className="review-close" type="button" aria-label={t("Đóng")} onClick={onClose}>
          <Icon name="x" size={20} />
        </button>
      </header>

      <div className="review-body">
        {error && <p className="form-error" role="alert">{error}</p>}
        {!data && !error && <p className="hint">{t("Đang phân tích…")}</p>}
        {data && (
          <>
            <div className="suspect-summary">
              <span>
                <b>{data.features.integrity_backer_count ?? 0}</b> {t("người cam kết")}
              </span>
              <span className={suspectCount > 0 ? "is-alert" : undefined}>
                <b>{suspectCount}</b> {t("tài khoản nghi vấn")}
              </span>
            </div>
            <p className="suspect-note">
              {t("Chỉ là gợi ý để kiểm tra, không phải kết luận: người góp nhiều có thể chỉ là hào phóng, người nhà hay bạn bè dùng chung wifi cũng có thể trùng IP.")}
            </p>

            {data.reasons.length > 0 && (
              <section className="suspect-section">
                <h3>{t("Dấu hiệu của chiến dịch")}</h3>
                <ul className="suspect-reasons">
                  {data.reasons.map((reason) => (
                    <li key={reason.group}>{riskReasonText(reason, t, locale)}</li>
                  ))}
                </ul>
                {data.countryChanges.length > 0 && (
                  <>
                    <p className="suspect-meta">{t("Các lần chủ dự án đổi quốc gia IP gần nhất:")}</p>
                    <ul className="suspect-evidence">
                      {data.countryChanges.map(({ from, to }) => (
                        <li key={`${from.at}-${to.at}`}>
                          {networkText(from.network)} {formatDateTime(from.at)} → {networkText(to.network)} {formatDateTime(to.at)}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

            <section className="suspect-section">
              <h3>{data.basis === "everyone" ? t("Người đã cam kết") : t("Tài khoản nghi vấn")}</h3>
              {data.basis !== "direct" && <p className="suspect-basis">{t(BASIS_NOTE[data.basis])}</p>}
              {data.disbursed && data.suspects.some((suspect) => suspect.paidDonations.length > 0) && (
                <p className="suspect-basis">{t("Dự án đã giải ngân cho chủ dự án nên không hoàn tiền qua hệ thống được nữa.")}</p>
              )}
              {data.suspects.length === 0 ? (
                <p className="table-muted">{t("Không có tài khoản nào đủ dấu hiệu nghi vấn.")}</p>
              ) : (
                <ul className="suspect-list">
                  {data.suspects.map((suspect) => (
                    <li key={suspect.userId} className={selected.has(suspect.userId) ? "is-selected" : undefined}>
                      <input
                        type="checkbox"
                        aria-label={t("Chọn {name}", { name: suspect.name })}
                        disabled={suspect.openPledges === 0}
                        checked={selected.has(suspect.userId)}
                        onChange={() => toggle(suspect.userId)}
                      />
                      <div className="suspect-main">
                        <div className="suspect-row">
                          <button className="suspect-name" type="button" onClick={() => onViewUser(suspect.userId)}>
                            {suspect.name}
                          </button>
                          <strong className="suspect-amount">{formatVnd(suspect.amount)}</strong>
                        </div>
                        <div className="suspect-row suspect-meta">
                          <span className="suspect-email" title={suspect.email}>{suspect.email}</span>
                          <span>
                            {t(STATUS_LABEL[suspect.status])}
                            {suspect.firstPledgeAt && <> · {formatDateTime(suspect.firstPledgeAt)}</>}
                          </span>
                        </div>
                        <p className="suspect-meta">
                          {t("Tài khoản tạo ngày")} {formatDay(suspect.accountCreatedAt)}
                        </p>
                        {suspect.networks.length > 0 && !suspect.hosting && (
                          <p className="suspect-meta">
                            {t("Mạng đã dùng:")} {suspect.networks.map(networkText).join(" · ")}
                          </p>
                        )}
                        <div className="suspect-tags">
                          {suspect.signals.map((signal) => (
                            <span key={signal} className={`tag ${STRONG.includes(signal) ? "tag-red" : "tag-amber"}`}>
                              {t(SIGNAL_LABEL[signal])}
                            </span>
                          ))}
                        </div>
                        <SuspectEvidence suspect={suspect} />
                        <PaidDonations suspect={suspect} disbursed={data.disbursed} busy={busy} onRefund={(donation) => void handleRefund(donation)} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {(data.countryChanges.length > 0 || data.suspects.some((suspect) => suspect.networks.length > 0)) && (
              <p className="table-muted">
                {t("Dữ liệu quốc gia và nhà mạng:")} <a href="https://db-ip.com" target="_blank" rel="noreferrer">IP Geolocation by DB-IP</a>
              </p>
            )}
            {message && (
              <p className={message.tone === "ok" ? "form-notice" : "form-error"} role={message.tone === "ok" ? "status" : "alert"}>
                {t(message.text)}
              </p>
            )}
            {data.suspects.length > 0 && (
              <div className="suspect-actions">
                <span className="table-muted">{t("Chỉ hủy được cam kết chưa thanh toán.")}</span>
                <button className="suspect-void" type="button" disabled={busy || selected.size === 0} onClick={() => void handleVoid()}>
                  {busy ? t("Đang xử lý…") : t("Hủy cam kết đã chọn ({size})", { size: selected.size })}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
    </>
  );
}
