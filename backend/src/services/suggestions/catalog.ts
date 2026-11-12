import {
  JobOrigin,
  SuggestionStatus,
  type Prisma,
  type SuggestionOwnerKind,
  type SuggestionSource,
} from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { INDIAN_CITIES } from '../../data/indian-cities';
import { SEED_SUGGESTIONS } from '../../data/seed-suggestions';
import { SKILL_ALIASES } from '../../data/skill-aliases';
import { SUGGESTION_GROUP_SEEDS } from '../../data/suggestion-groups';
import { WORLD_CITIES } from '../../data/world-cities';
import { INDEXED_CANDIDATE, INDEXED_JOB, IN_DIRECTORY } from '../search-scope';
import {
  SUGGESTION_FIELDS,
  fieldColumns,
  rewriteRecord,
  valuesOf,
  type OwnerKind,
  type Replace,
} from './fields';
import {
  cleanSuggestionText,
  isSuggestionList,
  junkReason,
  suggestionKeyOf,
  type SuggestionList,
} from './text';

/**
 * The suggestion lists' catalogue (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every value a typed field suggests is a SuggestionEntry: one per value per
 * list, with who uses it and whether it's offered to everyone. This file
 * keeps the catalogue in step with what records hold; admin.ts is what
 * admins do to it; search.service.ts builds the `suggestions` index from it.
 *
 * **Who uses a value.** Each candidate profile, company and open job that
 * holds a value is one SuggestionUse, whatever field it's in and however
 * often the record is saved: counts are of people and jobs, not saves. The
 * live search sync calls recordOwners() for every record it writes and
 * forgetOwners() for every one it drops (closed, suspended, hidden,
 * deleted), with the same rules as the indices (search-scope.ts). A full
 * reconcile runs nightly (reconcileAll) and catches anything missed.
 *
 * **What's offered.** An entry is live, offered to everyone, when an admin
 * approved it (the starter lists count as approved), or while it waits for
 * review with at least 2 people (candidates, companies run by people) or an
 * open job using it. Rejected entries are never offered; a merged entry is
 * another spelling of the one it was merged into, which counts its uses.
 *
 * **What's new.** A value a record uses for the first time becomes a pending
 * entry, unless it doesn't look like a value (text.ts junkReason). Admins
 * review the ones people added (source USER); those external jobs or the
 * companies job feeds made brought in (JOB_FEED) are live while an open job
 * uses them and wait in their own filter.
 *
 * **Starter data.** The starter lists, the skills' other spellings and the
 * contextual lists are brought in once each (SuggestionSeedMark): what admins
 * delete, reject or rename afterwards stays that way.
 */

/** How many people (candidates, companies run by people) make a waiting entry live */
export const LIVE_PEOPLE = 2;

/** Records read per batch by the reconcile */
const OWNER_BATCH = 500;
/** Rows per write */
const WRITE_CHUNK = 1000;

const HARVEST_KEY = 'suggestions.harvest';

const OWNER_KINDS: readonly OwnerKind[] = ['CANDIDATE', 'COMPANY', 'JOB'];

const pairKey = (list: string, key: string) => `${list}\u0000${key}`;
const useKey = (ownerId: string, field: string, rawEntryId: string) =>
  `${ownerId}\u0000${field}\u0000${rawEntryId}`;

function chunks<T>(items: readonly T[], size = WRITE_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const ENTRY_REF = {
  id: true,
  category: true,
  key: true,
  text: true,
  status: true,
  mergedIntoId: true,
} satisfies Prisma.SuggestionEntrySelect;

export type EntryRef = Prisma.SuggestionEntryGetPayload<{ select: typeof ENTRY_REF }>;

/** The entries these (list, key) pairs name, by pair. */
export async function findEntries(
  pairs: ReadonlyArray<{ list: string; key: string }>
): Promise<Map<string, EntryRef>> {
  const byList = new Map<string, Set<string>>();
  for (const { list, key } of pairs) {
    if (!key) continue;
    const keys = byList.get(list) ?? new Set<string>();
    keys.add(key);
    byList.set(list, keys);
  }
  const found = new Map<string, EntryRef>();
  // One query for a record's values, whatever lists they're in; long ones in parts
  const conditions = [...byList].flatMap(([list, keys]) =>
    chunks([...keys]).map((part) => ({ category: list, key: { in: part } }))
  );
  for (const part of chunks(conditions, 40)) {
    const rows = await prisma.suggestionEntry.findMany({
      where: { OR: part },
      select: ENTRY_REF,
    });
    for (const row of rows) found.set(pairKey(row.category, row.key), row);
  }
  return found;
}

/** The entry an entry's uses count for: a merged spelling's, else its own. */
const countedId = (entry: EntryRef) =>
  entry.status === SuggestionStatus.MERGED && entry.mergedIntoId ? entry.mergedIntoId : entry.id;

interface ValueSeen {
  list: SuggestionList;
  key: string;
  text: string;
  /** Some record using it is a person's (not an external job or a feed-made company) */
  byPerson: boolean;
}

/**
 * Each value's entry: found, or made (pending) for a value records use for
 * the first time and that looks like a value. Values that don't get none.
 */
async function entriesForValues(
  values: ReadonlyArray<{ list: SuggestionList; text: string; byPerson: boolean }>
): Promise<Map<string, EntryRef>> {
  const seen = new Map<string, ValueSeen>();
  for (const v of values) {
    const text = cleanSuggestionText(v.text);
    const key = suggestionKeyOf(text);
    if (!key) continue;
    const pk = pairKey(v.list, key);
    const had = seen.get(pk);
    if (had) had.byPerson ||= v.byPerson;
    else seen.set(pk, { list: v.list, key, text, byPerson: v.byPerson });
  }
  const found = await findEntries([...seen.values()]);
  const missing = [...seen.entries()]
    .filter(([pk, v]) => !found.has(pk) && junkReason(v.text, v.list) === null)
    .map(([, v]) => v);
  if (missing.length > 0) {
    for (const part of chunks(missing)) {
      await prisma.suggestionEntry.createMany({
        data: part.map((v) => ({
          category: v.list,
          key: v.key,
          text: v.text,
          status: SuggestionStatus.PENDING,
          source: (v.byPerson ? 'USER' : 'JOB_FEED') as SuggestionSource,
        })),
        skipDuplicates: true,
      });
    }
    const made = await findEntries(missing);
    for (const [pk, entry] of made) found.set(pk, entry);
  }
  return found;
}

/** A record as the harvest reads it: its id and the columns its fields are in. */
export type OwnerRow = { id: string } & Record<string, unknown>;

/** An external job, or a company a job feed made that no one has claimed: not a person. */
function isFeedOwner(kind: OwnerKind, row: OwnerRow): boolean {
  if (kind === 'JOB') return row.origin === JobOrigin.EXTERNAL;
  if (kind === 'COMPANY') return row.claimStatus === 'UNCLAIMED';
  return false;
}

interface UseRow {
  ownerId: string;
  field: string;
  rawEntryId: string;
  entryId: string;
  fromFeed: boolean;
}

/**
 * Record what these records use now (the live sync, once per record
 * written): new values become pending entries, uses the records dropped go,
 * and the counts of every entry that changed are recounted. Rows must carry
 * the columns of the kind's fields (fieldColumns), plus `origin` for jobs
 * and `claimStatus` for companies.
 */
export async function recordOwners(kind: OwnerKind, rows: readonly OwnerRow[]): Promise<void> {
  if (rows.length === 0) return;
  const specs = SUGGESTION_FIELDS[kind];
  const owners = rows.map((row) => {
    const fromFeed = isFeedOwner(kind, row);
    const values = specs.flatMap((spec) =>
      valuesOf(spec, row).map((v) => ({ field: spec.field, ...v }))
    );
    return { id: row.id, fromFeed, values };
  });
  const entries = await entriesForValues(
    owners.flatMap((o) => o.values.map((v) => ({ ...v, byPerson: !o.fromFeed })))
  );
  const desired = new Map<string, UseRow>();
  for (const o of owners) {
    for (const v of o.values) {
      const entry = entries.get(pairKey(v.list, suggestionKeyOf(v.text)));
      if (!entry) continue;
      desired.set(useKey(o.id, v.field, entry.id), {
        ownerId: o.id,
        field: v.field,
        rawEntryId: entry.id,
        entryId: countedId(entry),
        fromFeed: o.fromFeed,
      });
    }
  }
  await applyUses(
    kind,
    owners.map((o) => o.id),
    desired
  );
}

/** Make these records' stored uses the desired ones, and recount what changed. */
async function applyUses(
  kind: SuggestionOwnerKind,
  ownerIds: string[],
  desired: Map<string, UseRow>
): Promise<void> {
  const existing = await prisma.suggestionUse.findMany({
    where: { ownerKind: kind, ownerId: { in: ownerIds } },
    select: { ownerId: true, field: true, rawEntryId: true, entryId: true, fromFeed: true },
  });
  const have = new Map(existing.map((u) => [useKey(u.ownerId, u.field, u.rawEntryId), u]));
  const create: UseRow[] = [];
  const change: Array<{ from: UseRow; to: UseRow }> = [];
  for (const [k, u] of desired) {
    const h = have.get(k);
    if (!h) create.push(u);
    else if (h.entryId !== u.entryId || h.fromFeed !== u.fromFeed) change.push({ from: h, to: u });
  }
  const remove = existing.filter((u) => !desired.has(useKey(u.ownerId, u.field, u.rawEntryId)));
  if (create.length + change.length + remove.length === 0) return;

  for (const part of chunks(create)) {
    await prisma.suggestionUse.createMany({
      data: part.map((u) => ({ ownerKind: kind, ...u })),
      skipDuplicates: true,
    });
  }
  for (const part of chunks(remove, 300)) {
    await prisma.suggestionUse.deleteMany({
      where: {
        ownerKind: kind,
        OR: part.map((u) => ({ ownerId: u.ownerId, field: u.field, rawEntryId: u.rawEntryId })),
      },
    });
  }
  for (const { to } of change) {
    await prisma.suggestionUse.updateMany({
      where: { ownerKind: kind, ownerId: to.ownerId, field: to.field, rawEntryId: to.rawEntryId },
      data: { entryId: to.entryId, fromFeed: to.fromFeed },
    });
  }

  const gained = [...new Set(create.map((u) => u.entryId))];
  if (gained.length > 0) {
    for (const part of chunks(gained)) {
      await prisma.suggestionEntry.updateMany({
        where: { id: { in: part } },
        data: { lastUsedAt: new Date() },
      });
    }
  }
  await recount([
    ...gained,
    ...remove.map((u) => u.entryId),
    ...change.flatMap(({ from, to }) => [from.entryId, to.entryId]),
  ]);
}

/**
 * Forget what these records used (the live sync, for records it dropped:
 * deleted, closed, suspended or out of the directory).
 */
export async function forgetOwners(kind: OwnerKind, ownerIds: readonly string[]): Promise<void> {
  if (ownerIds.length === 0) return;
  for (const part of chunks(ownerIds)) {
    const gone = await prisma.suggestionUse.findMany({
      where: { ownerKind: kind, ownerId: { in: part } },
      select: { entryId: true },
      distinct: ['entryId'],
    });
    if (gone.length === 0) continue;
    await prisma.suggestionUse.deleteMany({ where: { ownerKind: kind, ownerId: { in: part } } });
    await recount(gone.map((g) => g.entryId));
  }
}

/**
 * Recount these entries (all of them without ids) from their uses, and
 * decide again whether each is live. Only entries whose numbers change are
 * written, so their search documents follow (the SuggestionEntry trigger).
 * Returns how many changed.
 */
export async function recount(entryIds?: readonly string[]): Promise<number> {
  if (entryIds) {
    const ids = [...new Set(entryIds)];
    if (ids.length === 0) return 0;
    let changed = 0;
    for (const part of chunks(ids)) {
      changed += await prisma.$executeRaw`
        UPDATE "SuggestionEntry" AS e SET
          "candidateCount" = c.cand,
          "companyCount" = c.comp,
          "jobCount" = c.jobs,
          "feedCount" = c.feed,
          "peopleCount" = c.cand + c.comp,
          "useCount" = c.cand + c.comp + c.jobs + c.feedco,
          "live" = (e."status" = 'APPROVED'
            OR (e."status" = 'PENDING' AND (c.jobs > 0 OR c.cand + c.comp >= ${LIVE_PEOPLE}))),
          "updatedAt" = CURRENT_TIMESTAMP
        FROM (
          SELECT x.id,
            (COUNT(DISTINCT u."ownerId") FILTER (WHERE u."ownerKind" = 'CANDIDATE'))::int AS cand,
            (COUNT(DISTINCT u."ownerId")
              FILTER (WHERE u."ownerKind" = 'COMPANY' AND NOT u."fromFeed"))::int AS comp,
            (COUNT(DISTINCT u."ownerId") FILTER (WHERE u."ownerKind" = 'JOB'))::int AS jobs,
            (COUNT(DISTINCT u."ownerId")
              FILTER (WHERE u."ownerKind" = 'COMPANY' AND u."fromFeed"))::int AS feedco,
            (COUNT(DISTINCT (u."ownerKind"::text || ':' || u."ownerId"))
              FILTER (WHERE u."fromFeed"))::int AS feed
          FROM unnest(${part}::text[]) AS x(id)
          LEFT JOIN "SuggestionUse" u ON u."entryId" = x.id
          GROUP BY x.id
        ) AS c
        WHERE e.id = c.id
          AND (e."candidateCount", e."companyCount", e."jobCount", e."feedCount", e."useCount", e."live")
            IS DISTINCT FROM
              (c.cand, c.comp, c.jobs, c.feed, c.cand + c.comp + c.jobs + c.feedco,
               (e."status" = 'APPROVED'
                 OR (e."status" = 'PENDING' AND (c.jobs > 0 OR c.cand + c.comp >= ${LIVE_PEOPLE}))))`;
    }
    return changed;
  }
  return prisma.$executeRaw`
    UPDATE "SuggestionEntry" AS e SET
      "candidateCount" = c.cand,
      "companyCount" = c.comp,
      "jobCount" = c.jobs,
      "feedCount" = c.feed,
      "peopleCount" = c.cand + c.comp,
      "useCount" = c.cand + c.comp + c.jobs + c.feedco,
      "live" = (e."status" = 'APPROVED'
        OR (e."status" = 'PENDING' AND (c.jobs > 0 OR c.cand + c.comp >= ${LIVE_PEOPLE}))),
      "updatedAt" = CURRENT_TIMESTAMP
    FROM (
      SELECT x.id,
        (COUNT(DISTINCT u."ownerId") FILTER (WHERE u."ownerKind" = 'CANDIDATE'))::int AS cand,
        (COUNT(DISTINCT u."ownerId")
          FILTER (WHERE u."ownerKind" = 'COMPANY' AND NOT u."fromFeed"))::int AS comp,
        (COUNT(DISTINCT u."ownerId") FILTER (WHERE u."ownerKind" = 'JOB'))::int AS jobs,
        (COUNT(DISTINCT u."ownerId")
          FILTER (WHERE u."ownerKind" = 'COMPANY' AND u."fromFeed"))::int AS feedco,
        (COUNT(DISTINCT (u."ownerKind"::text || ':' || u."ownerId"))
          FILTER (WHERE u."fromFeed"))::int AS feed
      FROM "SuggestionEntry" x
      LEFT JOIN "SuggestionUse" u ON u."entryId" = x.id
      GROUP BY x.id
    ) AS c
    WHERE e.id = c.id
      AND (e."candidateCount", e."companyCount", e."jobCount", e."feedCount", e."useCount", e."live")
        IS DISTINCT FROM
          (c.cand, c.comp, c.jobs, c.feed, c.cand + c.comp + c.jobs + c.feedco,
           (e."status" = 'APPROVED'
             OR (e."status" = 'PENDING' AND (c.jobs > 0 OR c.cand + c.comp >= ${LIVE_PEOPLE}))))`;
}

// ── Merging spellings ─────────────────────────────────────────────────────

/**
 * Make `sourceId` another spelling of `targetId` (same list): its uses, and
 * those of its own spellings, count for the target from now on; typing it
 * saves the target (canonicalizeForSave). The caller checks both entries.
 */
export async function mergeEntries(sourceId: string, targetId: string): Promise<void> {
  // What the source's own spelling counted for until now: itself, or the
  // entry it was a spelling of (an admin moving a spelling to another entry)
  const before = await prisma.suggestionUse.findMany({
    where: { rawEntryId: sourceId },
    select: { entryId: true },
    distinct: ['entryId'],
  });
  await prisma.$transaction(async (tx) => {
    await tx.suggestionEntry.updateMany({
      where: { mergedIntoId: sourceId },
      data: { mergedIntoId: targetId },
    });
    await tx.suggestionEntry.update({
      where: { id: sourceId },
      data: { status: SuggestionStatus.MERGED, mergedIntoId: targetId, pinned: false },
    });
    await tx.suggestionUse.updateMany({
      where: { OR: [{ entryId: sourceId }, { rawEntryId: sourceId }] },
      data: { entryId: targetId },
    });
  });
  await recount([sourceId, targetId, ...before.map((b) => b.entryId)]);
}

/**
 * Undo a merge: the spelling is its own entry again, approved when it came
 * from the starter lists or an admin, else back to waiting for review.
 */
export async function unmergeEntry(entryId: string): Promise<void> {
  const entry = await prisma.suggestionEntry.findUnique({
    where: { id: entryId },
    select: { status: true, source: true, mergedIntoId: true },
  });
  if (!entry || entry.status !== SuggestionStatus.MERGED) return;
  const status =
    entry.source === 'SEED' || entry.source === 'ADMIN'
      ? SuggestionStatus.APPROVED
      : SuggestionStatus.PENDING;
  await prisma.$transaction(async (tx) => {
    await tx.suggestionEntry.update({
      where: { id: entryId },
      data: { status, mergedIntoId: null },
    });
    await tx.suggestionUse.updateMany({
      where: { rawEntryId: entryId },
      data: { entryId },
    });
  });
  await recount([entryId, ...(entry.mergedIntoId ? [entry.mergedIntoId] : [])]);
}

// ── Starter data ──────────────────────────────────────────────────────────

interface SeedValue {
  list: SuggestionList;
  text: string;
  region?: string | null;
  parent?: string | null;
}

/** "Pune, Maharashtra" → "Maharashtra" */
const stateOf = (place: string) => {
  const parts = place.split(',').map((p) => p.trim());
  return parts.length > 1 ? (parts[parts.length - 1] ?? null) : null;
};

/** The starter lists: the seed file's, India's towns and cities, and the world's cities. */
function starterValues(): SeedValue[] {
  const out: SeedValue[] = [];
  for (const [list, items] of Object.entries(SEED_SUGGESTIONS)) {
    if (!isSuggestionList(list)) continue;
    for (const text of items) {
      out.push({ list, text, region: list === 'location' ? 'IN' : null });
    }
  }
  for (const text of INDIAN_CITIES) {
    out.push({ list: 'location', text, region: 'IN', parent: stateOf(text) });
  }
  for (const city of WORLD_CITIES) {
    out.push({
      list: 'location',
      text: city.text,
      region: city.region,
      parent: city.state ?? null,
    });
  }
  return out;
}

/**
 * These starter values as approved entries: made where missing, and approved
 * (in the starter's spelling) where a record brought them in first and no
 * admin has decided yet. Returns the entries by pair.
 */
async function ensureStarterEntries(values: readonly SeedValue[]): Promise<Map<string, EntryRef>> {
  const byPair = new Map<string, SeedValue & { key: string; text: string }>();
  for (const v of values) {
    const text = cleanSuggestionText(v.text);
    const key = suggestionKeyOf(text);
    if (!key) continue;
    const pk = pairKey(v.list, key);
    if (!byPair.has(pk)) byPair.set(pk, { ...v, key, text });
  }
  const found = await findEntries([...byPair.values()]);
  const missing = [...byPair.entries()].filter(([pk]) => !found.has(pk)).map(([, v]) => v);
  for (const part of chunks(missing)) {
    await prisma.suggestionEntry.createMany({
      data: part.map((v) => ({
        category: v.list,
        key: v.key,
        text: v.text,
        status: SuggestionStatus.APPROVED,
        source: 'SEED' as SuggestionSource,
        live: true,
        region: v.region ?? null,
        parent: v.parent ?? null,
      })),
      skipDuplicates: true,
    });
  }
  // Waiting with no admin's decision: the starter list vouches for it
  const waiting = [...found.entries()].filter(([, e]) => e.status === SuggestionStatus.PENDING);
  for (const [pk, entry] of waiting) {
    const seed = byPair.get(pk);
    await prisma.suggestionEntry.update({
      where: { id: entry.id },
      data: { status: SuggestionStatus.APPROVED, ...(seed ? { text: seed.text } : {}) },
    });
  }
  if (waiting.length > 0) await recount(waiting.map(([, e]) => e.id));
  return findEntries([...byPair.values()]);
}

async function markSeeded(keys: readonly string[]): Promise<void> {
  for (const part of chunks(keys)) {
    await prisma.suggestionSeedMark.createMany({
      data: part.map((key) => ({ key })),
      skipDuplicates: true,
    });
  }
}

/**
 * Bring in what the starter data has that was never brought in: values,
 * the skills' other spellings, and the contextual lists. Each is brought in
 * once (SuggestionSeedMark), so an admin's later change sticks. Cheap when
 * there's nothing new.
 */
export async function importStarterData(): Promise<{
  values: number;
  spellings: number;
  lists: number;
}> {
  const marked = new Set(
    (await prisma.suggestionSeedMark.findMany({ select: { key: true } })).map((m) => m.key)
  );

  // Values
  const values = starterValues().filter((v) => {
    const key = suggestionKeyOf(v.text);
    return key !== '' && !marked.has(`entry:${v.list}:${key}`);
  });
  if (values.length > 0) {
    for (const part of chunks(values, 5000)) await ensureStarterEntries(part);
    await markSeeded([...new Set(values.map((v) => `entry:${v.list}:${suggestionKeyOf(v.text)}`))]);
  }

  // The skills' other spellings
  const spellings = Object.entries(SKILL_ALIASES)
    .map(([alias, canonical]) => ({
      alias,
      canonical,
      key: suggestionKeyOf(alias),
      canonicalKey: suggestionKeyOf(canonical),
    }))
    .filter((s) => s.key && s.key !== s.canonicalKey && !marked.has(`alias:skill:${s.key}`));
  if (spellings.length > 0) {
    const canonical = await ensureStarterEntries(
      spellings.map((s) => ({ list: 'skill' as const, text: s.canonical }))
    );
    const existing = new Map(
      (
        await prisma.suggestionEntry.findMany({
          where: { category: 'skill', key: { in: spellings.map((s) => s.key) } },
          select: { id: true, key: true, status: true, source: true, reviewedAt: true },
        })
      ).map((e) => [e.key, e])
    );
    for (const s of spellings) {
      const target = canonical.get(pairKey('skill', s.canonicalKey));
      if (!target) continue;
      const targetId = countedId(target);
      const own = existing.get(s.key);
      // No admin has decided about it: waiting for review, or a starter value
      // nobody has reviewed ("GCP" is another spelling of "Google Cloud")
      const undecided =
        own &&
        own.reviewedAt === null &&
        (own.status === SuggestionStatus.PENDING ||
          (own.status === SuggestionStatus.APPROVED && own.source === 'SEED'));
      if (!own) {
        await prisma.suggestionEntry.createMany({
          data: [
            {
              category: 'skill',
              key: s.key,
              text: cleanSuggestionText(s.alias),
              status: SuggestionStatus.MERGED,
              source: 'SEED',
              mergedIntoId: targetId,
            },
          ],
          skipDuplicates: true,
        });
      } else if (undecided && own.id !== targetId) {
        await mergeEntries(own.id, targetId);
      }
    }
    await markSeeded(spellings.map((s) => `alias:skill:${s.key}`));
  }

  // Contextual lists
  const lists = SUGGESTION_GROUP_SEEDS.filter((g) => !marked.has(`group:${g.key}`));
  if (lists.length > 0) {
    const entries = await ensureStarterEntries(
      lists.flatMap((g) => g.items.map((text) => ({ list: g.list, text })))
    );
    const items: Array<{ groupKey: string; entryId: string; position: number }> = [];
    for (const g of lists) {
      const added = new Set<string>();
      for (const text of g.items) {
        const entry = entries.get(pairKey(g.list, suggestionKeyOf(text)));
        if (!entry || added.has(entry.id)) continue;
        added.add(entry.id);
        items.push({ groupKey: g.key, entryId: entry.id, position: added.size - 1 });
      }
    }
    for (const part of chunks(items)) {
      await prisma.suggestionGroupItem.createMany({ data: part, skipDuplicates: true });
    }
    await markSeeded(lists.map((g) => `group:${g.key}`));
  }

  const result = { values: values.length, spellings: spellings.length, lists: lists.length };
  if (result.values + result.spellings + result.lists > 0) {
    logger.info('Suggestion lists: starter data brought in', result);
  }
  return result;
}

// ── The full reconcile ────────────────────────────────────────────────────

const afterIdWhere = (afterId: string | undefined) => (afterId ? { id: { gt: afterId } } : {});

/** The columns the harvest reads, plus what tells a feed's record from a person's. */
function ownerSelect(kind: OwnerKind): Record<string, true> {
  const select: Record<string, true> = { id: true };
  for (const column of fieldColumns(kind)) select[column] = true;
  if (kind === 'JOB') select.origin = true;
  if (kind === 'COMPANY') select.claimStatus = true;
  return select;
}

/** The records whose values count, by the indices' own rules (search-scope.ts). */
async function loadOwners(
  kind: OwnerKind,
  afterId: string | undefined,
  take: number
): Promise<OwnerRow[]> {
  const page = { orderBy: { id: 'asc' as const }, take };
  if (kind === 'CANDIDATE') {
    return (await prisma.candidateProfile.findMany({
      where: { AND: [INDEXED_CANDIDATE, afterIdWhere(afterId)] },
      select: ownerSelect(kind) as Prisma.CandidateProfileSelect,
      ...page,
    })) as unknown as OwnerRow[];
  }
  if (kind === 'COMPANY') {
    return (await prisma.companyProfile.findMany({
      where: { AND: [IN_DIRECTORY, afterIdWhere(afterId)] },
      select: ownerSelect(kind) as Prisma.CompanyProfileSelect,
      ...page,
    })) as unknown as OwnerRow[];
  }
  return (await prisma.jobPost.findMany({
    where: { AND: [INDEXED_JOB, afterIdWhere(afterId)] },
    select: ownerSelect(kind) as Prisma.JobPostSelect,
    ...page,
  })) as unknown as OwnerRow[];
}

export interface ReconcileResult {
  candidates: number;
  companies: number;
  jobs: number;
  /** Records whose uses were forgotten: deleted, closed, suspended, hidden */
  forgotten: number;
  /** Entries whose counts or liveness changed in the final recount */
  recounted: number;
  startedAt: string;
  finishedAt: string;
  seconds: number;
}

/**
 * Read every record that counts again and make the uses match, forget the
 * records that no longer count, and recount every entry (nightly, and once
 * on the first start). Counts records with the same rules as the live sync.
 */
export async function reconcileAll(): Promise<ReconcileResult> {
  const started = new Date();
  const read: Record<OwnerKind, number> = { CANDIDATE: 0, COMPANY: 0, JOB: 0 };
  let forgotten = 0;
  for (const kind of OWNER_KINDS) {
    const counted = new Set<string>();
    let afterId: string | undefined;
    for (;;) {
      const rows = await loadOwners(kind, afterId, OWNER_BATCH);
      if (rows.length === 0) break;
      await recordOwners(kind, rows);
      for (const row of rows) counted.add(row.id);
      read[kind] += rows.length;
      if (rows.length < OWNER_BATCH) break;
      afterId = rows[rows.length - 1].id;
    }
    const owners = await prisma.suggestionUse.findMany({
      where: { ownerKind: kind },
      select: { ownerId: true },
      distinct: ['ownerId'],
    });
    const stale = owners.map((o) => o.ownerId).filter((id) => !counted.has(id));
    await forgetOwners(kind, stale);
    forgotten += stale.length;
  }
  const recounted = await recount();
  const finished = new Date();
  const result: ReconcileResult = {
    candidates: read.CANDIDATE,
    companies: read.COMPANY,
    jobs: read.JOB,
    forgotten,
    recounted,
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    seconds: Math.round((finished.getTime() - started.getTime()) / 1000),
  };
  await prisma.systemConfig.upsert({
    where: { key: HARVEST_KEY },
    create: { key: HARVEST_KEY, value: result as unknown as Prisma.InputJsonValue },
    update: { value: result as unknown as Prisma.InputJsonValue },
  });
  logger.info('Suggestion lists: reconciled with every record', result);
  return result;
}

/** The last full reconcile, if any. */
export async function lastReconcile(): Promise<ReconcileResult | null> {
  const row = await prisma.systemConfig.findUnique({ where: { key: HARVEST_KEY } });
  return (row?.value as unknown as ReconcileResult | undefined) ?? null;
}

let ready: Promise<void> | null = null;

/**
 * The catalogue before anything reads it: the starter data brought in, and
 * on the very first start every record's values counted. Once per process;
 * a failure lets the next caller try again.
 */
export function ensureCatalogReady(): Promise<void> {
  ready ??= (async () => {
    await importStarterData();
    if (!(await lastReconcile())) await reconcileAll();
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

// ── Saving in the list's spelling ─────────────────────────────────────────

/**
 * A record about to be saved, with each typed value in its list's spelling:
 * an approved entry's ("javascript" → "JavaScript"), or for another spelling
 * an admin merged, the entry it belongs to ("ReactJS" → "React"). Values no
 * entry knows, and those waiting for review or rejected, are kept as typed.
 * Fields that name the record itself (a job's title, a company's own name)
 * are never changed. Never fails a save: on any error, the data as it came.
 */
export async function canonicalizeForSave<T extends object>(kind: OwnerKind, data: T): Promise<T> {
  try {
    const record = data as unknown as Record<string, unknown>;
    const specs = SUGGESTION_FIELDS[kind].filter(
      (s) => s.canonical && record[s.shape.column] !== undefined
    );
    const values = specs.flatMap((s) => valuesOf(s, record));
    if (values.length === 0) return data;
    const found = await findEntries(
      values.map((v) => ({ list: v.list, key: suggestionKeyOf(v.text) }))
    );
    const targetIds = [...found.values()]
      .filter((e) => e.status === SuggestionStatus.MERGED && e.mergedIntoId)
      .map((e) => e.mergedIntoId as string);
    const targets = new Map(
      (targetIds.length > 0
        ? await prisma.suggestionEntry.findMany({
            where: { id: { in: [...new Set(targetIds)] } },
            select: ENTRY_REF,
          })
        : []
      ).map((t) => [t.id, t])
    );
    const replace: Replace = (list, text) => {
      const entry = found.get(pairKey(list, suggestionKeyOf(text)));
      if (!entry) return null;
      if (entry.status === SuggestionStatus.MERGED) {
        const target = entry.mergedIntoId ? targets.get(entry.mergedIntoId) : undefined;
        return target && target.status !== SuggestionStatus.REJECTED ? target.text : null;
      }
      return entry.status === SuggestionStatus.APPROVED ? entry.text : null;
    };
    const changed = rewriteRecord(kind, record, replace);
    return Object.keys(changed).length > 0 ? ({ ...record, ...changed } as unknown as T) : data;
  } catch (err) {
    logger.warn('Suggestion lists: values saved as typed', {
      kind,
      err: err instanceof Error ? err.message : err,
    });
    return data;
  }
}

// ── What the lists offer ──────────────────────────────────────────────────

/** How a value stands in its list, for the search boxes' suggestions. */
export interface ValueStanding {
  status: SuggestionStatus;
  live: boolean;
  /** The entry's spelling: a merged spelling's target */
  text: string;
}

/**
 * How each of these texts stands in a list, by key: rejected, merged into
 * another (with that one's spelling), live or waiting. Texts no entry knows
 * are left out.
 */
export async function standingsOf(
  list: string,
  texts: readonly string[]
): Promise<Map<string, ValueStanding>> {
  const keys = [...new Set(texts.map(suggestionKeyOf).filter(Boolean))];
  if (keys.length === 0) return new Map();
  // One query: a search box asks on every keystroke the cache hasn't seen
  const rows = await prisma.suggestionEntry.findMany({
    where: { category: list, key: { in: keys } },
    select: {
      key: true,
      text: true,
      status: true,
      live: true,
      mergedInto: { select: { text: true, live: true } },
    },
  });
  const out = new Map<string, ValueStanding>();
  for (const entry of rows) {
    if (entry.status === SuggestionStatus.MERGED) {
      if (entry.mergedInto) {
        out.set(entry.key, {
          status: entry.status,
          live: entry.mergedInto.live,
          text: entry.mergedInto.text,
        });
      }
      continue;
    }
    out.set(entry.key, { status: entry.status, live: entry.live, text: entry.text });
  }
  return out;
}

/**
 * The contextual lists as the forms show them (GET /search/suggest/groups):
 * each list's live entries in their order, a merged spelling shown as the
 * entry it belongs to, without repeats. Every list brought in is there, an
 * emptied one as empty, so the forms never fall back to the code's version.
 */
export async function contextualLists(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const brought = await prisma.suggestionSeedMark.findMany({
    where: { key: { startsWith: 'group:' } },
    select: { key: true },
  });
  for (const m of brought) out[m.key.slice('group:'.length)] = [];
  const items = await prisma.suggestionGroupItem.findMany({
    orderBy: [{ groupKey: 'asc' }, { position: 'asc' }],
    select: {
      groupKey: true,
      entry: {
        select: {
          text: true,
          live: true,
          status: true,
          mergedInto: { select: { text: true, live: true } },
        },
      },
    },
  });
  const seen = new Map<string, Set<string>>();
  for (const item of items) {
    const shown =
      item.entry.status === SuggestionStatus.MERGED ? item.entry.mergedInto : item.entry;
    if (!shown?.live) continue;
    const list = (out[item.groupKey] ??= []);
    const keys = seen.get(item.groupKey) ?? new Set<string>();
    seen.set(item.groupKey, keys);
    const k = shown.text.toLowerCase();
    if (keys.has(k)) continue;
    keys.add(k);
    list.push(shown.text);
  }
  return out;
}

/**
 * The approved roles a job title names, the most specific first ("Senior
 * Backend Developer (Node.js)" → "Backend Developer"): the job forms' role
 * suggestions (GET /search/suggest/roles-for-title).
 */
export async function rolesForTitle(title: string, limit = 8): Promise<string[]> {
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9+#]+/g, ' ')
      .trim();
  const t = ` ${words(title)} `;
  if (t.trim().length < 2) return [];
  const roles = await prisma.suggestionEntry.findMany({
    where: { category: 'role_category', status: SuggestionStatus.APPROVED },
    select: { text: true },
  });
  return roles
    .map((r) => ({ role: r.text, words: words(r.text) }))
    .filter((r) => r.words && t.includes(` ${r.words} `))
    .sort((a, b) => b.words.length - a.words.length)
    .slice(0, limit)
    .map((r) => r.role);
}

// ── The search index's documents ──────────────────────────────────────────

export const DOCUMENT_SELECT = {
  id: true,
  category: true,
  text: true,
  source: true,
  region: true,
  parent: true,
  pinned: true,
  useCount: true,
  createdAt: true,
  updatedAt: true,
  spellings: { where: { status: SuggestionStatus.MERGED }, select: { text: true } },
} satisfies Prisma.SuggestionEntrySelect;

export type DocumentRow = Prisma.SuggestionEntryGetPayload<{ select: typeof DOCUMENT_SELECT }>;

/** What the index holds: live entries only (approved, or waiting with enough use). */
export const LIVE_ENTRY = {
  live: true,
  status: { in: [SuggestionStatus.APPROVED, SuggestionStatus.PENDING] },
} satisfies Prisma.SuggestionEntryWhereInput;

/**
 * An entry's search document. `isActive` and `count` keep the fields the
 * suggest query read before (a pod on the previous version during a deploy
 * reads this index too); `live` is what the current query filters on, so a
 * document an older pod writes, which lacks it, is never offered.
 */
export function suggestionDocument(row: DocumentRow) {
  return {
    entryId: row.id,
    text: row.text,
    category: row.category,
    spellings: row.spellings.map((s) => s.text),
    count: row.useCount,
    pinned: row.pinned,
    live: true,
    isActive: true,
    source: row.source,
    region: row.region,
    parentCategory: row.parent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Live entries matching `where`, in id order after `afterId`, for writing documents. */
export function liveEntriesPage(
  where: Prisma.SuggestionEntryWhereInput,
  afterId: string | undefined,
  take: number
): Promise<DocumentRow[]> {
  return prisma.suggestionEntry.findMany({
    where: { AND: [LIVE_ENTRY, where, afterIdWhere(afterId)] },
    select: DOCUMENT_SELECT,
    orderBy: { id: 'asc' },
    take,
  });
}
