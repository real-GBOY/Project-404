import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { changeRoleSchema, inviteSchema, TeamService, type InviteBody } from "./team-service.js";

@ApiTags("mfm · team")
@ApiBearerAuth("access-token")
@Controller("mfm/team")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class TeamController {
  constructor(private readonly service: TeamService) {}

  @Get()
  @RequirePermission("read", "organization")
  list() {
    return this.service.list();
  }

  /** Display names of everyone in the workspace, for bylines and activity (any workspace member). */
  @Get("people")
  @RequirePermission("read", "mfm_dashboard")
  people() {
    return this.service.people();
  }

  @Get("roles")
  @RequirePermission("read", "mfm_dashboard")
  roles() {
    return this.service.roles();
  }

  @Post("invite")
  @HttpCode(201)
  @RequirePermission("manage_members", "organization")
  invite(@Body(ZodBody(inviteSchema)) body: InviteBody, @CurrentUser() user: Principal) {
    return this.service.invite(body, user.userId);
  }

  @Put(":userId/role")
  @RequirePermission("assign", "role")
  changeRole(@Param("userId") userId: string, @Body(ZodBody(changeRoleSchema)) body: { roleKey: string }, @CurrentUser() user: Principal) {
    return this.service.changeRole(userId, body.roleKey, user.userId);
  }

  @Delete(":userId")
  @HttpCode(204)
  @RequirePermission("manage_members", "organization")
  async remove(@Param("userId") userId: string, @CurrentUser() user: Principal) {
    await this.service.remove(userId, user.userId);
  }
}
