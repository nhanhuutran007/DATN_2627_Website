import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { DemoWalletGateway } from "../../integrations/payment/payment.gateway";
import { SepayGateway, sepayConfigFromEnv } from "../../integrations/payment/sepay";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { Campaign } from "../campaigns/entities/campaign.entity";
import { RefundRequest } from "../finance/entities/refund-request.entity";
import { RewardTier } from "../rewards/entities/reward-tier.entity";
import { CampaignLedgerController } from "./campaign-ledger.controller";
import { DonationsController } from "./donations.controller";
import { SepayIpnController } from "./sepay-ipn.controller";
import { DonationExpiryService } from "./donation-expiry.service";
import { DonationsService } from "./donations.service";
import { Donation } from "./entities/donation.entity";
import { RewardRecipient } from "./entities/reward-recipient.entity";
import { PledgeSettlementService } from "./pledge-settlement.service";

@Module({
  // CampaignsModule: khóa tài khoản tự động vì bỏ cam kết kéo theo tạm ngưng tổ chức / tạm dừng dự án.
  imports: [TypeOrmModule.forFeature([Donation, Campaign, RewardTier, RewardRecipient, RefundRequest]), CampaignsModule],
  controllers: [DonationsController, CampaignLedgerController, SepayIpnController],
  providers: [
    DonationsService,
    DonationExpiryService,
    PledgeSettlementService,
    {
      provide: "PaymentGateway",
      useFactory: () => new DemoWalletGateway(process.env.PAYMENT_WEBHOOK_SECRET),
    },
    {
      // null khi chưa có SEPAY_MERCHANT_ID/SEPAY_SECRET_KEY: ẩn kênh SePay.
      provide: "SepayGateway",
      useFactory: () => {
        const config = sepayConfigFromEnv();
        return config ? new SepayGateway(config) : null;
      },
    },
  ],
  exports: [DonationsService, PledgeSettlementService, "PaymentGateway"],
})
export class DonationsModule {}
