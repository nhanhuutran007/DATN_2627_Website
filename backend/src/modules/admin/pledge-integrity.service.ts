import { Inject, Injectable, Optional } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";

import { accessPointKey, isPublicIp, normalizeIp, subnetKey } from "../../common/network/ip-address";
import { type IpNetwork, IpIntelService } from "../../common/network/ip-intel.service";
import { amountOutliers } from "../ai/ai.service";
import { COUNTED_DONATION_STATUSES, DonationStatus } from "../donations/entities/donation.entity";
import type { RiskAlert, RiskReason } from "./entities/risk-alert.entity";
import { REASON_MIN_WEIGHT } from "./risk-alert-decision";
import { topSignals } from "./risk-top-signal";

/**
 * Phát hiện chủ dự án dùng tài khoản clone cam kết để thổi phồng tiến độ (cấp chiến dịch).
 * Tính đặc trưng từ dữ liệu sẵn có: IP + trình duyệt trong nhật ký (kèm dải mạng, quốc gia, nhà mạng), số ngày
 * hoạt động, tài khoản ngân hàng, tuổi tài khoản, lịch sử ủng hộ, thời điểm cam kết, tỷ lệ trả sau khi đạt mục
 * tiêu. Đặc trưng được gửi sang
 * dịch vụ AI (`fraud_detector.py`); `integrityRules` là bản sao luật để dùng khi AI không chạy.
 * Kết quả chỉ để admin xem xét — không tự công khai hay tự xử lý.
 */

export const INTEGRITY_MIN_BACKERS = 5;
const NEW_ACCOUNT_DAYS = 7;
/**
 * Chung IP đơn thuần (ký túc xá, mạng công ty, nhà mạng di động) chỉ tới mức Vừa; lên Cao cần
 * thêm dấu hiệu khác: đăng nhập luân phiên trên cùng thiết bị, tài khoản tạo sẵn không hoạt động,
 * hoặc trùng IP / ngân hàng với chủ dự án.
 */
const SHARED_IP_ONLY_MAX = 0.6;
/**
 * Dấu hiệu chưa được củng cố bằng tiền: tài khoản ảo dựng ra để đẩy tiến độ phải nắm phần lớn số tiền cam kết,
 * còn người nhà chung Wi-Fi, bạn cùng phòng, bạn bè mới đăng ký lúc ra mắt thường góp phần nhỏ. Nhóm nghi vấn
 * nắm ít tiền thì điểm luật hạ về mức này (dưới ngưỡng nêu lý do 0,3; chỉ lên Vừa khi mô hình rất đáng ngờ).
 * Thiếu đặc trưng tỷ trọng tiền thì giữ điểm cũ.
 */
const UNCORROBORATED_MAX = 0.2;
/** Một người chung IP với chủ dự án phải nắm từ chừng này tổng tiền cam kết. */
const OWNER_AMOUNT_SHARE_MIN = 0.25;
/** Nhóm chung IP / tài khoản mới phải nắm từ chừng này tổng tiền cam kết. */
const GROUP_AMOUNT_SHARE_MIN = 0.5;
/** "Nhiều tài khoản mới chỉ ủng hộ dự án này" là mẫu hành vi, không phải liên kết cứng: tối đa mức Vừa. */
const CLONE_PATTERN_MAX = 0.6;
const uncorroborated = (share: number | undefined, min: number) => share !== undefined && share < min;
/** Nhiều tài khoản cùng IP + cùng trình duyệt trong khung này = một người đổi tài khoản liên tục. */
const DEVICE_SWITCH_WINDOW_MS = 3_600_000;
/** Tài khoản "tạo sẵn": quá 7 ngày tuổi mà trước khi cam kết chỉ hoạt động tối đa chừng này ngày. */
const DORMANT_MAX_ACTIVE_DAYS = 1;
const IP_LOOKBACK_DAYS = 180;
/** IPv4 dùng chung (CGNAT, wifi ký túc xá…): có từ chừng này tài khoản lâu năm không liên quan tới chủ dự án. */
const SHARED_NAT_MIN_OUTSIDERS = 5;
/** Tài khoản ngoài phải tạo từ chừng này ngày, để không thể dựng vội tài khoản nhằm "tẩy" một IP. */
const SHARED_NAT_OUTSIDER_AGE_DAYS = 30;
/** Nhóm nhỏ nhất để dấu hiệu "cùng dải mạng" có nghĩa: hàng xóm cùng nhà mạng dễ trùng /24. */
export const SUBNET_MIN_GROUP = 4;
/** Đổi quốc gia IP chỉ tính khi hai lần truy cập cách nhau dưới 2 giờ (không kịp di chuyển thật). */
const IMPOSSIBLE_TRAVEL_MS = 2 * 3_600_000;
const COUNTRY_LOOKBACK_DAYS = 30;
const COUNTRY_MAX_EVENTS = 2000;
/** Số mạng hiển thị cho mỗi tài khoản nghi vấn. */
const NETWORKS_PER_SUSPECT = 3;
/** Số lần đổi quốc gia gần nhất nêu ra làm minh chứng. */
const COUNTRY_CHANGES_SHOWN = 5;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Trạng thái tính là "đã cam kết cho dự án" (gồm cả cam kết đã hết hạn để soi lại sau này). */
const BACKER_STATUSES = [...COUNTED_DONATION_STATUSES, DonationStatus.EXPIRED];
const OPEN_STATUSES = [DonationStatus.PLEDGED, DonationStatus.AWAITING_PAYMENT, DonationStatus.CHARGE_FAILED];

export type SuspectSignal =
  | "shared_ip_owner"
  | "same_bank_owner"
  | "shared_ip_group"
  | "shared_device"
  | "dormant"
  | "shared_nat_owner"
  | "same_subnet"
  | "hosting_ip"
  | "new_account"
  | "single_campaign"
  | "burst"
  | "unpaid"
  | "large_amount"
  // Người mà lý do của cảnh báo chỉ thẳng (xem `review`), không phải dấu hiệu tài khoản clone.
  | "high_volume"
  | "failed_payments"
  | "model_flagged";

const STRONG_SIGNALS: SuspectSignal[] = ["shared_ip_owner", "same_bank_owner"];
/** Chỉ để admin biết, không đủ để coi là nghi vấn. */
const INFO_SIGNALS: SuspectSignal[] = ["shared_nat_owner"];
/** Tự nó đủ để xem xét dù không phải liên kết với chủ dự án: khoản lớn bất thường và người mà lý do chỉ thẳng. */
const NAMED_SIGNALS: SuspectSignal[] = ["large_amount", "high_volume", "failed_payments", "model_flagged"];
/** Luật tính theo tỷ lệ của cả nhóm → dấu hiệu của từng người làm nó bật. */
const RATIO_RULE_SIGNAL: Record<string, SuspectSignal> = {
  RULE_PLEDGE_BURST: "burst",
  RULE_NEW_ACCOUNT_BACKERS: "new_account",
  RULE_SINGLE_CAMPAIGN_BACKERS: "single_campaign",
  RULE_UNPAID_PLEDGES: "unpaid",
};
/** Số người cam kết nêu ra khi không ai có dấu hiệu riêng. */
const BACKERS_SHOWN = 20;
/** Số khoản lớn nhất nêu ra khi không khoản nào tự vượt ngưỡng bất thường. */
const LARGEST_PLEDGES_SHOWN = 5;

/** Minh chứng cho dấu hiệu "cùng dải mạng": dải nào, bao nhiêu IP, cùng với ai. Không chứa IP cụ thể. */
export type SuspectSubnet = {
  /** IPv4 /24 hoặc IPv6 /48, vd. `203.113.10.0/24`. */
  range: string;
  /** Số điểm truy cập khác nhau trong dải (IPv4, hoặc tiền tố IPv6 /64). */
  addresses: number;
  /** Những người cam kết khác cùng dải (không gồm chính người này). */
  peers: Array<{ userId: string; name: string }>;
};

/** Minh chứng cho các dấu hiệu chung IP: một IP (nêu theo dải, không nêu IP cụ thể) và những ai cùng dùng. */
export type SuspectSharedIp = {
  range: string;
  network: IpNetwork | null;
  /** IP công cộng (4G, wifi chung): chỉ để tham khảo, không tính điểm. */
  publicNetwork: boolean;
  /** Chủ dự án cũng dùng IP này. */
  withOwner: boolean;
  ownerLastUsedAt: Date | null;
  lastUsedAt: Date | null;
  /** Những người cam kết khác cùng dùng (không gồm chính người này). */
  peers: Array<{ userId: string; name: string }>;
};

/** Nơi khai báo số tài khoản: hồ sơ cá nhân, nhận giải ngân của dự án, yêu cầu hoàn tiền. */
export type BankSource = "profile" | "payout" | "refund";
export type BankUse = { bankName: string | null; source: BankSource };
/** Minh chứng trùng ngân hàng: chỉ nêu 4 số cuối. */
export type SuspectSharedBank = { last4: string; owner: BankUse[]; backer: BankUse[] };

/** Một lần chủ dự án đổi quốc gia IP quá nhanh. */
export type CountryChange = {
  from: { network: IpNetwork; at: Date };
  to: { network: IpNetwork; at: Date };
};

export type PledgeSuspect = {
  userId: string;
  name: string;
  email: string;
  accountCreatedAt: Date;
  firstPledgeAt: Date | null;
  amount: number;
  /** Số cam kết chưa trả của người này cho dự án (hủy được). */
  openPledges: number;
  /** `none`: chưa có khoản nào thành công (vd. chỉ có đơn thanh toán thất bại). */
  status: "open" | "expired" | "paid" | "none";
  signals: SuspectSignal[];
  /** Nhà mạng / quốc gia đã dùng (không trả IP thô); rỗng khi chưa cài dữ liệu GeoIP. */
  networks: IpNetwork[];
  /** Các dải mạng làm bật `same_subnet`, dải đông người nhất trước; rỗng khi không có dấu hiệu này. */
  subnets: SuspectSubnet[];
  /** Các IP dùng chung với chủ dự án hoặc nhóm người cam kết khác; IP chung với chủ dự án trước. */
  sharedIps: SuspectSharedIp[];
  /** Chỉ có khi mang dấu hiệu `hosting_ip` (nhà cung cấp xem ở `networks`). */
  hosting: { addresses: number; lastUsedAt: Date | null } | null;
  sharedBanks: SuspectSharedBank[];
  /** Chỉ có khi mang dấu hiệu `large_amount`: khoản lớn nhất của người này so với trung vị của dự án. */
  largeAmount: { amount: number; median: number; ratio: number } | null;
};

export type PledgeIntegrity = {
  features: Record<string, number>;
  reasons: RiskReason[];
  /** 0-1, cùng thang với dịch vụ AI. */
  score: number;
  suspects: PledgeSuspect[];
  /** Các lần đổi quốc gia IP của chủ dự án, mới nhất trước; rỗng khi chưa có dữ liệu GeoIP. */
  countryChanges: CountryChange[];
};

/** Khoản đã thanh toán, để admin hoàn từng khoản ngay trong danh sách. */
export type PaidDonation = { id: string; amount: number; paymentMethod: string | null; transferCode: string | null; paidAt: Date | null };

/** Số liệu đi kèm khi lý do của cảnh báo chỉ thẳng vào người này. */
export type NamedDetail = {
  /** Số lần ủng hộ trong 1 giờ, đếm lúc quét. */
  highVolume?: number;
  failedPayments?: { count: number; lastAt: Date | null };
};

export type ReviewedSuspect = PledgeSuspect & { paidDonations: PaidDonation[]; named?: NamedDetail };

export type PledgeReview = Omit<PledgeIntegrity, "suspects"> & {
  suspects: ReviewedSuspect[];
  /** Đã giải ngân cho chủ dự án: không hoàn tiền qua hệ thống được nữa. */
  disbursed: boolean;
  /**
   * Danh sách dựa vào đâu: `direct` = lý do chỉ ra được từng người; `ring` = mô hình chấm cả dự án; `combined` =
   * nhiều dấu hiệu nhỏ cộng lại (hai trường hợp này liệt kê người có ít nhất một dấu hiệu); `everyone` = không ai có
   * dấu hiệu riêng nên nêu những người cam kết nhiều tiền nhất.
   */
  basis: "direct" | "ring" | "combined" | "everyone";
};

type AnalyzeOptions = {
  /** Người được lý do của cảnh báo chỉ thẳng. */
  named?: ReadonlyMap<string, readonly SuspectSignal[]>;
  /** Cho phép liệt kê người chỉ có một dấu hiệu khi không luật nào chỉ ra được ai. */
  allowSingleSignal?: boolean;
  /** Cảnh báo có lý do số tiền: không khoản nào tự vượt ngưỡng bất thường thì nêu người góp khoản lớn nhất. */
  nameLargest?: boolean;
};

const ignorePrivateIps = () => process.env.RISK_IGNORE_PRIVATE_IPS !== "false";

/** Luật giống hệt `_apply_pledge_integrity_rules` ở ai-service. */
export function integrityRules(f: Record<string, number>): RiskReason[] {
  const reasons: RiskReason[] = [];
  const push = (group: string, label: string, weight: number) =>
    reasons.push({ group, label, weight: Math.round(Math.min(1, weight) * 1e6) / 1e6 });
  const backers = f.integrity_backer_count ?? 0;
  if ((f.backers_shared_ip_owner ?? 0) >= 1) {
    // Một người nhà góp ít tiền: chưa đủ để nghi chủ dự án tự cam kết.
    const weak = f.backers_shared_ip_owner < 2 && uncorroborated(f.backers_shared_ip_owner_amount_share, OWNER_AMOUNT_SHARE_MIN);
    push(
      "RULE_SHARED_IP_WITH_OWNER",
      "Người cam kết dùng chung địa chỉ IP với chủ dự án",
      weak ? UNCORROBORATED_MAX : 0.5 + 0.25 * (f.backers_shared_ip_owner - 1),
    );
  }
  if ((f.backers_same_bank_owner ?? 0) >= 1) {
    push("RULE_SAME_BANK_AS_OWNER", "Người cam kết trùng tài khoản ngân hàng với chủ dự án", 1);
  }
  if ((f.backers_shared_ip_max_group ?? 0) >= 3) {
    push(
      "RULE_SHARED_IP_BACKERS",
      "Nhiều người cam kết dùng chung một địa chỉ IP",
      uncorroborated(f.backers_shared_ip_group_amount_share, GROUP_AMOUNT_SHARE_MIN)
        ? UNCORROBORATED_MAX
        : Math.min(SHARED_IP_ONLY_MAX, 0.2 * f.backers_shared_ip_max_group),
    );
  }
  if ((f.backers_device_switch_max ?? 0) >= 3) {
    push(
      "RULE_SHARED_DEVICE_BACKERS",
      "Nhiều tài khoản cam kết đăng nhập luân phiên trên cùng một thiết bị",
      0.25 * f.backers_device_switch_max,
    );
  }
  if ((f.backers_shared_ip_dormant_max ?? 0) >= 3) {
    push(
      "RULE_DORMANT_SHARED_IP",
      "Nhiều tài khoản tạo sẵn không hoạt động dùng chung IP, chỉ cam kết cho dự án này",
      0.25 * f.backers_shared_ip_dormant_max,
    );
  }
  if (backers >= INTEGRITY_MIN_BACKERS) {
    const subnetGroup = f.backers_same_subnet_max_group ?? 0;
    if (subnetGroup >= SUBNET_MIN_GROUP && subnetGroup / backers >= 0.5) {
      push("RULE_SAME_SUBNET_BACKERS", "Nhiều người cam kết dùng các IP khác nhau trong cùng một dải mạng", (0.6 * subnetGroup) / backers);
    }
    const hosting = f.backers_hosting_ip ?? 0;
    if (hosting / backers >= 0.5) {
      push("RULE_HOSTING_IP_BACKERS", "Nhiều người cam kết truy cập từ trung tâm dữ liệu hoặc VPN", (0.6 * hosting) / backers);
    }
    const fresh = f.new_account_backer_ratio;
    const single = f.single_campaign_backer_ratio;
    // Dự án mới hay kéo người quen mới đăng ký: chỉ đáng xem khi tài khoản mới nắm phần lớn số tiền.
    const newMoneyLow = uncorroborated(f.new_account_amount_share, GROUP_AMOUNT_SHARE_MIN);
    if (fresh !== undefined && fresh >= 0.5) {
      push("RULE_NEW_ACCOUNT_BACKERS", "Phần lớn người cam kết là tài khoản mới tạo", newMoneyLow ? UNCORROBORATED_MAX : fresh * 0.6);
    }
    if (single !== undefined && single >= 0.8) {
      push(
        "RULE_SINGLE_CAMPAIGN_BACKERS",
        "Phần lớn người cam kết chưa từng ủng hộ dự án nào khác",
        newMoneyLow ? UNCORROBORATED_MAX : single * 0.5,
      );
    }
    if ((f.pledge_burst_ratio ?? 0) >= 0.6) {
      push("RULE_PLEDGE_BURST", "Cam kết dồn dập trong một khoảng thời gian ngắn", f.pledge_burst_ratio * 0.7);
    }
    if (fresh !== undefined && single !== undefined && fresh >= 0.5 && single >= 0.8) {
      push(
        "RULE_CLONE_PATTERN",
        "Nhiều tài khoản mới chỉ cam kết cho riêng dự án này",
        newMoneyLow ? UNCORROBORATED_MAX : CLONE_PATTERN_MAX,
      );
    }
  }
  if ((f.payment_requested_count ?? 0) >= 3 && (f.unpaid_pledge_ratio ?? 0) >= 0.5) {
    push("RULE_UNPAID_PLEDGES", "Phần lớn cam kết không được thanh toán sau khi dự án đạt mục tiêu", f.unpaid_pledge_ratio);
  }
  const countryChanges = f.ip_country_changes ?? 0;
  if (countryChanges >= 1) {
    push("RULE_IP_CHANGES", "Thay đổi quốc gia IP bất thường", countryChanges > 2 ? 1 : countryChanges / 3);
  }
  return reasons.sort((a, b) => b.weight - a.weight);
}

/** Các cặp truy cập liên tiếp ở hai quốc gia khác nhau mà cách nhau dưới `windowMs` (theo thứ tự thời gian). */
export function findCountryChanges<T extends { country: string; at: number }>(
  points: readonly T[],
  windowMs = IMPOSSIBLE_TRAVEL_MS,
): Array<[T, T]> {
  const changes: Array<[T, T]> = [];
  for (let i = 1; i < points.length; i += 1) {
    if (points[i].country !== points[i - 1].country && points[i].at - points[i - 1].at <= windowMs) changes.push([points[i - 1], points[i]]);
  }
  return changes;
}

/** Cửa sổ dài `windowMs` chứa nhiều mốc nhất: [số mốc, mốc bắt đầu]. */
export function densestWindow(times: number[], windowMs = HOUR_MS): { size: number; start: number } {
  const sorted = [...times].sort((a, b) => a - b);
  let best = { size: 0, start: Number.POSITIVE_INFINITY };
  for (let i = 0, j = 0; i < sorted.length; i += 1) {
    while (sorted[i] - sorted[j] > windowMs) j += 1;
    if (i - j + 1 > best.size) best = { size: i - j + 1, start: sorted[j] };
  }
  return best;
}

/** Khung dài `windowMs` có nhiều người khác nhau nhất: những người đó (theo thứ tự thời gian). */
export function busiestDistinctWindow(events: Array<{ at: number; userId: string }>, windowMs: number): string[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const inWindow = new Map<string, number>();
  let best: string[] = [];
  for (let i = 0, j = 0; i < sorted.length; i += 1) {
    inWindow.set(sorted[i].userId, (inWindow.get(sorted[i].userId) ?? 0) + 1);
    while (sorted[i].at - sorted[j].at > windowMs) {
      const left = (inWindow.get(sorted[j].userId) ?? 1) - 1;
      if (left === 0) inWindow.delete(sorted[j].userId);
      else inWindow.set(sorted[j].userId, left);
      j += 1;
    }
    if (inWindow.size > best.length) best = [...inWindow.keys()];
  }
  return best;
}

type BackerRow = {
  userId: string;
  name: string;
  email: string;
  createdAt: Date | string;
  firstAt: Date | string;
  amount: string | number;
  openPledges: string | number;
  expired: string | number;
};

/** Bỏ mạng trùng nhau (nhiều IP cùng nhà mạng), giữ tối đa `NETWORKS_PER_SUSPECT`. */
function distinctNetworks(networks: IpNetwork[]): IpNetwork[] {
  const byKey = new Map(networks.map((network) => [`${network.asn}|${network.country}`, network]));
  return [...byKey.values()].slice(0, NETWORKS_PER_SUSPECT);
}

type BankRow = { number: string; bankName?: string | null; source: BankSource };

/** Các nơi khai báo một số tài khoản, bỏ dòng trùng. */
function bankUses(rows: BankRow[], number: string): BankUse[] {
  const uses = rows.filter((row) => row.number === number).map(({ bankName, source }) => ({ bankName: bankName ?? null, source }));
  return [...new Map(uses.map((use) => [`${use.source}|${use.bankName}`, use])).values()];
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

/** Liên kết cứng với chủ dự án trước, rồi người được cảnh báo chỉ thẳng, rồi nhiều dấu hiệu và nhiều tiền. */
function sortSuspects<T extends PledgeSuspect>(suspects: T[]): T[] {
  const rank = ({ signals }: PledgeSuspect) =>
    signals.some((x) => STRONG_SIGNALS.includes(x)) ? 2 : signals.some((x) => NAMED_SIGNALS.includes(x)) ? 1 : 0;
  return suspects.sort((a, b) => rank(b) - rank(a) || b.signals.length - a.signals.length || b.amount - a.amount);
}

@Injectable()
export class PledgeIntegrityService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional()
    @Inject(IpIntelService)
    private readonly intel: IpIntelService | null = null,
  ) {}

  async analyze(campaignId: string, now = new Date()): Promise<PledgeIntegrity> {
    const { widened: _widened, everyone: _everyone, ...analysis } = await this.compute(campaignId, now);
    return analysis;
  }

  /**
   * Danh sách để admin xử lý một cảnh báo: ngoài dấu hiệu tài khoản clone còn nêu người mà lý do của cảnh báo chỉ
   * thẳng (ủng hộ dồn dập, thanh toán thất bại, cam kết đáng ngờ nhất), kèm các khoản đã thanh toán.
   */
  async review(campaignId: string, alert: Pick<RiskAlert, "reasons" | "evidences"> | null, now = new Date()): Promise<PledgeReview> {
    const listed = (alert?.reasons ?? []).filter((reason) => reason.weight > 0);
    const combined = alert !== null && listed.length === 0;
    const reasons = combined ? topSignals(alert.evidences ?? {}) : listed;
    const details = await this.namedPeople(campaignId, reasons, alert?.evidences ?? {});
    const named = new Map([...details].map(([userId, { signals }]) => [userId, signals]));

    const ring = reasons.some((reason) => reason.group === "ML_BACKER_RING");
    const { widened, everyone, ...analysis } = await this.compute(campaignId, now, {
      named,
      allowSingleSignal: ring || combined,
      nameLargest: reasons.some(({ group }) => group === "RULE_BIG_JUMP" || group === "amount"),
    });
    const listedIds = new Set(analysis.suspects.map((suspect) => suspect.userId));
    const outsiders = await this.outsiders([...named.keys()].filter((id) => !listedIds.has(id)), named);
    const suspects = sortSuspects([...analysis.suspects, ...outsiders]);

    const [paid, disbursed] = await Promise.all([
      this.paidDonations(campaignId, suspects.map((suspect) => suspect.userId)),
      this.disbursedIds([campaignId]),
    ]);
    return {
      ...analysis,
      suspects: suspects.map((suspect) => {
        const detail = details.get(suspect.userId)?.detail;
        return { ...suspect, paidDonations: paid.get(suspect.userId) ?? [], ...(detail ? { named: detail } : {}) };
      }),
      disbursed: disbursed.has(campaignId),
      basis: everyone ? "everyone" : widened ? (ring ? "ring" : "combined") : "direct",
    };
  }

  /** Người mà từng lý do của cảnh báo chỉ thẳng, kèm số liệu. */
  private async namedPeople(
    campaignId: string,
    reasons: readonly RiskReason[],
    evidences: Record<string, number>,
  ): Promise<Map<string, { signals: SuspectSignal[]; detail: NamedDetail }>> {
    const people = new Map<string, { signals: SuspectSignal[]; detail: NamedDetail }>();
    const name = (userId: string, signal: SuspectSignal, detail: NamedDetail = {}) => {
      const person = people.get(userId) ?? { signals: [], detail: {} };
      if (!person.signals.includes(signal)) person.signals.push(signal);
      Object.assign(person.detail, detail);
      people.set(userId, person);
    };
    const groups = new Set(reasons.map((reason) => reason.group));
    for (const { group, subject } of reasons) {
      if (!subject) continue;
      if (group === "RULE_HIGH_VOLUME" || group === "frequency") name(subject.userId, "high_volume", { highVolume: evidences.contribution_count_1h });
      if (group === "ML_CLASSIFIER") name(subject.userId, "model_flagged");
    }
    if (groups.has("RULE_MANY_FAILED") || groups.has("payment")) {
      const rows: Array<{ userId: string; failedCount: string | number; lastAt: Date | string | null }> = await this.dataSource.query(
        `SELECT user_id AS userId, COUNT(*) AS failedCount, MAX(created_at) AS lastAt FROM donations
          WHERE campaign_id = ? AND status = ? GROUP BY user_id`,
        [campaignId, DonationStatus.FAILED],
      );
      for (const row of rows) {
        name(row.userId, "failed_payments", {
          failedPayments: { count: Number(row.failedCount), lastAt: row.lastAt ? new Date(row.lastAt) : null },
        });
      }
    }
    return people;
  }

  /** Người được nêu tên nhưng không nằm trong số người cam kết (vd. mọi đơn đều thất bại). */
  private async outsiders(ids: string[], named: ReadonlyMap<string, readonly SuspectSignal[]>): Promise<PledgeSuspect[]> {
    if (ids.length === 0) return [];
    const rows: Array<{ userId: string; name: string; email: string; createdAt: Date | string }> = await this.dataSource.query(
      `SELECT id AS userId, name, email, created_at AS createdAt FROM users WHERE id IN (?)`,
      [ids],
    );
    return rows.map((row) => ({
      userId: row.userId,
      name: row.name,
      email: row.email,
      accountCreatedAt: new Date(row.createdAt),
      firstPledgeAt: null,
      amount: 0,
      openPledges: 0,
      status: "none",
      signals: [...(named.get(row.userId) ?? [])],
      networks: [],
      subnets: [],
      sharedIps: [],
      hosting: null,
      sharedBanks: [],
      largeAmount: null,
    }));
  }

  private async paidDonations(campaignId: string, userIds: string[]): Promise<Map<string, PaidDonation[]>> {
    const byUser = new Map<string, PaidDonation[]>();
    if (userIds.length === 0) return byUser;
    const rows: Array<Omit<PaidDonation, "amount" | "paidAt"> & { userId: string; amount: string | number; paidAt: Date | string | null }> =
      await this.dataSource.query(
        `SELECT id, user_id AS userId, amount, payment_method AS paymentMethod, transfer_code AS transferCode,
                COALESCE(completed_at, created_at) AS paidAt
           FROM donations WHERE campaign_id = ? AND user_id IN (?) AND status = ?
          ORDER BY amount DESC, created_at DESC`,
        [campaignId, userIds, DonationStatus.COMPLETED],
      );
    for (const { userId, id, amount, paymentMethod, transferCode, paidAt } of rows) {
      byUser.set(userId, [
        ...(byUser.get(userId) ?? []),
        { id, amount: Number(amount), paymentMethod: paymentMethod ?? null, transferCode: transferCode ?? null, paidAt: paidAt ? new Date(paidAt) : null },
      ]);
    }
    return byUser;
  }

  private async compute(campaignId: string, now: Date, options: AnalyzeOptions = {}): Promise<PledgeIntegrity & { widened: boolean; everyone: boolean }> {
    const [campaign] = await this.dataSource.query(`SELECT owner_id AS ownerId FROM campaigns WHERE id = ?`, [campaignId]);
    const ownerId: string | undefined = campaign?.ownerId;
    const backers: BackerRow[] = ownerId
      ? await this.dataSource.query(
          `SELECT d.user_id AS userId, u.name AS name, u.email AS email, u.created_at AS createdAt,
                  MIN(COALESCE(d.pledged_at, d.created_at)) AS firstAt, SUM(d.amount) AS amount,
                  SUM(d.status IN (?)) AS openPledges, SUM(d.status = ?) AS expired
             FROM donations d JOIN users u ON u.id = d.user_id
            WHERE d.campaign_id = ? AND d.status IN (?) AND d.user_id <> ?
            GROUP BY d.user_id, u.name, u.email, u.created_at`,
          [OPEN_STATUSES, DonationStatus.EXPIRED, campaignId, BACKER_STATUSES, ownerId],
        )
      : [];
    const n = backers.length;
    const ids = backers.map((b) => b.userId);

    const [otherCampaigns, ips, activeDays, ownerBanks, backerBanks, unpaidRows, donationRows] = await Promise.all([
      n
        ? this.dataSource.query(
            `SELECT user_id AS userId, COUNT(DISTINCT campaign_id) AS campaigns FROM donations
              WHERE user_id IN (?) AND status IN (?) GROUP BY user_id`,
            [ids, [...BACKER_STATUSES, DonationStatus.REFUNDED]],
          )
        : [],
      n
        ? this.dataSource.query(
            `SELECT user_id AS userId, ip_address AS ip, user_agent AS userAgent, created_at AS at FROM audit_logs
              WHERE user_id IN (?) AND ip_address IS NOT NULL AND created_at > ?`,
            [[...ids, ownerId], new Date(now.getTime() - IP_LOOKBACK_DAYS * DAY_MS)],
          )
        : [],
      // Mỗi ngày có hoạt động một dòng (mốc sớm nhất trong ngày) — đo tài khoản "tạo sẵn để đó".
      n
        ? this.dataSource.query(
            `SELECT user_id AS userId, MIN(created_at) AS at FROM audit_logs
              WHERE user_id IN (?) GROUP BY user_id, DATE(created_at)`,
            [ids],
          )
        : [],
      n
        ? this.dataSource.query(
            `SELECT bank_account_number AS number, bank_name AS bankName, 'profile' AS source
               FROM user_bank_accounts WHERE user_id = ?
             UNION SELECT p.bank_account_number, p.bank_name, 'payout' FROM campaign_payout_accounts p
               JOIN campaigns c ON c.id = p.campaign_id WHERE c.owner_id = ?`,
            [ownerId, ownerId],
          )
        : [],
      n
        ? this.dataSource.query(
            `SELECT user_id AS userId, bank_account_number AS number, bank_name AS bankName, 'profile' AS source
               FROM user_bank_accounts WHERE user_id IN (?)
             UNION SELECT user_id, bank_account_number, bank_name, 'refund' FROM refund_requests
               WHERE user_id IN (?) AND bank_account_number IS NOT NULL
             UNION SELECT c.owner_id, p.bank_account_number, p.bank_name, 'payout' FROM campaign_payout_accounts p
               JOIN campaigns c ON c.id = p.campaign_id WHERE c.owner_id IN (?)`,
            [ids, ids, ids],
          )
        : [],
      this.dataSource.query(
        `SELECT SUM(status = ?) AS expired, SUM(status = ?) AS paid FROM donations
          WHERE campaign_id = ? AND payment_requested_at IS NOT NULL`,
        [DonationStatus.EXPIRED, DonationStatus.COMPLETED, campaignId],
      ),
      // Từng khoản, cùng tập trạng thái với đặc trưng `amount_z_score` gửi sang dịch vụ AI.
      n
        ? this.dataSource.query(
            `SELECT user_id AS userId, amount AS pledgeAmount FROM donations WHERE campaign_id = ? AND status IN (?)`,
            [campaignId, [...COUNTED_DONATION_STATUSES]],
          )
        : [],
    ]);

    const campaignsOf = new Map<string, number>(
      (otherCampaigns as Array<{ userId: string; campaigns: string | number }>).map((r) => [r.userId, Number(r.campaigns)]),
    );
    // Người dùng → điểm truy cập (IPv4 hoặc tiền tố IPv6 /64) → một IP thật để tra dải mạng, nhà mạng.
    const filterIp = ignorePrivateIps();
    const ipsOf = new Map<string, Map<string, string>>();
    /** `người dùng|điểm truy cập` → lần dùng gần nhất. */
    const lastUse = new Map<string, number>();
    const lastUsedAt = (userId: string, point: string) => {
      const at = lastUse.get(`${userId}|${point}`);
      return at === undefined ? null : new Date(at);
    };
    /** Lượt hoạt động của người cam kết theo điểm truy cập + trình duyệt (xấp xỉ một thiết bị). */
    const eventsByDevice = new Map<string, { point: string; events: Array<{ at: number; userId: string }> }>();
    const backerIds = new Set(ids);
    for (const row of ips as Array<{ userId: string; ip: string; userAgent?: string | null; at?: Date | string }>) {
      const ip = normalizeIp(row.ip);
      if (!ip || (filterIp && !isPublicIp(ip))) continue;
      const point = accessPointKey(ip);
      const points = ipsOf.get(row.userId) ?? new Map<string, string>();
      points.set(point, ip);
      ipsOf.set(row.userId, points);
      if (row.at) {
        const key = `${row.userId}|${point}`;
        lastUse.set(key, Math.max(lastUse.get(key) ?? 0, new Date(row.at).getTime()));
      }
      const agent = row.userAgent?.trim();
      if (agent && row.at && backerIds.has(row.userId)) {
        const key = `${point}\n${agent}`;
        const device = eventsByDevice.get(key) ?? { point, events: [] };
        device.events.push({ at: new Date(row.at).getTime(), userId: row.userId });
        eventsByDevice.set(key, device);
      }
    }
    const activeAt = new Map<string, number[]>();
    for (const row of activeDays as Array<{ userId: string; at: Date | string }>) {
      const list = activeAt.get(row.userId) ?? [];
      list.push(new Date(row.at).getTime());
      activeAt.set(row.userId, list);
    }
    /** Tài khoản quá 7 ngày tuổi, chưa ủng hộ dự án khác, trước khi cam kết gần như không hoạt động. */
    const isDormant = (b: BackerRow) => {
      const created = new Date(b.createdAt).getTime();
      const first = new Date(b.firstAt).getTime();
      if (first - created < NEW_ACCOUNT_DAYS * DAY_MS) return false;
      if ((campaignsOf.get(b.userId) ?? 1) > 1) return false;
      // Không tính ngày đăng ký (phiên tạo tài khoản).
      const days = (activeAt.get(b.userId) ?? []).filter((at) => at >= created + DAY_MS && at < first).length;
      return days <= DORMANT_MAX_ACTIVE_DAYS;
    };
    const dormant = new Set(backers.filter(isDormant).map((b) => b.userId));
    const ownerPoints = (ownerId && ipsOf.get(ownerId)) || new Map<string, string>();
    const usersByPoint = new Map<string, Set<string>>();
    for (const id of ids) {
      for (const point of ipsOf.get(id)?.keys() ?? []) {
        const set = usersByPoint.get(point) ?? new Set<string>();
        set.add(id);
        usersByPoint.set(point, set);
      }
    }
    const natPoints = ownerId ? await this.sharedNatPoints(ownerId, ownerPoints, usersByPoint, now) : new Set<string>();
    // Nhiều tài khoản cam kết lần lượt đăng nhập trên cùng IP + trình duyệt trong 1 giờ. Bỏ qua mạng dùng chung:
    // ở đó nhiều người khác nhau cũng có cùng IP và cùng đời điện thoại, trình duyệt.
    let switchMax = 0;
    const switching = new Set<string>();
    for (const { point, events } of eventsByDevice.values()) {
      if (natPoints.has(point)) continue;
      const users = busiestDistinctWindow(events, DEVICE_SWITCH_WINDOW_MS);
      switchMax = Math.max(switchMax, users.length);
      if (users.length >= 3) for (const id of users) switching.add(id);
    }
    const ownerBankRows = ownerBanks as BankRow[];
    const ownerNumbers = new Set(ownerBankRows.map((r) => r.number));
    const sharedBankRows = (backerBanks as Array<BankRow & { userId: string }>).filter((r) => ownerNumbers.has(r.number));
    const sameBank = new Set(sharedBankRows.map((r) => r.userId));
    const sharedBanksOf = (userId: string): SuspectSharedBank[] => {
      const rows = sharedBankRows.filter((r) => r.userId === userId);
      return [...new Set(rows.map((r) => r.number))].map((number) => ({
        last4: number.slice(-4),
        owner: bankUses(ownerBankRows, number),
        backer: bankUses(rows, number),
      }));
    };

    const signalsOf = new Map<string, Set<SuspectSignal>>();
    const mark = (id: string, signal: SuspectSignal) => {
      const set = signalsOf.get(id) ?? new Set<SuspectSignal>();
      set.add(signal);
      signalsOf.set(id, set);
    };

    const nameOf = new Map(backers.map((b) => [b.userId, b.name]));
    const peersOf = (users: Iterable<string>, self: string) =>
      [...users].filter((id) => id !== self).map((id) => ({ userId: id, name: nameOf.get(id) ?? "" }));

    const amountOf = new Map(backers.map((b) => [b.userId, Number(b.amount) || 0]));
    const totalAmount = [...amountOf.values()].reduce((sum, amount) => sum + amount, 0);
    /** Phần tổng tiền cam kết do một nhóm người nắm (0 khi chưa có tiền). */
    const amountShare = (users: Iterable<string>) => {
      if (totalAmount <= 0) return 0;
      let sum = 0;
      for (const id of users) sum += amountOf.get(id) ?? 0;
      return round(sum / totalAmount);
    };

    let maxGroup = 0;
    let groupShare = 0;
    let dormantMax = 0;
    /** Điểm truy cập có nhóm người cam kết làm bật dấu hiệu chung IP / tài khoản tạo sẵn. */
    const groupPoints = new Set<string>();
    for (const [point, group] of usersByPoint) {
      if (natPoints.has(point)) continue;
      maxGroup = Math.max(maxGroup, group.size);
      if (group.size >= 3) groupShare = Math.max(groupShare, amountShare(group));
      if (group.size >= 3) for (const id of group) mark(id, "shared_ip_group");
      const sleepers = [...group].filter((id) => dormant.has(id));
      dormantMax = Math.max(dormantMax, sleepers.length);
      if (sleepers.length >= 2) for (const id of sleepers) mark(id, "dormant");
      if (group.size >= 3 || sleepers.length >= 2) groupPoints.add(point);
    }
    for (const id of switching) mark(id, "shared_device");

    // Nhóm clone đổi IP trong cùng một dải: chỉ xét khi có từ 2 điểm truy cập (một IP đã có luật chung IP).
    const subnets = new Map<string, { users: Set<string>; points: Set<string> }>();
    for (const id of ids) {
      for (const [point, ip] of ipsOf.get(id) ?? []) {
        if (natPoints.has(point)) continue;
        const key = subnetKey(ip);
        const entry = subnets.get(key) ?? { users: new Set<string>(), points: new Set<string>() };
        entry.users.add(id);
        entry.points.add(point);
        subnets.set(key, entry);
      }
    }
    let subnetGroup = 0;
    const subnetsOf = new Map<string, SuspectSubnet[]>();
    for (const [range, { users, points }] of subnets) {
      if (points.size < 2 || users.size < SUBNET_MIN_GROUP) continue;
      subnetGroup = Math.max(subnetGroup, users.size);
      for (const id of users) {
        mark(id, "same_subnet");
        subnetsOf.set(id, [...(subnetsOf.get(id) ?? []), { range, addresses: points.size, peers: peersOf(users, id) }]);
      }
    }

    // Người chỉ truy cập từ trung tâm dữ liệu/VPN; thỉnh thoảng bật VPN (có cả mạng thường) thì không tính.
    const networksOf = new Map<string, IpNetwork[]>();
    let hosting = 0;
    if (this.intel?.available) {
      for (const id of ids) {
        const networks = [...(ipsOf.get(id)?.values() ?? [])]
          .map((ip) => this.intel?.lookup(ip) ?? null)
          .filter((network): network is IpNetwork => network !== null);
        networksOf.set(id, networks);
        if (networks.length > 0 && networks.every((network) => network.kind === "hosting")) {
          hosting += 1;
          mark(id, "hosting_ip");
        }
      }
    }
    const countryChanges = ownerId && n ? await this.ownerCountryChanges(ownerId, now) : null;

    const sharedIpsOf = (userId: string): SuspectSharedIp[] =>
      [...(ipsOf.get(userId) ?? [])]
        .filter(([point]) => ownerPoints.has(point) || groupPoints.has(point))
        .map(([point, ip]) => ({
          range: subnetKey(ip),
          network: this.intel?.lookup(ip) ?? null,
          publicNetwork: natPoints.has(point),
          withOwner: ownerPoints.has(point),
          ownerLastUsedAt: ownerId ? lastUsedAt(ownerId, point) : null,
          lastUsedAt: lastUsedAt(userId, point),
          peers: peersOf(usersByPoint.get(point) ?? [], userId),
        }))
        .sort(
          (a, b) =>
            Number(a.publicNetwork) - Number(b.publicNetwork) ||
            Number(b.withOwner) - Number(a.withOwner) ||
            b.peers.length - a.peers.length,
        );
    const hostingOf = (userId: string): PledgeSuspect["hosting"] => {
      if (!signalsOf.get(userId)?.has("hosting_ip")) return null;
      const points = [...(ipsOf.get(userId)?.keys() ?? [])];
      const times = points.flatMap((point) => lastUsedAt(userId, point)?.getTime() ?? []);
      return { addresses: points.length, lastUsedAt: times.length ? new Date(Math.max(...times)) : null };
    };

    const firstAt = (b: BackerRow) => new Date(b.firstAt).getTime();
    const burst = densestWindow(backers.map(firstAt));
    const burstRatio = n ? burst.size / n : 0;
    const isBurst = n >= INTEGRITY_MIN_BACKERS && burstRatio >= 0.6;

    let sharedOwner = 0;
    let sharedNatOwner = 0;
    let fresh = 0;
    let single = 0;
    const ownerIpUsers: string[] = [];
    const freshUsers: string[] = [];
    for (const b of backers) {
      const common = [...(ipsOf.get(b.userId)?.keys() ?? [])].filter((point) => ownerPoints.has(point));
      if (common.some((point) => !natPoints.has(point))) {
        sharedOwner += 1;
        ownerIpUsers.push(b.userId);
        mark(b.userId, "shared_ip_owner");
      } else if (common.length > 0) {
        sharedNatOwner += 1;
        mark(b.userId, "shared_nat_owner");
      }
      if (sameBank.has(b.userId)) mark(b.userId, "same_bank_owner");
      // Tuổi âm (dữ liệu nhập lùi ngày) không nói lên điều gì: chỉ tính tài khoản tạo ngay trước khi cam kết.
      const age = firstAt(b) - new Date(b.createdAt).getTime();
      if (age >= 0 && age < NEW_ACCOUNT_DAYS * DAY_MS) {
        fresh += 1;
        freshUsers.push(b.userId);
        mark(b.userId, "new_account");
      }
      if ((campaignsOf.get(b.userId) ?? 1) <= 1) {
        single += 1;
        mark(b.userId, "single_campaign");
      }
      if (isBurst && firstAt(b) >= burst.start && firstAt(b) <= burst.start + HOUR_MS) mark(b.userId, "burst");
      if (Number(b.expired) > 0) mark(b.userId, "unpaid");
      for (const signal of options.named?.get(b.userId) ?? []) mark(b.userId, signal);
    }

    // Người góp khoản làm bật "Số tiền biến động bất thường": luật nằm ở phần chấm giao dịch nên không vào điểm ở đây.
    const pledges = (donationRows as Array<{ userId: string; pledgeAmount: string | number }>).map((row) => ({
      userId: row.userId,
      amount: Number(row.pledgeAmount) || 0,
    }));
    const { median: medianAmount, outliers } = amountOutliers(pledges);
    const top = pledges.reduce((max, { amount }) => Math.max(max, amount), 0);
    const large =
      outliers.length === 0 && options.nameLargest && medianAmount > 0
        ? pledges.filter(({ amount }) => amount === top && amount > medianAmount).slice(0, LARGEST_PLEDGES_SHOWN)
        : outliers;
    const largestOf = new Map<string, number>();
    for (const { userId, amount } of large) {
      largestOf.set(userId, Math.max(largestOf.get(userId) ?? 0, amount));
      mark(userId, "large_amount");
    }
    const largeAmountOf = (userId: string): PledgeSuspect["largeAmount"] => {
      const amount = largestOf.get(userId);
      return amount === undefined ? null : { amount, median: medianAmount, ratio: round(amount / medianAmount) };
    };

    // Đặc trưng riêng cho mô hình nhóm tài khoản ảo ở ai-service (`backer_ring.py`, khớp `ring_features` của
    // scripts/simulate_pledge_fraud.py): độ tập trung tiền, độ dồn cam kết theo ngày/tuần, lịch sử ủng hộ.
    const ringFeatures = (): Record<string, number> => {
      if (n === 0) return {};
      const amounts = backers.map((b) => amountOf.get(b.userId) ?? 0);
      const sorted = [...amounts].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const mean = totalAmount / n;
      const otherOf = (b: BackerRow) => (campaignsOf.get(b.userId) ?? 1) - 1;
      const atMostOneOther = backers.filter((b) => otherOf(b) <= 1).map((b) => b.userId);
      const times = backers.map(firstAt);
      return {
        ring_one_other_ratio: round(atMostOneOther.length / n),
        ring_single_amount_share: amountShare(backers.filter((b) => otherOf(b) <= 0).map((b) => b.userId)),
        ring_one_other_amount_share: amountShare(atMostOneOther),
        ring_burst_24h_ratio: round(densestWindow(times, DAY_MS).size / n),
        ring_burst_7d_ratio: round(densestWindow(times, 7 * DAY_MS).size / n),
        ring_top_amount_share: totalAmount > 0 ? round(Math.max(...amounts) / totalAmount) : 0,
        ring_log_mean_median_gap: round(Math.log1p(mean) - Math.log1p(median)),
      };
    };

    const expired = Number(unpaidRows?.[0]?.expired ?? 0);
    const paid = Number(unpaidRows?.[0]?.paid ?? 0);
    const requested = expired + paid;
    const features: Record<string, number> = {
      integrity_backer_count: n,
      backers_shared_ip_owner: sharedOwner,
      backers_shared_ip_max_group: maxGroup,
      backers_device_switch_max: switchMax,
      backers_shared_ip_dormant_max: dormantMax,
      backers_same_bank_owner: sameBank.size,
      backers_shared_nat_owner: sharedNatOwner,
      backers_same_subnet_max_group: subnetGroup,
      ...(this.intel?.available ? { backers_hosting_ip: hosting } : {}),
      ...(countryChanges !== null ? { ip_country_changes: countryChanges.length } : {}),
      ...(n
        ? {
            new_account_backer_ratio: round(fresh / n),
            single_campaign_backer_ratio: round(single / n),
            pledge_burst_ratio: round(burstRatio),
            // Tỷ trọng tiền của nhóm nghi vấn: chưa có tiền (tổng 0) thì không gửi, luật giữ điểm cũ.
            ...(totalAmount > 0
              ? {
                  backers_shared_ip_owner_amount_share: amountShare(ownerIpUsers),
                  backers_shared_ip_group_amount_share: groupShare,
                  new_account_amount_share: amountShare(freshUsers),
                  ...ringFeatures(),
                }
              : {}),
          }
        : {}),
      payment_requested_count: requested,
      ...(requested ? { unpaid_pledge_ratio: round(expired / requested) } : {}),
    };
    const reasons = integrityRules(features);
    const score = reasons.reduce((max, r) => Math.max(max, r.weight), 0);

    // Luật tầng mạng đã bật thì nêu đúng những tài khoản làm nó bật, dù mỗi người chỉ có một dấu hiệu.
    const fired = new Set(reasons.map((reason) => reason.group));
    const realReasons = reasons.filter((reason) => reason.weight >= REASON_MIN_WEIGHT).map((reason) => reason.group);
    // Không luật nào chỉ ra được ai (đổi quốc gia IP là việc của chủ dự án).
    const widened = options.allowSingleSignal === true && !realReasons.some((group) => group !== "RULE_IP_CHANGES");
    const sufficient: SuspectSignal[] = [
      ...STRONG_SIGNALS,
      ...NAMED_SIGNALS,
      // Luật tỷ lệ là lý do thật thì phải thấy được những người làm nó bật.
      ...realReasons.flatMap((group) => RATIO_RULE_SIGNAL[group] ?? []),
      ...(fired.has("RULE_SHARED_IP_BACKERS") ? (["shared_ip_group"] as const) : []),
      ...(fired.has("RULE_SAME_SUBNET_BACKERS") ? (["same_subnet"] as const) : []),
      ...(fired.has("RULE_HOSTING_IP_BACKERS") ? (["hosting_ip"] as const) : []),
    ];
    const minSignals = widened ? 1 : 2;
    const people = backers
      .map((b): PledgeSuspect => ({
        userId: b.userId,
        name: b.name,
        email: b.email,
        accountCreatedAt: new Date(b.createdAt),
        firstPledgeAt: new Date(b.firstAt),
        amount: Number(b.amount),
        openPledges: Number(b.openPledges),
        status: Number(b.openPledges) > 0 ? "open" : Number(b.expired) > 0 ? "expired" : "paid",
        signals: [...(signalsOf.get(b.userId) ?? [])],
        networks: distinctNetworks(networksOf.get(b.userId) ?? []),
        subnets: (subnetsOf.get(b.userId) ?? []).sort((x, y) => y.peers.length - x.peers.length),
        sharedIps: sharedIpsOf(b.userId),
        hosting: hostingOf(b.userId),
        sharedBanks: sharedBanksOf(b.userId),
        largeAmount: largeAmountOf(b.userId),
      }));
    const flagged = people
      // Một tín hiệu đủ mạnh (IP/ngân hàng trùng chủ dự án, khoản lớn bất thường, hoặc dấu hiệu của luật đã bật) hoặc từ 2 tín hiệu yếu trở lên.
      .filter((s) => s.signals.some((x) => sufficient.includes(x)) || s.signals.filter((x) => !INFO_SIGNALS.includes(x)).length >= minSignals);
    // Cảnh báo của cả dự án mà không ai có dấu hiệu riêng: vẫn nêu người đã cam kết để admin có chỗ xem.
    const everyone = widened && flagged.length === 0;
    const suspects = sortSuspects(everyone ? people : flagged).slice(0, everyone ? BACKERS_SHOWN : undefined);

    return { features, reasons, score, suspects, countryChanges: (countryChanges ?? []).slice(-COUNTRY_CHANGES_SHOWN).reverse(), widened, everyone };
  }

  /**
   * IPv4 mà nhiều người không liên quan cùng dùng (CGNAT của nhà mạng di động, wifi ký túc xá, quán cà phê):
   * trùng IP ở đây không nói lên quan hệ giữa hai người. Nhận biết bằng tên nhà mạng di động, hoặc bằng số tài
   * khoản lâu năm khác từng dùng IP đó mà chưa ủng hộ dự án nào của chủ dự án này (không ít hơn số người trong cuộc).
   * IPv6 không cần xét: mỗi thuê bao có tiền tố /64 riêng.
   */
  private async sharedNatPoints(
    ownerId: string,
    ownerPoints: ReadonlyMap<string, string>,
    usersByPoint: ReadonlyMap<string, ReadonlySet<string>>,
    now: Date,
  ): Promise<Set<string>> {
    const insiders = new Map<string, number>();
    for (const [point, users] of usersByPoint) {
      if (point.includes(":")) continue;
      // Mạng di động loại khỏi cả luật dải mạng nên xét mọi IP, kể cả IP chỉ một người dùng.
      const count = users.size + (ownerPoints.has(point) ? 1 : 0);
      insiders.set(point, count);
    }
    const shared = new Set<string>();
    const candidates: string[] = [];
    for (const [ip, count] of insiders) {
      if (this.intel?.lookup(ip)?.kind === "mobile") shared.add(ip);
      else if (count >= 2) candidates.push(ip);
    }
    if (candidates.length === 0) return shared;
    const rows: Array<{ ip: string; outsiders: string | number }> = await this.dataSource.query(
      `SELECT REPLACE(a.ip_address, '::ffff:', '') AS ip, COUNT(DISTINCT a.user_id) AS outsiders
         FROM audit_logs a JOIN users u ON u.id = a.user_id
        WHERE a.ip_address IN (?) AND a.created_at > ? AND u.created_at < ? AND a.user_id <> ?
          AND NOT EXISTS (
                SELECT 1 FROM donations d JOIN campaigns c ON c.id = d.campaign_id
                 WHERE d.user_id = a.user_id AND c.owner_id = ?)
        GROUP BY REPLACE(a.ip_address, '::ffff:', '')`,
      [
        candidates.flatMap((ip) => [ip, `::ffff:${ip}`]),
        new Date(now.getTime() - IP_LOOKBACK_DAYS * DAY_MS),
        new Date(now.getTime() - SHARED_NAT_OUTSIDER_AGE_DAYS * DAY_MS),
        ownerId,
        ownerId,
      ],
    );
    for (const row of rows) {
      const outsiders = Number(row.outsiders);
      if (outsiders >= Math.max(SHARED_NAT_MIN_OUTSIDERS, insiders.get(row.ip) ?? 0)) shared.add(row.ip);
    }
    return shared;
  }

  /** Các lần chủ dự án "đổi quốc gia" quá nhanh trong 30 ngày; null khi chưa có dữ liệu GeoIP. */
  private async ownerCountryChanges(ownerId: string, now: Date): Promise<CountryChange[] | null> {
    const intel = this.intel;
    if (!intel?.available) return null;
    const rows: Array<{ ip: string; at: Date | string }> = await this.dataSource.query(
      `SELECT ip_address AS ip, created_at AS at FROM audit_logs
        WHERE user_id = ? AND ip_address IS NOT NULL AND created_at > ?
        ORDER BY created_at DESC LIMIT ${COUNTRY_MAX_EVENTS}`,
      [ownerId, new Date(now.getTime() - COUNTRY_LOOKBACK_DAYS * DAY_MS)],
    );
    const points = rows.reverse().flatMap((row) => {
      const network = intel.lookup(row.ip);
      // VPN/trung tâm dữ liệu cho biết vị trí máy chủ, không phải vị trí người dùng.
      if (!network?.country || network.kind === "hosting") return [];
      return [{ country: network.country, network, at: new Date(row.at).getTime() }];
    });
    return findCountryChanges(points).map(([from, to]) => ({
      from: { network: from.network, at: new Date(from.at) },
      to: { network: to.network, at: new Date(to.at) },
    }));
  }

  /** Chiến dịch đã giải ngân (không cần quét nữa). */
  async disbursedIds(campaignIds: string[]): Promise<Set<string>> {
    if (campaignIds.length === 0) return new Set();
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT campaign_id AS id FROM campaign_disbursements WHERE campaign_id IN (?)`,
      [campaignIds],
    );
    return new Set(rows.map((r) => r.id));
  }
}
