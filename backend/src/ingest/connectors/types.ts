import type { z } from 'zod';
import type { JobSourceKind, JobSourceMedium } from '@prisma/client';
import type { IngestHttpClient, IngestOutcome } from '../http/client';
import type {
  BoardRef,
  ConnectionTestResult,
  ConnectorCapabilities,
  ConnectorRunInfo,
  RawJob,
} from '../types';

/**
 * The connector contract (master §6.2; free-routes §3.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A connector reads one kind of source: a named provider preset (Workable,
 * Lever, Ashby…) or a generic medium (JSON API, XML feed, RSS, sitemap with
 * JSON-LD, file import). It yields raw items in its source's shape, already
 * read into common field names; the pipeline does the rest. It never decides
 * what is published, never writes to the database, and reaches the network
 * only through the engine's HTTP client.
 */

/** What a connector is given for one run. */
export interface FetchContext {
  info: ConnectorRunInfo;
  http: IngestHttpClient;
  /** A super-admin's per-host rate for this operation */
  ratePerMinute?: number | null;
  /** Stop yielding after this many items (the run is then not complete) */
  itemLimit?: number | null;
  /**
   * The connector couldn't list every open job (the source serves only so many
   * rows of its list): the run is then not complete, so no job closes for
   * being missing from it.
   */
  partialListing?: (reason: string) => void;
  /**
   * The connector read the board's whole list, though its source is read job by
   * job otherwise (a careers-site board on a platform's public list,
   * connectors/careers-platforms.ts, or a listing that holds every job itself):
   * the run is then complete, and a job no longer listed closes as on any whole
   * list.
   */
  wholeListing?: () => void;
  log: (message: string) => void;
  /** Record a problem with one item or request (capped per code per run) */
  issue: (args: {
    stage: string;
    code: string;
    message: string;
    externalId?: string;
    excerpt?: string;
  }) => void;
  /** Report bytes and HTTP statuses for the run */
  observe: (args: { bytes?: number; status?: number | string }) => void;
  /** Conditional GET: what the board or feed answered last time, and the new values */
  conditional: {
    etag: string | null;
    lastModified: string | null;
    set: (etag: string | null, lastModified: string | null) => void;
    /** Set by the connector when the source answered 304: everything is unchanged */
    notModified: () => void;
  };
  /** Large downloads go here (a directory the run owns) */
  workDir: string;
}

/**
 * A fetch that failed: the run ends FAILED or PARTIAL, and nothing closes.
 * `empty`: a board listed nothing while jobs of its own are live here
 * (runner/execute.ts).
 */
export class FetchError extends Error {
  constructor(
    message: string,
    public readonly outcome: IngestOutcome | 'parse_error' | 'not_found' | 'config' | 'empty',
    public readonly status = 0,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'FetchError';
  }

  /** A refusal (403, challenge, robots): it opens the circuit at once (rule L1) */
  get blocked(): boolean {
    return (
      this.outcome === 'challenge' ||
      this.outcome === 'robots_disallowed' ||
      (this.outcome === 'http_error' && this.status === 403)
    );
  }
}

export interface SourceConnector {
  kind: JobSourceKind;
  /** The mediums a source of this kind may use */
  mediums: JobSourceMedium[];
  label: string;
  /** False for a kind whose gate isn't open yet (it shows, but cannot run) */
  available: boolean;
  /** Why it isn't available, for the console */
  unavailableReason?: string;
  /** Validates `JobSource.config` (never secrets) */
  configSchema: z.ZodType<Record<string, unknown>>;
  /** Credential fields the console asks for, when the source needs any */
  credentialFields?: Array<{ key: string; label: string; secret: boolean }>;
  capabilities: (config: Record<string, unknown>) => ConnectorCapabilities;
  /** Uses JobSourceBoard rows (one employer account per board) */
  multiBoard: boolean;
  /**
   * Makes a request per job, so a big board can take hours. Its boards start in
   * the slow lane; after a first run their own history decides (scheduler/lanes.ts).
   */
  readsJobByJob?: boolean;
  /** Read every item: the whole board or feed */
  fetch: (ctx: FetchContext) => AsyncIterable<RawJob>;
  /** Find boards (multi-board kinds, the DISCOVER operation) */
  listBoards?: (ctx: FetchContext) => AsyncIterable<BoardRef>;
  /** A quick read to show the source answers and what it holds */
  testConnection: (ctx: FetchContext) => Promise<ConnectionTestResult>;
  /** The public posting URL of a board, for the console */
  boardUrl?: (boardKey: string) => string;
}

/** Throw a FetchError for a failed response. */
export function failFrom(
  res: { outcome: IngestOutcome; status: number; error?: string; retryAfterMs?: number },
  what: string
): never {
  if (res.outcome === 'http_error' && (res.status === 404 || res.status === 410)) {
    throw new FetchError(`${what}: not found (HTTP ${res.status})`, 'not_found', res.status);
  }
  throw new FetchError(
    `${what}: ${res.error ?? res.outcome}${res.status ? ` (HTTP ${res.status})` : ''}`,
    res.outcome,
    res.status,
    res.retryAfterMs
  );
}

// ── Small readers shared by the connectors ───────────────────────────

export type Obj = Record<string, unknown>;

export const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string | null => {
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
};
export const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/,/g, '')))) {
    return Number(v.replace(/,/g, ''));
  }
  return null;
};
export const bool = (v: unknown): boolean | null =>
  typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : null;

/** Sample items for a connection test. */
export function sampleOf(items: RawJob[]): ConnectionTestResult['sample'] {
  return items.slice(0, 5).map((item) => ({
    externalId: item.externalId ?? null,
    title: item.fields.title ?? null,
    location:
      item.fields.locations
        ?.map((l) => l.text ?? [l.city, l.region, l.country].filter(Boolean).join(', '))
        .filter(Boolean)
        .join('; ') || null,
  }));
}
