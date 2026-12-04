/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Reports and removing someone's details (PLAN.md 6.9, 8): what staff
 * decide, who may, and that what's removed can't come back.
 */
import { fakeDb } from './fake-db';

const db = fakeDb();
const audited: any[] = [];
const refreshed: any[] = [];
const deletedFiles: string[] = [];
let storageWorks = true;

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
  changed: jest.fn(),
  recordSystemChanges: jest.fn(),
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
jest.mock('../../ingest/seo/ramp', () => ({ queueIndexNow: jest.fn() }));
jest.mock('../../services/storage.service', () => ({
  copyR2Object: jest.fn(),
  deleteFileFromR2: jest.fn(async (key: string) => {
    if (!storageWorks) throw new Error('storage is down');
    deletedFiles.push(key);
  }),
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: jest.fn(async () => ({ grants: [] })),
  resolve: () => false,
}));
jest.mock('../../services/staff-work-items', () => ({ workItem: () => ({}) }));
jest.mock('../notify', () => ({ tellPerson: jest.fn(), tellStaffWith: jest.fn() }));
jest.mock('../queue', () => ({ queueShareImages: jest.fn() }));
jest.mock('../share-images', () => ({
  storedImages: (v: any) => (v?.wide ? v : null),
  shareImageUrls: () => null,
}));

import { contactHash } from '../blocked';
import { createPost, publishPost, updatePost } from '../posts';
import { removable, removalInput, removeDetails, unblock, withoutWords } from '../remove-details';
import { handleInput, handleReport, listReports, reportQuery } from '../reports';
import { requirement, social, staff, uuid } from './fixtures';

const owner = staff();
const mayReport = ['community.reports.view', 'community.reports.resolve'] as const;
const PHONE = { kind: 'PHONE' as const, value: '+919876543210' };
const OFFICE = { kind: 'PHONE' as const, value: '+911204567890' };

let next = 100;
const id = () => uuid((next += 1));

const draft = async (content: any, importId: string | null = null): Promise<string> =>
  (await createPost({ id: id(), content, importId }, owner)).id;
const livePost = async (content: any, importId: string | null = null): Promise<string> => {
  const postId = await draft(content, importId);
  await publishPost(postId, owner);
  return postId;
};
const postOf = (postId: string) => db.prisma.communityPost.findUnique({ where: { id: postId } });
const addReport = async (postId: string, over: object = {}): Promise<string> =>
  (
    await db.prisma.communityReport.create({
      data: {
        postId,
        postNumber: 1042,
        postHeadline: 'Sales Executive, call Ravi Kumar',
        reason: 'LOOKS_FAKE',
        details: null,
        email: null,
        visitorKey: id(),
        ipKey: null,
        ...over,
      },
    })
  ).id;

const removal = (over: object = {}) => ({
  details: null,
  words: [],
  mediaIds: [],
  block: false,
  reason: 'They asked us to',
  reportId: null,
  ...over,
});

beforeEach(() => {
  db.reset();
  audited.length = 0;
  refreshed.length = 0;
  deletedFiles.length = 0;
  storageWorks = true;
});

const withDetails = (over: object = {}) =>
  requirement({
    headline: 'Sales Executive, call Ravi Kumar',
    body: '<p>Ask for Ravi <strong>Kumar</strong> on 98765 43210. Not Ravindra.</p>',
    contacts: [
      { name: 'Ravi Kumar', title: 'HR', phone: '98765 43210', email: 'ravi@abc.in' },
      { name: 'Front desk', phone: '0120 456 7890' },
    ],
    notes: 'Ravi Kumar called from 98765 43210',
    ...over,
  });

describe('what there is to remove', () => {
  it('is everything in the post, its edits and its versions, and other posts with it', async () => {
    const postId = await livePost(withDetails());
    const other = await livePost(
      requirement({ contacts: [{ name: 'Someone', phone: '+91 98765-43210' }] })
    );
    const found = await removable(postId, owner);
    expect(found.details.map((d) => d.value).sort()).toEqual([
      '+911204567890',
      '+919876543210',
      'ravi@abc.in',
    ]);
    const phone = found.details.find((d) => d.value === PHONE.value);
    expect(phone).toMatchObject({ id: contactHash(PHONE), blocked: false });
    expect(phone?.where).toEqual(expect.arrayContaining(['post', 'versions']));
    expect(found.others).toEqual([
      expect.objectContaining({ id: other, has: [contactHash(PHONE)] }),
    ]);
    expect(found.others[0]).not.toHaveProperty('staffSearchText');
  });

  it('needs permission for reports and to edit posts', async () => {
    const postId = await draft(withDetails());
    for (const keys of [[...mayReport], ['community.posts.edit' as const]]) {
      await expect(removable(postId, staff(uuid(9), keys))).rejects.toMatchObject({
        statusCode: 403,
      });
    }
  });
});

describe('removing details', () => {
  const everywhere = async (postId: string): Promise<string> =>
    JSON.stringify([
      await postOf(postId),
      await db.prisma.communityPostVersion.findMany({ where: { postId } }),
      await db.prisma.communityPostContact.findMany({ where: { postId } }),
      await db.prisma.communityReport.findMany({ where: { postId } }),
    ]);

  it('takes them out of everything at once, and out of its address', async () => {
    const postId = await livePost(withDetails());
    const before = await postOf(postId);
    expect(before.slug).toContain('ravi-kumar');
    await updatePost(
      postId,
      { content: withDetails({ labels: ['Urgent'] }), version: before.version },
      owner
    );
    await db.prisma.communityPost.update({
      where: { id: postId },
      data: { pending: withDetails({ labels: ['Walk-in'] }), pendingAt: new Date() },
    });
    await addReport(postId);

    await removeDetails(postId, removal({ words: ['Ravi Kumar'] }), owner);
    const after = await everywhere(postId);
    expect(after).not.toMatch(/98765|43210|ravi@abc|ravi\s*kumar|ravi-kumar/i);
    // Only the whole name, and the rest of the post stays
    expect(after).toContain('Ravindra');
    const post = await postOf(postId);
    expect(post.status).toBe('PUBLISHED');
    expect(post.pending.labels).toEqual(['Walk-in']);
    expect(post.slug).not.toBe(before.slug);
    expect(refreshed.flat()).toEqual(
      expect.arrayContaining([`community-post:${before.slug}`, `community-post:${post.slug}`])
    );
    // Its history says what was done
    const versions = await db.prisma.communityPostVersion.findMany({
      where: { postId },
      orderBy: { number: 'desc' },
    });
    expect(versions[0].action).toBe('DETAILS_REMOVED');
    expect(versions.length).toBeGreaterThan(2);
  });

  it('keeps the contacts that weren’t chosen, but none typed in the text', async () => {
    const postId = await livePost(withDetails());
    const { problems } = await removeDetails(
      postId,
      removal({ details: [contactHash(PHONE)] }),
      owner
    );
    const post = await postOf(postId);
    expect(post.content.contacts).toEqual([
      expect.objectContaining({ name: 'Ravi Kumar', phone: '', email: 'ravi@abc.in' }),
      expect.objectContaining({ name: 'Front desk' }),
    ]);
    expect(post.content.contacts[1].phone).not.toBe('');
    expect(post.content.body).not.toContain('98765');
    expect(problems).toEqual([]);
  });

  it('says when the post has no way to apply any more', async () => {
    const postId = await livePost(
      requirement({ contacts: [{ name: 'Ravi', phone: '98765 43210' }] })
    );
    const { problems } = await removeDetails(postId, removal(), owner);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('never loses people’s votes', async () => {
    const poll = {
      question: 'Join Ravi Kumar’s team?',
      options: [
        { key: 'join', text: 'Yes, with Ravi Kumar' },
        { key: 'stay', text: 'No' },
      ],
      multiple: false,
      results: 'ALWAYS',
      closesAt: null,
    };
    const postId = await livePost(social({ poll }));
    const saved = await db.prisma.communityPoll.findUnique({ where: { postId } });
    await db.prisma.communityPoll.update({ where: { id: saved.id }, data: { voterCount: 7 } });
    const voted = await db.prisma.communityPollOption.updateMany({
      where: { pollId: saved.id, key: 'join' },
      data: { voteCount: 7 },
    });
    expect(voted.count).toBe(1);

    await removeDetails(postId, removal({ details: [], words: ['Ravi Kumar'] }), owner);
    const after = await db.prisma.communityPoll.findUnique({ where: { postId } });
    expect(after).toMatchObject({ voterCount: 7, question: 'Join (removed)’s team?' });
    expect(after.options.map((o: any) => [o.text, o.voteCount])).toEqual([
      ['Yes, with (removed)', 7],
      ['No', 0],
    ]);
  });

  it('deletes chosen photos straight away, and says if storage couldn’t', async () => {
    const photo = async () =>
      (
        await db.prisma.communityMedia.create({
          data: {
            kind: 'IMAGE',
            status: 'READY',
            mimeType: 'image/webp',
            size: 10,
            files: { main: `community/2026-11/${id()}.webp` },
          },
        })
      ).id;
    const [face, office] = [await photo(), await photo()];
    const item = (mediaId: string) => ({ id: mediaId, alt: 'x', caption: '', coverId: null });
    const postId = await livePost(social({ media: [item(face), item(office)] }));
    expect((await removable(postId, owner)).media).toHaveLength(2);

    const { filesLeft } = await removeDetails(
      postId,
      removal({ details: [], mediaIds: [face] }),
      owner
    );
    expect(filesLeft).toBe(0);
    expect(deletedFiles).toHaveLength(1);
    expect(await db.prisma.communityMedia.findUnique({ where: { id: face } })).toBeNull();
    expect((await postOf(postId)).content.media.map((m: any) => m.id)).toEqual([office]);
    expect(await everywhere(postId)).not.toContain(face);

    storageWorks = false;
    const again = await removeDetails(postId, removal({ details: [], mediaIds: [office] }), owner);
    expect(again.filesLeft).toBe(1);
    const left = await db.prisma.communityMedia.findUnique({ where: { id: office } });
    expect(left.deleteAfter).toBeInstanceOf(Date);
  });

  it('clears what Bulk Post read, for this post and any other row with them', async () => {
    const importId = id();
    const postId = await livePost(withDetails(), importId);
    const row = (position: number, over: object) =>
      db.prisma.communityImportItem.create({
        data: { importId, position, source: 'list.csv', content: {}, issues: [], ...over },
      });
    await row(1, { postId, rawText: 'Ravi, 98765 43210', status: 'CREATED' });
    await row(2, { rawText: 'Also 9876543210', status: 'FAILED' });
    await row(3, { rawText: 'A driver in Pune, 90000 11111', status: 'FAILED', error: 'Why' });
    await db.prisma.communityImportSource.create({
      data: { importId, position: 0, name: 'list.csv', kind: 'TABLE', data: ['98765 43210'] },
    });

    await removeDetails(postId, removal({ details: [contactHash(PHONE)] }), owner);
    const items = await db.prisma.communityImportItem.findMany({
      where: { importId },
      orderBy: { position: 'asc' },
    });
    expect(items.map((i: any) => i.rawText)).toEqual([null, null, 'A driver in Pune, 90000 11111']);
    // The second can't be posted any more
    expect(items.map((i: any) => [i.status, i.selected, i.error])).toEqual([
      ['CREATED', true, null],
      ['SKIPPED', false, null],
      ['FAILED', true, 'Why'],
    ]);
    expect(await db.prisma.communityImportSource.count({ where: { importId } })).toBe(0);
  });

  it('can block them, keeping only a code and a hint', async () => {
    const postId = await livePost(withDetails());
    const result = await removeDetails(
      postId,
      removal({ details: [contactHash(PHONE)], block: true }),
      owner
    );
    expect(result.blocked).toBe(1);
    const [blocked] = await db.prisma.communityBlockedContact.findMany();
    expect(blocked).toMatchObject({ hash: contactHash(PHONE), hint: 'ends 3210' });
    expect(JSON.stringify(blocked)).not.toContain('98765');

    const again = await draft(requirement({ contacts: [{ name: 'X', phone: '9876543210' }] }));
    await expect(publishPost(again, owner)).rejects.toMatchObject({ code: 'COMMUNITY_CHECKS' });
    await unblock(blocked.id, 'The number has a new owner', owner);
    await expect(publishPost(again, owner)).resolves.toBeTruthy();
    expect(contactHash(OFFICE)).not.toBe(contactHash(PHONE));
  });

  it('records what kind of things were removed, never what they were', async () => {
    const postId = await livePost(withDetails());
    audited.length = 0;
    await removeDetails(postId, removal({ words: ['Ravi Kumar'], block: true }), owner);
    const [entry] = audited.filter((e) => e.action === 'COMMUNITY_DETAILS_REMOVED');
    expect(entry).toMatchObject({
      entityId: postId,
      reason: 'They asked us to',
      details: { details: 3, words: 1, files: 0, blocked: 3, newAddress: true },
    });
    expect(JSON.stringify(audited)).not.toMatch(/98765|ravi/i);
  });

  it('takes them out of what’s written about the post too', async () => {
    const postId = await livePost(withDetails());
    const about = 'Ravi Kumar, 98765 43210';
    await db.prisma.communityPost.update({
      where: { id: postId },
      data: { overrideReason: about, scheduleNote: about },
    });
    const handled = await addReport(postId, { status: 'RESOLVED', details: about, note: about });
    const stillOpen = await addReport(postId, { details: about });
    const report = (reportId: string) =>
      db.prisma.communityReport.findUnique({ where: { id: reportId } });
    audited.length = 0;
    await removeDetails(
      postId,
      removal({ words: ['Ravi Kumar'], reason: `${about} asked us to` }),
      owner
    );
    const gone = '(removed), (removed)';
    expect(await postOf(postId)).toMatchObject({ overrideReason: gone, scheduleNote: gone });
    expect(await report(handled)).toMatchObject({ details: gone, note: gone });
    expect(audited[0].reason).toBe(`${gone} asked us to`);

    // Staff still need to read this one. Once it's handled, whatever they
    // decide, its numbers and emails go.
    expect((await report(stillOpen)).details).toBe(about);
    await handleReport(
      stillOpen,
      { outcome: 'KEPT', note: 'Already removed: 98765 43210', all: false },
      owner
    );
    expect(await report(stillOpen)).toMatchObject({
      details: 'Ravi Kumar, [contact hidden]',
      note: 'Already removed: [contact hidden]',
    });
  });

  it('needs permission to publish too, for a live post', async () => {
    const postId = await livePost(withDetails());
    const editor = staff(uuid(9), [...mayReport, 'community.posts.edit']);
    await expect(removeDetails(postId, removal(), editor)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await postOf(postId)).content.contacts).toHaveLength(2);
    const draftId = await draft(withDetails());
    await expect(removeDetails(draftId, removal(), editor)).resolves.toBeTruthy();
  });

  it('takes a name out of the publisher and links, and keeps the formatting it can', () => {
    const cleaned = withoutWords(
      requirement(
        {
          publisher: { name: 'Ravi Kumar', line: 'Recruiter', kind: 'PERSON' },
          body: '<p>Ask <strong>for</strong> RAVI   kumar, or Ravi Kumaran</p>',
        },
        { applyUrl: 'https://example.com/jobs/ravi-kumar-team', website: 'https://example.com' }
      ),
      ['Ravi Kumar']
    );
    expect(cleaned.publisher).toBeNull();
    expect(cleaned.body).toContain('<strong>for</strong> (removed), or Ravi Kumaran');
    expect(cleaned.requirement?.applyUrl).toBe('');
    expect(cleaned.requirement?.website).toBe('https://example.com');
  });
});

describe('handling reports', () => {
  const decide = (reportId: string, outcome: any, over: object = {}, actor = owner) =>
    handleReport(reportId, { outcome, note: 'Checked it', all: false, ...over }, actor);

  it('keeps a post, or changes it as its own button would', async () => {
    const statusAfter = async (outcome: string) => {
      const postId = await livePost(withDetails());
      const reportId = await addReport(postId);
      await decide(reportId, outcome);
      const post = await postOf(postId);
      const saved = await db.prisma.communityReport.findUnique({ where: { id: reportId } });
      return [post.status, post.closedAt !== null, saved.status, saved.outcome];
    };
    expect(await statusAfter('KEPT')).toEqual(['PUBLISHED', false, 'DISMISSED', 'KEPT']);
    expect(await statusAfter('EDITED')).toEqual(['PUBLISHED', false, 'RESOLVED', 'EDITED']);
    expect(await statusAfter('CLOSED')).toEqual(['PUBLISHED', true, 'RESOLVED', 'CLOSED']);
    expect(await statusAfter('ARCHIVED')).toEqual(['ARCHIVED', false, 'RESOLVED', 'ARCHIVED']);
    expect(await statusAfter('DELETED')).toEqual(['TRASHED', false, 'RESOLVED', 'DELETED']);
    expect(audited.filter((e) => e.action === 'COMMUNITY_REPORT_HANDLED')).toHaveLength(5);
  });

  it('leaves the report open when the post can’t be changed', async () => {
    const postId = await livePost(withDetails());
    const reportId = await addReport(postId);
    const reviewer = staff(uuid(9), [...mayReport]);
    await expect(decide(reportId, 'ARCHIVED', {}, reviewer)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await db.prisma.communityReport.findUnique({ where: { id: reportId } })).status).toBe(
      'OPEN'
    );
    await expect(decide(reportId, 'KEPT', {}, reviewer)).resolves.toEqual({ handled: 1 });
  });

  it('can handle all of a post’s open reports together, once', async () => {
    const postId = await livePost(withDetails());
    const [one] = [await addReport(postId), await addReport(postId), await addReport(postId)];
    const elsewhere = await addReport(await livePost(withDetails()));
    expect(await decide(one, 'KEPT', { all: true })).toEqual({ handled: 3 });
    await expect(decide(one, 'KEPT')).rejects.toMatchObject({ code: 'STALE_WRITE' });
    expect((await db.prisma.communityReport.findUnique({ where: { id: elsewhere } })).status).toBe(
      'OPEN'
    );
  });

  it('shows a post again only once none of its reports are open', async () => {
    const postId = await livePost(withDetails());
    await db.prisma.communityPost.update({
      where: { id: postId },
      data: { hiddenByReportsAt: new Date() },
    });
    const reportId = await addReport(postId);
    db.executed.length = 0;
    await decide(reportId, 'KEPT');
    const shown = db.executed.find((q) => q.sql.includes('"hiddenByReportsAt" = NULL'));
    expect(shown?.sql).toContain('NOT EXISTS');
    expect(shown?.sql).toContain('"status" = \'OPEN\'');
    expect(shown?.sql).not.toContain('updatedAt');
  });

  it('hides what someone wrote about themselves once it’s been removed', async () => {
    const postId = await livePost(withDetails());
    const reportId = await addReport(postId, {
      reason: 'REMOVE_DETAILS',
      details: 'My number is 98765 43210',
      email: 'me@mail.com',
    });
    await decide(reportId, 'DETAILS_REMOVED');
    const saved = await db.prisma.communityReport.findUnique({ where: { id: reportId } });
    expect(saved.details).not.toContain('98765');
    // Still needed to reply; cleared later
    expect(saved.email).toBe('me@mail.com');
  });

  it('works for a post that was deleted for good', async () => {
    const reportId = await addReport(id(), { postId: null });
    await expect(decide(reportId, 'KEPT')).resolves.toEqual({ handled: 1 });
  });
});

describe('the list of reports', () => {
  it('shows emails only to staff who can act on them', async () => {
    const postId = await livePost(withDetails());
    await addReport(postId, { email: 'me@mail.com' });
    const query = reportQuery.parse({});
    const [seen] = (await listReports(query, owner)).rows;
    expect(seen).toMatchObject({ email: 'me@mail.com', hasEmail: true });
    const viewer = staff(uuid(9), ['community.reports.view']);
    const [hidden] = (await listReports(query, viewer)).rows;
    expect(hidden).toMatchObject({ email: null, hasEmail: true });
    expect(JSON.stringify(hidden)).not.toContain('me@mail.com');
    expect(hidden).not.toHaveProperty('visitorKey');
    expect(hidden).not.toHaveProperty('ipKey');
  });

  it('counts open and handled ones, and keeps a deleted post’s headline', async () => {
    await addReport(id(), { postId: null });
    await addReport(id(), { postId: null, status: 'RESOLVED' });
    const page = await listReports(reportQuery.parse({}), owner);
    expect(page).toMatchObject({ total: 1, counts: { open: 1, handled: 1 } });
    expect(page.rows[0]).toMatchObject({
      post: null,
      postNumber: 1042,
      postHeadline: 'Sales Executive, call Ravi Kumar',
    });
    // Someone who can see reports may not be able to see posts
    await addReport(id(), {
      postId: null,
      postHeadline: 'Call 98765 43210',
      createdAt: new Date(0),
    });
    const [first] = (await listReports(reportQuery.parse({}), owner)).rows;
    expect(first.postHeadline).toBe('Call [contact hidden]');
  });

  it('reads what staff write as they typed it', () => {
    const handled = { outcome: 'KEPT', note: 'Pay is &lt; ₹10,000 &amp; checked' };
    expect(handleInput.parse(handled).note).toBe('Pay is < ₹10,000 & checked');
    expect(removalInput.parse(removal({ words: ['A &lt; B Traders'] })).words).toEqual([
      'A < B Traders',
    ]);
    expect(handleInput.safeParse({ outcome: 'KEPT', note: ' a ' }).success).toBe(false);
  });
});
