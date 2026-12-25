import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { InjectRepository } from "@nestjs/typeorm";
import { In, IsNull, LessThanOrEqual, MoreThan, Repository } from "typeorm";

import { AuditService } from "../../common/audit/audit.service";
import { requestContext } from "../../common/audit/request-context";
import { AuditLog } from "../../common/entities/audit-log.entity";
import { accessPointKey, normalizeIp } from "../../common/network/ip-address";
import { IpIntelService, type IpNetwork } from "../../common/network/ip-intel.service";
import { ExclusiveJob, JOB_LEASE } from "../../common/scheduler/exclusive-job.decorator";
import { NETWORK_TELEMETRY, type NetworkTelemetryGateway } from "../../integrations/network/network-telemetry.gateway";
import { NotificationType } from "../notifications/entities/notification.entity";
import { NotificationsService } from "../notifications/notifications.service";
import { User, UserRole } from "../users/entities/user.entity";
import { detect, DETECTION_WINDOW_MS, type LoginFailure, type NetworkFinding } from "./detection";
import { CloseNetworkAlertDto, CreateNetworkBlockDto, NetworkAlertQueryDto } from "./dto/network-security.dto";
import { NetworkAlert, NetworkAlertKind, NetworkAlertLevel, NetworkAlertStatus } from "./entities/network-alert.entity";
import { NetworkBlock } from "./entities/network-block.entity";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Sau khi admin đóng cảnh báo, bao lâu thì cùng nguồn và cùng loại được báo lại. */
const REOPEN_AFTER_MS: Record<NetworkAlertStatus, number> = {
  [NetworkAlertStatus.OPEN]: 0,
  [NetworkAlertStatus.RESOLVED]: DETECTION_WINDOW_MS,
  [NetworkAlertStatus.DISMISSED]: DAY_MS,
};
const LEVEL_RANK: Record<NetworkAlertLevel, number> = {
  [NetworkAlertLevel.LOW]: 0,
  [NetworkAlertLevel.MEDIUM]: 1,
  [NetworkAlertLevel.HIGH]: 2,
};
const KIND_LABEL: Record<NetworkAlertKind, string> = {
  [NetworkAlertKind.PORT_SCAN]: "quét cổng",
  [NetworkAlertKind.LATERAL]: "kết nối trái phép trong mạng nội bộ",
  [NetworkAlertKind.PASSWORD_GUESSING]: "dò mật khẩu",
  [NetworkAlertKind.WEB_ATTACK]: "tấn công web",
  [NetworkAlertKind.FLOOD]: "gửi yêu cầu dồn dập",
};
/** Tường lửa web chỉ thấy yêu cầu HTTP: quét cổng đã bị chặn ở tầng mạng, kết nối ngang nằm trong mạng riêng. */
const BLOCKABLE = new Set([NetworkAlertKind.PASSWORD_GUESSING, NetworkAlertKind.WEB_ATTACK, NetworkAlertKind.FLOOD]);
const LOGIN_FAILED = ["auth.login.failed", "auth.login.blocked"];
const LOGIN_OK = ["auth.login.success", "auth.google.login"];

export type NetworkAlertView = NetworkAlert & {
  network: IpNetwork | null;
  /** Số tài khoản đã đăng nhập từ IP này trong 30 ngày: có nghĩa là chặn sẽ ảnh hưởng người dùng thật. */
  knownAccounts: number;
  blockable: boolean;
  blockedUntil: Date | null;
};

export type NetworkBlockView = NetworkBlock & { createdByName: string | null };

/** IP nguồn dạng CIDR: IPv4 chặn đúng một địa chỉ, IPv6 chặn cả tiền tố /64 của một mạng LAN. */
const toCidr = (sourceIp: string) => (sourceIp.includes("/") ? sourceIp : `${sourceIp}/32`);

@Injectable()
export class NetworkSecurityService {
  private readonly logger = new Logger(NetworkSecurityService.name);

  constructor(
    @InjectRepository(NetworkAlert)
    private readonly alertRepo: Repository<NetworkAlert>,
    @InjectRepository(NetworkBlock)
    private readonly blockRepo: Repository<NetworkBlock>,
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @Inject(NETWORK_TELEMETRY)
    private readonly telemetry: NetworkTelemetryGateway,
    private readonly ipIntel: IpIntelService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron("30 */2 * * * *")
  @ExclusiveJob("network-security.scan", JOB_LEASE.EVERY_2_MINUTES)
  async scheduledScan(): Promise<void> {
    try {
      await this.applyBlocks();
    } catch (error) {
      this.logger.error(`Không đồng bộ được danh sách chặn với tường lửa: ${(error as Error).message}`);
    }
    try {
      const created = await this.scan();
      if (created > 0) this.logger.log(`Network scan: ${created} cảnh báo mới`);
    } catch (error) {
      this.logger.error(`Phân tích nhật ký mạng thất bại: ${(error as Error).message}`);
    }
  }

  /** Đọc cửa sổ gần nhất của ba nguồn nhật ký và ghi cảnh báo. Trả về số cảnh báo mới. */
  async scan(now = new Date()): Promise<number> {
    const since = new Date(now.getTime() - DETECTION_WINDOW_MS);
    // Một nguồn lỗi không được làm mất phát hiện từ các nguồn còn lại.
    const read = <T>(name: string, events: Promise<T[]>): Promise<T[]> =>
      events.catch((error: Error) => {
        this.logger.error(`Không đọc được nhật ký ${name}: ${error.message}`);
        return [];
      });
    const [flows, requests, logins] = await Promise.all([
      read("mạng", this.telemetry.rejectedFlows(since)),
      read("tường lửa", this.telemetry.blockedRequests(since)),
      read("đăng nhập", this.loginFailures(since)),
    ]);
    let created = 0;
    for (const finding of detect({ flows, requests, logins })) {
      if (await this.save(finding, now)) created += 1;
    }
    return created;
  }

  async list(query: NetworkAlertQueryDto): Promise<{ items: NetworkAlertView[]; total: number; enforced: boolean }> {
    const [alerts, total] = await this.alertRepo.findAndCount({
      where: query.status ? { status: query.status } : {},
      order: { lastSeenAt: "DESC" },
      skip: query.offset ?? 0,
      take: query.limit ?? 10,
    });
    const [accounts, blocks] = await Promise.all([this.knownAccounts(alerts), this.activeBlocks()]);
    const items = alerts.map((alert) => ({
      ...alert,
      network: this.ipIntel.lookup(alert.sourceIp.split("/")[0]),
      knownAccounts: accounts.get(alert.sourceIp) ?? 0,
      blockable: BLOCKABLE.has(alert.kind),
      blockedUntil: blocks.find((block) => block.cidr === toCidr(alert.sourceIp))?.expiresAt ?? null,
    }));
    return { items, total, enforced: this.telemetry.enforced };
  }

  async listBlocks(): Promise<NetworkBlockView[]> {
    const blocks = await this.activeBlocks();
    const ids = [...new Set(blocks.map((block) => block.createdBy))];
    const admins = ids.length ? await this.userRepo.find({ where: { id: In(ids) }, select: { id: true, name: true } }) : [];
    const names = new Map(admins.map((admin) => [admin.id, admin.name]));
    return blocks.map((block) => ({ ...block, createdByName: names.get(block.createdBy) ?? null }));
  }

  async close(id: string, dto: CloseNetworkAlertDto, admin: Pick<User, "id">): Promise<NetworkAlert> {
    const alert = await this.openAlert(id);
    alert.status = dto.status;
    alert.resolvedBy = admin.id;
    alert.resolvedAt = new Date();
    alert.resolutionNote = dto.note?.trim() || null;
    const saved = await this.alertRepo.save(alert);
    await this.auditService.record({
      userId: admin.id,
      action: "network.alert.close",
      entity: "network_alert",
      entityId: alert.id,
      newValues: { status: dto.status, kind: alert.kind, sourceIp: alert.sourceIp, note: alert.resolutionNote },
    });
    return saved;
  }

  /** Chặn IP nguồn của một cảnh báo ở tường lửa trong thời hạn đã chọn, rồi đóng cảnh báo. */
  async block(dto: CreateNetworkBlockDto, admin: Pick<User, "id">, now = new Date()): Promise<NetworkBlock> {
    const alert = await this.openAlert(dto.alertId);
    if (!BLOCKABLE.has(alert.kind)) {
      throw new BadRequestException("Loại cảnh báo này không chặn được ở tường lửa web.");
    }
    await this.assertNotAdminNetwork(alert.sourceIp, now);
    const cidr = toCidr(alert.sourceIp);
    if ((await this.activeBlocks(now)).some((block) => block.cidr === cidr)) {
      throw new ConflictException("IP này đang bị chặn.");
    }
    const block = await this.blockRepo.save(
      this.blockRepo.create({
        cidr,
        reason: dto.reason.trim(),
        alertId: alert.id,
        createdBy: admin.id,
        expiresAt: new Date(now.getTime() + dto.hours * HOUR_MS),
        liftedAt: null,
        liftedBy: null,
      }),
    );
    try {
      await this.applyBlocks(now);
    } catch (error) {
      await this.blockRepo.delete(block.id);
      this.logger.error(`Không chặn được ${cidr}: ${(error as Error).message}`);
      throw new ServiceUnavailableException("Chưa chặn được ở tường lửa, vui lòng thử lại.");
    }
    await this.auditService.record({
      userId: admin.id,
      action: "network.block.create",
      entity: "network_block",
      entityId: block.id,
      newValues: { cidr, hours: dto.hours, reason: block.reason, kind: alert.kind },
    });
    await this.close(alert.id, { status: NetworkAlertStatus.RESOLVED, note: block.reason }, admin);
    return block;
  }

  async lift(id: string, admin: Pick<User, "id">): Promise<void> {
    const block = await this.blockRepo.findOne({ where: { id, liftedAt: IsNull() } });
    if (!block) throw new NotFoundException("Không tìm thấy lệnh chặn đang hiệu lực.");
    await this.blockRepo.update(block.id, { liftedAt: new Date(), liftedBy: admin.id });
    try {
      await this.applyBlocks();
    } catch (error) {
      await this.blockRepo.update(block.id, { liftedAt: null, liftedBy: null });
      this.logger.error(`Không gỡ chặn được ${block.cidr}: ${(error as Error).message}`);
      throw new ServiceUnavailableException("Chưa gỡ chặn được ở tường lửa, vui lòng thử lại.");
    }
    await this.auditService.record({
      userId: admin.id,
      action: "network.block.lift",
      entity: "network_block",
      entityId: block.id,
      oldValues: { cidr: block.cidr, reason: block.reason },
    });
  }

  /** Đóng các lệnh chặn hết hạn rồi đưa danh sách còn hiệu lực lên tường lửa (bảng là nguồn chuẩn). */
  private async applyBlocks(now = new Date()): Promise<void> {
    await this.blockRepo.update({ liftedAt: IsNull(), expiresAt: LessThanOrEqual(now) }, { liftedAt: now });
    const blocks = await this.activeBlocks(now);
    await this.telemetry.syncBlocks([...new Set(blocks.map((block) => block.cidr))]);
  }

  private activeBlocks(now = new Date()): Promise<NetworkBlock[]> {
    return this.blockRepo.find({ where: { liftedAt: IsNull(), expiresAt: MoreThan(now) }, order: { createdAt: "DESC" } });
  }

  private async openAlert(id: string): Promise<NetworkAlert> {
    const alert = await this.alertRepo.findOne({ where: { id } });
    if (!alert) throw new NotFoundException("Không tìm thấy cảnh báo.");
    if (alert.status !== NetworkAlertStatus.OPEN) throw new ConflictException("Cảnh báo đã được xử lý.");
    return alert;
  }

  /** Không để quản trị viên tự khóa mình hoặc đồng nghiệp ra khỏi hệ thống. */
  private async assertNotAdminNetwork(sourceIp: string, now: Date): Promise<void> {
    const rows: Array<{ ip: string }> = await this.auditRepo.query(
      `SELECT DISTINCT a.ip_address AS ip FROM audit_logs a
         JOIN users u ON u.id = a.user_id AND u.role = ?
        WHERE a.action IN (?) AND a.created_at > ? AND a.ip_address IS NOT NULL`,
      [UserRole.ADMIN, LOGIN_OK, new Date(now.getTime() - 7 * DAY_MS)],
    );
    const adminPoints = [requestContext.getStore()?.ip, ...rows.map((row) => row.ip)]
      .map(normalizeIp)
      .filter((ip): ip is string => ip !== null)
      .map(accessPointKey);
    if (adminPoints.includes(sourceIp)) {
      throw new BadRequestException("IP này đang được quản trị viên sử dụng nên không chặn được.");
    }
  }

  private async loginFailures(since: Date): Promise<LoginFailure[]> {
    const rows: Array<{ ip: string; userId: string | null; at: Date }> = await this.auditRepo.query(
      `SELECT ip_address AS ip, user_id AS userId, created_at AS at FROM audit_logs
        WHERE action IN (?) AND created_at > ? AND ip_address IS NOT NULL`,
      [LOGIN_FAILED, since],
    );
    return rows.map((row) => ({ ip: row.ip, userId: row.userId, at: new Date(row.at).getTime() }));
  }

  private async knownAccounts(alerts: NetworkAlert[]): Promise<Map<string, number>> {
    const sources = [...new Set(alerts.filter((alert) => BLOCKABLE.has(alert.kind)).map((alert) => alert.sourceIp))];
    if (sources.length === 0) return new Map();
    const rows: Array<{ ip: string; userId: string }> = await this.auditRepo.query(
      `SELECT DISTINCT ip_address AS ip, user_id AS userId FROM audit_logs
        WHERE action IN (?) AND created_at > ? AND ip_address IS NOT NULL AND user_id IS NOT NULL`,
      [LOGIN_OK, new Date(Date.now() - 30 * DAY_MS)],
    );
    const users = new Map(sources.map((source) => [source, new Set<string>()]));
    for (const row of rows) {
      const ip = normalizeIp(row.ip);
      if (ip) users.get(accessPointKey(ip))?.add(row.userId);
    }
    return new Map([...users].map(([source, ids]) => [source, ids.size]));
  }

  /** Cập nhật cảnh báo đang mở của cùng nguồn, hoặc tạo mới. Trả true khi tạo mới. */
  private async save(finding: NetworkFinding, now: Date): Promise<boolean> {
    const latest = await this.alertRepo.findOne({
      where: { kind: finding.kind, sourceIp: finding.sourceIp },
      order: { createdAt: "DESC" },
    });
    const lastSeenAt = new Date(finding.lastSeen);
    if (latest?.status === NetworkAlertStatus.OPEN) {
      const worse = LEVEL_RANK[finding.level] > LEVEL_RANK[latest.level];
      // Cửa sổ trượt qua đỉnh thì số sự kiện giảm dần: giữ bằng chứng của lúc nặng nhất.
      if (finding.evidence.events >= latest.evidence.events) latest.evidence = finding.evidence;
      if (worse) latest.level = finding.level;
      if (lastSeenAt > new Date(latest.lastSeenAt)) latest.lastSeenAt = lastSeenAt;
      await this.alertRepo.save(latest);
      if (worse) await this.notify(latest);
      return false;
    }
    if (latest?.resolvedAt && now.getTime() - new Date(latest.resolvedAt).getTime() < REOPEN_AFTER_MS[latest.status]) {
      return false;
    }
    const alert = await this.alertRepo.save(
      this.alertRepo.create({
        kind: finding.kind,
        level: finding.level,
        sourceIp: finding.sourceIp,
        evidence: finding.evidence,
        status: NetworkAlertStatus.OPEN,
        firstSeenAt: new Date(finding.firstSeen),
        lastSeenAt,
      }),
    );
    await this.notify(alert);
    return true;
  }

  /** Chỉ báo mức cao để chuông thông báo không đầy những lần quét cổng vô hại. */
  private async notify(alert: NetworkAlert): Promise<void> {
    if (alert.level !== NetworkAlertLevel.HIGH) return;
    const admins = await this.userRepo.find({ where: { role: UserRole.ADMIN }, select: { id: true } }).catch(() => []);
    if (admins.length === 0) return;
    await this.notificationsService
      .notify(
        admins.map((admin) => ({
          userId: admin.id,
          type: NotificationType.SYSTEM,
          title: "Cảnh báo an ninh mạng",
          message: `Phát hiện ${KIND_LABEL[alert.kind]} từ ${alert.sourceIp}.`,
          link: "/admin/rui-ro?tab=an-ninh-mang",
          relatedId: alert.id,
        })),
      )
      .catch((error: Error) => this.logger.error(`Không gửi được thông báo an ninh mạng: ${error.message}`));
  }
}
