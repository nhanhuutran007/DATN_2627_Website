import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { AuditLog } from "../../common/entities/audit-log.entity";
import { IpIntelService } from "../../common/network/ip-intel.service";
import { createNetworkTelemetryGateway, NETWORK_TELEMETRY } from "../../integrations/network/network-telemetry.gateway";
import { AuthModule } from "../auth/auth.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { User } from "../users/entities/user.entity";
import { NetworkAlert } from "./entities/network-alert.entity";
import { NetworkBlock } from "./entities/network-block.entity";
import { NetworkSecurityController } from "./network-security.controller";
import { NetworkSecurityService } from "./network-security.service";

@Module({
  imports: [TypeOrmModule.forFeature([NetworkAlert, NetworkBlock, AuditLog, User]), AuthModule, NotificationsModule],
  controllers: [NetworkSecurityController],
  providers: [
    NetworkSecurityService,
    IpIntelService,
    { provide: NETWORK_TELEMETRY, useFactory: () => createNetworkTelemetryGateway() },
  ],
})
export class NetworkSecurityModule {}
