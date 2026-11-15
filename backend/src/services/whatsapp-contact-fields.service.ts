import { Prisma } from '@prisma/client';
import type { WaContactField, WaFieldType } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';

/**
 * Contact fields: named, typed slots for what a business knows about a contact
 * (a city, a renewal date, a plan, whether they own a car).
 *
 * A field's values live where every contact value already lives, in
 * `WaContact.attributes` under the field's key, so everything that reads
 * attributes keeps working unchanged: `{{attr.key}}` in templates, segment
 * rules, imports, the bot's `set_attribute` step. What a field adds is a type:
 * a NUMBER is stored as a JSON number and a BOOLEAN as a JSON boolean (so a
 * segment can ask "more than 5" and "is yes"), a DATE as `YYYY-MM-DD` (so
 * "before" and "after" compare as dates), a SELECT as one of its options.
 *
 * Writes an operator makes are checked strictly (a bad value is refused with
 * the field's name); writes from imports and bots are kept as they came when
 * they do not fit, so nothing a customer said is lost.
 */

export const WA_FIELD_TYPES: readonly WaFieldType[] = [
  'TEXT',
  'NUMBER',
  'DATE',
  'BOOLEAN',
  'SELECT',
  'EMAIL',
  'URL',
  'PHONE',
];

/** Lower-case letters, digits and underscores, starting with a letter */
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

/**
 * Keys a field may not take: the lifecycle stage has its own picker and fixed
 * set, and the click-to-WhatsApp keys are the inbound worker's.
 */
const RESERVED_KEYS = new Set(['lifecycle']);
const RESERVED_PREFIXES = ['ctwa'];

export const FIELD_TEXT_MAX = 500;
export const FIELD_OPTIONS_MAX = 50;
export const FIELDS_MAX = 50;

/** A suggested key for a label: "Renewal date" → "renewal_date" */
export function keyFromLabel(label: string): string {
  const k = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'f_$1')
    .slice(0, 40);
  return k || 'field';
}

/* ── Reading (cached: every attribute write consults the definitions) ─────── */

const CACHE_MS = 30_000;
let cache: { at: number; fields: WaContactField[] } | null = null;

export async function listFields(opts: { fresh?: boolean } = {}): Promise<WaContactField[]> {
  if (!opts.fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.fields;
  const fields = await prisma.waContactField.findMany({
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });
  cache = { at: Date.now(), fields };
  return fields;
}

/** For tests and after writes */
export function forgetFields(): void {
  cache = null;
}

async function fieldsByKey(): Promise<Map<string, WaContactField>> {
  return new Map((await listFields()).map((f) => [f.key, f]));
}

/* ── Values ──────────────────────────────────────────────────────────────── */

export class FieldValueError extends Error {}

const BOOL_TRUE = new Set(['true', 'yes', 'y', '1', 'on']);
const BOOL_FALSE = new Set(['false', 'no', 'n', '0', 'off']);

/** `YYYY-MM-DD` for a real calendar date, or null */
function isoDate(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * A date as written by people and spreadsheets: `2026-11-15`, an ISO timestamp,
 * `15/11/2026` or `15-11-2026` (day first, as written in India).
 */
export function parseDateValue(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return isoDate(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/**
 * One value for a field, in the form it is stored: a number, a boolean, or a
 * string (a date as `YYYY-MM-DD`, an option as the option's own spelling).
 * Throws FieldValueError, worded for the person who typed it.
 */
export function coerceFieldValue(
  field: Pick<WaContactField, 'type' | 'options' | 'label'>,
  raw: unknown
): string | number | boolean {
  if (raw === null || raw === undefined) throw new FieldValueError('a value is needed');
  if (field.type === 'NUMBER') {
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) throw new FieldValueError('needs a number');
      return raw;
    }
    const s = String(raw).replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new FieldValueError('needs a number');
    const n = Number(s);
    if (!Number.isFinite(n)) throw new FieldValueError('needs a number');
    return n;
  }
  if (field.type === 'BOOLEAN') {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw).trim().toLowerCase();
    if (BOOL_TRUE.has(s)) return true;
    if (BOOL_FALSE.has(s)) return false;
    throw new FieldValueError('needs yes or no');
  }
  const s = String(raw).trim();
  if (!s) throw new FieldValueError('a value is needed');
  if (s.length > FIELD_TEXT_MAX) {
    throw new FieldValueError(`can be at most ${FIELD_TEXT_MAX} characters`);
  }
  switch (field.type) {
    case 'DATE': {
      const d = parseDateValue(s);
      if (!d) throw new FieldValueError('needs a date (like 2026-11-15 or 15/11/2026)');
      return d;
    }
    case 'SELECT': {
      const hit = field.options.find((o) => o.toLowerCase() === s.toLowerCase());
      if (!hit) throw new FieldValueError(`must be one of: ${field.options.join(', ')}`);
      return hit;
    }
    case 'EMAIL': {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw new FieldValueError('needs an email');
      return s.toLowerCase();
    }
    case 'URL': {
      try {
        const u = new URL(s);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('scheme');
        return u.toString();
      } catch {
        throw new FieldValueError('needs a web address starting with https://');
      }
    }
    case 'PHONE': {
      const p = s.replace(/[\s().-]/g, '');
      if (!/^\+?\d{7,15}$/.test(p)) throw new FieldValueError('needs a phone number');
      return p;
    }
    default:
      return s;
  }
}

/** How a stored value reads to a person (templates use the raw value) */
export function displayFieldValue(
  field: Pick<WaContactField, 'type'>,
  value: unknown
): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (field.type === 'BOOLEAN') {
    if (value === true || value === 'true') return 'Yes';
    if (value === false || value === 'false') return 'No';
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export interface NormalisedAttributes {
  /** The patch to merge: typed values, `null` deletes */
  patch: Record<string, unknown>;
  /** Keys whose value did not fit their field (kept as written, non-strict only) */
  invalid: Array<{ key: string; label: string; message: string }>;
}

/**
 * A sparse attribute patch, with every key that has a field typed by it.
 *
 * Strict (an operator's edit, the API): a value that does not fit is refused,
 * naming the field. Not strict (an import, a bot): it is kept as written, as
 * text, and reported, so nothing the customer or the file said is dropped.
 * Keys without a field are kept as text, as before.
 */
export async function normaliseAttributes(
  patch: Record<string, unknown>,
  opts: { strict: boolean }
): Promise<NormalisedAttributes> {
  const fields = await fieldsByKey();
  const out: Record<string, unknown> = {};
  const invalid: NormalisedAttributes['invalid'] = [];
  for (const [key, raw] of Object.entries(patch)) {
    if (raw === null) {
      out[key] = null;
      continue;
    }
    const field = fields.get(key);
    if (!field) {
      out[key] = typeof raw === 'string' ? raw : String(raw);
      continue;
    }
    // An empty value on a typed field clears it rather than failing
    if (typeof raw === 'string' && !raw.trim()) {
      out[key] = null;
      continue;
    }
    try {
      out[key] = coerceFieldValue(field, raw);
    } catch (e) {
      const message = e instanceof FieldValueError ? e.message : 'is not valid';
      if (opts.strict) {
        throw new AppError(`${field.label} ${message}`, 400, 'WA_FIELD_VALUE_INVALID');
      }
      invalid.push({ key, label: field.label, message });
      out[key] = String(raw);
    }
  }
  return { patch: out, invalid };
}

/* ── Definitions ─────────────────────────────────────────────────────────── */

export interface FieldInput {
  label: string;
  key?: string;
  type: WaFieldType;
  options?: string[];
  description?: string | null;
  position?: number;
}

function cleanOptions(type: WaFieldType, options: string[] | undefined): string[] {
  if (type !== 'SELECT') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of options ?? []) {
    const v = String(o).trim().slice(0, 100);
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  if (out.length === 0) {
    throw new AppError('A choice field needs at least one option', 400, 'WA_FIELD_OPTIONS');
  }
  if (out.length > FIELD_OPTIONS_MAX) {
    throw new AppError(`At most ${FIELD_OPTIONS_MAX} options`, 400, 'WA_FIELD_OPTIONS');
  }
  return out;
}

function checkKey(key: string): void {
  if (!FIELD_KEY_RE.test(key)) {
    throw new AppError(
      'The key can use lower-case letters, digits and _ and must start with a letter (40 at most)',
      400,
      'WA_FIELD_KEY_INVALID'
    );
  }
  if (RESERVED_KEYS.has(key) || RESERVED_PREFIXES.some((p) => key.startsWith(p))) {
    throw new AppError(`"${key}" is kept for the system`, 400, 'WA_FIELD_KEY_RESERVED');
  }
}

export async function createField(input: FieldInput): Promise<WaContactField> {
  const label = input.label.trim();
  if (!label) throw new AppError('A field needs a name', 400, 'WA_FIELD_LABEL');
  const key = (input.key?.trim() || keyFromLabel(label)).toLowerCase();
  checkKey(key);
  const count = await prisma.waContactField.count();
  if (count >= FIELDS_MAX) {
    throw new AppError(`At most ${FIELDS_MAX} contact fields`, 400, 'WA_FIELDS_LIMIT');
  }
  const options = cleanOptions(input.type, input.options);
  try {
    const field = await prisma.waContactField.create({
      data: {
        key,
        label: label.slice(0, 80),
        type: input.type,
        options,
        description: input.description?.trim() || null,
        position: input.position ?? count,
      },
    });
    forgetFields();
    // Values imports and bots already wrote under this key take its type
    await convertStoredValues(field).catch((e) =>
      logger.warn(`Contact field ${key}: converting stored values failed: ${(e as Error).message}`)
    );
    return field;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new AppError(`A field with the key "${key}" exists`, 409, 'WA_FIELD_KEY_TAKEN');
    }
    throw e;
  }
}

/** The key never changes (templates and segments name it); everything else may. */
export async function updateField(
  id: string,
  input: Partial<Omit<FieldInput, 'key'>>
): Promise<WaContactField> {
  const existing = await prisma.waContactField.findUnique({ where: { id } });
  if (!existing) throw new AppError('Field not found', 404, 'WA_FIELD_NOT_FOUND');
  const type = input.type ?? existing.type;
  const data: Prisma.WaContactFieldUpdateInput = {};
  if (input.label !== undefined) {
    const label = input.label.trim();
    if (!label) throw new AppError('A field needs a name', 400, 'WA_FIELD_LABEL');
    data.label = label.slice(0, 80);
  }
  if (input.type !== undefined) data.type = input.type;
  if (input.options !== undefined || input.type !== undefined) {
    data.options = cleanOptions(type, input.options ?? existing.options);
  }
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.position !== undefined) data.position = input.position;
  const field = await prisma.waContactField.update({ where: { id }, data });
  forgetFields();
  if (field.type !== existing.type) {
    await convertStoredValues(field).catch((e) =>
      logger.warn(
        `Contact field ${field.key}: converting stored values failed: ${(e as Error).message}`
      )
    );
  }
  return field;
}

/**
 * Removing a field removes its definition only: the values stay on the
 * contacts as plain attributes (they may still be in templates and segments).
 */
export async function deleteField(id: string): Promise<{ id: string }> {
  const existing = await prisma.waContactField.findUnique({ where: { id } });
  if (!existing) throw new AppError('Field not found', 404, 'WA_FIELD_NOT_FOUND');
  await prisma.waContactField.delete({ where: { id } });
  forgetFields();
  return { id };
}

/** How many contacts hold a value for each field (the settings list shows it) */
export async function fieldUsage(): Promise<Record<string, number>> {
  const fields = await listFields();
  if (fields.length === 0) return {};
  const rows = await prisma.$queryRaw<Array<{ key: string; n: bigint }>>`
    SELECT k.key, COUNT(c.id)::bigint AS n
    FROM unnest(${fields.map((f) => f.key)}::text[]) AS k(key)
    LEFT JOIN "WaContact" c ON c.attributes ? k.key
    GROUP BY k.key`;
  return Object.fromEntries(rows.map((r) => [r.key, Number(r.n)]));
}

/**
 * Bring the values already stored under a field's key to its type, in the
 * database: numbers written as text become numbers, yes/no become booleans,
 * day-first dates become `YYYY-MM-DD`, and numbers or booleans under a text
 * field become text. A value that does not convert is left as it was.
 */
export async function convertStoredValues(
  field: Pick<WaContactField, 'key' | 'type'>
): Promise<number> {
  const key = field.key;
  const has = Prisma.sql`attributes IS NOT NULL AND jsonb_typeof(attributes) = 'object' AND attributes ? ${key}`;
  switch (field.type) {
    case 'NUMBER':
      return prisma.$executeRaw`
        UPDATE "WaContact"
        SET attributes = jsonb_set(attributes, ARRAY[${key}]::text[],
              to_jsonb(regexp_replace(attributes->>${key}, '[,\\s]', '', 'g')::numeric))
        WHERE ${has} AND jsonb_typeof(attributes->${key}) = 'string'
          AND regexp_replace(attributes->>${key}, '[,\\s]', '', 'g') ~ '^-?[0-9]+(\\.[0-9]+)?$'`;
    case 'BOOLEAN':
      return prisma.$executeRaw`
        UPDATE "WaContact"
        SET attributes = jsonb_set(attributes, ARRAY[${key}]::text[],
              to_jsonb(lower(btrim(attributes->>${key})) IN ('true','yes','y','1','on')))
        WHERE ${has} AND jsonb_typeof(attributes->${key}) = 'string'
          AND lower(btrim(attributes->>${key})) IN ('true','yes','y','1','on','false','no','n','0','off')`;
    case 'DATE': {
      const fromDayFirst = await prisma.$executeRaw`
        UPDATE "WaContact"
        SET attributes = jsonb_set(attributes, ARRAY[${key}]::text[],
              to_jsonb(regexp_replace(btrim(attributes->>${key}),
                '^([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{4})$', '\\3-\\2-\\1')))
        WHERE ${has} AND jsonb_typeof(attributes->${key}) = 'string'
          AND btrim(attributes->>${key}) ~ '^[0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{4}$'`;
      // Single-digit days and months, padded: 2026-1-5 → 2026-01-05 (text
      // only: a date function would fail the whole statement on 2026-13-45)
      const padded = await prisma.$executeRaw`
        UPDATE "WaContact"
        SET attributes = jsonb_set(attributes, ARRAY[${key}]::text[],
              to_jsonb(split_part(btrim(attributes->>${key}), '-', 1) || '-' ||
                lpad(split_part(btrim(attributes->>${key}), '-', 2), 2, '0') || '-' ||
                lpad(split_part(btrim(attributes->>${key}), '-', 3), 2, '0')))
        WHERE ${has} AND jsonb_typeof(attributes->${key}) = 'string'
          AND btrim(attributes->>${key}) ~ '^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}$'
          AND btrim(attributes->>${key}) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`;
      return fromDayFirst + padded;
    }
    default:
      // Text kinds: a number or boolean written by an older import becomes text
      return prisma.$executeRaw`
        UPDATE "WaContact"
        SET attributes = jsonb_set(attributes, ARRAY[${key}]::text[], to_jsonb(attributes->>${key}))
        WHERE ${has} AND jsonb_typeof(attributes->${key}) IN ('number','boolean')`;
  }
}
