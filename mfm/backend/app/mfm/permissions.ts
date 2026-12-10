import type { PermissionDefinition } from "@mfm/mfm/shared/rbac.js";

/**
 * Every permission MFM contributes to Core RBAC (`"<action>:<resource>"`). Seeded on boot by
 * `AppSeedService`. The brief's dotted names map one to one, e.g. `mfm.articles.publish` is
 * `publish:mfm_article`. Domain code checks permissions, never role keys.
 *
 * Ownership rule: `update:mfm_article` lets a user edit articles they author;
 * `update_any:mfm_article` lets them edit anyone's. The use cases enforce that distinction.
 */
export const MFM_PERMISSIONS: PermissionDefinition[] = [
  { action: "read", resource: "mfm_dashboard", description: "Open the MFM Workspace overview" },

  { action: "read", resource: "mfm_article", description: "View articles and their history" },
  { action: "create", resource: "mfm_article", description: "Create article drafts" },
  { action: "update", resource: "mfm_article", description: "Edit articles you author" },
  { action: "update_any", resource: "mfm_article", description: "Edit any article" },
  { action: "delete", resource: "mfm_article", description: "Archive or delete articles" },
  { action: "submit", resource: "mfm_article", description: "Submit a draft for review" },
  { action: "review", resource: "mfm_article", description: "Approve or request changes on submitted articles" },
  { action: "schedule", resource: "mfm_article", description: "Schedule approved articles" },
  { action: "publish", resource: "mfm_article", description: "Publish, unpublish and archive articles" },

  { action: "read", resource: "mfm_page", description: "View website pages" },
  { action: "create", resource: "mfm_page", description: "Create website pages" },
  { action: "update", resource: "mfm_page", description: "Edit page content and sections" },
  { action: "publish", resource: "mfm_page", description: "Publish, schedule and unpublish pages" },

  { action: "manage", resource: "mfm_taxonomy", description: "Create and edit categories and tags" },

  { action: "read", resource: "mfm_media", description: "Browse the media library" },
  { action: "upload", resource: "mfm_media", description: "Upload media" },
  { action: "update", resource: "mfm_media", description: "Edit media alt text, captions and folders" },
  { action: "delete", resource: "mfm_media", description: "Delete unused media" },

  { action: "manage", resource: "mfm_seo", description: "Edit SEO and social metadata" },
  { action: "read", resource: "mfm_analytics", description: "View content analytics and activity" },
  { action: "manage", resource: "mfm_settings", description: "Change workspace settings" },
];
