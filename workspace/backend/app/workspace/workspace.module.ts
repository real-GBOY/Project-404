import { Module } from "@nestjs/common";
import { AuditModule, EventsModule } from "@core/index.js";
import { IdentityModule } from "@core/identity/identity.module.js";
import { OrganizationsModule } from "@core/organizations/organizations.module.js";
import { RbacModule } from "@core/rbac/rbac.module.js";
import { AccountsService } from "./clients/accounts.service.js";
import { BootstrapService } from "./clients/bootstrap.service.js";
import { InvitationsService } from "./clients/invitations.service.js";
import { PeopleService } from "./clients/people.service.js";
import { ProjectsService } from "./projects/projects.service.js";
import { OverviewService } from "./projects/overview.service.js";
import {
  CompaniesController,
  ContextController,
  InvitationsController,
  OverviewController,
  ProjectsController,
  TeamController,
} from "./api/controllers.js";

/** AURIC Workspace: companies, their users, the AURIC team, projects (team, milestones, updates), invitations. */
@Module({
  imports: [AuditModule, EventsModule, IdentityModule, OrganizationsModule, RbacModule],
  controllers: [ContextController, OverviewController, CompaniesController, TeamController, ProjectsController, InvitationsController],
  providers: [AccountsService, BootstrapService, InvitationsService, PeopleService, ProjectsService, OverviewService],
  exports: [BootstrapService],
})
export class WorkspaceModule {}
