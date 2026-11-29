import { currentExecutor } from "@core/kernel/db/db.js";
import type { MfmTables } from "./schema.js";

/**
 * Typed access to MFM's own tables on top of Core's ambient executor/transaction, exactly like
 * Atlas's `realestateDb()`: `.withTables<MfmTables>()` widens the SAME Kysely instance/transaction,
 * so an MFM write and Core's AUDIT_LOGGER / EVENT_BUS calls share one Postgres transaction.
 */
export function mfmDb() {
  return currentExecutor().withTables<MfmTables>();
}
