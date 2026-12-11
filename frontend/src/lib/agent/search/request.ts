/**
 * An agent's question as /.well-known/search receives it (lib/agent/search,
 * 8 Dec 2026): GET or HEAD with ?q=, or POST or QUERY with the question as
 * the body, as plain text, as JSON ({"q": "…"}) or as a form. The address's
 * own parameters count too; the body's win. A body is read up to MAX_BODY
 * bytes and no further.
 */
import { prefersJson } from '../accept';

export const SEARCH_TYPES = ['jobs', 'companies', 'community', 'pages', 'help'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const QUESTION_MAX = 300;
export const LIMIT_DEFAULT = 10;
/** The most results an answer holds: 20 until 11 Dec 2026 (owner: "too low") */
export const LIMIT_MAX = 50;
export const MAX_BODY = 8 * 1024;
/**
 * Questions one address may ask a minute, by either door (/.well-known/search,
 * the MCP server's search tool): the API counts them (backend
 * middleware/rate-limit.ts agentSearchLimiter). 30 until 11 Dec 2026.
 * __tests__/backend-limits.test.ts holds these numbers to the API's own.
 */
export const QUESTIONS_PER_MINUTE = 120;

/** Every method the endpoint answers */
export const SEARCH_METHODS = ['GET', 'HEAD', 'POST', 'QUERY', 'OPTIONS'] as const;

export interface SearchRequest {
  /** The question, tidied; null when there is none */
  q: string | null;
  limit: number;
  types: SearchType[];
  format: 'markdown' | 'json';
}

export type SearchRequestRead =
  | { ok: true; request: SearchRequest }
  | {
      ok: false;
      status: 400 | 413 | 415;
      code: string;
      message: string;
      format: 'markdown' | 'json';
    };

/** Control, format (zero-width, direction) and line-separator characters */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** The question tidied as the API tidies it: no invisible characters, single spaces. */
export function tidyQuestion(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.normalize('NFC').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

export function readLimit(raw: unknown): number {
  const text = typeof raw === 'number' ? String(raw) : raw;
  const n = typeof text === 'string' && /^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN;
  if (!Number.isFinite(n) || n < 1) return LIMIT_DEFAULT;
  return Math.min(n, LIMIT_MAX);
}

/** "jobs,help" or ["jobs", "help"]: those kinds; every kind when none is known. */
export function readTypes(raw: unknown): SearchType[] {
  const values = (Array.isArray(raw) ? raw : [raw])
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.toLowerCase().split(','))
    .map((v) => v.trim());
  const named = SEARCH_TYPES.filter((t) => values.includes(t));
  return named.length > 0 ? named : [...SEARCH_TYPES];
}

function readFormat(raw: unknown, accept: string | null): 'markdown' | 'json' {
  const asked = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (asked === 'json') return 'json';
  if (asked === 'markdown' || asked === 'md') return 'markdown';
  return prefersJson(accept) ? 'json' : 'markdown';
}

/** A body up to `max` bytes, or 'too-large' past it (nothing more is read). */
export async function readBody(request: Request, max: number): Promise<string | 'too-large'> {
  const length = Number(request.headers.get('content-length'));
  if (Number.isFinite(length) && length > max) return 'too-large';
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return 'too-large';
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(all);
}

/** The question and its options from the request, or why it can't be read. */
export async function readSearchRequest(request: Request): Promise<SearchRequestRead> {
  const url = new URL(request.url);
  const accept = request.headers.get('accept');
  const fields: Record<string, unknown> = {
    q: url.searchParams.get('q'),
    limit: url.searchParams.get('limit'),
    type: url.searchParams.getAll('type').join(',') || url.searchParams.get('types'),
    format: url.searchParams.get('format'),
  };
  const fail = (status: 400 | 413 | 415, code: string, message: string): SearchRequestRead => ({
    ok: false,
    status,
    code,
    message,
    format: readFormat(fields.format, accept),
  });

  if (request.method === 'POST' || request.method === 'QUERY') {
    const body = await readBody(request, MAX_BODY);
    if (body === 'too-large') {
      return fail(413, 'BODY_TOO_LARGE', `The body is larger than ${MAX_BODY} bytes.`);
    }
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (body.trim() !== '') {
      if (type === '' || type === 'text/plain') {
        fields.q = body;
      } else if (type === 'application/json' || type.endsWith('+json')) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          return fail(400, 'BAD_JSON', 'The body is not valid JSON.');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return fail(400, 'BAD_JSON', 'Send a JSON object, like {"q": "…"}.');
        }
        const json = parsed as Record<string, unknown>;
        for (const key of ['q', 'limit', 'format'] as const) {
          if (json[key] !== undefined) fields[key] = json[key];
        }
        if (json.type !== undefined) fields.type = json.type;
        else if (json.types !== undefined) fields.type = json.types;
      } else if (type === 'application/x-www-form-urlencoded') {
        const form = new URLSearchParams(body);
        for (const key of ['q', 'limit', 'format'] as const) {
          if (form.has(key)) fields[key] = form.get(key);
        }
        if (form.has('type')) fields.type = form.getAll('type').join(',');
      } else {
        return fail(
          415,
          'UNSUPPORTED_BODY',
          'Send the question as text/plain, application/json or a form.',
        );
      }
    }
  }

  const q = tidyQuestion(fields.q);
  if (q && q.length > QUESTION_MAX) {
    return fail(400, 'QUERY_TOO_LONG', `The question is longer than ${QUESTION_MAX} characters.`);
  }
  return {
    ok: true,
    request: {
      q,
      limit: readLimit(fields.limit),
      types: readTypes(fields.type),
      format: readFormat(fields.format, accept),
    },
  };
}
