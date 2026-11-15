import { Module } from "@nestjs/common";

/**
 * The Workspace domain: clients, projects, team, tasks and milestones, requests, deliverables,
 * updates and internal notes. Business modules are added here phase by phase; Core capabilities
 * (identity, organizations, RBAC, files, notifications, messaging, audit, events) are composed in
 * `app/app.module.ts` and reached only through Core's DI tokens and interfaces.
 */
@Module({})
export class WorkspaceModule {}
