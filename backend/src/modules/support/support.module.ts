import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { Campaign } from "../campaigns/entities/campaign.entity";
import { ChatbotService } from "./chatbot.service";
import { PlatformSetting } from "./entities/platform-setting.entity";
import { AutomationSettingsService } from "./automation-settings.service";
import { EmailSettingsService } from "./email-settings.service";
import {
  AdminAutomationSettingsController,
  AdminEmailSettingsController,
  AdminSupportContactController,
  SupportChatController,
  SupportContactController,
} from "./support.controller";
import { SupportService } from "./support.service";

@Module({
  imports: [TypeOrmModule.forFeature([PlatformSetting, Campaign])],
  controllers: [SupportContactController, SupportChatController, AdminSupportContactController, AdminAutomationSettingsController, AdminEmailSettingsController],
  providers: [SupportService, AutomationSettingsService, EmailSettingsService, ChatbotService],
  exports: [SupportService, AutomationSettingsService, EmailSettingsService],
})
export class SupportModule {}
