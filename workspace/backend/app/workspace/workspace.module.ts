import { Module } from "@nestjs/common";
import { AuditModule, EventsModule, FilesModule, NotificationsModule } from "@core/index.js";
import { IdentityModule } from "@core/identity/identity.module.js";
import { OrganizationsModule } from "@core/organizations/organizations.module.js";
import { RbacModule } from "@core/rbac/rbac.module.js";
import { AccountsService } from "./clients/accounts.service.js";
import { BootstrapService } from "./clients/bootstrap.service.js";
import { InvitationsService } from "./clients/invitations.service.js";
import { PeopleService } from "./clients/people.service.js";
import { ProjectsService } from "./projects/projects.service.js";
import { OverviewService } from "./projects/overview.service.js";
import { TasksService } from "./tasks/tasks.service.js";
import { FilesService } from "./files/files.service.js";
import { DeliverablesService } from "./files/deliverables.service.js";
import { RequestsService } from "./requests/requests.service.js";
import { Notifier } from "./shared/notifier.js";
import { CalendarService } from "./calendar/calendar.service.js";
import { TimeService } from "./time/time.service.js";
import { BillingService } from "./billing/billing.service.js";
import { ApprovalsService } from "./approvals/approvals.service.js";
import { ApprovalLinksController, ApprovalsController, ProfileController, CalendarController, InvoicesController, TimeController } from "./api/business.controllers.js";
import { DeliverablesController, FilesController, RequestsController, TasksController } from "./api/work.controllers.js";
import {
  CompaniesController,
  ContextController,
  DashboardController,
  InvitationsAdminController,
  InvitationsController,
  OverviewController,
  SettingsController,
  ProjectsController,
  TeamController,
  UpdatesController,
} from "./api/controllers.js";

/**
 * AURIC Workspace: companies and their users, the AURIC team and invitations, projects (managers, team, milestones,
 * updates), tasks, files, deliverables, client requests, notifications.
 */
@Module({
  imports: [AuditModule, EventsModule, IdentityModule, OrganizationsModule, RbacModule, FilesModule, NotificationsModule],
  controllers: [
    ContextController,
    OverviewController,
    DashboardController,
    CompaniesController,
    TeamController,
    InvitationsAdminController,
    SettingsController,
    ProjectsController,
    UpdatesController,
    InvitationsController,
    TasksController,
    FilesController,
    DeliverablesController,
    RequestsController,
    CalendarController,
    TimeController,
    InvoicesController,
    ApprovalLinksController,
    ApprovalsController,
    ProfileController,
  ],
  providers: [AccountsService, BootstrapService, InvitationsService, PeopleService, ProjectsService, OverviewService, TasksService, FilesService, DeliverablesService, RequestsService, Notifier, CalendarService, TimeService, BillingService, ApprovalsService],
  exports: [BootstrapService],
})
export class WorkspaceModule {}
