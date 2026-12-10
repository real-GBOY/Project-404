import { Module } from "@nestjs/common";
import { AuditModule, EventsModule, FilesModule, OrganizationsModule, RbacModule } from "@core/index.js";
import { AccessService } from "./shared/access.js";
import { TaxonomyController } from "./taxonomy/api/taxonomy.controller.js";
import { TaxonomyService } from "./taxonomy/application/taxonomy-service.js";
import { ArticlesController } from "./articles/api/articles.controller.js";
import { ArticlesService } from "./articles/application/articles-service.js";
import { ArticlesRepository } from "./articles/infrastructure/articles-repository.js";
import { PagesController } from "./pages/api/pages.controller.js";
import { PagesService } from "./pages/application/pages-service.js";
import { PagesRepository } from "./pages/infrastructure/pages-repository.js";
import { MediaController } from "./media/api/media.controller.js";
import { MediaService } from "./media/application/media-service.js";
import { DashboardController } from "./dashboard/dashboard.controller.js";
import { DashboardService } from "./dashboard/dashboard-service.js";
import { PublishingScheduler } from "./publishing/scheduler.js";
import { SchedulerRunner } from "./publishing/scheduler-runner.js";
import { SessionController } from "./auth/session.controller.js";
import { SessionService } from "./auth/session-service.js";
import { PostgresRateLimitStore, RATE_LIMIT_STORE, RateLimiter } from "./auth/rate-limiter.js";
import { TeamController } from "./team/team.controller.js";
import { TeamService } from "./team/team-service.js";
import { PublicController } from "./public-api/public.controller.js";
import { PublicService } from "./public-api/public-service.js";
import { PublicRepository } from "./public-api/public-repository.js";

/** The MFM Workspace domain: CMS content, editorial workflow, media, SEO and publishing. */
@Module({
  imports: [AuditModule, EventsModule, FilesModule, OrganizationsModule, RbacModule],
  controllers: [SessionController, DashboardController, ArticlesController, PagesController, TaxonomyController, MediaController, TeamController, PublicController],
  providers: [
    AccessService,
    TaxonomyService,
    ArticlesRepository,
    ArticlesService,
    PagesRepository,
    PagesService,
    MediaService,
    DashboardService,
    PublishingScheduler,
    SchedulerRunner,
    SessionService,
    PostgresRateLimitStore,
    { provide: RATE_LIMIT_STORE, useExisting: PostgresRateLimitStore },
    RateLimiter,
    TeamService,
    PublicRepository,
    PublicService,
  ],
  exports: [ArticlesService, PagesService, TaxonomyService, MediaService, PublishingScheduler, SessionService, RateLimiter],
})
export class MfmModule {}
