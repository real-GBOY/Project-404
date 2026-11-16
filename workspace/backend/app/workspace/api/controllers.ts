import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodBody } from "@core/http/zod.pipe.js";
import { PeopleService } from "../clients/people.service.js";
import { InvitationsService } from "../clients/invitations.service.js";
import { ProjectsService } from "../projects/projects.service.js";
import { OverviewService } from "../projects/overview.service.js";
import { currentOrg } from "../shared/support.js";
import {
  acceptInvitationSchema,
  assignSchema,
  createCompanySchema,
  createMilestoneSchema,
  createProjectSchema,
  invitePersonSchema,
  inviteStaffSchema,
  postUpdateSchema,
  setActiveSchema,
  updateCompanySchema,
  updateMilestoneSchema,
  updateProjectSchema,
  updateStaffSchema,
  type CreateCompanyBody,
  type CreateProjectBody,
  type InvitePersonBody,
  type InviteStaffBody,
  type PostUpdateBody,
  type UpdateCompanyBody,
  type UpdateProjectBody,
  type UpdateStaffBody,
} from "../validation/schemas.js";

/*
 * The Workspace HTTP API. Every endpoint states its permission (Core RBAC); row-level security then scopes the
 * rows: admins reach every company, team members their assigned projects, clients their own company.
 */

@ApiTags("workspace")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard)
@Controller("workspace/context")
export class ContextController {
  constructor(private readonly overview: OverviewService) {}

  /** Who is looking: admin, team member or client, and in which organization. */
  @Get()
  get(@CurrentUser() u: Principal) {
    return this.overview.context(u);
  }
}

@ApiTags("workspace · admin")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/overview")
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get() @RequirePermission("read", "company")
  get() {
    return this.overview.adminOverview();
  }
}

@ApiTags("workspace · admin")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/companies")
export class CompaniesController {
  constructor(private readonly people: PeopleService) {}

  @Get() @RequirePermission("read", "company")
  list() {
    return this.people.listCompanies();
  }

  @Get(":id") @RequirePermission("read", "company")
  get(@Param("id") id: string) {
    return this.people.companyDetail(id);
  }

  @Post() @HttpCode(201) @RequirePermission("manage", "company")
  create(@Body(ZodBody(createCompanySchema)) b: CreateCompanyBody, @CurrentUser() u: Principal) {
    return this.people.createCompany(b, u.userId);
  }

  @Patch(":id") @RequirePermission("manage", "company")
  update(@Param("id") id: string, @Body(ZodBody(updateCompanySchema)) b: UpdateCompanyBody, @CurrentUser() u: Principal) {
    return this.people.updateCompany(id, b, u.userId);
  }

  /** Create a client user for the company; the response carries their one-time invitation token. */
  @Post(":id/users") @HttpCode(201) @RequirePermission("manage", "company")
  invite(@Param("id") id: string, @Body(ZodBody(invitePersonSchema)) b: InvitePersonBody, @CurrentUser() u: Principal) {
    return this.people.inviteCompanyUser(id, b, u.userId);
  }

  @Post(":id/users/:userId/invite") @HttpCode(201) @RequirePermission("manage", "company")
  async reinvite(@Param("id") id: string, @Param("userId") userId: string, @CurrentUser() u: Principal) {
    const { company } = await this.people.companyUser(id, userId);
    return this.people.resendInvite(company.client_organization_id, userId, u.userId);
  }

  @Patch(":id/users/:userId") @RequirePermission("manage", "company")
  async setActive(@Param("id") id: string, @Param("userId") userId: string, @Body(ZodBody(setActiveSchema)) b: { active: boolean }, @CurrentUser() u: Principal) {
    await this.people.companyUser(id, userId);
    await this.people.setActive(userId, b.active, u.userId);
    return { userId, active: b.active };
  }

  @Delete(":id/users/:userId") @HttpCode(204) @RequirePermission("manage", "company")
  async remove(@Param("id") id: string, @Param("userId") userId: string, @CurrentUser() u: Principal) {
    await this.people.removeCompanyUser(id, userId, u.userId);
  }
}

@ApiTags("workspace · admin")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/team")
export class TeamController {
  constructor(private readonly people: PeopleService) {}

  @Get() @RequirePermission("read", "team")
  list() {
    return this.people.listTeam();
  }

  @Post() @HttpCode(201) @RequirePermission("manage", "team")
  invite(@Body(ZodBody(inviteStaffSchema)) b: InviteStaffBody, @CurrentUser() u: Principal) {
    return this.people.inviteTeamMember(b, u.userId);
  }

  @Patch(":userId") @RequirePermission("manage", "team")
  async update(@Param("userId") userId: string, @Body(ZodBody(updateStaffSchema)) b: UpdateStaffBody, @CurrentUser() u: Principal) {
    if (b.role) await this.people.setTeamRole(userId, b.role, u.userId);
    if (b.active !== undefined) await this.people.setActive(userId, b.active, u.userId);
    return { userId, ...b };
  }

  @Post(":userId/invite") @HttpCode(201) @RequirePermission("manage", "team")
  reinvite(@Param("userId") userId: string, @CurrentUser() u: Principal) {
    return this.people.resendInvite(currentOrg(), userId, u.userId);
  }
}

@ApiTags("workspace · projects")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/projects")
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get() @RequirePermission("read", "project")
  list() {
    return this.projects.list();
  }

  @Get(":id") @RequirePermission("read", "project")
  get(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.projects.get(id, u);
  }

  @Post() @HttpCode(201) @RequirePermission("create", "project")
  create(@Body(ZodBody(createProjectSchema)) b: CreateProjectBody, @CurrentUser() u: Principal) {
    return this.projects.create(b, u.userId);
  }

  @Patch(":id") @RequirePermission("update", "project")
  update(@Param("id") id: string, @Body(ZodBody(updateProjectSchema)) b: UpdateProjectBody, @CurrentUser() u: Principal) {
    return this.projects.update(id, b, u.userId);
  }

  @Post(":id/team") @HttpCode(201) @RequirePermission("manage_team", "project")
  assign(@Param("id") id: string, @Body(ZodBody(assignSchema)) b: { userId: string; responsibility: string }, @CurrentUser() u: Principal) {
    return this.projects.assign(id, b.userId, b.responsibility, u.userId);
  }

  @Delete(":id/team/:userId") @HttpCode(204) @RequirePermission("manage_team", "project")
  async unassign(@Param("id") id: string, @Param("userId") userId: string, @CurrentUser() u: Principal) {
    await this.projects.unassign(id, userId, u.userId);
  }

  @Post(":id/milestones") @HttpCode(201) @RequirePermission("update", "project")
  addMilestone(@Param("id") id: string, @Body(ZodBody(createMilestoneSchema)) b: { title: string; dueOn: string }, @CurrentUser() u: Principal) {
    return this.projects.addMilestone(id, b, u.userId);
  }

  @Patch("milestones/:milestoneId") @RequirePermission("update", "project")
  updateMilestone(@Param("milestoneId") id: string, @Body(ZodBody(updateMilestoneSchema)) b: { title?: string; dueOn?: string; done?: boolean }, @CurrentUser() u: Principal) {
    return this.projects.updateMilestone(id, b, u.userId);
  }

  @Delete("milestones/:milestoneId") @HttpCode(204) @RequirePermission("update", "project")
  async removeMilestone(@Param("milestoneId") id: string, @CurrentUser() u: Principal) {
    await this.projects.removeMilestone(id, u.userId);
  }

  @Post(":id/updates") @HttpCode(201) @RequirePermission("create", "update")
  postUpdate(@Param("id") id: string, @Body(ZodBody(postUpdateSchema)) b: PostUpdateBody, @CurrentUser() u: Principal) {
    return this.projects.postUpdate(id, b, u);
  }
}

/** Public: opening an invitation link and choosing a password. No sign-in; the token is the credential. */
@ApiTags("workspace · invitations")
@Controller("workspace/invitations")
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get(":token")
  describe(@Param("token") token: string) {
    return this.invitations.describe(token);
  }

  @Post(":token/accept") @HttpCode(200)
  accept(@Param("token") token: string, @Body(ZodBody(acceptInvitationSchema)) b: { password: string }) {
    return this.invitations.accept(token, b.password);
  }
}
