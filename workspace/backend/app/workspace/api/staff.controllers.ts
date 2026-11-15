import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import { ClientsService } from "../clients/clients.service.js";
import { DirectoryService } from "../projects/directory.service.js";
import { NotesService } from "../notes/notes.service.js";
import {
  addClientMemberSchema,
  addStaffSchema,
  createClientSchema,
  createNoteSchema,
  editNoteSchema,
  listNotesQuery,
  updateClientSchema,
  type AddClientMemberBody,
  type AddStaffBody,
  type CreateClientBody,
  type CreateNoteBody,
  type UpdateClientBody,
} from "../validation/schemas.js";

/** Who am I looking at: the internal organization or a client's? Open to any signed-in member. */
@ApiTags("workspace")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard)
@Controller("workspace/context")
export class ContextController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  get(@CurrentUser() u: Principal) {
    return this.clients.context(u.userId);
  }
}

/** The people in the current organization, for assigning a project team. */
@ApiTags("workspace · projects")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/members")
export class MembersController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  @RequirePermission("manage_team", "project")
  list() {
    return this.clients.organizationMembers();
  }
}

/** AURIC staff accounts. Only people who can manage the internal organization's members may add staff. */
@ApiTags("workspace · internal")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/staff")
export class StaffController {
  constructor(private readonly clients: ClientsService) {}

  @Post()
  @HttpCode(201)
  @RequirePermission("manage_members", "organization")
  add(@Body(ZodBody(addStaffSchema)) body: AddStaffBody, @CurrentUser() u: Principal) {
    return this.clients.addStaff(body, u.userId);
  }
}

/** AURIC-only endpoints. They act in the internal AURIC organization (the caller's active tenant). */
@ApiTags("workspace · internal")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/clients")
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  @RequirePermission("read", "client")
  list(@CurrentUser() u: Principal) {
    return this.clients.list(u);
  }

  @Get(":id")
  @RequirePermission("read", "client")
  get(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.clients.getVisible(id, u);
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("create", "client")
  create(@Body(ZodBody(createClientSchema)) body: CreateClientBody, @CurrentUser() u: Principal) {
    return this.clients.create(body, u.userId);
  }

  @Patch(":id")
  @RequirePermission("update", "client")
  update(@Param("id") id: string, @Body(ZodBody(updateClientSchema)) body: UpdateClientBody, @CurrentUser() u: Principal) {
    return this.clients.update(id, body, u.userId);
  }

  @Get(":id/members")
  @RequirePermission("read", "client")
  members(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.clients.listMembers(id, u);
  }

  @Post(":id/members")
  @HttpCode(201)
  @RequirePermission("update", "client")
  addMember(@Param("id") id: string, @Body(ZodBody(addClientMemberSchema)) body: AddClientMemberBody, @CurrentUser() u: Principal) {
    return this.clients.addMember(id, body, u.userId);
  }

  @Delete(":id/members/:userId")
  @HttpCode(204)
  @RequirePermission("update", "client")
  async removeMember(@Param("id") id: string, @Param("userId") userId: string, @CurrentUser() u: Principal) {
    await this.clients.removeMember(id, userId, u.userId);
  }
}

@ApiTags("workspace · internal")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/directory")
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @Get()
  @RequirePermission("read", "directory")
  list(@CurrentUser() u: Principal) {
    return this.directory.list(u);
  }
}

@ApiTags("workspace · internal")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/internal-notes")
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  @Get()
  @RequirePermission("read", "internal_note")
  list(@Query(ZodQuery(listNotesQuery)) q: { clientOrganizationId?: string; subjectType?: string; subjectId?: string }, @CurrentUser() u: Principal) {
    return this.notes.list(q, u);
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("create", "internal_note")
  create(@Body(ZodBody(createNoteSchema)) body: CreateNoteBody, @CurrentUser() u: Principal) {
    return this.notes.create(body, u);
  }

  @Patch(":id")
  @RequirePermission("update", "internal_note")
  edit(@Param("id") id: string, @Body(ZodBody(editNoteSchema)) body: { body?: string; pinned?: boolean }, @CurrentUser() u: Principal) {
    return this.notes.edit(id, body, u);
  }
}
