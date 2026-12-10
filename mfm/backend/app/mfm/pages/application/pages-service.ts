import { Inject, Injectable } from "@nestjs/common";
import type { IAuditLogger } from "@core/contracts/index.js";
import type { Clock } from "@core/kernel/clock.js";
import { readInTenant, type UnitOfWork } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { AccessService, type Can } from "@mfm/mfm/shared/access.js";
import { mapDbErrors, SLUG_CONFLICTS } from "@mfm/mfm/shared/db-errors.js";
import { assertSeoAllowed } from "@mfm/mfm/shared/seo.js";
import { syncMediaUsage } from "@mfm/mfm/shared/media-usage.js";
import { mediaIdsIn } from "@mfm/mfm/shared/rich-text.js";
import type { Locale } from "@mfm/mfm/shared/schemas.js";
import { isValidSlug, slugify } from "@mfm/mfm/shared/slug.js";
import { validateSection, type Locale as SectionLocale } from "../domain/sections.js";
import { PagesRepository, type PageRow, type PageSnapshot, type PageStatus } from "../infrastructure/pages-repository.js";
import type { CreatePageBody, PageLocaleInput, PageTransitionBody, SectionsBody, UpdatePageBody } from "../validation/pages.schema.js";

export type PageAction = "publish" | "schedule" | "unschedule" | "unpublish" | "archive" | "restore";

const HOME = "home";
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
/** Section ids are regenerated on every save, so compare content, not ids. */
const comparable = (s: PageSnapshot) => ({ ...s, sections: s.sections.map(({ id: _id, ...rest }) => rest) });

/**
 * Website pages: a controlled composition of typed sections. Editors (`update:mfm_page`) change
 * the working copy; publishers (`publish:mfm_page`) freeze it into a revision the public site
 * serves. Pages have no review step in the brief; articles do.
 */
@Injectable()
export class PagesService {
  constructor(
    private readonly repo: PagesRepository,
    private readonly access: AccessService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  list() {
    return readInTenant(() => this.repo.list());
  }

  get(id: string, actorId: string) {
    return readInTenant(async () => {
      const row = await this.requireRow(id);
      return this.detail(row, await this.access.for(actorId));
    });
  }

  async create(body: CreatePageBody, actorId: string) {
    const id = await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const can = await this.access.for(actorId);
          assertSeoAllowed(body.locales, can);
          const id = await this.repo.insert(body.key, body.internalTitle, actorId);
          await this.writeLocales(id, body.key, body.locales);
          await this.audit.record({ actorId, action: "mfm.page.created", resourceType: "mfm_page", resourceId: id, after: { key: body.key, internalTitle: body.internalTitle } });
          return id;
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  async update(id: string, body: UpdatePageBody, actorId: string) {
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const row = await this.requireRow(id, true);
          this.assertEditable(row);
          const can = await this.access.for(actorId);
          if (body.locales) assertSeoAllowed(body.locales, can);
          if (body.internalTitle) await this.repo.setTitle(id, body.internalTitle, actorId);
          else await this.repo.touch(id, actorId);
          if (body.removeLocales?.length) await this.repo.deleteLocales(id, body.removeLocales);
          if (body.locales) await this.writeLocales(id, row.key, body.locales, await this.repo.snapshot(id));
          const after = await this.repo.snapshot(id);
          if (!Object.keys(after.locales).length) throw ValidationError("mfm.page.no_locale", "A page needs at least one language.");
          if (body.saveRevision) await this.repo.addRevision(id, "save", after, actorId);
          await this.syncUsage(id, after);
          await this.audit.record({ actorId, action: "mfm.page.updated", resourceType: "mfm_page", resourceId: id, metadata: { fields: Object.keys(body) } });
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  /** Replace the page's sections. Drafts may be half-translated; publishing checks completeness. */
  async putSections(id: string, body: SectionsBody, actorId: string) {
    const clean = body.sections.map((s, i) => {
      const check = validateSection(s.type, s.content);
      if (!check.ok) throw ValidationError("mfm.page.invalid_section", `Section ${i + 1} (${s.type}) has problems.`, { section: i, issues: check.issues });
      return { type: s.type, visible: s.visible ?? true, variant: s.variant ?? "default", content: check.content as Record<string, unknown> };
    });
    await this.uow.transaction(async () => {
      const row = await this.requireRow(id, true);
      this.assertEditable(row);
      await this.repo.replaceSections(id, clean);
      await this.repo.touch(id, actorId);
      await this.syncUsage(id, await this.repo.snapshot(id));
      await this.audit.record({ actorId, action: "mfm.page.sections_updated", resourceType: "mfm_page", resourceId: id, metadata: { count: clean.length, types: clean.map((s) => s.type) } });
    });
    return this.get(id, actorId);
  }

  async transition(id: string, action: PageAction, body: PageTransitionBody, actorId: string) {
    await this.uow.transaction(async () => {
      const row = await this.requireRow(id, true);
      const can = await this.access.for(actorId);
      if (!can("publish:mfm_page")) throw Forbidden("mfm.page.forbidden", "Requires publish:mfm_page");
      const live = row.publishedRevisionId !== null;
      const now = this.clock.now();
      const fail = (code: string, message: string) => {
        throw Conflict(`mfm.page.${code}`, message);
      };
      switch (action) {
        case "publish": {
          if (row.status === "archived" || row.status === "scheduled") fail("invalid_transition", `Cannot publish a page that is ${row.status}. ${row.status === "scheduled" ? "Unschedule it first." : "Restore it first."}`);
          if (live && !(await this.hasChanges(row))) return; // idempotent
          await this.publishNow(row, actorId, body.note ?? null);
          return;
        }
        case "schedule": {
          if (row.status === "archived" || row.status === "scheduled") fail("invalid_transition", `Cannot schedule a page that is ${row.status}.`);
          if (!body.scheduledAt) fail("schedule_required", "Pick a publication date.");
          if (body.scheduledAt!.getTime() <= now.getTime()) fail("schedule_in_past", "The publication date must be in the future.");
          this.assertPublishable(await this.repo.snapshot(id));
          await this.repo.setStatus(id, "scheduled", { scheduledAt: body.scheduledAt!, updatedBy: actorId });
          break;
        }
        case "unschedule":
          if (row.status !== "scheduled") fail("invalid_transition", "This page is not scheduled.");
          await this.repo.setStatus(id, live ? "published" : "draft", { scheduledAt: null, updatedBy: actorId });
          break;
        case "unpublish":
          if (!live) fail("not_live", "This page is not on the website.");
          await this.repo.setStatus(id, "draft", { publishedRevisionId: null, publishedAt: null, scheduledAt: null, updatedBy: actorId });
          break;
        case "archive":
          if (row.status === "archived") fail("invalid_transition", "This page is already archived.");
          await this.repo.setStatus(id, "archived", { publishedRevisionId: null, publishedAt: null, scheduledAt: null, updatedBy: actorId });
          await syncMediaUsage("page", id, []);
          break;
        case "restore":
          if (row.status !== "archived") fail("invalid_transition", "Only archived pages can be restored.");
          await this.repo.setStatus(id, "draft", { updatedBy: actorId });
          await this.syncUsage(id, await this.repo.snapshot(id));
          break;
      }
      await this.audit.record({
        actorId,
        action: `mfm.page.${action}`,
        resourceType: "mfm_page",
        resourceId: id,
        metadata: { from: row.status, ...(body.scheduledAt ? { scheduledAt: body.scheduledAt.toISOString() } : {}) },
      });
    });
    return this.get(id, actorId);
  }

  listRevisions(id: string) {
    return readInTenant(async () => {
      await this.requireRow(id);
      return this.repo.listRevisions(id);
    });
  }

  getRevision(id: string, number: number) {
    return readInTenant(async () => {
      await this.requireRow(id);
      const rev = await this.repo.getRevision(id, number);
      if (!rev) throw NotFound("mfm.revision.not_found", "Revision not found.");
      return rev;
    });
  }

  async restoreRevision(id: string, number: number, actorId: string) {
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const row = await this.requireRow(id, true);
          this.assertEditable(row);
          const rev = await this.repo.getRevision(id, number);
          if (!rev) throw NotFound("mfm.revision.not_found", "Revision not found.");
          await this.repo.setTitle(id, rev.snapshot.internalTitle, actorId);
          await this.repo.deleteLocales(id, (["en", "ar"] as const).filter((l) => !rev.snapshot.locales[l]));
          for (const loc of ["en", "ar"] as const) {
            const l = rev.snapshot.locales[loc];
            if (l) await this.repo.upsertLocale(id, loc, l);
          }
          await this.repo.replaceSections(id, rev.snapshot.sections);
          const after = await this.repo.snapshot(id);
          await this.repo.addRevision(id, "restore", after, actorId);
          await this.syncUsage(id, after);
          await this.audit.record({ actorId, action: "mfm.page.revision_restored", resourceType: "mfm_page", resourceId: id, metadata: { number } });
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  /** Scheduler entry for the current organization; idempotent like the article one. */
  async publishDueInTenant(now: Date): Promise<string[]> {
    return this.uow.transaction(async () => {
      const done: string[] = [];
      for (const id of await this.repo.dueScheduled(now)) {
        const row = await this.repo.find(id, true);
        if (!row || row.status !== "scheduled" || !row.scheduledAt || row.scheduledAt > now) continue;
        await this.publishNow(row, null, "Scheduled publication");
        done.push(id);
      }
      return done;
    });
  }

  // ─── internals ────────────────────────────────────────────────────────────
  private async publishNow(row: PageRow, actorId: string | null, note: string | null) {
    const snapshot = await this.repo.snapshot(row.id);
    this.assertPublishable(snapshot);
    const rev = await this.repo.addRevision(row.id, "publish", snapshot, actorId ?? row.updatedBy);
    await this.repo.setStatus(row.id, "published", { publishedRevisionId: rev.id, publishedAt: row.publishedAt ?? this.clock.now(), scheduledAt: null, updatedBy: actorId });
    await this.audit.record({
      actorId,
      ...(actorId ? {} : { actorType: "system" as const }),
      action: "mfm.page.published",
      resourceType: "mfm_page",
      resourceId: row.id,
      metadata: { from: row.status, revision: rev.number, ...(note ? { note } : {}) },
    });
  }

  private assertPublishable(s: PageSnapshot): void {
    const problems: string[] = [];
    const locales = Object.keys(s.locales) as SectionLocale[];
    if (!locales.length) problems.push("Add at least one language");
    for (const loc of locales) {
      const l = s.locales[loc]!;
      if (!l.title.trim()) problems.push(`${loc}: title is empty`);
      if (s.key !== HOME && !l.slug) problems.push(`${loc}: the page needs a URL slug`);
    }
    s.sections.forEach((sec, i) => {
      const check = validateSection(sec.type, sec.content, locales);
      if (!check.ok) problems.push(...check.issues.map((x) => `Section ${i + 1} (${sec.type}) ${x.path}: ${x.message}`));
    });
    if (problems.length) throw ValidationError("mfm.page.incomplete", "This page is not ready to publish.", { problems });
  }

  private async hasChanges(row: PageRow): Promise<boolean> {
    if (!row.publishedRevisionId) return true;
    const live = await this.repo.revisionSnapshot(row.publishedRevisionId);
    return !live || stable(comparable(live)) !== stable(comparable(await this.repo.snapshot(row.id)));
  }

  private assertEditable(row: PageRow): void {
    if (row.status === "archived") throw Conflict("mfm.page.locked", "Restore the page before editing it.");
    if (row.status === "scheduled") throw Conflict("mfm.page.locked", "Unschedule the page before editing it, so what goes live is what was approved.");
  }

  private async writeLocales(id: string, key: string, locales: Partial<Record<Locale, PageLocaleInput>>, before?: PageSnapshot) {
    for (const loc of ["en", "ar"] as const) {
      const l = locales[loc];
      if (!l) continue;
      const prev = before?.locales[loc];
      const slug = key === HOME ? "" : slugify(l.slug ?? prev?.slug ?? l.title);
      if (key !== HOME && !isValidSlug(slug)) throw ValidationError("mfm.page.invalid_slug", `The ${loc === "ar" ? "Arabic" : "English"} URL slug is not valid.`);
      const keep = <T>(next: T | undefined, old: T | null | undefined) => (next !== undefined ? (next ?? null) : (old ?? null));
      await this.repo.upsertLocale(id, loc, {
        title: l.title,
        slug,
        seoTitle: keep(l.seoTitle, prev?.seoTitle),
        seoDescription: keep(l.seoDescription, prev?.seoDescription),
        ogTitle: keep(l.ogTitle, prev?.ogTitle),
        ogDescription: keep(l.ogDescription, prev?.ogDescription),
        ogMediaId: keep(l.ogMediaId, prev?.ogMediaId),
        canonicalUrl: keep(l.canonicalUrl, prev?.canonicalUrl),
        robots: l.robots ?? prev?.robots ?? "index,follow",
      });
    }
  }

  private async syncUsage(id: string, s: PageSnapshot) {
    const ids: (string | null)[] = Object.values(s.locales).map((l) => l?.ogMediaId ?? null);
    const scan = (v: unknown): void => {
      if (!v || typeof v !== "object") return;
      if (Array.isArray(v)) return v.forEach(scan);
      for (const [k, x] of Object.entries(v)) {
        if (k === "mediaId" && typeof x === "string") ids.push(x);
        else if (k === "body") ids.push(...mediaIdsIn(x));
        else scan(x);
      }
    };
    s.sections.forEach((sec) => scan(sec.content));
    await syncMediaUsage("page", id, ids);
  }

  private async requireRow(id: string, forUpdate = false): Promise<PageRow> {
    const row = await this.repo.find(id, forUpdate);
    if (!row) throw NotFound("mfm.page.not_found", "Page not found.");
    return row;
  }

  private async detail(row: PageRow, can: Can) {
    const content = await this.repo.snapshot(row.id);
    const isLive = row.publishedRevisionId !== null;
    const actions: PageAction[] = [];
    if (can("publish:mfm_page")) {
      if (row.status === "draft" || row.status === "published") actions.push("publish", "schedule");
      if (row.status === "scheduled") actions.push("unschedule");
      if (isLive) actions.push("unpublish");
      if (row.status !== "archived") actions.push("archive");
      else actions.push("restore");
    }
    return {
      ...row,
      isLive,
      hasUnpublishedChanges: isLive && (await this.hasChanges(row)),
      content,
      availableActions: actions,
      canEdit: can("update:mfm_page") && row.status !== "archived" && row.status !== "scheduled",
    };
  }
}

export type { PageStatus };
