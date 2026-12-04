/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * What the sitemap, and the RSS, Atom and JSON feeds, list (PLAN.md D8, 9).
 */
import { fakeDb } from './fake-db';

const db = fakeDb();

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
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
  putBufferToR2: jest.fn(),
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  communityPostTag: (slug: string) => `community-post:${slug}`,
  tagVersions: jest.fn(async () => null),
  bumpTags: jest.fn(async () => undefined),
}));
jest.mock('../../ingest/seo/ramp', () => ({ queueIndexNow: jest.fn() }));

import { listedBySearch } from '../fresh';
import { latestEntries, listedChangedAt, listedPosts, listedWhere } from '../listed';
import { DEFAULT_SETTINGS, type CommunitySettings } from '../settings';
import { requirement, social, uuid } from './fixtures';

const NOW = new Date('2026-12-01T10:00:00Z');
const YESTERDAY = new Date('2026-11-30T10:00:00Z');
const TOMORROW = new Date('2026-12-02T10:00:00Z');

const ALL = { after: null, limit: 500 };

beforeEach(() => {
  db.reset();
});

const useSettings = (value: object) =>
  db.prisma.systemConfig.upsert({
    where: { key: 'community.settings' },
    create: { key: 'community.settings', value },
    update: { value },
  });
const switchOn = (more: object = {}) => useSettings({ page: { on: true }, ...more });

let made = 0;
/** A post that search engines may list */
const add = (over: Record<string, any> = {}) => {
  made += 1;
  return db.prisma.communityPost.create({
    data: {
      id: uuid(made),
      slug: `post-${made}`,
      type: 'REQUIREMENT',
      status: 'PUBLISHED',
      content: requirement(),
      wordCount: 10,
      publishedAt: YESTERDAY,
      feedAt: YESTERDAY,
      ...over,
    },
  });
};
const slugs = async () => (await listedPosts(ALL, NOW)).items.map((p) => p.slug);

describe('which posts search engines may list', () => {
  it('is the same for one post as for the whole list', async () => {
    const settingsList: CommunitySettings[] = (
      ['REQUIREMENTS_AND_LONG', 'EVERYTHING', 'NONE'] as const
    ).map((list) => ({
      ...DEFAULT_SETTINGS,
      page: { ...DEFAULT_SETTINGS.page, on: true },
      seo: { list, minWords: 50 },
    }));
    const variants: Array<Record<string, any>> = [{}];
    const each = (key: string, values: unknown[]) => {
      const now = variants.splice(0);
      for (const v of now) for (const value of values) variants.push({ ...v, [key]: value });
    };
    each('type', ['REQUIREMENT', 'SOCIAL']);
    each('wordCount', [0, 49, 50]);
    each('status', ['PUBLISHED', 'DRAFT', 'SCHEDULED', 'ARCHIVED', 'TRASHED']);
    each('closedAt', [null, YESTERDAY]);
    each('endsAt', [null, YESTERDAY, TOMORROW]);
    each('hiddenByReportsAt', [null, YESTERDAY]);
    for (const v of variants) await add(v);

    for (const settings of settingsList) {
      const where = listedWhere(settings, NOW);
      const found = new Set(
        where ? (await db.prisma.communityPost.findMany({ where })).map((p: any) => p.slug) : []
      );
      for (const post of db.tables.communityPost.rows()) {
        expect([post.slug, found.has(post.slug)]).toEqual([
          post.slug,
          listedBySearch(post as any, settings, NOW),
        ]);
      }
    }
  });

  it('is none of them while the feed is off', async () => {
    await add();
    expect(listedWhere(DEFAULT_SETTINGS, NOW)).toBeNull();
    expect(await listedPosts(ALL, NOW)).toEqual({
      items: [],
      cursor: null,
      pagination: { total: 0 },
    });
    expect(await listedChangedAt(NOW)).toBeNull();
    expect(await latestEntries(NOW)).toEqual([]);

    await switchOn();
    expect(await slugs()).toHaveLength(1);
  });
});

describe('the sitemap', () => {
  it('reads one page after another, without repeats or gaps', async () => {
    await switchOn();
    for (let i = 0; i < 5; i += 1) await add();
    const seen: string[] = [];
    let after: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof listedPosts>> = await listedPosts(
        { after, limit: 2 },
        NOW
      );
      expect(page.pagination.total).toBe(5);
      seen.push(...page.items.map((p) => p.slug));
      after = page.cursor;
      pages += 1;
    } while (after);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(5);
  });

  it('has each post’s last change, and the newest one for its index', async () => {
    await switchOn();
    await add();
    await add({ editedAt: NOW });
    const { items } = await listedPosts(ALL, NOW);
    expect(items.map((p) => p.updatedAt)).toEqual([YESTERDAY.toISOString(), NOW.toISOString()]);
    expect(await listedChangedAt(NOW)).toEqual(NOW);
  });

  it('has only the photos on the live page, largest first copy, never ones in unsaved edits', async () => {
    await switchOn();
    const photo = (n: number, over: object = {}) =>
      db.prisma.communityMedia.create({
        data: {
          id: uuid(900 + n),
          kind: 'IMAGE',
          width: 2000,
          height: 1000,
          files: {
            main: `community/2026-12/${n}.webp`,
            w480: `community/2026-12/${n}-480.webp`,
            w1600: `community/2026-12/${n}-1600.webp`,
          },
          ...over,
        },
      });
    await photo(1);
    await photo(2, { kind: 'VIDEO' });
    await photo(3, { status: 'PROCESSING' });
    await photo(4, { deleteAfter: TOMORROW });
    await photo(5);
    await add({
      content: social({ media: [1, 2, 3, 4].map((n) => ({ id: uuid(900 + n) })) }),
      type: 'SOCIAL',
      wordCount: 60,
      // Every upload it uses, with the one that's only in its unsaved edits
      mediaIds: [1, 2, 3, 4, 5].map((n) => uuid(900 + n)),
    });
    const [item] = (await listedPosts(ALL, NOW)).items;
    expect(item.images).toEqual(['https://assets.hireadda.in/community/2026-12/1-1600.webp']);
  });
});

describe('the RSS, Atom and JSON feeds', () => {
  it('have the newest open posts first, short ones too', async () => {
    await switchOn();
    await add({ feedAt: YESTERDAY });
    await add({ feedAt: NOW, type: 'SOCIAL', content: social(), wordCount: 5 });
    await add({ closedAt: NOW });
    await add({ endsAt: YESTERDAY });
    await add({ hiddenByReportsAt: NOW });
    await add({ status: 'ARCHIVED' });
    const entries = await latestEntries(NOW);
    expect(entries).toHaveLength(2);
    // All of a short post is its title, and it isn't said twice
    expect(entries[0].title).toContain('Interviews this week');
    expect(entries[0].text).toBe('');
    expect(entries[1].title).toContain('Sales Executive');
    expect(entries[1].text).toContain('Noida');
  });

  it('never have a contact detail, whatever Settings says', async () => {
    await switchOn({ safety: { oneTapContact: false } });
    await add({
      content: requirement({
        headline: 'Sales jobs, call 98765 43210',
        body: '<p>Mail hr@abcfoods.in or WhatsApp 91234 56789. #sales</p>',
        hashtags: ['noida'],
        contacts: [
          {
            name: 'Ravi Kumar',
            phone: '98111 22333',
            whatsapp: '98111 22333',
            email: 'ravi@abc.in',
          },
        ],
      }),
      editedAt: NOW,
    });
    const [entry] = await latestEntries(NOW);
    expect(JSON.stringify(entry)).not.toMatch(/98765|91234|98111|abcfoods|ravi/i);
    expect(entry.title).toContain('(in the post)');
    expect(entry.hashtags.sort()).toEqual(['noida', 'sales']);
    expect(entry).toMatchObject({
      publisher: DEFAULT_SETTINGS.publisher.name,
      publishedAt: YESTERDAY.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  it('stop at 50', async () => {
    await switchOn();
    for (let i = 0; i < 55; i += 1) await add();
    expect(await latestEntries(NOW)).toHaveLength(50);
  });
});
