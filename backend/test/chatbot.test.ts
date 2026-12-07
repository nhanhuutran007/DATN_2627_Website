import { equal, match, ok, rejects } from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { ServiceUnavailableException } from "@nestjs/common";

import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { ChatbotService } from "../src/modules/support/chatbot.service";

const CAMPAIGN_ID = "11111111-2222-3333-4444-555555555555";

const catalogRow = {
  id: CAMPAIGN_ID,
  title: "Tủ sách lưu động cho điểm trường Tà Xùa",
  category: "Giáo dục",
  location: "Sơn La",
  status: CampaignStatus.ACTIVE,
  goal: "50000000",
  raised: "12500000",
  backers: 8,
  endDate: new Date("2026-12-25T05:00:00Z"),
  owner: "Nguyễn Văn A",
  organization: null,
};

/** Repository giả: chỉ đủ cho truy vấn danh mục và chi tiết của ChatbotService. */
function fakeRepo() {
  const builder = {
    leftJoin: () => builder,
    select: () => builder,
    addSelect: () => builder,
    where: () => builder,
    andWhere: () => builder,
    orderBy: () => builder,
    addOrderBy: () => builder,
    setParameter: () => builder,
    limit: () => builder,
    getRawMany: async () => [catalogRow],
  };
  return {
    createQueryBuilder: () => builder,
    find: async () => [{ id: CAMPAIGN_ID, title: catalogRow.title, description: "<p>Mua <b>500 cuốn sách</b> cho các em.</p>" }],
  } as never;
}

type CapturedRequest = {
  model: string;
  system: Array<{ text: string }>;
  messages: Array<{ role: string; content: string | Array<{ text: string }> }>;
};

describe("ChatbotService", () => {
  const originalKey = process.env.CHATBOT_API_KEY;
  afterEach(() => {
    if (originalKey === undefined) delete process.env.CHATBOT_API_KEY;
    else process.env.CHATBOT_API_KEY = originalKey;
  });

  it("tắt khi chưa có CHATBOT_API_KEY và trả 503 để giao diện dùng bộ hỏi đáp", async () => {
    delete process.env.CHATBOT_API_KEY;
    const service = new ChatbotService(fakeRepo());
    equal(service.status().enabled, false);
    await rejects(service.chat({ messages: [{ role: "user", content: "Có dự án sách nào?" }] }), ServiceUnavailableException);
  });

  it("gửi danh sách dự án công khai + chi tiết dự án khớp câu hỏi, trả lời kèm dự án được nhắc", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    const service = new ChatbotService(fakeRepo());
    equal(service.status().enabled, true);

    let captured: CapturedRequest | null = null;
    const fakeClient = {
      beta: {
        messages: {
          create: async (params: CapturedRequest) => {
            captured = params;
            return {
              stop_reason: "end_turn",
              content: [{ type: "text", text: `Có, xem /du-an/${CAMPAIGN_ID} nhé.` }],
            };
          },
        },
      },
    };
    Object.assign(service, { client: fakeClient });

    const result = await service.chat({
      messages: [
        { role: "assistant", content: "Xin chào!" },
        { role: "user", content: "Có dự án tủ sách nào ở Sơn La không?" },
      ],
    });

    equal(result.campaigns.length, 1);
    equal(result.campaigns[0].id, CAMPAIGN_ID);
    ok(captured);
    const request = captured as CapturedRequest;
    match(request.system[1].text, /Tà Xùa · lĩnh vực Giáo dục · tại Sơn La · đang gây quỹ/);
    match(request.system[1].text, /25%/);
    // Lượt trợ lý đứng đầu bị bỏ: hội thoại phải mở đầu bằng người dùng.
    equal(request.messages.length, 1);
    const last = request.messages[0].content as Array<{ text: string }>;
    match(last[0].text, /Mua 500 cuốn sách cho các em\./);
    equal(last[1].text, "Có dự án tủ sách nào ở Sơn La không?");
  });

  it("trả lời lịch sự khi mô hình từ chối", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    const service = new ChatbotService(fakeRepo());
    Object.assign(service, {
      client: { beta: { messages: { create: async () => ({ stop_reason: "refusal", content: [] }) } } },
    });
    const result = await service.chat({ messages: [{ role: "user", content: "abc" }] });
    match(result.reply, /không thể trả lời/);
    equal(result.campaigns.length, 0);
  });
});
