import { createPrefixedId } from "@core/kernel/id.js";

/** Prefixed identifiers for Workspace rows, minted with Core's `createPrefixedId`. */
export type WorkspaceIdPrefix =
  | "wpr" // project
  | "wpm" // project team assignment
  | "wms" // milestone
  | "wup" // update
  | "wcl" // company (registry row)
  | "wiv"; // invitation

export const workspaceId = (prefix: WorkspaceIdPrefix): string => createPrefixedId(prefix);
