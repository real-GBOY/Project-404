import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import { ProjectConversationService } from "../projects/project-conversation.service.js";
import { ProjectsService } from "../projects/projects.service.js";
import { SunService } from "../projects/sun.service.js";
import { RequestsService } from "../requests/requests.service.js";
import { DeliverablesService } from "../deliverables/deliverables.service.js";
import { UpdatesService } from "../updates/updates.service.js";
import {
  addTeamMemberSchema,
  addVersionSchema,
  assignRequestSchema,
  createDeliverableSchema,
  createMilestoneSchema,
  createPhaseSchema,
  createProjectSchema,
  createRequestSchema,
  createTaskSchema,
  createUpdateSchema,
  decideDeliverableSchema,
  decideRequestSchema,
  editUpdateSchema,
  listByProjectQuery,
  listDeliverablesQuery,
  listRequestsQuery,
  requestStatusSchema,
  triageRequestSchema,
  updateMilestoneSchema,
  updatePhaseSchema,
  updateProjectSchema,
  updateTaskSchema,
  type AddVersionBody,
  type CreateDeliverableBody,
  type CreateMilestoneBody,
  type CreatePhaseBody,
  type CreateProjectBody,
  type CreateRequestBody,
  type CreateTaskBody,
  type UpdateMilestoneBody,
  type UpdatePhaseBody,
  type UpdateProjectBody,
  type UpdateTaskBody,
} from "../validation/schemas.js";

const guards = [JwtAuthGuard, PermissionGuard];

/**
 * Client-scoped endpoints: they act in the caller's active organization, which is the client's own for a
 * client user and the chosen client for AURIC staff. Row-level security and `@RequirePermission` both apply.
 */
@ApiTags("workspace · projects")
@ApiBearerAuth("access-token")
@UseGuards(...guards)
@Controller("workspace/projects")
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly conversations: ProjectConversationService,
    private readonly sun: SunService,
  ) {}

  @Get() @RequirePermission("read", "project")
  list() {
    return this.projects.list();
  }

  @Get(":id") @RequirePermission("read", "project")
  get(@Param("id") id: string) {
    return this.projects.get(id);
  }

  /** The project's sun: core, twelve rays, mission log. */
  @Get(":id/sun") @RequirePermission("read", "project")
  projectSun(@Param("id") id: string) {
    return this.sun.forProject(id);
  }

  @Get(":id/activity") @RequirePermission("read", "activity")
  activity(@Param("id") id: string) {
    return this.projects.activity(id);
  }

  /** The project's message thread (Core messaging), created on first use and kept in step with the team. */
  @Post(":id/conversation") @HttpCode(200) @RequirePermission("read", "project")
  conversation(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.conversations.ensure(id, u.userId);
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
  addMember(@Param("id") id: string, @Body(ZodBody(addTeamMemberSchema)) b: { userId: string; memberRole: string }, @CurrentUser() u: Principal) {
    return this.projects.addTeamMember(id, b.userId, b.memberRole, u.userId);
  }

  @Delete(":id/team/:userId") @HttpCode(204) @RequirePermission("manage_team", "project")
  async removeMember(@Param("id") id: string, @Param("userId") userId: string, @CurrentUser() u: Principal) {
    await this.projects.removeTeamMember(id, userId, u.userId);
  }

  @Post(":id/phases") @HttpCode(201) @RequirePermission("manage", "milestone")
  createPhase(@Param("id") id: string, @Body(ZodBody(createPhaseSchema)) b: CreatePhaseBody, @CurrentUser() u: Principal) {
    return this.projects.createPhase(id, b, u.userId);
  }

  @Patch("phases/:phaseId") @RequirePermission("manage", "milestone")
  updatePhase(@Param("phaseId") id: string, @Body(ZodBody(updatePhaseSchema)) b: UpdatePhaseBody, @CurrentUser() u: Principal) {
    return this.projects.updatePhase(id, b, u.userId);
  }

  @Post(":id/milestones") @HttpCode(201) @RequirePermission("manage", "milestone")
  createMilestone(@Param("id") id: string, @Body(ZodBody(createMilestoneSchema)) b: CreateMilestoneBody, @CurrentUser() u: Principal) {
    return this.projects.createMilestone(id, b, u.userId);
  }

  @Patch("milestones/:milestoneId") @RequirePermission("manage", "milestone")
  updateMilestone(@Param("milestoneId") id: string, @Body(ZodBody(updateMilestoneSchema)) b: UpdateMilestoneBody, @CurrentUser() u: Principal) {
    return this.projects.updateMilestone(id, b, u.userId);
  }

  @Post(":id/tasks") @HttpCode(201) @RequirePermission("create", "task")
  createTask(@Param("id") id: string, @Body(ZodBody(createTaskSchema)) b: CreateTaskBody, @CurrentUser() u: Principal) {
    return this.projects.createTask(id, b, u.userId);
  }

  @Patch("tasks/:taskId") @RequirePermission("update", "task")
  updateTask(@Param("taskId") id: string, @Body(ZodBody(updateTaskSchema)) b: UpdateTaskBody, @CurrentUser() u: Principal) {
    return this.projects.updateTask(id, b, u.userId);
  }
}

@ApiTags("workspace · requests")
@ApiBearerAuth("access-token")
@UseGuards(...guards)
@Controller("workspace/requests")
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get() @RequirePermission("read", "request")
  list(@Query(ZodQuery(listRequestsQuery)) q: { projectId?: string; status?: never }) {
    return this.requests.list(q);
  }

  @Get(":id") @RequirePermission("read", "request")
  get(@Param("id") id: string) {
    return this.requests.get(id);
  }

  @Post() @HttpCode(201) @RequirePermission("create", "request")
  submit(@Body(ZodBody(createRequestSchema)) b: CreateRequestBody, @CurrentUser() u: Principal) {
    return this.requests.submit(b, u.userId);
  }

  @Post(":id/cancel") @HttpCode(200) @RequirePermission("create", "request")
  cancel(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.requests.cancel(id, u.userId);
  }

  @Post(":id/triage") @HttpCode(200) @RequirePermission("review", "request")
  triage(@Param("id") id: string, @Body(ZodBody(triageRequestSchema)) b: { scopeImpact: "none" | "confirmed"; note?: string }, @CurrentUser() u: Principal) {
    return this.requests.triage(id, b.scopeImpact, b.note, u.userId);
  }

  @Post(":id/decision") @HttpCode(200) @RequirePermission("review", "request")
  decide(@Param("id") id: string, @Body(ZodBody(decideRequestSchema)) b: { decision: "approved" | "declined"; note?: string }, @CurrentUser() u: Principal) {
    return this.requests.decide(id, b.decision, b.note, u.userId);
  }

  @Post(":id/status") @HttpCode(200) @RequirePermission("update", "request")
  status(@Param("id") id: string, @Body(ZodBody(requestStatusSchema)) b: { status: "in_review" | "awaiting_client" | "in_progress" | "done"; note?: string }, @CurrentUser() u: Principal) {
    return this.requests.setStatus(id, b.status, b.note, u.userId);
  }

  @Post(":id/assign") @HttpCode(200) @RequirePermission("update", "request")
  assign(@Param("id") id: string, @Body(ZodBody(assignRequestSchema)) b: { ownerUserId: string | null }, @CurrentUser() u: Principal) {
    return this.requests.assign(id, b.ownerUserId, u.userId);
  }
}

@ApiTags("workspace · deliverables")
@ApiBearerAuth("access-token")
@UseGuards(...guards)
@Controller("workspace/deliverables")
export class DeliverablesController {
  constructor(private readonly deliverables: DeliverablesService) {}

  @Get() @RequirePermission("read", "deliverable")
  list(@Query(ZodQuery(listDeliverablesQuery)) q: { projectId?: string; status?: string }) {
    return this.deliverables.list(q);
  }

  @Get(":id") @RequirePermission("read", "deliverable")
  get(@Param("id") id: string) {
    return this.deliverables.get(id);
  }

  @Post() @HttpCode(201) @RequirePermission("create", "deliverable")
  create(@Body(ZodBody(createDeliverableSchema)) b: CreateDeliverableBody, @CurrentUser() u: Principal) {
    return this.deliverables.create(b, u.userId);
  }

  @Post(":id/versions") @HttpCode(201) @RequirePermission("update", "deliverable")
  addVersion(@Param("id") id: string, @Body(ZodBody(addVersionSchema)) b: AddVersionBody, @CurrentUser() u: Principal) {
    return this.deliverables.addVersion(id, b, u.userId);
  }

  @Post(":id/publish") @HttpCode(200) @RequirePermission("publish", "deliverable")
  publish(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.deliverables.publish(id, u.userId);
  }

  @Post(":id/decision") @HttpCode(200) @RequirePermission("approve", "deliverable")
  decide(@Param("id") id: string, @Body(ZodBody(decideDeliverableSchema)) b: { decision: "approved" | "changes_requested"; comment: string }, @CurrentUser() u: Principal) {
    return this.deliverables.decide(id, b.decision, b.comment, u.userId);
  }
}

@ApiTags("workspace · updates")
@ApiBearerAuth("access-token")
@UseGuards(...guards)
@Controller("workspace/updates")
export class UpdatesController {
  constructor(private readonly updates: UpdatesService) {}

  @Get() @RequirePermission("read", "update")
  list(@Query(ZodQuery(listByProjectQuery)) q: { projectId?: string }) {
    return this.updates.list(q.projectId);
  }

  @Post() @HttpCode(201) @RequirePermission("create", "update")
  create(@Body(ZodBody(createUpdateSchema)) b: { projectId: string; title: string; body: string }, @CurrentUser() u: Principal) {
    return this.updates.create(b, u.userId);
  }

  @Patch(":id") @RequirePermission("create", "update")
  edit(@Param("id") id: string, @Body(ZodBody(editUpdateSchema)) b: { title?: string; body?: string }, @CurrentUser() u: Principal) {
    return this.updates.edit(id, b, u.userId);
  }

  @Post(":id/publish") @HttpCode(200) @RequirePermission("publish", "update")
  publish(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.updates.publish(id, u.userId);
  }
}

/** Every sun in the current organization: the client's Sun View, and a staff member's view of one client. */
@ApiTags("workspace · projects")
@ApiBearerAuth("access-token")
@UseGuards(...guards)
@Controller("workspace/suns")
export class SunsController {
  constructor(private readonly sun: SunService) {}

  @Get() @RequirePermission("read", "project")
  list() {
    return this.sun.all();
  }
}
