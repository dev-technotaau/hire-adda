import Fuse from 'fuse.js';
import { getFaqsForLocale, type FaqAudience, type FaqEntry } from '@/data/faqs';

/**
 * FAQ answers for a piece of text: what someone is typing into a support
 * form ("these answers might help") and what a ticket asks (an agent's
 * reply suggestions). Same Fuse weights as the help modal.
 */

let cached: { audience: FaqAudience | 'any'; fuse: Fuse<FaqEntry> } | null = null;

function fuseFor(audience: FaqAudience | 'any'): Fuse<FaqEntry> {
  if (cached && cached.audience === audience) return cached.fuse;
  const corpus = getFaqsForLocale().filter(
    (f) =>
      audience === 'any' ||
      audience === 'all' ||
      f.audiences.includes('all') ||
      f.audiences.includes(audience),
  );
  const fuse = new Fuse(corpus, {
    keys: [
      { name: 'question', weight: 0.5 },
      { name: 'answer', weight: 0.2 },
      { name: 'keywords', weight: 0.3 },
    ],
    threshold: 0.4,
    includeScore: true,
    minMatchCharLength: 3,
    ignoreLocation: true,
  });
  cached = { audience, fuse };
  return fuse;
}

const STOPWORDS = new Set(
  'a an and are as at be but by can do does for from have how i if in is it its me my not of on or our please so that the their them there this to was we what when where which who why will with you your hi hello thanks thank'.split(
    ' ',
  ),
);

/** The words worth searching for in free text. */
function searchTerms(text: string): string[] {
  return Array.from(
    new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOPWORDS.has(w))),
  ).slice(0, 10);
}

/**
 * Up to `limit` FAQ entries that look relevant to `text`, closest first.
 * Fuse matches one pattern at a time, so each word is searched on its own
 * and an entry's score is what its matches add up to; an entry needs at
 * least two matching words (or one, for a one-word text).
 */
export function searchFaqs(
  text: string,
  opts: { audience?: FaqAudience | 'any'; limit?: number } = {},
): FaqEntry[] {
  return searchFaqsScored(text, opts).map((t) => t.entry);
}

/**
 * The same, each with how well it matched (0 to 1: its matches over the
 * words searched), for the agent search (lib/agent/search, 8 Dec 2026).
 */
export function searchFaqsScored(
  text: string,
  opts: { audience?: FaqAudience | 'any'; limit?: number } = {},
): Array<{ entry: FaqEntry; score: number }> {
  const terms = searchTerms(text);
  if (terms.length === 0) return [];
  const fuse = fuseFor(opts.audience ?? 'any');
  const totals = new Map<string, { entry: FaqEntry; score: number; hits: number }>();
  for (const term of terms) {
    for (const r of fuse.search(term, { limit: 15 })) {
      const s = 1 - (r.score ?? 1);
      if (s < 0.55) continue;
      const t = totals.get(r.item.id) ?? { entry: r.item, score: 0, hits: 0 };
      t.score += s;
      t.hits += 1;
      totals.set(r.item.id, t);
    }
  }
  const minHits = terms.length === 1 ? 1 : 2;
  return Array.from(totals.values())
    .filter((t) => t.hits >= minHits)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 3)
    .map((t) => ({ entry: t.entry, score: Math.min(1, t.score / terms.length) }));
}
