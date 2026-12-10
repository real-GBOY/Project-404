import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { NotFound } from "@core/kernel/errors.js";
import { PagesService, type PageAction } from "../application/pages-service.js";
import {
  createPageSchema,
  pageTransitionSchema,
  sectionsSchema,
  updatePageSchema,
  type CreatePageBody,
  type PageTransitionBody,
  type SectionsBody,
  type UpdatePageBody,
} from "../validation/pages.schema.js";

@ApiTags("mfm · pages")
@ApiBearerAuth("access-token")
@Controller("mfm/pages")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class PagesController {
  constructor(private readonly service: PagesService) {}

  @Get()
  @RequirePermission("read", "mfm_page")
  list() {
    return this.service.list();
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("create", "mfm_page")
  create(@Body(ZodBody(createPageSchema)) body: CreatePageBody, @CurrentUser() user: Principal) {
    return this.service.create(body, user.userId);
  }

  @Get(":id")
  @RequirePermission("read", "mfm_page")
  get(@Param("id") id: string, @CurrentUser() user: Principal) {
    return this.service.get(id, user.userId);
  }

  @Patch(":id")
  @RequirePermission("update", "mfm_page")
  update(@Param("id") id: string, @Body(ZodBody(updatePageSchema)) body: UpdatePageBody, @CurrentUser() user: Principal) {
    return this.service.update(id, body, user.userId);
  }

  @Put(":id/sections")
  @RequirePermission("update", "mfm_page")
  sections(@Param("id") id: string, @Body(ZodBody(sectionsSchema)) body: SectionsBody, @CurrentUser() user: Principal) {
    return this.service.putSections(id, body, user.userId);
  }

  @Get(":id/revisions")
  @RequirePermission("read", "mfm_page")
  revisions(@Param("id") id: string) {
    return this.service.listRevisions(id);
  }

  @Get(":id/revisions/:number")
  @RequirePermission("read", "mfm_page")
  revision(@Param("id") id: string, @Param("number", ParseIntPipe) number: number) {
    return this.service.getRevision(id, number);
  }

  @Post(":id/revisions/:number/restore")
  @RequirePermission("update", "mfm_page")
  restore(@Param("id") id: string, @Param("number", ParseIntPipe) number: number, @CurrentUser() user: Principal) {
    return this.service.restoreRevision(id, number, user.userId);
  }

  @Post(":id/:action")
  @RequirePermission("publish", "mfm_page")
  act(@Param("id") id: string, @Param("action") action: string, @Body(ZodBody(pageTransitionSchema)) body: PageTransitionBody, @CurrentUser() user: Principal) {
    const allowed: PageAction[] = ["publish", "schedule", "unschedule", "unpublish", "archive", "restore"];
    if (!allowed.includes(action as PageAction)) throw NotFound("mfm.page.unknown_action", "Unknown page action.");
    return this.service.transition(id, action as PageAction, body, user.userId);
  }
}
