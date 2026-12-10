import { createPrefixedId } from "@core/kernel/id.js";

/** Prefixed identifiers for Workspace rows, minted with Core's `createPrefixedId`. */
export type WorkspaceIdPrefix =
  | "wpr" // project
  | "wpm" // project team assignment
  | "wms" // milestone
  | "wup" // update
  | "wcl" // company (registry row)
  | "wiv" // invitation
  | "wtk" // task
  | "wtc" // task comment
  | "wfl" // project file
  | "wdl" // deliverable
  | "wdv" // deliverable version
  | "wdf" // deliverable feedback
  | "wrq" // client request
  | "wte" // time entry
  | "win" // invoice
  | "wii" // invoice line
  | "wap"; // email approval link

export const workspaceId = (prefix: WorkspaceIdPrefix): string => createPrefixedId(prefix);
