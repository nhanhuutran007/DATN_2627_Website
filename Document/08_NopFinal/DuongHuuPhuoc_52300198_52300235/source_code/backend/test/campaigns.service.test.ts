import { deepEqual, equal, ok, rejects } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { BadRequestException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { Brackets } from "typeorm";

import { SYSTEM_ACTOR } from "../src/common/system-actor";
import { CampaignsService } from "../src/modules/campaigns/campaigns.service";
import { CampaignQueryDto } from "../src/modules/campaigns/dto/campaign.dto";
import { Campaign, CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { UserRole, UserStatus } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

type RecordedCondition = { sql: string; params?: Record<string, unknown> };

/**
 * QueryBuilder giả cho `findAll`: ghi lại điều kiện WHERE (kể cả trong Brackets),
 * thứ tự sắp xếp và phân trang; trả các id cấu hình sẵn.
 */
function makeListQueryBuilder(state: { ids: string[]; total: number }) {
  const conditions: RecordedCondition[] = [];
  const orders: Array<[string, string | undefined]> = [];
  const page: { offset?: number; limit?: number } = {};

  const record = (condition: unknown, params?: Record<string, unknown>): void => {
    if (condition instanceof Brackets) {
      const sub: Record<string, unknown> = {};
      const add = (sql: unknown, p?: Record<string, unknown>) => {
        record(sql, p);
        return sub;
      };
      Object.assign(sub, { where: add, orWhere: add, andWhere: add });
      condition.whereFactory(sub as never);
    } else {
      conditions.push({ sql: String(condition), params });
    }
  };

  const qb: Record<string, unknown> = {};
  Object.assign(qb, {
    select: () => qb,
    where: (sql: unknown, params?: Record<string, unknown>) => (record(sql, params), qb),
    andWhere: (sql: unknown, params?: Record<string, unknown>) => (record(sql, params), qb),
    orderBy: (sort: string, dir?: string) => (orders.push([sort, dir]), qb),
    addOrderBy: (sort: string, dir?: string) => (orders.push([sort, dir]), qb),
    clone: () => qb,
    offset: (value: number) => ((page.offset = value), qb),
    limit: (value: number) => ((page.limit = value), qb),
    getRawMany: async () => state.ids.map((id) => ({ id })),
    getCount: async () => state.total,
  });

  const sqlOf = () => conditions.map((condition) => condition.sql);
  const params = (): Record<string, unknown> =>
    Object.assign({}, ...conditions.map((condition) => condition.params ?? {}));
  return { qb, conditions, orders, page, sqlOf, params };
}

function createMockRepo() {
  const mockCampaign = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    title: "Test campaign",
    description: "A description",
    category: "Giáo dục",
    ownerId: "123e4567-e89b-12d3-a456-426614174001",
    goalAmount: 50000000,
    currentAmount: 0,
    startDate: new Date(),
    endDate: new Date(Date.now() + 30 * 86400000),
    status: CampaignStatus.DRAFT,
    backerCount: 0,
    viewCount: 0,
  };

  const repo: any = {
    create: (dto: any) => ({ ...mockCampaign, ...dto }),
    save: async (campaign: any) => ({ ...mockCampaign, ...campaign }),
    update: async () => ({ affected: 1 }),
    find: async () => [mockCampaign],
    createQueryBuilder: () => listQuery.qb,
    findOne: async () => mockCampaign,
    count: async () => 1,
    remove: async () => undefined,
  };

  const listState = { ids: [mockCampaign.id], total: 1 };
  const listQuery = makeListQueryBuilder(listState);
  return { repo, mockCampaign, listState, listQuery };
}

// Khác ownerId của mockCampaign: admin không được tự duyệt chiến dịch của mình
const ADMIN_ID = "123e4567-e89b-12d3-a456-426614174999";

function makeUser(role: UserRole = UserRole.USER, id = "123e4567-e89b-12d3-a456-426614174001") {
  return {
    id,
    name: "Test User",
    email: "test@example.com",
    passwordHash: "hash",
    role,
    status: UserStatus.ACTIVE,
    emailVerified: true,
    creatorVerifiedAt: new Date("2026-01-01T00:00:00Z"),
    failedLoginCount: 0,
    lockedUntil: null,
    aiTrackingConsent: false,
    campaigns: [],
    donations: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("CampaignsService", () => {
  let campaignsService: CampaignsService;
  let repo: any;
  let audit: ReturnType<typeof makeAuditRecorder>;
  let listState: ReturnType<typeof createMockRepo>["listState"];
  let listQuery: ReturnType<typeof createMockRepo>["listQuery"];

  beforeEach(() => {
    const created = createMockRepo();
    repo = created.repo;
    listState = created.listState;
    listQuery = created.listQuery;
    audit = makeAuditRecorder();
    campaignsService = new CampaignsService(repo as any, audit.service, makeNotifierRecorder().service);
  });

  describe("create", () => {
    it("should create a draft campaign for the owner", async () => {
      const dto = {
        title: "New campaign",
        description: "Long description",
        category: "Giáo dục",
        goalAmount: 10000000,
        endDate: new Date(Date.now() + 40 * 86400000).toISOString(),
      };
      const campaign = await campaignsService.create(dto as any, makeUser());
      equal(campaign.title, "New campaign");
      equal(campaign.status, CampaignStatus.DRAFT);
      equal(campaign.ownerId, "123e4567-e89b-12d3-a456-426614174001");
      equal(campaign.currentAmount, 0);
    });

    it("should reject an end date shorter than 7 days or further than 60 days", async () => {
      const dto = (days: number) => ({
        title: "Short campaign",
        description: "Long description",
        category: "Giáo dục",
        goalAmount: 10000000,
        endDate: new Date(Date.now() + days * 86400000).toISOString(),
      });
      await rejects(campaignsService.create(dto(5) as any, makeUser()), BadRequestException);
      await rejects(campaignsService.create(dto(63) as any, makeUser()), BadRequestException);
      equal((await campaignsService.create(dto(10) as any, makeUser())).status, CampaignStatus.DRAFT);
      equal((await campaignsService.create(dto(60) as any, makeUser())).status, CampaignStatus.DRAFT);
    });
  });

  describe("findAll", () => {
    it("should return a paged result with filtered statuses", async () => {
      const result = await campaignsService.findAll({ limit: 9, offset: 0 });
      ok(Array.isArray(result.items));
      equal(result.total, 1);
      equal(result.limit, 9);
      equal(result.offset, 0);
    });

    it("should reject non-public status filters on the public listing", async () => {
      for (const status of [CampaignStatus.DRAFT, CampaignStatus.PENDING, CampaignStatus.REJECTED]) {
        await rejects(campaignsService.findAll({ status: [status] }), BadRequestException);
        await rejects(
          campaignsService.findAll({ status: [CampaignStatus.ACTIVE, status] }),
          BadRequestException,
        );
      }
    });

    it("should still let owners filter their own drafts", async () => {
      const result = await campaignsService.findAll(
        { status: [CampaignStatus.DRAFT] },
        "123e4567-e89b-12d3-a456-426614174001",
      );
      equal(result.total, 1);
      ok(listQuery.sqlOf().includes("c.ownerId = :ownerId"));
      deepEqual(listQuery.params().statuses, [CampaignStatus.DRAFT]);
    });

    it("mặc định chỉ lấy trạng thái công khai và phân trang ở bước lấy id", async () => {
      await campaignsService.findAll({ limit: 12, offset: 24 });
      deepEqual(listQuery.params().statuses, [
        CampaignStatus.ACTIVE,
        CampaignStatus.SUCCESS,
        CampaignStatus.ENDED,
      ]);
      deepEqual(listQuery.page, { offset: 24, limit: 12 });
    });

    it("giữ đúng thứ tự id của bước lọc khi nạp quan hệ", async () => {
      listState.ids = ["b", "a", "missing"];
      listState.total = 3;
      repo.find = async () => [{ id: "a", title: "A" }, { id: "b", title: "B" }];
      const result = await campaignsService.findAll({});
      deepEqual(result.items.map((item) => item.id), ["b", "a"]);
      equal(result.total, 3);
    });

    it("trang rỗng thì không truy vấn bước 2", async () => {
      listState.ids = [];
      listState.total = 0;
      repo.find = async () => {
        throw new Error("should not load relations");
      };
      const result = await campaignsService.findAll({ offset: 90 });
      deepEqual(result.items, []);
    });

    it("áp dụng lọc địa điểm, khoảng vốn, tỷ lệ hoàn thành và từ khóa (thoát ký tự LIKE)", async () => {
      await campaignsService.findAll({
        q: "100%_",
        location: "Đà Nẵng",
        minGoal: 10_000_000,
        maxGoal: 200_000_000,
        minProgress: 50,
        maxProgress: 100,
        category: "Giáo dục",
      });
      const sql = listQuery.sqlOf();
      ok(sql.includes("c.title LIKE :q") && sql.includes("c.location LIKE :q"));
      ok(sql.includes("c.location LIKE :location"));
      ok(sql.includes("c.goalAmount >= :minGoal") && sql.includes("c.goalAmount <= :maxGoal"));
      ok(sql.some((item) => item.includes("NULLIF(c.goalAmount, 0)) >= :minProgress")));
      ok(sql.some((item) => item.includes("NULLIF(c.goalAmount, 0)) <= :maxProgress")));
      const params = listQuery.params();
      equal(params.q, "%100\\%\\_%");
      equal(params.location, "%Đà Nẵng%");
      equal(params.category, "Giáo dục");
    });

    it("lọc sắp kết thúc trong N ngày chỉ lấy chiến dịch đang gây quỹ", async () => {
      const before = Date.now();
      await campaignsService.findAll({ endingWithinDays: 7 });
      const params = listQuery.params();
      equal(params.activeStatus, CampaignStatus.ACTIVE);
      const endingBefore = (params.endingBefore as Date).getTime();
      ok(endingBefore >= before + 7 * 86_400_000 && endingBefore <= Date.now() + 7 * 86_400_000);
    });

    it("sắp xếp gần đạt mục tiêu theo tỷ lệ %, sắp hết hạn bỏ chiến dịch đã quá hạn", async () => {
      await campaignsService.findAll({ sort: "progress" });
      ok(listQuery.orders[0][0].includes("c.currentAmount * 100"));
      equal(listQuery.orders[0][1], "DESC");

      const ending = createMockRepo();
      const service = new CampaignsService(ending.repo, audit.service, makeNotifierRecorder().service);
      await service.findAll({ sort: "ending" });
      deepEqual(ending.listQuery.orders[0], ["c.endDate", "ASC"]);
      ok(ending.listQuery.sqlOf().includes("c.endDate >= :now"));
    });

    it("từ chối khoảng lọc ngược", async () => {
      await rejects(campaignsService.findAll({ minGoal: 10, maxGoal: 5 }), BadRequestException);
      await rejects(campaignsService.findAll({ minProgress: 80, maxProgress: 20 }), BadRequestException);
    });
  });

  describe("CampaignQueryDto", () => {
    async function parse(query: Record<string, unknown>) {
      const dto = plainToInstance(CampaignQueryDto, query);
      return { dto, errors: (await validate(dto)).map((error) => error.property) };
    }

    it("nhận nhiều trạng thái qua dấu phẩy hoặc lặp tham số", async () => {
      deepEqual((await parse({ status: "active,success" })).dto.status, ["active", "success"]);
      deepEqual((await parse({ status: ["active", "ended"] })).dto.status, ["active", "ended"]);
      deepEqual((await parse({ status: "active" })).errors, []);
    });

    it("ép kiểu số và từ chối giá trị ngoài phạm vi", async () => {
      const valid = await parse({ minGoal: "1000000", maxProgress: "100", endingWithinDays: "7" });
      deepEqual(valid.errors, []);
      equal(valid.dto.minGoal, 1_000_000);
      deepEqual(
        (await parse({ status: "active,hacked", minGoal: "-1", endingWithinDays: "0" })).errors.sort(),
        ["endingWithinDays", "minGoal", "status"],
      );
    });
  });

  describe("findById", () => {
    it("should return a campaign by id", async () => {
      const campaign = await campaignsService.findById("123e4567-e89b-12d3-a456-426614174000");
      ok(campaign);
      equal(campaign!.title, "Test campaign");
    });

    it("should throw NotFoundException when campaign not found", async () => {
      repo.findOne = async () => null;
      await campaignsService
        .findById("missing")
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 404);
        });
    });
  });

  describe("findVisible", () => {
    const ID = "123e4567-e89b-12d3-a456-426614174000";
    const OWNER_ID = "123e4567-e89b-12d3-a456-426614174001";
    const STRANGER = makeUser(UserRole.USER, "123e4567-e89b-12d3-a456-426614174777");
    const expect404 = (promise: Promise<unknown>) =>
      promise.then(
        () => {
          throw new Error("should have thrown");
        },
        (err) => equal(err.status, 404),
      );

    for (const status of [CampaignStatus.DRAFT, CampaignStatus.PENDING, CampaignStatus.NEEDS_INFO, CampaignStatus.REJECTED, CampaignStatus.APPROVED]) {
      it(`should hide a ${status} campaign from guests and other users`, async () => {
        const campaign = await repo.findOne();
        repo.findOne = async () => ({ ...campaign, status });
        await expect404(campaignsService.findVisible(ID, null));
        await expect404(campaignsService.findVisible(ID, STRANGER));
      });
    }

    it("should show an unpublished campaign to its owner and to admins", async () => {
      const owner = await campaignsService.findVisible(ID, makeUser(UserRole.USER, OWNER_ID));
      equal(owner.status, CampaignStatus.DRAFT);
      const admin = await campaignsService.findVisible(ID, makeUser(UserRole.ADMIN, ADMIN_ID));
      equal(admin.id, ID);
    });

    for (const status of [CampaignStatus.ACTIVE, CampaignStatus.PAUSED, CampaignStatus.FAILED, CampaignStatus.ENDED]) {
      it(`should show a ${status} campaign to everyone`, async () => {
        const campaign = await repo.findOne();
        repo.findOne = async () => ({ ...campaign, status });
        equal((await campaignsService.findVisible(ID, null)).status, status);
      });
    }
  });

  describe("submitForReview", () => {
    it("should move a draft campaign to pending", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.DRAFT,
      });
      const campaign = await campaignsService.submitForReview(
        "123e4567-e89b-12d3-a456-426614174000",
        makeUser(),
      );
      equal(campaign.status, CampaignStatus.PENDING);
      ok(campaign.submittedAt instanceof Date);
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "campaign.submit");
      equal(audit.entries[0].userId, "123e4567-e89b-12d3-a456-426614174001");
      equal(audit.entries[0].oldValues?.status, CampaignStatus.DRAFT);
      equal(audit.entries[0].newValues?.status, CampaignStatus.PENDING);
    });

    it("should allow resubmission from needs_info", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.NEEDS_INFO,
      });
      const campaign = await campaignsService.submitForReview(
        "123e4567-e89b-12d3-a456-426614174000",
        makeUser(),
      );
      equal(campaign.status, CampaignStatus.PENDING);
    });

    it("chưa khai báo tài khoản nhận tiền thì không gửi duyệt được; có rồi thì gửi được", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.DRAFT });
      let accounts = 0;
      const payoutRepo: any = { count: async () => accounts };
      const service = new CampaignsService(repo as any, audit.service, makeNotifierRecorder().service, null, null, payoutRepo);
      await service.submitForReview("123e4567-e89b-12d3-a456-426614174000", makeUser()).then(
        () => ok(false, "phải từ chối"),
        (err: { status?: number }) => equal(err.status, 400),
      );
      accounts = 1;
      const campaign = await service.submitForReview("123e4567-e89b-12d3-a456-426614174000", makeUser());
      equal(campaign.status, CampaignStatus.PENDING);
    });

    it("gửi duyệt khi ngày kết thúc không còn đủ 7 ngày gây quỹ thì bị từ chối", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.DRAFT,
        endDate: new Date(Date.now() + 5 * 86400000),
      });
      await rejects(
        campaignsService.submitForReview("123e4567-e89b-12d3-a456-426614174000", makeUser()),
        (err: { status: number; message: string }) => err.status === 400 && err.message.includes("ít nhất 7 ngày"),
      );
    });

    it("should reject an active campaign for resubmission", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.ACTIVE,
      });
      await campaignsService
        .submitForReview("123e4567-e89b-12d3-a456-426614174000", makeUser())
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });

    it("should require creator verification before submitting (no self-declared owner role)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.DRAFT });
      await rejects(
        campaignsService.submitForReview("123e4567-e89b-12d3-a456-426614174000", { ...makeUser(), creatorVerifiedAt: null } as any),
        (err: { status?: number; response?: { code?: string } }) =>
          err.status === 403 && err.response?.code === "creator_verification_required",
      );
    });

    it("should reject someone who is not the owner", async () => {
      await campaignsService
        .submitForReview("123e4567-e89b-12d3-a456-426614174000", makeUser(UserRole.USER, "other-user-id"))
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });
  });

  describe("update", () => {
    it("should allow editing a needs_info campaign", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.NEEDS_INFO,
      });
      const campaign = await campaignsService.update(
        "123e4567-e89b-12d3-a456-426614174000",
        { title: "Updated title" } as any,
        makeUser(),
      );
      equal(campaign.title, "Updated title");
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "campaign.update");
      equal(audit.entries[0].oldValues?.title, "Test campaign");
      equal(audit.entries[0].newValues?.title, "Updated title");
    });

    it("should reject editing an active campaign", async () => {
      repo.findOne = async () => ({
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.ACTIVE,
      });
      await campaignsService
        .update("123e4567-e89b-12d3-a456-426614174000", { title: "New" } as any, makeUser())
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });
  });

  describe("moderate", () => {
    it("should forbid an admin from moderating their own campaign", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      await campaignsService
        .moderate(
          "123e4567-e89b-12d3-a456-426614174000",
          { status: CampaignStatus.APPROVED } as any,
          makeUser(UserRole.ADMIN),
        )
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });

    it("should allow an admin to approve a campaign", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      const campaign = await campaignsService.moderate(
        "123e4567-e89b-12d3-a456-426614174000",
        { status: CampaignStatus.APPROVED } as any,
        makeUser(UserRole.ADMIN, ADMIN_ID),
      );
      equal(campaign.status, CampaignStatus.APPROVED);
    });

    it("should allow an admin to request more info", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      const campaign = await campaignsService.moderate(
        "123e4567-e89b-12d3-a456-426614174000",
        { status: CampaignStatus.NEEDS_INFO, reason: "Cần bổ sung chứng từ" } as any,
        makeUser(UserRole.ADMIN, ADMIN_ID),
      );
      equal(campaign.status, CampaignStatus.NEEDS_INFO);
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "campaign.moderate");
      equal(audit.entries[0].oldValues?.status, CampaignStatus.PENDING);
      equal(audit.entries[0].newValues?.status, CampaignStatus.NEEDS_INFO);
      equal(audit.entries[0].newValues?.rejectionReason, "Cần bổ sung chứng từ");
    });

    it("should require a reason for needs_info", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      await campaignsService
        .moderate(
          "123e4567-e89b-12d3-a456-426614174000",
          { status: CampaignStatus.NEEDS_INFO } as any,
          makeUser(UserRole.ADMIN, ADMIN_ID),
        )
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 400);
        });
    });

    it("should deny non-admins", async () => {
      await campaignsService
        .moderate(
          "123e4567-e89b-12d3-a456-426614174000",
          { status: CampaignStatus.APPROVED } as any,
          makeUser(),
        )
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });

    it("should reject a transition outside the allowed matrix (draft -> ended)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.DRAFT });
      await campaignsService
        .moderate(
          "123e4567-e89b-12d3-a456-426614174000",
          { status: CampaignStatus.ENDED } as any,
          makeUser(UserRole.ADMIN, ADMIN_ID),
        )
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 409);
        });
    });

    it("chặn đóng chiến dịch thất bại khi còn yêu cầu hoàn tiền đang chờ", async () => {
      let pending = 2;
      const countQuery: any = {
        innerJoin: () => countQuery, where: () => countQuery, andWhere: () => countQuery,
        getCount: async () => pending,
      };
      repo.manager = { getRepository: () => ({ createQueryBuilder: () => countQuery }) };
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.FAILED });
      const admin = makeUser(UserRole.ADMIN, ADMIN_ID);
      await rejects(
        campaignsService.moderate("123e4567-e89b-12d3-a456-426614174000", { status: CampaignStatus.ENDED } as any, admin),
        (err: { status: number; message: string }) => err.status === 409 && err.message.includes("2 yêu cầu hoàn tiền"),
      );
      pending = 0;
      const closed = await campaignsService.moderate(
        "123e4567-e89b-12d3-a456-426614174000", { status: CampaignStatus.ENDED } as any, admin,
      );
      equal(closed.status, CampaignStatus.ENDED);
    });

    it("should allow pausing an active campaign with a reason", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.ACTIVE });
      const campaign = await campaignsService.moderate(
        "123e4567-e89b-12d3-a456-426614174000",
        { status: CampaignStatus.PAUSED, reason: "Đang rà soát chứng từ" } as any,
        makeUser(UserRole.ADMIN, ADMIN_ID),
      );
      equal(campaign.status, CampaignStatus.PAUSED);
    });

    it("should require a reason to pause a campaign", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.ACTIVE });
      await campaignsService
        .moderate(
          "123e4567-e89b-12d3-a456-426614174000",
          { status: CampaignStatus.PAUSED } as any,
          makeUser(UserRole.ADMIN, ADMIN_ID),
        )
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 400);
        });
    });

    it("admin không kích hoạt thay chủ dự án (approved -> active bị chặn)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.APPROVED });
      await rejects(
        campaignsService.moderate("123e4567-e89b-12d3-a456-426614174000", { status: CampaignStatus.ACTIVE } as any, makeUser(UserRole.ADMIN, ADMIN_ID)),
        (err: { status: number }) => err.status === 409,
      );
    });

    it("should allow resuming a paused campaign without a reason", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PAUSED });
      const campaign = await campaignsService.moderate(
        "123e4567-e89b-12d3-a456-426614174000",
        { status: CampaignStatus.ACTIVE } as any,
        makeUser(UserRole.ADMIN, ADMIN_ID),
      );
      equal(campaign.status, CampaignStatus.ACTIVE);
    });

    const CAMPAIGN_ID = "123e4567-e89b-12d3-a456-426614174000";
    const admin = () => makeUser(UserRole.ADMIN, ADMIN_ID);

    it("đình chỉ chiến dịch đang chạy: bắt buộc chọn quy tắc, ghi cancelledBy = admin", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.ACTIVE, isFeatured: true });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.CANCELLED, reason: "Chứng từ giả mạo theo báo cáo" } as any, admin()),
        (err: { status: number }) => err.status === 400,
      );
      const patches: any[] = [];
      repo.update = async (_where: any, patch: any) => { patches.push(patch); return { affected: 1 }; };
      const suspended = await campaignsService.moderate(
        CAMPAIGN_ID,
        { status: CampaignStatus.CANCELLED, reason: "Chứng từ giả mạo theo báo cáo", code: "fraud" } as any,
        admin(),
      );
      equal(suspended.status, CampaignStatus.CANCELLED);
      equal(patches[0].cancelledBy, "admin");
      equal(patches[0].cancelledFrom, CampaignStatus.ACTIVE);
      equal(patches[0].moderationCode, "fraud");
      equal(patches[0].isFeatured, false);
      equal(audit.entries.at(-1)?.action, "campaign.suspend");
    });

    it("đình chỉ được chiến dịch đang tạm dừng (không phải mở lại trước)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PAUSED, pausedAt: new Date() });
      const suspended = await campaignsService.moderate(
        CAMPAIGN_ID,
        { status: CampaignStatus.CANCELLED, reason: "Xác minh xong: dự án không có thật", code: "misleading" } as any,
        admin(),
      );
      equal(suspended.status, CampaignStatus.CANCELLED);
      equal(suspended.cancelledFrom, CampaignStatus.PAUSED);
    });

    it("đình chỉ dự án đã thành công: được khi chưa giải ngân, 409 khi đã giải ngân", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.SUCCESS });
      let disbursed = false;
      repo.manager = { getRepository: () => ({ exists: async () => disbursed }) };
      const dto = { status: CampaignStatus.CANCELLED, reason: "Chứng từ giả mạo theo báo cáo", code: "fraud" } as any;
      const suspended = await campaignsService.moderate(CAMPAIGN_ID, dto, admin());
      equal(suspended.status, CampaignStatus.CANCELLED);
      equal(suspended.cancelledFrom, CampaignStatus.SUCCESS);
      disbursed = true;
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.SUCCESS });
      await rejects(campaignsService.moderate(CAMPAIGN_ID, dto, admin()), (err: { status: number }) => err.status === 409);
    });

    it("hệ thống (khóa tự động) tạm dừng được dự án, nhật ký không ghi người thực hiện", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.ACTIVE });
      const paused = await campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.PAUSED, reason: "Tài khoản bị khóa tự động" } as any, SYSTEM_ACTOR);
      equal(paused.status, CampaignStatus.PAUSED);
      equal(audit.entries.at(-1)?.userId, undefined);
    });

    it("cho tiếp tục: hạn gây quỹ được cộng thêm đúng thời gian tạm dừng", async () => {
      const DAY = 86_400_000;
      const endDate = new Date(Date.now() + 5 * DAY);
      const pausedAt = new Date(Date.now() - 3 * DAY);
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PAUSED, endDate, pausedAt });
      const resumed = await campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.ACTIVE } as any, admin());
      const added = new Date(resumed.endDate).getTime() - endDate.getTime();
      ok(Math.abs(added - 3 * DAY) < 60_000, `bù ${added} ms`);
      equal(resumed.pausedAt, null);
    });

    it("tạm dừng ghi lại thời điểm tạm dừng", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.ACTIVE });
      const paused = await campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.PAUSED, reason: "Đang rà soát chứng từ" } as any, admin());
      ok(paused.pausedAt instanceof Date);
    });

    it("tổ chức thụ hưởng đang tạm ngưng hoặc bị thu hồi: không cho dự án tiếp tục", async () => {
      for (const orgStatus of ["suspended", "revoked"]) {
        repo.findOne = async () => ({
          ...createMockRepo().mockCampaign,
          status: CampaignStatus.PAUSED,
          pausedAt: new Date(),
          organizationId: "org-1",
          organization: { id: "org-1", representativeId: "rep-x", status: orgStatus },
        });
        await rejects(
          campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.ACTIVE } as any, admin()),
          (err: { status: number }) => err.status === 409,
        );
      }
    });

    it("tạm ngưng tổ chức: tạm dừng mọi dự án đang gây quỹ của tổ chức", async () => {
      const org = { id: "org-1", representativeId: "rep-x", status: "suspended" };
      const rows = [
        { ...createMockRepo().mockCampaign, id: "c-1", status: CampaignStatus.ACTIVE, organizationId: "org-1", organization: org },
        { ...createMockRepo().mockCampaign, id: "c-2", status: CampaignStatus.ACTIVE, organizationId: "org-1", organization: org },
      ];
      let findWhere: any;
      repo.find = async ({ where }: any) => {
        findWhere = where;
        return rows;
      };
      const patches: any[] = [];
      repo.update = async (where: any, patch: any) => {
        patches.push({ id: where.id, ...patch });
        return { affected: 1 };
      };
      const paused = await campaignsService.pauseCampaignsOfOrganization("org-1", admin() as any, "Giấy phép đang bị xác minh lại.");
      equal(paused, 2);
      equal(findWhere.organizationId, "org-1");
      equal(findWhere.status, CampaignStatus.ACTIVE);
      // Gỡ trang "Sắp ra mắt" của hồ sơ đã duyệt chưa phát hành trước khi tạm dừng.
      equal(patches[0].id, undefined);
      equal(patches[0].prelaunchAt, null);
      const moderated = patches.filter((p) => p.id);
      deepEqual(moderated.map((p) => p.status), [CampaignStatus.PAUSED, CampaignStatus.PAUSED]);
      ok(moderated.every((p) => p.pausedAt instanceof Date));
      ok(moderated[0].rejectionReason.includes("Tổ chức thụ hưởng đang bị tạm ngưng"));
    });

    it("thu hồi tổ chức: đình chỉ dự án đang gây quỹ/tạm dừng, từ chối hồ sơ chờ duyệt/đã duyệt", async () => {
      const org = { id: "org-1", representativeId: "rep-x", status: "revoked" };
      const base = { ...createMockRepo().mockCampaign, organizationId: "org-1", organization: org };
      repo.find = async () => [
        { ...base, id: "c-active", status: CampaignStatus.ACTIVE },
        { ...base, id: "c-paused", status: CampaignStatus.PAUSED, pausedAt: new Date() },
        { ...base, id: "c-pending", status: CampaignStatus.PENDING },
        { ...base, id: "c-approved", status: CampaignStatus.APPROVED },
        { ...base, id: "c-success", status: CampaignStatus.SUCCESS },
        { ...base, id: "c-disbursed", status: CampaignStatus.SUCCESS },
      ];
      repo.manager = {
        getRepository: () => ({ exists: async ({ where }: any) => where.campaignId === "c-disbursed" }),
      };
      const patches: any[] = [];
      repo.update = async (where: any, patch: any) => {
        patches.push({ id: where.id, ...patch });
        return { affected: 1 };
      };
      const result = await campaignsService.closeCampaignsOfOrganization("org-1", admin() as any, "Giấy phép giả mạo.");
      // Thành công chưa giải ngân cũng bị đình chỉ; đã giải ngân thì bỏ qua (moderate trả 409).
      deepEqual(result, { suspended: 3, rejected: 2 });
      const byId = Object.fromEntries(patches.map((p) => [p.id, p]));
      equal(byId["c-active"].status, CampaignStatus.CANCELLED);
      equal(byId["c-active"].cancelledBy, "admin");
      equal(byId["c-paused"].status, CampaignStatus.CANCELLED);
      equal(byId["c-pending"].status, CampaignStatus.REJECTED);
      equal(byId["c-approved"].status, CampaignStatus.REJECTED);
      equal(byId["c-success"].status, CampaignStatus.CANCELLED);
      equal(byId["c-success"].cancelledFrom, CampaignStatus.SUCCESS);
      equal(byId["c-disbursed"], undefined);
      ok(patches.every((p) => p.moderationCode === "identity"));
    });

    it("thu hồi quyết định duyệt: approved → needs_info / rejected (từ chối phải có quy tắc)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.APPROVED });
      const back = await campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.NEEDS_INFO, reason: "Bổ sung báo giá thiết bị" } as any, admin());
      equal(back.status, CampaignStatus.NEEDS_INFO);
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.APPROVED });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.REJECTED, reason: "Trùng với dự án đã gây quỹ" } as any, admin()),
        (err: { status: number }) => err.status === 400,
      );
      const rejected = await campaignsService.moderate(
        CAMPAIGN_ID,
        { status: CampaignStatus.REJECTED, reason: "Trùng với dự án đã gây quỹ", code: "duplicate" } as any,
        admin(),
      );
      equal(rejected.status, CampaignStatus.REJECTED);
      equal(rejected.moderationCode, "duplicate");
    });

    it("lý do quá ngắn (dưới 10 ký tự) bị từ chối", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.NEEDS_INFO, reason: "thiếu" } as any, admin()),
        (err: { status: number }) => err.status === 400,
      );
    });

    it("không ghi đè khi trạng thái vừa bị người khác đổi (409)", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      repo.update = async () => ({ affected: 0 });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.APPROVED } as any, admin()),
        (err: { status: number }) => err.status === 409,
      );
    });

    it("không duyệt / cho tiếp tục khi tài khoản người tạo đang bị khóa", async () => {
      const owner = { ...makeUser(), status: UserStatus.BANNED };
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING, owner });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.APPROVED } as any, admin()),
        (err: { status: number }) => err.status === 409,
      );
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PAUSED, owner });
      await rejects(
        campaignsService.moderate(CAMPAIGN_ID, { status: CampaignStatus.ACTIVE } as any, admin()),
        (err: { status: number }) => err.status === 409,
      );
    });

    it("khóa tài khoản: tạm dừng các chiến dịch đang gây quỹ của người đó", async () => {
      const owner = makeUser();
      repo.find = async () => [
        { ...createMockRepo().mockCampaign, id: "c1", status: CampaignStatus.ACTIVE, owner },
        { ...createMockRepo().mockCampaign, id: "c2", status: CampaignStatus.ACTIVE, owner },
      ];
      const statuses: string[] = [];
      const prelaunchHidden: any[] = [];
      repo.update = async (where: any, patch: any) => {
        if ("prelaunchAt" in patch && !("status" in patch)) prelaunchHidden.push(where);
        else statuses.push(patch.status);
        return { affected: 1 };
      };
      const paused = await campaignsService.pauseCampaignsOfBannedOwner(owner.id, admin(), "Nghi tài khoản clone");
      equal(paused, 2);
      deepEqual(statuses, [CampaignStatus.PAUSED, CampaignStatus.PAUSED]);
      // Hồ sơ đã duyệt đang mở trang "Sắp ra mắt" của người bị khóa: gỡ về riêng tư.
      equal(prelaunchHidden.length, 1);
      equal(prelaunchHidden[0].ownerId, owner.id);
      equal(prelaunchHidden[0].status, CampaignStatus.APPROVED);
    });
  });

  describe("publish (chủ dự án tự phát hành)", () => {
    const ID = "123e4567-e89b-12d3-a456-426614174000";
    const DAY = 86400000;
    function approved(endInDays: number) {
      const updates: any[] = [];
      const campaign = {
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.APPROVED,
        startDate: new Date(Date.now() - 5 * DAY),
        endDate: new Date(Date.now() + endInDays * DAY),
      };
      repo.findOne = async () => campaign;
      repo.update = async (where: any, patch: any) => {
        updates.push({ where, patch });
        return { affected: where.status === campaign.status ? 1 : 0 };
      };
      return updates;
    }

    it("phát hành: approved -> active, thời gian gây quỹ tính từ lúc phát hành, ghi audit", async () => {
      const updates = approved(30);
      const before = Date.now();
      const saved = await campaignsService.publish(ID, makeUser());
      equal(saved.status, CampaignStatus.ACTIVE);
      equal(updates[0].where.status, CampaignStatus.APPROVED);
      ok(updates[0].patch.startDate.getTime() >= before);
      equal(audit.entries.at(-1)?.action, "campaign.publish");
    });

    it("chỉ chủ dự án được phát hành — admin và người khác bị chặn", async () => {
      approved(30);
      await rejects(campaignsService.publish(ID, makeUser(UserRole.ADMIN, ADMIN_ID)), (err: { status: number }) => err.status === 403);
      await rejects(
        campaignsService.publish(ID, makeUser(UserRole.USER, "123e4567-e89b-12d3-a456-426614174777")),
        (err: { status: number }) => err.status === 403,
      );
    });

    it("dự án tổ chức do cộng tác viên tạo: chỉ người đại diện tổ chức phát hành được", async () => {
      const REP_ID = "123e4567-e89b-12d3-a456-426614174888";
      const campaign = {
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.APPROVED,
        endDate: new Date(Date.now() + 30 * DAY),
        organizationId: "123e4567-e89b-12d3-a456-426614174999",
        organization: { id: "123e4567-e89b-12d3-a456-426614174999", name: "Quỹ Sách", representativeId: REP_ID },
      };
      repo.findOne = async () => campaign;
      repo.update = async (where: any) => ({ affected: where.status === campaign.status ? 1 : 0 });
      // Cộng tác viên (chủ dự án) không phát hành, không bật trang sắp ra mắt được.
      await rejects(campaignsService.publish(ID, makeUser()), (err: { status: number }) => err.status === 403);
      await rejects(campaignsService.setPrelaunch(ID, makeUser(), true), (err: { status: number }) => err.status === 403);
      const saved = await campaignsService.publish(ID, makeUser(UserRole.USER, REP_ID));
      equal(saved.status, CampaignStatus.ACTIVE);
    });

    it("tổ chức bị tạm ngưng: người đại diện không phát hành, không bật trang sắp ra mắt được", async () => {
      const REP_ID = "123e4567-e89b-12d3-a456-426614174888";
      const campaign = {
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.APPROVED,
        endDate: new Date(Date.now() + 30 * DAY),
        organizationId: "123e4567-e89b-12d3-a456-426614174999",
        organization: { id: "123e4567-e89b-12d3-a456-426614174999", name: "Quỹ Sách", representativeId: REP_ID, status: "suspended" },
      };
      repo.findOne = async () => campaign;
      repo.update = async (where: any) => ({ affected: where.status === campaign.status ? 1 : 0 });
      const rep = makeUser(UserRole.USER, REP_ID);
      await rejects(campaignsService.publish(ID, rep), (err: { status: number }) => err.status === 409);
      await rejects(campaignsService.setPrelaunch(ID, rep, true), (err: { status: number }) => err.status === 409);
      // Tắt trang sắp ra mắt vẫn được.
      await campaignsService.setPrelaunch(ID, rep, false);
      campaign.organization.status = "verified";
      equal((await campaignsService.publish(ID, rep)).status, CampaignStatus.ACTIVE);
    });

    it("chưa được duyệt thì không phát hành được", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status: CampaignStatus.PENDING });
      await rejects(campaignsService.publish(ID, makeUser()), (err: { status: number }) => err.status === 409);
    });

    it("ngày kết thúc cũ còn dưới 7 ngày → tự dời (tối thiểu 7 ngày); ngày mới quá 60 ngày → từ chối", async () => {
      approved(3);
      const moved = await campaignsService.publish(ID, makeUser());
      ok(moved.endDate.getTime() >= Date.now() + 7 * DAY - 60_000);
      approved(3);
      await rejects(
        campaignsService.publish(ID, makeUser(), new Date(Date.now() + 62 * DAY).toISOString()),
        (err: { status: number }) => err.status === 400,
      );
      const newEnd = new Date(Date.now() + 45 * DAY);
      const saved = await campaignsService.publish(ID, makeUser(), newEnd.toISOString());
      equal(saved.endDate.getTime(), newEnd.getTime());
    });
  });

  describe("người đại diện với dự án cộng tác viên tạo", () => {
    const ID = "123e4567-e89b-12d3-a456-426614174000";
    const REP_ID = "123e4567-e89b-12d3-a456-426614174888";
    const ORG_ID = "123e4567-e89b-12d3-a456-426614174999";
    function collaboratorDraft() {
      const campaign = {
        ...createMockRepo().mockCampaign,
        status: CampaignStatus.DRAFT,
        organizationId: ORG_ID,
        organization: { id: ORG_ID, name: "Quỹ Sách", representativeId: REP_ID, status: "verified" },
      };
      repo.findOne = async () => campaign;
      return campaign;
    }

    it("sửa được hồ sơ nhưng không đổi đơn vị thụ hưởng, không xóa được", async () => {
      collaboratorDraft();
      const rep = makeUser(UserRole.USER, REP_ID);
      const saved = await campaignsService.update(ID, { title: "Tên mới do người đại diện sửa" } as any, rep);
      equal(saved.title, "Tên mới do người đại diện sửa");
      await rejects(campaignsService.update(ID, { organizationId: null } as any, rep), (err: { status: number }) => err.status === 403);
      await rejects(campaignsService.remove(ID, rep), (err: { status: number }) => err.status === 403);
    });

    it("người đại diện tổ chức khác không sửa được", async () => {
      collaboratorDraft();
      await rejects(
        campaignsService.update(ID, { title: "Không được" } as any, makeUser(UserRole.USER, "123e4567-e89b-12d3-a456-426614174777")),
        (err: { status: number }) => err.status === 403,
      );
    });
  });

  describe("remove", () => {
    it("should allow the owner to remove a campaign", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign });
      await campaignsService.remove("123e4567-e89b-12d3-a456-426614174000", makeUser());
      equal(audit.entries.length, 1);
      equal(audit.entries[0].action, "campaign.delete");
      equal(audit.entries[0].entityId, "123e4567-e89b-12d3-a456-426614174000");
      equal(audit.entries[0].oldValues?.title, "Test campaign");
    });

    it("should throw ForbiddenException for a non-owner", async () => {
      repo.findOne = async () => ({ ...createMockRepo().mockCampaign });
      await campaignsService
        .remove("123e4567-e89b-12d3-a456-426614174000", makeUser(UserRole.USER, "other-user-id"))
        .then(() => {
          throw new Error("should have thrown");
        })
        .catch((err) => {
          equal(err.status, 403);
        });
    });

    it("should refuse to delete a published campaign (it may hold donations)", async () => {
      for (const status of [CampaignStatus.ACTIVE, CampaignStatus.PAUSED, CampaignStatus.SUCCESS, CampaignStatus.PENDING]) {
        repo.findOne = async () => ({ ...createMockRepo().mockCampaign, status });
        let removed = false;
        repo.remove = async () => { removed = true; };
        await rejects(
          campaignsService.remove("123e4567-e89b-12d3-a456-426614174000", makeUser(UserRole.ADMIN)),
          (err: { status?: number }) => err.status === 409,
        );
        equal(removed, false);
      }
    });
  });
});
describe("CampaignsService — người tạo đã rời đội ngũ tổ chức", () => {
  const OWNER = "123e4567-e89b-12d3-a456-426614174001";
  const REP_ID = "123e4567-e89b-12d3-a456-4266141740aa";
  const owner = { id: OWNER, role: UserRole.USER, name: "Cộng tác viên cũ" } as any;
  const rep = { id: REP_ID, role: UserRole.USER, name: "Người đại diện" } as any;

  function serviceFor(status: CampaignStatus, formerOwner: boolean) {
    const campaign: any = {
      id: "c-org",
      title: "Dự án tổ chức",
      ownerId: OWNER,
      organizationId: "org-1",
      organization: { id: "org-1", representativeId: REP_ID },
      status,
      endDate: new Date(Date.now() + 30 * 86_400_000),
    };
    const repo: any = { findOne: async () => campaign, save: async (value: any) => value };
    const access: any = { isFormerTeamOwner: async () => formerOwner };
    const service = new CampaignsService(repo, makeAuditRecorder().service, makeNotifierRecorder().service, null, null, null, null, null, access);
    return { service, campaign };
  }

  it("chặn sửa hồ sơ, nhưng vẫn cho bỏ gắn tổ chức để thành dự án cá nhân", async () => {
    const { service } = serviceFor(CampaignStatus.DRAFT, true);
    await rejects(service.update("c-org", { title: "Đổi tên" } as any, owner), (error: any) => error.status === 403);
    const detached = await service.update("c-org", { organizationId: null } as any, owner);
    equal(detached.organizationId, null);
  });

  it("chặn tự hủy dự án đang gây quỹ mang danh tổ chức", async () => {
    const { service } = serviceFor(CampaignStatus.ACTIVE, true);
    await rejects(service.cancelByOwner("c-org", { reason: "Không muốn tiếp tục nữa" } as any, owner), (error: any) => error.status === 403);
  });

  it("người tạo còn trong đội ngũ và người đại diện vẫn sửa được", async () => {
    const stillOnTeam = serviceFor(CampaignStatus.DRAFT, false);
    equal((await stillOnTeam.service.update("c-org", { title: "Tên mới" } as any, owner)).title, "Tên mới");
    const formerOwner = serviceFor(CampaignStatus.DRAFT, true);
    equal((await formerOwner.service.update("c-org", { title: "Người đại diện sửa" } as any, rep)).title, "Người đại diện sửa");
  });
});
