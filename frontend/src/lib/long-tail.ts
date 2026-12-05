/**
 * The smaller pages a link list adds after its biggest (5 Dec 2026): the
 * landing pages' related searches, a company landing's neighbours. Picked by
 * the page's own address, so each page links a different few and the
 * smaller pages are reached from the site too, not only from the sitemap.
 * The same page picks the same ones every time.
 */

/** A small, steady hash of a text (FNV-1a) */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** At most `n` of a list (biggest first), its last `tail` picked from the rest by `seed` */
export function withLongTail<T>(items: readonly T[], n: number, seed: string, tail = 3): T[] {
  if (items.length <= n) return [...items];
  const head = Math.max(0, n - tail);
  const rest = items.slice(head);
  const want = Math.min(n - head, rest.length);
  const picked = new Set<number>();
  let hash = hashOf(seed);
  for (let tries = 0; picked.size < want && tries < 64; tries++) {
    picked.add(hash % rest.length);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0;
  }
  // Never short: the first ones not picked fill any gap
  for (let i = 0; picked.size < want && i < rest.length; i++) picked.add(i);
  return [...items.slice(0, head), ...[...picked].sort((a, b) => a - b).map((i) => rest[i])];
}
