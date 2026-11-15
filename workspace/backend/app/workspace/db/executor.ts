import { currentExecutor } from "@core/kernel/db/db.js";
import type { WorkspaceTables } from "./schema.js";

/**
 * Typed access to Workspace's own tables, layered on Core's ambient executor/transaction
 * (`currentExecutor()`), exactly as `atlas/backend/app/realestate/db/executor.ts` does.
 * `.withTables<WorkspaceTables>()` widens the SAME underlying Kysely instance/transaction, so a write
 * through `workspaceDb()` and one through `AUDIT_LOGGER.record()` / `EVENT_BUS.publish()` inside
 * `uow.transaction(...)` really do share one Postgres transaction (and one RLS context).
 */
export function workspaceDb() {
  return currentExecutor().withTables<WorkspaceTables>();
}
