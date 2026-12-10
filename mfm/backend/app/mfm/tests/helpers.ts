import { Test, type TestingModule } from "@nestjs/testing";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "@mfm/app.module.js";
import { AppSeedService } from "@mfm/seed.js";
import { CLOCK, REQUIRE_EMAIL_VERIFICATION, WORKER_AUTOSTART } from "@core/kernel/tokens.js";
import type { Clock } from "@core/kernel/clock.js";
import { applyTestConfig, asSystem, asUser, get, hasTestDb, resetSchema, TEST_DATABASE_URL } from "@core/tests/helpers.js";
import { IdentityService } from "@core/identity/application/identity-service.js";
import { OrganizationService } from "@core/organizations/application/organization-service.js";
import { RbacService } from "@core/rbac/application/rbac-service.js";
import { withContext } from "@core/kernel/logging/context.js";
import { migrateToLatest } from "../../../scripts/migrate.js";

export { asSystem, asUser, get, hasTestDb };

/**
 * Boots the whole MFM app for an integration test: resets and migrates MFM's own schema (Core
 * baseline + mfm migration) on the throwaway database in AURIC_TEST_DATABASE_URL, then runs the
 * layered seed (Core RBAC + MFM permissions/roles). Mirrors Atlas's createRealestateTestApp.
 * Point AURIC_TEST_DATABASE_URL at an MFM-only database (e.g. mfm_test): the schema is dropped.
 */
export async function createMfmTestApp(opts: { clock?: Clock; http: true }): Promise<TestingModule & { http: NestFastifyApplication }>;
export async function createMfmTestApp(opts?: { clock?: Clock; http?: false }): Promise<TestingModule>;
export async function createMfmTestApp(opts: { clock?: Clock; http?: boolean } = {}): Promise<TestingModule> {
  applyTestConfig();
  await resetSchema();
  await migrateToLatest(TEST_DATABASE_URL);
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(WORKER_AUTOSTART)
    .useValue(false)
    .overrideProvider(REQUIRE_EMAIL_VERIFICATION)
    .useValue(false);
  if (opts.clock) builder.overrideProvider(CLOCK).useValue(opts.clock);
  const moduleRef = await builder.compile();
  if (opts.http) {
    // Build the HTTP app BEFORE any init, so lifecycle hooks (event handler registration) run once.
    const http = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    http.setGlobalPrefix("api");
    await http.init();
    await http.getHttpAdapter().getInstance().ready();
    await get<AppSeedService>(moduleRef, AppSeedService).seed();
    return Object.assign(moduleRef, { http });
  }
  await moduleRef.init();
  await get<AppSeedService>(moduleRef, AppSeedService).seed();
  return moduleRef;
}

export interface SeededOrg {
  orgId: string;
  ownerId: string;
}

let seq = 0;

/** Register a user, create their organization and make them the MFM workspace owner. */
export async function seedOrg(app: TestingModule, name: string): Promise<SeededOrg> {
  const identity = get<IdentityService>(app, IdentityService);
  const orgs = get<OrganizationService>(app, OrganizationService);
  const rbac = get<RbacService>(app, RbacService);
  const owner = await identity.register({
    email: `owner+${Date.now()}-${seq++}@mfm.test`,
    password: "correct horse battery staple",
    displayName: "Workspace Owner",
  });
  const org = await orgs.createOrganization({ name, createdBy: owner.id });
  await asSystem(() => rbac.assignRole(owner.id, "mfm_owner", owner.id, org.id));
  return { orgId: org.id, ownerId: owner.id };
}

/** Register a teammate, add them to the organization and grant one MFM role. */
export async function seedMember(app: TestingModule, org: SeededOrg, roleKey: string): Promise<string> {
  const identity = get<IdentityService>(app, IdentityService);
  const orgs = get<OrganizationService>(app, OrganizationService);
  const rbac = get<RbacService>(app, RbacService);
  const user = await identity.register({
    email: `${roleKey}+${Date.now()}-${seq++}@mfm.test`,
    password: "correct horse battery staple",
    displayName: roleKey,
  });
  await asUser(org.ownerId, org.orgId, () => orgs.addMember({ organizationId: org.orgId, userId: user.id, actorId: org.ownerId }));
  await asSystem(() => rbac.assignRole(user.id, roleKey, org.ownerId, org.orgId));
  return user.id;
}

/** A tiny valid rich-text document. */
export const doc = (text: string) => ({ type: "doc" as const, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** Run a use case as a member of an organization (sets the tenant like JwtAuthGuard does). */
export const as = <T>(userId: string, org: SeededOrg, fn: () => Promise<T>) => withContext({ userId, organizationId: org.orgId }, fn);

/** A clock tests can move forward. */
export function testClock(start = new Date("2026-12-01T09:00:00Z")) {
  let now = start;
  return { now: () => now, set: (d: Date) => (now = d), advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}
