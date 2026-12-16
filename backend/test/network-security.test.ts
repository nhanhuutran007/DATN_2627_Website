import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { requestContext } from "../src/common/audit/request-context";
import {
  type BlockedRequest,
  createNetworkTelemetryGateway,
  type NetworkTelemetryGateway,
  parseFlowLine,
  parseWafLine,
  type RejectedFlow,
} from "../src/integrations/network/network-telemetry.gateway";
import { detect, type LoginFailure } from "../src/modules/network-security/detection";
import {
  NetworkAlert,
  NetworkAlertKind,
  NetworkAlertLevel,
  NetworkAlertStatus,
} from "../src/modules/network-security/entities/network-alert.entity";
import { NetworkBlock } from "../src/modules/network-security/entities/network-block.entity";
import { NetworkSecurityService } from "../src/modules/network-security/network-security.service";
import { makeAuditRecorder } from "./helpers/audit";

const NOW = new Date("2026-12-16T10:00:00Z");
const at = NOW.getTime() - 60_000;
// Dải tài liệu (RFC 5737), không trùng IP của người thật.
const ATTACKER = "203.0.113.50";
const ADMIN = { id: "admin-1" };

const flow = (port: number, overrides: Partial<RejectedFlow> = {}): RejectedFlow => ({
  at,
  src: ATTACKER,
  dst: "10.0.101.10",
  port,
  packets: 1,
  ...overrides,
});
const failure = (userId: string | null, ip = ATTACKER): LoginFailure => ({ at, ip, userId });
const request = (rule: string, ip = ATTACKER): BlockedRequest => ({ at, ip, rule, path: "/api/v1/campaigns" });
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
const none = { flows: [], requests: [], logins: [] };

describe("parse nhật ký mạng", () => {
  it("đọc dòng VPC Flow Logs theo định dạng của Terraform", () => {
    deepEqual(parseFlowLine("1765872000 203.0.113.50 10.0.101.10 3306 6 2 REJECT 3 180"), {
      at: 1765872000000,
      src: "203.0.113.50",
      dst: "10.0.101.10",
      port: 3306,
      packets: 3,
    });
    equal(parseFlowLine("- - - - - - NODATA - -"), null);
  });

  it("lấy IP người dùng từ CF-Connecting-IP thay vì IP của Cloudflare", () => {
    const line = JSON.stringify({
      timestamp: at,
      terminatingRuleId: "BodyInjection",
      httpRequest: { clientIp: "172.64.0.1", uri: "/x", headers: [{ name: "cf-connecting-ip", value: ATTACKER }] },
    });
    deepEqual(parseWafLine(line), { at, ip: ATTACKER, rule: "BodyInjection", path: "/x" });
    equal(parseWafLine("không phải JSON"), null);
  });

  it("không cấu hình AWS thì chạy ở chế độ không chặn thật", () => {
    equal(createNetworkTelemetryGateway({}).enforced, false);
  });
});

describe("luật phát hiện tấn công mạng", () => {
  it("quét cổng: từ 15 cổng khác nhau, luôn ở mức thấp", () => {
    deepEqual(detect({ ...none, flows: times(14, (i) => flow(i + 1)) }), []);
    // Lặp lại một cổng nhiều lần không phải là quét.
    deepEqual(detect({ ...none, flows: times(50, () => flow(22)) }), []);
    const [found] = detect({ ...none, flows: times(15, (i) => flow(i + 1)) });
    equal(found.kind, NetworkAlertKind.PORT_SCAN);
    equal(found.level, NetworkAlertLevel.LOW);
  });

  it("kết nối ngang: máy nội bộ thử hai đích bị cấm là mức cao", () => {
    const src = "10.0.11.5";
    deepEqual(detect({ ...none, flows: [flow(3306, { src, packets: 2 })] }), []);
    const [found] = detect({ ...none, flows: [flow(3306, { src }), flow(6379, { src })] });
    equal(found.kind, NetworkAlertKind.LATERAL);
    equal(found.level, NetworkAlertLevel.HIGH);
    deepEqual(found.evidence.targets, ["10.0.101.10:3306", "10.0.101.10:6379"]);
    equal(detect({ ...none, flows: [flow(3306, { src, packets: 5 })] }).length, 1);
  });

  it("máy nội bộ bị chặn khi gọi ra Internet không tính là kết nối ngang", () => {
    deepEqual(detect({ ...none, flows: times(5, (i) => flow(i, { src: "10.0.11.5", dst: ATTACKER })) }), []);
  });

  it("dò mật khẩu: một tài khoản là mức vừa, nhiều tài khoản là mức cao", () => {
    deepEqual(detect({ ...none, logins: times(9, () => failure("a")) }), []);
    equal(detect({ ...none, logins: times(20, () => failure("a")) })[0].level, NetworkAlertLevel.MEDIUM);
    equal(detect({ ...none, logins: times(15, (i) => failure(`u${i % 5}`)) })[0].level, NetworkAlertLevel.HIGH);
    equal(detect({ ...none, logins: times(15, () => failure(null)) })[0].level, NetworkAlertLevel.HIGH);
  });

  it("lỗi đăng nhập rải trên nhiều IP không bị gộp chung", () => {
    deepEqual(detect({ ...none, logins: times(30, (i) => failure("a", `203.0.113.${i}`)) }), []);
  });

  it("IPv6 gộp theo mạng /64 vì thiết bị tự đổi địa chỉ", () => {
    const [found] = detect({ ...none, logins: times(10, (i) => failure("a", `2001:db8:1:2::${i + 1}`)) });
    equal(found.sourceIp, "2001:db8:1:2::/64");
  });

  it("tách tấn công web khỏi vượt tần suất", () => {
    const found = detect({
      ...none,
      requests: [...times(5, () => request("AWSManagedRulesSQLiRuleSet")), ...times(3, () => request("RateLimitAll"))],
    });
    deepEqual(
      found.map((item) => [item.kind, item.evidence.events]),
      [
        [NetworkAlertKind.WEB_ATTACK, 5],
        [NetworkAlertKind.FLOOD, 3],
      ],
    );
  });
});

/** Kho trong bộ nhớ, đủ cho các truy vấn của service. */
function makeRepo<T extends { id: string }>() {
  const rows: T[] = [];
  let sequence = 0;
  return {
    rows,
    create: (value: Partial<T>) => ({ ...value }) as T,
    save: async (value: T) => {
      const index = rows.findIndex((row) => row.id === value.id);
      if (index >= 0) rows[index] = value;
      else {
        sequence += 1;
        value.id = `id-${sequence}`;
        rows.push(value);
      }
      return value;
    },
    delete: async (id: string) => void rows.splice(rows.findIndex((row) => row.id === id), 1),
  };
}

describe("NetworkSecurityService", () => {
  let telemetry: NetworkTelemetryGateway & { synced: string[][]; fail: boolean; requests: BlockedRequest[] };
  let alerts: ReturnType<typeof makeRepo<NetworkAlert>>;
  let blocks: ReturnType<typeof makeRepo<NetworkBlock>>;
  let adminIps: string[];
  let sent: Array<{ userId: string }>;
  let audit: ReturnType<typeof makeAuditRecorder>;
  let service: NetworkSecurityService;

  beforeEach(() => {
    telemetry = {
      enforced: true,
      synced: [],
      fail: false,
      requests: [],
      rejectedFlows: async () => [],
      blockedRequests: async () => telemetry.requests,
      syncBlocks: async (cidrs) => {
        if (telemetry.fail) throw new Error("WAF lỗi");
        telemetry.synced.push(cidrs);
        return true;
      },
    };
    alerts = makeRepo<NetworkAlert>();
    blocks = makeRepo<NetworkBlock>();
    adminIps = [];
    sent = [];
    audit = makeAuditRecorder();
    const alertRepo = {
      ...alerts,
      findOne: async ({ where }: { where: Partial<NetworkAlert> }) =>
        [...alerts.rows].reverse().find((row) =>
          Object.entries(where).every(([key, value]) => row[key as keyof NetworkAlert] === value),
        ) ?? null,
    };
    const active = () => blocks.rows.filter((row) => !row.liftedAt);
    const blockRepo = {
      ...blocks,
      find: async () => active(),
      findOne: async ({ where }: { where: { id: string } }) => active().find((row) => row.id === where.id) ?? null,
      update: async (target: string | object, patch: Partial<NetworkBlock>) => {
        // Cập nhật theo điều kiện là bước đóng lệnh hết hạn.
        const now = patch.liftedAt ?? NOW;
        for (const row of blocks.rows) {
          if (typeof target === "string" ? row.id === target : !row.liftedAt && row.expiresAt <= now) Object.assign(row, patch);
        }
      },
    };
    service = new NetworkSecurityService(
      alertRepo as never,
      blockRepo as never,
      { query: async (sql: string) => (sql.includes("JOIN users") ? adminIps.map((ip) => ({ ip })) : []) } as never,
      { find: async () => [ADMIN] } as never,
      telemetry,
      { lookup: () => null } as never,
      audit.service as never,
      { notify: async (items: Array<{ userId: string }>) => void sent.push(...items) } as never,
    );
  });

  const attack = (count: number) => {
    telemetry.requests = times(count, () => request("AWSManagedRulesSQLiRuleSet"));
  };

  it("quét lại cùng một đợt chỉ cập nhật cảnh báo cũ, báo admin khi lên mức cao", async () => {
    attack(6);
    equal(await service.scan(NOW), 1);
    equal(sent.length, 0);
    attack(25);
    equal(await service.scan(NOW), 0);
    equal(alerts.rows.length, 1);
    equal(alerts.rows[0].level, NetworkAlertLevel.HIGH);
    equal(sent.length, 1);
    // Cửa sổ trượt qua: giữ bằng chứng nặng nhất.
    attack(6);
    await service.scan(NOW);
    equal(alerts.rows[0].evidence.events, 25);
    equal(alerts.rows[0].level, NetworkAlertLevel.HIGH);
  });

  it("cảnh báo đã bỏ qua không mở lại trong một ngày", async () => {
    attack(6);
    await service.scan(NOW);
    await service.close(alerts.rows[0].id, { status: NetworkAlertStatus.DISMISSED }, ADMIN);
    const closedAt = alerts.rows[0].resolvedAt!.getTime();
    equal(await service.scan(new Date(closedAt + 3_600_000)), 0);
    equal(await service.scan(new Date(closedAt + 25 * 3_600_000)), 1);
  });

  it("một nguồn nhật ký lỗi không làm mất phát hiện từ nguồn khác", async () => {
    telemetry.rejectedFlows = async () => {
      throw new Error("CloudWatch lỗi");
    };
    attack(6);
    equal(await service.scan(NOW), 1);
  });

  const raise = async () => {
    attack(25);
    await service.scan(NOW);
    return alerts.rows[0].id;
  };
  const block = (alertId: string, hours: 1 | 24 = 1) =>
    service.block({ alertId, hours, reason: "Tấn công lặp lại" }, ADMIN, new Date());

  it("chặn IP: đẩy lên tường lửa, đóng cảnh báo và ghi nhật ký", async () => {
    await block(await raise());
    deepEqual(telemetry.synced.at(-1), [`${ATTACKER}/32`]);
    equal(alerts.rows[0].status, NetworkAlertStatus.RESOLVED);
    deepEqual(audit.entries.map((entry) => entry.action), ["network.block.create", "network.alert.close"]);
  });

  it("tường lửa lỗi thì không để lại lệnh chặn và cảnh báo vẫn mở", async () => {
    const id = await raise();
    telemetry.fail = true;
    await rejects(block(id), { status: 503 });
    equal(blocks.rows.length, 0);
    equal(alerts.rows[0].status, NetworkAlertStatus.OPEN);
  });

  it("không chặn mạng mà quản trị viên đang dùng", async () => {
    const id = await raise();
    adminIps = [ATTACKER];
    await rejects(block(id), { status: 400 });
    adminIps = [];
    await requestContext.run({ ip: `::ffff:${ATTACKER}` }, () => rejects(block(id), { status: 400 }));
    equal(telemetry.synced.length, 0);
  });

  it("quét cổng không chặn được ở tường lửa web", async () => {
    telemetry.rejectedFlows = async () => times(20, (i) => flow(i + 1));
    await service.scan(NOW);
    await rejects(block(alerts.rows[0].id), { status: 400 });
  });

  it("hết hạn thì tự gỡ, gỡ tay thì ghi người gỡ", async () => {
    const created = await block(await raise());
    created.expiresAt = new Date(Date.now() - 1000);
    await service.scheduledScan();
    deepEqual(telemetry.synced.at(-1), []);
    ok(blocks.rows[0].liftedAt);
    equal(blocks.rows[0].liftedBy, null);

    alerts.rows[0].resolvedAt = new Date(0);
    await service.scan(new Date());
    const second = await block(alerts.rows[1].id);
    await service.lift(second.id, ADMIN);
    deepEqual(telemetry.synced.at(-1), []);
    equal(blocks.rows[1].liftedBy, ADMIN.id);
  });
});
