/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The public feed's search, filters, pages and settings (PLAN.md 5.8, 5.9,
 * 7.5, 7.7).
 */
import { fakeDb } from './fake-db';
import { fakeRedis } from './fake-redis';

const db = fakeDb();
const cache = fakeRedis();
let version: string | null = 'v1';

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: cache.redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: {
    NODE_ENV: 'test',
    JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
    NEXT_PUBLIC_APP_URL: 'https://hireadda.in',
  },
}));
jest.mock('../../services/storage.service', () => ({
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  communityPostTag: (slug: string) => `community-post:${slug}`,
  tagVersions: jest.fn(async () => version),
  bumpTags: jest.fn(async () => undefined),
}));
jest.mock('../../ingest/seo/ramp', () => ({ queueIndexNow: jest.fn() }));
jest.mock('../share-images', () => ({ shareImageUrls: () => null }));
const interviewQuestionsReady = jest.fn();
const stageFeatureOn = jest.fn();
jest.mock('../../services/career-content.service', () => ({
  interviewQuestionsReady: () => interviewQuestionsReady(),
}));
jest.mock('../../services/stage-settings.service', () => ({
  stageFeatureOn: (feature: string) => stageFeatureOn(feature),
}));

import { cardOffers, feedPage, pageSettings, postPage } from '../feed';
import {
  conditionsOf,
  feedQuery,
  FILTER_KEYS,
  isUnfiltered,
  nameOf,
  postedSince,
  sortFor,
  type FeedQuery,
  type FilterKey,
} from '../feed-filters';
import { remember } from '../memo';
import { DEFAULT_SETTINGS } from '../settings';
import { VISIBLE, visibleWhere } from '../visible';
import { social } from './fixtures';

const NOW = new Date('2026-11-30T10:00:00Z');
const read = (f: object = {}): FeedQuery => feedQuery.parse(f);
const flat = (sql: { sql: string }) => sql.sql.replace(/\s+/g, ' ');
const where = (f: object, except?: FilterKey) =>
  flat(conditionsOf(read(f), NOW).posts(except) as any);
const valuesOf = (f: object) => (conditionsOf(read(f), NOW).posts() as any).values;

beforeEach(() => {
  db.reset();
  cache.reset();
  version = null;
});

describe('reading a request', () => {
  it('opens any link: what isn’t a filter is left out', () => {
    expect(
      read({
        experience: ['2', 'FRESHER', 'lots'],
        jobType: ['FULL_TIME', 'NOT_A_TYPE'],
        contact: 'fax',
        walkIn: 'someday',
        posted: '9',
        sort: 'sideways',
        page: '-2',
        size: '1000',
        asOf: 'yesterday',
        pay: '3 LPA',
        unknown: 'x',
      })
    ).toMatchObject({
      experience: ['2', 'FRESHER'],
      jobType: ['FULL_TIME'],
      contact: [],
      walkIn: '',
      posted: '',
      sort: '',
      page: 1,
      size: null,
      asOf: null,
      pay: 0,
    });
    expect(isUnfiltered(read({}))).toBe(true);
    expect(isUnfiltered(read({ page: '3', sort: 'useful', size: '50', q: '  !! ' }))).toBe(true);
    for (const filter of [{ q: 'sales' }, { place: 'Pune' }, { media: '1' }, { closed: '1' }]) {
      expect(isUnfiltered(read(filter))).toBe(false);
    }
  });

  it('takes one value or several, each once, as they were typed', () => {
    expect(read({ place: 'Pune' }).place).toEqual(['Pune']);
    expect(read({ industry: ['Banking, Finance', ' Banking, Finance ', ''] }).industry).toEqual([
      'Banking, Finance',
    ]);
    // Places as posts' are named, so any usual way of writing one finds them
    expect(read({ place: ['Bangalore', 'Bengaluru, Karnataka', 'work from home'] }).place).toEqual([
      'Bengaluru',
      'Remote',
    ]);
    expect(read({ label: 'Sales &amp; Marketing' }).label).toEqual(['Sales & Marketing']);
    expect(read({ role: 'Sales  EXECUTIVE' }).role).toEqual(['sales executive']);
    expect(read({ tag: ['#WalkIn', '#1'] }).tag).toEqual(['walkin']);
    expect(read({ place: Array.from({ length: 50 }, (_, i) => `Place ${i}`) }).place).toHaveLength(
      12
    );
  });

  it('gives the same request one name, whatever order its values are in', () => {
    const name = (f: object) => nameOf(read(f), ['q', ...FILTER_KEYS]);
    expect(name({ place: ['Pune', 'Delhi'] })).toBe(name({ place: ['Delhi', 'Pune'] }));
    expect(name({ place: 'Pune' })).not.toBe(name({ place: 'Delhi' }));
    expect(name({ place: 'Pune' })).not.toBe(name({ label: 'Pune' }));
  });

  it('only sorts by what Settings still allows', () => {
    const reactions = { ...DEFAULT_SETTINGS.reactions, useful: false, share: false };
    const off = { ...DEFAULT_SETTINGS, reactions };
    expect(sortFor(read({ sort: 'useful' }), DEFAULT_SETTINGS)).toBe('useful');
    expect(sortFor(read({ sort: 'useful' }), off)).toBe('newest');
    expect(sortFor(read({ sort: 'shared' }), off)).toBe('newest');
    expect(sortFor(read(), { ...off, feed: { ...off.feed, sort: 'useful' } })).toBe('newest');
  });
});

describe('which posts match', () => {
  it('says the same thing both ways about what visitors can see', () => {
    const sql = flat(VISIBLE as any);
    expect(Object.keys(visibleWhere).sort()).toEqual([
      'feedAt',
      'hiddenByReportsAt',
      'slug',
      'status',
    ]);
    expect(sql).toContain(`p."status" = '${visibleWhere.status}'`);
    expect(sql).toContain('p."slug" IS NOT NULL');
    expect(sql).toContain('p."feedAt" IS NOT NULL');
    expect(sql).toContain('p."hiddenByReportsAt" IS NULL');
    expect(where({})).toContain(sql);
    expect(where({ closed: '1' })).toContain(sql);
  });

  it('leaves out closed posts unless they’re asked for', () => {
    expect(where({})).toContain('p."closedAt" IS NULL');
    expect(where({ closed: '1' })).not.toContain('closedAt');
    expect(where({}, 'closed')).not.toContain('closedAt');
    // A closed post never gives its contacts out
    expect(where({ closed: '1', contact: 'call' })).toContain('p."closedAt" IS NULL');
  });

  it('wants one role to match everything about a role, its place included', () => {
    const sql = where({ place: 'Pune', role: 'Sales', pay: '300000', jobType: 'FULL_TIME' });
    const roles = /EXISTS \(SELECT 1 FROM "CommunityRequirementRole" r (.+)\)$/.exec(sql)?.[1];
    for (const column of ['titleKey', 'payYearMax', 'jobType', 'places']) {
      expect(roles).toContain(`r."${column}"`);
    }
    expect(sql).not.toContain('p."places"');
    expect(sql.match(/EXISTS/g)).toHaveLength(1);
  });

  it('finds any kind of post by its place alone', () => {
    expect(where({ place: 'Pune' })).toContain('p."places" &&');
    expect(where({ place: 'Pune' })).not.toContain('EXISTS');
  });

  it('counts a filter’s choices without that filter', () => {
    expect(where({ place: 'Pune', label: 'Urgent' }, 'place')).not.toContain('places');
    expect(where({ place: 'Pune', label: 'Urgent' }, 'label')).not.toContain('labels');
    expect(where({ place: 'Pune', jobType: 'FULL_TIME' }, 'jobType')).toContain('p."places"');
    expect(where({ role: 'Sales', jobType: 'FULL_TIME' }, 'jobType')).not.toContain('jobType');
  });

  it('searches visitors’ words only, every one of them, in any language', () => {
    const sql = where({ q: 'Sales नौकरी' });
    expect(sql.match(/p\."searchText" LIKE/g)).toHaveLength(2);
    expect(sql).not.toContain('staffSearchText');
    expect(valuesOf({ q: 'Sales नौकरी' })).toEqual(expect.arrayContaining(['%sales%', '%नौकरी%']));
    // Hashtags are saved without the #
    expect(valuesOf({ q: '#hiring' })).toContain('%hiring%');
  });

  it('finds a post by its number', () => {
    expect(where({ q: 'CF-1042' })).toContain('p."number" =');
    expect(valuesOf({ q: 'cf 1042' })).toContain(1042);
    expect(where({ q: '1042' })).toMatch(/p\."number" = .+ OR .+searchText/);
  });

  it('matches labels however they’re spelled', () => {
    expect(where({ label: 'URGENT' })).toContain('lower(l)');
    expect(valuesOf({ label: 'URGENT' })).toContainEqual(['urgent']);
  });

  it('counts days in India', () => {
    // 10:00 UTC on 30 November is 3:30 PM there
    expect(postedSince('today', NOW).toISOString()).toBe('2026-11-29T18:30:00.000Z');
    expect(postedSince('7', NOW).toISOString()).toBe('2026-11-23T18:30:00.000Z');
    const late = new Date('2026-11-30T19:00:00Z');
    expect(postedSince('today', late).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });
});

describe('pages', () => {
  const add = (n: number, over: object = {}) =>
    db.prisma.communityPost.create({
      data: {
        id: `post-${n}`,
        status: 'PUBLISHED',
        slug: `post-${n}`,
        type: 'SOCIAL',
        headline: `Post ${n}`,
        content: social({ headline: `Post ${n}` }),
        publishedAt: NOW,
        feedAt: NOW,
        hiddenByReportsAt: null,
        ...over,
      },
    });

  /** The database's answers: the pinned posts, how many match, and this page's */
  const answers = (opts: { pinned?: string[]; count: number; ids: string[] }) => {
    db.onQuery.answer = (sql) => {
      if (sql.includes('"pinnedAt"')) return (opts.pinned ?? []).map((id) => ({ id }));
      if (sql.includes('COUNT(*)')) return [{ count: opts.count }];
      if (sql.includes('ORDER BY')) return opts.ids.map((id) => ({ id }));
      return undefined;
    };
  };
  const lists = () => db.executed.filter((q) => q.sql.includes('OFFSET'));

  it('puts pinned posts at the top of the first page only, and doesn’t repeat them', async () => {
    await Promise.all([1, 2, 3].map((n) => add(n)));
    answers({ pinned: ['post-3'], count: 41, ids: ['post-1', 'post-2'] });
    const first = await feedPage(read(), NOW);
    expect(first.pinned.map((p) => p.id)).toEqual(['post-3']);
    expect(first.posts.map((p) => p.id)).toEqual(['post-1', 'post-2']);
    expect(first).toMatchObject({ total: 42, page: 1, pages: 3, size: 20 });
    expect(lists()[0].values).toContainEqual(['post-3']);

    const second = await feedPage(read({ page: '2' }), NOW);
    expect(second.pinned).toEqual([]);
    expect(lists()[1].values).toContainEqual(['post-3']);
  });

  it('has no pinned posts in a search or a filter', async () => {
    await add(1);
    answers({ pinned: ['post-9'], count: 1, ids: ['post-1'] });
    expect((await feedPage(read({ label: 'Urgent' }), NOW)).pinned).toEqual([]);
    expect(db.executed.some((q) => q.sql.includes('"pinnedAt" IS NOT NULL'))).toBe(false);
  });

  it('shows the last page when asked for one past it', async () => {
    await add(1);
    answers({ count: 45, ids: ['post-1'] });
    expect(await feedPage(read({ page: '99', size: '10' }), NOW)).toMatchObject({
      page: 5,
      pages: 5,
      size: 10,
    });
    expect(lists()[0].values.slice(-2)).toEqual([10, 40]);
  });

  it('keeps the pages as they were, with Newest', async () => {
    await add(1);
    answers({ count: 1, ids: ['post-1'] });
    const asOf = '2026-11-30T09:00:00.000Z';
    expect((await feedPage(read({ asOf }), NOW)).asOf).toBe(asOf);
    expect(lists()[0].values).toContainEqual(new Date(asOf));
    // A time that hasn't come yet is now
    expect((await feedPage(read({ asOf: '2030-01-01T00:00:00Z' }), NOW)).asOf).toBe(
      NOW.toISOString()
    );
    // Other orders don't move when a post is added at the top
    await feedPage(read({ asOf, sort: 'viewed' }), NOW);
    expect(lists()[2].sql).not.toContain('p."feedAt" <=');
  });

  it('never shows a post that has just gone, whatever was kept', async () => {
    version = 'v7';
    await Promise.all([1, 2].map((n) => add(n)));
    answers({ count: 2, ids: ['post-1', 'post-2'] });
    expect((await feedPage(read({ tag: 'gone' }), NOW)).posts).toHaveLength(2);

    await db.prisma.communityPost.update({
      where: { id: 'post-1' },
      data: { status: 'ARCHIVED' },
    });
    await db.prisma.communityPost.update({
      where: { id: 'post-2' },
      data: { hiddenByReportsAt: NOW },
    });
    expect((await feedPage(read({ tag: 'gone' }), NOW)).posts).toEqual([]);
    // The list itself came from what was kept
    expect(lists()).toHaveLength(1);
  });

  it('never puts a contact detail in link previews, even when the page shows them', async () => {
    await db.prisma.systemConfig.create({
      data: { key: 'community.settings', value: { safety: { oneTapContact: false } } },
    });
    await add(1, {
      content: social({ headline: 'Call 98765 43210', body: '<p>Or mail hr@abc.in today</p>' }),
    });
    const { post, about } = await postPage('post-1', NOW);
    expect(JSON.stringify(post)).toContain('98765');
    expect(JSON.stringify(about)).not.toMatch(/98765|hr@abc/);
    expect(about.title).toContain('(in the post)');
  });

  it('opens a live post’s page, and says nothing about any other', async () => {
    await add(1);
    await add(2, { status: 'ARCHIVED' });
    await add(3, { hiddenByReportsAt: NOW });
    expect((await postPage('post-1', NOW)).post.id).toBe('post-1');
    for (const slug of ['post-2', 'post-3', 'never-was', '../etc', '']) {
      await expect(postPage(slug, NOW)).rejects.toMatchObject({
        statusCode: 404,
        code: 'COMMUNITY_POST_NOT_FOUND',
        message: 'This post is no longer available.',
      });
    }
  });
});

describe('answers kept for a while', () => {
  it('are shared, until a change moves the version on', async () => {
    version = 'v1';
    const load = jest.fn(async () => ({}));
    const [a, b] = await Promise.all([remember('x', 60, load), remember('x', 60, load)]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
    version = 'v2';
    expect(await remember('x', 60, load)).not.toBe(a);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('aren’t kept without a version, or when they failed', async () => {
    version = null;
    const load = jest.fn(async () => 1);
    await remember('y', 60, load);
    await remember('y', 60, load);
    expect(load).toHaveBeenCalledTimes(2);

    version = 'v3';
    const fails = jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue('up');
    await expect(remember('z', 60, fails)).rejects.toThrow('down');
    expect(await remember('z', 60, fails)).toBe('up');
  });

  it('never grow past their limit', async () => {
    version = 'v4';
    const first = jest.fn(async () => 'first');
    await remember('first', 60, first);
    for (let i = 0; i < 400; i++) await remember(`filler-${i}`, 60, async () => i);
    await remember('first', 60, first);
    expect(first).toHaveBeenCalledTimes(2);
  });
});

describe('what the cards may mention', () => {
  it('is what’s switched on and ready', async () => {
    interviewQuestionsReady.mockResolvedValue(false);
    stageFeatureOn.mockResolvedValue(true);
    expect(await cardOffers()).toEqual({ interviewQuestions: false, anonymousProfile: true });
    expect(stageFeatureOn).toHaveBeenCalledWith('anonymousProfile');
  });

  it('is nothing when it can’t be read', async () => {
    interviewQuestionsReady.mockRejectedValueOnce(new Error('down'));
    stageFeatureOn.mockResolvedValue(true);
    expect(await cardOffers()).toEqual({ interviewQuestions: false, anonymousProfile: false });
  });
});

describe('the page’s settings', () => {
  it('say only that it’s off, while it’s off', () => {
    expect(pageSettings(DEFAULT_SETTINGS, false)).toEqual({
      on: false,
      offMessage: DEFAULT_SETTINGS.page.offMessage,
      page: null,
      preview: false,
    });
  });

  it('give staff an early look, and visitors nothing they don’t need', () => {
    const early = pageSettings(DEFAULT_SETTINGS, true);
    expect(early).toMatchObject({ on: false, preview: true });
    const on = { ...DEFAULT_SETTINGS, page: { ...DEFAULT_SETTINGS.page, on: true } };
    const open = pageSettings(on, true);
    expect(open).toMatchObject({ on: true, preview: false });
    expect(Object.keys(open.page ?? {}).sort()).toEqual([
      'archiveDays',
      'autoArchive',
      'cardEvery',
      'cards',
      'heading',
      'intro',
      'oneTapContact',
      'openDays',
      'pageSize',
      'publisher',
      'reactions',
      'safetyMessage',
      'seoDescription',
      'seoTitle',
      'sort',
      'view',
    ]);
    // Which counts are public, and after how many reports a post is hidden, stay private
    expect(Object.keys(open.page?.reactions ?? {})).toEqual([
      'useful',
      'notUseful',
      'share',
      'polls',
    ]);
    expect(JSON.stringify(open)).not.toMatch(/hideAfterReports|sources|duplicate/);
  });
});
