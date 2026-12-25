import type { Translator } from "@/lib/i18n/translate";

/**
 * Công thức của từng luật rủi ro và của điểm cuối, kèm số liệu thật thay vào, để admin di chuột vào
 * nhãn là thấy điểm được tính ra sao. Hệ số và ngưỡng phải khớp:
 * - `ai-service/app/services/fraud_detector.py` (`_apply_rules`, `_apply_pledge_integrity_rules`, `score`);
 * - `backend/src/modules/admin/pledge-integrity.service.ts` (bản sao luật tài khoản clone);
 * - `backend/src/modules/admin/risk-alert.service.ts` (`ruleFallback`, khi dịch vụ AI không chạy);
 * - cảnh báo tự hủy (`campaigns.service.ts`), chứng từ trùng, lách lệnh cấm (điểm cố định).
 */

export type RuleFormula = {
  /** Công thức chung, vd. "Điểm = min(1; 0,5 + 0,25 × (n − 1))". */
  formula: string;
  /** Ý nghĩa các biến trong công thức. */
  where: string[];
  /** Điều kiện để luật bật. */
  condition: string;
  /** Số liệu thật thay vào; null khi cảnh báo cũ thiếu số liệu. */
  calc: string | null;
};

export type ScoreFormula = {
  formula: string;
  where: string[];
  /** Các bước thay số, theo thứ tự. */
  calc: string[];
  /** Ngưỡng các mức. */
  thresholds: string;
};

type Reason = { group: string; weight: number };

/** Luật dự phòng của backend: điểm = tổng trọng số (khác dịch vụ AI lấy luật nặng nhất). */
const FALLBACK_GROUPS = new Set(["frequency", "payment", "amount", "RULE_SUDDEN_PROFILE_CHANGE"]);
const ROUNDING = 0.011;
/** Dấu hiệu chưa được củng cố bằng tiền (nhóm nghi vấn nắm ít tiền) hạ về điểm này (`UNCORROBORATED_MAX`). */
const UNCORROBORATED_MAX = 0.2;
const OWNER_AMOUNT_SHARE_MIN = 0.25;
const GROUP_AMOUNT_SHARE_MIN = 0.5;
/** Điểm cố định của dấu hiệu lách lệnh cấm (`account-deletion.service.ts`). */
const BAN_EVASION_SCORE = 0.9;

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/** Số mũ viết dạng chữ số nhỏ phía trên: 12 → ¹². */
const sup = (value: number) => String(Math.round(value)).replace(/\d/g, (digit) => SUPERSCRIPT[Number(digit)]);

function formatters(locale: "vi" | "en") {
  const tag = locale === "en" ? "en-US" : "vi-VN";
  const fixed = (value: number, digits: number) =>
    value.toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return {
    /** Điểm: luôn 2 chữ số lẻ. */
    s: (value: number) => fixed(value, 2),
    /** Hằng số / số liệu: bỏ số 0 thừa. */
    c: (value: number) => value.toLocaleString(tag, { maximumFractionDigits: 4 }),
    p4: (value: number) => fixed(value, 4),
    pct: (value: number) => `${Math.round(value * 100)}%`,
    /** Dấu ngăn tham số: tiếng Việt dùng dấu phẩy thập phân nên ngăn bằng chấm phẩy. */
    sep: locale === "en" ? ", " : "; ",
  };
}

export function riskRuleFormula(
  reason: Reason,
  evidences: Record<string, number>,
  t: Translator,
  locale: "vi" | "en",
): RuleFormula | null {
  const { s, c, p4, pct, sep } = formatters(locale);
  const e = evidences;
  const num = (key: string): number | null => (typeof e[key] === "number" ? e[key] : null);
  const score = t("Điểm");
  const w = s(reason.weight);
  const backers = num("integrity_backer_count");
  /** "8/12 = 0,67" khi biết số người cam kết, không thì "0,67". */
  const ratioText = (ratio: number) => {
    if (backers && backers > 0) return `${Math.round(ratio * backers)}/${backers} = ${s(ratio)}`;
    return s(ratio);
  };
  /** Phép thay số khi luật bị hạ về 0,2 vì nhóm nghi vấn nắm ít tiền; null khi không thuộc trường hợp đó. */
  const weakCalc = (key: string, min: number): string | null => {
    const share = num(key);
    if (share === null || share >= min || Math.abs(reason.weight - UNCORROBORATED_MAX) > 1e-6) return null;
    return `${t("phần tiền cam kết")} = ${pct(share)} < ${pct(min)} → ${w}`;
  };
  const newMoneyNote = t("Tài khoản mới nắm dưới 50% tổng tiền cam kết → 0,2.");
  const ratioRule = (key: string, factor: number, where: string, condition: string, fraction: boolean, shareKey?: string): RuleFormula => {
    const r = num(key);
    const weak = shareKey ? weakCalc(shareKey, GROUP_AMOUNT_SHARE_MIN) : null;
    return {
      formula: `${score} = ${c(factor)} × r`,
      where: [where],
      condition: shareKey ? `${condition} ${newMoneyNote}` : condition,
      calc: weak ?? (r === null ? null : `r = ${fraction ? ratioText(r) : `${pct(r)} = ${s(r)}`} → ${c(factor)} × ${s(r)} = ${w}`),
    };
  };

  switch (reason.group) {
    case "RULE_SHARED_IP_WITH_OWNER": {
      const n = num("backers_shared_ip_owner");
      return {
        formula: `${score} = min(1${sep}${c(0.5)} + ${c(0.25)} × (n − 1))`,
        where: [t("n = số người cam kết từng đăng nhập từ cùng IP công khai với chủ dự án (nhật ký 180 ngày, không tính IP dùng chung như 4G)")],
        condition: t("Bật khi n ≥ 1. 1 người → 0,5 (Vừa), 2 người → 0,75 (Cao), từ 3 người → 1. Chỉ 1 người và người đó góp dưới 25% tổng tiền cam kết → 0,2."),
        calc:
          n === null
            ? null
            : (n < 2 ? weakCalc("backers_shared_ip_owner_amount_share", OWNER_AMOUNT_SHARE_MIN) : null) ??
              `n = ${c(n)} → min(1${sep}${c(0.5)} + ${c(0.25)} × ${c(n - 1)}) = ${w}`,
      };
    }
    case "RULE_SAME_BANK_AS_OWNER": {
      const n = num("backers_same_bank_owner");
      return {
        formula: `${score} = 1 ${t("(cố định)")}`,
        where: [t("n = số người cam kết khai cùng số tài khoản ngân hàng với chủ dự án")],
        condition: t("Bật khi n ≥ 1."),
        calc: n === null ? null : `n = ${c(n)} → ${w}`,
      };
    }
    case "RULE_SHARED_IP_BACKERS": {
      const g = num("backers_shared_ip_max_group");
      return {
        formula: `${score} = min(${c(0.6)}${sep}${c(0.2)} × g)`,
        where: [t("g = số người trong nhóm người cam kết dùng chung một IP đông nhất")],
        condition: t("Bật khi g ≥ 3. Tối đa 0,6 (Vừa): chung IP đơn thuần (ký túc xá, công ty) không lên Cao. Nhóm nắm dưới 50% tổng tiền cam kết → 0,2."),
        calc:
          g === null
            ? null
            : (weakCalc("backers_shared_ip_group_amount_share", GROUP_AMOUNT_SHARE_MIN) ??
              `g = ${c(g)} → min(${c(0.6)}${sep}${c(0.2)} × ${c(g)}) = ${w}`),
      };
    }
    case "RULE_SHARED_DEVICE_BACKERS":
    case "RULE_DORMANT_SHARED_IP": {
      const device = reason.group === "RULE_SHARED_DEVICE_BACKERS";
      const k = num(device ? "backers_device_switch_max" : "backers_shared_ip_dormant_max");
      return {
        formula: `${score} = min(1${sep}${c(0.25)} × k)`,
        where: [
          device
            ? t("k = số tài khoản cam kết đăng nhập từ cùng IP + cùng trình duyệt trong một khung 1 giờ")
            : t("k = số tài khoản cùng IP, tạo trên 7 ngày, trước khi cam kết hoạt động tối đa 1 ngày và chưa ủng hộ dự án khác"),
        ],
        condition: t("Bật khi k ≥ 3. 3 tài khoản → 0,75 (Cao), từ 4 tài khoản → 1."),
        calc: k === null ? null : `k = ${c(k)} → min(1${sep}${c(0.25)} × ${c(k)}) = ${w}`,
      };
    }
    case "RULE_SAME_SUBNET_BACKERS":
    case "RULE_HOSTING_IP_BACKERS": {
      const subnet = reason.group === "RULE_SAME_SUBNET_BACKERS";
      const g = num(subnet ? "backers_same_subnet_max_group" : "backers_hosting_ip");
      return {
        formula: `${score} = ${c(0.6)} × g / n`,
        where: [
          subnet
            ? t("g = nhóm người cam kết đông nhất dùng các IP khác nhau trong cùng dải IPv4 /24 (hoặc IPv6 /48)")
            : t("g = số người cam kết chỉ truy cập từ IP của trung tâm dữ liệu, đám mây hoặc VPN"),
          t("n = số người cam kết"),
        ],
        condition: subnet
          ? t("Bật khi g ≥ 4, g/n ≥ 50% và n ≥ 5. Tối đa 0,6 nên riêng luật này không lên Cao.")
          : t("Bật khi g/n ≥ 50% và n ≥ 5. Tối đa 0,6 nên riêng luật này không lên Cao."),
        calc: g === null || !backers ? null : `g = ${c(g)}, n = ${c(backers)} → ${c(0.6)} × ${c(g)} / ${c(backers)} = ${w}`,
      };
    }
    case "RULE_NEW_ACCOUNT_BACKERS":
      return ratioRule(
        "new_account_backer_ratio",
        0.6,
        t("r = tỷ lệ người cam kết có tài khoản tạo chưa tới 7 ngày trước khi cam kết"),
        t("Bật khi r ≥ 50% và chiến dịch có từ 5 người cam kết. Tối đa 0,6 nên riêng luật này không lên Cao."),
        true,
        "new_account_amount_share",
      );
    case "RULE_SINGLE_CAMPAIGN_BACKERS":
      return ratioRule(
        "single_campaign_backer_ratio",
        0.5,
        t("r = tỷ lệ người cam kết chưa ủng hộ dự án nào khác"),
        t("Bật khi r ≥ 80% và chiến dịch có từ 5 người cam kết. Tối đa 0,5 nên riêng luật này chỉ lên Vừa."),
        true,
        "new_account_amount_share",
      );
    case "RULE_PLEDGE_BURST":
      return ratioRule(
        "pledge_burst_ratio",
        0.7,
        t("r = số cam kết trong khung 1 giờ dày nhất / tổng số cam kết"),
        t("Bật khi r ≥ 60% và chiến dịch có từ 5 người cam kết."),
        false,
      );
    case "RULE_CLONE_PATTERN": {
      const a = num("new_account_backer_ratio");
      const b = num("single_campaign_backer_ratio");
      return {
        formula: `${score} = ${c(0.6)} ${t("(cố định)")}`,
        where: [
          t("a = tỷ lệ người cam kết là tài khoản mới (tạo chưa tới 7 ngày)"),
          t("b = tỷ lệ người cam kết chưa ủng hộ dự án nào khác"),
        ],
        condition: `${t("Bật khi cùng lúc a ≥ 50% và b ≥ 80% (có từ 5 người cam kết). Mẫu hành vi, không phải liên kết cứng nên tối đa Vừa.")} ${newMoneyNote}`,
        calc:
          weakCalc("new_account_amount_share", GROUP_AMOUNT_SHARE_MIN) ??
          (a === null || b === null ? null : `a = ${pct(a)}, b = ${pct(b)} → ${w}`),
      };
    }
    case "RULE_UNPAID_PLEDGES": {
      const r = num("unpaid_pledge_ratio");
      return {
        formula: `${score} = min(1${sep}r)`,
        where: [t("r = tỷ lệ cam kết không được thanh toán khi được yêu cầu")],
        condition: t("Bật khi r ≥ 50% và có từ 3 cam kết được yêu cầu thanh toán."),
        calc: r === null ? null : `r = ${pct(r)} → ${w}`,
      };
    }
    case "RULE_HIGH_VOLUME": {
      const n = num("contribution_count_1h");
      return {
        formula: `${score} = n / 10 ${t("(n > 5 thì bằng 1)")}`,
        where: [t("n = số lần nhiều nhất một tài khoản ủng hộ chiến dịch trong 1 giờ gần nhất")],
        condition: t("Nêu làm lý do khi điểm ≥ 0,3 (từ 3 lần)."),
        calc: n === null ? null : n > 5 ? `n = ${c(n)} > 5 → ${w}` : `n = ${c(n)} → ${c(n)} / 10 = ${w}`,
      };
    }
    case "frequency": {
      const n = num("contribution_count_1h");
      return {
        formula: `${score} = ${c(0.4)} ${t("(cố định)")}`,
        where: [t("n = số lần nhiều nhất một tài khoản ủng hộ chiến dịch trong 1 giờ gần nhất")],
        condition: t("Bật khi n ≥ 3."),
        calc: n === null ? null : `n = ${c(n)} → ${w}`,
      };
    }
    case "RULE_MANY_FAILED": {
      const failed = num("failed_payment_count");
      const total = num("total_payment_count");
      const ratio = failed !== null && total !== null ? failed / Math.max(1, total) : null;
      return {
        formula: `${score} = 2 × r ${t("(r > 50% thì bằng 1)")}`,
        where: [t("r = số thanh toán thất bại / tổng số giao dịch")],
        condition: t("Nêu làm lý do khi điểm ≥ 0,3 (r từ 15%)."),
        calc:
          ratio === null || failed === null || total === null
            ? null
            : `r = ${c(failed)}/${c(total)} = ${s(ratio)} → ${ratio > 0.5 ? w : `2 × ${s(ratio)} = ${w}`}`,
      };
    }
    case "payment": {
      const failed = num("failed_payment_count");
      return {
        formula: `${score} = ${c(0.35)} ${t("(cố định)")}`,
        where: [t("n = số thanh toán thất bại")],
        condition: t("Bật khi n ≥ 2."),
        calc: failed === null ? null : `n = ${c(failed)} → ${w}`,
      };
    }
    case "RULE_BIG_JUMP": {
      const z = num("amount_z_score");
      const ratio = num("amount_max_median_ratio");
      return {
        formula: `${score} = z / 5 ${t("(z > 3 thì bằng 1)")}`,
        where: [
          t("z = độ lệch của khoản lớn nhất so với các khoản khác (tính trên log số tiền)"),
          t("k = khoản lớn nhất / trung vị các khoản"),
        ],
        condition: t("Chỉ tính khi k ≥ 2; nêu làm lý do khi điểm ≥ 0,3 (z từ 1,5)."),
        calc:
          z === null
            ? null
            : `${ratio !== null ? `k = ${c(Math.round(ratio * 100) / 100)}, ` : ""}z = ${c(Math.round(z * 100) / 100)} → ${z > 3 ? w : `${c(Math.round(z * 100) / 100)} / 5 = ${w}`}`,
      };
    }
    case "amount": {
      const z = num("amount_z_score");
      return {
        formula: `${score} = ${c(0.25)} ${t("(cố định)")}`,
        where: [t("z = độ lệch của khoản lớn nhất so với các khoản khác (tính trên log số tiền)")],
        condition: t("Bật khi z ≥ 2."),
        calc: z === null ? null : `z = ${c(Math.round(z * 100) / 100)} → ${w}`,
      };
    }
    case "RULE_NEW_ACCOUNT": {
      const days = num("new_account_days");
      return {
        formula: `${score} = ${c(0.5)} ${t("(cố định)")}`,
        where: [t("d = số ngày từ khi tạo tài khoản chủ dự án")],
        condition: t("Bật khi d < 1 (tạo trong ngày)."),
        calc: days === null ? null : `d = ${c(days)} → ${w}`,
      };
    }
    case "RULE_SUDDEN_PROFILE_CHANGE": {
      const k = num("profile_change_frequency");
      return {
        formula: `${score} = k / 3 ${t("(k > 2 thì bằng 1)")}`,
        where: [t("k = số lần đổi họ tên, số điện thoại, tổ chức hoặc tài khoản ngân hàng trong 7 ngày")],
        condition: t("Bật khi k ≥ 1."),
        calc: k === null ? null : k > 2 ? `k = ${c(k)} > 2 → ${w}` : `k = ${c(k)} → ${c(k)} / 3 = ${w}`,
      };
    }
    case "RULE_SHARED_DEVICE": {
      const d = num("device_shared_accounts");
      return {
        formula: `${score} = n / 5 ${t("(n > 3 thì bằng 1)")}`,
        where: [t("n = số tài khoản dùng chung một thiết bị")],
        condition: t("Nêu làm lý do khi điểm ≥ 0,3."),
        calc: d === null ? null : `n = ${c(d)} → ${w}`,
      };
    }
    case "RULE_IP_CHANGES": {
      const x = num("ip_country_changes");
      return {
        formula: `${score} = n / 3 ${t("(n > 2 thì bằng 1)")}`,
        where: [t("n = số lần IP của chủ dự án đổi quốc gia trong vòng 2 giờ (30 ngày gần nhất, không tính VPN)")],
        condition: t("Nêu làm lý do khi điểm ≥ 0,3."),
        calc: x === null ? null : `n = ${c(x)} → ${w}`,
      };
    }
    case "ML_CLASSIFIER": {
      const top = num("score_model_top_percentile");
      const n = num("ml_transactions_scored");
      if (n === null) {
        return {
          formula: `m = ${t("phân vị rủi ro")}`,
          where: [t("Phân vị rủi ro: giao dịch này rủi ro hơn bao nhiêu phần giao dịch lúc huấn luyện")],
          condition: t("Nêu làm lý do khi m ≥ 0,9."),
          calc: `m = ${w}`,
        };
      }
      return {
        formula: "m = pₘₐₓⁿ",
        where: [
          t("pₘₐₓ = phân vị rủi ro của cam kết đáng ngờ nhất (rủi ro hơn bao nhiêu phần giao dịch lúc huấn luyện)"),
          t("n = số cam kết đã chấm (càng nhiều cam kết thì càng dễ có một cam kết cao do ngẫu nhiên)"),
        ],
        condition: t("Nêu làm lý do khi m ≥ 0,9."),
        calc: top === null ? `n = ${c(n)} → m = ${w}` : `n = ${c(n)} → ${p4(top)}${sup(n)} = ${w}`,
      };
    }
    case "ML_BACKER_RING":
      return {
        formula: `m = ${t("phân vị rủi ro")}`,
        where: [t("Phân vị của chiến dịch so với các chiến dịch bình thường, theo mô hình học trên dữ liệu mô phỏng nhóm tài khoản ảo")],
        condition: t("Từ ngưỡng gắn cờ (chọn trên dữ liệu kiểm định mô phỏng) trở lên thì điểm được nâng lên tối thiểu 0,35 (Vừa), không bao giờ lên Cao."),
        calc: `m = ${w}`,
      };
    case "ML_SUSPENSION_PATTERN":
      return {
        formula: `m = ${t("phân vị rủi ro")}`,
        where: [t("Phân vị rủi ro của chiến dịch theo mô hình học từ các dự án Kickstarter từng bị đình chỉ")],
        condition: t("Từ ngưỡng gắn cờ (chọn trên dữ liệu kiểm định) trở lên thì điểm được nâng lên tối thiểu 0,35 (Vừa)."),
        calc: `m = ${w}`,
      };
    case "owner_cancel": {
      const n = num("cancelled_campaigns_180d");
      return {
        formula: `${score} = min(1${sep}n / 4)`,
        where: [t("n = số chiến dịch chủ dự án tự hủy trong 180 ngày")],
        condition: t("Bật khi n ≥ 2; các lần hủy được nêu chia đều điểm."),
        calc: n === null ? null : `n = ${c(n)} → min(1${sep}${c(n)} / 4) = ${s(Math.min(1, n / 4))}`,
      };
    }
    case "receipt":
      return {
        formula: `${score} = ${c(0.5)} ${t("(cố định)")}`,
        where: [t("Ảnh chứng từ gần trùng ảnh đã dùng ở chiến dịch khác (so khớp ảnh)")],
        condition: t("Bật khi có ít nhất 1 ảnh gần trùng; admin cần tự đối chiếu."),
        calc: null,
      };
    case "ban_evasion":
      return {
        formula: `${score} = ${c(0.9)} ${t("(cố định)")}`,
        where: [t("Số tài khoản ngân hàng trùng với tài khoản đã bị khóa vì vi phạm")],
        condition: t("Bật khi có trùng."),
        calc: null,
      };
    default:
      return null;
  }
}

const LEVEL_TEXT: Record<"high" | "medium" | "low", string> = { high: "Cao", medium: "Vừa", low: "Thấp" };

/** Công thức điểm cuối của một cảnh báo, thay số thật vào. */
export function riskScoreFormula(
  alert: {
    reasons: Array<{ group: string; weight: number }>;
    evidences: Record<string, number>;
    score: number;
    method: string;
    level: "high" | "medium" | "low";
  },
  topRuleTitle: string | null,
  t: Translator,
  locale: "vi" | "en",
): ScoreFormula {
  const { s, c, p4, sep } = formatters(locale);
  const e = alert.evidences;
  const num = (key: string): number | null => (typeof e[key] === "number" ? e[key] : null);
  const score = t("Điểm");
  const groups = new Set(alert.reasons.map((reason) => reason.group));
  const result = t("{score} → mức {level}", { score: s(alert.score), level: t(LEVEL_TEXT[alert.level]) });
  const aiThresholds = t("Thấp < 0,35 (không cảnh báo) · Vừa 0,35 – 0,69 · Cao ≥ 0,7 (chặn giải ngân)");

  if (alert.method === "receipt" || groups.has("receipt")) {
    return {
      formula: `${score} = ${c(0.5)} ${t("(cố định)")}`,
      where: [t("Ảnh chứng từ gần trùng ảnh đã dùng: cần admin tự đối chiếu nên chỉ ở mức Vừa.")],
      calc: [result],
      thresholds: aiThresholds,
    };
  }
  // Lách lệnh cấm ghép vào cảnh báo đã có điểm cao hơn 0,9 (vd. tự hủy từ 4 lần = 1,0) thì giữ điểm cũ:
  // khi đó điểm do nhóm khác quyết định, rơi xuống nhánh của nhóm đó.
  const banDecides = groups.has("ban_evasion") && alert.score <= BAN_EVASION_SCORE + 1e-9;
  if (banDecides) {
    return {
      formula: `${score} = ${c(0.9)} ${t("(cố định)")}`,
      where: [t("Trùng số tài khoản ngân hàng với tài khoản đã bị khóa vì vi phạm: luôn ở mức Cao.")],
      calc: [result],
      thresholds: aiThresholds,
    };
  }
  if (groups.has("owner_cancel")) {
    const n = num("cancelled_campaigns_180d");
    return {
      formula: `${score} = min(1${sep}n / 4)`,
      where: [t("n = số chiến dịch chủ dự án tự hủy trong 180 ngày")],
      calc: [
        ...(n === null ? [] : [`n = ${c(n)} → min(1${sep}${c(n)} / 4) = ${s(Math.min(1, n / 4))}`]),
        ...(groups.has("ban_evasion")
          ? [t("Lách lệnh cấm chỉ cho 0,9, thấp hơn nên giữ điểm này")]
          : []),
        result,
      ],
      thresholds: t("2 lần hủy → Vừa · từ 3 lần → Cao"),
    };
  }

  const L = num("score_rule");
  const m = num("score_model");
  const lWhere =
    topRuleTitle !== null
      ? t("L = điểm của luật nặng nhất ({rule}); các luật khác không cộng thêm", { rule: topRuleTitle })
      : t("L = điểm của luật nặng nhất; các luật khác không cộng thêm");

  // Backend lấy thẳng điểm luật tài khoản clone (cao hơn điểm của dịch vụ AI): không tính lại công thức gộp.
  if (L !== null && num("score_integrity_override") === 1) {
    return {
      formula: `${score} = L`,
      where: [lWhere, t("Luật tài khoản clone ở backend cho điểm cao hơn điểm của dịch vụ AI nên lấy thẳng L.")],
      calc: [`${score} = ${s(L)}`, result],
      thresholds: aiThresholds,
    };
  }

  if (L !== null) {
    const where = [lWhere];
    const calc: string[] = [];
    let base: number;
    let formula: string;
    if (m !== null) {
      formula = `${score} = max(${c(0.75)} × L + ${c(0.25)} × m${sep}L)`;
      const tx = num("score_model_transactions");
      const top = num("score_model_top_percentile");
      const n = num("ml_transactions_scored");
      const suspension = num("suspension_risk_percentile");
      const txText =
        tx !== null && top !== null && n !== null ? `pₘₐₓⁿ = ${p4(top)}${sup(n)} = ${s(tx)}` : tx !== null ? s(tx) : null;
      if (txText !== null && suspension !== null) {
        where.push(t("m = điểm mô hình, lấy số lớn hơn giữa mô hình giao dịch và mô hình lúc duyệt"));
        calc.push(`m = max(${txText}${sep}${s(suspension)}) = ${s(m)}`);
      } else if (txText !== null) {
        where.push(t("m = điểm mô hình giao dịch: cam kết đáng ngờ nhất (pₘₐₓ) mũ số cam kết đã chấm (n)"));
        calc.push(`m = ${txText}`);
      } else {
        where.push(t("m = điểm mô hình lúc duyệt (phân vị rủi ro của chiến dịch)"));
        calc.push(`m = ${s(m)}`);
      }
      const ensemble = 0.75 * L + 0.25 * m;
      base = Math.max(ensemble, L);
      calc.push(
        `${score} = max(${c(0.75)} × ${s(L)} + ${c(0.25)} × ${s(m)}${sep}${s(L)}) = max(${s(ensemble)}${sep}${s(L)}) = ${s(base)}`,
      );
    } else {
      formula = `${score} = L`;
      where.push(t("Mô hình học máy không khả dụng nên chỉ dùng luật."));
      base = L;
      calc.push(`${score} = ${s(L)}`);
    }
    if (num("score_medium_floor") === 1) {
      calc.push(t("Mô hình lúc duyệt gắn cờ chiến dịch: nâng lên tối thiểu 0,35 → {v}", { v: s(alert.score) }));
    } else if (num("score_ring_floor") === 1) {
      calc.push(t("Mô hình nhóm tài khoản ảo gắn cờ chiến dịch: nâng lên tối thiểu 0,35 → {v}", { v: s(alert.score) }));
    } else if (alert.score > base + ROUNDING) {
      calc.push(t("Luật tài khoản clone ở backend cho điểm cao hơn nên lấy {v}", { v: s(alert.score) }));
    }
    calc.push(result);
    return { formula, where, calc, thresholds: aiThresholds };
  }

  // Luật dự phòng của backend khi dịch vụ AI không chạy: cộng trọng số.
  const fallback = alert.reasons.filter((reason) => FALLBACK_GROUPS.has(reason.group) && reason.weight > 0);
  if (alert.method === "rule" && fallback.length > 0) {
    const sum = fallback.reduce((total, reason) => total + reason.weight, 0);
    const calc = [
      `${score} = min(1${sep}${fallback.map((reason) => c(reason.weight)).join(" + ")}) = ${s(Math.min(1, sum))}`,
    ];
    if (alert.score > Math.min(1, sum) + ROUNDING) {
      calc.push(t("Luật tài khoản clone ở backend cho điểm cao hơn nên lấy {v}", { v: s(alert.score) }));
    }
    calc.push(result);
    return {
      formula: `${score} = min(1${sep}${t("tổng trọng số các luật đã bật")})`,
      where: [t("Dịch vụ AI không chạy nên backend cộng trọng số các luật dự phòng.")],
      calc,
      thresholds: t("Vừa ≥ 0,3 · Cao ≥ 0,6 (luật tài khoản clone: Vừa ≥ 0,35 · Cao ≥ 0,7)"),
    };
  }

  // Cảnh báo tạo trước khi lưu L và m: chỉ nêu công thức.
  return {
    formula: `${score} = max(${c(0.75)} × L + ${c(0.25)} × m${sep}L)`,
    where: [lWhere, t("m = điểm mô hình học máy (0 – 1)")],
    calc: [t("Cảnh báo này tạo trước khi hệ thống lưu L và m; quét lại để xem số thay vào."), result],
    thresholds: aiThresholds,
  };
}
