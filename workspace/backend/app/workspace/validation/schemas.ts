import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const date = z.string().date();

// ── Clients ─────────────────────────────────────────────────────────────────
export const createClientSchema = z.object({
  name: text(200),
  slug: z.string().trim().min(2).max(60).optional(),
  accountManagerId: z.string().min(1).optional(),
});
export const updateClientSchema = z
  .object({
    name: text(200),
    status: z.enum(["active", "paused", "archived"]),
    accountManagerId: z.string().min(1),
  })
  .partial();
export const addClientMemberSchema = z.object({
  userId: z.string().min(1).optional(),
  email: z.string().email().optional(),
  password: z.string().min(12).max(200).optional(),
  displayName: text(120).optional(),
  role: z.enum(["workspace_admin", "project_manager", "team_member", "client_admin", "client_member"]),
});

export const addStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12).max(200),
  displayName: text(120),
  role: z.enum(["workspace_admin", "project_manager", "team_member"]),
});

// ── Projects ────────────────────────────────────────────────────────────────
const service = z.enum(["media", "pr", "ai", "software", "design", "strategy", "content"]);
const projectKind = z.enum(["video", "design", "content", "website", "app", "system", "strategy", "other"]);
export const createProjectSchema = z.object({
  name: text(200),
  kind: projectKind.default("other"),
  summary: z.string().trim().max(2000).default(""),
  objectives: z.array(text(300)).max(20).default([]),
  startOn: date.nullish(),
  dueOn: date.nullish(),
  ownerUserId: z.string().min(1).optional(),
  contractSignedOn: date.nullish(),
  coreServices: z.array(service).max(7).default([]),
});
export const updateProjectSchema = z
  .object({
    name: text(200),
    kind: projectKind,
    summary: z.string().trim().max(2000),
    objectives: z.array(text(300)).max(20),
    status: z.enum(["on-track", "in-review", "waiting", "complete"]),
    manualProgressPct: z.number().int().min(0).max(100).nullable(),
    startOn: date.nullable(),
    dueOn: date.nullable(),
    ownerUserId: z.string().min(1),
    contractSignedOn: date.nullable(),
    coreServices: z.array(service).max(7),
  })
  .partial();
export const addTeamMemberSchema = z.object({ userId: z.string().min(1), memberRole: text(80) });

export const createPhaseSchema = z.object({
  name: text(120),
  status: z.enum(["done", "active", "next"]).default("next"),
  startsOn: date.nullish(),
  endsOn: date.nullish(),
});
export const updatePhaseSchema = createPhaseSchema.partial();
const ray = z.number().int().min(1).max(12);
export const createMilestoneSchema = z.object({
  title: text(200),
  dueOn: date,
  phaseId: z.string().min(1).nullish(),
  ray: ray.nullish(),
  service: service.nullish(),
  deliverableId: z.string().min(1).nullish(),
});
export const updateMilestoneSchema = z
  .object({
    title: text(200),
    dueOn: date,
    phaseId: z.string().min(1).nullable(),
    completed: z.boolean(),
    ray: ray.nullable(),
    service: service.nullable(),
    deliverableId: z.string().min(1).nullable(),
  })
  .partial();
export const createTaskSchema = z.object({
  title: text(300),
  phaseId: z.string().min(1).nullish(),
  ownerUserId: z.string().min(1).nullish(),
  dueOn: date.nullish(),
  clientVisible: z.boolean().default(true),
});
export const updateTaskSchema = z
  .object({
    title: text(300),
    phaseId: z.string().min(1).nullable(),
    ownerUserId: z.string().min(1).nullable(),
    dueOn: date.nullable(),
    clientVisible: z.boolean(),
    completed: z.boolean(),
  })
  .partial();

// ── Requests ────────────────────────────────────────────────────────────────
export const createRequestSchema = z.object({
  projectId: z.string().min(1),
  type: z.enum(["revision", "new_task", "extra_service", "support"]),
  title: text(300),
  details: z.string().trim().max(5000).default(""),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  preferredOn: date.nullish(),
});
export const listRequestsQuery = z.object({
  projectId: z.string().optional(),
  status: z.enum(["submitted", "in_review", "awaiting_client", "in_progress", "done", "declined", "cancelled"]).optional(),
});
export const triageRequestSchema = z.object({ scopeImpact: z.enum(["none", "confirmed"]), note: z.string().trim().max(2000).optional() });
export const decideRequestSchema = z.object({ decision: z.enum(["approved", "declined"]), note: z.string().trim().max(2000).optional() });
export const requestStatusSchema = z.object({
  status: z.enum(["in_review", "awaiting_client", "in_progress", "done"]),
  note: z.string().trim().max(2000).optional(),
});
export const assignRequestSchema = z.object({ ownerUserId: z.string().min(1).nullable() });

// ── Deliverables ────────────────────────────────────────────────────────────
const versionAsset = z.object({
  fileId: z.string().min(1).optional(),
  externalUrl: z.string().url().max(2000).optional(),
  note: z.string().trim().max(2000).default(""),
});
const needsAsset = (v: { fileId?: string | undefined; externalUrl?: string | undefined }) => Boolean(v.fileId || v.externalUrl);
export const createDeliverableSchema = z.object({
  projectId: z.string().min(1),
  title: text(300),
  kind: z.enum(["video", "design", "document", "build", "other"]).default("other"),
  firstVersion: versionAsset.refine(needsAsset, "A version needs a file or a link.").optional(),
});
export const addVersionSchema = versionAsset.refine(needsAsset, "A version needs a file or a link.");
export const listDeliverablesQuery = z.object({
  projectId: z.string().optional(),
  status: z.enum(["draft", "awaiting", "approved", "changes"]).optional(),
});
export const decideDeliverableSchema = z
  .object({
    decision: z.enum(["approved", "changes_requested"]),
    comment: z.string().trim().max(5000).default(""),
  })
  .refine((v) => v.decision === "approved" || v.comment.length > 0, {
    path: ["comment"],
    message: "Say what needs to change.",
  });

// ── Updates ─────────────────────────────────────────────────────────────────
export const createUpdateSchema = z.object({ projectId: z.string().min(1), title: text(300), body: text(10000) });
export const editUpdateSchema = z.object({ title: text(300), body: text(10000) }).partial();
export const listByProjectQuery = z.object({ projectId: z.string().optional() });

// ── Internal notes ──────────────────────────────────────────────────────────
export const createNoteSchema = z.object({
  clientOrganizationId: z.string().min(1),
  projectId: z.string().min(1).nullish(),
  subjectType: z.enum(["client", "project", "request", "deliverable"]),
  subjectId: z.string().min(1),
  body: text(10000),
  pinned: z.boolean().default(false),
});
export const editNoteSchema = z.object({ body: text(10000), pinned: z.boolean() }).partial();
export const listNotesQuery = z.object({
  clientOrganizationId: z.string().optional(),
  subjectType: z.enum(["client", "project", "request", "deliverable"]).optional(),
  subjectId: z.string().optional(),
});

export type CreateClientBody = z.infer<typeof createClientSchema>;
export type UpdateClientBody = z.infer<typeof updateClientSchema>;
export type AddStaffBody = z.infer<typeof addStaffSchema>;
export type AddClientMemberBody = z.infer<typeof addClientMemberSchema>;
export type CreateProjectBody = z.infer<typeof createProjectSchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectSchema>;
export type CreatePhaseBody = z.infer<typeof createPhaseSchema>;
export type UpdatePhaseBody = z.infer<typeof updatePhaseSchema>;
export type CreateMilestoneBody = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneBody = z.infer<typeof updateMilestoneSchema>;
export type CreateTaskBody = z.infer<typeof createTaskSchema>;
export type UpdateTaskBody = z.infer<typeof updateTaskSchema>;
export type CreateRequestBody = z.infer<typeof createRequestSchema>;
export type CreateDeliverableBody = z.infer<typeof createDeliverableSchema>;
export type AddVersionBody = z.infer<typeof addVersionSchema>;
export type CreateNoteBody = z.infer<typeof createNoteSchema>;
