import { deepEqual, equal, rejects } from "node:assert/strict";
import { describe, it } from "node:test";

import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";

import { isPrelaunch } from "../src/modules/campaigns/campaign-prelaunch";
import { summarizeReferrals } from "../src/modules/campaigns/campaign-stats.service";
import { CampaignsService } from "../src/modules/campaigns/campaigns.service";
import { creatorBadges } from "../src/modules/campaigns/creator-profile.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { REFERRAL_SOURCES } from "../src/modules/donations/referral-source";
import { FollowsService } from "../src/modules/follows/follows.service";
import { UserRole } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

const OWNER = { id: "owner-1", role: UserRole.USER } as never;
const STRANGER = { id: "user-2", role: UserRole.USER } as never;
const DAY = 86_400_000;

function makeCampaignsService(campaign: Record<string, unknown>) {
  const updates: Array<{ where: Record<string, unknown>; patch: Record<string, unknown> }> = [];
  const repo = {
    findOne: async () => campaign,
    update: async (where: Record<string, unknown>, patch: Record<string, unknown>) => {
      if (where.status !== undefined && where.status !== campaign.status) return { affected: 0 };
      Object.assign(campaign, patch);
      updates.push({ where, patch });
      return { affected: 1 };
    },
  };
  const audit = makeAuditRecorder();
  const notifier = makeNotifierRecorder();
  const service = new CampaignsService(repo as never, audit.service, notifier.service);
  return { service, updates, audit, notifier };
}

describe("Trang sắp ra mắt", () => {
  it("chỉ chiến dịch đã duyệt và đã bật mới là sắp ra mắt", () => {
    equal(isPrelaunch({ status: CampaignStatus.APPROVED, prelaunchAt: new Date() }), true);
    equal(isPrelaunch({ status: CampaignStatus.APPROVED, prelaunchAt: null }), false);
    equal(isPrelaunch({ status: CampaignStatus.ACTIVE, prelaunchAt: new Date() }), false);
    equal(isPrelaunch({ status: CampaignStatus.PENDING, prelaunchAt: new Date() }), false);
  });

  it("chủ dự án bật/tắt trang sắp ra mắt cho chiến dịch đã duyệt, ghi audit", async () => {
    const campaign = { id: "c1", ownerId: "owner-1", status: CampaignStatus.APPROVED, prelaunchAt: null };
    const { service, audit } = makeCampaignsService(campaign);
    const on = await service.setPrelaunch("c1", OWNER, true);
    equal(on.prelaunchAt instanceof Date, true);
    const off = await service.setPrelaunch("c1", OWNER, false);
    equal(off.prelaunchAt, null);
    equal(audit.entries.filter((e) => e.action === "campaign.prelaunch").length, 2);
  });

  it("người khác hoặc chiến dịch chưa duyệt/đã phát hành không bật được", async () => {
    const approved = makeCampaignsService({ id: "c1", ownerId: "owner-1", status: CampaignStatus.APPROVED });
    await rejects(approved.service.setPrelaunch("c1", STRANGER, true), ForbiddenException);
    const pending = makeCampaignsService({ id: "c1", ownerId: "owner-1", status: CampaignStatus.PENDING });
    await rejects(pending.service.setPrelaunch("c1", OWNER, true), ConflictException);
    const active = makeCampaignsService({ id: "c1", ownerId: "owner-1", status: CampaignStatus.ACTIVE });
    await rejects(active.service.setPrelaunch("c1", OWNER, true), ConflictException);
  });

  it("khách xem được chiến dịch đã duyệt khi bật sắp ra mắt; chưa bật thì vẫn 404", async () => {
    const on = makeCampaignsService({ id: "c1", ownerId: "owner-1", status: CampaignStatus.APPROVED, prelaunchAt: new Date() });
    equal((await on.service.findVisible("c1", null)).id, "c1");
    const off = makeCampaignsService({ id: "c1", ownerId: "owner-1", status: CampaignStatus.APPROVED, prelaunchAt: null });
    await rejects(off.service.findVisible("c1", null), NotFoundException);
  });

  it("phát hành chiến dịch đã bật sắp ra mắt thì báo người đã đăng ký (trừ chủ dự án)", async () => {
    const campaign = {
      id: "c1",
      ownerId: "owner-1",
      title: "Thư viện",
      status: CampaignStatus.APPROVED,
      prelaunchAt: new Date(Date.now() - DAY),
      endDate: new Date(Date.now() + 30 * DAY),
      submittedAt: new Date(Date.now() - 2 * DAY),
    };
    const { service, notifier } = makeCampaignsService(campaign);
    await service.publish("c1", OWNER);
    equal(notifier.followerNotices.length, 1);
    deepEqual(notifier.followerNotices[0].excludeUserIds, ["owner-1"]);
    equal(notifier.followerNotices[0].base.emailCategory, "follow_reminder");
  });

  it("phát hành chiến dịch không bật sắp ra mắt thì không gửi thông báo này", async () => {
    const campaign = {
      id: "c1",
      ownerId: "owner-1",
      title: "Thư viện",
      status: CampaignStatus.APPROVED,
      prelaunchAt: null,
      endDate: new Date(Date.now() + 30 * DAY),
    };
    const { service, notifier } = makeCampaignsService(campaign);
    await service.publish("c1", OWNER);
    equal(notifier.followerNotices.length, 0);
  });

  it("bấm \"Báo tôi khi mở gây quỹ\" được ở trang sắp ra mắt, không được với hồ sơ đã duyệt chưa bật", async () => {
    const rows: Array<{ userId: string; campaignId: string }> = [];
    const followRepo = {
      createQueryBuilder: () => {
        let value: { userId: string; campaignId: string };
        const qb = {
          insert: () => qb,
          into: () => qb,
          values: (v: { userId: string; campaignId: string }) => ((value = v), qb),
          orIgnore: () => qb,
          execute: async () => (rows.push(value), {}),
        };
        return qb;
      },
      count: async () => rows.length,
      existsBy: async () => rows.length > 0,
    };
    let prelaunchAt: Date | null = new Date();
    const campaignsService = {
      findById: async (id: string) => ({ id, ownerId: "owner-1", status: CampaignStatus.APPROVED, prelaunchAt }),
    };
    const follows = new FollowsService(followRepo as never, campaignsService as never, makeNotifierRecorder().service);
    deepEqual(await follows.follow("c1", STRANGER), { following: true, followerCount: 1 });
    prelaunchAt = null;
    await rejects(follows.follow("c1", STRANGER), NotFoundException);
  });
});

describe("Nguồn ủng hộ", () => {
  it("gộp theo nguồn, đếm cả khoản đã hoàn nhưng chỉ cộng tiền khoản còn hiệu lực", () => {
    const points = summarizeReferrals([
      { refSource: "facebook", amount: 100_000, status: DonationStatus.PLEDGED },
      { refSource: "facebook", amount: 50_000, status: DonationStatus.COMPLETED },
      { refSource: "facebook", amount: 70_000, status: DonationStatus.REFUNDED },
      { refSource: "internal", amount: 300_000, status: DonationStatus.COMPLETED },
      { refSource: null, amount: 20_000, status: DonationStatus.COMPLETED },
    ] as never);
    deepEqual(points, [
      { source: "facebook", donations: 3, amount: 150_000 },
      { source: "internal", donations: 1, amount: 300_000 },
      { source: null, donations: 1, amount: 20_000 },
    ]);
  });

  it("danh sách nguồn gồm đủ các kênh của hộp chia sẻ", () => {
    for (const channel of ["facebook", "x", "linkedin", "telegram", "whatsapp", "email", "link"]) {
      equal((REFERRAL_SOURCES as readonly string[]).includes(channel), true, channel);
    }
  });
});

describe("Huy hiệu người tạo dự án", () => {
  const base = { launched: 1, successful: 0, updates: 0, backedLastYear: 0 };

  it("người mới chưa có huy hiệu", () => {
    deepEqual(creatorBadges(base, false), []);
  });

  it("đủ ngưỡng thì có huy hiệu tương ứng", () => {
    deepEqual(creatorBadges({ launched: 2, successful: 1, updates: 3, backedLastYear: 10 }, true), [
      "verified_organization",
      "funded_creator",
      "repeat_creator",
      "regular_updates",
      "superbacker",
    ]);
  });

  it("dưới ngưỡng một chút thì chưa có", () => {
    deepEqual(creatorBadges({ launched: 1, successful: 0, updates: 2, backedLastYear: 9 }, false), []);
  });
});
