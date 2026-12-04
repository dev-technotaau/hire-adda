/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Who can use the feed's public routes (PLAN.md 7.7, D17). While it's off,
 * visitors only hear that it's off, and staff who may see posts get an early
 * look. What's sent is checked before anything uses it.
 */
import express from 'express';
import request from 'supertest';

let on = false;
let user: { id: string; role: string } | null = null;
let keys: string[] = [];
/** What the routes asked for, and what they passed on */
const asked: Array<[string, ...unknown[]]> = [];
const mockAnswer =
  (name: string) =>
  async (...args: unknown[]) => {
    asked.push([name, ...args]);
    return { [name]: true };
  };

jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  env: { NODE_ENV: 'test', JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use' },
}));
jest.mock('../../services/cache-tags', () => ({ COMMUNITY_SETTINGS_TAG: 'community-settings' }));
jest.mock('../../middleware/auth', () => ({
  optionalAuth: (req: any, _res: any, next: () => void) => {
    if (user) req.user = user;
    next();
  },
}));
jest.mock('../../middleware/rate-limit', () => {
  const pass = (_req: any, _res: any, next: () => void) => next();
  return {
    communityActionLimiter: pass,
    communityContactLimiter: pass,
    communityPublicRouteLimiter: pass,
    communityReadLimiter: pass,
  };
});
jest.mock('../access', () => ({
  actorOf: async () => ({ can: (key: string) => keys.includes(key) }),
}));
jest.mock('../settings', () => ({
  ...jest.requireActual<object>('../settings'),
  getSettings: async () => ({ page: { on } }),
}));
jest.mock('../feed', () => ({
  feedFacets: (...args: unknown[]) => mockAnswer('facets')(...args),
  feedPage: (...args: unknown[]) => mockAnswer('page')(...args),
  feedSummary: (...args: unknown[]) => mockAnswer('summary')(...args),
  newSince: (...args: unknown[]) => mockAnswer('new')(...args),
  pageSettings: (settings: any, preview: boolean) => ({ on: settings.page.on, preview }),
  postPage: (...args: unknown[]) => mockAnswer('post')(...args),
  similarPosts: (...args: unknown[]) => mockAnswer('similar')(...args),
}));
jest.mock('../listed', () => ({
  latestEntries: (...args: unknown[]) => mockAnswer('latest')(...args),
}));
jest.mock('../counts', () => ({
  EVENT_TYPES: ['view', 'call'],
  recordEvents: (...args: unknown[]) => mockAnswer('events')(...args),
}));
jest.mock('../guard', () => ({ guard: jest.fn(async () => undefined), whoIs: () => 'visitor' }));
jest.mock('../live', () => ({
  SHARE_CHANNELS: ['COPY_LINK'],
  livePosts: (...args: unknown[]) => mockAnswer('live')(...args),
  react: (...args: unknown[]) => mockAnswer('react')(...args),
  recordOpen: (...args: unknown[]) => mockAnswer('opened')(...args),
  recordShare: (...args: unknown[]) => mockAnswer('share')(...args),
  report: (...args: unknown[]) => mockAnswer('report')(...args),
  saveFeedback: (...args: unknown[]) => mockAnswer('feedback')(...args),
  showContact: (...args: unknown[]) => mockAnswer('contact')(...args),
  vote: (...args: unknown[]) => mockAnswer('vote')(...args),
}));

import { errorHandler } from '../../middleware/error';
import { xssSanitize } from '../../middleware/xss-sanitize';
import routes from '../../routes/public-community.routes';
import { uuid } from './fixtures';

const app = express();
app.use(express.json());
// As in app.ts. Without it, Express 5 forgets a checked query
app.use(xssSanitize());
app.use('/c', routes);
app.use(errorHandler);

const READS = ['/posts', '/facets', '/summary', '/latest', '/new', '/posts/x', '/posts/x/similar'];
const id = uuid(1);
const visitor = uuid(2);
const ACTIONS: Array<[string, object]> = [
  ['/live', { ids: [id], visitor }],
  [`/actions/${id}/reaction`, { visitor, value: 'USEFUL' }],
  [`/actions/${id}/vote`, { visitor, options: ['a'] }],
  [`/actions/${id}/contact`, { visitor }],
  [`/actions/${id}/share`, { code: 'Abcde12345', channel: 'COPY_LINK' }],
  [`/actions/${id}/report`, { visitor, reason: 'LOOKS_FAKE' }],
  ['/opened', { code: 'Abcde12345' }],
  ['/feedback', { rating: 3, filtered: false }],
  ['/events', { events: [{ id, type: 'view' }] }],
];

const get = (path: string) => request(app).get(`/c${path}`);
const post = (path: string, body: object) => request(app).post(`/c${path}`).send(body);

beforeEach(() => {
  on = false;
  user = null;
  keys = [];
  asked.length = 0;
});

describe('while the feed is off', () => {
  const refused = async () => {
    for (const path of READS) {
      const res = await get(path);
      expect([path, res.status, res.body.error.code]).toEqual([path, 404, 'COMMUNITY_OFF']);
    }
    for (const [path, body] of ACTIONS) {
      const res = await post(path, body);
      expect([path, res.status, res.body.error.code]).toEqual([path, 404, 'COMMUNITY_OFF']);
    }
    expect(asked).toEqual([]);
  };

  it('gives visitors nothing but that it’s off', async () => {
    const settings = await get('/settings');
    expect(settings.body.data).toEqual({ on: false, preview: false });
    expect(settings.headers['cache-control']).toBe('no-store');
    await refused();
  });

  it('gives candidates, and staff who can’t see posts, nothing more', async () => {
    user = { id: 'c', role: 'CANDIDATE' };
    keys = ['community.posts.view'];
    await refused();
    user = { id: 's', role: 'ADMIN' };
    keys = ['community.settings.view'];
    await refused();
    expect((await get('/settings')).body.data).toEqual({ on: false, preview: false });
  });

  it('gives staff who can see posts an early look', async () => {
    user = { id: 's', role: 'ADMIN' };
    keys = ['community.posts.view'];
    expect((await get('/settings')).body.data).toEqual({ on: false, preview: true });
    expect((await get('/posts')).body.data).toEqual({ page: true });
    expect((await post(`/actions/${id}/contact`, { visitor })).status).toBe(200);
  });
});

describe('once it’s on', () => {
  beforeEach(() => {
    on = true;
  });

  it('is open to everyone, and nothing is kept by browsers', async () => {
    for (const path of READS) {
      const res = await get(path);
      expect([path, res.status, res.headers['cache-control']]).toEqual([path, 200, 'no-store']);
    }
    for (const [path, body] of ACTIONS) {
      expect([path, (await post(path, body)).status]).toEqual([path, 200]);
    }
    expect(asked.map(([name]) => name)).toEqual([
      'page',
      'facets',
      'summary',
      'latest',
      'new',
      'post',
      'similar',
      'live',
      'react',
      'vote',
      'contact',
      'share',
      'report',
      'opened',
      'feedback',
      'events',
    ]);
  });

  it('reads the filters as they were checked', async () => {
    await get('/posts?page=3&q=sales%00');
    expect(asked[0][1]).toMatchObject({ page: 3, q: 'sales' });
    await get('/new?since=abc');
    expect(asked[1][1]).toBe(0);
  });

  it('refuses what it can’t use', async () => {
    const bad: Array<[string, object]> = [
      ['/live', { ids: ['1'] }],
      ['/live', { ids: Array.from({ length: 51 }, () => id) }],
      [`/actions/${id}/reaction`, { visitor: 'me', value: 'USEFUL' }],
      [`/actions/${id}/reaction`, { visitor, value: 'LOVE' }],
      ['/actions/1/vote', { visitor, options: ['a'] }],
      [`/actions/${id}/vote`, { visitor, options: [] }],
      [`/actions/${id}/share`, { code: '1', channel: 'COPY_LINK' }],
      ['/events', { events: [{ id, type: 'purchase' }] }],
    ];
    for (const [path, body] of bad) {
      expect([path, (await post(path, body)).status]).toEqual([path, 400]);
    }
    expect(asked).toEqual([]);
  });

  it('needs an email, and which details, to ask for details to be removed', async () => {
    const path = `/actions/${id}/report`;
    const base = { visitor, reason: 'REMOVE_DETAILS' };
    const all = { ...base, email: 'ravi@example.com', details: 'My number' };
    expect((await post(path, { ...all, email: '' })).status).toBe(400);
    expect((await post(path, { ...all, details: ' ' })).status).toBe(400);
    expect((await post(path, all)).status).toBe(200);
  });
});
