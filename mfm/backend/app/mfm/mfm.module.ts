import { Module } from "@nestjs/common";
import { AuditModule, EventsModule, FilesModule } from "@core/index.js";
import { AccessService } from "./shared/access.js";
import { TaxonomyController } from "./taxonomy/api/taxonomy.controller.js";
import { TaxonomyService } from "./taxonomy/application/taxonomy-service.js";
import { ArticlesController } from "./articles/api/articles.controller.js";
import { ArticlesService } from "./articles/application/articles-service.js";
import { ArticlesRepository } from "./articles/infrastructure/articles-repository.js";

/** The MFM Workspace domain: CMS content, editorial workflow, media and SEO. */
@Module({
  imports: [AuditModule, EventsModule, FilesModule],
  controllers: [TaxonomyController, ArticlesController],
  providers: [AccessService, TaxonomyService, ArticlesRepository, ArticlesService],
  exports: [TaxonomyService, ArticlesService],
})
export class MfmModule {}
