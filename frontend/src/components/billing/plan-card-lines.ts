import type { PlanCategory, PlanFeature } from '@/types/billing';

/**
 * The feature lines of a vertical plan card (28 Nov 2026, the owner): the
 * employer job and CV Database cards show at most MAX_CARD_LINES, with no
 * feature left out. On a card with more, related features share a line
 * (their own labels, as Super Admin wrote them, joined by " · "), in the
 * plan's feature order. The full list stays on the plan page and in the
 * comparison tables.
 */
export const MAX_CARD_LINES = 10;

/** The plans whose vertical cards are kept to MAX_CARD_LINES. */
export const CONSOLIDATED_CATEGORIES: ReadonlySet<PlanCategory> = new Set<PlanCategory>([
  'EMPLOYER_JOB_POST',
  'EMPLOYER_CV_DATABASE',
  'EMPLOYER_CV_ENTERPRISE_CUSTOM',
]);

/** Features that share a line, by what they're about. */
const LINE_GROUPS: readonly (readonly string[])[] = [
  // The posting: how many, how long, where
  ['feature.job_post', 'feature.job_validity', 'feature.job_locations'],
  // Its applicants
  ['feature.applications', 'feature.unlimited_applications', 'feature.basic_dashboard'],
  // Why each applicant fits, in the order that matters to the company
  ['feature.applicant_breakdown', 'feature.hiring_priorities'],
  // What holds the job back, and how it compares
  ['feature.job_coach', 'feature.job_benchmark'],
  // People one change away, and hearing of strong fits
  ['feature.close_fits', 'feature.strong_match_alerts', 'feature.fit_search_alerts'],
  // CVs and contacts
  ['feature.cv_unlock', 'feature.cv_unlock_unlimited', 'feature.contact_details'],
  // Where the job shows
  [
    'feature.standard_listing',
    'feature.top_listing_boost',
    'feature.top_search_visibility',
    'feature.urgent_hiring_badge',
  ],
  // The CV Database itself
  ['feature.cv_db_access', 'feature.cv_fit_ranking'],
  // Searching it
  [
    'feature.search_result',
    'feature.search_unlimited',
    'feature.basic_filters',
    'feature.advanced_filters',
  ],
  // The team on it
  ['feature.single_seat', 'feature.multi_seat', 'feature.bulk_download'],
  // Support
  [
    'feature.whatsapp_support',
    'feature.whatsapp_priority',
    'feature.priority_support',
    'feature.dedicated_support',
    'feature.contact_sales',
  ],
];

const GROUP_OF = new Map<string, number>(
  LINE_GROUPS.flatMap((keys, i) => keys.map((key) => [key, i] as const)),
);

export interface CardLine {
  /** The first feature's key: the line's React key */
  key: string;
  /** Every feature on the line, in the plan's order */
  keys: string[];
  /** Their labels, in the same order */
  labels: string[];
}

const lineOf = (f: PlanFeature): CardLine => ({ key: f.key, keys: [f.key], labels: [f.label] });

/** The words of a line: its features' labels, joined. */
export const lineText = (line: CardLine): string => line.labels.join(' · ');

/**
 * The card's lines: one per included feature when they fit in `max`, else
 * related features together (each line where its first feature was). Should
 * a plan still have more lines than that, the rest share the last line, so
 * nothing is ever dropped.
 */
export function cardLines(features: PlanFeature[], max: number = MAX_CARD_LINES): CardLine[] {
  const included = features
    .filter((f) => f.included)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  if (included.length <= max) return included.map(lineOf);

  const lines: CardLine[] = [];
  const byGroup = new Map<number, CardLine>();
  for (const f of included) {
    const group = GROUP_OF.get(f.key);
    const line = group === undefined ? undefined : byGroup.get(group);
    if (line) {
      line.keys.push(f.key);
      line.labels.push(f.label);
      continue;
    }
    const fresh = lineOf(f);
    if (group !== undefined) byGroup.set(group, fresh);
    lines.push(fresh);
  }
  if (lines.length <= max) return lines;

  const kept = lines.slice(0, Math.max(1, max) - 1);
  const rest = lines.slice(kept.length);
  kept.push({
    key: rest[0].key,
    keys: rest.flatMap((l) => l.keys),
    labels: rest.flatMap((l) => l.labels),
  });
  return kept;
}
