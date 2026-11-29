import { MFM_PERMISSIONS } from "@mfm/mfm/permissions.js";
import { permKey, type RoleSeed } from "./rbac.js";

/**
 * The business roles MFM seeds into Core RBAC. Roles are global; only `user_roles` assignments
 * are tenant-scoped (docs/tenancy.md). Core's `/api/rbac` routes are not exposed by MFM (see route-gate.middleware.ts); roles are assigned through `/api/mfm/team`.
 * Nothing in the domain branches on a role key, only on permissions.
 */

const all = MFM_PERMISSIONS.map(permKey);
const known = new Set(all);
const has = (...keys: string[]): string[] => {
  for (const k of keys) if (!known.has(k)) throw new Error(`roles.ts references unknown MFM permission "${k}"`);
  return keys;
};

/** Core permissions the workspace admin needs for team, roles, audit and files. */
const CORE_ADMIN_KEYS = [
  "read:role",
  "manage:role",
  "assign:role",
  "read:organization",
  "update:organization",
  "manage_members:organization",
  "read:audit_log",
  "upload:file",
  "read:file",
  "delete:file",
];
/** Core file permissions anyone who uploads media needs (MFM media sits on Core files). */
const CORE_FILE_KEYS = ["upload:file", "read:file"];

const READ_CONTENT = has("read:mfm_dashboard", "read:mfm_article", "read:mfm_page", "read:mfm_media");

export const MFM_ROLES: RoleSeed[] = [
  {
    key: "mfm_owner",
    name: "MFM Owner / Workspace Admin",
    description: "Full access to the workspace: content, publishing, team, roles and settings.",
    permissionKeys: [...all, ...CORE_ADMIN_KEYS],
  },
  {
    key: "mfm_managing_editor",
    name: "Managing Editor",
    description: "Creates, edits, reviews, approves, schedules and publishes all website content.",
    permissionKeys: [...all.filter((k) => k !== "manage:mfm_settings"), ...CORE_FILE_KEYS, "read:audit_log"],
  },
  {
    key: "mfm_editor",
    name: "Editor",
    description: "Creates and edits any content and submits it for review; cannot approve or publish.",
    permissionKeys: [
      ...READ_CONTENT,
      ...has(
        "create:mfm_article",
        "update:mfm_article",
        "update_any:mfm_article",
        "submit:mfm_article",
        "update:mfm_page",
        "manage:mfm_taxonomy",
        "upload:mfm_media",
        "update:mfm_media",
        "manage:mfm_seo",
      ),
      ...CORE_FILE_KEYS,
    ],
  },
  {
    key: "mfm_author",
    name: "Author",
    description: "Writes and edits their own drafts and submits them for review.",
    permissionKeys: [
      ...READ_CONTENT,
      ...has("create:mfm_article", "update:mfm_article", "submit:mfm_article", "upload:mfm_media"),
      ...CORE_FILE_KEYS,
    ],
  },
  {
    key: "mfm_reviewer",
    name: "Reviewer",
    description: "Reviews submitted articles: approves them or requests changes.",
    permissionKeys: [...READ_CONTENT, ...has("review:mfm_article", "read:mfm_analytics")],
  },
  {
    key: "mfm_viewer",
    name: "Viewer / Analyst",
    description: "Read-only access to content and analytics.",
    permissionKeys: [...READ_CONTENT, ...has("read:mfm_analytics")],
  },
];
