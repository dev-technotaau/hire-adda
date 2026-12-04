import type { FacetValue, FeedFacets, FeedFilters, FeedSummary } from '../api';
import { BANNER_LIGHT, BANNER_LINES, BANNER_STOPS, headingParts } from '../banner';
import { CARD_LOOKS, CARD_WORDS, type CardLook } from '../card-looks';
import {
  BETWEEN_CARDS,
  cardsFor,
  choicesFor,
  GUEST,
  placeCards,
  PREMIUM,
  RAIL_CARDS,
  walkInsThisWeek,
  type CardFacts,
  type Viewer,
} from '../cards';
import { FILTER_KEYS, NO_FILTERS } from '../feed-state';

/**
 * The feed's cards and banner: who sees which card, where they go, and
 * colours that are easy to read (docs/community-feed/PLAN.md 5.2, 5.10).
 */

// ── Colours ───────────────────────────────────────────────────────────

type Rgb = [number, number, number];

const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const between = (a: Rgb, b: Rgb, part: number): Rgb =>
  a.map((v, i) => v + (b[i] - v) * part) as Rgb;
const over = (below: Rgb, above: { colour: string; strength: number }): Rgb =>
  between(below, rgb(above.colour), above.strength);
const light = (colour: Rgb): number => {
  const [r, g, b] = colour.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** Colours all the way along a gradient, not just its ends */
const along = (stops: readonly string[]): Rgb[] =>
  stops
    .slice(1)
    .flatMap((to, i) =>
      Array.from({ length: 21 }, (_, n) => between(rgb(stops[i]), rgb(to), n / 20)),
    );

describe('colours', () => {
  it('keep the banner’s white text easy to read over all of it', () => {
    const white = rgb('#ffffff');
    for (const spot of along(BANNER_STOPS)) {
      // The light fades out, so check it at every strength
      for (let part = 0; part <= 1; part += 0.25) {
        const base = over(spot, { ...BANNER_LIGHT, strength: BANNER_LIGHT.strength * part });
        expect(contrast(white, base)).toBeGreaterThanOrEqual(4.5);
      }
      // A line only ever crosses a letter: the large heading needs 3:1
      expect(contrast(white, over(spot, BANNER_LINES))).toBeGreaterThanOrEqual(3);
    }
  });

  it('picks out only a short end of the banner’s heading', () => {
    expect(headingParts('Fresh hiring requirements, shared every day')).toEqual([
      'Fresh hiring requirements,',
      'shared every day',
    ]);
    const whole = [
      'Jobs and walk-ins near you',
      'New jobs,',
      ', every day',
      'Jobs from recruiters, agencies and companies across India',
    ];
    for (const heading of whole) expect(headingParts(heading)).toEqual([heading, '']);
  });

  it.each(Object.entries(CARD_LOOKS))(
    'keep the %s card’s words easy to read over all of it',
    (_name, card) => {
      const look: CardLook = card;
      const words = [...CARD_WORDS[look.dark ? 'dark' : 'light'], look.label];
      for (const spot of along(look.stops)) {
        for (const word of words) {
          expect(contrast(rgb(word), spot)).toBeGreaterThanOrEqual(4.5);
        }
        // The button’s edge
        expect(contrast(rgb(look.button[0]), spot)).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(rgb(look.button[0]), rgb(look.button[1]))).toBeGreaterThanOrEqual(4.5);
      // Choices have the label’s colour, on white
      if (!look.dark) {
        expect(contrast(rgb(look.label), rgb('#ffffff'))).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('give every card its own gradient', () => {
    const gradients = Object.values(CARD_LOOKS).map((look) => look.stops.join());
    expect(new Set(gradients).size).toBe(gradients.length);
    expect([...new Set<string>([...RAIL_CARDS, ...BETWEEN_CARDS])].sort()).toEqual(
      Object.keys(CARD_LOOKS).sort(),
    );
  });
});

// ── Who sees what ─────────────────────────────────────────────────────

const choices = (...values: Array<[value: string, count: number]>): FacetValue[] =>
  values.map(([value, count]) => ({ value, label: value, count }));

const facets = {
  ...(Object.fromEntries(FILTER_KEYS.map((key) => [key, []])) as unknown as FeedFacets),
  pay: choices(['180000', 9], ['300000', 4], ['500000', 0]),
  workMode: choices(['ON_SITE', 8], ['REMOTE', 2]),
  walkIn: choices(['today', 1], ['week', 3], ['any', 6]),
};

const summary: FeedSummary = {
  postsThisWeek: 12,
  openRoles: 30,
  cities: 9,
  walkIns: 3,
  urgent: 1,
  popular: { places: choices(['Pune', 4]), roles: [], tags: [] },
  offers: { interviewQuestions: true, anonymousProfile: true },
};

const feed = (filters: Partial<FeedFilters> = {}) => ({
  filters: { ...NO_FILTERS, ...filters },
  facets,
});

const facts = (over: Partial<CardFacts> = {}): CardFacts => ({
  viewer: GUEST,
  onSale: Object.values(PREMIUM),
  summary,
  openJobs: 1200,
  feed: feed(),
  ...over,
});

const candidate = (over: Partial<Viewer> = {}): Viewer => ({
  ...GUEST,
  kind: 'candidate',
  ...over,
});

const rail = (over?: Partial<CardFacts>) => cardsFor(RAIL_CARDS, facts(over));
const inList = (over?: Partial<CardFacts>) => cardsFor(BETWEEN_CARDS, facts(over));

describe('who sees which cards', () => {
  it('shows guests all of them', () => {
    expect(rail()).toEqual([...RAIL_CARDS]);
    expect(inList()).toEqual([...BETWEEN_CARDS]);
  });

  it('shows staff none of them', () => {
    const viewer: Viewer = { ...GUEST, kind: 'staff' };
    expect(rail({ viewer })).toEqual([]);
    expect(inList({ viewer })).toEqual([]);
  });

  it('shows employers none for job seekers', () => {
    const viewer: Viewer = { ...GUEST, kind: 'employer' };
    expect(rail({ viewer })).toEqual(['popular', 'fakeJobs', 'hiring']);
    expect(inList({ viewer })).toEqual(['feedback', 'fakeJobs', 'hiring']);
  });

  it('shows freshers interview questions, and never the anonymous profile', () => {
    const viewer = candidate({ stage: 'FRESHER', canBeAnonymous: true });
    expect(rail({ viewer })).toEqual([
      'premium',
      'resume',
      'openJobs',
      'popular',
      'fakeJobs',
      'channel',
    ]);
    expect(inList({ viewer })).toContain('interview');
    expect(inList({ viewer })).not.toContain('anonymous');
    expect(inList({ viewer })).not.toContain('alerts');
    expect(inList({ viewer })).not.toContain('hiring');
  });

  it('shows experienced candidates the anonymous profile, until it’s on', () => {
    const open = candidate({ stage: 'EXPERIENCED', canBeAnonymous: true });
    expect(inList({ viewer: open })).toContain('anonymous');
    expect(inList({ viewer: open })).not.toContain('interview');
    expect(inList({ viewer: { ...open, canBeAnonymous: false } })).not.toContain('anonymous');
  });

  it('shows neither until a candidate’s stage is known', () => {
    const list = inList({ viewer: candidate({ canBeAnonymous: true }) });
    expect(list).not.toContain('interview');
    expect(list).not.toContain('anonymous');
  });

  it('doesn’t sell a plan to someone who has it, but still shows what it gives them', () => {
    const viewer = candidate({
      stage: 'FRESHER',
      has: { itself: true, interviewQuestions: true, anonymousProfile: true },
    });
    expect(rail({ viewer })).not.toContain('premium');
    expect(inList({ viewer })).not.toContain('premium');
    expect(inList({ viewer, onSale: null })).toContain('interview');
  });

  it('only mentions what the plan on sale includes, and what’s ready', () => {
    for (const name of ['premium', 'interview', 'anonymous'] as const) {
      expect(inList({ onSale: null })).not.toContain(name);
    }
    const other = inList({ onSale: [PREMIUM.itself] });
    expect(other).toContain('premium');
    expect(other).not.toContain('interview');
    expect(other).not.toContain('anonymous');

    const offers = { interviewQuestions: false, anonymousProfile: true };
    const notApproved = inList({ summary: { ...summary, offers } });
    expect(notApproved).not.toContain('interview');
    expect(notApproved).toContain('anonymous');
  });

  it('leaves out cards with nothing to show', () => {
    expect(rail({ openJobs: null })).not.toContain('openJobs');
    expect(rail({ openJobs: 0 })).not.toContain('openJobs');
    expect(rail({ summary: null })).not.toContain('popular');
    const popular = { places: [], roles: [], tags: [] };
    expect(rail({ summary: { ...summary, popular } })).not.toContain('popular');

    const empty = { filters: NO_FILTERS, facets: { ...facets, pay: [], workMode: [], walkIn: [] } };
    for (const none of [empty, { ...empty, facets: undefined }]) {
      for (const name of ['pay', 'workMode', 'walkIns'] as const) {
        expect(inList({ feed: none })).not.toContain(name);
      }
    }
  });

  it('leaves out a filter that’s already set, or has only one choice', () => {
    expect(choicesFor(feed(), 'pay').map((c) => c.value)).toEqual(['180000', '300000']);
    expect(walkInsThisWeek(feed())).toBe(3);
    expect(inList({ feed: feed({ pay: 180_000 }) })).not.toContain('pay');
    expect(inList({ feed: feed({ workMode: ['REMOTE'] }) })).not.toContain('workMode');
    expect(inList({ feed: feed({ walkIn: 'any' }) })).not.toContain('walkIns');
    const one = { ...facets, workMode: choices(['ON_SITE', 8]) };
    expect(inList({ feed: { filters: NO_FILTERS, facets: one } })).not.toContain('workMode');
  });

  it('leaves the feed’s own cards off a post’s page', () => {
    const list = inList({ feed: null });
    for (const name of ['pay', 'walkIns', 'workMode', 'feedback'] as const) {
      expect(list).not.toContain(name);
    }
    expect(list).toContain('alerts');
  });
});

describe('where the cards between posts go', () => {
  const cards = ['a', 'b', 'c', 'd'];
  const place = (posts: number, over: Partial<Parameters<typeof placeCards>[1]> = {}) => [
    ...placeCards(cards, { posts, every: 5, page: 1, size: 20, ...over }),
  ];

  it('is after every so many posts, but never after the last', () => {
    expect(place(20)).toEqual([
      [5, 'a'],
      [10, 'b'],
      [15, 'c'],
    ]);
    expect(place(5)).toEqual([]);
    expect(place(6)).toEqual([[5, 'a']]);
    expect(place(0)).toEqual([]);
    expect(place(7, { every: 3 })).toEqual([
      [3, 'a'],
      [6, 'b'],
    ]);
  });

  it('carries on with the next cards on later pages', () => {
    expect(place(20, { page: 2 }).map(([, card]) => card)).toEqual(['d', 'a', 'b']);
    expect(place(10, { page: 2, size: 10 })).toEqual([[5, 'b']]);
  });

  it('never shows the same card twice on a page', () => {
    const placed = place(50, { size: 50 });
    expect(placed.map(([, card]) => card)).toEqual(cards);
    expect(placeCards([], { posts: 20, every: 5, page: 1, size: 20 }).size).toBe(0);
  });
});
