/**
 * An agent's question, read (8 Dec 2026). The website's /.well-known/search
 * (frontend lib/agent, documented at /developers/agents) asks
 * GET /public/agent-search with what an AI agent sent it.
 *
 * The words come from anyone, so they are tidied before anything reads them:
 * no control or invisible characters, one space between words, at most
 * AGENT_QUERY_MAX characters. A place at the end ("… in Pune", "… near
 * Andheri") is split off and searched the way the location box searches it,
 * when the place search knows it as a town or anything wider; the words are
 * searched as they are otherwise.
 */
import { placesInText } from '../places/locate';
import type { PlaceLevel } from '../places/model';

export const AGENT_QUERY_MAX = 300;
export const AGENT_LIMIT_DEFAULT = 10;
/**
 * The most results one answer may hold: the website's LIMIT_MAX (frontend
 * lib/agent/search/request.ts, whose test reads this one), and the most jobs
 * searchPublicJobs gives the agent search (MAX_AGENT_PAGE_SIZE). 20 until 11
 * Dec 2026 (owner: "too low").
 */
export const AGENT_LIMIT_MAX = 50;

/** What a question can search. All of them unless the agent names some. */
export const AGENT_SOURCES = ['jobs', 'companies', 'community', 'landings'] as const;
export type AgentSource = (typeof AGENT_SOURCES)[number];

export interface AgentQuery {
  /** The question as asked, tidied */
  q: string;
  /** The words to match: the question without the place it ends with */
  words: string;
  /** The place the question ends with, as typed ("Pune"), when it names one */
  place: string | null;
  /** How many results the agent wants */
  limit: number;
  sources: AgentSource[];
}

export type AgentQueryRead =
  | { ok: true; query: AgentQuery }
  | { ok: false; code: 'QUERY_MISSING' | 'QUERY_TOO_LONG'; message: string };

/** Control, format (zero-width, direction) and line-separator characters */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** The question's text, tidied: null when there is none. Long text is kept whole for the check. */
export function tidyQuestion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.normalize('NFC').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

/** 1 to AGENT_LIMIT_MAX; the default for anything else. */
export function readLimit(raw: unknown): number {
  const n = typeof raw === 'string' && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 1) return AGENT_LIMIT_DEFAULT;
  return Math.min(n, AGENT_LIMIT_MAX);
}

/**
 * "jobs,companies": the sources named; every source when none is known.
 * "none": no source at all. The website sends that for a question it answers
 * from its own help answers alone, so the question still counts against the
 * agent's limit here (agentSearchLimiter) while nothing is searched (8 Dec
 * 2026: such questions were never counted).
 */
export function readSources(raw: unknown): AgentSource[] {
  if (typeof raw !== 'string') return [...AGENT_SOURCES];
  if (raw.trim().toLowerCase() === 'none') return [];
  const asked = new Set(
    raw
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
  );
  const named = AGENT_SOURCES.filter((s) => asked.has(s));
  return named.length > 0 ? named : [...AGENT_SOURCES];
}

/** A place the question may end with: a town or wider, never a village (they share words with jobs) */
const PLACE_LEVELS: ReadonlySet<PlaceLevel> = new Set<PlaceLevel>([
  'country',
  'state',
  'region',
  'district',
  'subdistrict',
  'city',
  'locality',
  'area',
  'pincode',
]);

/** "<words> in|near|at|around <place>": the last such word, so "jobs in IT in Pune" ends with Pune */
const PLACE_TAIL = /^(.*\S)\s+(?:in|near|at|around)\s+([^,;|()[\]{}]{2,60})$/i;

/** The question's words and the place it ends with, when the place search knows that place. */
export function splitPlace(q: string): { words: string; place: string | null } {
  const m = PLACE_TAIL.exec(q);
  if (!m) return { words: q, place: null };
  const words = m[1].trim();
  const place = m[2].trim().replace(/[.?!]+$/, '');
  if (!words || !place || place.split(' ').length > 5) return { words: q, place: null };
  let known = false;
  try {
    known = placesInText(place).places.some((p) => PLACE_LEVELS.has(p.level));
  } catch {
    known = false;
  }
  return known ? { words, place } : { words: q, place: null };
}

/** An agent's question from the request's query, or why it can't be searched. */
export function readAgentQuery(input: {
  q?: unknown;
  limit?: unknown;
  sources?: unknown;
}): AgentQueryRead {
  const q = tidyQuestion(Array.isArray(input.q) ? input.q[0] : input.q);
  if (!q) {
    return { ok: false, code: 'QUERY_MISSING', message: 'Send the question as q.' };
  }
  if (q.length > AGENT_QUERY_MAX) {
    return {
      ok: false,
      code: 'QUERY_TOO_LONG',
      message: `The question is longer than ${AGENT_QUERY_MAX} characters.`,
    };
  }
  const { words, place } = splitPlace(q);
  return {
    ok: true,
    query: {
      q,
      words,
      place,
      limit: readLimit(input.limit),
      sources: readSources(input.sources),
    },
  };
}

/** The same question always has the same name, however it was spelt or spaced. */
export function questionKey(query: AgentQuery): string {
  return [query.q.toLowerCase(), query.limit, [...query.sources].sort().join(',')].join('|');
}
