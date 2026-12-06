/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The staff lists' search, filters and order (PLAN.md 6.5), and the share
 * kit's links (6.2).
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
jest.mock('../../services/audit.service', () => ({ AuditService: { log: jest.fn() } }));
jest.mock('../../services/storage.service', () => ({
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: jest.fn(async () => ({ grants: [] })),
  resolve: () => false,
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  communityPostTag: (slug: string) => `community-post:${slug}`,
  tagVersions: jest.fn(async () => null),
  bumpTags: jest.fn(async () => undefined),
}));
jest.mock('../../ingest/seo/ramp', () => ({ queueIndexNow: jest.fn() }));
jest.mock('../share-images', () => ({ makeShareImages: jest.fn(async () => null) }));
jest.mock('qrcode', () => ({
  __esModule: true,
  default: { toDataURL: jest.fn(async (url: string) => `qr:${url}`) },
}));

import { AuditService } from '../../services/audit.service';
import {
  channelsOf,
  exportPosts,
  listFilters,
  listOrder,
  listPosts,
  listQuery,
  listWhere,
  matchingIds,
  mayList,
  staffSearch,
  type ListFilters,
} from '../list';
import { shareKit } from '../share-kit';
import { requirement, social, staff, uuid } from './fixtures';

const NOW = new Date('2026-11-30T10:00:00Z');
const parse = (f: object): ListFilters => listFilters.parse({ status: 'PUBLISHED', ...f });
const conditions = (f: object) => (listWhere(parse(f), NOW) as any).AND as any[];

describe('searching the lists', () => {
  it('finds a post by its number, however it is typed', () => {
    for (const q of ['CF-1042', 'cf 1042', 'cf1042', '#1042']) {
      expect(staffSearch(q)).toEqual([{ number: 1042 }]);
    }
  });

  it('finds a phone number, however it is typed', () => {
    for (const q of ['9876543210', '+91 98765 43210', '098765-43210', '(+91) 98765.43210']) {
      expect(staffSearch(q)).toEqual([{ staffSearchText: { contains: '9876543210' } }]);
    }
  });

  it('looks for a short number both ways', () => {
    expect(staffSearch('1042')).toEqual([
      { OR: [{ number: 1042 }, { AND: [{ staffSearchText: { contains: '1042' } }] }] },
    ]);
  });

  it('needs every word, in any language, and finds emails', () => {
    expect(staffSearch('Sales  Indore')).toEqual([
      {
        AND: [
          { staffSearchText: { contains: 'sales' } },
          { staffSearchText: { contains: 'indore' } },
        ],
      },
    ]);
    expect(staffSearch('नौकरी')).toEqual([{ AND: [{ staffSearchText: { contains: 'नौकरी' } }] }]);
    expect(staffSearch('Ravi@ABC.in')).toEqual([
      { AND: [{ staffSearchText: { contains: 'ravi@abc.in' } }] },
    ]);
  });

  it('ignores a search with nothing in it to find', () => {
    expect(conditions({ q: '  !! ' })).toEqual([]);
  });
});

describe('filters', () => {
  it('always stays in its own list', () => {
    expect(listWhere(parse({ status: 'TRASHED' }), NOW)).toMatchObject({ status: 'TRASHED' });
  });

  it('counts a post as closed as soon as its end date passes', () => {
    const open = { closedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: NOW } }] };
    expect(conditions({ open: 'yes' })).toEqual([open]);
    expect(conditions({ open: 'no' })).toEqual([{ NOT: open }]);
  });

  it("uses each list's own date, for whole days in India", () => {
    const days = {
      gte: new Date('2026-11-30T18:30:00.000Z'),
      lte: new Date('2026-12-02T18:29:59.999Z'),
    };
    const dates = { from: '2026-12-01', to: '2026-12-02' };
    expect(conditions({ ...dates })).toEqual([{ feedAt: days }]);
    expect(conditions({ ...dates, status: 'SCHEDULED' })).toEqual([{ scheduledAt: days }]);
    expect(conditions({ ...dates, status: 'DRAFT' })).toEqual([{ updatedAt: days }]);
    expect(conditions({ ...dates, status: 'ARCHIVED' })).toEqual([{ archivedAt: days }]);
    expect(conditions({ ...dates, status: 'TRASHED' })).toEqual([{ trashedAt: days }]);
  });

  it('finds posts with the default publisher', () => {
    expect(conditions({ publisher: 'default' })).toEqual([{ publisherName: null }]);
    expect(conditions({ publisher: 'Ravi Kumar' })).toEqual([{ publisherName: 'Ravi Kumar' }]);
  });

  it('reads a value back as it was typed', () => {
    // The site's text cleaning turns an & in an address into &amp;
    expect(conditions({ label: 'Sales &amp; Marketing' })).toEqual([
      { labels: { has: 'Sales & Marketing' } },
    ]);
  });

  it('refuses anything that is not a filter', () => {
    expect(listFilters.safeParse({ status: 'PUBLISHED', from: '2026-02-31' }).success).toBe(false);
    expect(listFilters.safeParse({ status: 'PUBLISHED', sort: 'content' }).success).toBe(false);
    expect(listFilters.safeParse({ status: 'PUBLISHED', author: 'me' }).success).toBe(false);
  });
});

describe('who may list what', () => {
  const writer = staff(uuid(3), ['community.posts.create']);
  const denied = expect.objectContaining({ statusCode: 403, code: 'PERMISSION_DENIED' });
  const draft = (createdById: string) =>
    db.prisma.communityPost.create({
      data: {
        status: 'DRAFT',
        type: 'SOCIAL',
        content: social(),
        headline: 'A draft',
        createdById,
      },
    });

  it('is every list with permission to see posts, and anyone’s drafts', () => {
    const viewer = staff(uuid(4), ['community.posts.view']);
    for (const status of ['DRAFT', 'PUBLISHED', 'TRASHED']) {
      const filters = parse({ status, author: uuid(9) });
      expect(mayList(filters, viewer)).toBe(filters);
    }
  });

  it('is only their own drafts for someone who only writes posts', async () => {
    for (const status of ['SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'TRASHED']) {
      expect(() => mayList(parse({ status }), writer)).toThrow(denied);
    }
    // Asking for someone else's still only finds theirs
    expect(mayList(parse({ status: 'DRAFT', author: uuid(9) }), writer)).toMatchObject({
      author: uuid(3),
    });
    const mine = await draft(uuid(3));
    const theirs = await draft(uuid(9));
    const list = await listPosts(listQuery.parse({ status: 'DRAFT' }), writer);
    expect(list.rows.map((row) => [row.id, row.canEdit])).toEqual([[mine.id, true]]);
    expect((await matchingIds(parse({ status: 'DRAFT' }), writer)).ids).toEqual([mine.id]);
    const exporter = staff(uuid(3), ['community.posts.create', 'community.posts.export']);
    const input = { filters: parse({ status: 'DRAFT' }), contacts: false };
    expect((await exportPosts({ ...input, ids: [mine.id, theirs.id] }, exporter)).rows).toBe(1);
    expect((await exportPosts({ ...input, ids: null }, exporter)).rows).toBe(1);
  });

  it('is nothing for anyone else, an export included', async () => {
    const nobody = staff(uuid(5), ['community.posts.export', 'community.posts.publish']);
    for (const status of ['DRAFT', 'PUBLISHED'] as const) {
      expect(() => mayList(parse({ status }), nobody)).toThrow(denied);
      await expect(
        exportPosts({ filters: parse({ status }), ids: null, contacts: true }, nobody)
      ).rejects.toMatchObject({ statusCode: 403 });
    }
  });
});

describe('a post’s shares and opens', () => {
  it('add staff’s links to visitors’ in the same channel, without counting staff’s shares', () => {
    const shares = (channel: string, byStaff: boolean, n: number, opens: number | null) => ({
      channel,
      byStaff,
      _count: { _all: n },
      _sum: { openCount: opens },
    });
    expect(
      channelsOf([
        shares('WHATSAPP', false, 5, 12),
        shares('WHATSAPP', true, 2, 7),
        shares('X', true, 1, null),
        shares('QR', true, 1, 30),
      ])
    ).toEqual({
      WHATSAPP: { shares: 5, opens: 19 },
      X: { shares: 0, opens: 0 },
      QR: { shares: 0, opens: 30 },
    });
  });
});

describe('exports', () => {
  it('hide contact details typed anywhere, unless they’re asked for', async () => {
    const NUMBER = '98765 43210';
    await db.prisma.communityPost.create({
      data: {
        status: 'ARCHIVED',
        type: 'REQUIREMENT',
        content: requirement(
          {
            headline: `Hiring ${NUMBER}`,
            body: `<p>Call ${NUMBER}</p>`,
            publisher: { name: `Ravi ${NUMBER}`, kind: 'PERSON' },
            labels: [`Call ${NUMBER}`],
            source: `Ravi ${NUMBER}`,
            notes: `Ravi ${NUMBER}`,
            contacts: [{ name: 'Ravi', phone: NUMBER, bestTime: 'After 6 PM' }],
          },
          { companyName: `ABC ${NUMBER}` }
        ),
        headline: 'Hiring',
      },
    });
    const owner = staff(uuid(1));
    const input = { filters: parse({ status: 'ARCHIVED' }), ids: null };
    const without = await exportPosts({ ...input, contacts: false }, owner);
    expect(without.csv).toContain('[contact hidden]');
    expect(without.csv).not.toMatch(/98765|43210/);
    const all = await exportPosts({ ...input, contacts: true }, owner);
    expect(all.csv).toMatch(/98765 43210/);
    expect(all.csv).toContain('After 6 PM');
    // The alert for large exports reads `rows` (audit/alerts.ts)
    expect(AuditService.log).toHaveBeenLastCalledWith(
      expect.objectContaining({ details: expect.objectContaining({ rows: 1, contacts: true }) })
    );
  });
});

describe('order', () => {
  it('puts the next scheduled post first, and the newest first everywhere else', () => {
    expect(listOrder(parse({}))).toEqual([
      { feedAt: { sort: 'desc', nulls: 'last' } },
      { number: 'desc' },
    ]);
    expect(listOrder(parse({ status: 'SCHEDULED' }))).toEqual([
      { scheduledAt: { sort: 'asc', nulls: 'last' } },
      { number: 'asc' },
    ]);
  });

  it('never moves posts with the same count from page to page', () => {
    expect(listOrder(parse({ sort: 'applies', dir: 'asc' }))).toEqual([
      { applyCount: 'asc' },
      { number: 'asc' },
    ]);
  });
});

describe("the share kit's links", () => {
  const live = async () => {
    const post = await db.prisma.communityPost.create({
      data: {
        status: 'PUBLISHED',
        slug: 'hiring-fest-ab12cd34',
        type: 'SOCIAL',
        content: social({ headline: 'Hiring fest', body: '<p>Call 98765 43210</p>' }),
        headline: 'Hiring fest',
        publishedAt: NOW,
        feedAt: NOW,
      },
    });
    return post.id as string;
  };

  it('counts the message and the QR code apart, under codes that never change', async () => {
    const id = await live();
    const kit = await shareKit(id);
    expect(kit.url).toBe('https://hireadda.in/community/hiring-fest-ab12cd34');

    const [inText] = /\?ref=[A-Za-z0-9]{10}\b/.exec(kit.text) ?? [];
    const [inCode] = /\?ref=[A-Za-z0-9]{10}$/.exec(kit.qr) ?? [];
    expect(inText).toBeTruthy();
    expect(inCode).toBeTruthy();
    expect(inText).not.toBe(inCode);

    const again = await shareKit(id);
    expect(again.text).toBe(kit.text);
    expect(again.qr).toBe(kit.qr);
    const saved = await db.prisma.communityShare.findMany({ where: { postId: id } });
    expect(saved.map((s: any) => [s.channel, s.byStaff]).sort()).toEqual([
      ['QR', true],
      ['WHATSAPP_TEXT', true],
    ]);
  });

  it('never has contact details', async () => {
    const kit = await shareKit(await live());
    expect(JSON.stringify(kit)).not.toMatch(/98765/);
  });

  it('still works when the links cannot be saved', async () => {
    const id = await live();
    db.prisma.communityShare.upsert.mockRejectedValueOnce(new Error('down'));
    db.prisma.communityShare.upsert.mockRejectedValueOnce(new Error('down'));
    const kit = await shareKit(id);
    expect(kit.text).toContain(kit.url);
    expect(kit.text).not.toContain('?ref=');
    expect(kit.qr).toBe(`qr:${kit.url}`);
  });

  it('is only for live posts', async () => {
    const { id } = await db.prisma.communityPost.create({
      data: { status: 'DRAFT', content: social(), headline: 'A draft', type: 'SOCIAL' },
    });
    await expect(shareKit(id)).rejects.toMatchObject({ code: 'COMMUNITY_NOT_LIVE' });
  });
});

describe('a closed post’s day for Archive', () => {
  const viewer = staff(uuid(4), ['community.posts.view']);
  const DUE = new Date(NOW.getTime() + 15 * 86_400_000);
  const rows = async () =>
    (await listPosts(listQuery.parse({ status: 'PUBLISHED' }), viewer)).rows;

  beforeEach(() => db.reset());

  it('shows staff when it moves, and nothing while Settings keep closed posts', async () => {
    const post = await db.prisma.communityPost.create({
      data: {
        status: 'PUBLISHED',
        type: 'SOCIAL',
        content: social(),
        headline: 'A closed post',
        slug: 'a-closed-post-x1',
        publishedAt: NOW,
        feedAt: NOW,
        closedAt: NOW,
        closedReason: 'STAFF',
        archiveDueAt: DUE,
        createdById: uuid(9),
      },
    });
    expect(await rows()).toEqual([
      expect.objectContaining({ id: post.id, archiveDueAt: DUE.toISOString() }),
    ]);
    await db.prisma.systemConfig.create({
      data: { key: 'community.settings', value: { endDates: { autoArchive: false } } },
    });
    expect(await rows()).toEqual([expect.objectContaining({ id: post.id, archiveDueAt: null })]);
  });
});
