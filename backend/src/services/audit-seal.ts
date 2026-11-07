import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { currentAuditFacts } from '../audit/context';
import { auditAction } from '../audit/registry';
import { redactCredentials } from '../audit/redact';

/**
 * Audit log seals (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every entry carries a seal: an HMAC-SHA256, with a key kept outside the
 * database (AUDIT_SEAL_KEY), over the entry's facts in a canonical form. An
 * entry edited in the database no longer matches, and without the key the
 * seal can't be redone to hide it.
 *
 * What the old `checksum` got wrong, and this doesn't:
 * - It hashed `JSON.stringify(details)` as written, but Postgres stores JSON
 *   with its keys reordered ({method, url, body} comes back {url, body,
 *   method}), so even an untouched entry failed. Here keys are sorted at every
 *   level, which reads back the same however they are stored.
 * - It covered `performedBy`, which Postgres clears when an account is
 *   deleted (the foreign key's SET NULL: 171 entries on 6 Nov). Here the
 *   person is `actorId`, kept as written, linked to nothing.
 * - Service code that wrote entries directly had none: all writes now go
 *   through `sealAuditEntry`.
 * - Plain SHA-256 can be recomputed by anyone who edits the row; HMAC can't.
 *
 * Covered: id, action, entity, entityId, actorId, details, ipAddress,
 * userAgent, createdAt and sealedAt. Not covered: performedBy (cleared with
 * an account), isArchived (archiving), and the old checksum (kept as it was).
 *
 * Without the key (not set, or under 32 characters) entries are still
 * written, sealed plain (`s1:`); once the key is set, `sealPendingEntries`
 * seals them, and the entries from before seals, with it. The old
 * `checksum` column is left exactly as it was.
 */

export const SEAL_VERSION = 1;
const MIN_KEY_LENGTH = 32;
/** Sealed when written: the seal's time is the entry's own (allowing for clock steps). */
const AT_WRITE_MS = 5_000;

const KEYED_PREFIX = `h${SEAL_VERSION}.`;
const PLAIN_PREFIX = `s${SEAL_VERSION}:`;
const SEAL_FORMAT = new RegExp(
  `^(?:h${SEAL_VERSION}\\.([0-9a-f]{8})|s${SEAL_VERSION}):([0-9a-f]{64})$`
);

let warnedShortKey = false;

/** The HMAC key, or null: not set, or too short to trust (ignored, with a warning once). */
function sealKey(): string | null {
  // Read here, not through config/env: loading that validates the whole
  // environment, and every module that writes an audit entry loads this one.
  const key = process.env.AUDIT_SEAL_KEY?.trim();
  if (!key) return null;
  if (key.length < MIN_KEY_LENGTH) {
    if (!warnedShortKey) {
      warnedShortKey = true;
      logger.warn(
        `AUDIT_SEAL_KEY is under ${MIN_KEY_LENGTH} characters, so it is ignored: audit entries are sealed without a key`
      );
    }
    return null;
  }
  return key;
}

/** Which key sealed an entry, without revealing it: the first 8 hex of its own SHA-256. */
function keyId(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
}

/** Whether entries are being sealed with the key right now. */
export function sealKeyConfigured(): boolean {
  return sealKey() !== null;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((key) => [key, sortKeys(obj[key])])
    );
  }
  return value;
}

/**
 * JSON in one form however it was written or stored: the value as JSON keeps
 * it (dates as strings, undefined fields dropped, as Prisma writes them), with
 * object keys sorted at every level. Arrays keep their order.
 */
export function canonicalJson(value: unknown): string {
  const asStored = value === undefined ? null : JSON.parse(JSON.stringify(value));
  return JSON.stringify(sortKeys(asStored));
}

/** What a Json input is once stored: Prisma's null markers are a database null. */
function storedJson(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value === Prisma.JsonNull || value === Prisma.DbNull || value === Prisma.AnyNull) return null;
  return value;
}

/**
 * The columns a seal covers besides the id, the JSON and the times: every
 * fact of the entry (audit/context.ts, audit/registry.ts). Not covered:
 * performedBy (cleared with an account), and the upkeep columns (integrity,
 * chain, pseudonymisedAt, restoredFrom, isArchived, the old checksum).
 */
const SEALED_TEXT = [
  'action',
  'entity',
  'entityId',
  'actorId',
  'ipAddress',
  'userAgent',
  'category',
  'severity',
  'outcome',
  'actorType',
  'actorRole',
  'reason',
  'requestId',
  'sessionId',
  'source',
  'country',
  'city',
  'retention',
] as const;
type SealedText = (typeof SEALED_TEXT)[number];

/** The facts a seal covers. */
export type SealFacts = { [K in SealedText]: string | null } & {
  id: string;
  action: string;
  entity: string;
  details: unknown;
  changes: unknown;
  createdAt: Date;
  sealedAt: Date;
};

function sealPayload(facts: SealFacts): string {
  const text: Record<string, string | null> = {};
  for (const field of SEALED_TEXT) text[field] = facts[field] ?? null;
  return canonicalJson({
    v: SEAL_VERSION,
    id: facts.id,
    ...text,
    details: storedJson(facts.details),
    changes: storedJson(facts.changes),
    createdAt: facts.createdAt.toISOString(),
    sealedAt: facts.sealedAt.toISOString(),
  });
}

const sha256 = (payload: string) => crypto.createHash('sha256').update(payload).digest('hex');
const hmac = (key: string, payload: string) =>
  crypto.createHmac('sha256', key).update(payload).digest('hex');

/** `h1.<key id>:<hmac>` with the key, `s1:<sha256>` without. */
export function computeSeal(facts: SealFacts): string {
  const payload = sealPayload(facts);
  const key = sealKey();
  return key
    ? `${KEYED_PREFIX}${keyId(key)}:${hmac(key, payload)}`
    : `${PLAIN_PREFIX}${sha256(payload)}`;
}

/** An HMAC with the seal key over any text (the chain and archive manifests); null without the key. */
export function keyedDigest(text: string): string | null {
  const key = sealKey();
  return key ? `${keyId(key)}:${hmac(key, text)}` : null;
}

/** The facts of a row or an entry about to be written, as the seal reads them. */
function factsOf(
  entry: Partial<Record<SealedText, string | null | undefined>> & {
    id: string;
    action: string;
    entity: string;
    details?: unknown;
    changes?: unknown;
    createdAt: Date;
  },
  sealedAt: Date
): SealFacts {
  const text = {} as { [K in SealedText]: string | null };
  for (const field of SEALED_TEXT) text[field] = entry[field] ?? null;
  return {
    ...text,
    id: entry.id,
    action: entry.action,
    entity: entry.entity,
    details: entry.details,
    changes: entry.changes,
    createdAt: entry.createdAt,
    sealedAt,
  };
}

/** A Prisma null marker, kept as it is (a database null). */
const isNullMarker = (value: unknown) =>
  value === Prisma.JsonNull || value === Prisma.DbNull || value === Prisma.AnyNull;

/**
 * An audit entry as it is to be written, complete and sealed (6 Nov 2026).
 * Every writer goes through this, the audit service and the services that
 * write AuditLog directly alike, so every entry has the standard shape:
 * - its id and time (the seal covers them), and `actorId` keeping the person
 *   (`performedBy`, unless given);
 * - who and where from the request, job or webhook it is written in
 *   (audit/context.ts): actor type and role, session, request id, IP, user
 *   agent, country, city and source;
 * - the registry's category, severity and retention for the action;
 * - credentials redacted from its details and changes (audit/redact.ts).
 * Whatever the caller passed wins. Pure, so it can sit inside a
 * `prisma.$transaction([...])` like the write it wraps.
 */
export function sealAuditEntry(
  data: Prisma.AuditLogUncheckedCreateInput
): Prisma.AuditLogUncheckedCreateInput {
  const facts = currentAuditFacts();
  const info = auditAction(data.action);
  const id = data.id ?? crypto.randomUUID();
  const now = new Date();
  // An entry dated earlier (a module's history, mirrored) is sealed now, and
  // says so: it checks as unchanged since sealed, not as sealed when written
  const createdAt = data.createdAt ? new Date(data.createdAt) : now;
  const actorId = data.actorId !== undefined ? data.actorId : (data.performedBy ?? null);
  // The request's own user: its role and session are the entry's
  const requestActor = Boolean(actorId) && actorId === facts.actorId;
  const pick = <T>(given: T | undefined, fallback: T) => (given !== undefined ? given : fallback);
  const entry = {
    ...data,
    id,
    createdAt,
    actorId,
    details:
      data.details === undefined || isNullMarker(data.details)
        ? data.details
        : redactCredentials(data.details),
    changes:
      data.changes === undefined || isNullMarker(data.changes)
        ? data.changes
        : redactCredentials(data.changes),
    category: data.category ?? info.category,
    severity: data.severity ?? info.severity,
    retention: data.retention ?? info.retention,
    outcome: data.outcome ?? 'SUCCESS',
    actorType:
      data.actorType ?? (actorId && facts.actorType === 'ANONYMOUS' ? 'USER' : facts.actorType),
    actorRole: pick(data.actorRole, requestActor ? facts.actorRole : null),
    requestId: pick(data.requestId, facts.requestId),
    sessionId: pick(data.sessionId, requestActor ? facts.sessionId : null),
    source: data.source ?? facts.source,
    ipAddress: pick(data.ipAddress, facts.ipAddress),
    userAgent: pick(data.userAgent, facts.userAgent),
    country: pick(data.country, facts.country),
    city: pick(data.city, facts.city),
  };
  const seal = computeSeal(factsOf(entry, now));
  return { ...entry, seal, sealedAt: now };
}

/** How an entry stands against its seal (shown on the audit page). */
export type SealStatus =
  /** Sealed with the key when it was written, and unchanged */
  | 'VERIFIED'
  /** Written before seals; sealed with the key later (sealedAt), unchanged since */
  | 'UNCHANGED_SINCE_SEALED'
  /** Matches a seal made without the key: no proof against a deliberate edit */
  | 'MATCHES_WITHOUT_KEY'
  /** No longer matches its seal: changed since it was sealed */
  | 'CHANGED'
  /** Sealed with a key other than the current one (a key change) */
  | 'OTHER_KEY'
  /** Sealed with the key, which isn't set here: can't be checked */
  | 'NO_KEY'
  /** No seal yet: written before seals, sealed once the key is set */
  | 'NOT_SEALED';

export type SealableRow = { [K in SealedText]: string | null } & {
  id: string;
  action: string;
  entity: string;
  details: unknown;
  changes: unknown;
  createdAt: Date;
  seal: string | null;
  sealedAt: Date | null;
};

function sameDigest(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function checkSeal(row: SealableRow): { status: SealStatus; sealedAt: Date | null } {
  if (!row.seal || !row.sealedAt) return { status: 'NOT_SEALED', sealedAt: null };
  const sealedAt = row.sealedAt;
  const format = SEAL_FORMAT.exec(row.seal);
  // Not a seal this code makes: someone wrote it
  if (!format) return { status: 'CHANGED', sealedAt };
  const [, sealedKeyId, digest] = format;
  const payload = sealPayload(factsOf(row, sealedAt));
  if (sealedKeyId === undefined) {
    return {
      status: sameDigest(sha256(payload), digest) ? 'MATCHES_WITHOUT_KEY' : 'CHANGED',
      sealedAt,
    };
  }
  const key = sealKey();
  if (!key) return { status: 'NO_KEY', sealedAt };
  if (keyId(key) !== sealedKeyId) return { status: 'OTHER_KEY', sealedAt };
  if (!sameDigest(hmac(key, payload), digest)) return { status: 'CHANGED', sealedAt };
  const atWrite = Math.abs(sealedAt.getTime() - row.createdAt.getTime()) <= AT_WRITE_MS;
  return { status: atWrite ? 'VERIFIED' : 'UNCHANGED_SINCE_SEALED', sealedAt };
}

/** The columns a seal check reads (and the chain, the archive and the exports). */
export const SEALABLE_SELECT = {
  id: true,
  action: true,
  entity: true,
  entityId: true,
  performedBy: true,
  actorId: true,
  details: true,
  changes: true,
  ipAddress: true,
  userAgent: true,
  category: true,
  severity: true,
  outcome: true,
  actorType: true,
  actorRole: true,
  reason: true,
  requestId: true,
  sessionId: true,
  source: true,
  country: true,
  city: true,
  retention: true,
  createdAt: true,
  seal: true,
  sealedAt: true,
} as const;

const PLAIN_CURSOR_KEY = 'audit:seal:plain-cursor';

/**
 * Seal with the key what isn't yet (every 10 minutes, jobs/audit-seal.queue.ts):
 * - entries with no seal (written before seals): sealed as they are now, with
 *   `actorId` from `performedBy` where it is still there, and `sealedAt` now:
 *   the seal vouches for them from today, not for what came before;
 * - entries sealed without the key (`s1:`): sealed again with it only while
 *   they still match; one that doesn't is left as it is, as the evidence.
 * Nothing else changes; the old `checksum` stays. Does nothing without the key.
 */
export async function sealPendingEntries(batch = 500): Promise<{
  sealed: number;
  upgraded: number;
  mismatched: number;
  skipped?: string;
}> {
  const key = sealKey();
  if (!key) return { sealed: 0, upgraded: 0, mismatched: 0, skipped: 'AUDIT_SEAL_KEY is not set' };
  const { redis } = await import('../config/redis');
  let sealed = 0;
  let upgraded = 0;
  let mismatched = 0;

  const unsealed = await prisma.auditLog.findMany({
    where: { seal: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: batch,
    select: SEALABLE_SELECT,
  });
  for (const row of unsealed) {
    const actorId = row.actorId ?? row.performedBy ?? null;
    // The registry's facts for its action, as a new entry has them; the
    // outcome isn't known (until 6 Nov 2026 entries were written before the
    // request ran), so it stays empty
    const info = auditAction(row.action);
    const filled = {
      actorId,
      category: row.category ?? info.category,
      severity: row.severity ?? info.severity,
      retention: row.retention ?? info.retention,
      actorType: row.actorType ?? (actorId ? 'USER' : null),
    };
    const sealedAt = new Date();
    const seal = computeSeal({ ...row, ...filled, sealedAt });
    // Only if still unsealed: two runs never seal one entry twice
    const done = await prisma.auditLog.updateMany({
      where: { id: row.id, seal: null },
      data: { ...filled, seal, sealedAt },
    });
    sealed += done.count;
  }

  // Sealed without the key: after the last one looked at, so a mismatch,
  // left as it is, never holds the walk up.
  const cursor = await redis.get(PLAIN_CURSOR_KEY).catch(() => null);
  const [afterAt, afterId] = cursor ? cursor.split('|') : [];
  const plain = await prisma.auditLog.findMany({
    where: {
      seal: { startsWith: PLAIN_PREFIX },
      ...(afterAt
        ? {
            OR: [
              { createdAt: { gt: new Date(afterAt) } },
              { createdAt: new Date(afterAt), id: { gt: afterId } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: batch,
    select: SEALABLE_SELECT,
  });
  for (const row of plain) {
    if (checkSeal(row).status !== 'MATCHES_WITHOUT_KEY') {
      mismatched++;
      continue;
    }
    const sealedAt = new Date();
    const seal = computeSeal({ ...row, sealedAt });
    const done = await prisma.auditLog.updateMany({
      where: { id: row.id, seal: row.seal },
      data: { seal, sealedAt },
    });
    upgraded += done.count;
  }
  const last = plain[plain.length - 1];
  if (last) {
    await redis
      .set(PLAIN_CURSOR_KEY, `${last.createdAt.toISOString()}|${last.id}`)
      .catch(() => undefined);
  }

  if (sealed || upgraded || mismatched) {
    logger.info('Audit entries sealed with the key', { sealed, upgraded, mismatched });
  }
  if (mismatched) {
    logger.warn(`${mismatched} audit entries no longer match the seal they were written with`);
  }
  return { sealed, upgraded, mismatched };
}

const CHECK_CURSOR_KEY = 'audit:seal:check-cursor';
const RECENT_MS = 48 * 3_600_000;
const OLDER_PER_RUN = 5_000;
const ALERT_IDS = 10;

/**
 * The daily check (jobs/audit-seal.queue.ts): every entry from the last two
 * days, and the next 5,000 older ones (a cursor that starts again at the
 * oldest), so every entry is checked over time at a bounded cost. Changed
 * entries alert the super admins.
 */
export async function checkEntrySeals(
  opts: { alert?: boolean } = {}
): Promise<Record<SealStatus, number> & { checked: number; changedIds: string[] }> {
  const counts: Record<SealStatus, number> = {
    VERIFIED: 0,
    UNCHANGED_SINCE_SEALED: 0,
    MATCHES_WITHOUT_KEY: 0,
    CHANGED: 0,
    OTHER_KEY: 0,
    NO_KEY: 0,
    NOT_SEALED: 0,
  };
  const { redis } = await import('../config/redis');
  const changed: string[] = [];
  const tally = (rows: SealableRow[]) => {
    for (const row of rows) {
      const { status } = checkSeal(row);
      counts[status]++;
      if (status === 'CHANGED') changed.push(row.id);
    }
  };

  const since = new Date(Date.now() - RECENT_MS);
  // In pages, so a busy day never loads at once
  let recentCursor: { createdAt: Date; id: string } | null = null;
  for (;;) {
    const page: Array<SealableRow & { performedBy: string | null }> =
      await prisma.auditLog.findMany({
        where: {
          createdAt: { gte: since },
          ...(recentCursor
            ? {
                OR: [
                  { createdAt: { gt: recentCursor.createdAt } },
                  { createdAt: recentCursor.createdAt, id: { gt: recentCursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 1_000,
        select: SEALABLE_SELECT,
      });
    tally(page);
    if (page.length < 1_000) break;
    const tail = page[page.length - 1];
    recentCursor = { createdAt: tail.createdAt, id: tail.id };
  }

  const cursor = await redis.get(CHECK_CURSOR_KEY).catch(() => null);
  const [afterAt, afterId] = cursor ? cursor.split('|') : [];
  const older = await prisma.auditLog.findMany({
    where: {
      createdAt: { lt: since },
      ...(afterAt
        ? {
            OR: [
              { createdAt: { gt: new Date(afterAt) } },
              { createdAt: new Date(afterAt), id: { gt: afterId } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: OLDER_PER_RUN,
    select: SEALABLE_SELECT,
  });
  tally(older);
  const tail = older[older.length - 1];
  // A short page reached the newest older entry: start again at the oldest
  const next =
    older.length === OLDER_PER_RUN && tail ? `${tail.createdAt.toISOString()}|${tail.id}` : '';
  await (next ? redis.set(CHECK_CURSOR_KEY, next) : redis.del(CHECK_CURSOR_KEY)).catch(
    () => undefined
  );

  const checked = Object.values(counts).reduce((a, b) => a + b, 0);
  logger.info('Audit entry seals checked', { checked, ...counts });
  // The integrity run (audit/integrity.ts) alerts on every channel itself
  if (counts.CHANGED > 0 && opts.alert !== false) {
    await alertChanged(counts.CHANGED, changed.slice(0, ALERT_IDS));
  }
  return { ...counts, checked, changedIds: changed.slice(0, 100) };
}

async function alertChanged(count: number, ids: string[]): Promise<void> {
  logger.warn(`${count} audit entries no longer match their seal`, { ids });
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', isActive: true, isSuspended: false },
      select: { id: true },
    });
    const { notificationService } = await import('./notification.service');
    for (const admin of admins) {
      await notificationService
        .send({
          userId: admin.id,
          title: 'Audit entries changed',
          message: `${count} audit ${count === 1 ? 'entry no longer matches its' : 'entries no longer match their'} seal: changed in the database since they were sealed. First: ${ids.join(', ')}.`,
          type: 'ERROR',
          category: 'security',
          link: '/admin/audit-logs',
          channels: ['in_app', 'fcm', 'web_push'],
          isEssential: true,
        })
        .catch(() => undefined);
    }
  } catch (err) {
    logger.error('Could not alert the super admins about changed audit entries', {
      err: err instanceof Error ? err.message : err,
    });
  }
}
