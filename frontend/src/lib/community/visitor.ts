import { indiaDay } from './india-time';

/**
 * What this browser remembers for the community feed (docs/community-feed/
 * PLAN.md 5.6, 8). It's all explained in the Cookie Policy.
 *
 * - A random code, made only when someone first reacts, votes or reports. It
 *   isn't linked to their account, and the server keeps only a scrambled
 *   version that's different for every post.
 * - Which posts were seen today, so each is counted once a day. The list
 *   never leaves the browser, and goes the next day.
 * - The links shared from here, so opening your own isn't counted.
 *
 * If the browser can't keep them (a private window, say), they last until
 * the page closes, and everything still works.
 */

const VISITOR = 'ha:community-visitor';
const SEEN = 'ha:community-seen';
const SHARED = 'ha:community-shared';
const MAX_SEEN = 500;
const MAX_SHARED = 50;

const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept until the page closes
  }
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(read(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

const CODE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** This browser's code, if it has one. */
export function visitorCode(): string | null {
  const code = read(VISITOR);
  return code && CODE.test(code) ? code : null;
}

/** This browser's code, made now if this is its first reaction, vote or report. */
export function newVisitorCode(): string {
  const existing = visitorCode();
  if (existing) return existing;
  const code = crypto.randomUUID();
  write(VISITOR, code);
  return code;
}

/** Whether this is the first time today that this browser has seen a post. */
export function firstViewToday(id: string): boolean {
  const day = indiaDay();
  const kept = readJson<{ day: string; ids: string[] }>(SEEN);
  const ids = kept?.day === day && Array.isArray(kept.ids) ? kept.ids : [];
  if (ids.includes(id)) return false;
  write(SEEN, JSON.stringify({ day, ids: [...ids, id].slice(-MAX_SEEN) }));
  return true;
}

/** Remember a link shared from here. */
export function rememberShared(code: string): void {
  const codes = readJson<string[]>(SHARED);
  write(SHARED, JSON.stringify([...(Array.isArray(codes) ? codes : []), code].slice(-MAX_SHARED)));
}

export function sharedHere(code: string): boolean {
  const codes = readJson<string[]>(SHARED);
  return Array.isArray(codes) && codes.includes(code);
}
