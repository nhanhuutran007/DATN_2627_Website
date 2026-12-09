import { deepEqual, equal, ok, rejects, throws } from "node:assert/strict";
import { describe, it } from "node:test";

import { ForbiddenException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

import { RegisterDto } from "../src/modules/auth/dto/auth.dto";
import {
  CREATOR_VERIFICATION_REQUIRED_CODE,
  CreatorVerificationService,
  assertVerifiedCreator,
} from "../src/modules/users/creator-verification";
import { CreatorVerificationDto } from "../src/modules/users/dto/user.dto";
import { User, UserRole } from "../src/modules/users/entities/user.entity";
import { makeAuditRecorder } from "./helpers/audit";

const USER_ID = "123e4567-e89b-12d3-a456-426614174001";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    name: "An",
    email: "an@example.com",
    role: UserRole.USER,
    emailVerified: true,
    legalName: null,
    phone: undefined,
    creatorVerifiedAt: null,
    ...overrides,
  } as User;
}

function setup(counts: { launched?: number; backed?: number } = {}) {
  const updates: Array<{ where: unknown; values: Partial<User> }> = [];
  const queue = [counts.launched ?? 0, counts.backed ?? 0];
  const builder = () => {
    const chain = {
      select: () => chain,
      from: () => chain,
      where: () => chain,
      andWhere: () => chain,
      getRawOne: async () => ({ count: String(queue.shift() ?? 0) }),
    };
    return chain;
  };
  const repo = {
    manager: { createQueryBuilder: builder },
    update: async (where: unknown, values: Partial<User>) => {
      updates.push({ where, values });
    },
  };
  const audit = makeAuditRecorder();
  const service = new CreatorVerificationService(repo as never, audit.service);
  return { service, updates, audit };
}

describe("Creator verification (thay vai trò chủ dự án tự khai)", () => {
  it("chặn gửi duyệt khi chưa xác minh, kèm mã và danh sách còn thiếu", () => {
    throws(
      () => assertVerifiedCreator(makeUser({ emailVerified: false })),
      (err: ForbiddenException) => {
        const body = err.getResponse() as { code: string; missing: string[] };
        equal(body.code, CREATOR_VERIFICATION_REQUIRED_CODE);
        deepEqual(body.missing, ["email_verified", "legal_name", "phone", "terms"]);
        return true;
      },
    );
    assertVerifiedCreator(makeUser({ creatorVerifiedAt: new Date() }));
  });

  it("trạng thái trả nhãn hoạt động từ dữ liệu thật (đã phát hành / đã ủng hộ)", async () => {
    const { service } = setup({ launched: 2, backed: 5 });
    const status = await service.status(makeUser({ creatorVerifiedAt: new Date(), legalName: "Nguyễn Văn An" }));
    equal(status.verified, true);
    deepEqual(status.missing, []);
    deepEqual(status.activity, { launchedCampaigns: 2, backedCampaigns: 5 });
  });

  it("xác minh lưu họ tên pháp lý, số điện thoại, thời điểm và ghi audit không lộ dữ liệu cá nhân", async () => {
    const { service, updates, audit } = setup();
    const status = await service.verify(makeUser(), { legalName: "  Nguyễn   Văn An ", phone: "0901 234 567", acceptTerms: true });
    equal(status.verified, true);
    equal(updates[0].values.legalName, "Nguyễn Văn An");
    equal(updates[0].values.phone, "0901 234 567");
    ok(updates[0].values.creatorVerifiedAt instanceof Date);
    equal(audit.entries[0].action, "user.creator_verify");
    ok(!JSON.stringify(audit.entries[0].newValues).includes("Nguyễn"));
  });

  it("cần email đã xác minh và chỉ xác minh một lần", async () => {
    const { service } = setup();
    const dto = { legalName: "Nguyễn Văn An", phone: "0901234567", acceptTerms: true };
    await rejects(service.verify(makeUser({ emailVerified: false }), dto), { status: 409 });
    await rejects(service.verify(makeUser({ creatorVerifiedAt: new Date() }), dto), { status: 409 });
  });

  it("DTO đòi họ tên đủ họ và tên, số điện thoại hợp lệ và đồng ý điều khoản", async () => {
    const bad = plainToInstance(CreatorVerificationDto, { legalName: "An", phone: "abc", acceptTerms: false });
    const fields = (await validate(bad)).map((error) => error.property).sort();
    deepEqual(fields, ["acceptTerms", "legalName", "phone"]);
    const good = plainToInstance(CreatorVerificationDto, { legalName: "Nguyễn Văn An", phone: "+84 901 234 567", acceptTerms: true });
    equal((await validate(good)).length, 0);
  });

  it("đăng ký không còn tự chọn vai trò chủ dự án", async () => {
    const dto = plainToInstance(RegisterDto, { name: "An", email: "an@example.com", password: "Test@1234", role: "campaign_owner" });
    ok((await validate(dto)).some((error) => error.property === "role"));
  });
});
