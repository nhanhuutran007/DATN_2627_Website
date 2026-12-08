import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { RiskAlert } from "../admin/entities/risk-alert.entity";
import { CampaignDisbursement } from "../campaigns/entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "../campaigns/entities/campaign-payout-account.entity";
import { Campaign } from "../campaigns/entities/campaign.entity";
import { DonationsModule } from "../donations/donations.module";
import { Donation } from "../donations/entities/donation.entity";
import { MediaFile } from "../media/entities/media-file.entity";
import { OrganizationBankChange } from "../organizations/entities/organization-bank-change.entity";
import { Organization } from "../organizations/entities/organization.entity";
import { AdminDisbursementsController } from "./disbursements.controller";
import { DisbursementsService } from "./disbursements.service";
import { RefundRequest } from "./entities/refund-request.entity";
import { AdminFinanceController, FinanceController } from "./finance.controller";
import { FinanceService } from "./finance.service";

@Module({
  // DonationsModule export "PaymentGateway" (dùng chung cổng thanh toán)
  imports: [
    TypeOrmModule.forFeature([
      RefundRequest,
      Donation,
      Campaign,
      MediaFile,
      CampaignDisbursement,
      CampaignPayoutAccount,
      RiskAlert,
      Organization,
      OrganizationBankChange,
    ]),
    DonationsModule,
  ],
  controllers: [FinanceController, AdminFinanceController, AdminDisbursementsController],
  providers: [FinanceService, DisbursementsService],
})
export class FinanceModule {}
