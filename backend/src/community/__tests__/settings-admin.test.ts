/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Saving Settings and publishers (PLAN.md 6.8, 6.9): who may, what's
 * recorded, two people at once, and what happens when the page goes on.
 */
import { fakeDb } from './fake-db';

const db = fakeDb();
const audited: any[] = [];
const refreshed: string[][] = [];
const told: string[][] = [];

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
  env: { NODE_ENV: 'test', NEXT_PUBLIC_APP_URL: 'https://hireadda.in' },
}));
jest.mock('../../services/audit.service', () => ({
  AuditService: {
    log: jest.fn(async (entry: any) => {
      audited.push(entry);
    }),
  },
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  communityPostTag: (slug: string) => `community-post:${slug}`,
  tagVersions: jest.fn(async () => null),
  bumpTags: jest.fn(async (tags: Iterable<string>) => {
    refreshed.push([...tags]);
  }),
}));
jest.mock('../../ingest/seo/ramp', () => ({
  queueIndexNow: jest.fn(async (urls: string[]) => {
    told.push(urls);
  }),
}));
jest.mock('../../services/storage.service', () => ({
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: jest.fn(async () => ({ grants: [] })),
  resolve: () => false,
}));

import { deletePublisher, listPublishers, notePublisherUse, savePublisher } from '../publishers';
import { DEFAULT_SETTINGS, type CommunitySettings } from '../settings';
import { settingsPage, updateSettings } from '../settings-admin';
import { staff, uuid } from './fixtures';

const owner = staff(uuid(1));
const manager = staff(uuid(2), ['community.settings.view', 'community.publishers.manage']);
const settings = (change: (s: CommunitySettings) => void = () => undefined): CommunitySettings => {
  const next = structuredClone(DEFAULT_SETTINGS);
  change(next);
  return next;
};
const actions = () => audited.map((entry) => entry.action);

beforeEach(() => {
  db.reset();
  audited.length = 0;
  refreshed.length = 0;
  told.length = 0;
});

describe('saving Settings', () => {
  it('takes effect straight away, and records only what changed', async () => {
    const first = await settingsPage();
    expect(first).toMatchObject({ updatedAt: null, updatedBy: null });
    expect(first.settings).toEqual(DEFAULT_SETTINGS);

    await db.prisma.user.create({ data: { id: owner.id, firstName: 'Asha' } });
    const saved = await updateSettings(
      settings((s) => {
        s.trash.days = 45;
        s.page.heading = 'New today';
      }),
      first.updatedAt,
      owner
    );
    expect(saved.settings.trash.days).toBe(45);
    expect(saved.updatedBy).toEqual({ id: owner.id, name: 'Asha' });
    expect(refreshed.flat()).toContain('community-settings');
    expect(actions()).toEqual(['COMMUNITY_SETTINGS_UPDATED']);
    expect(Object.keys(audited[0].changes).sort()).toEqual(['page.heading', 'trash.days']);
  });

  it('records nothing when nothing changed', async () => {
    await updateSettings(settings(), null, owner);
    expect(actions()).toEqual([]);
  });

  it('never replaces someone else’s changes', async () => {
    await updateSettings(
      settings((s) => void (s.trash.days = 10)),
      null,
      owner
    );
    await expect(
      updateSettings(
        settings((s) => void (s.trash.days = 90)),
        null,
        owner
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'STALE_WRITE' });
    expect((await settingsPage()).settings.trash.days).toBe(10);
  });

  it('needs permission to change them, whatever else this person may do', async () => {
    await expect(updateSettings(settings(), null, manager)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('refuses ones that don’t work, and keeps what’s there', async () => {
    await expect(
      updateSettings(
        settings((s) => void (s.scheduling.to = '08:00')),
        null,
        owner
      )
    ).rejects.toThrow();
    expect((await settingsPage()).updatedAt).toBeNull();
  });

  it('only takes a logo that’s a finished picture, and not in a post', async () => {
    const logo = (id: string, over: object = {}) =>
      db.prisma.communityMedia.create({
        data: { id, kind: 'PICTURE', files: { main: `community/2026-12/${id}.webp` }, ...over },
      });
    await logo(uuid(10));
    await logo(uuid(11), { kind: 'IMAGE' });
    await logo(uuid(12), { status: 'FAILED' });
    await logo(uuid(13), { postId: uuid(50) });
    await logo(uuid(14), { deleteAfter: new Date() });
    const withLogo = (id: string) =>
      updateSettings(
        settings((s) => void (s.publisher.logoId = id)),
        null,
        owner
      );
    for (const bad of [11, 12, 13, 14, 99]) {
      await expect(withLogo(uuid(bad))).rejects.toMatchObject({ code: 'COMMUNITY_MEDIA_GONE' });
    }
    const saved = await withLogo(uuid(10));
    expect(saved.publisher.logo).toBe(
      `https://assets.hireadda.in/community/2026-12/${uuid(10)}.webp`
    );
  });

  it('tells search engines about the feed only when it goes on', async () => {
    const off = await updateSettings(
      settings((s) => void (s.trash.days = 20)),
      null,
      owner
    );
    expect(told).toEqual([]);
    const on = await updateSettings(
      settings((s) => void (s.page.on = true)),
      off.updatedAt,
      owner
    );
    expect(told.flat()).toContain('https://hireadda.in/community');
    told.length = 0;
    await updateSettings(
      settings((s) => void (s.page.on = false)),
      on.updatedAt,
      owner
    );
    expect(told).toEqual([]);
  });
});

describe('saved publishers', () => {
  const priya = { name: 'Priya Sharma', line: 'Recruiter', kind: 'PERSON' as const };

  it('can be added, changed and removed, with each in the audit log', async () => {
    const added = await savePublisher(priya, manager);
    expect(added).toMatchObject({
      name: 'Priya Sharma',
      letter: 'P',
      official: false,
      useCount: 0,
    });
    const changed = await savePublisher({ ...priya, line: '' }, manager, added.id);
    expect(changed).toMatchObject({ id: added.id, line: null });
    const call = await savePublisher({ ...priya, line: 'Call 98765 43210' }, manager, added.id);
    expect(call.line).toBe('Call 98765 43210');
    expect(JSON.stringify(audited)).toContain('Call [contact hidden]');
    expect(JSON.stringify(audited)).not.toContain('98765');
    await notePublisherUse('priya  SHARMA', new Date());
    expect((await listPublishers())[0]).toMatchObject({ useCount: 1 });
    await deletePublisher(added.id, manager);
    expect(await listPublishers()).toEqual([]);
    expect(actions()).toEqual([
      'COMMUNITY_PUBLISHER_SAVED',
      'COMMUNITY_PUBLISHER_SAVED',
      'COMMUNITY_PUBLISHER_SAVED',
      'COMMUNITY_PUBLISHER_DELETED',
    ]);
    await expect(deletePublisher(added.id, manager)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('can’t look like Hire Adda, or have no letters', async () => {
    for (const name of ['Hire Adda', 'HIRE-ADDA Official', 'hireadda']) {
      await expect(savePublisher({ ...priya, name }, manager)).rejects.toMatchObject({
        code: 'COMMUNITY_PUBLISHER_NAME',
      });
    }
    await expect(savePublisher({ ...priya, name: '***' }, manager)).rejects.toThrow('letters');
  });

  it('need permission', async () => {
    const other = staff(uuid(3), ['community.posts.create']);
    await expect(savePublisher(priya, other)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deletePublisher(uuid(9), other)).rejects.toMatchObject({ statusCode: 403 });
  });
});
