import { deepEqual, equal, match, rejects } from "node:assert/strict";
import { describe, it } from "node:test";

import { milestoneScheduleProblem, shiftMilestones } from "../src/modules/campaigns/campaign-milestones";
import { CampaignsService } from "../src/modules/campaigns/campaigns.service";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { ProgressService } from "../src/modules/progress/progress.service";
import { makeAuditRecorder } from "./helpers/audit";
import { makeNotifierRecorder } from "./helpers/notifications";

const DAY = 86_400_000;
const at = (day: string) => new Date(`${day}T23:59:59+07:00`);
const day = (date: Date | undefined) => new Date((date as Date).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const milestone = (sortOrder: number, target?: string, isCompleted = false) => ({
  title: `Mốc ${sortOrder}`,
  sortOrder,
  isCompleted,
  targetDate: target ? at(target) : undefined,
});

describe("milestoneScheduleProblem", () => {
  const end = at("2027-01-10");
  it("rejects a milestone on or before the fundraising end date", () => {
    match(milestoneScheduleProblem([milestone(1, "2027-01-10")], end) ?? "", /10\/01\/2027/);
    match(milestoneScheduleProblem([milestone(1, "2027-01-05")], end) ?? "", /kết thúc gây quỹ/);
  });
  it("rejects milestones that share a day or go backwards", () => {
    match(milestoneScheduleProblem([milestone(1, "2027-01-20"), milestone(2, "2027-01-20")], end) ?? "", /Mốc 2.*Mốc 1/);
    match(milestoneScheduleProblem([milestone(2, "2027-01-15"), milestone(1, "2027-01-20")], end) ?? "", /Mốc 2.*Mốc 1/);
  });
  it("accepts increasing milestones after the end date and ignores ones without a deadline", () => {
    equal(milestoneScheduleProblem([milestone(1, "2027-01-11"), milestone(2), milestone(3, "2027-01-12")], end), null);
    equal(milestoneScheduleProblem([], end), null);
  });
});

describe("shiftMilestones", () => {
  it("moves open milestones by the same number of days as the end date", () => {
    const list = [milestone(1, "2027-01-15"), milestone(2, "2027-02-01"), milestone(3), milestone(4, "2027-01-12", true)];
    const { days, moved } = shiftMilestones(list, at("2027-01-10"), at("2027-01-14"));
    equal(days, 4);
    equal(moved.length, 2);
    deepEqual([day(list[0].targetDate), day(list[1].targetDate), day(list[3].targetDate)], ["2027-01-19", "2027-02-05", "2027-01-12"]);
  });
  it("leaves milestones alone when the end date stays or moves earlier", () => {
    const list = [milestone(1, "2027-01-15")];
    equal(shiftMilestones(list, at("2027-01-10"), at("2027-01-10")).days, 0);
    equal(shiftMilestones(list, at("2027-01-10"), at("2027-01-08")).days, 0);
    equal(day(list[0].targetDate), "2027-01-15");
  });
  it("pushes an old plan past the end date while keeping the gaps", () => {
    const list = [milestone(1, "2026-12-17"), milestone(2, "2026-12-27")];
    equal(shiftMilestones(list, at("2027-01-10"), at("2027-01-10")).days, 25);
    deepEqual(list.map((m) => day(m.targetDate)), ["2027-01-11", "2027-01-21"]);
  });
});

describe("milestone schedule in the services", () => {
  const OWNER = "123e4567-e89b-12d3-a456-426614174001";
  const ID = "123e4567-e89b-12d3-a456-426614174000";
  const user = { id: OWNER, role: "user", emailVerified: true, creatorVerifiedAt: new Date(), legalName: "Nguyễn Văn A" } as never;

  function setup(status: CampaignStatus, endInDays: number, milestoneInDays: number) {
    const campaign = {
      id: ID, title: "Thử mốc", ownerId: OWNER, status, submittedAt: new Date(Date.now() - 8 * DAY),
      endDate: new Date(Date.now() + endInDays * DAY),
      milestones: [{ ...milestone(1), id: "m1", targetDate: new Date(Date.now() + milestoneInDays * DAY), overdueNotifiedAt: new Date() }],
    };
    const repo = { findOne: async () => campaign, save: async (value: unknown) => value, update: async () => ({ affected: 1 }) };
    const saved: Array<{ targetDate: Date; overdueNotifiedAt: Date | null }> = [];
    const milestoneRepo = { save: async (rows: typeof saved) => saved.push(...rows), find: async () => [], maximum: async () => 0, create: (row: unknown) => row };
    const audit = makeAuditRecorder();
    const notifier = makeNotifierRecorder();
    const service = new CampaignsService(repo as never, audit.service, notifier.service, null, null, null, null, null, null, milestoneRepo as never);
    return { campaign, repo, milestoneRepo, saved, audit, notifier, service };
  }

  it("refuses to submit when a milestone falls inside the fundraising period", async () => {
    const { service } = setup(CampaignStatus.DRAFT, 30, 10);
    await rejects(service.submitForReview(ID, user), /kết thúc gây quỹ/);
  });

  it("moves milestones with the end date when a late review forces it back on publish", async () => {
    const { service, campaign, saved, audit } = setup(CampaignStatus.APPROVED, 2, 5);
    const gap = campaign.milestones[0].targetDate.getTime() - campaign.endDate.getTime();
    const result = await service.publish(ID, user);
    equal(saved.length, 1);
    equal(saved[0].overdueNotifiedAt, null);
    equal(Math.round((saved[0].targetDate.getTime() - result.endDate.getTime()) / DAY), Math.round(gap / DAY));
    equal((audit.entries.at(-1)?.newValues as { milestoneShiftDays?: number }).milestoneShiftDays, 8);
  });

  it("does not touch milestones when the end date is kept", async () => {
    const { service, saved } = setup(CampaignStatus.APPROVED, 30, 40);
    await service.publish(ID, user);
    equal(saved.length, 0);
  });

  it("only enforces the fundraising end date before approval", async () => {
    const create = (status: CampaignStatus) => {
      const { repo, milestoneRepo, audit, notifier } = setup(status, 30, 40);
      const progress = new ProgressService(
        { ...milestoneRepo, save: async (row: unknown) => row } as never, {} as never, repo as never, {} as never,
        {} as never, {} as never, {} as never, audit.service, notifier.service, {} as never,
      );
      return progress.createMilestone(ID, { title: "Mốc sớm", targetDate: new Date(Date.now() + 10 * DAY).toISOString() }, user);
    };
    await rejects(create(CampaignStatus.DRAFT), /kết thúc gây quỹ/);
    equal((await create(CampaignStatus.ACTIVE)).title, "Mốc sớm");
  });
});
