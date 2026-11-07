import { canonicalJson } from '../services/audit-seal';
import { CREDENTIAL_KEYS, REDACTED } from './redact';

/** One field's change, as an audit entry keeps it. */
export interface FieldChange {
  before: unknown;
  after: unknown;
}

export type AuditChanges = Record<string, FieldChange>;

/** Long values are cut so one entry can't carry a document (audit/capture.ts too). */
const MAX_VALUE_CHARS = 2_000;

export function keptValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'string' && value.length > MAX_VALUE_CHARS) {
    return `${value.slice(0, MAX_VALUE_CHARS)}… [${value.length} characters]`;
  }
  const json = value instanceof Date ? value.toISOString() : value;
  if (json && typeof json === 'object') {
    const text = canonicalJson(json);
    if (text.length > MAX_VALUE_CHARS) return `[${text.length} characters of JSON]`;
  }
  return json;
}

/**
 * What changed between two versions of a record: each field whose value
 * differs, before and after (6 Nov 2026). Compared as JSON, so key order and
 * dates don't count as changes. Credentials show as redacted on both sides,
 * so the entry says that a password changed, never what to. `fields` limits
 * it to the ones that matter; null when nothing changed.
 */
export function diffChanges(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  fields?: string[]
): AuditChanges | null {
  const left = before ?? {};
  const right = after ?? {};
  const keys = fields ?? [...new Set([...Object.keys(left), ...Object.keys(right)])];
  const changes: AuditChanges = {};
  for (const key of keys) {
    const was = left[key];
    const now = right[key];
    if (canonicalJson(was ?? null) === canonicalJson(now ?? null)) continue;
    changes[key] = CREDENTIAL_KEYS.has(key.toLowerCase())
      ? { before: REDACTED, after: REDACTED }
      : { before: keptValue(was), after: keptValue(now) };
  }
  return Object.keys(changes).length ? changes : null;
}
