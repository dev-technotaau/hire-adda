import type { ExternalJobLink } from '@prisma/client';
import type { NormalisedJob } from '../types';

/**
 * A record's stored job, in the full shape every reader expects. Null when
 * the record holds no job.
 *
 * Retention (housekeeping.ts) strips `descriptionHtml`, `descriptionText`,
 * `requirements` and `benefits` from a record once it has ended longer ago
 * than its source keeps descriptions (30 days by default), and sets
 * `rawDroppedAt`. Those fields come back here empty ('' and null) rather than
 * missing, so code that reads a stored job (`descriptionText.trim()`,
 * `.length`) never meets `undefined`: the description walk failed on every
 * run once it reached such a record (18 Dec 2026). A complete record is
 * returned as it is.
 */
export function normalisedOf(link: Pick<ExternalJobLink, 'normalised'>): NormalisedJob | null {
  const n = link.normalised as unknown as Partial<NormalisedJob> | null;
  if (!n || typeof n !== 'object' || typeof n.title !== 'string') return null;
  if (
    typeof n.descriptionHtml === 'string' &&
    typeof n.descriptionText === 'string' &&
    n.requirements !== undefined &&
    n.benefits !== undefined
  ) {
    return n as NormalisedJob;
  }
  return {
    ...n,
    descriptionHtml: typeof n.descriptionHtml === 'string' ? n.descriptionHtml : '',
    descriptionText: typeof n.descriptionText === 'string' ? n.descriptionText : '',
    requirements: n.requirements ?? null,
    benefits: n.benefits ?? null,
  } as NormalisedJob;
}
