/** Where a pasted text's posts start, as staff change it (PLAN.md 6.7). */
import { joinAbove, splitAt, textParts, toggleSkip } from '../text-parts';

const lines = ['Hiring A', 'Noida', '', '-----', 'Hiring B', '😀'];

describe('a text’s parts', () => {
  it('go from each start to the next, and say if there’s anything to post', () => {
    expect(textParts(lines, [4, 0, 3, 5, 5])).toEqual([
      { start: 0, end: 3, hasWords: true },
      { start: 3, end: 4, hasWords: false },
      { start: 4, end: 5, hasWords: true },
      { start: 5, end: 6, hasWords: false },
    ]);
    expect(textParts(lines, [])).toEqual([]);
    expect(textParts(lines, [-1, 99])).toEqual([]);
  });

  it('can be split and joined again', () => {
    expect(splitAt([0, 4], 1)).toEqual([0, 1, 4]);
    expect(splitAt([0, 4], 4)).toEqual([0, 4]);
    // The part above decides whether it's left out
    expect(joinAbove({ starts: [0, 1, 4], skip: [1, 4] }, 4)).toEqual({
      starts: [0, 1],
      skip: [1],
    });
  });

  it('can be left out and put back, without losing anything else', () => {
    const setup = { starts: [0, 4], skip: [4], posts: 'AUTO' };
    expect(toggleSkip(setup, 0)).toEqual({ ...setup, skip: [0, 4] });
    expect(toggleSkip(setup, 4)).toEqual({ ...setup, skip: [] });
  });
});
