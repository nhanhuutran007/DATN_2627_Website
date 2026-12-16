import { accessPointKey, isPublicIp, normalizeIp } from "../../common/network/ip-address";
import type { BlockedRequest, RejectedFlow } from "../../integrations/network/network-telemetry.gateway";
import { NetworkAlertKind, NetworkAlertLevel, type NetworkEvidence } from "./entities/network-alert.entity";

/** Một lần đăng nhập sai hoặc bị từ chối (nhật ký thao tác). `userId` null khi email không có tài khoản. */
export type LoginFailure = { at: number; ip: string; userId: string | null };

export type NetworkFinding = {
  kind: NetworkAlertKind;
  level: NetworkAlertLevel;
  sourceIp: string;
  evidence: NetworkEvidence;
  firstSeen: number;
  lastSeen: number;
};

/** Cửa sổ phân tích. Flow Logs tới trễ vài phút nên phải rộng hơn nhiều so với chu kỳ chạy. */
export const DETECTION_WINDOW_MS = 15 * 60_000;

/** Ngưỡng trong một cửa sổ. */
export const THRESHOLDS = {
  /** Số cổng khác nhau một IP ngoài đã thử. Người dùng thật chỉ dùng 80 và 443. */
  scanPorts: 15,
  /** Dịch vụ nội bộ chỉ gọi đúng đích đã khai báo, nên thử hai đích bị cấm hoặc lặp lại một đích là bất thường. */
  lateralTargets: 2,
  lateralPackets: 5,
  /** Giới hạn đăng nhập là 5 lần/phút/IP, nên 10 lần sai là thử liên tục ít nhất hai phút. */
  loginFailures: 10,
  /** Cùng một IP thử nhiều tài khoản: dò một mật khẩu phổ biến trên nhiều email. */
  sprayFailures: 15,
  sprayAccounts: 5,
  webAttacks: 5,
  webAttacksHigh: 20,
  /** Tường lửa chỉ chặn vì tần suất khi một IP đã vượt 2.000 yêu cầu/phút. */
  floodBlocked: 1,
  floodBlockedHigh: 500,
} as const;

/** Luật đếm tần suất của tường lửa (infra/terraform/waf.tf); các luật còn lại là luật nhận diện tấn công. */
const RATE_RULE = /^RateLimit/;
const MAX_LISTED = 30;

type Timed = { at: number };

function groupBy<T>(items: T[], key: (item: T) => string | null): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    if (id === null) continue;
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

function span(items: Timed[]): { firstSeen: number; lastSeen: number } {
  let firstSeen = items[0].at;
  let lastSeen = items[0].at;
  for (const { at } of items) {
    if (at < firstSeen) firstSeen = at;
    if (at > lastSeen) lastSeen = at;
  }
  return { firstSeen, lastSeen };
}

const distinct = <T>(items: T[]): T[] => [...new Set(items)];

/** Giá trị xuất hiện nhiều nhất đứng trước. */
function mostCommon(items: string[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([item]) => item);
}

const publicSource = (raw: string): string | null => {
  const ip = normalizeIp(raw);
  return ip && isPublicIp(ip) ? accessPointKey(ip) : null;
};

const privateSource = (raw: string): string | null => {
  const ip = normalizeIp(raw);
  return ip && !isPublicIp(ip) ? ip : null;
};

function portScans(flows: RejectedFlow[]): NetworkFinding[] {
  return [...groupBy(flows, (flow) => publicSource(flow.src))].flatMap(([sourceIp, group]) => {
    const ports = distinct(group.map((flow) => flow.port)).sort((a, b) => a - b);
    if (ports.length < THRESHOLDS.scanPorts) return [];
    return {
      kind: NetworkAlertKind.PORT_SCAN,
      // Đã bị chặn ở security group và là chuyện thường trên Internet: chỉ để biết, không bao giờ lên mức cao.
      level: NetworkAlertLevel.LOW,
      sourceIp,
      evidence: { events: group.length, ports: ports.slice(0, MAX_LISTED) },
      ...span(group),
    };
  });
}

function lateralMoves(flows: RejectedFlow[]): NetworkFinding[] {
  const internal = flows.filter((flow) => privateSource(flow.dst) !== null);
  return [...groupBy(internal, (flow) => privateSource(flow.src))].flatMap(([sourceIp, group]) => {
    const targets = distinct(group.map((flow) => `${flow.dst}:${flow.port}`)).sort();
    const packets = group.reduce((sum, flow) => sum + flow.packets, 0);
    if (targets.length < THRESHOLDS.lateralTargets && packets < THRESHOLDS.lateralPackets) return [];
    return {
      kind: NetworkAlertKind.LATERAL,
      level: NetworkAlertLevel.HIGH,
      sourceIp,
      evidence: { events: packets, targets: targets.slice(0, MAX_LISTED) },
      ...span(group),
    };
  });
}

function passwordGuessing(failures: LoginFailure[]): NetworkFinding[] {
  return [...groupBy(failures, (failure) => publicSource(failure.ip))].flatMap(([sourceIp, group]) => {
    if (group.length < THRESHOLDS.loginFailures) return [];
    const accounts = distinct(group.flatMap((failure) => failure.userId ?? [])).length;
    // Giao diện kiểm tra email trước khi hỏi mật khẩu, nên đăng nhập bằng email không tồn tại gần như chỉ đến từ
    // công cụ tự động; mỗi lần được tính như một tài khoản bị thử.
    const unknown = group.filter((failure) => failure.userId === null).length;
    const spraying = group.length >= THRESHOLDS.sprayFailures && accounts + unknown >= THRESHOLDS.sprayAccounts;
    return {
      kind: NetworkAlertKind.PASSWORD_GUESSING,
      level: spraying ? NetworkAlertLevel.HIGH : NetworkAlertLevel.MEDIUM,
      sourceIp,
      evidence: { events: group.length, accounts },
      ...span(group),
    };
  });
}

function webEvidence(requests: BlockedRequest[]): NetworkEvidence {
  return {
    events: requests.length,
    rules: mostCommon(requests.map((request) => request.rule), 5),
    paths: mostCommon(requests.map((request) => request.path), 5),
  };
}

function webFindings(requests: BlockedRequest[]): NetworkFinding[] {
  const findings: NetworkFinding[] = [];
  for (const [sourceIp, group] of groupBy(requests, (request) => publicSource(request.ip))) {
    const attacks = group.filter((request) => !RATE_RULE.test(request.rule));
    const flood = group.filter((request) => RATE_RULE.test(request.rule));
    if (attacks.length >= THRESHOLDS.webAttacks) {
      findings.push({
        kind: NetworkAlertKind.WEB_ATTACK,
        level: attacks.length >= THRESHOLDS.webAttacksHigh ? NetworkAlertLevel.HIGH : NetworkAlertLevel.MEDIUM,
        sourceIp,
        evidence: webEvidence(attacks),
        ...span(attacks),
      });
    }
    if (flood.length >= THRESHOLDS.floodBlocked) {
      findings.push({
        kind: NetworkAlertKind.FLOOD,
        level: flood.length >= THRESHOLDS.floodBlockedHigh ? NetworkAlertLevel.HIGH : NetworkAlertLevel.MEDIUM,
        sourceIp,
        evidence: webEvidence(flood),
        ...span(flood),
      });
    }
  }
  return findings;
}

/** Chấm mọi sự kiện trong một cửa sổ. Mỗi cặp (loại, nguồn) ra nhiều nhất một phát hiện. */
export function detect(input: {
  flows: RejectedFlow[];
  requests: BlockedRequest[];
  logins: LoginFailure[];
}): NetworkFinding[] {
  return [
    ...portScans(input.flows),
    ...lateralMoves(input.flows),
    ...passwordGuessing(input.logins),
    ...webFindings(input.requests),
  ];
}
