import { deepEqual, equal, ok } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { AdminService } from "../src/modules/admin/admin.service";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { Donation, DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { RiskAlertLevel, RiskAlertStatus } from "../src/modules/admin/entities/risk-alert.entity";
import { User, UserRole, UserStatus } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";

const USER_ID = "123e4567-e89b-12d3-a456-426614174001";
const OTHER_ID = "123e4567-e89b-12d3-a456-426614174002";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    name: "Admin User",
    email: "admin@example.com",
    passwordHash: "hash",
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    emailVerified: true,
    failedLoginCount: 0,
    lockedUntil: null,
    aiTrackingConsent: false,
    campaigns: [],
    donations: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as User;
}

function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: "123e4567-e89b-12d3-a456-426614174010",
    title: "Campaign",
    description: "Description",
    category: "Giáo dục",
    ownerId: OTHER_ID,
    owner: makeUser({ role: UserRole.USER }),
    goalAmount: 10000000,
    currentAmount: 0,
    startDate: new Date(),
    endDate: new Date(Date.now() + 30 * 86400000),
    status: CampaignStatus.PENDING,
    backerCount: 0,
    viewCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    donations: [],
    milestones: [],
    ...overrides,
  } as Campaign;
}

function makeDonation(overrides: Partial<Donation> = {}): Donation {
  return {
    id: "123e4567-e89b-12d3-a456-426614174020",
    userId: USER_ID,
    user: makeUser(),
    campaignId: "123e4567-e89b-12d3-a456-426614174010",
    campaign: makeCampaign(),
    amount: 100000,
    currency: "VND",
    status: DonationStatus.PENDING,
    idempotencyKey: "key",
    isAnonymous: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Donation;
}

type MockRepo = {
  find: any;
  findAndCount: any;
  findOneBy: any;
  save: any;
  calls: any[];
  [key: string]: any;
};

function createMockRepos() {
  const userRepo: MockRepo = {
    find: async () => [makeUser({ role: UserRole.USER, creatorVerifiedAt: new Date() })],
    findAndCount: async () => [[makeUser()], 1],
    findOneBy: async ({ id }: { id: string }) =>
      id === "missing" ? null : makeUser(),
    save: async (user: User) => user,
    calls: [],
  };
  const campaignRepo: MockRepo = {
    find: async () => [
      makeCampaign({ status: CampaignStatus.SUCCESS, currentAmount: 5000000 }),
      makeCampaign({ status: CampaignStatus.PENDING }),
    ],
    findAndCount: async () => [[makeCampaign()], 1],
    findOneBy: async () => makeCampaign(),
    save: async (campaign: Campaign) => campaign,
    // Kết quả duyệt tự động gắn vào danh sách chiến dịch admin
    manager: { getRepository: () => ({ find: async () => [] }) },
    calls: [],
  };
  const donationRepo: MockRepo = {
    find: async () => [
      makeDonation({ status: DonationStatus.COMPLETED, amount: 1000000, completedAt: new Date() }),
      makeDonation({ status: DonationStatus.COMPLETED, amount: 2000000, completedAt: new Date() }),
      makeDonation({ status: DonationStatus.FAILED, amount: 500000 }),
      makeDonation({ status: DonationStatus.PENDING }),
      makeDonation({ status: DonationStatus.REFUNDED }),
    ],
    findAndCount: async () => [[makeDonation()], 1],
    findOneBy: async () => makeDonation(),
    save: async (donation: Donation) => donation,
    calls: [],
  };
  const riskAlertRepo: MockRepo & { seed: any[] } = {
    find: async ({ where }: any) => {
      const list = riskAlertRepo.seed ?? [];
      return where?.status ? list.filter((alert: any) => alert.status === where.status) : list;
    },
    findAndCount: async () => [[], 0],
    findOneBy: async () => null,
    save: async (alert: any) => alert,
    create: (dto: any) => dto,
    calls: [],
    seed: [],
  };

  const capture = (repo: MockRepo, method: string) => {
    const original = repo[method];
    repo[method] = async (...args: unknown[]) => {
      repo.calls.push({ method, args });
      return original(...args);
    };
  };
  capture(userRepo, "find");
  capture(userRepo, "findAndCount");
  capture(userRepo, "findOneBy");
  capture(campaignRepo, "find");
  capture(campaignRepo, "findAndCount");
  capture(donationRepo, "find");
  capture(donationRepo, "findAndCount");

  return { userRepo, campaignRepo, donationRepo, riskAlertRepo };
}

function makeService() {
  const repos = createMockRepos();
  const audit = makeAuditRecorder();
  const service = new AdminService(
    repos.userRepo as any,
    repos.campaignRepo as any,
    repos.donationRepo as any,
    repos.riskAlertRepo as any,
    audit.service,
  );
  return { service, repos, audit };
}

describe("AdminService", () => {
  let service: AdminService;
  let repos: { userRepo: MockRepo; campaignRepo: MockRepo; donationRepo: MockRepo; riskAlertRepo: MockRepo & { seed: any[] } };

  let audit: ReturnType<typeof makeAuditRecorder>;

  beforeEach(() => {
    const built = makeService();
    service = built.service;
    repos = built.repos;
    audit = built.audit;
  });

  describe("getOverview", () => {
    it("should aggregate users, campaigns and donations", async () => {
      const overview = (await service.getOverview()) as any;
      equal(overview.users.total, 1);
      equal(overview.users.creators, 1);

      equal(overview.campaigns.total, 2);
      equal(overview.campaigns.pending, 1);
      equal(overview.campaigns.success, 1);
      equal(overview.campaigns.reviewed, 1);

      equal(overview.donations.total, 5);
      equal(overview.donations.completed, 2);
      equal(overview.donations.failed, 1);
      equal(overview.donations.pending, 1);
      equal(overview.donations.refunded, 1);
      equal(overview.donations.completedAmount, 3000000);
      equal(overview.donations.failedAmount, 500000);
    });

    it("should compute successRate and topCategories", async () => {
      const overview = (await service.getOverview()) as any;
      equal(overview.successRate, 1);
      ok(Array.isArray(overview.topCategories));
      equal(overview.topCategories[0].category, "Giáo dục");
      equal(overview.topCategories[0].raised, 5000000);
    });

    it("should return six monthly buckets ending on the current month", async () => {
      const overview = (await service.getOverview()) as any;
      ok(Array.isArray(overview.monthly));
      equal(overview.monthly.length, 6);
      const last = overview.monthly[5];
      const now = new Date();
      const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      equal(last.month, expected);
      equal(last.donations, 2);
      equal(last.raised, 3000000);
    });

    it("should count open risk alerts by level", async () => {
      repos.riskAlertRepo.seed = [
        { status: RiskAlertStatus.OPEN, level: RiskAlertLevel.HIGH },
        { status: RiskAlertStatus.OPEN, level: RiskAlertLevel.MEDIUM },
        { status: RiskAlertStatus.RESOLVED, level: RiskAlertLevel.HIGH },
      ];
      const overview = (await service.getOverview()) as any;
      equal(overview.risks.open, 2);
      equal(overview.risks.high, 1);
      equal(overview.risks.medium, 1);
    });
  });

  describe("listCampaigns", () => {
    it("should return a paged list", async () => {
      const result = await service.listCampaigns({ limit: 10, offset: 0 });
      ok(Array.isArray(result.items));
      equal(result.total, 1);
      equal(result.limit, 10);
      equal(result.offset, 0);
    });

    it("should pass status filter into the query", async () => {
      await service.listCampaigns({ status: CampaignStatus.PENDING });
      const call = repos.campaignRepo.calls.find((c) => c.method === "findAndCount");
      equal(call.args[0].where.status, CampaignStatus.PENDING);
    });

    it("should build an OR-array where when searching", async () => {
      await service.listCampaigns({ q: "học" });
      const call = repos.campaignRepo.calls.find((c) => c.method === "findAndCount");
      ok(Array.isArray(call.args[0].where));
      equal(call.args[0].where.length, 3);
    });

    it("should map the sort option to an order", async () => {
      await service.listCampaigns({ sort: "raised" });
      const call = repos.campaignRepo.calls.find((c) => c.method === "findAndCount");
      equal(call.args[0].order.currentAmount, "DESC");
    });
  });

  describe("listDonations", () => {
    it("should return a paged list", async () => {
      const result = await service.listDonations({ limit: 5, offset: 0 });
      ok(Array.isArray(result.items));
      equal(result.total, 1);
    });

    it("should pass status filter into the query", async () => {
      await service.listDonations({ status: DonationStatus.COMPLETED });
      const call = repos.donationRepo.calls.find((c) => c.method === "findAndCount");
      equal(call.args[0].where[0].status, DonationStatus.COMPLETED);
    });

    it("flagged chỉ lấy giao dịch của chiến dịch/người ủng hộ có cảnh báo đang mở", async () => {
      repos.riskAlertRepo.seed = [
        { entityType: "campaign", entityId: "camp-risky", level: "medium", status: "open" },
        { entityType: "campaign", entityId: "camp-risky", level: "high", status: "open" },
        { entityType: "user", entityId: "user-risky", level: "low", status: "open" },
        { entityType: "campaign", entityId: "camp-closed", level: "high", status: "resolved" },
      ];
      repos.donationRepo.findAndCount = async () => [
        [
          makeDonation({ campaignId: "camp-risky", userId: "someone" }),
          makeDonation({ campaignId: "camp-ok", userId: "user-risky" }),
        ],
        2,
      ];
      repos.donationRepo.calls = [];
      const original = repos.donationRepo.findAndCount;
      repos.donationRepo.findAndCount = async (...args: unknown[]) => {
        repos.donationRepo.calls.push({ method: "findAndCount", args });
        return original(...args);
      };

      const result = await service.listDonations({ flagged: true, status: DonationStatus.COMPLETED });
      const where = repos.donationRepo.calls[0].args[0].where as Array<Record<string, any>>;
      equal(where.length, 2);
      deepEqual(where[0].campaignId.value, ["camp-risky"]);
      deepEqual(where[1].userId.value, ["user-risky"]);
      ok(where.every((clause) => clause.status === DonationStatus.COMPLETED));
      // Mức cao nhất của chiến dịch là "high"; người ủng hộ là "low".
      deepEqual(result.items.map((item) => item.riskLevel), ["high", "low"]);
      deepEqual(result.items.map((item) => item.riskSource), ["campaign", "user"]);
    });

    it("flagged khi không có cảnh báo nào đang mở trả danh sách rỗng, không truy vấn", async () => {
      repos.riskAlertRepo.seed = [{ entityType: "campaign", entityId: "c", level: "high", status: "dismissed" }];
      repos.donationRepo.calls = [];
      const result = await service.listDonations({ flagged: true });
      equal(result.total, 0);
      equal(repos.donationRepo.calls.filter((c) => c.method === "findAndCount").length, 0);
    });

    it("danh sách thường vẫn gắn mức rủi ro (null nếu không có cảnh báo)", async () => {
      const result = await service.listDonations({});
      equal(result.items[0].riskLevel, null);
    });
  });

  describe("listUsers", () => {
    it("should return a paged list", async () => {
      const result = await service.listUsers({ limit: 5, offset: 0 });
      ok(Array.isArray(result.items));
      equal(result.total, 1);
    });

    it("should pass role and status filters into the query", async () => {
      await service.listUsers({ role: UserRole.USER, status: UserStatus.ACTIVE });
      const call = repos.userRepo.calls.find((c) => c.method === "findAndCount");
      equal(call.args[0].where.role, UserRole.USER);
      equal(call.args[0].where.status, UserStatus.ACTIVE);
    });
  });

  describe("navCounts", () => {
    it("maps each COUNT query to its badge and computes days since the last backup", async () => {
      const now = new Date("2026-10-22T15:00:00Z");
      const params: unknown[][] = [];
      repos.userRepo.manager = {
        query: async (sql: string, args: unknown[] = []) => {
          params.push(args);
          if (sql.includes("`audit_logs`")) return [{ createdAt: "2026-10-15T15:16:19Z" }];
          if (sql.includes("`refund_requests`")) return [{ n: "4" }];
          if (sql.includes("`organizations`")) return [{ n: 7 }];
          if (sql.includes("COUNT(DISTINCT")) return [{ n: 2 }];
          if (sql.includes("`risk_alerts`")) return [{ n: 16 }];
          if (sql.includes("`network_alerts`")) return [{ n: 6 }];
          if (sql.includes("LEFT JOIN")) return [{ n: 1 }];
          if (sql.includes("`payment_method` = 'sepay'")) return [{ n: 3 }];
          if (sql.includes("`reports`")) return [{ n: 1 }];
          if (sql.includes("`paused_at`")) return [{ n: 9 }];
          return [{ n: 5 }];
        },
      };
      deepEqual(await service.navCounts(now), {
        pendingCampaigns: 5,
        openRisks: 16,
        openNetworkAlerts: 6,
        openReports: 1,
        reportedComments: 2,
        stalePendingSepay: 3,
        pendingRefunds: 4,
        pendingOrganizations: 7,
        stalePausedCampaigns: 9,
        ledgerMismatches: 1,
        daysSinceBackup: 6,
      });
      // SePay "chờ" chỉ tính khi tạo trước mốc 30 phút
      const cutoff = params.find((args) => args.length === 1)?.[0] as Date;
      equal(cutoff.toISOString(), "2026-10-22T14:30:00.000Z");
      // Tạm dừng "lâu" tính từ mốc 7 ngày trước
      const pausedCutoff = params.filter((args) => args.length === 1)[1]?.[0] as Date;
      equal(pausedCutoff.toISOString(), "2026-10-15T15:00:00.000Z");
    });

    it("returns null days when the system was never backed up", async () => {
      repos.userRepo.manager = { query: async (sql: string) => (sql.includes("`audit_logs`") ? [] : [{ n: 0 }]) };
      equal((await service.navCounts()).daysSinceBackup, null);
    });
  });

  describe("updateUserStatus", () => {
    it("should ban another user", async () => {
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID, role: UserRole.USER });
      const user = await service.updateUserStatus(
        OTHER_ID,
        { status: UserStatus.BANNED, reason: "  Spam bình luận  " },
        makeUser(),
      );
      equal(user.status, UserStatus.BANNED);
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "user.status.update");
      equal(audit.entries[0].userId, USER_ID);
      equal(audit.entries[0].entityId, OTHER_ID);
      equal(audit.entries[0].oldValues?.status, UserStatus.ACTIVE);
      equal(audit.entries[0].newValues?.status, UserStatus.BANNED);
      equal(audit.entries[0].newValues?.reason, "Spam bình luận");
      ok(user.sessionsRevokedAt instanceof Date, "khóa tài khoản phải thu hồi mọi phiên");
    });

    it("khóa tài khoản kéo theo tạm dừng chiến dịch đang gây quỹ, ghi số chiến dịch vào nhật ký", async () => {
      const calls: Array<{ ownerId: string; reason?: string | null }> = [];
      const campaignsService = {
        pauseCampaignsOfBannedOwner: async (ownerId: string, _admin: unknown, reason?: string | null) => {
          calls.push({ ownerId, reason });
          return 2;
        },
      };
      const withCampaigns = new AdminService(
        repos.userRepo as any,
        repos.campaignRepo as any,
        repos.donationRepo as any,
        repos.riskAlertRepo as any,
        audit.service,
        campaignsService as any,
      );
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID, role: UserRole.USER });
      await withCampaigns.updateUserStatus(OTHER_ID, { status: UserStatus.BANNED, reason: "Nghi lừa đảo" }, makeUser());
      deepEqual(calls, [{ ownerId: OTHER_ID, reason: "Nghi lừa đảo" }]);
      equal(audit.entries.at(-1)?.newValues?.pausedCampaigns, 2);

      // Mở khóa không tự mở lại chiến dịch.
      calls.length = 0;
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID, role: UserRole.USER, status: UserStatus.BANNED });
      await withCampaigns.updateUserStatus(OTHER_ID, { status: UserStatus.ACTIVE }, makeUser());
      equal(calls.length, 0);
    });

    it("khóa người đại diện tổ chức: tạm ngưng tổ chức người đó đại diện, ghi số tổ chức vào nhật ký", async () => {
      const calls: string[] = [];
      const organizationModeration = {
        cascadeUserBan: async (userId: string) => {
          calls.push(userId);
          return { suspendedOrganizations: 1, pausedCampaigns: 3 };
        },
      };
      const withOrgs = new AdminService(
        repos.userRepo as any,
        repos.campaignRepo as any,
        repos.donationRepo as any,
        repos.riskAlertRepo as any,
        audit.service,
        { pauseCampaignsOfBannedOwner: async () => 0 } as any,
        organizationModeration as any,
      );
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID, role: UserRole.USER });
      await withOrgs.updateUserStatus(OTHER_ID, { status: UserStatus.BANNED, reason: "Giả mạo giấy tờ" }, makeUser());
      deepEqual(calls, [OTHER_ID]);
      equal(audit.entries.at(-1)?.newValues?.suspendedOrganizations, 1);
      equal(audit.entries.at(-1)?.newValues?.pausedCampaigns, 3);
    });

    it("should not touch sessions when unbanning", async () => {
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID, role: UserRole.USER, status: UserStatus.BANNED, sessionsRevokedAt: null });
      const user = await service.updateUserStatus(OTHER_ID, { status: UserStatus.ACTIVE }, makeUser());
      equal(user.status, UserStatus.ACTIVE);
      equal(user.sessionsRevokedAt, null);
    });

    it("should prevent banning another admin", async () => {
      repos.userRepo.findOneBy = async () => makeUser({ id: OTHER_ID });
      await service
        .updateUserStatus(OTHER_ID, { status: UserStatus.BANNED }, makeUser())
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 400);
        });
      equal(audit.entries.length, 0);
    });

    it("should prevent an admin from banning themselves", async () => {
      await service
        .updateUserStatus(USER_ID, { status: UserStatus.BANNED }, makeUser())
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 400);
        });
    });

    it("should throw NotFoundException for a missing user", async () => {
      repos.userRepo.findOneBy = async () => null;
      await service
        .updateUserStatus("missing", { status: UserStatus.ACTIVE }, makeUser())
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 404);
        });
    });
  });
});