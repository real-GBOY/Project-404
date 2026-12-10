import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import type { Principal } from "@core/http/principal.js";
import { ZodQuery } from "@core/http/zod.pipe.js";
import { CalendarService } from "../calendar/calendar.service.js";
import { calendarQuerySchema } from "../validation/schemas.js";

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
