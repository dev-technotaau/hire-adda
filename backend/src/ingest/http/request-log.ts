import { randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Readable } from 'stream';
import { promisify } from 'util';
import zlib from 'zlib';
import logger from '../../config/logger';
import type { CrawlContext } from './crawl-context';

/**
 * The crawler's own record: one line for every request it makes to another
 * site (owner decision, 23 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When a host asks about a complaint we must be able to say what was asked,
 * when, and what came back. On 19 Nov 2026 we couldn't. The proxy's log can't
 * say either: for https it sees which site, never which page.
 *
 *   crawler-log/parts/2026-12-27/…ndjson.gz   as they are made, every 5 minutes
 *   crawler-log/2026/2026-12-27.ndjson.gz     each finished day, bundled at night
 *
 * in the private bucket, kept 180 days (CERT-In's directions of 28 Apr 2022
 * ask for that), and never under `ingest/`, whose files the bucket deletes
 * after 30. Days are UTC days, as abuse reports write them. A line waits
 * at most a second in memory, then in a file on the pod's scratch disk until
 * it is stored. If nothing can be stored for so long that the disk's share is
 * full, requests stop (http/guard.ts): what can't be written down isn't asked.
 */

const FOLDER = 'crawler-log';
const PARTS = `${FOLDER}/parts/`;
export const REQUEST_LOG_DAYS = 180;

const WRITE_EVERY_MS = 1_000;
const SHIP_EVERY_MS = 5 * 60_000;
/** Unstored lines this process may hold: about two days of November's busiest traffic. */
const HOLD_BYTES = 200 * 1024 * 1024;
/** Lines waiting in memory because the disk won't take them */
const HOLD_LINES = 20_000;

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

export interface RequestLine {
  /** When it was sent */
  at: string;
  method: string;
  url: string;
  /** The answer's HTTP status; 0 when there was none (`error` says why) */
  status: number;
  /** The answer's size, unpacked */
  bytes: number;
  ms: number;
  /** What it was for (crawl-context.ts) */
  for: string;
  source?: string;
  run?: string;
  error?: string;
}

/** Address parameters that carry a credential */
const SECRET_NAME =
  /^(api[-_]?key|app[-_]?(id|key)|key|(access|auth|client|refresh)?[-_]?token|auth|authorization|(client[-_]?)?secret|passw(or)?d|pwd|sig(nature)?|x-(amz|goog)-(signature|credential|security-token))$/i;

/** An address as the log keeps it: no credentials, not endless. */
export function loggedUrl(url: string, secrets: string[] = []): string {
  let out = url;
  for (const secret of secrets) {
    if (secret.length < 4) continue;
    out = out.split(secret).join('***').split(encodeURIComponent(secret)).join('***');
  }
  const query = out.indexOf('?');
  if (query >= 0) {
    const pairs = out
      .slice(query + 1)
      .split('&')
      .map((pair) => {
        const eq = pair.indexOf('=');
        return eq > 0 && SECRET_NAME.test(pair.slice(0, eq)) ? `${pair.slice(0, eq)}=***` : pair;
      });
    out = `${out.slice(0, query)}?${pairs.join('&')}`;
  }
  return out.length > 2_000 ? `${out.slice(0, 2_000)}…` : out;
}

// ── Writing ─────────────────────────────────────────────────────────────

const folder = (): string =>
  path.join(process.env.INGEST_WORK_DIR ?? path.join(os.tmpdir(), 'ingest'), 'request-log');

/** Files' names say when they were begun, so they sort by time and their day is known. */
const stamp = (at: Date): string => at.toISOString().replace(/[:.]/g, '-');
const FILE = /^(\d{4}-\d{2}-\d{2})T[\d-]+Z-[0-9a-f]{8}\.ndjson$/;

let pending: string[] = [];
let current: { file: string; day: string; bytes: number } | null = null;
let writing: Promise<void> = Promise.resolve();
let writeTimer: NodeJS.Timeout | null = null;
let shipTimer: NodeJS.Timeout | null = null;
let shipping: Promise<number> | null = null;
/** Bytes on disk not stored yet, the file being written included */
let held = 0;
let oldestHeld: number | null = null;

/** Note one request. Never throws, never waits. */
export function logRequest(
  line: Omit<RequestLine, 'at' | 'for' | 'source' | 'run'> & { at: Date },
  context: CrawlContext
): void {
  const entry: RequestLine = {
    at: line.at.toISOString(),
    method: line.method,
    url: loggedUrl(line.url, context.secrets),
    status: line.status,
    bytes: line.bytes,
    ms: line.ms,
    for: context.purpose,
    ...(context.source ? { source: context.source } : {}),
    ...(context.runId ? { run: context.runId } : {}),
    ...(line.error ? { error: line.error.slice(0, 200) } : {}),
  };
  pending.push(`${JSON.stringify(entry)}\n`);
  if (!writeTimer) {
    writeTimer = setTimeout(() => {
      writeTimer = null;
      void write();
    }, WRITE_EVERY_MS);
    writeTimer.unref();
  }
  if (!shipTimer) {
    shipTimer = setInterval(() => void shipRequestLog(), SHIP_EVERY_MS);
    shipTimer.unref();
  }
}

/** Why nothing more is asked once another line doesn't fit. */
export const REQUEST_LOG_FULL =
  "The request log can't be stored and its room is full, so nothing more is asked";

/** Whether another line fits. When it doesn't, no request may be made. */
export function requestLogFits(): boolean {
  return held < HOLD_BYTES && pending.length < HOLD_LINES;
}

/** How long the oldest line has waited to be stored, in seconds (the alert on it). */
export function requestLogWaitSeconds(now = Date.now()): number {
  return oldestHeld === null ? 0 : Math.max(0, (now - oldestHeld) / 1000);
}

/** Put what waits in memory on disk, one write after another. */
function write(): Promise<void> {
  writing = writing.then(() => writePending());
  return writing;
}

/** What waits now, a file per UTC day. */
async function writePending(): Promise<void> {
  if (pending.length === 0) return;
  const byDay = new Map<string, string[]>();
  for (const line of pending) {
    const day = line.slice(7, 17); // {"at":"2026-12-27T…
    const group = byDay.get(day);
    if (group) group.push(line);
    else byDay.set(day, [line]);
  }
  pending = [];
  try {
    await fs.promises.mkdir(folder(), { recursive: true });
    for (const [day, group] of byDay) {
      if (!current || current.day !== day) {
        const began =
          day === stamp(new Date()).slice(0, 10) ? new Date() : new Date(`${day}T23:59:59Z`);
        current = {
          file: path.join(folder(), `${stamp(began)}-${randomBytes(4).toString('hex')}.ndjson`),
          day,
          bytes: 0,
        };
      }
      const text = group.join('');
      await fs.promises.appendFile(current.file, text);
      byDay.delete(day);
      current.bytes += Buffer.byteLength(text);
      held += Buffer.byteLength(text);
      oldestHeld ??= Date.now();
    }
  } catch (err) {
    // What isn't on disk is kept for the next try; the trouble is logged once a write
    pending = [...[...byDay.values()].flat(), ...pending];
    logger.error('The crawler request log could not be written', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/**
 * Store what this process holds, files a restarted container left behind
 * included. Returns the files stored. What can't be stored now stays on disk
 * for the next time.
 */
export function shipRequestLog(): Promise<number> {
  shipping ??= ship().finally(() => {
    shipping = null;
  });
  return shipping;
}

async function ship(): Promise<number> {
  await write();
  // Nothing more is added to the file being written: the next line begins another
  current = null;
  let names: string[];
  try {
    names = (await fs.promises.readdir(folder())).filter((name) => FILE.test(name)).sort();
  } catch {
    return 0; // nothing was ever written
  }
  let stored = 0;
  let left = 0;
  let oldest: number | null = null;
  const { putBufferToR2, isR2Configured } = await import('../../services/storage.service');
  let storageDown = !isR2Configured();
  for (const name of names) {
    const file = path.join(folder(), name);
    // Begun while this ran, and still being written: its turn is next time
    if (writingTo() === file) continue;
    const day = FILE.exec(name)![1]!;
    try {
      const body = await fs.promises.readFile(file);
      if (!storageDown && body.length > 0) {
        await putBufferToR2(await gzip(body), `${PARTS}${day}/${name}.gz`, 'application/gzip');
      }
      if (storageDown) throw new Error('file storage is not set up');
      await fs.promises.rm(file, { force: true });
      stored++;
    } catch (err) {
      if (!storageDown) {
        storageDown = true;
        logger.warn('The crawler request log could not be stored; it waits on disk', {
          err: err instanceof Error ? err.message : err,
        });
      }
      const size = await fs.promises.stat(file).catch(() => null);
      left += size?.size ?? 0;
      oldest = Math.min(oldest ?? Infinity, size?.birthtimeMs || size?.mtimeMs || Date.now());
    }
  }
  // Lines written while this ran are in a new file: counted as they were added
  const since = writingTo() ? current!.bytes : 0;
  held = left + since;
  oldestHeld = oldest ?? (since > 0 ? Date.now() : null);
  return stored;
}

/** The file lines are being added to, if any. */
const writingTo = (): string | null => current?.file ?? null;

/** On shutdown: everything on disk, then stored. */
export async function closeRequestLog(): Promise<void> {
  if (writeTimer) clearTimeout(writeTimer);
  if (shipTimer) clearInterval(shipTimer);
  writeTimer = null;
  shipTimer = null;
  await shipRequestLog().catch(() => 0);
}

// ── Whole days ──────────────────────────────────────────────────────────

const dayKey = (day: string): string => `${FOLDER}/${day.slice(0, 4)}/${day}.ndjson.gz`;
const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

async function keysUnder(prefix: string): Promise<string[]> {
  const { listObjectKeys } = await import('../../services/storage.service');
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await listObjectKeys(prefix, token);
    keys.push(...page.objects.map((o) => o.key));
    token = page.nextToken;
  } while (token);
  return keys;
}

/** A stored file's lines, one at a time: a busy day is 100 MB unpacked, never held whole. */
async function* linesIn(key: string): AsyncGenerator<string> {
  const { getObjectStream } = await import('../../services/storage.service');
  const { body } = await getObjectStream(key);
  const unpacked = zlib.createGunzip();
  const packed = body as Readable;
  packed.on('error', (err) => unpacked.destroy(err));
  packed.pipe(unpacked);
  let rest = '';
  for await (const chunk of unpacked.setEncoding('utf8')) {
    const lines = (rest + String(chunk)).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) yield line;
  }
  if (rest) yield rest;
}

/** The parts a day's file already holds, known by their first lines: a night that ended early. */
async function alreadyIn(target: string, firstLines: Map<string, string>): Promise<Set<string>> {
  const held = new Set<string>();
  const byLine = new Map([...firstLines].map(([key, line]) => [line, key]));
  for await (const line of linesIn(target)) {
    const key = byLine.get(line);
    if (key) held.add(key);
    if (held.size === firstLines.size) break;
  }
  return held;
}

/**
 * Every night: the parts of each finished day become one file, and days past
 * the 180 are deleted. A part that comes late joins its day the next night.
 */
export async function bundleRequestLog(
  now: Date = new Date()
): Promise<{ days: number; parts: number; deleted: number }> {
  const { deleteFileFromR2, downloadFileFromR2, putBufferToR2, r2ObjectMissing } =
    await import('../../services/storage.service');
  const out = { days: 0, parts: 0, deleted: 0 };
  const byDay = new Map<string, string[]>();
  for (const key of await keysUnder(PARTS)) {
    const day = key.slice(PARTS.length, PARTS.length + 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) byDay.set(day, [...(byDay.get(day) ?? []), key]);
  }
  for (const [day, parts] of byDay) {
    if (day >= utcDay(now)) continue;
    parts.sort();
    const target = dayKey(day);
    const files = new Map<string, Buffer>();
    for (const key of parts) files.set(key, await downloadFileFromR2(key));
    const whole: Buffer[] = [];
    if (!(await r2ObjectMissing(target))) {
      const firstLines = new Map<string, string>();
      for (const [key, part] of files) {
        firstLines.set(key, (await gunzip(part)).toString('utf8').split('\n', 1)[0]!);
      }
      for (const key of await alreadyIn(target, firstLines)) files.delete(key);
      whole.push(await downloadFileFromR2(target));
    }
    whole.push(...files.values());
    // Gzip files one after another are one gzip file
    await putBufferToR2(Buffer.concat(whole), target, 'application/gzip');
    for (const key of parts) await deleteFileFromR2(key);
    out.days++;
    out.parts += parts.length;
  }
  const oldest = utcDay(new Date(now.getTime() - REQUEST_LOG_DAYS * 86_400_000));
  for (const key of await keysUnder(`${FOLDER}/2`)) {
    const day = /\/(\d{4}-\d{2}-\d{2})\.ndjson\.gz$/.exec(key)?.[1];
    if (day && day < oldest) {
      await deleteFileFromR2(key);
      out.deleted++;
    }
  }
  if (out.days || out.deleted) logger.info('Crawler request log bundled', out);
  return out;
}

// ── Finding requests ────────────────────────────────────────────────────

export interface FoundRequests {
  lines: RequestLine[];
  /** More matched than are returned */
  more: boolean;
  total: number;
  byStatus: Record<string, number>;
}

/**
 * The requests made to a site (its other hosts included) between two moments:
 * what answers a complaint. Requests of the last five minutes may not be
 * stored yet.
 */
export async function findRequests(args: {
  site?: string;
  from: Date;
  to: Date;
  limit?: number;
}): Promise<FoundRequests> {
  const limit = args.limit ?? 500;
  const site = args.site
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/:?#].*$/, '');
  const from = args.from.toISOString();
  const to = args.to.toISOString();
  const out: FoundRequests = { lines: [], more: false, total: 0, byStatus: {} };
  for (let day = utcDay(args.from); day <= utcDay(args.to); day = nextDay(day)) {
    const keys = [
      ...(await keysUnder(dayKey(day))),
      ...(await keysUnder(`${PARTS}${day}/`)).sort(),
    ];
    for (const key of keys) {
      for await (const raw of linesIn(key)) {
        if (!raw || (site && !raw.includes(site))) continue;
        let line: RequestLine;
        try {
          line = JSON.parse(raw) as RequestLine;
        } catch {
          continue;
        }
        if (line.at < from || line.at > to || (site && !onSite(line.url, site))) continue;
        out.total++;
        const status = line.status ? String(line.status) : (line.error ?? 'no answer');
        out.byStatus[status] = (out.byStatus[status] ?? 0) + 1;
        if (out.lines.length < limit) out.lines.push(line);
        else out.more = true;
      }
    }
  }
  return out;
}

function nextDay(day: string): string {
  return utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000));
}

function onSite(url: string, site: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === site || host.endsWith(`.${site}`);
  } catch {
    return false;
  }
}

/** Tests: start again with nothing held. */
export async function resetRequestLogForTests(): Promise<void> {
  if (writeTimer) clearTimeout(writeTimer);
  if (shipTimer) clearInterval(shipTimer);
  writeTimer = null;
  shipTimer = null;
  await writing;
  pending = [];
  current = null;
  held = 0;
  oldestHeld = null;
}
