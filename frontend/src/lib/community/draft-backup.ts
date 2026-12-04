import type { PostContent } from '@/types/community-admin';

/**
 * A copy of a post's unsaved changes, kept in this browser until the server
 * has them (docs/community-feed/PLAN.md 10, Phase 3). It's what brings work
 * back after a refresh, a crash or a lost connection. If the browser can't
 * keep it (a private window, or full storage), the editor works without it.
 */

const PREFIX = 'community:unsaved:';
/** Forgotten after two weeks */
const KEEP_MS = 14 * 24 * 60 * 60_000;

export interface Backup {
  content: PostContent;
  /** When the last change was made */
  at: number;
  /** What it was made from: the post's version (null: never saved), and its unsaved edits */
  version: number | null;
  pendingAt: string | null;
}

export function keepBackup(id: string, backup: Backup): void {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify(backup));
  } catch {
    // Nothing to do: the server's copy is still being saved
  }
}

export function readBackup(id: string): Backup | null {
  try {
    const found = JSON.parse(localStorage.getItem(PREFIX + id) ?? 'null') as Backup | null;
    if (!found?.content?.type || typeof found.at !== 'number') return null;
    if (Date.now() - found.at > KEEP_MS) {
      localStorage.removeItem(PREFIX + id);
      return null;
    }
    return found;
  } catch {
    return null;
  }
}

export function dropBackup(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // As above
  }
}

/** Old copies go, so they can't fill the browser's storage. */
export function tidyBackups(now: number = Date.now()): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys) {
      if (!key?.startsWith(PREFIX)) continue;
      const at = (JSON.parse(localStorage.getItem(key) ?? 'null') as Backup | null)?.at;
      if (typeof at !== 'number' || now - at > KEEP_MS) localStorage.removeItem(key);
    }
  } catch {
    // As above
  }
}
