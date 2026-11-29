import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { TaxonomyService } from "../application/taxonomy-service.js";
import {
  createCategorySchema,
  createTagSchema,
  updateCategorySchema,
  updateTagSchema,
  type CategoryBody,
  type CategoryPatch,
  type TagBody,
} from "../validation/taxonomy.schema.js";

@ApiTags("mfm · taxonomy")
@ApiBearerAuth("access-token")
@Controller("mfm")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class TaxonomyController {
  constructor(private readonly service: TaxonomyService) {}

  @Get("categories")
  @RequirePermission("read", "mfm_article")
  listCategories() {
    return this.service.listCategories();
  }

  @Post("categories")
  @HttpCode(201)
  @RequirePermission("manage", "mfm_taxonomy")
  createCategory(@Body(ZodBody(createCategorySchema)) body: CategoryBody, @CurrentUser() user: Principal) {
    return this.service.createCategory(body, user.userId);
  }

  @Patch("categories/:id")
  @RequirePermission("manage", "mfm_taxonomy")
  updateCategory(@Param("id") id: string, @Body(ZodBody(updateCategorySchema)) body: CategoryPatch, @CurrentUser() user: Principal) {
    return this.service.updateCategory(id, body, user.userId);
  }

  @Delete("categories/:id")
  @HttpCode(204)
  @RequirePermission("manage", "mfm_taxonomy")
  async deleteCategory(@Param("id") id: string, @CurrentUser() user: Principal) {
    await this.service.deleteCategory(id, user.userId);
  }

  @Get("tags")
  @RequirePermission("read", "mfm_article")
  listTags() {
    return this.service.listTags();
  }

  @Post("tags")
  @HttpCode(201)
  @RequirePermission("manage", "mfm_taxonomy")
  createTag(@Body(ZodBody(createTagSchema)) body: TagBody, @CurrentUser() user: Principal) {
    return this.service.createTag(body, user.userId);
  }

  @Patch("tags/:id")
  @RequirePermission("manage", "mfm_taxonomy")
  updateTag(@Param("id") id: string, @Body(ZodBody(updateTagSchema)) body: TagBody, @CurrentUser() user: Principal) {
    return this.service.updateTag(id, body, user.userId);
  }

  @Delete("tags/:id")
  @HttpCode(204)
  @RequirePermission("manage", "mfm_taxonomy")
  async deleteTag(@Param("id") id: string, @CurrentUser() user: Principal) {
    await this.service.deleteTag(id, user.userId);
  }
}
