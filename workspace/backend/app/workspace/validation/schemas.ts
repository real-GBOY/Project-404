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
const staffRole = z.enum(["workspace_admin", "project_manager", "team_member"]);
const expiresInDays = z.number().int().min(1).max(30).optional();
export const invitePersonSchema = z.object({ name: text(120), email: z.string().trim().email().max(200), expiresInDays });
export const inviteStaffSchema = invitePersonSchema.extend({ role: staffRole, projectIds: z.array(z.string().min(1)).max(200).optional() });
export const updateStaffSchema = z.object({ role: staffRole.optional(), active: z.boolean().optional() });
export const managerProjectsSchema = z.union([z.object({ all: z.literal(true) }), z.object({ projectIds: z.array(z.string().min(1)).min(1).max(500) })]);
export const setActiveSchema = z.object({ active: z.boolean() });
export const acceptInvitationSchema = z.object({ password: z.string().min(12).max(200) });

// ── Projects ────────────────────────────────────────────────────────────────
const kind = z.enum(["video", "design", "content", "website", "app", "system", "strategy", "other"]);
const status = z.enum(["planning", "in_progress", "on_hold", "completed", "archived"]);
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
  managerId: z.string().min(1).nullish(),
});
export const updateProjectSchema = createProjectSchema.omit({ companyId: true, managerId: true }).partial();
export const setManagerSchema = z.object({ managerId: z.string().min(1).nullable() });
export const assignSchema = z.object({ userId: z.string().min(1), responsibility: text(120) });
export const createMilestoneSchema = z.object({ title: text(200), dueOn: date });
export const updateMilestoneSchema = z.object({ title: text(200), dueOn: date, done: z.boolean() }).partial();
export const postUpdateSchema = z.object({ title: text(200), body: text(10000), visibleToClient: z.boolean().default(false) });

// ── Tasks ───────────────────────────────────────────────────────────────────
const priority = z.enum(["low", "normal", "high", "urgent"]);
const taskStatus = z.enum(["todo", "in_progress", "in_review", "revision_needed", "completed"]);
export const createTaskSchema = z.object({
  title: text(200),
  description: optionalText(10000).optional(),
  assigneeId: z.string().min(1).nullish(),
  priority: priority.optional(),
  dueOn: date.nullish(),
});
export const updateTaskSchema = createTaskSchema.partial();
export const taskStatusSchema = z.object({ status: taskStatus });
export const submitTaskSchema = z.object({ note: optionalText(5000).default("") });
export const reviewTaskSchema = z.object({ decision: z.enum(["approve", "revise"]), note: optionalText(5000).default("") });
export const commentSchema = z.object({ body: text(5000) });
export const taskQuerySchema = z.object({ projectId: z.string().optional(), mine: z.enum(["1", "true"]).optional(), status: taskStatus.optional() });

// ── Files and deliverables ──────────────────────────────────────────────────
export const fileVisibilitySchema = z.object({ visibility: z.enum(["internal", "client"]) });
/** Editing a file: anything not sent stays as it is; null detaches it from a milestone or task. */
export const updateFileSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(2000).optional(),
    visibility: z.enum(["internal", "client"]).optional(),
    milestoneId: z.string().min(1).max(64).nullable().optional(),
    taskId: z.string().min(1).max(64).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export type UpdateFileBody = z.infer<typeof updateFileSchema>;
export const fileQuerySchema = z.object({ projectId: z.string().optional(), visibility: z.enum(["internal", "client", "deliverable"]).optional() });
export const createDeliverableSchema = z.object({ title: text(200), description: optionalText(5000).optional() });
export const addVersionSchema = z
  .object({ fileId: z.string().min(1).optional(), linkUrl: z.string().trim().url().max(1000).refine((u) => /^https?:\/\//i.test(u), "Use an http(s) link.").optional(), note: optionalText(2000).optional() })
  .refine((v) => !!v.fileId || !!v.linkUrl, "Attach a file or a link.");
export const feedbackSchema = z.object({ decision: z.enum(["comment", "approved", "changes_requested"]), body: optionalText(5000).optional() });
export const projectQuerySchema = z.object({ projectId: z.string().optional() });

// ── Client requests ─────────────────────────────────────────────────────────
export const createRequestSchema = z.object({
  kind: z.enum(["new_service", "project", "revision"]),
  title: text(200),
  body: optionalText(10000).optional(),
  projectId: z.string().min(1).optional(),
  deliverableId: z.string().min(1).optional(),
});
export const reviewRequestSchema = z.object({ status: z.enum(["under_review", "approved", "rejected"]), note: optionalText(2000).optional() });
export const convertRequestSchema = z.object({ title: text(200).optional(), assigneeId: z.string().min(1).nullish(), priority: priority.optional(), dueOn: date.nullish() });
export const requestQuerySchema = z.object({ projectId: z.string().optional(), status: z.enum(["submitted", "under_review", "approved", "rejected", "converted"]).optional() });

export type CreateCompanyBody = z.infer<typeof createCompanySchema>;
export type UpdateCompanyBody = z.infer<typeof updateCompanySchema>;
export type InvitePersonBody = z.infer<typeof invitePersonSchema>;
export type InviteStaffBody = z.infer<typeof inviteStaffSchema>;
export type UpdateStaffBody = z.infer<typeof updateStaffSchema>;
export type CreateProjectBody = z.infer<typeof createProjectSchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectSchema>;
export type PostUpdateBody = z.infer<typeof postUpdateSchema>;
export type CreateTaskBody = z.infer<typeof createTaskSchema>;
export type UpdateTaskBody = z.infer<typeof updateTaskSchema>;
export type CreateRequestBody = z.infer<typeof createRequestSchema>;
export type ConvertRequestBody = z.infer<typeof convertRequestSchema>;

// ── Calendar ─────────────────────────────────────────────────────────────────
export const calendarQuerySchema = z.object({ from: date, to: date });

// ── Time tracking ───────────────────────────────────────────────────────────
const minutes = z.coerce.number().int().min(1, "At least one minute.").max(1440, "At most 24 hours in one entry.");
export const timeQuerySchema = z.object({
  projectId: z.string().optional(),
  taskId: z.string().optional(),
  userId: z.string().optional(),
  from: date.optional(),
  to: date.optional(),
  unbilled: z.enum(["1", "true"]).optional(),
});
export const startTimerSchema = z.object({ projectId: z.string().min(1), taskId: z.string().min(1).nullable().optional(), note: z.string().max(2000).optional(), billable: z.boolean().optional() }).strict();
export const logTimeSchema = z
  .object({ projectId: z.string().min(1), taskId: z.string().min(1).nullable().optional(), workDate: date, minutes, note: z.string().max(2000).optional(), billable: z.boolean().optional(), userId: z.string().min(1).optional() })
  .strict();
export const updateTimeSchema = z
  .object({ taskId: z.string().min(1).nullable().optional(), workDate: date.optional(), minutes: minutes.optional(), note: z.string().max(2000).optional(), billable: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export type StartTimerBody = z.infer<typeof startTimerSchema>;
export type LogTimeBody = z.infer<typeof logTimeSchema>;
export type UpdateTimeBody = z.infer<typeof updateTimeSchema>;

// ── Invoices ────────────────────────────────────────────────────────────────
const currency = z.enum(["EGP", "USD", "EUR", "SAR", "AED"]);
const money = z.coerce.number().min(0).max(100_000_000);
export const invoiceQuerySchema = z.object({ companyId: z.string().optional(), status: z.enum(["draft", "sent", "paid", "void"]).optional() });
export const createInvoiceSchema = z
  .object({ companyId: z.string().min(1), projectId: z.string().min(1).nullable().optional(), currency: currency.optional(), taxRate: z.coerce.number().min(0).max(100).optional(), issueDate: date.optional(), dueDate: date.optional(), notes: z.string().max(4000).optional() })
  .strict()
  .refine((v) => !v.issueDate || !v.dueDate || v.dueDate >= v.issueDate, { message: "The due date can't be before the issue date.", path: ["dueDate"] });
export const updateInvoiceSchema = z
  .object({ projectId: z.string().min(1).nullable().optional(), currency: currency.optional(), taxRate: z.coerce.number().min(0).max(100).optional(), issueDate: date.optional(), dueDate: date.optional(), notes: z.string().max(4000).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export const invoiceItemSchema = z.object({ description: z.string().trim().min(1).max(500), quantity: z.coerce.number().positive().max(100_000), unitPrice: money }).strict();
export const updateInvoiceItemSchema = z
  .object({ description: z.string().trim().min(1).max(500).optional(), quantity: z.coerce.number().positive().max(100_000).optional(), unitPrice: money.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export const billableTimeQuerySchema = z.object({ projectId: z.string().optional(), from: date.optional(), to: date.optional() });
export const billTimeSchema = z.object({ entryIds: z.array(z.string().min(1)).min(1).max(1000), hourlyRate: money }).strict();
export type CreateInvoiceBody = z.infer<typeof createInvoiceSchema>;
export type UpdateInvoiceBody = z.infer<typeof updateInvoiceSchema>;
export type InvoiceItemBody = z.infer<typeof invoiceItemSchema>;
export type UpdateInvoiceItemBody = z.infer<typeof updateInvoiceItemSchema>;
export type BillTimeBody = z.infer<typeof billTimeSchema>;

// ── Approvals by email link ──────────────────────────────────────────────────
export const approvalDecisionSchema = z.object({ decision: z.enum(["approved", "changes_requested"]), comment: z.string().max(5000).optional() }).strict();
export type ApprovalDecisionBody = z.infer<typeof approvalDecisionSchema>;

// ── Own password ─────────────────────────────────────────────────────────────
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(12, "Choose a password of at least 12 characters.").max(200),
  })
  .strict()
  .refine((b) => b.newPassword !== b.currentPassword, { message: "The new password must be different.", path: ["newPassword"] });
export type ChangePasswordBody = z.infer<typeof changePasswordSchema>;
