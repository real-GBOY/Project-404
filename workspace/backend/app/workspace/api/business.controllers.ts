import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import { CalendarService } from "../calendar/calendar.service.js";
import { TimeService } from "../time/time.service.js";
import { BillingService } from "../billing/billing.service.js";
import { ApprovalsService } from "../approvals/approvals.service.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { AppError } from "@core/kernel/errors.js";
import { FilesService } from "../files/files.service.js";
import {
  changePasswordSchema,
  type ChangePasswordBody,
  approvalDecisionSchema,
  type ApprovalDecisionBody,
  billTimeSchema,
  billableTimeQuerySchema,
  createInvoiceSchema,
  invoiceItemSchema,
  invoiceQuerySchema,
  updateInvoiceItemSchema,
  updateInvoiceSchema,
  type BillTimeBody,
  type CreateInvoiceBody,
  type InvoiceItemBody,
  type UpdateInvoiceBody,
  type UpdateInvoiceItemBody,
  calendarQuerySchema,
  logTimeSchema,
  startTimerSchema,
  timeQuerySchema,
  updateTimeSchema,
  type LogTimeBody,
  type StartTimerBody,
  type UpdateTimeBody,
} from "../validation/schemas.js";

/*
 * The calendar, time tracking, invoices and email approvals. Each endpoint states its permission; row-level security
 * scopes the rows; the services decide who may make which change.
 */

@ApiTags("workspace · calendar")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/calendar")
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  /** Milestones, task deadlines and project dates between two dates (inclusive), as the caller may see them. */
  @Get() @RequirePermission("read", "project")
  events(@Query(ZodQuery(calendarQuerySchema)) q: { from: string; to: string }, @CurrentUser() u: Principal) {
    return this.calendar.events(q, u);
  }
}

@ApiTags("workspace · time")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/time")
export class TimeController {
  constructor(private readonly time: TimeService) {}

  /** Time entries the caller may see (their own; managers: their projects'; admins: all). */
  @Get() @RequirePermission("track", "time")
  list(@Query(ZodQuery(timeQuerySchema)) q: { projectId?: string; taskId?: string; userId?: string; from?: string; to?: string; unbilled?: string }, @CurrentUser() u: Principal) {
    return this.time.list({ ...q, unbilled: !!q.unbilled }, u);
  }

  @Get("summary") @RequirePermission("track", "time")
  summary(@Query(ZodQuery(timeQuerySchema)) q: { projectId?: string; userId?: string; from?: string; to?: string }, @CurrentUser() u: Principal) {
    return this.time.summary(q, u);
  }

  @Get("running") @RequirePermission("track", "time")
  running(@CurrentUser() u: Principal) {
    return this.time.running(u);
  }

  @Post("start") @HttpCode(201) @RequirePermission("track", "time")
  start(@Body(ZodBody(startTimerSchema)) b: StartTimerBody, @CurrentUser() u: Principal) {
    return this.time.start(b, u);
  }

  @Post("stop") @HttpCode(200) @RequirePermission("track", "time")
  stop(@CurrentUser() u: Principal) {
    return this.time.stop(u);
  }

  @Post() @HttpCode(201) @RequirePermission("track", "time")
  log(@Body(ZodBody(logTimeSchema)) b: LogTimeBody, @CurrentUser() u: Principal) {
    return this.time.log(b, u);
  }

  @Patch(":id") @RequirePermission("track", "time")
  update(@Param("id") id: string, @Body(ZodBody(updateTimeSchema)) b: UpdateTimeBody, @CurrentUser() u: Principal) {
    return this.time.update(id, b, u);
  }

  @Delete(":id") @HttpCode(204) @RequirePermission("track", "time")
  async remove(@Param("id") id: string, @CurrentUser() u: Principal) {
    await this.time.remove(id, u);
  }
}

@ApiTags("workspace · invoices")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/invoices")
export class InvoicesController {
  constructor(private readonly billing: BillingService) {}

  /** Admins: every invoice. Clients: their company's, once sent. */
  @Get() @RequirePermission("read", "invoice")
  list(@Query(ZodQuery(invoiceQuerySchema)) q: { companyId?: string; status?: string }) {
    return this.billing.list(q);
  }

  @Get(":id") @RequirePermission("read", "invoice")
  get(@Param("id") id: string) {
    return this.billing.get(id);
  }

  @Post() @HttpCode(201) @RequirePermission("manage", "invoice")
  create(@Body(ZodBody(createInvoiceSchema)) b: CreateInvoiceBody, @CurrentUser() u: Principal) {
    return this.billing.create(b, u);
  }

  @Patch(":id") @RequirePermission("manage", "invoice")
  update(@Param("id") id: string, @Body(ZodBody(updateInvoiceSchema)) b: UpdateInvoiceBody, @CurrentUser() u: Principal) {
    return this.billing.update(id, b, u);
  }

  @Delete(":id") @HttpCode(204) @RequirePermission("manage", "invoice")
  async remove(@Param("id") id: string, @CurrentUser() u: Principal) {
    await this.billing.removeDraft(id, u);
  }

  @Post(":id/items") @HttpCode(201) @RequirePermission("manage", "invoice")
  addItem(@Param("id") id: string, @Body(ZodBody(invoiceItemSchema)) b: InvoiceItemBody, @CurrentUser() u: Principal) {
    return this.billing.addItem(id, b, u);
  }

  @Patch(":id/items/:itemId") @RequirePermission("manage", "invoice")
  updateItem(@Param("id") id: string, @Param("itemId") itemId: string, @Body(ZodBody(updateInvoiceItemSchema)) b: UpdateInvoiceItemBody, @CurrentUser() u: Principal) {
    return this.billing.updateItem(id, itemId, b, u);
  }

  @Delete(":id/items/:itemId") @RequirePermission("manage", "invoice")
  removeItem(@Param("id") id: string, @Param("itemId") itemId: string, @CurrentUser() u: Principal) {
    return this.billing.removeItem(id, itemId, u);
  }

  /** Unbilled billable time of this invoice's company, to choose from. */
  @Get(":id/billable-time") @RequirePermission("manage", "invoice")
  billable(@Param("id") id: string, @Query(ZodQuery(billableTimeQuerySchema)) q: { projectId?: string; from?: string; to?: string }) {
    return this.billing.billableTime(id, q);
  }

  @Post(":id/bill-time") @HttpCode(201) @RequirePermission("manage", "invoice")
  billTime(@Param("id") id: string, @Body(ZodBody(billTimeSchema)) b: BillTimeBody, @CurrentUser() u: Principal) {
    return this.billing.billTime(id, b, u);
  }

  @Post(":id/send") @HttpCode(200) @RequirePermission("manage", "invoice")
  send(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.billing.send(id, u);
  }

  @Post(":id/paid") @HttpCode(200) @RequirePermission("manage", "invoice")
  paid(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.billing.markPaid(id, u);
  }

  @Post(":id/void") @HttpCode(200) @RequirePermission("manage", "invoice")
  void(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.billing.void(id, u);
  }
}

/** Staff: fresh approval links for a published deliverable, to copy when email is not set up. */
@ApiTags("workspace · approvals")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("workspace/deliverables")
export class ApprovalLinksController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Post(":id/approval-links") @HttpCode(201) @RequirePermission("publish", "deliverable")
  issue(@Param("id") id: string, @CurrentUser() u: Principal) {
    return this.approvals.issueForStaff(id, u);
  }
}

/**
 * Public: a client's approval link. No sign-in; the token is the credential (single use, expiring, one deliverable
 * version). It can only read that version and record one answer.
 */
@ApiTags("workspace · approvals")
@Controller("workspace/approvals")
export class ApprovalsController {
  constructor(
    private readonly approvals: ApprovalsService,
    private readonly files: FilesService,
  ) {}

  @Get(":token")
  view(@Param("token") token: string) {
    return this.approvals.view(token);
  }

  @Get(":token/file")
  async file(@Param("token") token: string, @Res() reply: FastifyReply) {
    const f = await this.approvals.file(token);
    const content = await this.files.contentOf(f.core_file_id);
    const ascii = f.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    void reply
      .header("content-type", f.content_type || "application/octet-stream")
      .header("content-disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .send(content);
  }

  @Post(":token") @HttpCode(200)
  decide(@Param("token") token: string, @Body(ZodBody(approvalDecisionSchema)) b: ApprovalDecisionBody) {
    return this.approvals.decide(token, b);
  }
}

/**
 * Change your own password (every role). The current password must be right; every session then ends, so other
 * devices sign in again. At most 5 wrong attempts per account in 15 minutes.
 */
const failedAttempts = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;

@ApiTags("workspace · profile")
@ApiBearerAuth("access-token")
@UseGuards(JwtAuthGuard)
@Controller("workspace/me")
export class ProfileController {
  constructor(private readonly identity: IdentityService) {}

  @Post("password") @HttpCode(204)
  async changePassword(@Body(ZodBody(changePasswordSchema)) b: ChangePasswordBody, @CurrentUser() u: Principal) {
    const now = Date.now();
    const recent = (failedAttempts.get(u.userId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= 5) throw new AppError({ kind: "rate_limited", code: "workspace.password_attempts", message: "Too many attempts. Try again in 15 minutes." });
    try {
      await this.identity.changePassword(u.userId, b.currentPassword, b.newPassword);
      failedAttempts.delete(u.userId);
    } catch (e) {
      failedAttempts.set(u.userId, [...recent, now]);
      throw e;
    }
  }
}
