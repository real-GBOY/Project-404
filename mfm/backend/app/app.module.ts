import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import {
  KernelModule,
  EventsModule,
  AuditModule,
  RbacModule,
  IdentityModule,
  OrganizationsModule,
  NotificationsModule,
  FilesModule,
  SecurityModule,
  SeedService,
} from "@core/index.js";
import { AppExceptionFilter } from "@core/http/app-exception.filter.js";
import { RequestContextMiddleware } from "@core/http/request-context.middleware.js";
import { HealthController } from "@core/observability/health.controller.js";
import { MfmModule } from "@mfm/mfm/mfm.module.js";
import { MfmRouteGate, MfmRouteGuard } from "@mfm/mfm/shared/route-gate.middleware.js";
import { AppSeedService } from "./seed.js";

/**
 * The MFM Workspace application: the composition root, mirroring `atlas/backend/app/app.module.ts`.
 * A SEPARATE deployment from Mizan and Atlas: its own process, Postgres database, users,
 * organizations, roles and JWT secret. Core's source is shared by import, nothing else.
 * No MessagingModule (MFM has no chat, and Socket.IO cannot run on Cloudflare Workers).
 */
@Module({
  imports: [
    KernelModule,
    EventsModule,
    AuditModule,
    RbacModule,
    IdentityModule,
    OrganizationsModule,
    NotificationsModule,
    FilesModule,
    SecurityModule,
    MfmModule,
  ],
  controllers: [HealthController],
  providers: [
    SeedService,
    AppSeedService,
    RequestContextMiddleware,
    MfmRouteGate,
    { provide: APP_FILTER, useClass: AppExceptionFilter },
    { provide: APP_GUARD, useClass: MfmRouteGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Context first (correlation id on every response), then MFM's route allow-list.
    consumer.apply(RequestContextMiddleware, MfmRouteGate).forRoutes("{*path}");
  }
}
