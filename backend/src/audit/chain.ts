import crypto from 'crypto';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { keyedDigest, sealKeyConfigured } from '../services/audit-seal';

/**
 * The audit trail's hash chain (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A seal proves an entry unchanged; the chain proves none was taken away.
 * Every entry sealed with the key gets the next number in the chain and a
 * link to the one before:
 *
 *   link(n) = HMAC(key, "audit-chain|1|" + link(n-1) + "|" + n + "|" + id + "|" + seal)
 *
 * (the seal it was chained with: `originalSeal` once pseudonymised). Every
 * 5 minutes the entries not yet chained are added, in the order they were
 * sealed. Removing an entry, or changing a seal, breaks every link after it;
 * without the key no one can make the links again.
 *
 * Off-site: each day (IST) the chain's head — its last number and link — is
 * kept in AuditChainAnchor and also written outside the database: to the
 * private audit bucket and to Slack and Discord. A chain rewritten in the
 * database no longer meets those copies.
 *
 * An entry deleted at the end of its retention leaves a tombstone (its
 * number, id, link and archive), so the chain still checks through it. A
 * number with neither an entry nor a tombstone is a gap.
 */

const GENESIS = 'genesis';
const LOCK_KEY = 'audit:chain:lock';
const BATCH = 1_000;

/** The link for entry `seq` after `previous`. */
export function chainLink(previous: string, seq: bigint, id: string, seal: string): string {
  const text = `audit-chain|1|${previous}|${seq.toString()}|${id}|${seal}`;
  return keyedDigest(text) ?? `s:${crypto.createHash('sha256').update(text).digest('hex')}`;
}

async function withLock<T>(fn: () => Promise<T>): Promise<T | null> {
  const { redis } = await import('../config/redis');
  const token = crypto.randomUUID();
  const got = await redis.set(LOCK_KEY, token, 'EX', 300, 'NX');
  if (got !== 'OK') return null;
  try {
    return await fn();
  } finally {
    const held = await redis.get(LOCK_KEY).catch(() => null);
    if (held === token) await redis.del(LOCK_KEY).catch(() => undefined);
  }
}

/** The chain's last entry: its number and link (from a tombstone if it was deleted). */
async function head(): Promise<{ seq: bigint; hash: string }> {
  const [entry, tomb] = await Promise.all([
    prisma.auditLog.findFirst({
      where: { chainSeq: { not: null } },
      orderBy: { chainSeq: 'desc' },
      select: { chainSeq: true, chainHash: true },
    }),
    prisma.auditChainTombstone.findFirst({ orderBy: { seq: 'desc' } }),
  ]);
  const fromEntry =
    entry?.chainSeq != null ? { seq: entry.chainSeq, hash: entry.chainHash ?? GENESIS } : null;
  const fromTomb = tomb ? { seq: tomb.seq, hash: tomb.chainHash } : null;
  if (fromEntry && fromTomb) return fromEntry.seq > fromTomb.seq ? fromEntry : fromTomb;
  return fromEntry ?? fromTomb ?? { seq: 0n, hash: GENESIS };
}

/** Chain the entries sealed with the key that aren't yet (every 5 minutes). */
export async function extendChain(): Promise<{
  chained: number;
  head: string | null;
  skipped?: string;
}> {
  if (!sealKeyConfigured()) return { chained: 0, head: null, skipped: 'AUDIT_SEAL_KEY is not set' };
  const done = await withLock(async () => {
    let { seq, hash } = await head();
    let chained = 0;
    for (;;) {
      const rows = await prisma.auditLog.findMany({
        where: { chainSeq: null, seal: { startsWith: 'h1.' } },
        orderBy: [{ sealedAt: 'asc' }, { id: 'asc' }],
        take: BATCH,
        select: { id: true, seal: true, originalSeal: true },
      });
      if (rows.length === 0) break;
      for (const row of rows) {
        const next = seq + 1n;
        const link = chainLink(hash, next, row.id, row.originalSeal ?? row.seal!);
        // Only while unchained: a run that overlapped never numbers an entry twice
        const updated = await prisma.auditLog.updateMany({
          where: { id: row.id, chainSeq: null },
          data: { chainSeq: next, chainHash: link },
        });
        if (updated.count === 1) {
          seq = next;
          hash = link;
          chained++;
        }
      }
      if (rows.length < BATCH) break;
    }
    return { chained, head: seq > 0n ? seq.toString() : null };
  });
  return done ?? { chained: 0, head: null, skipped: 'another run is chaining' };
}

/** The IST day a time is in: `2026-11-06`. */
export function istDay(at: Date = new Date()): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Keep yesterday's (IST) chain head outside the database: in the anchors
 * table, the private audit bucket, and Slack and Discord. Once a day.
 */
export async function anchorChain(day: string = istDay(new Date(Date.now() - 86_400_000))) {
  const existing = await prisma.auditChainAnchor.findUnique({ where: { day } });
  if (existing) return { day, anchored: false, reason: 'already anchored' };
  await extendChain();
  const top = await head();
  if (top.seq === 0n) return { day, anchored: false, reason: 'nothing chained yet' };
  const [entriesThatDay] = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*) AS n FROM "AuditLog"
    WHERE ((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date) = ${day}::date`;
  const record = {
    day,
    seq: top.seq.toString(),
    hash: top.hash,
    entries: Number(entriesThatDay?.n ?? 0n),
    at: new Date().toISOString(),
  };
  const signature = keyedDigest(`audit-anchor|${record.day}|${record.seq}|${record.hash}`);
  const stored: string[] = [];

  try {
    const { putObject, storageConfigured } = await import('./storage');
    if (await storageConfigured()) {
      await putObject(
        `anchors/${day}.json`,
        JSON.stringify({ ...record, signature }, null, 2),
        'application/json'
      );
      stored.push('r2');
    }
  } catch (err) {
    logger.warn('Audit chain anchor not stored in the bucket', {
      err: err instanceof Error ? err.message : err,
    });
  }
  try {
    const { postToChannels } = await import('./alerts');
    const sent = await postToChannels(
      `Audit chain anchor ${day}: entry ${record.seq}, link ${record.hash.slice(0, 24)}…, ${record.entries} entries that day${signature ? `, signed ${signature.slice(0, 20)}…` : ''}`,
      { slack: true, discord: true }
    );
    stored.push(...sent);
  } catch (err) {
    logger.warn('Audit chain anchor not posted', { err: err instanceof Error ? err.message : err });
  }

  await prisma.auditChainAnchor.create({
    data: {
      day,
      seq: top.seq,
      hash: top.hash,
      entries: record.entries,
      storedAt: stored.join(',') || null,
    },
  });
  const { AuditService } = await import('../services/audit.service');
  await AuditService.log({
    action: 'AUDIT_CHAIN_ANCHORED',
    entity: 'AuditChainAnchor',
    entityId: day,
    performedBy: null,
    details: { ...record, storedAt: stored },
  });
  return { day, anchored: true, seq: record.seq, storedAt: stored };
}

export interface ChainCheck {
  checked: number;
  breaks: Array<{ seq: string; id: string; problem: string }>;
  gaps: Array<{ from: string; to: string }>;
  anchorsChecked: number;
  anchorMismatches: Array<{ day: string; seq: string }>;
}

/**
 * Walk the chain and check every link, the gaps, and the anchors. Paged, so
 * a long chain never loads at once.
 */
export async function verifyChain(): Promise<ChainCheck> {
  const result: ChainCheck = {
    checked: 0,
    breaks: [],
    gaps: [],
    anchorsChecked: 0,
    anchorMismatches: [],
  };
  if (!sealKeyConfigured()) return result;
  const tombs = new Map(
    (await prisma.auditChainTombstone.findMany({ select: { seq: true, chainHash: true } })).map(
      (t) => [t.seq, t.chainHash]
    )
  );
  const anchors = await prisma.auditChainAnchor.findMany({
    select: { day: true, seq: true, hash: true },
  });
  const anchorAt = new Map(anchors.map((a) => [a.seq, a]));
  const anchorsSeen = new Set<bigint>();
  const note = (seq: bigint, hash: string) => {
    const anchor = anchorAt.get(seq);
    if (!anchor) return;
    anchorsSeen.add(seq);
    result.anchorsChecked++;
    if (anchor.hash !== hash) {
      result.anchorMismatches.push({ day: anchor.day, seq: seq.toString() });
    }
  };
  /** Numbers from `from` up to `to`: tombstones, or else gaps. */
  const between = (from: bigint, to: bigint) => {
    let gapFrom: bigint | null = null;
    for (let n = from; n <= to; n++) {
      const tomb = tombs.get(n);
      if (tomb !== undefined) {
        note(n, tomb);
        if (gapFrom !== null) {
          result.gaps.push({ from: gapFrom.toString(), to: (n - 1n).toString() });
        }
        gapFrom = null;
      } else if (gapFrom === null) gapFrom = n;
    }
    if (gapFrom !== null) result.gaps.push({ from: gapFrom.toString(), to: to.toString() });
  };

  let previous: { seq: bigint; hash: string } | null = null;
  for (;;) {
    const rows: Array<{
      id: string;
      chainSeq: bigint | null;
      chainHash: string | null;
      seal: string | null;
      originalSeal: string | null;
    }> = await prisma.auditLog.findMany({
      where: { chainSeq: previous === null ? { not: null } : { gt: previous.seq } },
      orderBy: { chainSeq: 'asc' },
      take: 2_000,
      select: { id: true, chainSeq: true, chainHash: true, seal: true, originalSeal: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      const seq = row.chainSeq!;
      const start: bigint = previous ? previous.seq + 1n : 1n;
      if (start < seq) between(start, seq - 1n);
      // The link before it: the entry just checked, a tombstone, or the start
      const prevHash =
        seq === 1n
          ? GENESIS
          : previous && previous.seq === seq - 1n
            ? previous.hash
            : tombs.get(seq - 1n);
      // After a gap the entry's own link can't be checked; the ones after it can
      if (prevHash !== undefined) {
        const expected = chainLink(prevHash, seq, row.id, row.originalSeal ?? row.seal ?? '');
        if (expected !== row.chainHash) {
          result.breaks.push({ seq: seq.toString(), id: row.id, problem: 'link does not match' });
        }
      }
      note(seq, row.chainHash ?? '');
      previous = { seq, hash: row.chainHash ?? '' };
      result.checked++;
    }
  }
  // Entries deleted at the end of the chain
  const lastTomb = [...tombs.keys()].reduce<bigint>((a, b) => (b > a ? b : a), 0n);
  if (lastTomb > (previous?.seq ?? 0n)) between((previous?.seq ?? 0n) + 1n, lastTomb);
  // An anchored entry that is neither in the trail nor a tombstone
  for (const anchor of anchors) {
    if (!anchorsSeen.has(anchor.seq)) {
      result.anchorMismatches.push({ day: anchor.day, seq: anchor.seq.toString() });
    }
  }
  return result;
}

/** Where the chain stands, for the audit page. */
export async function chainStatus() {
  const [top, unchained, anchors, tombstones] = await Promise.all([
    head(),
    prisma.auditLog.count({ where: { chainSeq: null } }),
    prisma.auditChainAnchor.findMany({ orderBy: { day: 'desc' }, take: 14 }),
    prisma.auditChainTombstone.count(),
  ]);
  return {
    head: top.seq > 0n ? { seq: top.seq.toString(), hash: top.hash } : null,
    unchained,
    tombstones,
    anchors: anchors.map((a) => ({ ...a, seq: a.seq.toString() })),
  };
}
