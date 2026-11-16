import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const date = z.string().date();
const optionalText = (max: number) => z.string().trim().max(max);

// ── Companies and people ────────────────────────────────────────────────────
export const createCompanySchema = z.object({
  name: text(200),
  website: optionalText(300).optional(),
  contactEmail: z.union([z.string().trim().email(), z.literal("")]).optional(),
  phone: optionalText(60).optional(),
  notes: optionalText(5000).optional(),
});
export const updateCompanySchema = createCompanySchema.partial().extend({ status: z.enum(["active", "paused", "archived"]).optional() });
export const invitePersonSchema = z.object({ name: text(120), email: z.string().trim().email().max(200) });
export const inviteStaffSchema = invitePersonSchema.extend({ role: z.enum(["workspace_admin", "team_member"]) });
export const updateStaffSchema = z.object({ role: z.enum(["workspace_admin", "team_member"]).optional(), active: z.boolean().optional() });
export const setActiveSchema = z.object({ active: z.boolean() });
export const acceptInvitationSchema = z.object({ password: z.string().min(12).max(200) });

// ── Projects ────────────────────────────────────────────────────────────────
const kind = z.enum(["video", "design", "content", "website", "app", "system", "strategy", "other"]);
const status = z.enum(["planning", "in_progress", "on_hold", "completed"]);
const progress = z.number().int().min(0).max(100);
export const createProjectSchema = z.object({
  companyId: z.string().min(1),
  name: text(200),
  description: optionalText(2000).optional(),
  overview: optionalText(10000).optional(),
  kind: kind.optional(),
  status: status.optional(),
  progressPct: progress.optional(),
  startOn: date.nullish(),
  dueOn: date.nullish(),
});
export const updateProjectSchema = createProjectSchema.omit({ companyId: true }).partial();
export const assignSchema = z.object({ userId: z.string().min(1), responsibility: text(120) });
export const createMilestoneSchema = z.object({ title: text(200), dueOn: date });
export const updateMilestoneSchema = z.object({ title: text(200), dueOn: date, done: z.boolean() }).partial();
export const postUpdateSchema = z.object({ title: text(200), body: text(10000), visibleToClient: z.boolean().default(false) });

export type CreateCompanyBody = z.infer<typeof createCompanySchema>;
export type UpdateCompanyBody = z.infer<typeof updateCompanySchema>;
export type InvitePersonBody = z.infer<typeof invitePersonSchema>;
export type InviteStaffBody = z.infer<typeof inviteStaffSchema>;
export type UpdateStaffBody = z.infer<typeof updateStaffSchema>;
export type CreateProjectBody = z.infer<typeof createProjectSchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectSchema>;
export type PostUpdateBody = z.infer<typeof postUpdateSchema>;
