import fs from 'fs';
import path from 'path';

/**
 * Append-only JSON Lines files: every finished item is on disk at once, so a
 * census stopped half-way resumes where it left off instead of re-asking
 * every host.
 */
export class JsonlStore<T extends object> {
  constructor(readonly file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  append(record: T): void {
    fs.appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }

  readAll(): T[] {
    if (!fs.existsSync(this.file)) return [];
    const out: T[] = [];
    for (const line of fs.readFileSync(this.file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as T);
      } catch {
        // A line cut short by an interrupted run.
      }
    }
    return out;
  }
}

export function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function readJson<T>(file: string): T | undefined {
  if (!fs.existsSync(file)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** Days between an ISO/RFC date string (or epoch ms) and `now`; undefined if unparseable. */
export function ageDays(value: string | number | null | undefined, now: Date): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  return (now.getTime() - ms) / 86_400_000;
}

/** Census window: jobs first posted within this many days count as fresh (§4.0 `maxAgeDays`). */
export const WINDOW_DAYS = 45;

export function bump(map: Record<string, number>, key: string | undefined, by = 1): void {
  if (!key) return;
  map[key] = (map[key] ?? 0) + by;
}

export function topEntries(map: Record<string, number>, n: number): Array<[string, number]> {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}
