import { Injectable } from "@nestjs/common";
import { sql } from "kysely";
import { currentExecutor } from "@core/kernel/db/db.js";
import { runAsSystem } from "@core/kernel/logging/context.js";
import type { Principal } from "@core/http/principal.js";
import { can } from "./support.js";

/**
 * Which clients may this staff member see in AURIC's own organization (registry, directory, private notes)?
 * Administrators (who can create clients) see all of them. Everyone else sees only the clients they have been
 * explicitly given access to, so a project manager on one client cannot browse another client's details.
 * `null` means "all".
 */
@Injectable()
export class ClientScope {
  async visible(p: Principal): Promise<Set<string> | null> {
    if (can(p, "create:client") || can(p, "*:*")) return null;
    return runAsSystem(async () => {
      const r = await sql<{ id: string }>`
        select o.id
          from organization_members m
          join organizations o on o.id = m.organization_id
         where m.user_id = ${p.userId}
           and coalesce(o.settings ->> 'workspaceKind', 'client') <> 'internal'`.execute(currentExecutor());
      return new Set(r.rows.map((x) => x.id));
    });
  }
}
