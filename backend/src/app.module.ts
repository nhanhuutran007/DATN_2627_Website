import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { TypeOrmModule } from "@nestjs/typeorm";

import { getDatabaseConfig } from "./config/database.config";
import { AuditModule } from "./common/audit/audit.module";
import { RateLimitModule } from "./common/rate-limit/rate-limit.module";
import { SchedulerLockModule } from "./common/scheduler/scheduler-lock.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AiModule } from "./modules/ai/ai.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CampaignsModule } from "./modules/campaigns/campaigns.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { CommentsModule } from "./modules/comments/comments.module";
import { DonationsModule } from "./modules/donations/donations.module";
import { FinanceModule } from "./modules/finance/finance.module";
import { FollowsModule } from "./modules/follows/follows.module";
import { HealthModule } from "./modules/health/health.module";
import { MediaModule } from "./modules/media/media.module";
import { SupportModule } from "./modules/support/support.module";
import { ModerationModule } from "./modules/moderation/moderation.module";
import { NetworkSecurityModule } from "./modules/network-security/network-security.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { OrganizationsModule } from "./modules/organizations/organizations.module";
import { PostsModule } from "./modules/posts/posts.module";
import { ProgressModule } from "./modules/progress/progress.module";
import { RewardsModule } from "./modules/rewards/rewards.module";
import { CampaignFaqsModule } from "./modules/campaign-faqs/campaign-faqs.module";
import { UsersModule } from "./modules/users/users.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRoot(getDatabaseConfig()),
    ScheduleModule.forRoot(),
    SchedulerLockModule,
    RateLimitModule,
    AuditModule,
    AdminModule,
    AiModule,
    AuthModule,
    UsersModule,
    CampaignsModule,
    CategoriesModule,
    DonationsModule,
    ProgressModule,
    PostsModule,
    ModerationModule,
    CommentsModule,
    FollowsModule,
    RewardsModule,
    CampaignFaqsModule,
    OrganizationsModule,
    FinanceModule,
    MediaModule,
    NotificationsModule,
    NetworkSecurityModule,
    HealthModule,
    SupportModule,
  ],
})
export class AppModule {}
