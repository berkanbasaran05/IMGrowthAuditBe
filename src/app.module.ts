import { Module } from "@nestjs/common";
import { HealthController } from "./modules/health/health.controller.js";
import { GrowthController } from "./modules/growth/growth.controller.js";
import { CrmController } from "./modules/crm/crm.controller.js";
import { CrmService } from "./modules/crm/crm.service.js";
import { DatabaseService } from "./infrastructure/database/database.service.js";
import { PrismaService } from "./infrastructure/prisma/prisma.service.js";
import { AuditController } from "./modules/audit/audit.controller.js";
import { AuditQueue } from "./modules/audit/audit.queue.js";
import { AuditService } from "./modules/audit/audit.service.js";
import { PublicAuditController } from "./modules/audit/public-audit.controller.js";
import { PublicAuditService } from "./modules/audit/public-audit.service.js";
import { PublicContactController } from "./modules/contact/public-contact.controller.js";
import { PublicContactService } from "./modules/contact/public-contact.service.js";
import { PublicReportApiController, PublicReportController, SalesController } from "./modules/sales/sales.controller.js";
import { SalesService } from "./modules/sales/sales.service.js";
import { GrowthManagerAdminController, OAuthController, PortalController } from "./modules/growth-manager/growth-manager.controller.js";
import { GrowthManagerScheduler } from "./modules/growth-manager/growth-manager.scheduler.js";
import { GrowthManagerService } from "./modules/growth-manager/growth-manager.service.js";
import { GeoController } from "./modules/geo/geo.controller.js";
import { GeoService } from "./modules/geo/geo.service.js";
import { OpsController, OpsService } from "./modules/ops/ops.controller.js";
import { RetentionService } from "./modules/ops/retention.service.js";
import { PaymentLinkController, PaymentsAdminController, PortalBillingController } from "./modules/payments/payments.controller.js";
import { InstagramController } from "./modules/instagram/instagram.controller.js";
import { InstagramService } from "./modules/instagram/instagram.service.js";
import { IgMediaController, IgQueueController } from "./modules/instagram/ig-media.controller.js";
import { IgPublisherService } from "./modules/instagram/ig-publisher.service.js";
import { IgPanelController } from "./modules/instagram/ig-panel.controller.js";
import { IgPanelService } from "./modules/instagram/ig-panel.service.js";
import { PaymentsService } from "./modules/payments/payments.service.js";
import { AssistantController } from "./modules/assistant/assistant.controller.js";
import { AssistantUploadController, PublicBusinessReportController } from "./modules/assistant/assistant-business.controller.js";
import { AssistantPanelController } from "./modules/assistant/assistant-panel.controller.js";
import { AssistantService } from "./modules/assistant/assistant.service.js";

@Module({
  // AuditController, "api/:endpoint" yakalayıcısını içeren GrowthController'dan önce kaydedilir.
  controllers: [HealthController, CrmController, AuditController, PublicAuditController, PublicContactController, AssistantController, AssistantUploadController, PublicBusinessReportController, AssistantPanelController, SalesController, PublicReportController, PublicReportApiController, GrowthManagerAdminController, PortalBillingController, PortalController, OAuthController, GeoController, OpsController, PaymentsAdminController, PaymentLinkController, InstagramController, IgMediaController, IgQueueController, IgPanelController, GrowthController],
  providers: [PrismaService, DatabaseService, CrmService, AuditService, PublicAuditService, PublicContactService, AssistantService, AuditQueue, SalesService, GrowthManagerService, GrowthManagerScheduler, GeoService, RetentionService, OpsService, PaymentsService, InstagramService, IgPublisherService, IgPanelService],
})
export class AppModule {}
