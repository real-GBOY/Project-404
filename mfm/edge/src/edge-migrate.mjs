/**
 * Replaces Core's `kernel/db/migrate.ts` in the Worker bundle. Core's version shells out to the
 * Prisma CLI, which cannot run on Workers. Migrations are a release step run from a machine
 * (`npm run migrate` in mfm/backend against the target database), never at Worker boot.
 */
const refuse = async () => {
  throw new Error("Migrations do not run inside the Worker. Run `npm run migrate` from mfm/backend as a release step.");
};
export const migrateToLatest = refuse;
export const migrationStatus = refuse;
