import pg from "pg";

/**
 * Return PostgreSQL DATE columns (OID 1082) as plain `YYYY-MM-DD` strings. By default `pg` turns them into a
 * JS Date at local midnight, which serialises to the previous day for anyone east of UTC. Calendar dates in
 * Workspace (project start/due, phases, milestones, tasks) are dates, not instants.
 */
pg.types.setTypeParser(1082, (value: string) => value);
