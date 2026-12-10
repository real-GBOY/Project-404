import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import { ValidationError } from "@core/kernel/errors.js";
import { TasksService, type TaskStatus } from "../tasks/tasks.service.js";
import { FilesService, type FileVisibility } from "../files/files.service.js";
import { DeliverablesService } from "../files/deliverables.service.js";
import { RequestsService } from "../requests/requests.service.js";
import {
  addVersionSchema,
  commentSchema,
  convertRequestSchema,
  createDeliverableSchema,
  createRequestSchema,
  createTaskSchema,
  feedbackSchema,
  fileQuerySchema,
  updateFileSchema,
  type UpdateFileBody,
  projectQuerySchema,
  requestQuerySchema,
  reviewRequestSchema,
  reviewTaskSchema,
  submitTaskSchema,
  taskQuerySchema,
  taskStatusSchema,
  updateTaskSchema,
  type ConvertRequestBody,
  type CreateRequestBody,
  type CreateTaskBody,
  type UpdateTaskBody,
} from "../validation/schemas.js";

/*
 * Tasks, files, deliverables and client requests. Each endpoint states its permission; row-level security scopes the
 * rows (admins: all; managers: their projects; team members: their projects' files and their own tasks; clients:
 * their company's client-shared files, published deliverables and requests); the services check who may make which
 * move (only the assignee submits; only a project's manager or an admin reviews and publishes).
 */

// ── Tasks ───────────────────────────────────────────────────────────────────

@ApiTags("workspace · tasks")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace")
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get("tasks") @RequirePermission("read", "task")
  list(@Query(ZodQuery(taskQuerySchema)) q: { projectId?: string; mine?: string; status?: TaskStatus }, @CurrentUser() u: Principal) {
    return this.tasks.list({ projectId: q.projectId, mine: !!q.mine, status: q.status }, u);
  }

  @Get("tasks/:id") @RequirePermission("read", "task")
  get(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.tasks.get(id, u);
  }

  @Post("projects/:id/tasks") @HttpCode(201) @RequirePermission("create", "task")
  create(@Param("id") projectId: string, @Body(ZodBody(createTaskSchema)) b: CreateTaskBody, @CurrentUser() u: Principal) {
    return this.tasks.create(projectId, b, u);
  }

  @Patch("tasks/:id") @RequirePermission("review", "task")
  update(@Param("id") id: string, @Body(ZodBody(updateTaskSchema)) b: UpdateTaskBody, @CurrentUser() u: Principal) {
    return this.tasks.update(id, b, u);
  }

  @Delete("tasks/:id") @HttpCode(204) @RequirePermission("review", "task")
  async remove(@Param("id") id: string, @CurrentUser() u: Principal) {
    await this.tasks.remove(id, u);
  }

  @Post("tasks/:id/status") @HttpCode(200) @RequirePermission("update", "task")
  status(@Param("id") id: string, @Body(ZodBody(taskStatusSchema)) b: { status: TaskStatus }, @CurrentUser() u: Principal) {
    return this.tasks.setStatus(id, b.status, u);
  }

  @Post("tasks/:id/submit") @HttpCode(200) @RequirePermission("update", "task")
  submit(@Param("id") id: string, @Body(ZodBody(submitTaskSchema)) b: { note: string }, @CurrentUser() u: Principal) {
    return this.tasks.submit(id, b.note, u);
  }

  @Post("tasks/:id/review") @HttpCode(200) @RequirePermission("review", "task")
  review(@Param("id") id: string, @Body(ZodBody(reviewTaskSchema)) b: { decision: "approve" | "revise"; note: string }, @CurrentUser() u: Principal) {
    return this.tasks.review(id, b.decision, b.note, u);
  }

  @Post("tasks/:id/comments") @HttpCode(201) @RequirePermission("update", "task")
  comment(@Param("id") id: string, @Body(ZodBody(commentSchema)) b: { body: string }, @CurrentUser() u: Principal) {
    return this.tasks.comment(id, b.body, u);
  }
}

// ── Files ───────────────────────────────────────────────────────────────────

@ApiTags("workspace · files")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace")
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Get("files") @RequirePermission("read", "project_file")
  list(@Query(ZodQuery(fileQuerySchema)) q: { projectId?: string; visibility?: FileVisibility }, @CurrentUser() u: Principal) {
    return this.files.list(q, u);
  }

  /**
   * Upload one file to a project as multipart/form-data: the file part, plus optional fields `visibility`
   * (internal | client), `taskId` and `description`. Fields must come before the file part.
   */
  @Post("projects/:id/files") @HttpCode(201) @RequirePermission("upload", "project_file")
  async upload(@Param("id") projectId: string, @Req() req: FastifyRequest, @CurrentUser() u: Principal) {
    const part = await req.file();
    if (!part) throw ValidationError("workspace.no_file", "Send the file as multipart/form-data.");
    const field = (name: string): string | undefined => {
      const f = part.fields[name] as { value?: unknown } | undefined;
      return f && typeof f.value === "string" && f.value.trim() ? f.value.trim() : undefined;
    };
    const visibility = field("visibility");
    if (visibility && visibility !== "internal" && visibility !== "client") throw ValidationError("workspace.bad_visibility", "Visibility is internal or client.");
    const description = field("description");
    if (description && description.length > 2000) throw ValidationError("workspace.description_long", "Keep the description under 2000 characters.");
    const content = await part.toBuffer();
    return this.files.upload(projectId, { content, filename: part.filename, mimetype: part.mimetype }, { visibility: visibility as "internal" | "client" | undefined, taskId: field("taskId"), milestoneId: field("milestoneId"), description }, u);
  }

  /** Download a file the caller may see (streams through the API; never a public link). */
  @Get("files/:id/download") @RequirePermission("read", "project_file")
  async download(@Param("id") id: string, @Res() reply: FastifyReply) {
    const f = await this.files.download(id);
    const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    void reply
      .header("content-type", f.contentType || "application/octet-stream")
      .header("content-disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .send(f.content);
  }

  /** Edit a file (name, description, who sees it, milestone or task). Who may change what is decided in the service. */
  @Patch("files/:id") @RequirePermission("upload", "project_file")
  update(@Param("id") id: string, @Body(ZodBody(updateFileSchema)) b: UpdateFileBody, @CurrentUser() u: Principal) {
    return this.files.update(id, b, u);
  }

  @Delete("files/:id") @HttpCode(204) @RequirePermission("upload", "project_file")
  async remove(@Param("id") id: string, @CurrentUser() u: Principal) {
    await this.files.remove(id, u);
  }
}

// ── Deliverables ────────────────────────────────────────────────────────────

@ApiTags("workspace · deliverables")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace")
export class DeliverablesController {
  constructor(private readonly deliverables: DeliverablesService) {}

  @Get("deliverables") @RequirePermission("read", "deliverable")
  list(@Query(ZodQuery(projectQuerySchema)) q: { projectId?: string }) {
    return this.deliverables.list(q);
  }

  @Get("deliverables/:id") @RequirePermission("read", "deliverable")
  get(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.deliverables.get(id, u);
  }

  @Post("projects/:id/deliverables") @HttpCode(201) @RequirePermission("manage", "deliverable")
  create(@Param("id") projectId: string, @Body(ZodBody(createDeliverableSchema)) b: { title: string; description?: string }, @CurrentUser() u: Principal) {
    return this.deliverables.create(projectId, b, u);
  }

  @Post("deliverables/:id/versions") @HttpCode(201) @RequirePermission("manage", "deliverable")
  addVersion(@Param("id") id: string, @Body(ZodBody(addVersionSchema)) b: { fileId?: string; linkUrl?: string; note?: string }, @CurrentUser() u: Principal) {
    return this.deliverables.addVersion(id, b, u);
  }

  @Post("deliverables/:id/publish") @HttpCode(200) @RequirePermission("publish", "deliverable")
  publish(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.deliverables.publish(id, u);
  }

  @Post("deliverables/:id/feedback") @HttpCode(201) @RequirePermission("feedback", "deliverable")
  feedback(@Param("id") id: string, @Body(ZodBody(feedbackSchema)) b: { decision: "comment" | "approved" | "changes_requested"; body?: string }, @CurrentUser() u: Principal) {
    return this.deliverables.feedback(id, b, u);
  }
}

// ── Client requests ─────────────────────────────────────────────────────────

@ApiTags("workspace · requests")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/requests")
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly files: FilesService,
  ) {}

  /** Attach a file to a request: the client who sent it, or the project's manager or an admin. */
  @Post(":id/files") @HttpCode(201) @RequirePermission("read", "request")
  async attach(@Param("id") id: string, @Req() req: FastifyRequest, @CurrentUser() u: Principal) {
    const part = await req.file();
    if (!part) throw ValidationError("workspace.no_file", "Send the file as multipart/form-data.");
    const content = await part.toBuffer();
    return this.files.attachToRequest(id, { content, filename: part.filename, mimetype: part.mimetype }, u);
  }

  @Get() @RequirePermission("read", "request")
  list(@Query(ZodQuery(requestQuerySchema)) q: { projectId?: string; status?: string }) {
    return this.requests.list(q);
  }

  @Post() @HttpCode(201) @RequirePermission("create", "request")
  create(@Body(ZodBody(createRequestSchema)) b: CreateRequestBody, @CurrentUser() u: Principal) {
    return this.requests.create(b, u);
  }

  @Post(":id/review") @HttpCode(200) @RequirePermission("review", "request")
  review(@Param("id") id: string, @Body(ZodBody(reviewRequestSchema)) b: { status: "under_review" | "approved" | "rejected"; note?: string }, @CurrentUser() u: Principal) {
    return this.requests.review(id, b, u);
  }

  @Post(":id/convert") @HttpCode(201) @RequirePermission("review", "request")
  convert(@Param("id") id: string, @Body(ZodBody(convertRequestSchema)) b: ConvertRequestBody, @CurrentUser() u: Principal) {
    return this.requests.convert(id, b, u);
  }
}
