import { createHash } from 'crypto';
import elasticClient from '../config/elasticsearch';
import logger from '../config/logger';
import { acquireLock, releaseLock, renewLock } from '../utils/distributed-lock';

/**
 * Versioned search indices behind aliases.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every reader and writer uses an alias (`jobs`, `candidates`, …), never a
 * concrete index. The concrete index behind an alias carries a fingerprint of
 * the settings + mappings it was built with, so on each startup:
 *
 *  - an index whose layout hasn't changed is left alone — a restart is a
 *    no-op;
 *  - a changed (or missing) layout is built as a NEW index in the background,
 *    filled from the database in batches; writes that reached the old index
 *    meanwhile are re-applied, then the alias switches over atomically.
 *    Search keeps answering from the old index until that moment;
 *  - the only indices deleted are the one just replaced and half-built
 *    leftovers of the same kind. Other kinds are never touched.
 *
 * One instance does the work (Redis lock); the others keep serving from the
 * current aliases.
 *
 * This replaced a startup that deleted and rebuilt every index on every pod
 * start — every deploy, autoscale and crash restart emptied search until the
 * rebuild finished.
 */

export interface IndexBody {
  settings: Record<string, unknown>;
  mappings: Record<string, unknown>;
}

export interface WriteResult {
  written: number;
  failed: number;
}

export interface IndexKind {
  /** The alias everything reads and writes: the index's old concrete name. */
  alias: string;
  body: IndexBody;
  /** Fill a freshly created index from the database. */
  backfill(index: string): Promise<WriteResult>;
  /**
   * Re-apply what changed since `since` into `index`: the writes that went to
   * the old index while the new one was being built.
   */
  catchUp(index: string, since: Date): Promise<void>;
  /**
   * Which of `ids` still belong in the index. Documents whose rows were
   * deleted mid-build are dropped. Omit for indices not backed by rows.
   */
  keepIds?(ids: string[]): Promise<Set<string>>;
}

export interface SyncOptions {
  /** Rebuild these aliases (`true`: all) even when their layout is unchanged. */
  force?: boolean | string[];
}

const LOCK_KEY = 'lock:search-index-sync';
const LOCK_TTL_S = 120; // renewed every 30 s while a sync runs
/** Database rows per batch when filling an index. */
export const INDEX_BATCH_SIZE = 500;
/** Slack for clock differences between app instances in catch-up windows. */
const CATCH_UP_SLACK_MS = 60_000;

/** JSON with object keys sorted, so the fingerprint follows content, not key order. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function layoutFingerprint(body: IndexBody): string {
  return createHash('sha256').update(stableStringify(body)).digest('hex').slice(0, 12);
}

const isNotFound = (err: unknown) => {
  const e = err as { meta?: { statusCode?: number }; statusCode?: number };
  return e?.meta?.statusCode === 404 || e?.statusCode === 404;
};

interface AliasState {
  /** The concrete index the alias resolves to, or null when nothing exists. */
  current: string | null;
  /** `current` is a real index under the alias's own name (pre-alias layout). */
  legacy: boolean;
  fingerprint: string | null;
}

async function readState(alias: string): Promise<AliasState> {
  let res: Record<string, { mappings?: { _meta?: { fingerprint?: string } } }>;
  try {
    res = await elasticClient.indices.get({ index: alias });
  } catch (err) {
    if (isNotFound(err)) return { current: null, legacy: false, fingerprint: null };
    throw err;
  }
  const names = Object.keys(res);
  const current = names.includes(alias) ? alias : names[0];
  if (!current || (names.length > 1 && current !== alias)) {
    throw new Error(`"${alias}" resolves to ${names.length} indices (${names.join(', ')})`);
  }
  return {
    current,
    legacy: current === alias,
    fingerprint: res[current]?.mappings?._meta?.fingerprint ?? null,
  };
}

/**
 * Run bulk operations. Individual failures are counted, not thrown (as the
 * old per-document backfill skipped them); the first one is logged.
 */
export async function bulkWrite(operations: unknown[], label: string): Promise<WriteResult> {
  if (operations.length === 0) return { written: 0, failed: 0 };
  const res = await elasticClient.bulk({ body: operations });
  const items: Array<Record<string, { error?: unknown }>> = res.items ?? [];
  const failures = items.filter((item) => Object.values(item)[0]?.error);
  if (failures.length > 0) {
    logger.warn(
      `Search bulk (${label}): ${failures.length}/${items.length} failed — first: ` +
        JSON.stringify(Object.values(failures[0])[0]?.error).slice(0, 300)
    );
  }
  return { written: items.length - failures.length, failed: failures.length };
}

/**
 * Page through rows by ascending id (`load` gets the last id seen) and write
 * each page with one bulk request.
 */
export async function writeInBatches<T extends { id: string }>(
  load: (afterId: string | undefined) => Promise<T[]>,
  toOperations: (rows: T[]) => unknown[],
  label: string
): Promise<WriteResult> {
  const total: WriteResult = { written: 0, failed: 0 };
  let afterId: string | undefined;
  for (;;) {
    const rows = await load(afterId);
    if (rows.length === 0) break;
    const r = await bulkWrite(toOperations(rows), label);
    total.written += r.written;
    total.failed += r.failed;
    if (rows.length < INDEX_BATCH_SIZE) break;
    afterId = rows[rows.length - 1].id;
  }
  return total;
}

/** Remove documents whose rows no longer qualify (see IndexKind.keepIds). */
async function prune(kind: IndexKind, index: string): Promise<number> {
  if (!kind.keepIds) return 0;
  let removed = 0;
  let res = await elasticClient.search({
    index,
    scroll: '2m',
    body: { size: 1000, _source: false, query: { match_all: {} } },
  });
  try {
    for (;;) {
      const ids: string[] = (res.hits?.hits ?? []).map((h: { _id: string }) => h._id);
      if (ids.length === 0) break;
      const keep = await kind.keepIds(ids);
      const gone = ids.filter((id) => !keep.has(id));
      if (gone.length > 0) {
        await bulkWrite(
          gone.map((id) => ({ delete: { _index: index, _id: id } })),
          `${kind.alias} prune`
        );
        removed += gone.length;
      }
      res = await elasticClient.scroll({ scroll_id: res._scroll_id, scroll: '2m' });
    }
  } finally {
    if (res?._scroll_id) {
      await elasticClient.clearScroll({ scroll_id: res._scroll_id }).catch(() => {});
    }
  }
  return removed;
}

/** Concrete indices of this kind other than `keep`: abandoned or replaced builds. */
async function removeLeftovers(alias: string, keep: string | null): Promise<void> {
  let found: Record<string, unknown>;
  try {
    found = await elasticClient.indices.get({ index: `${alias}__*` });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
  for (const name of Object.keys(found)) {
    if (name === keep) continue;
    await elasticClient.indices.delete({ index: name });
    logger.info(`Search index ${alias}: deleted leftover index ${name}`);
  }
}

async function build(kind: IndexKind, fingerprint: string): Promise<void> {
  const { alias } = kind;
  const target = `${alias}__${fingerprint}_${Date.now().toString(36)}`;
  const startedAt = Date.now();
  const settings = kind.body.settings;
  logger.info(`Search index ${alias}: building ${target} (layout ${fingerprint})`);

  await elasticClient.indices.create({
    index: target,
    body: {
      // No refreshes while bulk-loading; restored before the switch.
      settings: { ...settings, refresh_interval: '-1' },
      mappings: {
        ...kind.body.mappings,
        _meta: { fingerprint, alias, builtAt: new Date(startedAt).toISOString() },
      },
    },
  });

  let switched = false;
  try {
    const filled = await kind.backfill(target);
    if (filled.written === 0 && filled.failed > 0) {
      throw new Error(`every document failed to index (${filled.failed})`);
    }
    await kind.catchUp(target, new Date(startedAt - CATCH_UP_SLACK_MS));
    await elasticClient.indices.putSettings({
      index: target,
      body: { index: { refresh_interval: settings.refresh_interval ?? '1s' } },
    });
    await elasticClient.indices.refresh({ index: target });

    // Atomic switch, against the state as it is NOW: with no index at all, a
    // live write during the build makes OpenSearch auto-create a real index
    // under the alias's name. Before aliases, the alias name was itself an
    // index too. Either way remove_index drops it in the same step the alias
    // takes over the name.
    const live = await readState(alias);
    const switchedAt = Date.now();
    const actions = live.legacy
      ? [{ remove_index: { index: alias } }, { add: { index: target, alias } }]
      : live.current
        ? [{ remove: { index: live.current, alias } }, { add: { index: target, alias } }]
        : [{ add: { index: target, alias } }];
    await elasticClient.indices.updateAliases({ body: { actions } });
    switched = true;

    // Writes that reached the old index between the catch-up and the switch,
    // and rows deleted mid-build.
    await kind.catchUp(alias, new Date(switchedAt - CATCH_UP_SLACK_MS));
    const pruned = await prune(kind, alias);

    if (live.current && !live.legacy) {
      await elasticClient.indices.delete({ index: live.current });
    }
    logger.info(
      `Search index ${alias}: switched to ${target} — ${filled.written} documents` +
        `${filled.failed ? ` (${filled.failed} failed)` : ''}${pruned ? `, ${pruned} pruned` : ''}, ` +
        `${Math.round((Date.now() - startedAt) / 1000)} s` +
        (live.current ? `; replaced ${live.current}` : '')
    );
  } catch (err) {
    if (!switched) {
      // Nothing changed for readers: drop the half-built index.
      await elasticClient.indices.delete({ index: target }).catch(() => {});
    }
    throw err;
  }
}

async function syncKind(kind: IndexKind, opts: SyncOptions): Promise<void> {
  const fingerprint = layoutFingerprint(kind.body);
  const state = await readState(kind.alias);
  const forced =
    opts.force === true || (Array.isArray(opts.force) && opts.force.includes(kind.alias));

  // Only this kind's leftovers; the live index is kept.
  await removeLeftovers(kind.alias, state.legacy ? null : state.current);

  if (!forced && !state.legacy && state.current && state.fingerprint === fingerprint) {
    logger.info(`Search index ${kind.alias}: up to date (${state.current})`);
    return;
  }
  await build(kind, fingerprint);
}

/**
 * Bring every index up to date — see the module comment. Safe to call on
 * every startup and from several instances at once; errors are logged per
 * index and leave that index's current version serving.
 */
export async function syncSearchIndices(kinds: IndexKind[], opts: SyncOptions = {}): Promise<void> {
  const lock = await acquireLock(LOCK_KEY, LOCK_TTL_S);
  if (!lock) {
    logger.info('Search index sync: another instance holds the lock — skipping');
    return;
  }
  const keepAlive = setInterval(() => {
    renewLock(LOCK_KEY, lock, LOCK_TTL_S).catch(() => {});
  }, 30_000);
  try {
    for (const kind of kinds) {
      try {
        await syncKind(kind, opts);
      } catch (err) {
        logger.error(`Search index ${kind.alias}: sync failed — current index left serving`, err);
      }
    }
  } finally {
    clearInterval(keepAlive);
    await releaseLock(LOCK_KEY, lock);
  }
}
