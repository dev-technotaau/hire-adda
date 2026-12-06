/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A post's whole life (PLAN.md 6.5, 6.6, 7.3): writing, publishing, editing
 * while it's live, scheduling, and every move between lists, including two
 * people acting at once, refused moves, and who may do what.
 */
import { fakeDb } from './fake-db';

const db = fakeDb();
const audited: Array<{ action: string; entityId: string; details: any; reason?: string }> = [];
const system: Array<{ action: string; entityId: string }> = [];
const notices: Array<{ userId: string | null; title: string; message: string }> = [];
const refreshed: string[][] = [];
const indexed: string[][] = [];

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
jest.mock('../../services/audit.service', () => ({
  AuditService: {
    log: jest.fn(async (entry: any) => {
      audited.push(entry);
    }),
  },
}));
jest.mock('../../audit/system-changes', () => ({
  changed: (field: string, before: unknown, after: unknown) => ({ [field]: { before, after } }),
  recordSystemChanges: jest.fn(async (action: string, _entity: string, records: any[]) => {
    records.forEach((r) => system.push({ action, entityId: r.entityId }));
  }),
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
    indexed.push(urls);
  }),
}));
jest.mock('../../services/storage.service', () => ({
  copyR2Object: jest.fn(async () => undefined),
  deleteFileFromR2: jest.fn(async () => undefined),
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: jest.fn(async () => ({ grants: [] })),
  resolve: () => false,
}));
jest.mock('../../services/staff-work-items', () => ({
  workItem: (kind: string, id: string) => ({ workItem: `${kind}:${id}` }),
}));
jest.mock('../notify', () => ({
  tellPerson: jest.fn(async (userId: string | null, _key: string, notice: any) => {
    notices.push({ userId, title: notice.title, message: notice.message });
  }),
}));
jest.mock('../queue', () => ({ queueShareImages: jest.fn() }));
jest.mock('../clean-up', () => ({
  cleanUploads: jest.fn(async () => ({ unused: 0, marked: 0, deleted: 0, left: 0 })),
}));

import {
  archivePost,
  changeLabels,
  changePublisher,
  closePost,
  deletePost,
  moveToTop,
  pinPost,
  reopenPost,
  restorePost,
  setPollEnded,
  trashPost,
  unarchivePost,
} from '../actions';
import { refusalCodes } from '../audit';
import { bulkInput, runBulk } from '../bulk';
import { readContent, type CommunityContent } from '../content';
import { addDays, indiaDay } from '../india-time';
import {
  autosavePost,
  checkForEditor,
  copyPost,
  createPost,
  discardPending,
  publishPost,
  reschedulePost,
  restoreVersion,
  saveDraft,
  schedulePost,
  unschedulePost,
  updatePost,
} from '../posts';
import { publishDuePosts } from '../schedule';
import { DEFAULT_SETTINGS } from '../settings';
import { postHistory } from '../staff-post';
import { archiveClosed, closeEnded, emptyTrash } from '../upkeep';
import { requirement, role, social, staff, uuid } from './fixtures';

const owner = staff(uuid(1));
const DAY = 24 * 60 * 60_000;
let nextId = 100;

const row = (id: string) => db.tables.communityPost.rows().find((p) => p.id === id) as any;
const change = (id: string, data: object) =>
  db.prisma.communityPost.update({ where: { id }, data });
const actions = () => audited.map((a) => a.action);
const pages = () => refreshed.flat();

async function draft(content: CommunityContent = social(), actor = owner): Promise<string> {
  const post = await createPost({ id: uuid((nextId += 1)), content }, actor);
  return post.id;
}

async function live(content: CommunityContent = social(), actor = owner): Promise<string> {
  const id = await draft(content, actor);
  await publishPost(id, actor);
  return id;
}

async function scheduled(content: CommunityContent, at: Date): Promise<string> {
  const id = await draft(content);
  await schedulePost(id, owner, { at: new Date(Date.now() + DAY) });
  await change(id, { scheduledAt: at });
  return id;
}

const settings = async (over: object) => {
  await db.prisma.systemConfig.create({ data: { key: 'community.settings', value: over } });
};

beforeEach(() => {
  db.reset();
  audited.length = 0;
  system.length = 0;
  notices.length = 0;
  refreshed.length = 0;
  indexed.length = 0;
});

describe('writing', () => {
  it('starts one draft, however many times the request is sent', async () => {
    const id = uuid(900);
    const first = await createPost({ id, content: social() }, owner);
    const again = await createPost({ id, content: social({ headline: 'Again' }) }, owner);
    expect(again.id).toBe(first.id);
    expect(db.tables.communityPost.rows()).toHaveLength(1);
    expect(actions()).toEqual(['COMMUNITY_POST_CREATED']);
    await expect(createPost({ id, content: social() }, staff(uuid(2)))).rejects.toMatchObject({
      code: 'COMMUNITY_POST_ID_TAKEN',
    });
  });

  it('saves a draft while someone types, without adding to its history or the audit log', async () => {
    const id = await draft();
    audited.length = 0;
    const saved = await autosavePost(
      id,
      { content: social({ headline: 'Typing' }), version: 1 },
      owner
    );
    expect(saved.version).toBe(2);
    expect(readContent(row(id).content).headline).toBe('Typing');
    expect(db.tables.communityPostVersion.rows()).toHaveLength(1);
    expect(actions()).toEqual([]);
  });

  it('refuses a save made from an older copy, instead of replacing someone’s work', async () => {
    const id = await draft();
    await saveDraft(id, { content: social({ headline: 'Theirs' }), version: 1 }, staff(uuid(2)));
    await expect(
      autosavePost(id, { content: social({ headline: 'Mine' }), version: 1 }, owner)
    ).rejects.toMatchObject({ statusCode: 409, code: 'STALE_WRITE' });
    expect(readContent(row(id).content).headline).toBe('Theirs');
  });

  it('keeps the last 50 versions', async () => {
    const id = await draft();
    for (let i = 0; i < 60; i++) {
      await saveDraft(
        id,
        { content: social({ headline: `Version ${i}` }), version: row(id).version },
        owner
      );
    }
    const versions = db.tables.communityPostVersion.rows();
    expect(versions).toHaveLength(50);
    expect(Math.max(...versions.map((v) => v.number))).toBe(61);
  });
});

describe('publishing', () => {
  it('gives the post its address, place in the feed and end date, once', async () => {
    const id = await live(requirement({ headline: 'Sales jobs: call 98765 43210' }));
    const post = row(id);
    expect(post.status).toBe('PUBLISHED');
    expect(post.slug).toMatch(/^sales-jobs-call-[a-z0-9]{8}$/);
    expect(post.slug).not.toContain('98765');
    expect(post.feedAt).toEqual(post.publishedAt);
    expect(Math.round((post.endsAt - post.publishedAt) / DAY)).toBe(30);
    expect(pages()).toEqual(expect.arrayContaining(['community', `community-post:${post.slug}`]));
    expect(db.tables.communityRequirementRole.rows()).toHaveLength(1);
    expect(db.tables.communityPostContact.rows()[0]).toMatchObject({ phone: '+919876543210' });
  });

  it('publishes once when two requests arrive together', async () => {
    const id = await draft();
    const results = await Promise.allSettled([
      publishPost(id, owner),
      publishPost(id, staff(uuid(2))),
      publishPost(id, owner),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    results
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .forEach((r) => expect(r.reason.code).toBe('ALREADY_PUBLISHED'));
    expect(actions().filter((a) => a === 'COMMUNITY_POST_PUBLISHED')).toHaveLength(1);
    expect(
      db.tables.communityPostVersion.rows().filter((v) => v.action === 'PUBLISHED')
    ).toHaveLength(1);
  });

  it('refuses a post that fails its checks, and leaves it as it was', async () => {
    const id = await draft(social({ body: '' }));
    await expect(publishPost(id, owner)).rejects.toMatchObject({
      code: 'COMMUNITY_CHECKS',
      details: [expect.objectContaining({ code: 'EMPTY' })],
    });
    expect(row(id)).toMatchObject({ status: 'DRAFT', slug: null, publishedAt: null });
  });

  it('changes nothing when part of publishing fails', async () => {
    const id = await draft(requirement());
    db.prisma.communityPostContact.createMany.mockRejectedValueOnce(new Error('database down'));
    await expect(publishPost(id, owner)).rejects.toThrow('database down');
    expect(row(id)).toMatchObject({ status: 'DRAFT', slug: null });
    expect(db.tables.communityRequirement.rows()).toEqual([]);
    expect(pages()).toEqual([]);
  });

  it('publishes what’s in the editor, with its end date', async () => {
    const id = await draft(social({ headline: 'Saved' }));
    const endsOn = addDays(indiaDay(), 3);
    await publishPost(id, owner, {
      content: social({ headline: 'In the editor', endsOn }),
      version: 1,
    });
    expect(readContent(row(id).content).headline).toBe('In the editor');
    expect(indiaDay(row(id).endsAt)).toBe(endsOn);
  });

  it('pins up to three posts, and says when there’s no room', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await publishPost(await draft(social({ pin: true })), owner)).pinFull).toBe(false);
    }
    const fourth = await draft(social({ pin: true }));
    expect((await publishPost(fourth, owner)).pinFull).toBe(true);
    expect(row(fourth)).toMatchObject({ status: 'PUBLISHED', pinnedAt: null });
    await expect(pinPost(fourth, owner)).rejects.toMatchObject({ code: 'COMMUNITY_PINS_FULL' });
  });

  it('tells search engines only while the page is on, and only about pages they can list', async () => {
    await live(requirement());
    expect(indexed).toEqual([]);
    await settings({ page: { on: true } });
    const listed = await live(requirement());
    expect(indexed).toEqual([[`https://hireadda.in/community/${row(listed).slug}`]]);
    await live(social({ body: '<p>Too short to list</p>' }));
    expect(indexed).toHaveLength(1);
  });
});

describe('posts that ask for money (D9)', () => {
  const fee = social({ body: '<p>Candidates must pay a registration fee of Rs 500.</p>' });
  const reason = 'This is the exam board’s official fee';

  it('can be published only by a super admin with a reason, which is recorded', async () => {
    const id = await draft(fee);
    const manager = staff(uuid(2), ['community.posts.publish', 'community.posts.edit']);
    await expect(publishPost(id, manager, { overrideReason: reason })).rejects.toMatchObject({
      code: 'COMMUNITY_CHECKS',
    });
    await expect(publishPost(id, owner)).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
    await expect(publishPost(id, owner, { overrideReason: 'ok' })).rejects.toMatchObject({
      code: 'COMMUNITY_OVERRIDE_REASON',
    });
    await publishPost(id, owner, { overrideReason: reason });
    expect(row(id)).toMatchObject({ overrideReason: reason, overriddenById: owner.id });
    expect(audited.find((a) => a.action === 'COMMUNITY_POST_CHECK_OVERRIDDEN')?.reason).toBe(
      reason
    );
  });

  it('keeps the reason for a fix elsewhere, but not for new words', async () => {
    const id = await draft(fee);
    await publishPost(id, owner, { overrideReason: reason });
    const manager = staff(uuid(2), ['community.posts.publish', 'community.posts.edit']);
    audited.length = 0;
    await updatePost(
      id,
      { content: { ...fee, labels: ['Urgent'] }, version: row(id).version },
      manager
    );
    expect(row(id).overrideReason).toBe(reason);
    expect(actions()).toEqual(['COMMUNITY_POST_UPDATED']);
    const worse = social({ body: '<p>Candidates must pay a security deposit of Rs 5000.</p>' });
    await expect(
      updatePost(id, { content: worse, version: row(id).version }, manager)
    ).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
  });

  it('covers only the sentences the reason was given for', async () => {
    const id = await draft(fee);
    await publishPost(id, owner, { overrideReason: reason });
    const manager = staff(uuid(2), ['community.posts.publish', 'community.posts.edit']);
    const update = (body: string) =>
      updatePost(id, { content: social({ body }), version: row(id).version }, manager);
    // More to read is fine. Another fee isn't, even one that's called the same thing.
    await update('<p>Candidates must pay a registration fee of Rs 500. The office opens at 9.</p>');
    expect(row(id).overrideReason).toBe(reason);
    for (const more of [
      'Candidates must pay a registration fee of Rs 5,000.',
      'Candidates must pay a security deposit of Rs 500.',
    ]) {
      await expect(
        update(`<p>Candidates must pay a registration fee of Rs 500.</p><p>${more}</p>`)
      ).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
    }
  });

  it('doesn’t carry over to a draft that’s edited after it’s taken off the schedule', async () => {
    const id = await draft(fee);
    await schedulePost(id, owner, {
      at: new Date(Date.now() + DAY),
      overrideReason: reason,
    });
    await unschedulePost(id, owner);
    expect(row(id).overrideReason).toBe(reason);
    const manager = staff(uuid(2), ['community.posts.publish', 'community.posts.edit']);
    await autosavePost(id, { content: fee, version: row(id).version }, manager);
    expect(row(id).overrideReason).toBeNull();
    await expect(publishPost(id, manager)).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
  });
});

describe('editing a live post', () => {
  it('works after Settings switches off something it has, which can’t always be taken out', async () => {
    const poll = { question: 'Which shift?', options: [{ text: 'Day' }, { text: 'Night' }] };
    const had = social({ poll, background: null, button: { text: 'Join', url: 'https://abc.in' } });
    const id = await live(had);
    await db.prisma.communityPoll.update({ where: { postId: id }, data: { voterCount: 3 } });
    await settings({ posting: { polls: false, buttons: false } });

    const fixed = { ...had, labels: ['Urgent'] };
    expect((await checkForEditor(fixed, { postId: id })).errors).toEqual([]);
    await updatePost(id, { content: fixed, version: row(id).version }, owner);
    expect(row(id).labels).toEqual(['Urgent']);

    // Nothing that's switched off can be added
    const added = { ...fixed, video: 'https://youtu.be/dQw4w9WgXcQ' };
    db.tables.systemConfig.rows().splice(0);
    await settings({ posting: { polls: false, buttons: false, videoLinks: false } });
    await expect(
      updatePost(id, { content: added, version: row(id).version }, owner)
    ).rejects.toMatchObject({ details: [expect.objectContaining({ code: 'VIDEO_OFF' })] });
    const unfinished = await draft(had);
    await expect(publishPost(unfinished, owner)).rejects.toMatchObject({
      details: [
        expect.objectContaining({ code: 'POLL_OFF' }),
        expect.objectContaining({ code: 'BUTTON_OFF' }),
      ],
    });
  });

  it('keeps edits apart until Update post', async () => {
    const id = await live(social({ headline: 'Live' }));
    refreshed.length = 0;
    const version = row(id).version;
    const saved = await autosavePost(
      id,
      { content: social({ headline: 'Half do' }), version, pendingAt: null },
      owner
    );
    expect(readContent(row(id).content).headline).toBe('Live');
    expect(pages()).toEqual([]);
    expect(saved.pendingAt).not.toBeNull();

    await updatePost(id, { content: social({ headline: 'Done' }), version }, owner);
    expect(readContent(row(id).content).headline).toBe('Done');
    expect(row(id)).toMatchObject({ pending: null, pendingAt: null });
    expect(row(id).editedAt).not.toBeNull();
    expect(pages()).toContain('community');
  });

  it('notices when someone else has edits of their own', async () => {
    const id = await live();
    const version = row(id).version;
    await autosavePost(id, { content: social(), version, pendingAt: null }, staff(uuid(2)));
    await expect(
      autosavePost(id, { content: social(), version, pendingAt: null }, owner)
    ).rejects.toMatchObject({ code: 'STALE_WRITE' });
  });

  it('checks the changes first, but not dates that have passed since', async () => {
    const id = await live(requirement({}, { applyBy: addDays(indiaDay(), 1) }));
    const old = requirement({}, { applyBy: addDays(indiaDay(), -2) });
    await change(id, { content: old });
    const version = row(id).version;
    // The editor says the same as Update post, so it never blocks one that would work
    const codes = async (content: CommunityContent) =>
      (await checkForEditor(content, { postId: id })).errors.map((e) => e.code);
    expect(await codes({ ...old, labels: ['Urgent'] })).toEqual([]);
    await updatePost(id, { content: { ...old, labels: ['Urgent'] }, version }, owner);
    expect(row(id).labels).toEqual(['Urgent']);

    const newer = requirement({}, { applyBy: addDays(indiaDay(), -1) });
    expect(await codes(newer)).toEqual(['APPLY_BY']);
    await expect(
      updatePost(id, { content: newer, version: row(id).version }, owner)
    ).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
  });

  it('doesn’t mark a change only staff can see as Edited', async () => {
    const id = await live();
    await updatePost(
      id,
      { content: social({ notes: 'Called them' }), version: row(id).version },
      owner
    );
    expect(row(id).editedAt).toBeNull();
  });

  it('never changes a post’s address, type or first publish date', async () => {
    const id = await live(social({ headline: 'First' }));
    const { slug, publishedAt } = row(id);
    await updatePost(
      id,
      { content: social({ headline: 'Something else' }), version: row(id).version },
      owner
    );
    expect(row(id)).toMatchObject({ slug, publishedAt });
    await expect(
      updatePost(id, { content: requirement(), version: row(id).version }, owner)
    ).rejects.toMatchObject({ code: 'COMMUNITY_TYPE_FIXED' });
  });

  it('gives a post a new address when its company is hidden later, but only once', async () => {
    const id = await live(requirement());
    const { slug: first } = row(id);
    expect(first).toContain('-at-abc-foods-');

    // Its name can be cleared as it's hidden
    const hidden = requirement({}, { companyName: '', companyHidden: true });
    const codes = async () =>
      (await checkForEditor(hidden, { postId: id })).warnings.map((w) => w.code);
    expect(await codes()).toContain('NEW_ADDRESS');

    refreshed.length = 0;
    await updatePost(id, { content: hidden, version: row(id).version }, owner);
    const { slug: second } = row(id);
    expect(second).not.toMatch(/abc|foods/);
    // Its old page is refreshed too, and now says the post is gone
    expect(pages()).toEqual(
      expect.arrayContaining([`community-post:${first}`, `community-post:${second}`])
    );
    expect(audited[audited.length - 1].details).toMatchObject({ newAddress: true });

    expect(await codes()).not.toContain('NEW_ADDRESS');
    await updatePost(id, { content: hidden, version: row(id).version }, owner);
    expect(row(id).slug).toBe(second);
  });

  it('checks an archived post that was live, which Unarchive would put straight back', async () => {
    const id = await live();
    await archivePost(id, owner);
    await expect(
      updatePost(id, { content: social({ body: '' }), version: row(id).version }, owner)
    ).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
  });

  it('gives a usual time open again when an old post’s end date is taken off', async () => {
    const id = await live(requirement({ endsOn: addDays(indiaDay(), 2) }));
    await change(id, { publishedAt: new Date(Date.now() - 60 * DAY) });
    await updatePost(id, { content: requirement(), version: row(id).version }, owner);
    expect(row(id).endsAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('can drop the edits, or bring back an earlier version as edits', async () => {
    const id = await live(social({ headline: 'One' }));
    await updatePost(id, { content: social({ headline: 'Two' }), version: row(id).version }, owner);
    await restoreVersion(id, 1, { version: row(id).version }, owner);
    expect(readContent(row(id).content).headline).toBe('Two');
    expect(readContent(row(id).pending).headline).toBe('One');
    await discardPending(id, owner);
    expect(row(id).pending).toBeNull();
  });

  it('leaves unsaved edits for later when the post is published from a list', async () => {
    const id = await scheduled(social({ headline: 'Saved' }), new Date(Date.now() + DAY));
    await autosavePost(
      id,
      { content: social({ headline: 'Not yet' }), version: row(id).version, pendingAt: null },
      owner
    );
    await publishPost(id, owner);
    expect(readContent(row(id).content).headline).toBe('Saved');
    expect(readContent(row(id).pending).headline).toBe('Not yet');
  });
});

describe('polls', () => {
  const poll = (over: object = {}) =>
    social({
      poll: {
        question: 'Which shift?',
        options: [
          { key: 'day1', text: 'Day' },
          { key: 'night1', text: 'Night' },
        ],
        ...over,
      },
    });

  it('can’t change once people have voted, apart from when they end', async () => {
    const id = await live(poll());
    const [saved] = db.tables.communityPoll.rows();
    expect(db.tables.communityPollOption.rows()).toHaveLength(2);
    await db.prisma.communityPoll.update({ where: { id: saved.id }, data: { voterCount: 3 } });

    await expect(
      updatePost(id, { content: poll({ question: 'Other?' }), version: row(id).version }, owner)
    ).rejects.toMatchObject({ details: [expect.objectContaining({ code: 'POLL_VOTED_ON' })] });
    await expect(
      updatePost(id, { content: social(), version: row(id).version }, owner)
    ).rejects.toMatchObject({ details: [expect.objectContaining({ code: 'POLL_VOTED_ON' })] });

    const closesAt = new Date(Date.now() + DAY).toISOString();
    await updatePost(id, { content: poll({ closesAt }), version: row(id).version }, owner);
    expect(db.tables.communityPoll.rows()[0].closesAt.toISOString()).toBe(closesAt);
    expect(db.tables.communityPollOption.rows().map((o) => o.key)).toEqual(['day1', 'night1']);
  });

  it('can end early and open again', async () => {
    const id = await live(poll());
    await setPollEnded(id, true, owner);
    await expect(setPollEnded(id, true, owner)).rejects.toThrow(/already ended/);
    await setPollEnded(id, false, owner);
    expect(db.tables.communityPoll.rows()[0].closedAt).toBeNull();
    expect(actions()).toEqual(
      expect.arrayContaining(['COMMUNITY_POLL_ENDED', 'COMMUNITY_POLL_REOPENED'])
    );
  });
});

describe('scheduling', () => {
  it('takes times from 5 minutes to a year ahead', async () => {
    const id = await draft();
    const at = (ms: number) => ({ at: new Date(Date.now() + ms) });
    await expect(schedulePost(id, owner, at(60_000))).rejects.toThrow(/5 minutes/);
    await expect(schedulePost(id, owner, at(400 * DAY))).rejects.toThrow(/next year/);
    await schedulePost(id, owner, at(10 * 60_000));
    expect(row(id).status).toBe('SCHEDULED');
  });

  it('checks the post as it will be on the day', async () => {
    const id = await draft(social({ endsOn: addDays(indiaDay(), 1) }));
    await expect(
      schedulePost(id, owner, { at: new Date(Date.now() + 5 * DAY) })
    ).rejects.toMatchObject({ details: [expect.objectContaining({ code: 'ENDED' })] });
  });

  it('publishes each due post once, oldest first, even if the job runs twice at once', async () => {
    const later = await scheduled(social(), new Date(Date.now() - 1_000));
    const sooner = await scheduled(social(), new Date(Date.now() - 60_000));
    const waiting = await scheduled(social(), new Date(Date.now() + 60_000));
    await Promise.all([publishDuePosts(), publishDuePosts()]);
    expect(row(sooner).status).toBe('PUBLISHED');
    expect(row(later).status).toBe('PUBLISHED');
    expect(row(waiting).status).toBe('SCHEDULED');
    expect(system.filter((s) => s.action === 'COMMUNITY_POST_PUBLISHED_ON_SCHEDULE')).toHaveLength(
      2
    );
    expect(row(sooner).publishedById).toBe(owner.id);
  });

  it('sends out the last saved version, never half-finished edits', async () => {
    const id = await scheduled(social({ headline: 'Saved' }), new Date(Date.now() - 1_000));
    await autosavePost(
      id,
      { content: social({ headline: 'Half do' }), version: row(id).version, pendingAt: null },
      owner
    );
    await publishDuePosts();
    expect(readContent(row(id).content).headline).toBe('Saved');
    expect(readContent(row(id).pending).headline).toBe('Half do');
  });

  it('holds a post that fails a check, and tells whoever scheduled it, once', async () => {
    const id = await scheduled(social(), new Date(Date.now() - 1_000));
    await change(id, { content: social({ body: '' }) });
    await publishDuePosts();
    await publishDuePosts();
    expect(row(id)).toMatchObject({ status: 'SCHEDULED', scheduleProblem: 'FAILED' });
    expect(row(id).scheduleNote).toMatch(/Add some text/);
    expect(notices).toEqual([expect.objectContaining({ userId: owner.id })]);
  });

  it('waits a few minutes for an upload that’s still being checked', async () => {
    const media = await db.prisma.communityMedia.create({
      data: { id: uuid(5), kind: 'VIDEO', files: {}, status: 'READY' },
    });
    const id = await scheduled(
      social({ media: [{ id: media.id, alt: '' }] }),
      new Date(Date.now() - 60_000)
    );
    await db.prisma.communityMedia.update({
      where: { id: media.id },
      data: { status: 'PROCESSING' },
    });
    await publishDuePosts();
    expect(row(id)).toMatchObject({ status: 'SCHEDULED', scheduleProblem: null });
    await change(id, { scheduledAt: new Date(Date.now() - 11 * 60_000) });
    await publishDuePosts();
    expect(row(id).scheduleProblem).toBe('FAILED');
  });

  it('holds a post that’s too late, and publishes one that’s a little late', async () => {
    const old = await scheduled(social(), new Date(Date.now() - 7 * 60 * 60_000));
    const late = await scheduled(social(), new Date(Date.now() - 5 * 60 * 60_000));
    await publishDuePosts();
    expect(row(old)).toMatchObject({ status: 'SCHEDULED', scheduleProblem: 'MISSED' });
    expect(row(late).status).toBe('PUBLISHED');
    expect(notices.map((n) => n.title)).toEqual([expect.stringMatching(/missed its time/)]);
  });

  it('follows a change of time made while it was about to go out', async () => {
    const id = await scheduled(social(), new Date(Date.now() - 1_000));
    const at = new Date(Date.now() + DAY);
    await expect(
      publishPost(id, null, {}, { dueBy: new Date(Date.now() - 5_000) })
    ).rejects.toMatchObject({ code: 'STALE_WRITE' });
    await change(id, { scheduleProblem: 'FAILED', scheduleNote: 'Why' });
    await reschedulePost(id, at, owner);
    expect(row(id)).toMatchObject({
      status: 'SCHEDULED',
      scheduledAt: at,
      scheduleProblem: null,
      scheduleNote: null,
    });
  });

  it('puts a post back in Drafts with its unsaved edits', async () => {
    const id = await scheduled(social({ headline: 'Saved' }), new Date(Date.now() + DAY));
    await autosavePost(
      id,
      { content: social({ headline: 'Newer' }), version: row(id).version, pendingAt: null },
      owner
    );
    await unschedulePost(id, owner);
    expect(row(id)).toMatchObject({ status: 'DRAFT', scheduledAt: null, pending: null });
    expect(readContent(row(id).content).headline).toBe('Newer');
  });
});

describe('Archive, Trash and closing', () => {
  it('puts an archived post back in its original place in the feed', async () => {
    const id = await live();
    const { feedAt, publishedAt } = row(id);
    await pinPost(id, owner);
    await archivePost(id, owner);
    expect(row(id)).toMatchObject({
      status: 'ARCHIVED',
      archivedFrom: 'PUBLISHED',
      pinnedAt: null,
    });
    await unarchivePost(id, owner);
    expect(row(id)).toMatchObject({ status: 'PUBLISHED', feedAt, publishedAt, archivedAt: null });
  });

  it('brings back a scheduled post as a draft', async () => {
    const id = await scheduled(social(), new Date(Date.now() + DAY));
    await archivePost(id, owner);
    await unarchivePost(id, owner);
    expect(row(id)).toMatchObject({ status: 'DRAFT', scheduledAt: null });
  });

  it('brings back an ended post closed, with at least a day before it’s archived again', async () => {
    await settings({ endDates: { archiveDays: 0 } });
    const id = await live(requirement());
    await archivePost(id, owner);
    await change(id, { endsAt: new Date(Date.now() - DAY) });
    await unarchivePost(id, owner);
    expect(row(id)).toMatchObject({ status: 'PUBLISHED', closedReason: 'ENDED' });
    expect(row(id).archiveDueAt.getTime()).toBeGreaterThan(Date.now() + DAY - 60_000);
  });

  it('won’t put back a post with details someone asked us not to post again', async () => {
    const id = await live(requirement());
    await archivePost(id, owner);
    db.prisma.communityBlockedContact.findMany.mockImplementationOnce(async ({ where }: any) =>
      where.hash.in.map((hash: string) => ({ hash }))
    );
    await expect(unarchivePost(id, owner)).rejects.toMatchObject({
      details: [expect.objectContaining({ code: 'BLOCKED_CONTACT' })],
    });
    expect(row(id).status).toBe('ARCHIVED');
  });

  it('restores a post to the page it was deleted from', async () => {
    const published = await live();
    await trashPost(published, owner);
    expect(row(published)).toMatchObject({ status: 'TRASHED', trashedFrom: 'PUBLISHED' });
    await restorePost(published, owner);
    expect(row(published).status).toBe('PUBLISHED');

    const waiting = await scheduled(social(), new Date(Date.now() + DAY));
    await trashPost(waiting, owner);
    await restorePost(waiting, owner);
    expect(row(waiting).status).toBe('SCHEDULED');

    const late = await scheduled(social(), new Date(Date.now() + DAY));
    await trashPost(late, owner);
    await change(late, { scheduledAt: new Date(Date.now() - 60_000) });
    await restorePost(late, owner);
    expect(row(late)).toMatchObject({ status: 'DRAFT', scheduledAt: null });

    const archivedPost = await live();
    await archivePost(archivedPost, owner);
    await trashPost(archivedPost, owner);
    await restorePost(archivedPost, owner);
    expect(row(archivedPost)).toMatchObject({ status: 'ARCHIVED', archivedFrom: 'PUBLISHED' });
  });

  it('deletes a post for good only from Trash, and marks its files', async () => {
    const media = await db.prisma.communityMedia.create({
      data: { id: uuid(6), kind: 'IMAGE', files: { main: 'community/a.webp' } },
    });
    const id = await live(social({ media: [{ id: media.id, alt: 'Poster' }] }));
    await expect(deletePost(id, owner)).rejects.toMatchObject({ code: 'COMMUNITY_MOVE_REFUSED' });
    await trashPost(id, owner);
    await deletePost(id, owner);
    expect(row(id)).toBeUndefined();
    expect(db.tables.communityMedia.rows()[0]).toMatchObject({ postId: null });
    expect(db.tables.communityMedia.rows()[0].deleteAfter).not.toBeNull();
  });

  it('asks for a new end date to reopen a post that has ended, and saves it in the post', async () => {
    const id = await live(requirement());
    await change(id, { endsAt: new Date(Date.now() - DAY) });
    await expect(reopenPost(id, null, owner)).rejects.toMatchObject({
      code: 'COMMUNITY_END_DATE_NEEDED',
    });
    await expect(reopenPost(id, '2020-01-01', owner)).rejects.toMatchObject({
      code: 'COMMUNITY_END_DATE',
    });
    const endsOn = addDays(indiaDay(), 10);
    await reopenPost(id, endsOn, owner);
    expect(readContent(row(id).content).endsOn).toBe(endsOn);
    expect(row(id)).toMatchObject({ closedAt: null, archiveDueAt: null });
    expect(row(id).endsAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('closes a post once, and never a draft', async () => {
    const id = await live();
    await closePost(id, owner);
    expect(row(id)).toMatchObject({ closedReason: 'STAFF', pinnedAt: null });
    await expect(closePost(id, owner)).rejects.toThrow(/already closed/);
    await reopenPost(id, null, owner);
    expect(row(id).closedAt).toBeNull();
    const never = await draft();
    await archivePost(never, owner);
    await expect(closePost(never, owner)).rejects.toThrow(/has been published/);
  });

  it('moves a post to the top once a day', async () => {
    const id = await live();
    const { publishedAt } = row(id);
    await change(id, { feedAt: new Date(Date.now() - 3 * DAY) });
    await moveToTop(id, owner);
    expect(row(id).feedAt.getTime()).toBeGreaterThan(Date.now() - 5_000);
    expect(row(id).publishedAt).toEqual(publishedAt);
    await expect(moveToTop(id, owner)).rejects.toThrow(/already moved to the top today/);
  });
});

describe('closing at the last date to apply', () => {
  const end = (id: string) => indiaDay(row(id).endsAt);

  it('closes a requirement at the end of its last date to apply, or its last day if that’s first', async () => {
    const applyBy = addDays(indiaDay(), 5);
    expect(end(await live(requirement({}, { applyBy })))).toBe(applyBy);
    expect(end(await live(requirement({ endsOn: addDays(indiaDay(), 9) }, { applyBy })))).toBe(
      applyBy
    );
    const sooner = addDays(indiaDay(), 2);
    expect(end(await live(requirement({ endsOn: sooner }, { applyBy })))).toBe(sooner);
  });

  it('moves the end with the last date to apply, and opens a post its old one closed', async () => {
    const id = await live(requirement({}, { applyBy: addDays(indiaDay(), 5) }));
    const later = addDays(indiaDay(), 20);
    const withLater = requirement({}, { applyBy: later });
    await updatePost(id, { content: withLater, version: row(id).version }, owner);
    expect(end(id)).toBe(later);

    await change(id, {
      content: requirement({}, { applyBy: addDays(indiaDay(), -1) }),
      endsAt: new Date(Date.now() - DAY),
      closedAt: new Date(Date.now() - DAY),
      closedReason: 'ENDED',
    });
    await updatePost(id, { content: withLater, version: row(id).version }, owner);
    expect(row(id)).toMatchObject({ closedAt: null, closedReason: null });
    expect(end(id)).toBe(later);

    // Taking it off goes back to the usual time, from when it was published
    await updatePost(id, { content: requirement(), version: row(id).version }, owner);
    expect(Math.round((row(id).endsAt - row(id).publishedAt) / DAY)).toBe(30);
  });

  it('moves an earlier last date to apply to the new last day on Reopen', async () => {
    const id = await live(requirement({}, { applyBy: addDays(indiaDay(), 1) }));
    await change(id, {
      content: requirement({}, { applyBy: addDays(indiaDay(), -1) }),
      endsAt: new Date(Date.now() - DAY),
    });
    const endsOn = addDays(indiaDay(), 10);
    await reopenPost(id, endsOn, owner);
    expect(readContent(row(id).content)).toMatchObject({
      endsOn,
      requirement: expect.objectContaining({ applyBy: endsOn }),
    });
    expect(end(id)).toBe(endsOn);
    expect(row(id).endsAt.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('the publisher and labels', () => {
  it('change the post and its unsaved edits together', async () => {
    const id = await live();
    await autosavePost(
      id,
      { content: social({ headline: 'Edits' }), version: row(id).version, pendingAt: null },
      owner
    );
    await changePublisher(id, { name: 'Ravi Kumar', line: '', kind: 'PERSON' }, owner);
    await changeLabels(id, { add: ['Urgent'], remove: [] }, owner);
    expect(row(id)).toMatchObject({ publisherName: 'Ravi Kumar', labels: ['Urgent'] });
    const edits = readContent(row(id).pending);
    expect(edits).toMatchObject({ headline: 'Edits', labels: ['Urgent'] });
    expect(edits.publisher?.name).toBe('Ravi Kumar');
  });

  it('refuse a name that could pass for us, and more than five labels', async () => {
    const id = await live(social({ labels: ['A', 'B', 'C', 'D', 'E'] }));
    await expect(
      changePublisher(id, { name: 'Hire Adda', line: '', kind: 'COMPANY' }, owner)
    ).rejects.toMatchObject({ code: 'COMMUNITY_PUBLISHER_NAME' });
    await expect(changeLabels(id, { add: ['F'], remove: [] }, owner)).rejects.toThrow(/up to 5/);
    await changeLabels(id, { add: ['F'], remove: ['a'] }, owner);
    expect(row(id).labels).toEqual(['B', 'C', 'D', 'E', 'F']);
  });

  it('can’t add anything to a live or scheduled post that it couldn’t be published with', async () => {
    const codes = (change: Promise<unknown>): Promise<string[]> =>
      change.then(
        () => [],
        (err) => err.details.map((issue: any) => issue.code)
      );
    const unsafe = async (id: string) => [
      ...(await codes(changeLabels(id, { add: ['Registration fee ₹500'], remove: [] }, owner))),
      ...(await codes(changeLabels(id, { add: ['Call 98111 22333'], remove: [] }, owner))),
      ...(await codes(
        changePublisher(
          id,
          { name: 'Ravi Kumar', line: 'Pay a security deposit to join', kind: 'PERSON' },
          owner
        )
      )),
    ];
    const published = await live();
    const waiting = await scheduled(social(), new Date(Date.now() + DAY));
    for (const id of [published, waiting]) {
      const { version } = row(id);
      expect(await unsafe(id)).toEqual(['ASKS_FOR_MONEY', 'CONSENT', 'ASKS_FOR_MONEY']);
      expect(row(id)).toMatchObject({ labels: [], publisherName: null, version });
    }
    db.prisma.communityBlockedContact.findMany.mockImplementation(async ({ where }: any) =>
      where.hash.in.map((hash: string) => ({ hash }))
    );
    const confirmed = await draft(social({ contactConsent: true }));
    await change(confirmed, { publishedAt: new Date(), status: 'PUBLISHED' });
    expect(
      await codes(changeLabels(confirmed, { add: ['Call 98111 22333'], remove: [] }, owner))
    ).toEqual(['BLOCKED_CONTACT']);
    db.prisma.communityBlockedContact.findMany.mockImplementation(async () => []);

    // A draft is checked when it's published
    const unfinished = await draft();
    await changeLabels(unfinished, { add: ['Registration fee ₹500'], remove: [] }, owner);
    await expect(publishPost(unfinished, owner)).rejects.toMatchObject({
      code: 'COMMUNITY_CHECKS',
    });
  });

  it('never put anything else under a super admin’s reason', async () => {
    const reason = 'This is the exam board’s official fee';
    const id = await draft(social({ body: '<p>Pay a registration fee of Rs 500.</p>' }));
    await schedulePost(id, owner, {
      at: new Date(Date.now() + DAY),
      overrideReason: reason,
    });
    await unschedulePost(id, owner);
    expect(row(id)).toMatchObject({ status: 'DRAFT', overrideReason: reason });
    await changeLabels(id, { add: ['Urgent'], remove: [] }, owner);
    expect(row(id).overrideReason).toBe(reason);
    await expect(
      changeLabels(id, { add: ['Joining fee ₹900'], remove: [] }, owner)
    ).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
  });

  it('are cleaned as the editor’s are, and go by what the lists show', async () => {
    const id = await live(requirement({ labels: ['Call 98111 22333'] }));
    const input = bulkInput.parse({
      action: 'labels',
      ids: [id],
      add: ['  Under &lt; 2   years '],
      remove: ['Call [contact hidden]'],
    });
    await runBulk(input, owner);
    expect(readContent(row(id).content).labels).toEqual(['Under < 2 years']);
    expect(row(id).labels).toEqual(['Under < 2 years']);
    await changePublisher(id, { name: 'Ravi 98111 22333', line: '', kind: 'PERSON' }, owner);
    expect(row(id).publisherName).toBe('Ravi');
    expect(JSON.stringify(audited)).not.toMatch(/98111|22333/);
  });
});

describe('copying', () => {
  it('makes a draft with its own uploads, without the end date, pin or confirmation', async () => {
    await db.prisma.communityMedia.create({
      data: { id: uuid(7), kind: 'IMAGE', files: { main: 'community/2026-11/a.webp' } },
    });
    const id = await live(
      requirement({
        media: [{ id: uuid(7), alt: 'Poster' }],
        endsOn: addDays(indiaDay(), 5),
        pin: true,
      })
    );
    const copied = await copyPost(id, uuid(950), owner);
    const content = readContent(row(copied.id).content);
    expect(row(copied.id)).toMatchObject({ status: 'DRAFT', slug: null });
    expect(content).toMatchObject({ endsOn: null, pin: false, contactConsent: false });
    expect(content.media).toHaveLength(1);
    expect(content.media[0].id).not.toBe(uuid(7));
    expect(content.requirement?.roles[0].title).toBe(role().title);
  });

  it('needs permission to see the post: the copy has its private notes and contacts', async () => {
    const id = await live(requirement({ notes: 'Private' }));
    const writer = staff(uuid(3), ['community.posts.create']);
    await expect(copyPost(id, uuid(952), writer)).rejects.toMatchObject({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    });
    expect(row(uuid(952))).toBeUndefined();
    const own = await draft(social(), writer);
    await copyPost(own, uuid(953), writer);
    expect(row(uuid(953))).toMatchObject({ status: 'DRAFT', createdById: writer.id });
  });

  it('gives a new draft its own copies of uploads another post already has', async () => {
    for (const n of [8, 9]) {
      await db.prisma.communityMedia.create({
        data: { id: uuid(n), kind: 'IMAGE', files: { main: `community/2026-11/${n}.webp` } },
      });
    }
    const id = await live(social({ media: [{ id: uuid(8) }] }));
    // "Keep mine as a new draft", after someone else changed the post
    const kept = await createPost(
      { id: uuid(951), content: social({ media: [{ id: uuid(8) }, { id: uuid(9) }] }) },
      owner
    );
    const [first, second] = readContent(row(kept.id).content).media;
    expect(first.id).not.toBe(uuid(8));
    expect(second.id).toBe(uuid(9));
    expect(readContent(row(id).content).media[0].id).toBe(uuid(8));
  });
});

describe('who may do what (PLAN.md 6.10)', () => {
  const writer = staff(uuid(3), ['community.posts.view', 'community.posts.create']);
  const editor = staff(uuid(4), ['community.posts.view', 'community.posts.edit']);
  const publisher = staff(uuid(5), ['community.posts.view', 'community.posts.publish']);
  const denied = { statusCode: 403, code: 'PERMISSION_DENIED' };

  it('lets writers change only their own posts', async () => {
    const mine = await draft(social(), writer);
    const theirs = await draft(social(), owner);
    await saveDraft(mine, { content: social(), version: 1 }, writer);
    await expect(
      saveDraft(theirs, { content: social(), version: 1 }, writer)
    ).rejects.toMatchObject(denied);
    await saveDraft(theirs, { content: social(), version: 1 }, editor);
    await expect(publishPost(mine, writer)).rejects.toMatchObject(denied);
  });

  it('needs publish to change a live post, but not to prepare edits to it', async () => {
    const id = await draft(social(), writer);
    await publishPost(id, owner);
    const version = row(id).version;
    const edits = await autosavePost(
      id,
      { content: social({ headline: 'Please update' }), version, pendingAt: null },
      writer
    );
    expect(edits.pendingAt).not.toBeNull();
    await expect(updatePost(id, { content: social(), version }, writer)).rejects.toMatchObject(
      denied
    );
    await expect(changeLabels(id, { add: ['A'], remove: [] }, editor)).rejects.toMatchObject(
      denied
    );
  });

  it('lets someone publish a post as it is without letting them rewrite it', async () => {
    const id = await draft(social(), owner);
    await expect(
      publishPost(id, publisher, { content: social({ headline: 'Mine now' }), version: 1 })
    ).rejects.toMatchObject(denied);
    await publishPost(id, publisher);
    expect(row(id).status).toBe('PUBLISHED');
    await expect(trashPost(id, publisher)).rejects.toMatchObject(denied);
  });
});

describe('bulk actions', () => {
  it('do what each post’s own button does, and say why any were skipped', async () => {
    const good = await draft();
    const empty = await draft(social({ body: '' }));
    const already = await live();
    audited.length = 0;
    const results = await runBulk({ action: 'publish', ids: [good, empty, already] }, owner);
    expect(results).toEqual([
      { id: good, ok: true },
      expect.objectContaining({ id: empty, ok: false, code: 'COMMUNITY_CHECKS' }),
      expect.objectContaining({ id: already, ok: false, code: 'ALREADY_PUBLISHED' }),
    ]);
    expect(actions()).toEqual(['COMMUNITY_POST_PUBLISHED']);
  });

  it('check each post’s own permission', async () => {
    const editor = staff(uuid(4), ['community.posts.edit']);
    const draftPost = await draft();
    const livePost = await live();
    const results = await runBulk(
      { action: 'labels', ids: [livePost, draftPost], add: ['Urgent'], remove: [] },
      editor
    );
    expect(results.map((r) => r.ok)).toEqual([false, true]);
    await expect(runBulk({ action: 'archive', ids: [livePost] }, editor)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('carry on after one fails unexpectedly, without saying why to the page', async () => {
    const first = await draft();
    const second = await draft();
    db.prisma.communityPostVersion.create.mockRejectedValueOnce(new Error('secret detail'));
    const results = await runBulk({ action: 'publish', ids: [first, second] }, owner);
    expect(results[0]).toMatchObject({ ok: false });
    expect(results[0].message).not.toContain('secret');
    expect(results[1]).toEqual({ id: second, ok: true });
  });
});

describe('upkeep', () => {
  it('closes ended posts, archives closed ones, and leaves the rest', async () => {
    const ended = await live(requirement());
    const open = await live(requirement());
    const at = new Date(Date.now() - 60_000);
    await change(ended, { endsAt: at });
    await settings({ page: { on: true } });
    indexed.length = 0;
    const now = new Date();
    expect(await closeEnded(DEFAULT_SETTINGS, now)).toBe(1);
    expect(await closeEnded(DEFAULT_SETTINGS, now)).toBe(0);
    expect(row(ended)).toMatchObject({ closedAt: at, closedReason: 'ENDED' });
    expect(Math.round((row(ended).archiveDueAt - at.getTime()) / DAY)).toBe(15);
    expect(indexed.flat()).toEqual([`https://hireadda.in/community/${row(ended).slug}`]);

    expect(await archiveClosed(DEFAULT_SETTINGS, new Date(now.getTime() + 14 * DAY))).toBe(0);
    expect(await archiveClosed(DEFAULT_SETTINGS, new Date(now.getTime() + 16 * DAY))).toBe(1);
    expect(row(ended)).toMatchObject({ status: 'ARCHIVED', archivedFrom: 'PUBLISHED' });
    expect(row(open)).toMatchObject({ status: 'PUBLISHED', closedAt: null });
    expect(system.map((s) => s.action)).toEqual([
      'COMMUNITY_POST_CLOSED_AUTOMATICALLY',
      'COMMUNITY_POST_ARCHIVED_AUTOMATICALLY',
    ]);
  });

  it('keeps closed posts while Settings say Never, and moves the due ones once it’s on again', async () => {
    const ended = await live(requirement());
    const staffClosed = await live();
    await change(ended, { endsAt: new Date(Date.now() - 60_000) });
    const never = {
      ...DEFAULT_SETTINGS,
      endDates: { ...DEFAULT_SETTINGS.endDates, autoArchive: false },
    };
    const now = new Date();
    expect(await closeEnded(never, now)).toBe(1);
    await settings({ endDates: { autoArchive: false } });
    await closePost(staffClosed, owner);
    // Each still gets its date, for when archiving is switched back on
    expect(row(ended).archiveDueAt).not.toBeNull();
    expect(row(staffClosed).archiveDueAt).not.toBeNull();

    const later = new Date(now.getTime() + 40 * DAY);
    expect(await archiveClosed(never, later)).toBe(0);
    expect([row(ended).status, row(staffClosed).status]).toEqual(['PUBLISHED', 'PUBLISHED']);
    expect(await archiveClosed(DEFAULT_SETTINGS, later)).toBe(2);
    expect([row(ended).status, row(staffClosed).status]).toEqual(['ARCHIVED', 'ARCHIVED']);
  });

  it('empties Trash after its time, and never a post deleted more recently', async () => {
    const old = await draft();
    const recent = await draft();
    await trashPost(old, owner);
    await trashPost(recent, owner);
    await change(old, { trashedAt: new Date(Date.now() - 31 * DAY) });
    await change(recent, { trashedAt: new Date(Date.now() - 29 * DAY) });
    expect(await emptyTrash(DEFAULT_SETTINGS, new Date())).toBe(1);
    expect(row(old)).toBeUndefined();
    expect(row(recent).status).toBe('TRASHED');
  });
});

describe('the audit log', () => {
  it('never holds a post’s words or anyone’s contact details', async () => {
    const id = await live(
      requirement({ headline: 'Secret headline', notes: 'Secret notes 98111 22333' })
    );
    await changeLabels(id, { add: ['Secret label', 'Urgent'], remove: [] }, owner);
    await changeLabels(id, { add: [], remove: ['Urgent'] }, owner);
    await changePublisher(id, { name: 'Secret Person', line: '', kind: 'PERSON' }, owner);
    await closePost(id, owner);
    await trashPost(id, owner);
    await deletePost(id, owner);
    expect(audited.length).toBeGreaterThan(7);
    expect(JSON.stringify(audited)).not.toMatch(/Secret|98765|98111|ABC Foods|Ravi/);
    audited.forEach((entry) => expect(entry.entityId).toBe(id));
    const details = (action: string) =>
      audited.filter((entry) => entry.action === action).map((entry) => entry.details);
    expect(details('COMMUNITY_POST_LABELS_CHANGED')).toMatchObject([
      { added: 2, removed: 0 },
      { added: 0, removed: 1 },
    ]);
    expect(details('COMMUNITY_POST_PUBLISHER_CHANGED')).toMatchObject([{ publisher: 'another' }]);
  });

  it('says why something was refused in codes, because a message can quote the post', async () => {
    const id = await draft(requirement({ contacts: [{ name: 'Ravi Kumar', phone: '98765' }] }));
    const refused = await publishPost(id, owner).catch((err) => err);
    expect(refused.message).toContain('98765');
    expect(refusalCodes(refused)).toMatch(/^COMMUNITY_CHECKS: (?:[A-Z_]+, )*BAD_PHONE/);
    expect(refusalCodes(refused)).not.toContain('98765');

    const stale = await saveDraft(id, { content: social(), version: 9 }, owner).catch((e) => e);
    expect(refusalCodes(stale)).toBe(stale.code);
    expect(refusalCodes(new Error('Secret'))).toBe('ERROR');
    expect(refusalCodes(null)).toBe('ERROR');
  });

  it('hides a number or email typed in a reason, on the post too', async () => {
    const id = await draft(social({ body: '<p>Pay a registration fee of Rs 500.</p>' }));
    await publishPost(id, owner, { overrideReason: 'The official fee, checked on 98111 22333' });
    expect(row(id).overrideReason).toBe('The official fee, checked on [contact hidden]');
    expect(audited.find((a) => a.action === 'COMMUNITY_POST_CHECK_OVERRIDDEN')?.reason).toBe(
      'The official fee, checked on [contact hidden]'
    );
  });

  it('isn’t a post’s history when it only says who looked at it', async () => {
    const id = await live();
    for (const action of ['COMMUNITY_POST_PUBLISHED', 'ADMIN_DATA_VIEWED']) {
      await db.prisma.auditLog.create({
        data: {
          action,
          entity: 'CommunityPost',
          entityId: id,
          outcome: 'SUCCESS',
          performedBy: owner.id,
          actorId: owner.id,
          reason: null,
          details: {},
        },
      });
    }
    const { events } = await postHistory(id);
    expect(events.map((event) => event.action)).toEqual(['COMMUNITY_POST_PUBLISHED']);
  });
});
