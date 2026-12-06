import { chipsOf, choiceName, choicesOf } from '@/components/community/feed/filter-names';
import type { FeedFacets, FeedPage, PostPage } from '../api';
import { communityFaqs } from '../faqs';
import { feedNumbers } from '../feed-numbers';
import {
  allowedSorts,
  feedHref,
  feedPageHref,
  FILTER_KEYS,
  filterCount,
  filtersOf,
  isPlain,
  NO_FILTERS,
  readFeed,
  readLook,
  requestKey,
  sortOf,
  without,
  writeFeed,
} from '../feed-state';
import { readSlug } from '../format';
import { feedJsonLd, feedMetadata, offMetadata, postJsonLd, postMetadata } from '../seo';
import type { CommunityPageSettings, CommunityPost } from '../types';

/**
 * The public feed's address, filters, numbers and what search engines read
 * (docs/community-feed/PLAN.md 5.2, 5.8, 9).
 */

const page: NonNullable<CommunityPageSettings['page']> = {
  heading: 'Fresh hiring requirements, shared every day',
  intro: 'No sign-up needed.',
  seoTitle: 'Community Feed: new jobs, walk-ins and hiring posts',
  seoDescription: 'New hiring requirements across India.',
  publisher: 'Hire Adda',
  pageSize: 20,
  sort: 'newest',
  view: 'full',
  cards: true,
  cardEvery: 5,
  reactions: { useful: true, notUseful: true, share: true, polls: true },
  oneTapContact: true,
  safetyMessage: 'Never pay money to get a job.',
  openDays: 30,
  archiveDays: 15,
};

const read = (query: string) => readFeed(new URLSearchParams(query));

/** What an address becomes after it's read and written again */
const again = (query: string): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(writeFeed(read(query)))) {
    if (value === null) continue;
    (typeof value === 'string' ? [value] : value).forEach((v) => params.append(key, v));
  }
  return params.toString();
};

describe("the feed's address", () => {
  it('opens the same search, filters, sort and page again', () => {
    const query = new URLSearchParams([
      ['q', 'field sales'],
      ['sort', 'useful'],
      ['page', '3'],
      ['place', 'Pune'],
      ['place', 'Jaipur, Rajasthan'],
      ['experience', 'FRESHER'],
      ['pay', '300000'],
      ['walkIn', 'week'],
      ['media', '1'],
    ]).toString();
    expect(new URLSearchParams(again(query)).getAll('place')).toEqual([
      'Pune',
      'Jaipur, Rajasthan',
    ]);
    expect([...new URLSearchParams(again(query)).entries()].sort()).toEqual(
      [...new URLSearchParams(query).entries()].sort(),
    );
  });

  it('leaves out what is usual, and anything that is not a filter', () => {
    expect(again('')).toBe('');
    expect(again('page=1&sort=sideways&walkIn=someday&pay=lots&media=yes&x=1')).toBe('');
    expect(again('page=0')).toBe('');
  });

  it('only keeps a page’s time after page 1', () => {
    const asOf = '2026-11-30T09:00:00.000Z';
    expect(read(`asOf=${asOf}`).asOf).toBeNull();
    expect(read(`page=2&asOf=${asOf}`).asOf).toBe(asOf);
    expect(read('page=2&asOf=yesterday').asOf).toBeNull();
    expect(writeFeed({ ...read(`page=2&asOf=${asOf}`), page: 1 }).asOf).toBeNull();
  });

  it('asks the API for the same thing on the server and in the browser', () => {
    const query = 'place=Pune&q=sales&page=2';
    expect(requestKey(read(query), 20)).toBe(requestKey(read(query), 20));
    expect(requestKey(read(query), 20)).not.toBe(requestKey(read(query), 50));
  });

  it('knows what is set, and takes one thing off at a time', () => {
    const state = read('place=Pune&place=Indore&media=1&q=sales');
    expect(filterCount(state)).toBe(2);
    expect(isPlain(state)).toBe(false);
    expect(isPlain(read('page=4&sort=useful&q=%20%20'))).toBe(true);
    expect(without(filtersOf(state), 'place', 'Pune').place).toEqual(['Indore']);
    expect(without(filtersOf(state), 'media').media).toBe(false);
    expect(Object.keys(filtersOf(state)).sort()).toEqual(Object.keys(NO_FILTERS).sort());
    expect([...FILTER_KEYS, 'q'].sort()).toEqual(Object.keys(NO_FILTERS).sort());
  });

  it('links each page of the feed as it’s shown, never with its snapshot time (5 Dec 2026)', () => {
    expect(feedPageHref(read(''), 1)).toBe('/community');
    expect(feedPageHref(read(''), 3)).toBe('/community?page=3');
    expect(
      feedPageHref(read('q=sales&place=Pune&sort=useful&page=2&asOf=2026-12-01T00:00:00Z'), 4),
    ).toBe('/community?q=sales&place=Pune&sort=useful&page=4');
  });

  it('makes links to filtered feeds, and reads any post’s address', () => {
    expect(feedHref({ tag: ['walkin'] })).toBe('/community?tag=walkin');
    expect(feedHref({})).toBe('/community');
    expect(readSlug('sales-%E0%A4%A8')).toBe('sales-न');
    // Not a real address, but not an error either
    expect(readSlug('100%')).toBe('100%');
  });
});

describe('sorting and the look', () => {
  it('only offers sorts that Settings allows', () => {
    const reactions = { ...page.reactions, useful: false, share: false };
    expect(allowedSorts(page)).toHaveLength(6);
    expect(allowedSorts({ ...page, reactions })).toEqual([
      'newest',
      'trending',
      'viewed',
      'closing',
    ]);
    expect(sortOf(read('sort=useful'), page)).toBe('useful');
    expect(sortOf(read('sort=useful'), { ...page, reactions })).toBe('newest');
    expect(sortOf(read(''), { ...page, sort: 'trending' })).toBe('trending');
  });

  it('uses someone’s own view and page size, or the usual ones', () => {
    expect(readLook('grid-50', page)).toEqual({ view: 'grid', size: 50 });
    expect(readLook(undefined, page)).toEqual({ view: 'full', size: 20 });
    expect(readLook('huge-1000', page)).toEqual({ view: 'full', size: 20 });
  });
});

describe('filter names', () => {
  const facets = {
    ...Object.fromEntries(FILTER_KEYS.map((key) => [key, []])),
    role: [{ value: 'hr executive', label: 'HR Executive', count: 3 }],
    jobType: [{ value: 'FULL_TIME', label: 'FULL_TIME', count: 9 }],
  } as unknown as FeedFacets;

  it('name every choice, even one nothing matches now', () => {
    expect(choiceName('role', 'hr executive', facets.role)).toBe('HR Executive');
    expect(choiceName('role', 'field sales')).toBe('Field Sales');
    expect(choiceName('jobType', 'FULL_TIME')).not.toBe('FULL_TIME');
    expect(choiceName('tag', 'walkin')).toBe('#walkin');
    expect(choiceName('experience', '1')).toBe('1 year');
    expect(choiceName('pay', '180000')).toBe('₹15,000+ a month');
    expect(choiceName('pay', '500000')).toBe('₹5 LPA+');
    expect(choicesOf('role', { ...NO_FILTERS, role: ['driver'] }, facets)).toEqual([
      { value: 'hr executive', label: 'HR Executive', count: 3 },
      { value: 'driver', label: 'Driver', count: 0 },
    ]);
  });

  it('say what each chip is about', () => {
    const chips = chipsOf(
      { ...NO_FILTERS, place: ['Pune'], experience: ['2'], posted: '7', closed: true },
      facets,
    );
    expect(chips.map((c) => c.text)).toEqual([
      'Pune',
      'Experience: 2 years',
      'Posted: Last 7 days',
      'Closed posts too',
    ]);
  });
});

describe('the numbers', () => {
  it('are only the real ones, once there is enough to show', () => {
    const summary = {
      postsThisWeek: 42,
      openRoles: 3,
      cities: 9,
      walkIns: 0,
      urgent: 0,
      popular: { places: [], roles: [], tags: [] },
      offers: { interviewQuestions: false, anonymousProfile: false },
    };
    expect(feedNumbers(summary).map((n) => [n.key, n.value])).toEqual([
      ['postsThisWeek', 42],
      ['cities', 9],
    ]);
    expect(feedNumbers(null)).toEqual([]);
  });
});

// ── What search engines and link previews read ────────────────────────

const post = (over: Partial<CommunityPost> = {}): CommunityPost => ({
  id: 'p1',
  number: 1042,
  slug: 'sales-executive-in-noida-ab12cd34',
  type: 'SOCIAL',
  title: 'Hiring fest in Noida',
  showTitle: true,
  excerpt: 'Interviews all week',
  publisher: {
    name: 'Ravi Kumar',
    line: null,
    logo: null,
    letter: 'R',
    gradient: 0,
    official: false,
    kind: 'PERSON',
  },
  body: '<p>Interviews all week</p>',
  background: null,
  labels: [],
  hashtags: ['walkin'],
  place: '',
  media: [],
  files: [],
  poll: null,
  video: null,
  link: null,
  button: null,
  requirement: null,
  contact: { call: true, whatsapp: false, email: false, people: 1 },
  contacts: null,
  publishedAt: '2026-11-30T04:00:00.000Z',
  feedAt: '2026-11-30T04:00:00.000Z',
  repostedAt: null,
  editedAt: null,
  endsAt: null,
  closed: false,
  pinned: false,
  ...over,
});

const postPage = (over: Partial<PostPage> = {}): PostPage => ({
  post: post(),
  about: { title: 'Hiring fest in Noida', text: 'Interviews all week. Call (in the post)' },
  listed: true,
  picture: 'https://assets.hireadda.in/community/wide.jpg',
  ...over,
});

const types = (graph: unknown): string[] =>
  (graph as { '@graph': Array<{ '@type': string }> })['@graph'].map((item) => item['@type']);

describe('the feed, to search engines', () => {
  const feed: FeedPage = {
    pinned: [post({ id: 'p0', title: 'Pinned post', slug: 'pinned-post-1' })],
    posts: [post()],
    total: 45,
    page: 2,
    pages: 3,
    size: 20,
    asOf: '2026-11-30T09:00:00.000Z',
  };
  const faqs = communityFaqs(page);

  it('is listed only while it’s on, under its main address', () => {
    expect(offMetadata().robots).toMatchObject({ index: false });
    const meta = feedMetadata(page, read('page=2&place=Pune'), feed);
    expect(meta.alternates?.canonical).toBe('/community');
    expect(meta.robots).toMatchObject({ index: true });
    expect(String(meta.title)).toContain('page 2 of 3');
  });

  it('describes exactly what the page shows', () => {
    const graph = feedJsonLd(page, feed, faqs);
    expect(types(graph)).toEqual([
      'CollectionPage',
      'WebPage',
      'BreadcrumbList',
      'ItemList',
      'FAQPage',
    ]);
    const text = JSON.stringify(graph);
    for (const { question, answer } of faqs) {
      expect(text).toContain(JSON.stringify(question));
      expect(text).toContain(JSON.stringify(answer));
    }
    expect(text.indexOf('Pinned post')).toBeLessThan(text.indexOf('Hiring fest in Noida'));
    expect(text).not.toMatch(/JobPosting|DiscussionForumPosting|SocialMediaPosting/);
  });

  it('says how long posts stay open, from Settings', () => {
    const open = (openDays: number, archiveDays: number, autoArchive?: boolean) =>
      communityFaqs({ openDays, autoArchive, archiveDays }).find((f) =>
        f.question.includes('stay open'),
      )?.answer;
    expect(open(30, 15)).toMatch(/^30 days.*15 days later/);
    expect(open(30, 15, true)).toMatch(/^30 days.*15 days later/);
    expect(open(1, 0)).toMatch(/^1 day,.*within a few hours/);
    // Settings keep closed posts (Never)
    expect(open(30, 15, false)).toMatch(/^30 days.*Closed posts stay on the site\./);
    expect(open(30, 15, false)).not.toMatch(/leave the feed/);
  });
});

describe('a post, to search engines and link previews', () => {
  it('never has a contact detail, even when the page shows them', () => {
    const shown = postPage({
      post: post({ title: 'Call 98765 43210', excerpt: 'or 98765 43210' }),
    });
    const meta = JSON.stringify(
      postMetadata({ ...shown, about: { title: 'Call (in the post)', text: 'or (in the post)' } }),
    );
    expect(meta).not.toContain('98765');
    expect(meta).toContain('Call (in the post)');
  });

  it('is an Article by its publisher, and never a job or a forum post', () => {
    const graph = postJsonLd(postPage());
    expect(types(graph)).toEqual(['Article', 'WebPage', 'BreadcrumbList']);
    const [article] = (graph as unknown as { '@graph': Array<Record<string, unknown>> })['@graph'];
    expect(article.author).toEqual({ '@type': 'Person', name: 'Ravi Kumar' });
    const official = post({
      publisher: { ...post().publisher, name: 'Hire Adda', official: true, kind: 'COMPANY' },
    });
    expect(JSON.stringify(postJsonLd(postPage({ post: official })))).toContain(
      '"author":{"@type":"Organization","name":"Hire Adda"}',
    );
    expect(JSON.stringify(graph)).not.toMatch(/JobPosting|Forum|SocialMedia/);
  });

  it('isn’t listed when the API says so', () => {
    expect(postMetadata(postPage({ listed: false })).robots).toMatchObject({ index: false });
    expect(postMetadata(postPage()).robots).toMatchObject({ index: true });
  });

  it('shows its first photo, or else the picture made for it', () => {
    const photo = {
      id: 'm1',
      kind: 'IMAGE' as const,
      url: 'https://assets.hireadda.in/community/a-1600.webp',
      sizes: [
        { width: 480, url: 'https://assets.hireadda.in/community/a-480.webp' },
        { width: 1600, url: 'https://assets.hireadda.in/community/a-1600.webp' },
      ],
      still: null,
      width: 1600,
      height: 900,
      durationMs: null,
      mimeType: 'image/webp',
      blur: null,
      alt: 'The office',
      caption: '',
      cover: null,
    };
    const withPhoto = postPage({ post: post({ media: [photo] }) });
    expect(JSON.stringify(postMetadata(withPhoto).openGraph)).toContain('a-1600.webp');
    expect(JSON.stringify(postMetadata(postPage()).openGraph)).toContain('wide.jpg');
    expect(JSON.stringify(postJsonLd(withPhoto))).toContain('a-1600.webp');
  });

  it('includes a video only with the picture Google needs', () => {
    const video = {
      id: 'v1',
      kind: 'VIDEO' as const,
      url: 'https://assets.hireadda.in/community/v.mp4',
      sizes: [],
      still: null,
      width: 720,
      height: 1280,
      durationMs: 32_400,
      mimeType: 'video/mp4',
      blur: null,
      alt: '',
      caption: 'A day at our office',
      cover: null,
    };
    expect(types(postJsonLd(postPage({ post: post({ media: [video] }) })))).not.toContain(
      'VideoObject',
    );
    const covered = {
      ...video,
      cover: { url: 'https://assets.hireadda.in/community/v.webp', sizes: [] },
    };
    const graph = JSON.stringify(postJsonLd(postPage({ post: post({ media: [covered] }) })));
    expect(graph).toContain('"duration":"PT32S"');
    expect(graph).toContain('A day at our office');
  });
});
