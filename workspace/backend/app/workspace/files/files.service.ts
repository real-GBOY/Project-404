import { Inject, Injectable } from "@nestjs/common";
import { sql } from "kysely";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { readInTenant } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { withContext } from "@core/kernel/logging/context.js";
import { AUDIT_LOGGER, FILE_STORAGE, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { IAuditLogger, IFileStorage } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceDb } from "../db/executor.js";
import { workspaceId } from "../shared/ids.js";
import { camel, can, namesFor, systemDb } from "../shared/support.js";
import { managesProject, visibleProject } from "../shared/access.js";

export type FileVisibility = "internal" | "client" | "deliverable";

export interface UploadedFile {
  content: Buffer;
  filename: string;
  mimetype: string;
}

/**
 * Project files. The bytes live in Core file storage (local disk or R2), always under the AURIC organization, so no
 * client can reach them through Core's own file routes. What a file is in the product, which project and task it
 * belongs to and who may see it, is the `workspace_files` row:
 *
 *   internal     AURIC staff on the project only (the default)
 *   client       shared with the client explicitly (the project's manager or an admin)
 *   deliverable  attached to a deliverable version; the client sees it once that deliverable is published
 *
 * Every download first reads the `workspace_files` row under the caller's row-level security (a file they may not
 * see does not exist for them), then streams the bytes through the API. There are no permanent public links.
 */
@Injectable()
export class FilesService {
  constructor(
    @Inject(FILE_STORAGE) private readonly storage: IFileStorage,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async list(filter: { projectId?: string; visibility?: FileVisibility; requestIds?: string[]; milestoneIds?: string[] }, p?: Principal) {
    const editRights = p ? await this.editRights(p) : null;
    return readInTenant(async () => {
      let q = workspaceDb()
        .selectFrom("workspace_files as f")
        .leftJoin("workspace_projects as p", "p.id", "f.project_id")
        .select(["f.id", "f.project_id", "f.task_id", "f.request_id", "f.milestone_id", "f.name", "f.content_type", "f.byte_size", "f.description", "f.visibility", "f.uploaded_by", "f.created_at", "p.name as project_name"]);
      if (filter.projectId) q = q.where("f.project_id", "=", filter.projectId);
      if (filter.visibility) q = q.where("f.visibility", "=", filter.visibility);
      if (filter.requestIds) q = filter.requestIds.length ? q.where("f.request_id", "in", filter.requestIds) : q.where(sql<boolean>`false`);
      if (filter.milestoneIds) q = filter.milestoneIds.length ? q.where("f.milestone_id", "in", filter.milestoneIds) : q.where(sql<boolean>`false`);
      const rows = await q.orderBy("f.created_at", "desc").limit(500).execute();
      const names = await namesFor(rows.map((r) => r.uploaded_by));
      return rows.map((r) => ({
        ...camel(r),
        byteSize: Number(r.byte_size),
        uploadedByName: names.get(r.uploaded_by)?.name ?? "AURIC",
        ...(editRights && p ? { canEdit: editRights.canEdit(r, p) } : {}),
      }));
    });
  }

  /** Who may edit which file: admins all; a project's manager that project's files; the uploader their internal ones. */
  private async editRights(p: Principal) {
    const staff = can(p, "upload:project_file");
    const admin = can(p, "manage:company");
    const managed = staff && !admin
      ? new Set(
          (await readInTenant(() => workspaceDb().selectFrom("workspace_project_members").select("project_id").where("user_id", "=", p.userId).where("project_role", "=", "manager").execute())).map((r) => r.project_id),
        )
      : new Set<string>();
    return {
      canEdit: (f: { project_id: string | null; uploaded_by: string; visibility: string; request_id: string | null }, who: Principal) =>
        staff && (admin || (!!f.project_id && managed.has(f.project_id)) || (f.uploaded_by === who.userId && f.visibility === "internal" && !f.request_id)),
    };
  }

  /**
   * Edit a file: its name, description, who sees it, and which milestone or task of its project it belongs to.
   * What the file is (its content, project, uploader, request) never changes; the database enforces that too.
   */
  async update(id: string, patch: { name?: string; description?: string; visibility?: "internal" | "client"; milestoneId?: string | null; taskId?: string | null }, p: Principal) {
    return this.uow.transaction(async () => {
      const db = workspaceDb();
      const f = await db.selectFrom("workspace_files").selectAll().where("id", "=", id).executeTakeFirst();
      if (!f) throw NotFound("workspace.file_not_found", "File not found.");
      const rights = await this.editRights(p);
      if (!rights.canEdit(f, p)) throw Forbidden("workspace.cannot_edit_file", "You cannot edit this file.");
      const manager = can(p, "manage:company") || (!!f.project_id && (await managesProject(p, f.project_id)));
      const set: Partial<{ name: string; description: string; visibility: "internal" | "client"; milestone_id: string | null; task_id: string | null }> = {};

      if (patch.name !== undefined) set.name = cleanName(patch.name, f.name);
      if (patch.description !== undefined) set.description = patch.description.trim();

      if (patch.visibility !== undefined && patch.visibility !== f.visibility) {
        if (f.request_id) throw Conflict("workspace.request_file", "Files attached to a request are always shared with the client.");
        if (f.visibility === "deliverable") throw Conflict("workspace.file_in_deliverable", "This file belongs to a deliverable; publishing the deliverable decides who sees it.");
        if (!(can(p, "share:project_file") && manager)) throw Forbidden("workspace.cannot_share", "Only this project's manager or an administrator can change who sees this file.");
        if (patch.visibility === "internal") {
          const used = await db.selectFrom("workspace_deliverable_versions").select("id").where("file_id", "=", id).executeTakeFirst();
          if (used) throw Conflict("workspace.file_in_deliverable", "This file is part of a deliverable version the client can see; it cannot be made internal.");
        }
        set.visibility = patch.visibility;
      }

      if (patch.milestoneId !== undefined || patch.taskId !== undefined) {
        if (!f.project_id || f.request_id) throw Conflict("workspace.request_file", "A file attached to a request cannot be moved to a milestone or task.");
        if (patch.milestoneId) {
          const m = await db.selectFrom("workspace_milestones").select(["id", "project_id"]).where("id", "=", patch.milestoneId).executeTakeFirst();
          if (!m || m.project_id !== f.project_id) throw NotFound("workspace.milestone_not_found", "Milestone not found on this file's project.");
        }
        if (patch.taskId) {
          const t = await db.selectFrom("workspace_tasks").select(["id", "project_id"]).where("id", "=", patch.taskId).executeTakeFirst();
          if (!t || t.project_id !== f.project_id) throw NotFound("workspace.task_not_found", "Task not found on this file's project.");
        }
        if (patch.milestoneId !== undefined) set.milestone_id = patch.milestoneId;
        if (patch.taskId !== undefined) set.task_id = patch.taskId;
      }

      if (!Object.keys(set).length) return { ...camel(f), byteSize: Number(f.byte_size) };
      const after = await db.updateTable("workspace_files").set(set).where("id", "=", id).returningAll().executeTakeFirstOrThrow();
      const before = Object.fromEntries(Object.keys(set).map((k) => [k, (f as Record<string, unknown>)[k]]));
      await this.audit.record({ actorId: p.userId, action: "workspace.file.edited", resourceType: "workspace_file", resourceId: id, before, after: set });
      return { ...camel(after), byteSize: Number(after.byte_size) };
    });
  }

  async upload(projectId: string, file: UploadedFile, opts: { visibility?: "internal" | "client"; taskId?: string; milestoneId?: string; description?: string }, p: Principal) {
    if (!file.content.length) throw ValidationError("workspace.empty_file", "The file is empty.");
    const visibility = opts.visibility ?? "internal";
    // Check access before any byte is stored.
    const { project } = await readInTenant(async () => {
      const project = await visibleProject(projectId);
      if (visibility === "client" && !(can(p, "share:project_file") && (await managesProject(p, projectId)))) {
        throw Forbidden("workspace.cannot_share", "Only this project's manager or an administrator can share files with the client.");
      }
      if (opts.taskId) {
        const task = await workspaceDb().selectFrom("workspace_tasks").select(["id", "project_id"]).where("id", "=", opts.taskId).executeTakeFirst();
        if (!task || task.project_id !== projectId) throw NotFound("workspace.task_not_found", "Task not found on this project.");
      }
      if (opts.milestoneId) {
        const m = await workspaceDb().selectFrom("workspace_milestones").select(["id", "project_id"]).where("id", "=", opts.milestoneId).executeTakeFirst();
        if (!m || m.project_id !== projectId) throw NotFound("workspace.milestone_not_found", "Milestone not found on this project.");
      }
      return { project };
    });
    if (project.status === "archived") throw Conflict("workspace.project_archived", "This project is archived.");

    const auricOrg = await this.auricOrg();
    // No Core owner on purpose: Core lets a file's owner read and delete it through /api/files, which would bypass
    // the project checks here (and survive losing access to the project). The uploader is `uploaded_by` below.
    const ref = await withContext({ organizationId: auricOrg }, () =>
      this.storage.upload({ content: file.content, originalName: file.filename, contentType: file.mimetype || "application/octet-stream", visibility: "private" }),
    );
    try {
      return await this.uow.transaction(async () => {
        const row = await workspaceDb()
          .insertInto("workspace_files")
          .values({
            id: workspaceId("wfl"),
            organization_id: project.organization_id,
            project_id: projectId,
            task_id: opts.taskId ?? null,
            milestone_id: opts.milestoneId ?? null,
            core_file_id: ref.id,
            name: file.filename,
            content_type: ref.contentType,
            byte_size: ref.byteSize,
            description: opts.description ?? "",
            visibility,
            uploaded_by: p.userId,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await this.audit.record({ actorId: p.userId, action: "workspace.file.uploaded", resourceType: "workspace_file", resourceId: row.id, after: { projectId, name: row.name, visibility } });
        return { ...camel(row), byteSize: Number(row.byte_size) };
      });
    } catch (e) {
      // The database refused the file (for example, a team member not on this project): drop the stored bytes too.
      await withContext({ organizationId: auricOrg }, () => this.storage.delete({ id: ref.id })).catch(() => undefined);
      throw e;
    }
  }

  /**
   * Attach a file to a request. The client who sent the request (always shared with their company), or the project's
   * manager or an admin. Row-level security enforces the same: a client can attach only to their own request.
   */
  async attachToRequest(requestId: string, file: UploadedFile, p: Principal) {
    if (!file.content.length) throw ValidationError("workspace.empty_file", "The file is empty.");
    const request = await readInTenant(() =>
      workspaceDb().selectFrom("workspace_requests").select(["id", "organization_id", "project_id", "created_by", "status"]).where("id", "=", requestId).executeTakeFirst(),
    );
    if (!request) throw NotFound("workspace.request_not_found", "Request not found.");
    const staff = can(p, "review:request");
    if (!staff && request.created_by !== p.userId) throw Forbidden("workspace.cannot_attach", "You can add files only to your own requests.");
    if (staff && request.project_id && !(await managesProject(p, request.project_id))) throw Forbidden("workspace.cannot_attach", "Only this project's manager or an administrator can add files here.");
    if (request.status === "rejected" || request.status === "converted") throw Conflict("workspace.request_closed", "This request is closed.");

    const auricOrg = await this.auricOrg();
    const ref = await withContext({ organizationId: auricOrg }, () =>
      this.storage.upload({ content: file.content, originalName: file.filename, contentType: file.mimetype || "application/octet-stream", visibility: "private" }),
    );
    try {
      return await this.uow.transaction(async () => {
        const row = await workspaceDb()
          .insertInto("workspace_files")
          .values({
            id: workspaceId("wfl"),
            organization_id: request.organization_id,
            project_id: request.project_id,
            request_id: request.id,
            core_file_id: ref.id,
            name: file.filename,
            content_type: ref.contentType,
            byte_size: ref.byteSize,
            description: "",
            visibility: "client",
            uploaded_by: p.userId,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await this.audit.record({ actorId: p.userId, action: "workspace.request.file_attached", resourceType: "workspace_request", resourceId: request.id, after: { fileId: row.id, name: row.name } });
        return { ...camel(row), byteSize: Number(row.byte_size) };
      });
    } catch (e) {
      await withContext({ organizationId: auricOrg }, () => this.storage.delete({ id: ref.id })).catch(() => undefined);
      throw e;
    }
  }

  /** The bytes behind a Core file id, for callers that already proved access another way (an approval link). */
  async contentOf(coreFileId: string) {
    const auricOrg = await this.auricOrg();
    const { content } = await withContext({ organizationId: auricOrg }, () => this.storage.getContent({ id: coreFileId }));
    return content;
  }

  /** The bytes of a file the caller may see. */
  async download(id: string) {
    const row = await readInTenant(() => workspaceDb().selectFrom("workspace_files").select(["id", "core_file_id", "name", "content_type"]).where("id", "=", id).executeTakeFirst());
    if (!row) throw NotFound("workspace.file_not_found", "File not found.");
    const auricOrg = await this.auricOrg();
    const { content } = await withContext({ organizationId: auricOrg }, () => this.storage.getContent({ id: row.core_file_id }));
    return { content, name: row.name, contentType: row.content_type };
  }

  /** Delete a file: its uploader (while it is internal) or the project's manager or an admin. */
  async remove(id: string, p: Principal) {
    const coreFileId = await this.uow.transaction(async () => {
      const f = await workspaceDb().selectFrom("workspace_files").selectAll().where("id", "=", id).executeTakeFirst();
      if (!f) throw NotFound("workspace.file_not_found", "File not found.");
      const manager = f.project_id ? await managesProject(p, f.project_id) : can(p, "manage:company");
      if (!manager && !(f.uploaded_by === p.userId && f.visibility === "internal")) throw Forbidden("workspace.cannot_delete_file", "You cannot delete this file.");
      const used = await workspaceDb().selectFrom("workspace_deliverable_versions").select("id").where("file_id", "=", id).executeTakeFirst();
      if (used) throw Conflict("workspace.file_in_deliverable", "This file is part of a deliverable version and cannot be deleted.");
      await workspaceDb().deleteFrom("workspace_files").where("id", "=", id).execute();
      await this.audit.record({ actorId: p.userId, action: "workspace.file.deleted", resourceType: "workspace_file", resourceId: id, before: { name: f.name, projectId: f.project_id } });
      return f.core_file_id;
    });
    const auricOrg = await this.auricOrg();
    await withContext({ organizationId: auricOrg }, () => this.storage.delete({ id: coreFileId })).catch(() => undefined);
  }

  private async auricOrg(): Promise<string> {
    const r = await sql<{ id: string }>`select id from organizations where settings ->> 'workspaceKind' = 'internal' order by created_at limit 1`.execute(systemDb());
    if (!r.rows[0]) throw NotFound("workspace.org_not_found", "The AURIC organization is missing.");
    return r.rows[0].id;
  }
}

/**
 * A safe display name: no folders, no control characters, not blank, at most 200 characters. If the person drops the
 * extension (e.g. renames "brief.pdf" to "Final brief"), the original one is kept so downloads still open correctly.
 */
export function cleanName(input: string, original: string): string {
  let name = input.replace(/[\\/]/g, "-").replace(/\p{Cc}/gu, "").replace(/\s+/g, " ").trim();
  if (!name || /^\.+$/.test(name)) throw ValidationError("workspace.file_name_empty", "Give the file a name.");
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(original)?.[0];
  if (ext && !/\.[A-Za-z0-9]{1,10}$/.test(name)) name = `${name}${ext}`;
  if (name.length > 200) throw ValidationError("workspace.file_name_long", "Keep the file name under 200 characters.");
  return name;
}
