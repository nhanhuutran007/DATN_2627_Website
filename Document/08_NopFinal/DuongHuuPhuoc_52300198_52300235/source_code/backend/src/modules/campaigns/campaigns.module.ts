import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { CategoriesModule } from "../categories/categories.module";
import { RiskAlert } from "../admin/entities/risk-alert.entity";
import { Donation } from "../donations/entities/donation.entity";
import { CampaignFollow } from "../follows/entities/campaign-follow.entity";
import { Organization } from "../organizations/entities/organization.entity";
import { OrganizationsModule } from "../organizations/organizations.module";
import { SupportModule } from "../support/support.module";
import { AdminAutomationSettingsController } from "./campaign-automation.controller";
import { CampaignExpiryService } from "./campaign-expiry.service";
import { CampaignPayoutController, MyPayoutAccountsController } from "./campaign-payout.controller";
import { CampaignPayoutService } from "./campaign-payout.service";
import { CampaignScreeningController } from "./campaign-screening.controller";
import { CampaignScreeningService } from "./campaign-screening.service";
import { CampaignStatsController } from "./campaign-stats.controller";
import { CampaignStatsService } from "./campaign-stats.service";
import { CampaignsController } from "./campaigns.controller";
import { CampaignsService } from "./campaigns.service";
import { CreatorProfileController } from "./creator-profile.controller";
import { CreatorProfileService } from "./creator-profile.service";
import { AdminOrganizationReviewController } from "./organization-moderation.controller";
import { OrganizationModerationService } from "./organization-moderation.service";
import { CampaignDisbursement } from "./entities/campaign-disbursement.entity";
import { CampaignPayoutAccount } from "./entities/campaign-payout-account.entity";
import { CampaignScreening } from "./entities/campaign-screening.entity";
import { CampaignViewDaily } from "./entities/campaign-view-daily.entity";
import { Campaign } from "./entities/campaign.entity";
import { UserBankAccount } from "../users/entities/user-bank-account.entity";
import { Milestone } from "./../progress/entities/milestone.entity";

@Module({
  imports: [
    TypeOrmModule.forFeature([Campaign, Milestone, CampaignViewDaily, Donation, CampaignFollow, CampaignScreening, CampaignPayoutAccount, CampaignDisbursement, UserBankAccount, RiskAlert, Organization]),
    CategoriesModule,
    OrganizationsModule,
    SupportModule,
  ],
  controllers: [MyPayoutAccountsController, CampaignPayoutController, CampaignsController, CampaignStatsController, CampaignScreeningController, AdminAutomationSettingsController, CreatorProfileController, AdminOrganizationReviewController],
  providers: [CampaignsService, CampaignPayoutService, CampaignExpiryService, CampaignStatsService, CampaignScreeningService, CreatorProfileService, OrganizationModerationService],
  exports: [CampaignsService, CampaignScreeningService, OrganizationModerationService],
})
export class CampaignsModule {}
