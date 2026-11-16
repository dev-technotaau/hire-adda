import elasticClient, { searchAs } from '../config/elasticsearch';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { bumpTags } from './cache-tags';
import {
  searchSyncApplied,
  searchSyncOldestPendingSeconds,
  searchSyncPending,
  searchSyncRepairs,
} from '../routes/metrics.routes';
import {
  bulkWrite,
  pausedAliases,
  scanStale,
  withSearchIndexLock,
  type IndexKind,
  type WriteResult,
} from './search-index-lifecycle';

/**
 * Live search sync
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Database triggers (prisma/migrations/20261012180000_search_sync_queue) leave
 * a note in "SearchSyncQueue" whenever a row that feeds a search document is
 * inserted, updated or deleted, whoever does it: the app, a cascade, a bulk
 * update, a script or a manual SQL session. The worker leader applies the
 * notes every couple of seconds (jobs/search-sync.poller.ts): it re-reads each
 * noted row and writes its current document, or removes the document when the
 * row is gone or no longer searchable. Nothing else writes to the live
 * indices, so writes can't overtake each other, and a run that fails leaves
 * its notes for the next one.
 *
 * An hourly integrity check compares each index with the database in both
 * directions and notes whatever is out of step.
 */

type SyncedKind = IndexKind & Required<Pick<IndexKind, 'sync' | 'keepIds'>>;

/** Notes applied per round. */
const NOTE_BATCH = 500;
/** Ids compared per round by the integrity check. */
const CHECK_PAGE = 1000;
const NONE: WriteResult = { written: 0, failed: 0, retryable: 0 };

function syncedKinds(kinds: IndexKind[]): SyncedKind[] {
  return kinds.filter((kind): kind is SyncedKind => Boolean(kind.sync && kind.keepIds));
}

function groupIds(notes: { kind: string; entityId: string }[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const { kind, entityId } of notes) {
    const ids = groups.get(kind);
    if (ids) ids.push(entityId);
    else groups.set(kind, [entityId]);
  }
  return groups;
}

/**
 * Apply pending notes until none are left; returns how many were applied.
 * Throws when the database, Redis or OpenSearch can't be reached, or
 * OpenSearch turns writes away: the notes stay for the next run.
 */
export async function drainSearchSync(kinds: IndexKind[]): Promise<number> {
  const synced = syncedKinds(kinds);
  const byKind = new Map(synced.map((kind) => [kind.sync.kind, kind]));
  const aliases = synced.map((kind) => kind.alias);
  let applied = 0;

  for (;;) {
    // A kind whose index is being rebuilt waits; its notes go to the new index.
    const paused = await pausedAliases(aliases);
    const ready = synced.filter((kind) => !paused.has(kind.alias));
    if (ready.length === 0) return applied;

    const notes = await prisma.searchSyncQueue.findMany({
      where: { kind: { in: ready.map((kind) => kind.sync.kind) } },
      orderBy: { seq: 'asc' },
      take: NOTE_BATCH,
    });
    if (notes.length === 0) return applied;

    const touched = new Map<string, { kind: SyncedKind; ids: string[] }>();
    for (const [name, ids] of groupIds(notes)) {
      const kind = byKind.get(name)!;
      await applyNotes(kind, ids);
      touched.set(kind.alias, { kind, ids });
    }
    // Searchable before the caches go stale, so a search in between can't
    // cache the old results under the new versions.
    await elasticClient.indices.refresh({ index: [...touched.keys()].join(',') });
    for (const { kind, ids } of touched.values()) {
      if (kind.sync.tags) await bumpTags(await kind.sync.tags(ids));
    }

    // Clear the notes just applied, except any renewed meanwhile (new seq) or
    // whose index began a rebuild during the round: those go again.
    const pausedNow = await pausedAliases(aliases);
    const done = notes.filter((note) => !pausedNow.has(byKind.get(note.kind)!.alias));
    if (done.length > 0) {
      await prisma.searchSyncQueue.deleteMany({
        where: { OR: done.map(({ kind, entityId, seq }) => ({ kind, entityId, seq })) },
      });
      applied += done.length;
    }
    if (notes.length < NOTE_BATCH || done.length < notes.length) return applied;
  }
}

/** Write the documents of rows that qualify; remove the documents of the rest. */
async function applyNotes(kind: SyncedKind, ids: string[]): Promise<void> {
  const keep = await kind.keepIds(ids);
  const gone = ids.filter((id) => !keep.has(id));
  const written = keep.size > 0 ? await kind.sync.write(kind.alias, [...keep]) : NONE;
  const removed =
    gone.length > 0
      ? await bulkWrite(
          gone.map((id) => ({ delete: { _index: kind.alias, _id: id } })),
          `${kind.alias} sync`
        )
      : NONE;
  // OpenSearch overloaded or erroring: keep the notes and retry the round. A
  // document it rejects outright (a mapping error, say) is logged by bulkWrite
  // and not retried, or it would be every few seconds forever; the row's next
  // change tries again.
  if ((written.retryable ?? 0) + (removed.retryable ?? 0) > 0) {
    throw new Error(`${kind.alias}: OpenSearch turned writes away — changes stay queued`);
  }
  if (gone.length > 0 && kind.sync.forget) await kind.sync.forget(gone);
  searchSyncApplied.inc({ index: kind.alias, action: 'write' }, written.written);
  searchSyncApplied.inc({ index: kind.alias, action: 'remove' }, removed.written);
}

/** Publish how much is waiting (search_sync_pending, search_sync_oldest_pending_seconds). */
export async function recordSyncBacklog(): Promise<void> {
  const backlog = await prisma.searchSyncQueue.aggregate({
    _count: { _all: true },
    _min: { changedAt: true },
  });
  const oldest = backlog._min.changedAt;
  searchSyncPending.set(backlog._count._all);
  searchSyncOldestPendingSeconds.set(
    oldest ? Math.max(0, (Date.now() - oldest.getTime()) / 1000) : 0
  );
}

/**
 * Compare each index with the database in both directions and note what is
 * out of step, for the sync to repair. It normally finds nothing: a find means
 * a change bypassed the triggers (a restore with triggers off, a manual index
 * edit, a bug), so it is logged as a warning and counted.
 */
export async function checkSearchIntegrity(kinds: IndexKind[]): Promise<void> {
  const ran = await withSearchIndexLock(async () => {
    for (const kind of syncedKinds(kinds)) {
      try {
        let stale = 0;
        await scanStale(kind, kind.alias, async (ids) => {
          stale += await noteUnlessPending(kind.sync.kind, ids);
        });
        const missing = await noteMissing(kind);
        if (stale + missing > 0) {
          searchSyncRepairs.inc({ index: kind.alias, reason: 'stale' }, stale);
          searchSyncRepairs.inc({ index: kind.alias, reason: 'missing' }, missing);
          logger.warn(
            `Search integrity ${kind.alias}: ${stale} stale and ${missing} missing ` +
              'document(s) — queued for repair'
          );
        } else {
          logger.info(`Search integrity ${kind.alias}: in step with the database`);
        }
      } catch (err) {
        logger.error(`Search integrity ${kind.alias}: check failed`, err);
      }
    }
    return true;
  });
  if (ran === null) {
    logger.info('Search integrity check: an index rebuild holds the lock — skipped');
  }
}

/** Note searchable rows that have no document; returns how many. */
async function noteMissing(kind: SyncedKind): Promise<number> {
  let missing = 0;
  let afterId: string | undefined;
  for (;;) {
    const ids = await kind.sync.ids(afterId, CHECK_PAGE);
    if (ids.length === 0) break;
    const res = await searchAs('Index sync: missing check').search({
      index: kind.alias,
      body: { size: ids.length, _source: false, query: { ids: { values: ids } } },
    });
    const found = new Set((res.hits?.hits ?? []).map((hit: { _id: string }) => hit._id));
    missing += await noteUnlessPending(
      kind.sync.kind,
      ids.filter((id) => !found.has(id))
    );
    if (ids.length < CHECK_PAGE) break;
    afterId = ids[ids.length - 1];
  }
  return missing;
}

/**
 * Note these rows for the sync, except those with a note already waiting
 * (a change on its way, not a gap). Returns how many were noted.
 */
async function noteUnlessPending(kind: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const waiting = new Set(
    (
      await prisma.searchSyncQueue.findMany({
        where: { kind, entityId: { in: ids } },
        select: { entityId: true },
      })
    ).map((note) => note.entityId)
  );
  const fresh = ids.filter((id) => !waiting.has(id));
  await noteForSync(kind, fresh);
  return fresh.length;
}

/** Ask the sync to refresh these rows: the same note the database triggers write. */
export async function noteForSync(kind: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.$executeRaw`SELECT search_sync_note(${kind}, ${ids}::text[])`;
}
