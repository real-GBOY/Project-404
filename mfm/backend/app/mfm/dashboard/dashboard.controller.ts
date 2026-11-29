import { Body, Controller, Get, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, RequirePermission } from "@core/http/decorators.js";
import { JwtAuthGuard } from "@core/http/jwt-auth.guard.js";
import { PermissionGuard } from "@core/http/permission.guard.js";
import { ZodBody, ZodQuery } from "@core/http/zod.pipe.js";
import type { Principal } from "@core/http/principal.js";
import { activityQuery, DashboardService, settingsSchema, type ActivityQuery, type SettingsBody } from "./dashboard-service.js";

@ApiTags("mfm · workspace")
@ApiBearerAuth("access-token")
@Controller("mfm")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get("dashboard")
  @RequirePermission("read", "mfm_dashboard")
  overview() {
    return this.service.overview();
  }

  @Get("activity")
  @RequirePermission("read", "mfm_analytics")
  activity(@Query(ZodQuery(activityQuery)) q: ActivityQuery) {
    return this.service.activity(q);
  }

  @Get("settings")
  @RequirePermission("read", "mfm_dashboard")
  settings() {
    return this.service.settings();
  }

  @Put("settings")
  @RequirePermission("manage", "mfm_settings")
  updateSettings(@Body(ZodBody(settingsSchema)) body: SettingsBody, @CurrentUser() user: Principal) {
    return this.service.updateSettings(body, user.userId);
  }
}
