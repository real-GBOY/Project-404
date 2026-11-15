import { Module } from "@nestjs/common";
import { AuditModule, EventsModule } from "@core/index.js";
import { IdentityModule } from "@core/identity/identity.module.js";
import { OrganizationsModule } from "@core/organizations/organizations.module.js";
import { RbacModule } from "@core/rbac/rbac.module.js";
import { MessagingModule } from "@core/messaging/messaging.module.js";
import { ClientsService } from "./clients/clients.service.js";
import { ClientScope } from "./shared/client-scope.service.js";
import { AccountsService } from "./clients/accounts.service.js";
import { BootstrapService } from "./clients/bootstrap.service.js";
import { DirectoryService } from "./projects/directory.service.js";
import { ProjectConversationService } from "./projects/project-conversation.service.js";
import { SunService } from "./projects/sun.service.js";
import { ProjectsService } from "./projects/projects.service.js";
import { RequestsService } from "./requests/requests.service.js";
import { DeliverablesService } from "./deliverables/deliverables.service.js";
import { UpdatesService } from "./updates/updates.service.js";
import { NotesService } from "./notes/notes.service.js";
import { ClientsController, ContextController, DirectoryController, MembersController, NotesController, StaffController } from "./api/staff.controllers.js";
import {
  DeliverablesController,
  ProjectsController,
  RequestsController,
  SunsController,
  UpdatesController,
} from "./api/project.controllers.js";

/** The Workspace domain: client registry, projects, requests, deliverables, updates and internal notes. */
@Module({
  imports: [AuditModule, EventsModule, IdentityModule, OrganizationsModule, RbacModule, MessagingModule],
  controllers: [
    ClientsController,
    ContextController,
    MembersController,
    StaffController,
    DirectoryController,
    NotesController,
    ProjectsController,
    RequestsController,
    DeliverablesController,
    UpdatesController,
    SunsController,
  ],
  providers: [
    ClientScope,
    AccountsService,
    ClientsService,
    BootstrapService,
    DirectoryService,
    ProjectsService,
    SunService,
    ProjectConversationService,
    RequestsService,
    DeliverablesService,
    UpdatesService,
    NotesService,
  ],
  exports: [BootstrapService, ClientsService, ProjectsService, RequestsService, DeliverablesService, UpdatesService],
})
export class WorkspaceModule {}
