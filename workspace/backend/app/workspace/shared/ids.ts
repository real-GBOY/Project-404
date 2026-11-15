import { createPrefixedId } from "@core/kernel/id.js";

/** Prefixed identifiers for Workspace rows, minted with Core's `createPrefixedId`. */
export type WorkspaceIdPrefix =
  | "wpr" // project
  | "wpm" // project member
  | "wph" // phase
  | "wms" // milestone
  | "wtk" // task
  | "wrq" // request
  | "wre" // request event
  | "wdl" // deliverable
  | "wdv" // deliverable version
  | "wdd" // deliverable decision
  | "wup" // update
  | "wac" // activity
  | "wcl" // client
  | "wnt" // internal note
  | "wdr"; // directory row

export const workspaceId = (prefix: WorkspaceIdPrefix): string => createPrefixedId(prefix);
