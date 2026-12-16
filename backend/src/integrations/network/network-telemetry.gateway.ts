import { CloudWatchLogsClient, FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { GetIPSetCommand, UpdateIPSetCommand, WAFOptimisticLockException, WAFV2Client } from "@aws-sdk/client-wafv2";
import { Logger } from "@nestjs/common";
import { isIPv6 } from "node:net";

/** Một kết nối TCP mới bị security group hoặc network ACL từ chối (VPC Flow Logs). */
export type RejectedFlow = { at: number; src: string; dst: string; port: number; packets: number };
/** Một yêu cầu bị AWS WAF chặn. */
export type BlockedRequest = { at: number; ip: string; rule: string; path: string };

/**
 * Nguồn nhật ký mạng và nơi áp danh sách IP bị chặn. `enforced` = false: không có tường lửa thật (chạy local),
 * danh sách chặn chỉ được ghi lại.
 */
export interface NetworkTelemetryGateway {
  readonly enforced: boolean;
  rejectedFlows(since: Date): Promise<RejectedFlow[]>;
  blockedRequests(since: Date): Promise<BlockedRequest[]>;
  /** Thay toàn bộ danh sách chặn của tường lửa bằng các dải này. Trả true nếu có thay đổi. */
  syncBlocks(cidrs: string[]): Promise<boolean>;
}

export const NETWORK_TELEMETRY = Symbol("NETWORK_TELEMETRY");

/** Luật của tường lửa áp danh sách chặn (infra/terraform/waf.tf); không tính là dấu hiệu tấn công mới. */
export const ADMIN_BLOCK_RULE = "AdminBlockedIps";

/**
 * Thứ tự trường khớp `log_format` trong infra/terraform/flow_logs.tf. Chỉ lấy gói SYN bị từ chối (TCP, cờ = 2): các gói
 * ACK/RST tới muộn sau khi kết nối đã đóng cũng bị ghi REJECT nhưng không phải là ai đó đang thử kết nối.
 */
const FLOW_PATTERN = "[start, src, dst, port, protocol=6, flags=2, action=REJECT, packets, bytes]";
const WAF_PATTERN = `{ ($.action = "BLOCK") && ($.terminatingRuleId != "${ADMIN_BLOCK_RULE}") }`;
/** Chặn trên số trang đọc mỗi lượt để một đợt tấn công lớn không làm job chạy mãi (10.000 dòng/trang). */
const MAX_PAGES = 20;

export function parseFlowLine(line: string): RejectedFlow | null {
  const [start, src, dst, port, , , , packets] = line.trim().split(/\s+/);
  const flow = { at: Number(start) * 1000, src, dst, port: Number(port), packets: Number(packets) };
  return src && dst && [flow.at, flow.port, flow.packets].every(Number.isFinite) ? flow : null;
}

type WafLog = {
  timestamp?: number;
  terminatingRuleId?: string;
  httpRequest?: { clientIp?: string; uri?: string; headers?: Array<{ name?: string; value?: string }> };
};

export function parseWafLine(line: string): BlockedRequest | null {
  let log: WafLog;
  try {
    log = JSON.parse(line) as WafLog;
  } catch {
    return null;
  }
  const request = log.httpRequest;
  // Sau Cloudflare, clientIp là máy của Cloudflare; IP người dùng nằm trong header này (Cloudflare luôn ghi đè nên
  // không giả được, vì ALB chỉ nhận kết nối từ Cloudflare).
  const forwarded = request?.headers?.find((header) => header.name?.toLowerCase() === "cf-connecting-ip")?.value;
  const ip = forwarded ?? request?.clientIp;
  if (!ip || !log.timestamp || !log.terminatingRuleId) return null;
  return { at: log.timestamp, ip, rule: log.terminatingRuleId, path: (request?.uri ?? "/").slice(0, 120) };
}

type IpSetRef = { id: string; name: string };

export class AwsNetworkTelemetryGateway implements NetworkTelemetryGateway {
  readonly enforced = true;
  private readonly logger = new Logger(AwsNetworkTelemetryGateway.name);
  private readonly logs: CloudWatchLogsClient;
  private readonly waf: WAFV2Client;

  constructor(
    private readonly config: {
      region: string;
      flowLogGroup: string;
      wafLogGroup: string;
      ipv4Set: IpSetRef;
      ipv6Set: IpSetRef;
    },
  ) {
    this.logs = new CloudWatchLogsClient({ region: config.region });
    this.waf = new WAFV2Client({ region: config.region });
  }

  async rejectedFlows(since: Date): Promise<RejectedFlow[]> {
    const lines = await this.read(this.config.flowLogGroup, FLOW_PATTERN, since);
    return lines.map(parseFlowLine).filter((flow): flow is RejectedFlow => flow !== null);
  }

  async blockedRequests(since: Date): Promise<BlockedRequest[]> {
    const lines = await this.read(this.config.wafLogGroup, WAF_PATTERN, since);
    return lines.map(parseWafLine).filter((request): request is BlockedRequest => request !== null);
  }

  async syncBlocks(cidrs: string[]): Promise<boolean> {
    const v6 = cidrs.filter((cidr) => isIPv6(cidr.split("/")[0]));
    const v4 = cidrs.filter((cidr) => !v6.includes(cidr));
    const changed = [await this.replaceSet(this.config.ipv4Set, v4), await this.replaceSet(this.config.ipv6Set, v6)];
    return changed.includes(true);
  }

  private async read(logGroupName: string, filterPattern: string, since: Date): Promise<string[]> {
    const lines: string[] = [];
    let nextToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await this.logs.send(
        new FilterLogEventsCommand({ logGroupName, filterPattern, startTime: since.getTime(), nextToken }),
      );
      for (const event of result.events ?? []) if (event.message) lines.push(event.message);
      nextToken = result.nextToken;
      if (!nextToken) return lines;
    }
    this.logger.warn(`${logGroupName}: quá nhiều sự kiện, chỉ phân tích ${lines.length} dòng đầu`);
    return lines;
  }

  private async replaceSet(set: IpSetRef, addresses: string[], retry = true): Promise<boolean> {
    const current = await this.waf.send(new GetIPSetCommand({ Id: set.id, Name: set.name, Scope: "REGIONAL" }));
    const existing = new Set((current.IPSet?.Addresses ?? []).map(canonicalCidr));
    const wanted = new Set(addresses.map(canonicalCidr));
    if (existing.size === wanted.size && [...wanted].every((address) => existing.has(address))) return false;
    try {
      await this.waf.send(
        new UpdateIPSetCommand({
          Id: set.id,
          Name: set.name,
          Scope: "REGIONAL",
          Addresses: [...wanted],
          LockToken: current.LockToken,
        }),
      );
      return true;
    } catch (error) {
      // Backend khác vừa cập nhật: đọc lại rồi thử thêm một lần.
      if (retry && error instanceof WAFOptimisticLockException) return this.replaceSet(set, addresses, false);
      throw error;
    }
  }
}

/** WAF trả IPv6 ở dạng viết đầy đủ; đưa về dạng rút gọn để so sánh. */
function canonicalCidr(cidr: string): string {
  const [address, prefix] = cidr.split("/");
  return isIPv6(address) ? `${new URL(`http://[${address}]`).hostname.slice(1, -1)}/${prefix}` : cidr;
}

/** Chạy local: không có nhật ký mạng và tường lửa, chỉ còn luật đọc nhật ký đăng nhập. */
export class LocalNetworkTelemetryGateway implements NetworkTelemetryGateway {
  readonly enforced = false;

  async rejectedFlows(): Promise<RejectedFlow[]> {
    return [];
  }

  async blockedRequests(): Promise<BlockedRequest[]> {
    return [];
  }

  async syncBlocks(): Promise<boolean> {
    return false;
  }
}

/** "id|name" của IP set, đặt bởi Terraform. */
function ipSetRef(value: string): IpSetRef {
  const [id, name] = value.split("|");
  return { id, name };
}

export function createNetworkTelemetryGateway(env: NodeJS.ProcessEnv = process.env): NetworkTelemetryGateway {
  const { NETSEC_FLOW_LOG_GROUP, NETSEC_WAF_LOG_GROUP, NETSEC_IPV4_SET, NETSEC_IPV6_SET } = env;
  if (!NETSEC_FLOW_LOG_GROUP || !NETSEC_WAF_LOG_GROUP || !NETSEC_IPV4_SET || !NETSEC_IPV6_SET) {
    return new LocalNetworkTelemetryGateway();
  }
  return new AwsNetworkTelemetryGateway({
    region: env.S3_REGION ?? "ap-southeast-1",
    flowLogGroup: NETSEC_FLOW_LOG_GROUP,
    wafLogGroup: NETSEC_WAF_LOG_GROUP,
    ipv4Set: ipSetRef(NETSEC_IPV4_SET),
    ipv6Set: ipSetRef(NETSEC_IPV6_SET),
  });
}
