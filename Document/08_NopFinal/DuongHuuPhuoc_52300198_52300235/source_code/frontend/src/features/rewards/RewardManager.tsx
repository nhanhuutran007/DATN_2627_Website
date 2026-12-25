"use client";

import { useEffect, useState, type FormEvent } from "react";

import { ApiError } from "@/lib/api";
import {
  createRewardTier,
  fetchManagedRewardTiers,
  fetchRewardClaims,
  updateRewardTier,
  type RewardClaim,
  type RewardTier,
} from "@/lib/api/rewards";
import { formatVnd } from "@/lib/format";

import { RewardCard } from "./RewardCard";
import { draftToPayload, emptyTier, RewardTierFields, tierToDraft, validateTiers, type DraftTier } from "./RewardTiersEditor";
import { useT } from "@/lib/i18n/client";

type LoadState = "loading" | "ready" | "error";

const CLAIM_STATUS: Record<string, { label: string; tone: string }> = {
  completed: { label: "Đã thanh toán", tone: "tag-green" },
  pledged: { label: "Cam kết · chưa trả tiền", tone: "tag-amber" },
  awaiting_payment: { label: "Chờ thanh toán", tone: "tag-amber" },
  charge_failed: { label: "Trừ tiền thất bại", tone: "tag-red" },
};

/** Ngày (yyyy-mm-dd) theo giờ địa phương của mốc thời gian ISO. */
function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function message(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/**
 * Quản lý mức quà của một chiến dịch đã có: xem trước thẻ quà như người ủng hộ thấy,
 * sửa/ngừng nhận từng mức, thêm mức mới, và danh sách người nhận quà (backer report).
 */
export function RewardManager({ campaignId, closed, endDate }: { campaignId: string; closed: boolean; endDate?: string }) {
  const t = useT();
  // Mức quà mới: hạn chọn không muộn hơn ngày kết thúc, quà giao sau khi kết thúc.
  const deadline = endDate ? localDay(endDate) : "";
  const newTierRules = { deadline, requireDelivery: true };
  const [tiers, setTiers] = useState<RewardTier[]>([]);
  const [claims, setClaims] = useState<RewardClaim[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState<DraftTier>({ ...emptyTier, items: [] });
  const [editing, setEditing] = useState<{ id: string; draft: DraftTier } | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchManagedRewardTiers(campaignId), fetchRewardClaims(campaignId)])
      .then(([t, c]) => {
        if (cancelled) return;
        setTiers(t);
        setClaims(c);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, reloadKey]);

  const replace = (updated: RewardTier) => setTiers((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));

  const toggle = async (tier: RewardTier) => {
    setBusy(tier.id);
    setError("");
    try {
      const updated = await updateRewardTier(tier.id, { isActive: !tier.isActive });
      replace(updated);
      setNotice(updated.isActive ? t("Đã mở lại mức \"{title}\".", { title: tier.title }) : t("Đã ngừng nhận mức \"{title}\".", { title: tier.title }));
    } catch (err) {
      setError(message(err, t("Không cập nhật được mức quà.")));
    } finally {
      setBusy(null);
    }
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    const invalid = validateTiers([editing.draft], {}, t);
    if (invalid) {
      setError(invalid);
      return;
    }
    const original = tiers.find((entry) => entry.id === editing.id);
    const payload = draftToPayload(editing.draft);
    // Sau khi có người chọn, không gửi lại số tiền (máy chủ chặn đổi số tiền khi đã phát hành).
    if (original && Number(original.minAmount) === payload.minAmount) delete (payload as { minAmount?: number }).minAmount;
    setBusy(editing.id);
    setError("");
    try {
      const updated = await updateRewardTier(editing.id, payload);
      replace(updated);
      setEditing(null);
      setNotice(t("Đã lưu mức \"{title}\".", { title: updated.title }));
    } catch (err) {
      setError(message(err, t("Không lưu được mức quà.")));
    } finally {
      setBusy(null);
    }
  };

  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invalid = validateTiers([draft], newTierRules, t);
    if (invalid || !draft.title.trim()) {
      setError(invalid || t("Vui lòng nhập thông tin mức quà."));
      return;
    }
    setBusy("new");
    setError("");
    try {
      const created = await createRewardTier(campaignId, draftToPayload(draft, tiers.length));
      setTiers((prev) => [...prev, created]);
      setDraft({ ...emptyTier, items: [] });
      setAdding(false);
      setNotice(t("Đã thêm mức \"{title}\".", { title: created.title }));
    } catch (err) {
      setError(message(err, t("Không thêm được mức quà.")));
    } finally {
      setBusy(null);
    }
  };

  if (state === "loading") return <p className="hint" role="status">{t("Đang tải mức quà…")}</p>;
  if (state === "error") {
    return (
      <p className="form-error" role="alert">
        {t("Không tải được mức quà.")}{" "}
        <button className="link-button" type="button" onClick={() => { setState("loading"); setReloadKey((k) => k + 1); }}>{t("Thử lại")}</button>
      </p>
    );
  }

  const shippingClaims = claims.filter((claim) => claim.recipient);

  return (
    <div className="reward-manager">
      {tiers.length === 0 ? (
        <p className="hint">{t("Chiến dịch chưa có mức quà nào.")}</p>
      ) : (
        <ul className="reward-manager-grid">
          {tiers.map((tier) => (
            <li key={tier.id}>
              {editing?.id === tier.id ? (
                <form className="reward-edit" onSubmit={saveEdit}>
                  <RewardTierFields
                    tier={editing.draft}
                    lockAmount={tier.claimedCount > 0}
                    onChange={(next) => setEditing({ id: tier.id, draft: next })}
                  />
                  <div className="own-actions">
                    <button className="button button-primary button-sm" type="submit" disabled={busy === tier.id}>
                      {busy === tier.id ? t("Đang lưu…") : t("Lưu mức quà")}
                    </button>
                    <button className="button button-ghost button-sm" type="button" onClick={() => setEditing(null)}>{t("Hủy")}</button>
                  </div>
                </form>
              ) : (
                <RewardCard
                  tier={tier}
                  action={
                    !closed && (
                      <div className="own-actions">
                        <button className="button button-outline button-sm" type="button" onClick={() => { setEditing({ id: tier.id, draft: tierToDraft(tier) }); setError(""); }}>
                          {t("Sửa")}
                        </button>
                        <button className="button button-ghost button-sm" type="button" disabled={busy === tier.id} onClick={() => toggle(tier)}>
                          {tier.isActive ? t("Ngừng nhận") : t("Mở lại")}
                        </button>
                      </div>
                    )
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {!closed && tiers.length < 10 && (
        adding ? (
          <form className="reward-add" onSubmit={add}>
            <p className="reward-add-title">{t("Thêm mức quà")}</p>
            <RewardTierFields tier={draft} dateRules={newTierRules} onChange={setDraft} />
            <div className="own-actions">
              <button className="button button-primary button-sm" type="submit" disabled={busy === "new"}>
                {busy === "new" ? t("Đang thêm…") : t("Thêm mức")}
              </button>
              <button className="button button-ghost button-sm" type="button" onClick={() => setAdding(false)}>{t("Hủy")}</button>
            </div>
          </form>
        ) : (
          <button className="button button-outline button-sm reward-add-open" type="button" onClick={() => setAdding(true)}>
            {t("+ Thêm mức quà")}
          </button>
        )
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && !error && <p className="form-notice" role="status">{notice}</p>}

      <div className="reward-claims">
        <p className="reward-add-title">
          {t("Người nhận quà (")}{claims.length}){shippingClaims.length > 0 && t(" · {length} cần gửi tận nơi", { length: shippingClaims.length })}
        </p>
        {claims.length > 0 && (
          <p className="hint">
            {t("Gồm cả khoản đang cam kết (chưa trừ tiền). Chỉ gửi quà cho khoản “Đã thanh toán”; thông tin gửi quà không chia sẻ cho bên khác.")}
          </p>
        )}
        {claims.length === 0 ? (
          <p className="hint">{t("Chưa có khoản ủng hộ nào kèm quà.")}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t("Người ủng hộ")}</th>
                  <th scope="col">{t("Phần quà")}</th>
                  <th scope="col" className="num">{t("Số tiền")}</th>
                  <th scope="col">{t("Trạng thái")}</th>
                  <th scope="col">{t("Ngày")}</th>
                  <th scope="col">{t("Gửi quà tới")}</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((claim) => {
                  const status = CLAIM_STATUS[claim.status ?? "completed"] ?? { label: claim.status ?? "", tone: "" };
                  return (
                    <tr key={claim.donationId}>
                      <td>{claim.backerName}</td>
                      <td>{claim.tierTitle}</td>
                      <td className="num">{formatVnd(claim.amount)}</td>
                      <td><span className={`tag ${status.tone}`}>{t(status.label)}</span></td>
                      <td className="nowrap">{claim.completedAt ? new Date(claim.completedAt).toLocaleDateString("vi-VN") : "—"}</td>
                      <td>
                        {claim.recipient ? (
                          <>
                            <b>{claim.recipient.name}</b> · <a href={`tel:${claim.recipient.phone.replace(/[^0-9+]/g, "")}`}>{claim.recipient.phone}</a>
                            <br />
                            {claim.recipient.address}
                          </>
                        ) : (
                          <span className="hint">{t("Không cần giao, hoặc khoản cũ chưa có địa chỉ")}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
