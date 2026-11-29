import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { MediaService } from "../application/media-service.js";
import {
  beginUploadSchema,
  listMediaQuery,
  registerMediaSchema,
  updateMediaSchema,
  type BeginUploadBody,
  type ListMediaQuery,
  type RegisterMediaBody,
  type UpdateMediaBody,
} from "../validation/media.schema.js";

@ApiTags("mfm · media")
@ApiBearerAuth("access-token")
@Controller("mfm/media")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class MediaController {
  constructor(private readonly service: MediaService) {}

  @Get()
  @RequirePermission("read", "mfm_media")
  list(@Query(ZodQuery(listMediaQuery)) q: ListMediaQuery) {
    return this.service.list(q);
  }

  /** Step 1 of an upload: returns a short-lived direct-to-storage PUT target. */
  @Post("uploads")
  @HttpCode(201)
  @RequirePermission("upload", "mfm_media")
  begin(@Body(ZodBody(beginUploadSchema)) body: BeginUploadBody, @CurrentUser() user: Principal) {
    return this.service.beginUpload(body, user.userId);
  }

  /** Step 2: confirm the uploaded file and add it to the library with its metadata. */
  @Post()
  @HttpCode(201)
  @RequirePermission("upload", "mfm_media")
  register(@Body(ZodBody(registerMediaSchema)) body: RegisterMediaBody, @CurrentUser() user: Principal) {
    return this.service.register(body, user.userId);
  }

  @Get(":id")
  @RequirePermission("read", "mfm_media")
  get(@Param("id") id: string) {
    return this.service.get(id);
  }

  @Get(":id/usages")
  @RequirePermission("read", "mfm_media")
  usages(@Param("id") id: string) {
    return this.service.usages(id);
  }

  @Get(":id/url")
  @RequirePermission("read", "mfm_media")
  url(@Param("id") id: string) {
    return this.service.url(id);
  }

  @Patch(":id")
  @RequirePermission("update", "mfm_media")
  update(@Param("id") id: string, @Body(ZodBody(updateMediaSchema)) body: UpdateMediaBody, @CurrentUser() user: Principal) {
    return this.service.update(id, body, user.userId);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("delete", "mfm_media")
  async remove(@Param("id") id: string, @CurrentUser() user: Principal) {
    await this.service.remove(id, user.userId);
  }
}
