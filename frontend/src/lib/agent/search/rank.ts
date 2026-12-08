/**
 * One relevance score, 0 to 1, for every kind of result the agent search
 * mixes (lib/agent/search): jobs and companies from the API's own ranking,
 * community posts, landing pages, help answers and our main pages.
 *
 * A source's own order (`engine`, 0 to 1: its score against its best one)
 * says which of its results come first; it can't compare a job with a help
 * answer. Coverage can: how many of the question's words a result holds in
 * its main fields (its title, company, place, skills: 1 each) or only in its
 * text (half each). The score is mostly coverage, so a result that names
 * what was asked comes first, whatever its kind.
 */

/** Words that say nothing about what is wanted ("jobs in Pune for freshers": pune, freshers) */
const STOPWORDS = new Set(
  (
    'a an and any are as at be by can could do does for from get have how i in into is it its ' +
    'me my near need of on or please show some that the their there this to us want was we ' +
    'what when where which who why will with without you your ' +
    'job jobs vacancy vacancies opening openings hiring career careers position positions ' +
    'role roles find looking search list latest new hire adda hireadda'
  ).split(' '),
);

/** At most this many words of a question count */
const MAX_TERMS = 12;

/** A text's words, lower case, the empty ones and stopwords left out. */
export function terms(text: string): string[] {
  const words = text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/** A word asked and a word found are the same: equal, or one starts the other ("dev", "developers") */
function sameWord(asked: string, found: string): boolean {
  if (asked === found) return true;
  if (asked.length >= 3 && found.startsWith(asked)) return true;
  return found.length >= 4 && asked.startsWith(found) && asked.length - found.length <= 2;
}

/**
 * The share of the question's words a result holds: 1 each in its main
 * fields, half in its text only. A question of stopwords alone gives 0.
 */
export function coverage(asked: string[], main: string, text = ''): number {
  if (asked.length === 0) return 0;
  const strong = terms(main);
  const weak = text ? terms(text) : [];
  let sum = 0;
  for (const word of asked) {
    if (strong.some((w) => sameWord(word, w))) sum += 1;
    else if (weak.some((w) => sameWord(word, w))) sum += 0.5;
  }
  return sum / asked.length;
}

const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

/** A result from the API (jobs, companies, posts): mostly coverage, then its source's order. */
export function relevance(cover: number, engine: number): number {
  return round(0.55 * cover + 0.45 * engine);
}

/**
 * A result of our own (a page, a help answer, a landing page): how much of
 * the question it covers, and how much of its own name the question asks for
 * (a page named exactly what was asked comes first).
 */
export function ownRelevance(cover: number, precision: number): number {
  return cover === 0 ? 0 : round(0.7 * cover + 0.3 * precision);
}

/** The share of a name's own words the question holds ("Jobs in Pune": pune → 1). */
export function precision(asked: string[], name: string): number {
  const own = terms(name);
  if (own.length === 0) return 0;
  return own.filter((w) => asked.some((a) => sameWord(a, w) || sameWord(w, a))).length / own.length;
}

/** Below this, a result isn't shown */
export const THRESHOLD = 0.3;
