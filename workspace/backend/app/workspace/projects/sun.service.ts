import { Injectable } from "@nestjs/common";
import { readInTenant } from "@core/kernel/db/db.js";
import { NotFound } from "@core/kernel/errors.js";
import { workspaceDb } from "../db/executor.js";
import { recordActivity } from "../shared/support.js";

/**
 * The Client Sun. Every project is a sun: the core lights when the contract is signed; twelve rays are twelve
 * milestones in four phases of three. A ray lights when its deliverable has shipped (the client approved it),
 * or, for a ray with no deliverable, when its milestone is complete. Rays for the core services the client
 * bought are drawn longer. All reads run under the caller's row-level security, so a client's sun never
 * counts a draft deliverable it cannot see.
 */
export const PHASES = ["Dawn", "Rise", "Noon", "Radiate"] as const;
export const SERVICES = ["media", "pr", "ai", "software", "design", "strategy", "content"] as const;
export type Service = (typeof SERVICES)[number];

export const phaseOf = (ray: number) => PHASES[Math.floor((ray - 1) / 3)]!;
export const missionLabel = (no: number | null, name: string) =>
  `MISSION ${String(no ?? 0).padStart(3, "0")} — ${name.toUpperCase()}`;

export interface Ray {
  ray: number;
  phase: (typeof PHASES)[number];
  milestoneId: string;
  title: string;
  service: Service | null;
  long: boolean;
  lit: boolean;
  litAt: string | null;
  dueOn: string;
  deliverable: { id: string; title: string; status: string } | null;
}

export interface Sun {
  projectId: string;
  name: string;
  status: string;
  missionNo: number | null;
  missionLabel: string;
  coreLit: boolean;
  contractSignedOn: string | null;
  coreServices: Service[];
  rays: Ray[];
  raysLit: number;
  raysTotal: number;
  complete: boolean;
  lastDelivery: { ray: number; title: string; at: string | null } | null;
  nextStep: { ray: number; title: string; dueOn: string } | null;
}

const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const parseServices = (v: unknown): Service[] => {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? (JSON.parse(v) as unknown[]) : [];
  return arr.filter((x): x is Service => SERVICES.includes(x as Service));
};

@Injectable()
export class SunService {
  /** Every sun the caller can see in the current organization. */
  async all(): Promise<Sun[]> {
    return readInTenant(async () => {
      const projects = await workspaceDb().selectFrom("workspace_projects").select("id").orderBy("mission_no").execute();
      const out: Sun[] = [];
      for (const p of projects) out.push(await this.compute(p.id));
      return out;
    });
  }

  async forProject(projectId: string): Promise<Sun> {
    return readInTenant(() => this.compute(projectId));
  }

  /** Compute on the caller's transaction (RLS applies). */
  async compute(projectId: string): Promise<Sun> {
    const db = workspaceDb();
    const p = await db.selectFrom("workspace_projects").selectAll().where("id", "=", projectId).executeTakeFirst();
    if (!p) throw NotFound("workspace.project_not_found", "Project not found.");

    const rows = await db
      .selectFrom("workspace_milestones as m")
      .leftJoin("workspace_deliverables as d", (j) => j.onRef("d.organization_id", "=", "m.organization_id").onRef("d.id", "=", "m.deliverable_id"))
      .select(["m.id", "m.ray", "m.title", "m.service", "m.due_on", "m.completed_at", "m.deliverable_id", "d.title as d_title", "d.status as d_status", "d.updated_at as d_updated_at"])
      .where("m.project_id", "=", projectId)
      .where("m.ray", "is not", null)
      .orderBy("m.ray")
      .execute();

    const core = parseServices(p.core_services);
    const today = new Date().toISOString().slice(0, 10);
    const signed = iso(p.contract_signed_on)?.slice(0, 10) ?? null;

    const rays: Ray[] = rows.map((r) => {
      const ray = Number(r.ray);
      // A ray tied to a deliverable lights only when that deliverable has shipped; the client may not see a draft.
      const hasDeliverable = r.deliverable_id != null;
      const visible = hasDeliverable && r.d_status != null;
      const lit = hasDeliverable ? r.d_status === "approved" : r.completed_at != null;
      return {
        ray,
        phase: phaseOf(ray),
        milestoneId: r.id,
        title: r.title,
        service: (r.service as Service | null) ?? null,
        long: r.service != null && core.includes(r.service as Service),
        lit,
        litAt: lit ? iso(hasDeliverable ? r.d_updated_at : r.completed_at) : null,
        dueOn: iso(r.due_on)!.slice(0, 10),
        deliverable: visible ? { id: r.deliverable_id!, title: r.d_title!, status: r.d_status! } : null,
      };
    });

    const lit = rays.filter((r) => r.lit);
    const last = [...lit].sort((a, b) => (b.litAt ?? "").localeCompare(a.litAt ?? ""))[0];
    const next = rays.find((r) => !r.lit);
    const coreLit = signed != null && signed <= today;
    return {
      projectId: p.id,
      name: p.name,
      status: p.status,
      missionNo: p.mission_no,
      missionLabel: missionLabel(p.mission_no, p.name),
      coreLit,
      contractSignedOn: signed,
      coreServices: core,
      rays,
      raysLit: lit.length,
      raysTotal: rays.length,
      complete: coreLit && lit.length === 12,
      lastDelivery: last ? { ray: last.ray, title: last.title, at: last.litAt } : null,
      nextStep: next ? { ray: next.ray, title: next.title, dueOn: next.dueOn } : null,
    };
  }

  /**
   * After something that can light a ray (a deliverable approved, a milestone completed), record which rays
   * lit and, the first time all twelve are lit, announce the completed sun. Runs on the caller's transaction.
   */
  async announce(projectId: string, actorId: string, litRays: { ray: number; title: string }[]): Promise<void> {
    for (const r of litRays) {
      await recordActivity({ projectId, actorId, kind: "ray_lit", text: `Ray ${r.ray} lit (${phaseOf(r.ray)}): ${r.title}.` });
    }
    if (litRays.length === 0) return;
    const sun = await this.compute(projectId);
    if (!sun.complete) return;
    const already = await workspaceDb()
      .selectFrom("workspace_activity")
      .select("id")
      .where("project_id", "=", projectId)
      .where("kind", "=", "sun_complete")
      .executeTakeFirst();
    if (!already) await recordActivity({ projectId, actorId, kind: "sun_complete", text: "A new sun is lit. All twelve rays are complete." });
  }
}
