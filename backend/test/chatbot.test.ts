import { equal, match, ok, rejects } from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { ApiError } from "@google/genai";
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
  startDate: new Date("2026-11-30T05:00:00Z"),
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
  contents: Array<{ role: string; parts: Array<{ text: string }> }>;
  config: { systemInstruction: string };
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
      models: {
        generateContent: async (params: CapturedRequest) => {
          captured = params;
          return { candidates: [{ finishReason: "STOP" }], text: `Có, xem /du-an/${CAMPAIGN_ID} nhé.` };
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
    match(request.config.systemInstruction, /Tà Xùa · lĩnh vực Giáo dục · tại Sơn La · đang gây quỹ/);
    match(request.config.systemInstruction, /25%/);
    match(request.config.systemInstruction, /phát hành 30\/11\/2026/);
    match(request.config.systemInstruction, /Hôm nay là /);
    // Lượt trợ lý đứng đầu bị bỏ: hội thoại phải mở đầu bằng người dùng.
    equal(request.contents.length, 1);
    equal(request.contents[0].role, "user");
    const last = request.contents[0].parts;
    match(last[0].text, /Mua 500 cuốn sách cho các em\./);
    equal(last[1].text, "Có dự án tủ sách nào ở Sơn La không?");
  });

  it("trả lời lịch sự khi mô hình chặn vì an toàn nội dung", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    const service = new ChatbotService(fakeRepo());
    Object.assign(service, {
      client: { models: { generateContent: async () => ({ candidates: [{ finishReason: "SAFETY" }], text: undefined }) } },
    });
    const result = await service.chat({ messages: [{ role: "user", content: "abc" }] });
    match(result.reply, /không thể trả lời/);
    equal(result.campaigns.length, 0);
  });
  it("model chính quá tải (503) thì chuyển sang model dự phòng", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    const service = new ChatbotService(fakeRepo());
    const called: string[] = [];
    Object.assign(service, {
      client: {
        models: {
          generateContent: async ({ model }: { model: string }) => {
            called.push(model);
            if (called.length === 1) throw new ApiError({ message: "high demand", status: 503 });
            return { candidates: [{ finishReason: "STOP" }], text: "Chào bạn!" };
          },
        },
      },
    });
    const result = await service.chat({ messages: [{ role: "user", content: "xin chào" }] });
    equal(result.reply, "Chào bạn!");
    equal(called.length, 2);
    ok(called[0] !== called[1]);
  });

  it("model chính quá hạn (504) hoặc hết thời gian chờ thì chuyển sang model dự phòng", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    for (const failure of [new ApiError({ message: "Deadline expired", status: 504 }), new Error("Request timed out")]) {
      const service = new ChatbotService(fakeRepo());
      const called: string[] = [];
      Object.assign(service, {
        client: {
          models: {
            generateContent: async ({ model }: { model: string }) => {
              called.push(model);
              if (called.length === 1) throw failure;
              return { candidates: [{ finishReason: "STOP" }], text: "Chào bạn!" };
            },
          },
        },
      });
      const result = await service.chat({ messages: [{ role: "user", content: "xin chào" }] });
      equal(result.reply, "Chào bạn!");
      equal(called.length, 2);
    }
  });

  it("khóa API sai (403) thì không thử model dự phòng", async () => {
    process.env.CHATBOT_API_KEY = "test-key";
    const service = new ChatbotService(fakeRepo());
    let calls = 0;
    Object.assign(service, {
      client: {
        models: {
          generateContent: async () => {
            calls += 1;
            throw new ApiError({ message: "permission denied", status: 403 });
          },
        },
      },
    });
    await rejects(service.chat({ messages: [{ role: "user", content: "xin chào" }] }), ServiceUnavailableException);
    equal(calls, 1);
  });
});
