/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * What visitors do (PLAN.md 5.6, 5.7, 7.6, 8): reactions, votes, contact,
 * shares and reports. Including two at once, who counts, what staff choose
 * to show, and what's never given out.
 */
import { fakeDb } from './fake-db';
import { fakeRedis } from './fake-redis';

const db = fakeDb();
const cache = fakeRedis();
const counted: Array<{ id: string; day: string; counts: Record<string, number> }> = [];
const notices: Array<{ key: string; title: string; message: string; link: string }> = [];
const refreshed: any[] = [];
let settings: any;
/** Whether there's room left in this hour's limit */
let room = true;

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
jest.mock('../../middleware/auth', () => ({ extractAccessToken: () => undefined }));
jest.mock('../../middleware/turnstile', () => ({ askTurnstile: jest.fn() }));
jest.mock('../../utils/jwt', () => ({ verifyAccessToken: jest.fn() }));
jest.mock('../../services/staff-work-items', () => ({
  workItem: (kind: string, id: string) => ({ workItem: `${kind}:${id}` }),
}));
jest.mock('../notify', () => ({
  tellStaffWith: jest.fn(async (key: string, notice: any) => {
    notices.push({ key, ...notice });
  }),
}));
jest.mock('../fresh', () => ({
  afterVisibleChange: jest.fn(async (changes: any[]) => {
    refreshed.push(...changes);
  }),
  listedBySearch: () => true,
  isClosed: (post: any, now: Date) =>
    post.closedAt !== null || (post.endsAt !== null && post.endsAt <= now),
}));
jest.mock('../settings', () => ({ getSettings: jest.fn(async () => settings) }));
jest.mock('../public-view', () => ({
  VIEW_COLUMNS: { id: true, closedAt: true },
  publicPosts: jest.fn(async (rows: any[], _settings: any, opts: any) =>
    rows.map((r) => ({
      id: r.id,
      contact: r.closedAt ? null : { call: true },
      contacts: opts.reveal && !r.closedAt ? [{ phone: '+919876543210' }] : null,
    }))
  ),
}));
// The SQL for the counts has its own tests
jest.mock('../counts', () => {
  const add = jest.fn(async (_tx: any, day: string, posts: any[]) => {
    posts.forEach((p) => counted.push({ day, ...p }));
  });
  return {
    addCounts: add,
    countNow: (tx: any, id: string, counts: any, now: Date) =>
      add(tx, now.toISOString().slice(0, 10), [{ id, counts }]),
    spend: jest.fn(async () => room),
  };
});

import type { Who } from '../guard';
import {
  livePosts,
  react,
  recordOpen,
  recordShare,
  report,
  saveFeedback,
  showContact,
  vote,
} from '../live';
import { visitorKey } from '../visitor';

const NOW = new Date('2026-11-30T10:00:00Z');
const LATER = new Date('2026-12-02T10:00:00Z');
const A = '3f2b8c1e-7a45-4d0e-9b61-5f0c2a7d8e90';
const B = '8d1e6f3a-2b4c-4e5d-8f70-1a2b3c4d5e6f';

const person = (over: Partial<Who> = {}): Who => ({
  browser: 'browser-1',
  ipKey: 'address-1',
  person: true,
  staff: false,
  device: 'mobile',
  ...over,
});
const staff = person({ staff: true });
const bot = person({ person: false, device: null });

const makePost = async (over: object = {}): Promise<string> => {
  const post = await db.prisma.communityPost.create({
    data: {
      status: 'PUBLISHED',
      slug: `post-${Math.random()}`,
      type: 'REQUIREMENT',
      headline: 'Sales Executive in Noida, call 98765 43210',
      publishedAt: NOW,
      feedAt: NOW,
      closedAt: null,
      endsAt: null,
      hiddenByReportsAt: null,
      usefulCount: 7,
      notUsefulCount: 2,
      shareCount: 5,
      ...over,
    },
  });
  return post.id;
};

const makePoll = async (postId: string, over: object = {}) => {
  const { options = ['a', 'b', 'c'], ...rest } = over as { options?: string[] };
  return db.prisma.communityPoll.create({
    data: {
      postId,
      question: 'Which shift?',
      results: 'AFTER_VOTE',
      ...rest,
      options: {
        create: options.map((key, position) => ({ key, text: key, position, voteCount: 0 })),
      },
    },
  });
};

/** What one kind of count adds up to */
const sum = (key: string) => counted.reduce((n, c) => n + (c.counts[key] ?? 0), 0);

beforeEach(() => {
  db.reset();
  cache.reset();
  counted.length = 0;
  notices.length = 0;
  refreshed.length = 0;
  room = true;
  settings = {
    reactions: {
      useful: true,
      notUseful: true,
      share: true,
      polls: true,
      showUseful: true,
      showNotUseful: false,
      showShares: true,
    },
    safety: { hideAfterReports: 0 },
  };
});

describe('Useful and Not useful', () => {
  const tap = (id: string, value: any, reason: any = null, visitor = A, now = NOW) =>
    react(id, { visitor, value, reason }, person(), now);

  it('is one choice for each browser, however many times it’s tapped at once', async () => {
    const id = await makePost();
    await Promise.all([tap(id, 'USEFUL'), tap(id, 'USEFUL'), tap(id, 'USEFUL')]);
    expect(sum('useful')).toBe(1);
    expect(await db.prisma.communityReaction.count()).toBe(1);

    await tap(id, 'USEFUL', null, B);
    expect(sum('useful')).toBe(2);
  });

  it('can be changed and taken back, on the day it was first counted', async () => {
    const id = await makePost();
    await tap(id, 'USEFUL');
    await tap(id, 'NOT_USEFUL', 'EXPIRED', A, LATER);
    expect(counted[1]).toEqual({
      id,
      day: '2026-11-30',
      counts: { useful: -1, notUseful: 1 },
    });
    const live = await tap(id, null, null, A, LATER);
    expect(counted[2]).toEqual({ id, day: '2026-11-30', counts: { notUseful: -1 } });
    expect(live.reaction).toBeNull();
    expect(sum('useful')).toBe(0);
    expect(sum('notUseful')).toBe(0);
    // Taking back nothing changes nothing
    await tap(id, null);
    expect(counted).toHaveLength(3);
  });

  it('keeps a reason only for Not useful, and changing it isn’t another one', async () => {
    const id = await makePost();
    await tap(id, 'USEFUL', 'EXPIRED');
    expect((await livePosts([id], A))[id]).toMatchObject({ reaction: 'USEFUL', reason: null });
    await tap(id, 'NOT_USEFUL');
    const live = await tap(id, 'NOT_USEFUL', 'NO_REPLY');
    expect(live).toMatchObject({ reaction: 'NOT_USEFUL', reason: 'NO_REPLY' });
    expect(sum('notUseful')).toBe(1);
  });

  it('never keeps the browser’s code, and keeps a different one for each post', async () => {
    const [one, two] = [await makePost(), await makePost()];
    await tap(one, 'USEFUL');
    await tap(two, 'USEFUL');
    const saved = await db.prisma.communityReaction.findMany();
    expect(JSON.stringify(saved)).not.toContain(A);
    expect(saved[0].visitorKey).not.toBe(saved[1].visitorKey);
    expect(saved[0].visitorKey).toBe(visitorKey(A, one));
  });

  it('is refused when it’s switched off, or the post isn’t there to see', async () => {
    const id = await makePost();
    settings.reactions.notUseful = false;
    await expect(tap(id, 'NOT_USEFUL')).rejects.toMatchObject({
      code: 'COMMUNITY_SWITCHED_OFF',
    });
    for (const over of [{ status: 'ARCHIVED' }, { hiddenByReportsAt: NOW }, { slug: null }]) {
      await expect(tap(await makePost(over), 'USEFUL')).rejects.toMatchObject({
        code: 'COMMUNITY_POST_NOT_FOUND',
      });
    }
    expect(counted).toEqual([]);
  });
});

describe('what visitors see', () => {
  it('is only the counts Settings shows, and only this browser’s own choices', async () => {
    const id = await makePost();
    await react(id, { visitor: A, value: 'NOT_USEFUL', reason: 'EXPIRED' }, person(), NOW);
    expect((await livePosts([id], B))[id]).toEqual({
      useful: 7,
      notUseful: null,
      shares: 5,
      reaction: null,
      reason: null,
      poll: null,
    });
    expect((await livePosts([id], null))[id].reaction).toBeNull();
    expect((await livePosts([id], A))[id].reaction).toBe('NOT_USEFUL');

    settings.reactions = { ...settings.reactions, showNotUseful: true, share: false };
    expect((await livePosts([id], B))[id]).toMatchObject({ notUseful: 2, shares: null });
  });

  it('leaves out posts they can’t see', async () => {
    const hidden = await makePost({ hiddenByReportsAt: NOW });
    const gone = await makePost({ status: 'TRASHED' });
    expect(await livePosts([hidden, gone, 'not-a-post'], A)).toEqual({});
  });
});

describe('polls', () => {
  const choose = (id: string, options: string[], visitor = A, now = NOW) =>
    vote(id, { visitor, options }, person(), now);
  const votes = async (postId: string) => {
    const poll = await db.prisma.communityPoll.findUnique({ where: { postId } });
    return {
      voters: poll.voterCount,
      ...Object.fromEntries(poll.options.map((o: any) => [o.key, o.voteCount])),
    };
  };

  it('count each browser once, and follow a changed vote', async () => {
    const id = await makePost();
    await makePoll(id);
    await Promise.all([choose(id, ['a']), choose(id, ['a']), choose(id, ['b'], B)]);
    expect(await votes(id)).toEqual({ voters: 2, a: 1, b: 1, c: 0 });
    const live = await choose(id, ['c']);
    expect(await votes(id)).toEqual({ voters: 2, a: 0, b: 1, c: 1 });
    expect(live.poll).toEqual({
      closed: false,
      mine: ['c'],
      results: { voters: 2, votes: { a: 0, b: 1, c: 1 } },
    });
    expect(sum('votes')).toBe(2);
  });

  it('take one answer, or several when staff allow it', async () => {
    const id = await makePost();
    await makePoll(id);
    await expect(choose(id, ['a', 'b'])).rejects.toMatchObject({ code: 'COMMUNITY_POLL_ONE' });
    const several = await makePost();
    await makePoll(several, { multiple: true });
    await choose(several, ['a', 'b', 'a']);
    expect(await votes(several)).toEqual({ voters: 1, a: 1, b: 1, c: 0 });
    await choose(several, ['b', 'c']);
    expect(await votes(several)).toEqual({ voters: 1, a: 0, b: 1, c: 1 });
  });

  it('refuse a vote once they’ve ended, or for an answer that isn’t there', async () => {
    const id = await makePost();
    await makePoll(id, { closesAt: LATER });
    await expect(choose(id, ['z'])).rejects.toMatchObject({ code: 'COMMUNITY_POLL_CHANGED' });
    await choose(id, ['a']);
    await expect(choose(id, ['b'], A, LATER)).rejects.toMatchObject({
      code: 'COMMUNITY_POLL_ENDED',
    });
    const early = await makePost();
    await makePoll(early, { closedAt: NOW });
    await expect(choose(early, ['a'])).rejects.toMatchObject({ code: 'COMMUNITY_POLL_ENDED' });
    await expect(choose(await makePost(), ['a'])).rejects.toMatchObject({
      code: 'COMMUNITY_POLL_GONE',
    });
    settings.reactions.polls = false;
    await expect(choose(id, ['b'])).rejects.toMatchObject({ code: 'COMMUNITY_SWITCHED_OFF' });
  });

  it('show results when staff chose to: always, after voting, or at the end', async () => {
    const results = async (over: object, visitor: string | null, now = NOW) => {
      const id = await makePost();
      await makePoll(id, over);
      if (visitor) await choose(id, ['a'], visitor);
      return (await livePosts([id], visitor, now))[id].poll?.results ?? null;
    };
    expect(await results({ results: 'ALWAYS' }, null)).not.toBeNull();
    expect(await results({ results: 'AFTER_VOTE' }, null)).toBeNull();
    expect(await results({ results: 'AFTER_VOTE' }, A)).not.toBeNull();
    expect(await results({ results: 'AFTER_END', closesAt: LATER }, A)).toBeNull();
    expect(await results({ results: 'AFTER_END', closesAt: LATER }, A, LATER)).not.toBeNull();
  });

  it('end with their post, when it closes or its last day passes', async () => {
    for (const over of [{ closedAt: NOW }, { endsAt: NOW }]) {
      const id = await makePost(over);
      await makePoll(id, { results: 'AFTER_END' });
      const { poll } = (await livePosts([id], A, NOW))[id];
      expect(poll).toMatchObject({ closed: true, results: { voters: 0 } });
      await expect(choose(id, ['a'])).rejects.toMatchObject({ code: 'COMMUNITY_POLL_ENDED' });
    }
    const open = await makePost({ endsAt: LATER });
    await makePoll(open, { results: 'AFTER_END' });
    expect((await livePosts([open], A, NOW))[open].poll).toEqual({
      closed: false,
      mine: null,
      results: null,
    });
    await choose(open, ['a']);
  });
});

describe('Show contact', () => {
  it('gives an open post’s details, and counts people only', async () => {
    const id = await makePost();
    expect((await showContact(id, person(), NOW)).contacts).toEqual([{ phone: '+919876543210' }]);
    await showContact(id, staff, NOW);
    await showContact(id, bot, NOW);
    expect(sum('contacts')).toBe(1);
  });

  it('never gives a closed post’s, or one that can’t be seen', async () => {
    const closed = await makePost({ closedAt: NOW });
    expect((await showContact(closed, person(), NOW)).contacts).toBeNull();
    expect(sum('contacts')).toBe(0);
    for (const over of [{ status: 'ARCHIVED' }, { status: 'DRAFT' }, { hiddenByReportsAt: NOW }]) {
      await expect(showContact(await makePost(over), person(), NOW)).rejects.toMatchObject({
        code: 'COMMUNITY_POST_NOT_FOUND',
      });
    }
  });
});

describe('sharing', () => {
  const code = 'AbCdEf1234';

  it('counts each link once, and never staff’s or a bot’s', async () => {
    const id = await makePost();
    const share = (who: Who, c = code) =>
      recordShare(id, { code: c, channel: 'WHATSAPP' }, who, NOW);
    expect(await share(person())).toEqual({ recorded: true });
    expect(await share(person())).toEqual({ recorded: false });
    expect(await share(staff, 'StaffLink1')).toEqual({ recorded: false });
    expect(await share(bot, 'BotLink123')).toEqual({ recorded: false });
    expect(sum('shares')).toBe(1);
    // Staff's link still works: people who open it are counted
    expect(await recordOpen('StaffLink1', person(), NOW)).toEqual({ recorded: true });
    expect(sum('shareOpens')).toBe(1);
  });

  it('counts an opened link once a day for each browser', async () => {
    const id = await makePost();
    await db.prisma.communityShare.create({ data: { postId: id, code, channel: 'X' } });
    expect(await recordOpen(code, person(), NOW)).toEqual({ recorded: true });
    expect(await recordOpen(code, person(), NOW)).toEqual({ recorded: false });
    expect(await recordOpen(code, person({ browser: 'browser-2' }), NOW)).toEqual({
      recorded: true,
    });
    expect(await recordOpen(code, staff, NOW)).toEqual({ recorded: false });
    expect(await recordOpen('NotACode12', person(), NOW)).toEqual({ recorded: false });
    expect(sum('shareOpens')).toBe(2);
    expect((await db.prisma.communityShare.findUnique({ where: { code } })).openCount).toBe(2);
  });

  it('stops counting past an hour’s limit', async () => {
    const id = await makePost();
    await db.prisma.communityShare.create({ data: { postId: id, code, channel: 'X' } });
    room = false;
    expect(
      await recordShare(id, { code: 'ManyShares', channel: 'WHATSAPP' }, person(), NOW)
    ).toEqual({ recorded: false });
    expect(await recordOpen(code, person(), NOW)).toEqual({ recorded: false });
    expect(counted).toEqual([]);
    expect(await db.prisma.communityShare.count()).toBe(1);
  });
});

describe('reports', () => {
  const send = (id: string, over: object = {}, who = person()) =>
    report(
      id,
      { visitor: A, reason: 'LOOKS_FAKE', details: '', email: '', ...over } as any,
      who,
      NOW
    );

  it('tell the staff who can act on them, without any contact details', async () => {
    const id = await makePost();
    await send(id, { reason: 'ASKS_FOR_MONEY', details: 'They asked for ₹500' });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ key: 'community.reports.resolve' });
    expect(notices[0].title).toMatch(/^CF-\d+ was reported$/);
    expect(JSON.stringify(notices)).not.toContain('98765');
    expect(notices[0].link).toMatch(/^\/super-admin\/community\/reports\?report=/);
    expect(sum('reports')).toBe(1);
  });

  it('from one browser about one thing are one report, kept up to date', async () => {
    const id = await makePost();
    await Promise.all([send(id), send(id)]);
    await send(id, { details: 'The number doesn’t work' });
    const saved = await db.prisma.communityReport.findMany({ where: { postId: id } });
    expect(saved).toHaveLength(1);
    expect(saved[0].details).toBe('The number doesn’t work');
    expect(sum('reports')).toBe(1);
    expect(notices).toHaveLength(1);

    await send(id, { reason: 'REMOVE_DETAILS', details: 'My number', email: 'Me@Mail.com' });
    const removal = await db.prisma.communityReport.findFirst({
      where: { reason: 'REMOVE_DETAILS' },
    });
    expect(removal.email).toBe('me@mail.com');
    expect(notices[1].title).toMatch(/request to remove details/);
  });

  it('never hide a post by themselves, unless Settings says to', async () => {
    const id = await makePost();
    for (let i = 0; i < 30; i++) {
      await send(
        id,
        { visitor: A.replace(/^.{2}/, String(10 + i)) },
        person({ ipKey: `address-${i}` })
      );
    }
    expect(refreshed).toEqual([]);
    expect(db.executed.some((q) => q.sql.includes('"hiddenByReportsAt" ='))).toBe(false);
  });

  it('need separate people to hide one: clearing a browser isn’t another person', async () => {
    settings.safety.hideAfterReports = 3;
    db.prisma.$executeRaw.mockImplementation(async (strings: any, ...values: any[]) => {
      db.executed.push({ sql: strings.join('?').replace(/\s+/g, ' '), values });
      return 1;
    });
    const id = await makePost();
    const from = (n: number, ipKey: string) =>
      send(id, { visitor: A.replace(/^.{2}/, String(20 + n)) }, person({ ipKey }));
    for (let n = 0; n < 5; n++) await from(n, 'same-address');
    await from(6, 'second-address');
    expect(refreshed).toEqual([]);
    await from(7, 'third-address');
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]).toMatchObject({ listedBefore: true });
  });
});

describe('“How useful is this feed?”', () => {
  it('takes one answer a day from each person, with nothing about them', async () => {
    await saveFeedback({ rating: 3, filtered: true }, person());
    await saveFeedback({ rating: 1, filtered: true }, person());
    await saveFeedback({ rating: 1, filtered: false }, staff);
    await saveFeedback({ rating: 1, filtered: false }, bot);
    const saved = await db.prisma.communityFeedback.findMany();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ rating: 3, filtered: true, device: 'mobile' });
    expect(Object.keys(saved[0]).sort()).toEqual([
      'createdAt',
      'device',
      'filtered',
      'id',
      'rating',
    ]);
  });
});
