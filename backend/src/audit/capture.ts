import { Prisma } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { canonicalJson } from '../services/audit-seal';
import { keptValue, type AuditChanges } from './diff';
import { CREDENTIAL_KEYS, FREE_TEXT_KEYS, REDACTED } from './redact';

/**
 * Before and after, for the record an action changes (7 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The `audit()` middleware (middleware/audit.ts) reads the record its entry
 * is about just before the route's handler runs, and again once the response
 * is sent: the entry's `changes` are the fields that differ, before and
 * after. Only for a request that changes one record the route names (PATCH,
 * PUT, POST or DELETE, with the record's id: not a bulk request, and not a
 * create, which has no before and whose input is in the details already),
 * only when the entity is a Prisma model keyed by `id`, and only when the
 * handler didn't say what changed itself (`res.locals.auditChanges`).
 *
 * What an entry keeps of a changed field:
 * - a secret (a password, token, hash, key, anything encrypted): that it
 *   changed, never from or to what;
 * - text a person wrote (a message, a note): that it changed, and its length;
 * - bookkeeping (createdAt, updatedAt): nothing;
 * - anything else: before and after, a long value cut short (audit/diff.ts).
 *
 * The person the record belongs to (a User itself, or a record's `userId`)
 * becomes the entry's `subjectId`, so that pseudonymising a deleted account
 * finds the entries holding their details (audit/retention.ts).
 */

/** A model whose records can be captured. */
export interface CapturableModel {
  name: string;
  /** The client's property for it: `jobPost` */
  delegate: string;
  idType: 'String' | 'Int';
  /** The fields an entry may show */
  fields: string[];
  /** Found by its owner on a /me route (a unique `userId`) */
  userIdUnique: boolean;
  /** Whose record it is: a User itself, or the one its `userId` names */
  owner: 'self' | 'userId' | null;
}

/** One record as it was before the handler ran. */
export interface Snapshot {
  model: CapturableModel;
  where: Record<string, unknown>;
  row: Record<string, unknown>;
  subjectId: string | null;
}

/** Entities written under another name than their model's. */
const MODEL_OF: Record<string, string> = { Job: 'JobPost' };

/** Never captured: their rows are credentials, or the trail itself. */
const NEVER = new Set([
  'Session',
  'RefreshToken',
  'MfaTrustedDevice',
  'WebAuthnCredential',
  'DeviceToken',
  'PaymentMethodToken',
  'AuditLog',
  'AuditChainAnchor',
  'AuditChainTombstone',
]);

/** Bookkeeping that changes with every write. */
const BOOKKEEPING = new Set(['createdAt', 'updatedAt']);

/** Field names that hold a secret: shown as changed, never what to. */
const SECRET_FIELD =
  /password|passwd|pass(?:enc|hash)?$|secret|token|hash|otp|salt|api_?key|private_?key|public_?key|access_?key|signing_?key|encrypted|enc$|cipher|credential|backup_?codes?|recovery_?codes?/i;

/** The most fields one entry shows; the rest are counted. */
const MAX_FIELDS = 60;
const READ_TIMEOUT_MS = 1_500;

let models: Map<string, CapturableModel> | undefined;

/** The models that can be captured, from the client's description of the schema. */
function catalogue(): Map<string, CapturableModel> {
  if (models) return models;
  models = new Map();
  try {
    for (const m of Prisma.dmmf?.datamodel?.models ?? []) {
      if (NEVER.has(m.name)) continue;
      const id = m.fields.find((f) => f.isId);
      if (!id || id.name !== 'id' || (id.type !== 'String' && id.type !== 'Int')) continue;
      const scalars = m.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum');
      models.set(m.name, {
        name: m.name,
        delegate: m.name.charAt(0).toLowerCase() + m.name.slice(1),
        idType: id.type,
        fields: scalars
          .filter((f) => !BOOKKEEPING.has(f.name) && f.type !== 'Bytes')
          .map((f) => f.name),
        userIdUnique: scalars.some((f) => f.name === 'userId' && f.isUnique),
        owner:
          m.name === 'User' ? 'self' : scalars.some((f) => f.name === 'userId') ? 'userId' : null,
      });
    }
  } catch (err) {
    logger.warn('Audit capture: no model description, nothing is captured', {
      err: err instanceof Error ? err.message : err,
    });
  }
  return models;
}

/** The model an entity names, if its records can be captured. */
export function capturable(entity: string): CapturableModel | null {
  return catalogue().get(MODEL_OF[entity] ?? entity) ?? null;
}

type Delegate = { findUnique?: (args: { where: Record<string, unknown> }) => Promise<unknown> };

/** One record, or null when there is none; undefined when it couldn't be read. */
async function read(
  model: CapturableModel,
  where: Record<string, unknown>
): Promise<Record<string, unknown> | null | undefined> {
  const delegate = (prisma as unknown as Record<string, Delegate | undefined>)[model.delegate];
  if (typeof delegate?.findUnique !== 'function') return undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const row = await Promise.race([
      delegate.findUnique({ where }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), READ_TIMEOUT_MS);
        timer.unref?.();
      }),
    ]);
    if (row === undefined) return undefined;
    return row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
  } catch (err) {
    logger.debug('Audit capture: record not read', {
      model: model.name,
      err: err instanceof Error ? err.message : err,
    });
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function ownerOf(model: CapturableModel, row: Record<string, unknown>): string | null {
  const value = model.owner === 'self' ? row.id : model.owner === 'userId' ? row.userId : null;
  return typeof value === 'string' && value ? value : null;
}

/**
 * The record before the handler changes it: by its id, or on a /me route
 * (`self`) by its owner when the model has one per person. Never throws.
 */
export async function snapshot(
  model: CapturableModel,
  id: string,
  self: boolean
): Promise<Snapshot | null> {
  try {
    let where: Record<string, unknown>;
    if (self && model.name !== 'User' && model.userIdUnique) {
      where = { userId: id };
    } else if (model.idType === 'Int') {
      const key = Number(id);
      if (!Number.isSafeInteger(key)) return null;
      where = { id: key };
    } else {
      if (!id || id.length > 191) return null;
      where = { id };
    }
    const row = await read(model, where);
    if (!row) return null;
    return { model, where, row, subjectId: ownerOf(model, row) };
  } catch {
    return null;
  }
}

/** A JSON-safe form of a column's value. */
function plain(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toString();
  return value;
}

const textNote = (value: unknown) =>
  value === null
    ? null
    : typeof value === 'string'
      ? `[text, ${value.length} characters]`
      : '[text]';

/**
 * What changed between two versions of a record, as an entry keeps it (see
 * above). `hidden` are field names a route keeps out besides the secrets.
 */
export function recordChanges(
  model: CapturableModel,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  hidden: string[] = []
): { changes: AuditChanges | null; omitted: number } {
  const alsoHidden = new Set(hidden.map((h) => h.toLowerCase()));
  const changes: AuditChanges = {};
  let kept = 0;
  let omitted = 0;
  for (const field of model.fields) {
    const was = plain(before?.[field]);
    const now = plain(after?.[field]);
    if (canonicalJson(was) === canonicalJson(now)) continue;
    if (kept >= MAX_FIELDS) {
      omitted++;
      continue;
    }
    kept++;
    const name = field.toLowerCase();
    if (SECRET_FIELD.test(field) || CREDENTIAL_KEYS.has(name) || alsoHidden.has(name)) {
      changes[field] = { before: REDACTED, after: REDACTED };
    } else if (FREE_TEXT_KEYS.has(name)) {
      changes[field] = { before: textNote(was), after: textNote(now) };
    } else {
      changes[field] = { before: keptValue(was), after: keptValue(now) };
    }
  }
  return { changes: kept ? changes : null, omitted };
}

/**
 * What the handler changed: the record read again, against the snapshot
 * (gone: every field it had, after none). Null when it couldn't be read.
 */
export async function changesSince(
  snap: Snapshot,
  hidden: string[] = []
): Promise<{ changes: AuditChanges | null; omitted: number } | null> {
  const after = await read(snap.model, snap.where);
  if (after === undefined) return null;
  return recordChanges(snap.model, snap.row, after, hidden);
}
