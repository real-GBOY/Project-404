import pg from "pg";

/**
 * Replaces Core's `kernel/db/pool.ts` in the Worker bundle (build.mjs swaps the module).
 *
 * Workers cannot share I/O objects (sockets) between requests, so a process-wide pg.Pool would
 * break on the second request. Hyperdrive already pools connections close to the database, so
 * the Worker opens one short-lived client per checkout and closes it on release. Kysely only
 * ever calls `pool.connect()` / `client.release()` / `pool.end()`, which is all this provides.
 *
 * Two roles, as in Core: "app" (auric_app, subject to RLS) via the HYPERDRIVE binding and
 * "system" (auric_system, BYPASSRLS) via HYPERDRIVE_SYSTEM. Without HYPERDRIVE_SYSTEM both use
 * HYPERDRIVE (single-role databases, like local development).
 */

// Same type parsing as Core's pool.ts: int8 as number.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

let edgeEnv = null;

/** Called by the Worker at the start of every fetch / scheduled event. */
export function setEdgeEnv(env) {
  edgeEnv = env;
}

function connectionStringFor(kind) {
  if (!edgeEnv?.HYPERDRIVE) throw new Error("The HYPERDRIVE binding is not configured for this Worker.");
  const binding = kind === "system" && edgeEnv.HYPERDRIVE_SYSTEM ? edgeEnv.HYPERDRIVE_SYSTEM : edgeEnv.HYPERDRIVE;
  return binding.connectionString;
}

class EdgePool {
  constructor(kind) {
    this.kind = kind;
  }
  async connect() {
    const client = new pg.Client({ connectionString: connectionStringFor(this.kind) });
    await client.connect();
    client.release = () => {
      client.end().catch(() => undefined);
    };
    return client;
  }
  on() {
    return this;
  }
  async end() {}
}

const pools = new Map();

export function getPool(kind = "app") {
  let pool = pools.get(kind);
  if (!pool) {
    pool = new EdgePool(kind);
    pools.set(kind, pool);
  }
  return pool;
}

export async function closePool() {
  pools.clear();
}
