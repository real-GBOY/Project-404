import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { currentExecutor, readInTenant } from "@core/kernel/db/db.js";
import { UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { Conflict, NotFound } from "@core/kernel/errors.js";
import { MessagingService } from "@core/messaging/application/messaging-service.js";
import { workspaceDb } from "../db/executor.js";
import { currentOrg } from "../shared/support.js";

export const PROJECT_SUBJECT = "workspace_project";

/**
 * One Core messaging conversation per project, containing everyone on the project team (staff and client
 * contacts) plus the caller. Messaging itself (history, send, read state, realtime) is Core's; Workspace only
 * decides who belongs in the project's conversation, and keeps that membership in step with the team.
 */
@Injectable()
export class ProjectConversationService {
  constructor(
    private readonly messaging: MessagingService,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** Find or create the project's conversation, adding any team member who is not yet in it. */
  async ensure(projectId: string, callerId: string): Promise<{ conversationId: string }> {
    // One transaction, serialised per project: two screens asking at once must not each create a conversation.
    return this.uow.transaction(async () => {
      await sql`select pg_advisory_xact_lock(hashtext(${"workspace-conversation:" + projectId}))`.execute(currentExecutor());
      return this.ensureLocked(projectId, callerId);
    });
  }

  private async ensureLocked(projectId: string, callerId: string): Promise<{ conversationId: string }> {
    const org = currentOrg();
    const project = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_projects").select(["id", "name"]).where("id", "=", projectId).executeTakeFirst(),
    );
    if (!project) throw NotFound("workspace.project_not_found", "Project not found.");

    const team = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_project_members").select("user_id").where("project_id", "=", projectId).execute(),
    );
    const desired = [...new Set([...team.map((t) => t.user_id), callerId])];

    const existing = await readInTenant(async () => {
      const r = await sql<{ id: string; created_by: string }>`
        select id, created_by from messaging_conversations
         where organization_id = ${org} and subject_type = ${PROJECT_SUBJECT} and subject_id = ${projectId}
         limit 1`.execute(currentExecutor());
      return r.rows[0];
    });

    if (!existing) {
      const others = desired.filter((u) => u !== callerId);
      if (others.length === 0) {
        throw Conflict("workspace.no_one_to_message", "Nobody else is on this project yet.");
      }
      const created = await this.messaging.createConversation(callerId, {
        type: "group",
        title: project.name,
        memberIds: others,
        subjectType: PROJECT_SUBJECT,
        subjectId: projectId,
      });
      return { conversationId: created.id };
    }

    const members = await readInTenant(async () => {
      const r = await sql<{ user_id: string }>`
        select user_id from messaging_conversation_members
         where conversation_id = ${existing.id} and left_at is null`.execute(currentExecutor());
      return new Set(r.rows.map((m) => m.user_id));
    });
    const missing = desired.filter((u) => !members.has(u));
    if (missing.length > 0) await this.messaging.addMembers(existing.created_by, existing.id, missing);
    return { conversationId: existing.id };
  }
}
