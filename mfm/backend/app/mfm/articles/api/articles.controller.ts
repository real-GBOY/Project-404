import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { ArticlesService } from "../application/articles-service.js";
import type { ArticleAction } from "../domain/workflow.js";
import {
  createArticleSchema,
  listArticlesQuery,
  transitionSchema,
  updateArticleSchema,
  type CreateArticleBody,
  type ListArticlesQuery,
  type TransitionBody,
  type UpdateArticleBody,
} from "../validation/articles.schema.js";

/**
 * Articles. The route guard checks the coarse permission; the use case re-checks the specific
 * workflow permission, the article's state and ownership, so no route can bypass the workflow.
 */
@ApiTags("mfm · articles")
@ApiBearerAuth("access-token")
@Controller("mfm/articles")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class ArticlesController {
  constructor(private readonly service: ArticlesService) {}

  @Get()
  @RequirePermission("read", "mfm_article")
  list(@Query(ZodQuery(listArticlesQuery)) q: ListArticlesQuery, @CurrentUser() user: Principal) {
    return this.service.list(q, user.userId);
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("create", "mfm_article")
  create(@Body(ZodBody(createArticleSchema)) body: CreateArticleBody, @CurrentUser() user: Principal) {
    return this.service.create(body, user.userId);
  }

  @Get(":id")
  @RequirePermission("read", "mfm_article")
  get(@Param("id") id: string, @CurrentUser() user: Principal) {
    return this.service.get(id, user.userId);
  }

  @Patch(":id")
  @RequirePermission("update", "mfm_article")
  update(@Param("id") id: string, @Body(ZodBody(updateArticleSchema)) body: UpdateArticleBody, @CurrentUser() user: Principal) {
    return this.service.update(id, body, user.userId);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("delete", "mfm_article")
  async remove(@Param("id") id: string, @CurrentUser() user: Principal) {
    await this.service.remove(id, user.userId);
  }

  @Get(":id/revisions")
  @RequirePermission("read", "mfm_article")
  revisions(@Param("id") id: string) {
    return this.service.listRevisions(id);
  }

  @Get(":id/revisions/:number")
  @RequirePermission("read", "mfm_article")
  revision(@Param("id") id: string, @Param("number", ParseIntPipe) number: number) {
    return this.service.getRevision(id, number);
  }

  @Post(":id/revisions/:number/restore")
  @RequirePermission("update", "mfm_article")
  restore(@Param("id") id: string, @Param("number", ParseIntPipe) number: number, @CurrentUser() user: Principal) {
    return this.service.restoreRevision(id, number, user.userId);
  }

  // Workflow. Each route needs only "read" at the guard; the use case enforces the action's own
  // permission (submit / review / schedule / publish / delete) together with the state rules.
  @Post(":id/submit")
  @RequirePermission("read", "mfm_article")
  submit(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "submit", b, u);
  }

  @Post(":id/request-changes")
  @RequirePermission("read", "mfm_article")
  requestChanges(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "request_changes", b, u);
  }

  @Post(":id/approve")
  @RequirePermission("read", "mfm_article")
  approve(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "approve", b, u);
  }

  @Post(":id/schedule")
  @RequirePermission("read", "mfm_article")
  schedule(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "schedule", b, u);
  }

  @Post(":id/unschedule")
  @RequirePermission("read", "mfm_article")
  unschedule(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "unschedule", b, u);
  }

  @Post(":id/publish")
  @RequirePermission("read", "mfm_article")
  publish(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "publish", b, u);
  }

  @Post(":id/unpublish")
  @RequirePermission("read", "mfm_article")
  unpublish(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "unpublish", b, u);
  }

  @Post(":id/archive")
  @RequirePermission("read", "mfm_article")
  archive(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "archive", b, u);
  }

  @Post(":id/restore")
  @RequirePermission("read", "mfm_article")
  unarchive(@Param("id") id: string, @Body(ZodBody(transitionSchema)) b: TransitionBody, @CurrentUser() u: Principal) {
    return this.act(id, "restore", b, u);
  }

  private act(id: string, action: ArticleAction, body: TransitionBody, user: Principal) {
    return this.service.transition(id, action, body, user.userId);
  }
}
