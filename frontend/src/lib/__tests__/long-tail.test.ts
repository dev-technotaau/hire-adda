/**
 * The smaller pages a link list adds after its biggest (lib/long-tail.ts, 5
 * Dec 2026): the same few for a page every time, different for other pages.
 */
import { withLongTail } from '../long-tail';

const items = Array.from({ length: 50 }, (_, i) => `page-${i + 1}`);

describe('withLongTail', () => {
  it('keeps a short list whole', () => {
    expect(withLongTail(items.slice(0, 5), 12, '/jobs/in/pune')).toEqual(items.slice(0, 5));
  });

  it('is the biggest, then a few of the rest, never more than asked', () => {
    const picked = withLongTail(items, 12, '/jobs/in/pune');
    expect(picked).toHaveLength(12);
    expect(picked.slice(0, 9)).toEqual(items.slice(0, 9));
    expect(new Set(picked).size).toBe(12);
    for (const tail of picked.slice(9)) expect(items.slice(9)).toContain(tail);
  });

  it('picks the same ones for a page every time, and others for another page', () => {
    expect(withLongTail(items, 12, '/jobs/in/pune')).toEqual(
      withLongTail(items, 12, '/jobs/in/pune'),
    );
    const seen = new Set<string>();
    for (const city of ['pune', 'mumbai', 'delhi', 'thane', 'nagpur', 'nashik']) {
      for (const page of withLongTail(items, 12, `/jobs/in/${city}`).slice(9)) seen.add(page);
    }
    expect(seen.size).toBeGreaterThan(3);
  });
});
