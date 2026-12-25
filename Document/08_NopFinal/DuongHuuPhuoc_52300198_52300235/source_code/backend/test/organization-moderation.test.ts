import { deepEqual, equal } from "node:assert/strict";
import { describe, it } from "node:test";

import { OrganizationModerationService } from "../src/modules/campaigns/organization-moderation.service";
import { OrganizationStatus } from "../src/modules/organizations/entities/organization.entity";
import { makeAuditRecorder } from "./helpers/audit";

const ADMIN = { id: "admin-1" } as never;

function build(verifiedOf: Array<{ id: string }> = []) {
  const calls: string[] = [];
  const reviewed: Array<{ id: string; status: string }> = [];
  const organizations = {
    review: async (id: string, dto: { status: OrganizationStatus }) => {
      reviewed.push({ id, status: dto.status });
      return { id, status: dto.status };
    },
    verifiedOrganizationsOf: async () => verifiedOf,
  };
  const campaigns = {
    pauseCampaignsOfOrganization: async (id: string) => {
      calls.push(`pause:${id}`);
      return 2;
    },
    closeCampaignsOfOrganization: async (id: string) => {
      calls.push(`close:${id}`);
      return { suspended: 1, rejected: 3 };
    },
  };
  const audit = makeAuditRecorder();
  const service = new OrganizationModerationService(organizations as any, campaigns as any, audit.service);
  return { service, calls, reviewed, audit };
}

describe("OrganizationModerationService", () => {
  it("tạm ngưng tổ chức kéo theo tạm dừng dự án đang gây quỹ", async () => {
    const { service, calls, audit } = build();
    const saved = await service.review("org-1", { status: OrganizationStatus.SUSPENDED, notes: "Đang xác minh lại giấy phép." }, ADMIN);
    deepEqual(calls, ["pause:org-1"]);
    equal(saved.campaignsPaused, 2);
    equal(audit.entries[0].action, "organization.review.cascade");
  });

  it("thu hồi xác minh kéo theo đình chỉ/từ chối dự án của tổ chức", async () => {
    const { service, calls } = build();
    const saved = await service.review("org-1", { status: OrganizationStatus.REVOKED, notes: "Giấy phép giả mạo đã xác nhận." }, ADMIN);
    deepEqual(calls, ["close:org-1"]);
    equal(saved.campaignsSuspended, 1);
    equal(saved.campaignsRejected, 3);
  });

  it("xác minh / mở lại không đụng tới dự án (admin cho tiếp tục từng dự án)", async () => {
    const { service, calls } = build();
    await service.review("org-1", { status: OrganizationStatus.VERIFIED }, ADMIN);
    deepEqual(calls, []);
  });

  it("khóa người đại diện: tạm ngưng mọi tổ chức đã xác minh người đó đại diện", async () => {
    const { service, reviewed, calls } = build([{ id: "org-1" }, { id: "org-2" }]);
    equal(await service.suspendOrganizationsOfBannedRepresentative("rep-1", ADMIN, "Giả mạo giấy tờ"), 2);
    deepEqual(reviewed, [
      { id: "org-1", status: OrganizationStatus.SUSPENDED },
      { id: "org-2", status: OrganizationStatus.SUSPENDED },
    ]);
    deepEqual(calls, ["pause:org-1", "pause:org-2"]);
  });
});
