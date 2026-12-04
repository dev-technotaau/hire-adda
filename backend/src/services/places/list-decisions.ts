import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { suggestionKeyOf } from '../suggestions/text';

/**
 * What staff decided in the Places suggestion list, as the place search reads it
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The Places list (services/suggestions, /super-admin/suggestions) is where
 * staff approve, reject and merge the places people type. The place search
 * reads two of those decisions and never writes the list:
 *
 * - a spelling merged into another entry ("Banglore" into "Bengaluru,
 *   Karnataka") is another name for that entry's place, so typing it finds
 *   that place;
 * - a place whose entry was rejected isn't suggested by the location boxes.
 *
 * Read every ten minutes per process. The search paths that wait for it
 * (`placeListDecisions`) refresh it; the reading code uses what was read last
 * (`heldPlaceListDecisions`), and nothing before the first read.
 */

export interface PlaceListDecisions {
  /** Keys (suggestionKeyOf) of rejected entries */
  rejected: ReadonlySet<string>;
  /** A merged spelling's key → the text of the entry it was merged into */
  merged: ReadonlyMap<string, string>;
}

const NONE: PlaceListDecisions = { rejected: new Set(), merged: new Map() };
const TTL_MS = 10 * 60_000;
/** Most decisions read: far more than the list holds rejected or merged */
const MAX_ROWS = 20_000;

let held: { at: number; decisions: PlaceListDecisions } | null = null;
let loading: Promise<PlaceListDecisions> | null = null;

async function load(): Promise<PlaceListDecisions> {
  try {
    const rows = await prisma.suggestionEntry.findMany({
      where: { category: 'location', status: { in: ['REJECTED', 'MERGED'] } },
      select: {
        key: true,
        status: true,
        mergedInto: { select: { text: true, status: true } },
      },
      take: MAX_ROWS,
    });
    const rejected = new Set<string>();
    const merged = new Map<string, string>();
    for (const row of rows) {
      if (row.status === 'REJECTED') rejected.add(row.key);
      else if (row.mergedInto?.text && row.mergedInto.status !== 'REJECTED') {
        merged.set(row.key, row.mergedInto.text);
      }
    }
    const decisions = { rejected, merged };
    held = { at: Date.now(), decisions };
    return decisions;
  } catch (err) {
    // The place search works without them; try again after the wait
    logger.warn('Places: the Places list decisions could not be read', {
      err: err instanceof Error ? err.message : err,
    });
    held = { at: Date.now(), decisions: held?.decisions ?? NONE };
    return held.decisions;
  }
}

/** The decisions, read afresh when ten minutes old (one read at a time) */
export async function placeListDecisions(): Promise<PlaceListDecisions> {
  if (held && Date.now() - held.at < TTL_MS) return held.decisions;
  if (!loading) {
    loading = load().finally(() => {
      loading = null;
    });
  }
  return loading;
}

/** The decisions read last (none before the first read), for code that can't wait */
export function heldPlaceListDecisions(): PlaceListDecisions {
  return held?.decisions ?? NONE;
}

/** Set the decisions directly (tests) */
export function rememberPlaceListDecisions(decisions: PlaceListDecisions): void {
  held = { at: Date.now(), decisions };
}

/** A text's key in the Places list */
export const placeListKey = (text: string): string => suggestionKeyOf(text);
