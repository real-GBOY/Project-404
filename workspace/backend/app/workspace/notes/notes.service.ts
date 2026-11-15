import { Inject, Injectable } from "@nestjs/common";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { NotFound } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, camelAll, currentOrg } from "../shared/support.js";
import type { CreateNoteBody } from "../validation/schemas.js";

/**
 * Private internal notes. They live in AURIC's own organization, so they are unreachable from any client
 * session at the database level, and no client-facing endpoint reads this table.
 */
@Injectable()
export class NotesService {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  list(filter: { clientOrganizationId?: string; subjectType?: string; subjectId?: string }) {
    return readInTenant(async () => {
      let q = workspaceDb().selectFrom("workspace_internal_notes").selectAll().orderBy("pinned", "desc").orderBy("created_at", "desc");
      if (filter.clientOrganizationId) q = q.where("client_organization_id", "=", filter.clientOrganizationId);
      if (filter.subjectType) q = q.where("subject_type", "=", filter.subjectType as "client");
      if (filter.subjectId) q = q.where("subject_id", "=", filter.subjectId);
      return camelAll(await q.execute());
    });
  }

  async create(body: CreateNoteBody, actorId: string) {
    return this.uow.transaction(async () => {
      const client = await workspaceDb().selectFrom("workspace_clients").select("id").where("client_organization_id", "=", body.clientOrganizationId).executeTakeFirst();
      if (!client) throw NotFound("workspace.client_not_found", "Client not found.");
      const n = await workspaceDb()
        .insertInto("workspace_internal_notes")
        .values({
          id: workspaceId("wnt"),
          organization_id: currentOrg(),
          client_organization_id: body.clientOrganizationId,
          project_id: body.projectId ?? null,
          subject_type: body.subjectType,
          subject_id: body.subjectId,
          body: body.body,
          pinned: body.pinned,
          author_id: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.audit.record({ actorId, action: "workspace.note.created", resourceType: "workspace_internal_note", resourceId: n.id, metadata: { subjectType: n.subject_type, subjectId: n.subject_id } });
      return camel(n);
    });
  }

  async edit(id: string, patch: { body?: string; pinned?: boolean }, actorId: string) {
    return this.uow.transaction(async () => {
      const n = await workspaceDb()
        .updateTable("workspace_internal_notes")
        .set({ ...(patch.body !== undefined ? { body: patch.body } : {}), ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}) })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirst();
      if (!n) throw NotFound("workspace.note_not_found", "Note not found.");
      await this.audit.record({ actorId, action: "workspace.note.updated", resourceType: "workspace_internal_note", resourceId: id });
      return camel(n);
    });
  }
}
