import { deepEqual, equal, ok } from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import type { AiGateway } from "../src/integrations/ai/ai.gateway";
import type {
  AiEstimateRequest,
  AiEstimateResponse,
  AiFraudRequest,
  AiFraudResponse,
  AiPredictRequest,
  AiPredictResponse,
  AiRecommendRequest,
  AiRecommendResponse,
} from "../src/integrations/ai/ai.types";
import {
  AiService,
  aiCategoryId,
  campaignReached,
  countSensitiveProfileChanges,
  countWords,
  launchCalendar,
  logAmountZScore,
  amountMaxToMedianRatio,
  amountOutliers,
  MIN_AMOUNT_OUTLIER_RATIO,
  maxDonationsPerDonor,
} from "../src/modules/ai/ai.service";
import { BehaviorEventType } from "../src/modules/ai/entities/behavior-event.entity";
import { CampaignStatus } from "../src/modules/campaigns/entities/campaign.entity";
import { DonationStatus } from "../src/modules/donations/entities/donation.entity";
import { UserRole, UserStatus } from "../src/modules/users/entities/user.entity";

const USER_ID = "11111111-1111-1111-1111-111111111111";
const CAMPAIGN_ID = "33333333-3333-3333-3333-333333333333";
const VIEWER_ID = "22222222-2222-2222-2222-222222222222";

function makeCampaign(overrides = {}) {
  return {
    id: CAMPAIGN_ID,
    title: "Test Campaign",
    description: "A campaign for testing",
    category: "Giáo dục",
    ownerId: USER_ID,
    goalAmount: 50000000,
    currentAmount: 1000000,
    startDate: new Date(),
    endDate: new Date(Date.now() + 30 * 86400000),
    status: CampaignStatus.ACTIVE,
    imageUrl: "https://example.com/img.png",
    location: "Hà Nội",
    backerCount: 3,
    viewCount: 120,
    owner: { emailVerified: true },
    milestones: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    name: "Test User",
    email: "test@example.com",
    passwordHash: "hash",
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    emailVerified: true,
    failedLoginCount: 0,
    lockedUntil: null,
    aiTrackingConsent: false,
    aiConsentUpdatedAt: null,
    campaigns: [],
    donations: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

class FakeAiGateway implements AiGateway {
  unavailable = false;
  lastRecommend: AiRecommendRequest | null = null;

  async health(): Promise<never> {
    throw new Error("not used");
  }

  async recommend(request: AiRecommendRequest): Promise<AiRecommendResponse> {
    this.lastRecommend = request;
    if (this.unavailable) throw new Error("down");
    return {
      source: "COLD_START",
      fallback: false,
      detail: "ok",
      items: [
        {
          campaignId: CAMPAIGN_ID,
          score: 0.8,
          reason: "Phù hợp",
          matchPercent: 84,
        },
      ],
    };
  }

  lastPredict: AiPredictRequest | null = null;
  async predict(request: AiPredictRequest): Promise<AiPredictResponse> {
    this.lastPredict = request;
    if (this.unavailable) throw new Error("down");
    return {
      probability: 0.72,
      prediction: "LIKELY",
      confidence: 0.44,
      model: "2026.09.1",
      fallback: false,
      metrics: null,
      factors: [],
    };
  }

  lastEstimate: AiEstimateRequest | null = null;
  async estimate(request: AiEstimateRequest): Promise<AiEstimateResponse> {
    this.lastEstimate = request;
    if (this.unavailable) throw new Error("down");
    return {
      current: null,
      duration: { days: 30, low: 30, high: 36, probability: 0.5, basis: "model" },
      options: [{ days: 30, probability: 0.5 }],
      chosenDays: null,
      similar: [],
      samples: request.history.length,
      similarReached: 0,
      notes: [],
    };
  }

  lastFraudRequest: AiFraudRequest | null = null;

  async getFraudScore(request: AiFraudRequest): Promise<AiFraudResponse> {
    this.lastFraudRequest = request;
    if (this.unavailable) throw new Error("down");
    return {
      riskScore: 0.1,
      level: "LOW",
      method: "RULE",
      reasons: [],
      evidences: {},
      fallback: true,
    };
  }
}

function createRepos() {
  const campaignRepo: any = {
    find: async () => [makeCampaign()],
    findOne: async (opts: any) =>
      opts?.where?.id === "missing" ? null : makeCampaign(),
    count: async () => 2,
  };
  const donationRepo: any = {
    find: async () => [
      { campaignId: CAMPAIGN_ID, campaign: makeCampaign() },
    ],
    count: async () => 0,
  };
  const userRepo: any = {
    findOne: async (opts: any) =>
      opts?.where?.id === "missing" ? null : makeUser(),
  };
  const eventRepo: any = {
    create: (dto: any) => dto,
    save: async (event: any) => ({ id: "event-1", ...event }),
    find: async () => [
      { campaignId: CAMPAIGN_ID, eventType: BehaviorEventType.VIEW, category: "Giáo dục" },
    ],
  };
  const viewDailyRepo: any = {
    find: async () => [{ views: 40 }, { views: 25 }],
  };
  return { campaignRepo, donationRepo, userRepo, eventRepo, viewDailyRepo };
}

describe("aiCategoryId", () => {
  it("maps the platform's category names to the prediction model's ids", () => {
    equal(aiCategoryId("Môi trường"), 0);
    equal(aiCategoryId("Khởi nghiệp"), 1);
    equal(aiCategoryId("Giáo dục"), 2);
    equal(aiCategoryId("Y tế"), 3);
    equal(aiCategoryId("Văn hóa"), 4);
    equal(aiCategoryId("Công nghệ"), 5);
  });

  it("matches renamed categories by accent-insensitive keywords", () => {
    // Trước đây hai tên này không khớp nên rơi về 0 (Môi trường) — nhóm thấp nhất của mô hình.
    equal(aiCategoryId("Văn hóa nghệ thuật"), 4);
    equal(aiCategoryId("Nông nghiệp"), 1);
    equal(aiCategoryId("  VĂN HOÁ  "), 4);
    equal(aiCategoryId("Chăm sóc sức khỏe"), 3);
  });

  it("maps the extra industry categories from migration 025", () => {
    equal(aiCategoryId("Điện ảnh & truyền thông"), 4);
    equal(aiCategoryId("Xuất bản & sách"), 4);
    equal(aiCategoryId("Ẩm thực"), 1);
    equal(aiCategoryId("Thiết kế & thời trang"), 1);
    equal(aiCategoryId("Thủ công & làng nghề"), 1);
    equal(aiCategoryId("Du lịch cộng đồng"), 1);
    equal(aiCategoryId("Năng lượng sạch"), 0);
    // Nhóm cộng đồng không có lĩnh vực tương ứng trong dữ liệu huấn luyện → mặc định.
    equal(aiCategoryId("Trẻ em"), 0);
  });

  it("falls back to the default id for unknown or empty categories", () => {
    equal(aiCategoryId("Thể thao"), 0);
    equal(aiCategoryId(""), 0);
    equal(aiCategoryId(undefined), 0);
  });
});

describe("prediction calendar features", () => {
  it("counts words like Python's str.split()", () => {
    equal(countWords("Mô hình nuôi ong"), 4);
    equal(countWords("  nhiều   khoảng\ttrắng \n "), 3);
    equal(countWords(""), 0);
    equal(countWords(undefined), 0);
  });

  it("uses the Vietnam date with Monday = 0 like pandas dt.weekday", () => {
    deepEqual(launchCalendar("2026-11-08"), { launchMonth: 11, launchWeekday: 6 }); // Chủ nhật
    // 18:30 UTC ngày 31/12 đã là 01:30 ngày 01/01 (thứ Sáu) ở Việt Nam
    deepEqual(launchCalendar(new Date("2026-12-31T18:30:00Z")), { launchMonth: 1, launchWeekday: 4 });
  });

  it("falls back to today for a missing or invalid start date", () => {
    const value = launchCalendar("not-a-date");
    ok(value.launchMonth >= 1 && value.launchMonth <= 12);
    ok(value.launchWeekday >= 0 && value.launchWeekday <= 6);
  });
});

describe("AiService", () => {
  let service: AiService;
  let gateway: FakeAiGateway;
  let repos: ReturnType<typeof createRepos>;

  beforeEach(() => {
    repos = createRepos();
    gateway = new FakeAiGateway();
    service = new AiService(
      repos.campaignRepo,
      repos.donationRepo,
      repos.userRepo,
      repos.eventRepo,
      repos.viewDailyRepo,
      gateway,
    );
  });

  describe("recommend", () => {
    it("should return ranked items when the AI service is available", async () => {
      const result = await service.recommend({ limit: 5 });
      ok(result.available);
      equal(result.items.length, 1);
      equal(result.items[0].campaign.id, CAMPAIGN_ID);
      equal(result.items[0].matchPercent, 84);
      ok(result.source);
    });

    it("should fall back to popularity ranking when the AI service is down", async () => {
      gateway.unavailable = true;
      const result = await service.recommend({ limit: 5 });
      ok(result.available);
      equal(result.source, "POPULAR_FALLBACK");
      equal(result.items.length, 1);
      equal(result.items[0].matchPercent, null);
      ok(result.detail);
    });

    it("should build history from behavior events for a consenting user", async () => {
      const result = await service.recommend(
        { limit: 5 },
        makeUser({ id: VIEWER_ID, aiTrackingConsent: true }),
      );
      ok(result.available);
      equal(result.items.length, 1);
      equal(gateway.lastRecommend?.userId, VIEWER_ID);
      ok((gateway.lastRecommend?.history.length ?? 0) > 0);
    });

    it("should not personalize or send userId without consent", async () => {
      repos.eventRepo.find = async () => {
        throw new Error("history must not be read without consent");
      };
      const result = await service.recommend({ limit: 5 }, makeUser({ id: VIEWER_ID }));
      ok(result.available);
      equal(gateway.lastRecommend?.userId, null);
      equal(gateway.lastRecommend?.history.length, 0);
    });

    it("should only rank campaigns that are still accepting donations", async () => {
      let where: any;
      repos.campaignRepo.find = async (opts: any) => {
        where = opts.where;
        return [makeCampaign()];
      };

      await service.recommend({ limit: 3 });

      equal(where.status, CampaignStatus.ACTIVE);
      ok(where.endDate, "expired campaigns must be filtered out");
    });

    it("should score every campaign accepting donations, not only the most backed ones", async () => {
      const campaigns = Array.from({ length: 300 }, (_, i) => makeCampaign({ id: `campaign-${i}`, backerCount: 300 - i }));
      // Giống CSDL thật: có `take` thì chỉ trả về bấy nhiêu dự án
      repos.campaignRepo.find = async (opts: any) => campaigns.slice(0, opts.take ?? campaigns.length);

      await service.recommend({ limit: 10 });

      equal(gateway.lastRecommend?.candidates.length, 300);
    });

    it("should not recommend the viewer's own campaigns", async () => {
      const result = await service.recommend({ limit: 5 }, makeUser());

      equal(result.items.length, 0);
      equal(gateway.lastRecommend, null);
    });

    it("should send history newest first without double-counting a donation", async () => {
      const OTHER_CAMPAIGN = "44444444-4444-4444-4444-444444444444";
      repos.eventRepo.find = async () => [
        {
          campaignId: CAMPAIGN_ID,
          eventType: BehaviorEventType.CONTRIBUTE,
          category: "Giáo dục",
          createdAt: new Date("2026-11-01T00:00:00Z"),
        },
      ];
      repos.donationRepo.find = async () => [
        // Đã có sự kiện CONTRIBUTE cho chiến dịch này -> không cộng lần hai
        { campaignId: CAMPAIGN_ID, campaign: makeCampaign(), createdAt: new Date("2026-11-01T00:00:00Z") },
        {
          campaignId: OTHER_CAMPAIGN,
          campaign: makeCampaign({ id: OTHER_CAMPAIGN, category: "Y tế" }),
          createdAt: new Date("2026-11-05T00:00:00Z"),
        },
      ];

      await service.recommend({ limit: 5 }, makeUser({ id: VIEWER_ID, aiTrackingConsent: true }));

      deepEqual(
        gateway.lastRecommend?.history.map((event) => event.campaignId),
        [OTHER_CAMPAIGN, CAMPAIGN_ID],
      );
    });
  });

  describe("fraud feature helpers", () => {
    it("counts the busiest single account, not the whole campaign", () => {
      equal(maxDonationsPerDonor([]), 0);
      // 6 người khác nhau ủng hộ trong 1 giờ: chiến dịch đang được quan tâm, không phải dồn dập
      equal(maxDonationsPerDonor(["a", "b", "c", "d", "e", "f"].map((userId) => ({ userId }))), 1);
      equal(maxDonationsPerDonor([{ userId: "a" }, { userId: "a" }, { userId: "b" }, { userId: "a" }]), 3);
    });

    it("scores amount outliers on the log scale", () => {
      equal(logAmountZScore([]), 0);
      equal(logAmountZScore([100_000]), 0);
      equal(logAmountZScore([100_000, 100_000, 100_000]), 0);
      const varied = [50_000, 100_000, 200_000, 500_000, 100_000, 50_000, 200_000, 1_000_000, 100_000, 300_000];
      // Một khoản 5 triệu giữa các khoản 50 nghìn–1 triệu: đáng chú ý nhưng chưa tới ngưỡng 3
      const z = logAmountZScore([...varied, 5_000_000]);
      ok(z > 2 && z < 3, `z = ${z}`);
    });

    it("ignores near-identical amounts whose z-score is only a variance artefact", () => {
      // Chiến dịch "Máy lọc nước … Mường Lống": 11 khoản 4.208.000 ₫ và 1 khoản 4.212.000 ₫.
      // Trước đây z = √11 ≈ 3,32 (vượt ngưỡng 3) dù khoản lớn nhất chỉ hơn 4.000 ₫.
      const amounts = [...Array.from({ length: 11 }, () => 4_208_000), 4_212_000];
      equal(logAmountZScore(amounts), 0);
      equal(amountMaxToMedianRatio(amounts), 1.001);
      // Cùng dạng nhưng khoản lệch thật sự lớn (gấp 10 lần) thì vẫn bị gắn cờ
      const spike = [...Array.from({ length: 11 }, () => 4_208_000), 42_080_000];
      ok(logAmountZScore(spike) > 3);
      equal(amountMaxToMedianRatio(spike), 10);

      // Từng khoản làm bật luật, cùng ngưỡng với khoản lớn nhất ở trên.
      const pick = (list: number[]) => amountOutliers(list.map((amount) => ({ amount }))).outliers.map((x) => x.amount);
      deepEqual(pick(spike), [Math.max(...spike)]);
      deepEqual(pick(amounts), []);
      deepEqual(pick([100_000]), []);
      deepEqual(pick([100_000, 100_000]), []);
    });

    it("needs the largest amount to be at least twice the median", () => {
      equal(MIN_AMOUNT_OUTLIER_RATIO, 2);
      // Gấp 1,9 lần trung vị: chưa đủ để gọi là bất thường
      equal(logAmountZScore([100_000, 100_000, 100_000, 100_000, 190_000]), 0);
      // Gấp 2,5 lần: được tính z bình thường
      ok(logAmountZScore([100_000, 100_000, 100_000, 100_000, 250_000]) > 0);
      equal(amountMaxToMedianRatio([]), 0);
      equal(amountMaxToMedianRatio([100_000]), 0);
      equal(amountMaxToMedianRatio([100_000, 300_000]), 1.5);
    });
  });

  describe("predict", () => {
    it("should return prediction data for a campaign", async () => {
      const result = await service.predict({ campaignId: CAMPAIGN_ID });
      equal(result.available, true);
      if (result.available) {
        equal(result.campaignId, CAMPAIGN_ID);
        equal(result.data.probability, 0.72);
        equal(result.data.prediction, "LIKELY");
      }
    });

    it("should use first-week activity and plain-text story metrics as features", async () => {
      repos.campaignRepo.findOne = async () =>
        makeCampaign({
          description: '<p>Xin chào&nbsp;cộng đồng</p><img src="a.png"><p><img src="b.png">Cảm ơn</p>',
          backerCount: 99,
          viewCount: 5000,
        });
      repos.donationRepo.count = async (opts: any) => (opts?.where?.createdAt ? 4 : 0);

      await service.predict({ campaignId: CAMPAIGN_ID });

      const features = gateway.lastPredict?.features;
      ok(features);
      equal(features.earlyViews, 65);
      equal(features.earlyBackers, 4);
      equal(features.imageCount, 3);
      equal(features.storyWordCount, 6);
      equal(features.contentLength, "Xin chào cộng đồng Cảm ơn".length);
    });

    it("should send title length and launch month/weekday for the 2026.11 model", async () => {
      repos.campaignRepo.findOne = async () =>
        makeCampaign({ title: "  Mô hình nuôi ong   cho hộ nghèo ", startDate: "2026-11-02" as any });

      await service.predict({ campaignId: CAMPAIGN_ID });

      const features = gateway.lastPredict?.features;
      ok(features);
      equal(features.nameWords, 7);
      equal(features.launchMonth, 11);
      equal(features.launchWeekday, 0); // 02/11/2026 là thứ Hai
    });

    it("should send the platform category name for the 15-group Kickstarter model", async () => {
      repos.campaignRepo.findOne = async () => makeCampaign({ category: "Âm nhạc" });

      await service.predict({ campaignId: CAMPAIGN_ID });

      const features = gateway.lastPredict?.features;
      ok(features);
      equal(features.categoryName, "Âm nhạc");
      equal(features.categoryId, 4); // vẫn gửi nhóm chuẩn cho mô hình cũ và lớp tự học
    });

    it("should report unavailable when the AI service is down", async () => {
      gateway.unavailable = true;
      const result = await service.predict({ campaignId: CAMPAIGN_ID });
      equal(result.available, false);
    });

    it("should throw NotFoundException for a missing campaign", async () => {
      await service
        .predict({ campaignId: "missing" })
        .then(() => Promise.reject(new Error("should have thrown")))
        .catch((err) => equal(err.status, 404));
    });
  });

  describe("platform learning", () => {
    const FINISHED_A = "44444444-4444-4444-4444-444444444444";
    const FINISHED_B = "55555555-5555-5555-5555-555555555555";

    function finishedCampaigns() {
      return [
        makeCampaign({ id: FINISHED_A, status: CampaignStatus.SUCCESS, goalAmount: 40_000_000, currentAmount: 42_000_000 }),
        makeCampaign({ id: FINISHED_B, status: CampaignStatus.FAILED, goalAmount: 90_000_000, currentAmount: 0 }),
        makeCampaign({ id: CAMPAIGN_ID, status: CampaignStatus.ENDED, goalAmount: 50_000_000, currentAmount: 60_000_000 }),
      ];
    }

    it("labels a finished campaign reached on SUCCESS or ENDED with the goal met", () => {
      equal(campaignReached({ status: CampaignStatus.SUCCESS, currentAmount: 0, goalAmount: 10 } as any), true);
      equal(campaignReached({ status: CampaignStatus.ENDED, currentAmount: 10, goalAmount: 10 } as any), true);
      equal(campaignReached({ status: CampaignStatus.ENDED, currentAmount: 9, goalAmount: 10 } as any), false);
      equal(campaignReached({ status: CampaignStatus.FAILED, currentAmount: 99, goalAmount: 10 } as any), false);
      equal(campaignReached({ status: CampaignStatus.ACTIVE, currentAmount: 99, goalAmount: 10 } as any), false);
    });

    it("sends finished campaigns with the prediction, excluding the campaign itself", async () => {
      repos.campaignRepo.find = async () => finishedCampaigns();
      await service.predict({ campaignId: CAMPAIGN_ID });

      const history = gateway.lastPredict?.history ?? [];
      deepEqual(history.map((item) => [item.campaignId, item.reached, item.raised]), [
        [FINISHED_A, true, 42_000_000],
        [FINISHED_B, false, 0],
      ]);
      equal(history[0].features.goalAmount, 40_000_000);
    });

    it("never learns from simulated campaigns", async () => {
      const SIMULATED = "66666666-6666-6666-6666-666666666666";
      const all = [
        ...finishedCampaigns(),
        makeCampaign({ id: SIMULATED, status: CampaignStatus.SUCCESS, isSimulated: true, videoUrl: "https://www.youtube.com/watch?v=GopMamDemo1" }),
      ];
      repos.campaignRepo.find = async (options: any) =>
        options?.where?.isSimulated === false ? all.filter((campaign: any) => !campaign.isSimulated) : all;
      await service.predict({ campaignId: CAMPAIGN_ID });

      deepEqual((gateway.lastPredict?.history ?? []).map((item) => item.campaignId), [FINISHED_A, FINISHED_B]);
    });

    it("never counts simulated campaigns as the owner's experience", async () => {
      const wheres: any[] = [];
      repos.campaignRepo.count = async (options: any) => {
        wheres.push(options.where);
        return 0;
      };
      repos.campaignRepo.find = async (options: any) => {
        if (options?.select) wheres.push(options.where);
        return finishedCampaigns();
      };
      await service.predict({ campaignId: CAMPAIGN_ID });
      await service.estimateDraft({ category: "Giáo dục", goalAmount: 20_000_000 }, makeUser() as any);

      equal(wheres.length, 3); // dự án đang xem, thứ tự trong lịch sử, dự án đang soạn
      ok(wheres.every((where) => where.isSimulated === false));
    });

    it("caches the history instead of querying on every prediction", async () => {
      let queries = 0;
      repos.campaignRepo.find = async () => {
        queries += 1;
        return finishedCampaigns();
      };
      await service.predict({ campaignId: CAMPAIGN_ID });
      await service.predict({ campaignId: CAMPAIGN_ID });
      equal(queries, 2); // dự án đã kết thúc + thứ tự dự án của chủ, chỉ ở lần đầu
    });

    it("sends each finished campaign's position among its owner's launched campaigns", async () => {
      const day = (n: number) => new Date(Date.UTC(2026, 0, n));
      const finished = [
        makeCampaign({ id: FINISHED_A, status: CampaignStatus.SUCCESS, startDate: day(10) }),
        makeCampaign({ id: FINISHED_B, status: CampaignStatus.FAILED, ownerId: "owner-2", startDate: day(5) }),
      ];
      const owned = [
        { id: "x1", ownerId: USER_ID, startDate: day(1) },
        { id: FINISHED_A, ownerId: USER_ID, startDate: day(10) },
        { id: "x2", ownerId: USER_ID, startDate: day(20) },
        { id: FINISHED_B, ownerId: "owner-2", startDate: day(5) },
      ];
      let ordinalQuery: any;
      repos.campaignRepo.find = async (options: any) => {
        if (options?.select) {
          ordinalQuery = options;
          return owned;
        }
        return finished;
      };
      await service.predict({ campaignId: CAMPAIGN_ID });

      const history = gateway.lastPredict?.history ?? [];
      deepEqual(history.map((item) => [item.campaignId, item.features.ownerCampaignCount]), [
        [FINISHED_A, 2],
        [FINISHED_B, 1],
      ]);
      // Chỉ đếm chiến dịch đã phát hành (bản nháp, chờ duyệt, bị từ chối không tính là kinh nghiệm).
      const statuses = ordinalQuery.where.status.value as CampaignStatus[];
      ok(statuses.includes(CampaignStatus.ACTIVE));
      ok(!statuses.includes(CampaignStatus.DRAFT));
      ok(!statuses.includes(CampaignStatus.REJECTED));
    });

    it("estimates a draft campaign from the form values and the platform history", async () => {
      repos.campaignRepo.find = async () => finishedCampaigns();
      const end = new Date(Date.now() + 45 * 86_400_000).toISOString();
      const result = await service.estimateDraft(
        { category: "Giáo dục", goalAmount: 50_000_000, endDate: end, title: "Thư viện cho điểm trường" },
        makeUser() as any,
      );

      equal(result.available, true);
      const request = gateway.lastEstimate;
      ok(request);
      equal(request.features.categoryId, 2);
      equal(request.features.categoryName, "Giáo dục");
      equal(request.features.goalAmount, 50_000_000);
      equal(request.features.durationDays, 45);
      equal(request.features.nameWords, 5);
      equal(request.features.ownerCampaignCount, 3); // 2 dự án đã có + dự án đang tạo
      equal(request.minDurationDays, 30);
      equal(request.history.length, 3);
    });

    it("estimates before an end date is chosen (duration suggestion only)", async () => {
      await service.estimateDraft({ category: "Y tế", goalAmount: 20_000_000 }, makeUser() as any);
      equal(gateway.lastEstimate?.features.goalAmount, 20_000_000);
      equal(gateway.lastEstimate?.features.durationDays, 0);
    });

    it("reports unavailable when the AI service is down", async () => {
      gateway.unavailable = true;
      const result = await service.estimateDraft({ category: "Y tế", goalAmount: 20_000_000 }, makeUser() as any);
      equal(result.available, false);
    });
  });

  describe("predictForViewer", () => {
    it("should let the campaign owner view the prediction", async () => {
      const result = await service.predictForViewer(CAMPAIGN_ID, makeUser());
      equal(result.available, true);
    });

    it("should let an admin view any campaign's prediction", async () => {
      const admin = makeUser({ id: "22222222-2222-2222-2222-222222222222", role: UserRole.ADMIN });
      const result = await service.predictForViewer(CAMPAIGN_ID, admin);
      equal(result.available, true);
    });

    it("should forbid other users", async () => {
      const stranger = makeUser({ id: "44444444-4444-4444-4444-444444444444" });
      await service
        .predictForViewer(CAMPAIGN_ID, stranger)
        .then(() => Promise.reject(new Error("should have thrown")))
        .catch((err) => equal(err.status, 403));
    });

    it("should throw NotFoundException for a missing campaign", async () => {
      await service
        .predictForViewer("missing", makeUser())
        .then(() => Promise.reject(new Error("should have thrown")))
        .catch((err) => equal(err.status, 404));
    });
  });

  describe("getFraudScore", () => {
    it("should reject requests without campaignId or userId", async () => {
      await service
        .getFraudScore({})
        .then(() => Promise.reject(new Error("should have thrown")))
        .catch((err) => equal(err.status, 400));
    });

    it("should score a campaign entity", async () => {
      const result = await service.getFraudScore({ campaignId: CAMPAIGN_ID });
      equal(result.available, true);
      if (result.available) {
        equal(result.entityType, "CAMPAIGN");
        equal(result.data.level, "LOW");
      }
    });

    it("should send the campaign's launch profile for the review-time model", async () => {
      await service.getFraudScore({ campaignId: CAMPAIGN_ID });
      const request = gateway.lastFraudRequest;
      ok(request);
      equal(request.categoryName, "Giáo dục");
      equal(request.features.goal_amount, 50000000);
      equal(request.features.name_words, 2);
      ok(request.features.duration_days > 0);
      ok(request.features.launch_month >= 1 && request.features.launch_month <= 12);
    });

    it("should send each pledge as a transaction and name the riskiest backer", async () => {
      const pledgeAt = new Date("2026-12-10T08:00:00Z");
      const pledgeRow = { id: "p1", userId: "backer-1", amount: "200000", createdAt: pledgeAt };
      const historyWheres: any[] = [];
      repos.donationRepo.find = async (opts: any) => {
        if (Array.isArray(opts?.where)) historyWheres.push(opts.where);
        return [pledgeRow];
      };
      repos.donationRepo.createQueryBuilder = () => {
        const builder: any = {
          select: () => builder,
          addSelect: () => builder,
          where: () => builder,
          getRawOne: async () => ({ mean: "11", std: "1" }),
        };
        return builder;
      };
      repos.userRepo.find = async () => [
        { id: "backer-1", name: "Người ủng hộ A", createdAt: new Date(pledgeAt.getTime() - 3 * 86_400_000) },
      ];
      gateway.getFraudScore = async (request: AiFraudRequest) => {
        gateway.lastFraudRequest = request;
        return {
          riskScore: 0.5,
          level: "MEDIUM",
          method: "ENSEMBLE",
          reasons: [{ group: "ML_CLASSIFIER", label: "x", weight: 0.95 }],
          evidences: {},
          fallback: false,
          topTransactionRef: "backer-1",
        };
      };

      const result = await service.getFraudScore({ campaignId: CAMPAIGN_ID });

      const transactions = gateway.lastFraudRequest?.transactions;
      ok(transactions);
      equal(transactions.length, 1);
      equal(transactions[0].ref, "backer-1");
      equal(transactions[0].features.new_account_days, 3);
      equal(transactions[0].features.total_payment_count, 1);
      // Lịch sử người ủng hộ không lấy khoản vào dự án mô phỏng.
      equal(historyWheres.length, 1);
      deepEqual(historyWheres[0][0].campaign, { isSimulated: false });
      equal(historyWheres[0][1].campaignId, CAMPAIGN_ID);
      ok(result.available);
      if (result.available) {
        deepEqual(result.data.reasons[0].subject, { userId: "backer-1", name: "Người ủng hộ A" });
      }
    });

    it("should name the account behind a burst of donations at scan time", async () => {
      const rows = ["u1", "u2", "u2", "u2", "u2"].map((userId, i) => ({ id: `d${i}`, userId, amount: "100000", createdAt: new Date() }));
      repos.donationRepo.find = async (opts: any) => (opts?.where?.createdAt ? rows : []);
      repos.userRepo.findOne = async ({ where }: any) => ({ id: where.id, name: `Tên ${where.id}` });
      gateway.getFraudScore = async () => ({
        riskScore: 0.4,
        level: "MEDIUM",
        method: "ENSEMBLE",
        reasons: [
          { group: "RULE_HIGH_VOLUME", label: "x", weight: 0.4 },
          { group: "RULE_BIG_JUMP", label: "y", weight: 0.3 },
        ],
        evidences: {},
        fallback: false,
      });
      const result = await service.getFraudScore({ campaignId: CAMPAIGN_ID });
      ok(result.available);
      if (result.available) {
        deepEqual(result.data.reasons[0].subject, { userId: "u2", name: "Tên u2" });
        equal(result.data.reasons[1].subject, undefined);
      }
    });

    it("should score a user entity", async () => {
      const result = await service.getFraudScore({ userId: USER_ID });
      equal(result.available, true);
      if (result.available) {
        equal(result.entityType, "USER");
      }
    });

    it("should report unavailable when the AI service is down", async () => {
      gateway.unavailable = true;
      const result = await service.getFraudScore({ campaignId: CAMPAIGN_ID });
      equal(result.available, false);
    });
  });

  describe("recordEvent", () => {
    it("should persist a behavior event with the campaign category when consented", async () => {
      let saved: any = null;
      repos.eventRepo.save = async (event: any) => {
        saved = event;
        return { id: "event-1", ...event };
      };
      const result = await service.recordEvent(
        { campaignId: CAMPAIGN_ID, eventType: BehaviorEventType.VIEW },
        makeUser({ aiTrackingConsent: true }),
      );
      deepEqual(result, { recorded: true, eventId: "event-1" });
      equal(saved.userId, USER_ID);
      equal(saved.campaignId, CAMPAIGN_ID);
      equal(saved.category, "Giáo dục");
    });

    it("should skip recording without consent", async () => {
      repos.eventRepo.save = async () => {
        throw new Error("must not save without consent");
      };
      const result = await service.recordEvent(
        { campaignId: CAMPAIGN_ID, eventType: BehaviorEventType.VIEW },
        makeUser(),
      );
      deepEqual(result, { recorded: false, reason: "NO_CONSENT" });
    });

    it("should throw NotFoundException for a missing campaign", async () => {
      repos.campaignRepo.findOne = async () => null;
      await service
        .recordEvent(
          { campaignId: "missing", eventType: BehaviorEventType.FOLLOW },
          makeUser({ aiTrackingConsent: true }),
        )
        .then(() => Promise.reject(new Error("should have thrown")))
        .catch((err) => equal(err.status, 404));
    });
  });
});

describe("countSensitiveProfileChanges", () => {
  it("counts identity edits and bank changes, not unchanged fields or bio edits", () => {
    const count = countSensitiveProfileChanges([
      { action: "user.update", oldValues: { name: "An", bio: "a" }, newValues: { name: "An", bio: "b" } },
      { action: "user.update", oldValues: { phone: "0901" }, newValues: { phone: "0902" } },
      { action: "user.update", oldValues: { organization: null }, newValues: { organization: "" } },
      { action: "user.bank_account.update", oldValues: {}, newValues: {} },
      { action: "user.bank_account.delete", oldValues: {}, newValues: undefined },
      { action: "user.bank_account.create", oldValues: undefined, newValues: {} },
    ]);
    equal(count, 3);
  });
});
