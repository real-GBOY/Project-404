import { Inject, Injectable } from "@nestjs/common";
import type { IAuditLogger } from "@core/contracts/index.js";
import { readInTenant, type UnitOfWork } from "@core/kernel/db/db.js";
import { Conflict, Forbidden, NotFound, ValidationError } from "@core/kernel/errors.js";
import type { Clock } from "@core/kernel/clock.js";
import { AUDIT_LOGGER, CLOCK, UNIT_OF_WORK } from "@core/kernel/tokens.js";
import { AccessService, type Can } from "@mfm/mfm/shared/access.js";
import { mapDbErrors, SLUG_CONFLICTS } from "@mfm/mfm/shared/db-errors.js";
import { assertSeoAllowed } from "@mfm/mfm/shared/seo.js";
import { syncMediaUsage } from "@mfm/mfm/shared/media-usage.js";
import { mediaIdsIn, plainText } from "@mfm/mfm/shared/rich-text.js";
import type { Locale, Paged } from "@mfm/mfm/shared/schemas.js";
import { slugify } from "@mfm/mfm/shared/slug.js";
import {
  availableActions,
  isEditable,
  planTransition,
  statusAfterEdit,
  type ArticleAction,
  type ArticleStatus,
} from "../domain/workflow.js";
import { ArticlesRepository, type ArticleListItem, type ArticleRow, type ArticleSnapshot } from "../infrastructure/articles-repository.js";
import type { CreateArticleBody, ListArticlesQuery, TransitionBody, UpdateArticleBody } from "../validation/articles.schema.js";

export interface ArticleDetail extends ArticleRow {
  isLive: boolean;
  hasUnpublishedChanges: boolean;
  content: ArticleSnapshot;
  availableActions: ArticleAction[];
  canEdit: boolean;
  history: { from: string; to: string; actorId: string | null; note: string | null; at: Date }[];
}

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Article use cases. Each write runs in ONE transaction that also records the Core audit entry,
 * the workflow transition and (when meaningful) a revision, so history can never disagree with
 * the content. Status changes only happen through `transition()`, which persists exactly what the
 * domain's `planTransition()` allows.
 */
@Injectable()
export class ArticlesService {
  constructor(
    private readonly repo: ArticlesRepository,
    private readonly access: AccessService,
    @Inject(AUDIT_LOGGER) private readonly audit: IAuditLogger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  list(q: ListArticlesQuery, actorId: string): Promise<Paged<ArticleListItem>> {
    return readInTenant(() =>
      this.repo.list({
        status: q.status,
        q: q.q,
        categoryId: q.categoryId,
        tagId: q.tagId,
        authorId: q.mine === "true" ? actorId : undefined,
        live: q.live === undefined ? undefined : q.live === "true",
        page: q.page,
        pageSize: q.pageSize,
      }),
    );
  }

  get(id: string, actorId: string): Promise<ArticleDetail> {
    return readInTenant(async () => {
      const row = await this.requireRow(id);
      const can = await this.access.for(actorId);
      return this.detail(row, can, actorId);
    });
  }

  async create(body: CreateArticleBody, actorId: string): Promise<ArticleDetail> {
    const id = await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          assertSeoAllowed(body.locales, await this.access.for(actorId));
          const id = await this.repo.insert({
            internalTitle: body.internalTitle,
            authorId: actorId,
            categoryId: body.categoryId ?? null,
            featuredMediaId: body.featuredMediaId ?? null,
            featured: body.featured ?? false,
          });
          await this.writeLocales(id, body.locales);
          await this.repo.replaceTags(id, body.tagIds ?? []);
          await this.syncUsage(id);
          await this.audit.record({ actorId, action: "mfm.article.created", resourceType: "mfm_article", resourceId: id, after: { internalTitle: body.internalTitle } });
          return id;
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  async update(id: string, body: UpdateArticleBody, actorId: string): Promise<ArticleDetail> {
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const row = await this.requireRow(id, true);
          const can = await this.access.for(actorId);
          this.assertMayEdit(row, can, actorId);
          assertSeoAllowed(body.locales, can);
          if (!isEditable(row.status)) {
            throw Conflict("mfm.article.locked", `An article that is ${row.status.replace("_", " ")} cannot be edited. Withdraw it first.`);
          }
          const before = await this.repo.snapshot(id);
          await this.repo.updateFields(id, {
            internalTitle: body.internalTitle,
            categoryId: body.categoryId,
            featuredMediaId: body.featuredMediaId,
            featured: body.featured,
            updatedBy: actorId,
          });
          if (body.removeLocales?.length) await this.repo.deleteLocales(id, body.removeLocales);
          if (body.locales) await this.writeLocales(id, body.locales, before);
          if (body.tagIds) await this.repo.replaceTags(id, body.tagIds);
          const after = await this.repo.snapshot(id);
          if (!Object.keys(after.locales).length) throw ValidationError("mfm.article.no_locale", "An article needs at least one language.");

          const changed = stable(before) !== stable(after);
          const next = changed ? statusAfterEdit(row.status) : row.status;
          if (next !== row.status) {
            await this.repo.setStatus(id, next, { updatedBy: actorId });
            await this.repo.addTransition(id, row.status, next, actorId, row.status === "published" ? "Edited the live article; publish again to update the site" : "Edited after approval; needs review again");
          }
          if (body.saveRevision && changed) await this.repo.addRevision(id, "save", after, actorId);
          await this.syncUsage(id, after);
          if (changed) await this.audit.record({ actorId, action: "mfm.article.updated", resourceType: "mfm_article", resourceId: id, metadata: { statusBefore: row.status, statusAfter: next } });
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  async transition(id: string, action: ArticleAction, body: TransitionBody, actorId: string): Promise<ArticleDetail> {
    await this.uow.transaction(async () => {
      const row = await this.requireRow(id, true);
      const can = await this.access.for(actorId);
      // Authors without "edit any" may only move their own articles through submission.
      if (action === "submit") this.assertMayEdit(row, can, actorId);
      const plan = planTransition({
        action,
        current: row.status,
        isLive: row.publishedRevisionId !== null,
        can,
        now: this.clock.now(),
        scheduledAt: body.scheduledAt ?? null,
        note: body.note ?? null,
      });
      if (!plan.ok) {
        if (plan.code === "forbidden") throw Forbidden("mfm.article.forbidden", plan.message);
        throw Conflict(`mfm.article.${plan.code}`, plan.message);
      }
      if (plan.noop) return;
      await this.applyPlan(row, action, plan, actorId, body.note ?? null);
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

  async restoreRevision(id: string, number: number, actorId: string): Promise<ArticleDetail> {
    await mapDbErrors(
      () =>
        this.uow.transaction(async () => {
          const row = await this.requireRow(id, true);
          const can = await this.access.for(actorId);
          this.assertMayEdit(row, can, actorId);
          if (!isEditable(row.status)) throw Conflict("mfm.article.locked", "Withdraw the article from review or schedule before restoring.");
          const rev = await this.repo.getRevision(id, number);
          if (!rev) throw NotFound("mfm.revision.not_found", "Revision not found.");
          // Restoring never changes authorship.
          await this.repo.applySnapshot(id, { ...rev.snapshot, authorId: row.authorId }, actorId);
          const after = await this.repo.snapshot(id);
          await this.repo.addRevision(id, "restore", after, actorId);
          const next = statusAfterEdit(row.status);
          if (next !== row.status) {
            await this.repo.setStatus(id, next, { updatedBy: actorId });
            await this.repo.addTransition(id, row.status, next, actorId, `Restored revision ${number}`);
          }
          await this.syncUsage(id, after);
          await this.audit.record({ actorId, action: "mfm.article.revision_restored", resourceType: "mfm_article", resourceId: id, metadata: { number } });
        }),
      SLUG_CONFLICTS,
    );
    return this.get(id, actorId);
  }

  async remove(id: string, actorId: string): Promise<void> {
    await this.uow.transaction(async () => {
      const row = await this.requireRow(id, true);
      if (row.publishedRevisionId) throw Conflict("mfm.article.live", "Unpublish the article before deleting it.");
      await this.repo.freeSlugs(id);
      await this.repo.softDelete(id);
      await syncMediaUsage("article", id, []);
      await this.audit.record({ actorId, action: "mfm.article.deleted", resourceType: "mfm_article", resourceId: id, before: { internalTitle: row.internalTitle, status: row.status } });
    });
  }

  /**
   * Scheduler entry: publish every article whose time has come, in its own tenant. Called by the
   * cron handler per organization. Idempotent: rows are claimed with FOR UPDATE and re-checked, so
   * a duplicate run (or two overlapping runs) publishes each article once.
   */
  async publishDueInTenant(now: Date): Promise<string[]> {
    return this.uow.transaction(async () => {
      const due = await this.repo.dueScheduled(now);
      const done: string[] = [];
      for (const id of due) {
        const row = await this.repo.find(id, { forUpdate: true });
        if (!row || row.status !== "scheduled" || !row.scheduledAt || row.scheduledAt > now) continue;
        await this.publishNow(row, null, "Scheduled publication");
        done.push(id);
      }
      return done;
    });
  }

  // ─── internals ────────────────────────────────────────────────────────────
  private async applyPlan(row: ArticleRow, action: ArticleAction, plan: Extract<ReturnType<typeof planTransition>, { ok: true; noop: false }>, actorId: string, note: string | null) {
    const id = row.id;
    if (action === "submit" || action === "publish" || action === "schedule") this.assertPublishable(await this.repo.snapshot(id));

    if (plan.goLive) {
      await this.publishNow(row, actorId, note);
      return;
    }
    await this.repo.setStatus(id, plan.to, {
      scheduledAt: action === "schedule" ? plan.scheduledAt : action === "unschedule" ? null : undefined,
      ...(plan.takeOffline ? { publishedRevisionId: null, publishedAt: null } : {}),
      updatedBy: actorId,
    });
    if (action === "submit" || action === "approve") await this.repo.addRevision(id, action, await this.repo.snapshot(id), actorId);
    // A status that does not change (e.g. unpublishing a live article whose copy is already a draft)
    // is not a workflow transition; the audit entry below still records the action.
    if (plan.to !== row.status) await this.repo.addTransition(id, row.status, plan.to, actorId, note);
    if (plan.takeOffline || plan.to === "archived") await syncMediaUsage("article", id, plan.to === "archived" ? [] : mediaOf(await this.repo.snapshot(id)));
    await this.audit.record({ actorId, action: `mfm.article.${action}`, resourceType: "mfm_article", resourceId: id, metadata: { from: row.status, to: plan.to, ...(plan.scheduledAt ? { scheduledAt: plan.scheduledAt.toISOString() } : {}), ...(note ? { note } : {}) } });
  }

  /** Freeze the working copy, point the public at it, record everything. */
  private async publishNow(row: ArticleRow, actorId: string | null, note: string | null) {
    const snapshot = await this.repo.snapshot(row.id);
    this.assertPublishable(snapshot);
    const rev = await this.repo.addRevision(row.id, "publish", snapshot, actorId ?? row.updatedBy);
    const now = this.clock.now();
    await this.repo.setStatus(row.id, "published", { publishedRevisionId: rev.id, publishedAt: row.publishedAt ?? now, scheduledAt: null, updatedBy: actorId });
    if (row.status !== "published") await this.repo.addTransition(row.id, row.status, "published", actorId, note);
    await this.audit.record({
      actorId,
      ...(actorId ? {} : { actorType: "system" as const }),
      action: "mfm.article.published",
      resourceType: "mfm_article",
      resourceId: row.id,
      metadata: { from: row.status, revision: rev.number },
    });
  }

  private assertPublishable(s: ArticleSnapshot): void {
    const problems: string[] = [];
    const locs = Object.entries(s.locales) as [Locale, NonNullable<ArticleSnapshot["locales"][Locale]>][];
    if (!locs.length) problems.push("Add at least one language");
    for (const [loc, l] of locs) {
      const name = loc === "ar" ? "Arabic" : "English";
      if (!l.title.trim()) problems.push(`${name}: title is empty`);
      if (!plainText(l.body)) problems.push(`${name}: the article body is empty`);
    }
    if (problems.length) throw ValidationError("mfm.article.incomplete", "This article is not ready yet.", { problems });
  }

  private assertMayEdit(row: ArticleRow, can: Can, actorId: string): void {
    if (row.authorId === actorId ? can("update:mfm_article") || can("update_any:mfm_article") : can("update_any:mfm_article")) return;
    throw Forbidden("mfm.article.not_yours", "You can only edit articles you wrote.");
  }

  private async requireRow(id: string, forUpdate = false): Promise<ArticleRow> {
    const row = await this.repo.find(id, { forUpdate });
    if (!row) throw NotFound("mfm.article.not_found", "Article not found.");
    return row;
  }

  private async writeLocales(id: string, locales: NonNullable<UpdateArticleBody["locales"]>, before?: ArticleSnapshot): Promise<void> {
    for (const loc of ["en", "ar"] as const) {
      const l = locales[loc];
      if (!l) continue;
      const prev = before?.locales[loc];
      await this.repo.upsertLocale(id, loc, {
        title: l.title,
        slug: l.slug ?? prev?.slug ?? slugify(l.title),
        excerpt: l.excerpt !== undefined ? (l.excerpt ?? null) : (prev?.excerpt ?? null),
        body: l.body ?? prev?.body,
        seoTitle: pick(l.seoTitle, prev?.seoTitle),
        seoDescription: pick(l.seoDescription, prev?.seoDescription),
        ogTitle: pick(l.ogTitle, prev?.ogTitle),
        ogDescription: pick(l.ogDescription, prev?.ogDescription),
        ogMediaId: pick(l.ogMediaId, prev?.ogMediaId),
        canonicalUrl: pick(l.canonicalUrl, prev?.canonicalUrl),
        robots: l.robots ?? prev?.robots,
      });
    }
  }

  private async syncUsage(id: string, snap?: ArticleSnapshot): Promise<void> {
    await syncMediaUsage("article", id, mediaOf(snap ?? (await this.repo.snapshot(id))));
  }

  private async detail(row: ArticleRow, can: Can, actorId: string): Promise<ArticleDetail> {
    const content = await this.repo.snapshot(row.id);
    const live = row.publishedRevisionId ? await this.repo.publishedSnapshot(row.publishedRevisionId) : null;
    const isLive = row.publishedRevisionId !== null;
    let canEdit = isEditable(row.status);
    try {
      this.assertMayEdit(row, can, actorId);
    } catch {
      canEdit = false;
    }
    return {
      ...row,
      isLive,
      hasUnpublishedChanges: isLive && live !== null && stable({ ...live, authorId: null }) !== stable({ ...content, authorId: null }),
      content,
      availableActions: availableActions(row.status, can, isLive),
      canEdit,
      history: await this.repo.listTransitions(row.id),
    };
  }
}

const pick = <T>(next: T | undefined, prev: T | null | undefined): T | null => (next !== undefined ? (next ?? null) : (prev ?? null));

function mediaOf(s: ArticleSnapshot): string[] {
  const ids: (string | null)[] = [s.featuredMediaId];
  for (const l of Object.values(s.locales)) {
    if (!l) continue;
    ids.push(l.ogMediaId, ...mediaIdsIn(l.body));
  }
  return ids.filter((x): x is string => !!x);
}

export type { ArticleStatus };
