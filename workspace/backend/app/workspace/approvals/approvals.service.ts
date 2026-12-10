import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "kysely";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import type { UnitOfWork } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Principal } from "@core/http/principal.js";
import { workspaceId } from "../shared/ids.js";
import { systemDb } from "../shared/support.js";
import { managersOf, managesProject } from "../shared/access.js";
import { Notifier } from "../shared/notifier.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const LIFETIME_DAYS = 14;

export type ApprovalState = "open" | "used" | "expired" | "revoked" | "superseded";

/**
 * Client approvals by email link. Each person at the client gets their own link per deliverable version; the link
 * is the credential (only its hash is stored), works once, and expires. Opening it shows the deliverable without
 * signing in; the answer (approve, or ask for changes) is saved as that person's feedback, exactly as if they had
 * answered in the portal. Links are read and written with the system connection, scoped by the token alone.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly notifier: Notifier,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** Audit entries are written as the system (the public page has no signed-in context), with the real actor named. */
  private record(entry: Parameters<IAuditLogger["record"]>[0]) {
    return runAsSystem(() => this.uow.transaction(() => this.audit.record(entry)));
  }

  /**
   * Fresh links for every active client user of the deliverable's company (their earlier open links for it are
   * revoked, so only the newest works), and notify each person with their own link. Returns the links (staff copy
   * them when email is not set up).
   */
  async issue(deliverableId: string, actorId: string, opts: { notify?: boolean } = {}) {
    const d = (await sql<{ id: string; title: string; organization_id: string; project_id: string; current_version: number; published_at: Date | null }>`
      select id, title, organization_id, project_id, current_version, published_at from workspace_deliverables where id = ${deliverableId}`.execute(systemDb())).rows[0];
    if (!d) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
    if (!d.published_at || d.current_version < 1) throw Conflict("workspace.not_published", "Publish the deliverable before sending approval links.");
    const people = (await sql<{ id: string; name: string; email: string }>`
      select u.id, coalesce(u.display_name, u.email) as name, u.email from user_roles ur
        join roles r on r.id = ur.role_id and r.key = 'client_user'
        join users u on u.id = ur.user_id and u.status = 'active'
       where ur.organization_id = ${d.organization_id}
       order by name`.execute(systemDb())).rows;
    const expires = new Date(Date.now() + LIFETIME_DAYS * 86_400_000);
    const links: { userId: string; name: string; email: string; link: string; expiresAt: string }[] = [];
    for (const person of people) {
      await sql`update workspace_approval_links set revoked_at = now() where deliverable_id = ${d.id} and user_id = ${person.id} and used_at is null and revoked_at is null`.execute(systemDb());
      const token = randomBytes(32).toString("base64url");
      await sql`insert into workspace_approval_links (id, organization_id, project_id, deliverable_id, version_no, user_id, token_hash, expires_at, created_by)
                values (${workspaceId("wap")}, ${d.organization_id}, ${d.project_id}, ${d.id}, ${d.current_version}, ${person.id}, ${hash(token)}, ${expires}, ${actorId})`.execute(systemDb());
      const link = `#/approve/${token}`;
      links.push({ userId: person.id, name: person.name, email: person.email, link: this.notifier.url(link), expiresAt: expires.toISOString() });
      if (opts.notify !== false) {
        await this.notifier.notify([person.id], {
          type: "workspace.deliverable.published",
          title: `Please review "${d.title}"`,
          body: `Version ${d.current_version} is ready. Approve it or ask for changes, no sign-in needed.`,
          link,
        }, actorId);
      }
    }
    await this.record({ actorId, action: "workspace.deliverable.approval_links", resourceType: "workspace_deliverable", resourceId: d.id, after: { versionNo: d.current_version, people: people.length } });
    return { emailed: this.notifier.emailConfigured && opts.notify !== false, links };
  }

  /** Staff: fresh links to copy (the project's manager or an admin). Does not notify again. */
  async issueForStaff(deliverableId: string, p: Principal) {
    const pr = (await sql<{ project_id: string }>`select project_id from workspace_deliverables where id = ${deliverableId}`.execute(systemDb())).rows[0];
    if (!pr) throw NotFound("workspace.deliverable_not_found", "Deliverable not found.");
    // The manager check reads under row-level security, so it runs in the request's own context.
    if (!(await this.uow.transaction(() => managesProject(p, pr.project_id)))) throw Forbidden("workspace.not_project_manager", "Only this project's manager or an administrator can make approval links.");
    return this.issue(deliverableId, p.userId, { notify: false });
  }

  /** What the link shows (no sign-in): the deliverable, its version, and whether the link can still be used. */
  async view(token: string) {
    const l = await this.find(token);
    const v = (await sql<{ version_no: number; link_url: string; note: string; file_id: string | null; file_name: string | null }>`
      select v.version_no, v.link_url, v.note, v.file_id, f.name as file_name from workspace_deliverable_versions v
        left join workspace_files f on f.id = v.file_id
       where v.deliverable_id = ${l.deliverable_id} and v.version_no = ${l.version_no}`.execute(systemDb())).rows[0];
    return {
      state: this.state(l),
      decision: l.decision,
      deliverable: { title: l.title, description: l.description, projectName: l.project_name, companyName: l.company_name },
      version: v ? { number: v.version_no, link: v.link_url || null, note: v.note, fileName: v.file_name } : null,
      latestVersion: l.current_version,
      personName: l.person_name,
      expiresAt: l.expires_at,
    };
  }

  /** The version's file, for the person holding a valid (or already used) link to that version. */
  async file(token: string) {
    const l = await this.find(token);
    if (this.state(l) === "expired" || this.state(l) === "revoked") throw Forbidden("workspace.approval_link_closed", "This link no longer works.");
    const f = (await sql<{ core_file_id: string; name: string; content_type: string }>`
      select f.core_file_id, f.name, f.content_type from workspace_deliverable_versions v join workspace_files f on f.id = v.file_id
       where v.deliverable_id = ${l.deliverable_id} and v.version_no = ${l.version_no}`.execute(systemDb())).rows[0];
    if (!f) throw NotFound("workspace.file_not_found", "This version has no file.");
    return f;
  }

  /** Approve, or ask for changes (a reason is required). Saved as that person's feedback; the link is then used. */
  async decide(token: string, input: { decision: "approved" | "changes_requested"; comment?: string }) {
    const body = (input.comment ?? "").trim();
    if (input.decision === "changes_requested" && !body) throw ValidationError("workspace.changes_reason", "Tell AURIC what should change.");
    const l = await this.find(token);
    const state = this.state(l);
    if (state === "used") throw Conflict("workspace.approval_link_used", "You already answered with this link.");
    if (state === "expired") throw Conflict("workspace.approval_link_expired", "This link has expired. Ask AURIC for a new one, or sign in to answer.");
    if (state === "revoked") throw Conflict("workspace.approval_link_revoked", "A newer link was sent for this. Use the latest one.");
    if (state === "superseded") throw Conflict("workspace.approval_link_superseded", "A newer version is waiting for you. Open the latest link or sign in.");

    const feedbackId = workspaceId("wdf");
    // Mark the link used first, atomically: a second click (or a replayed request) cannot answer twice.
    const claimed = await sql<{ id: string }>`
      update workspace_approval_links set used_at = now(), decision = ${input.decision}
       where id = ${l.id} and used_at is null and revoked_at is null and expires_at > now() returning id`.execute(systemDb());
    if (!claimed.rows[0]) throw Conflict("workspace.approval_link_used", "You already answered with this link.");
    await sql`insert into workspace_deliverable_feedback (id, organization_id, project_id, deliverable_id, version_no, author_id, decision, body)
              values (${feedbackId}, ${l.organization_id}, ${l.project_id}, ${l.deliverable_id}, ${l.version_no}, ${l.user_id}, ${input.decision}, ${body})`.execute(systemDb());
    await sql`update workspace_approval_links set feedback_id = ${feedbackId} where id = ${l.id}`.execute(systemDb());
    await this.record({ actorId: l.user_id, action: "workspace.deliverable.feedback_by_link", resourceType: "workspace_deliverable", resourceId: l.deliverable_id, after: { decision: input.decision, versionNo: l.version_no } });
    const label = input.decision === "approved" ? "approved" : "asked for changes to";
    await this.notifier.notify(await managersOf(l.project_id), { type: "workspace.deliverable.feedback", title: "Client feedback", body: `${l.person_name} ${label} "${l.title}" (from the email link)${body ? `: ${body.slice(0, 140)}` : "."}`, link: `#/deliverables/${l.deliverable_id}` }, l.user_id);
    return { decision: input.decision };
  }

  private async find(token: string) {
    if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) throw NotFound("workspace.approval_link_invalid", "This link is not valid.");
    const l = (await sql<{
      id: string; organization_id: string; project_id: string; deliverable_id: string; version_no: number; user_id: string; expires_at: Date; used_at: Date | null; revoked_at: Date | null; decision: string | null;
      title: string; description: string; current_version: number; published_at: Date | null; project_name: string; company_name: string | null; person_name: string; person_status: string;
    }>`
      select l.id, l.organization_id, l.project_id, l.deliverable_id, l.version_no, l.user_id, l.expires_at, l.used_at, l.revoked_at, l.decision,
             d.title, d.description, d.current_version, d.published_at, p.name as project_name, c.name as company_name,
             coalesce(u.display_name, u.email) as person_name, u.status as person_status
        from workspace_approval_links l
        join workspace_deliverables d on d.id = l.deliverable_id
        join workspace_projects p on p.id = l.project_id
        join users u on u.id = l.user_id
        left join workspace_companies c on c.client_organization_id = l.organization_id
       where l.token_hash = ${hash(token)}`.execute(systemDb())).rows[0];
    if (!l || !l.published_at) throw NotFound("workspace.approval_link_invalid", "This link is not valid.");
    // A person who lost access (removed, deactivated) can no longer answer through an old link.
    const stillClient = (await sql<{ ok: boolean }>`select exists(select 1 from user_roles ur join roles r on r.id = ur.role_id and r.key = 'client_user' where ur.user_id = ${l.user_id} and ur.organization_id = ${l.organization_id}) as ok`.execute(systemDb())).rows[0]?.ok;
    if (l.person_status !== "active" || !stillClient) return { ...l, revoked_at: l.revoked_at ?? new Date(0) };
    return l;
  }

  private state(l: { used_at: Date | null; revoked_at: Date | null; expires_at: Date; version_no: number; current_version: number }): ApprovalState {
    if (l.used_at) return "used";
    if (l.revoked_at) return "revoked";
    if (new Date(l.expires_at).getTime() <= Date.now()) return "expired";
    if (l.version_no !== l.current_version) return "superseded";
    return "open";
  }
}
