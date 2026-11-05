import { landingWorthIndexing } from '../landing-index';

describe('landingWorthIndexing', () => {
  it('keeps a page that filters', () => {
    expect(landingWorthIndexing(725, 5116)).toBe(true);
  });

  it('keeps a page with one job and drops an empty one (owner decision, 4 Nov 2026)', () => {
    expect(landingWorthIndexing(0, 5116)).toBe(false);
    expect(landingWorthIndexing(1, 5116)).toBe(true);
    expect(landingWorthIndexing(4, 5116)).toBe(true);
  });

  it('drops a page listing nearly everything: the main list under another name', () => {
    expect(landingWorthIndexing(4659, 5116)).toBe(false);
    expect(landingWorthIndexing(4237, 5116)).toBe(true);
  });

  it('does not call a small site’s filtered page "everything"', () => {
    expect(landingWorthIndexing(9, 10)).toBe(true);
  });

  it('never drops a page on a count it couldn’t read', () => {
    expect(landingWorthIndexing(null, 5116)).toBe(true);
    expect(landingWorthIndexing(725, null)).toBe(true);
  });
});
