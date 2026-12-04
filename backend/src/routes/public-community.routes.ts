import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CommunityNotUsefulReason,
  CommunityReactionValue,
  CommunityReportReason,
} from '@prisma/client';
import { optionalAuth } from '../middleware/auth';
import { AppError } from '../middleware/error';
import {
  communityActionLimiter,
  communityContactLimiter,
  communityPublicRouteLimiter,
  communityReadLimiter,
} from '../middleware/rate-limit';
import { savable } from '../utils/savable';
import { validate } from '../validators/validate';
import { actorOf } from '../community/access';
import { typedText } from '../community/content';
import { EVENT_TYPES, recordEvents } from '../community/counts';
import {
  feedFacets,
  feedPage,
  feedSummary,
  newSince,
  pageSettings,
  postPage,
  similarPosts,
} from '../community/feed';
import { feedQuery, type FeedQuery } from '../community/feed-filters';
import { guard, whoIs } from '../community/guard';
import { latestEntries } from '../community/listed';
import {
  livePosts,
  react,
  recordOpen,
  recordShare,
  report,
  saveFeedback,
  SHARE_CHANNELS,
  showContact,
  vote,
} from '../community/live';
import { getSettings } from '../community/settings';
import { VISITOR_CODE } from '../community/visitor';

/**
 * The public community feed (30 Nov 2026; docs/community-feed/PLAN.md 7.7).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Nobody signs in. While the feed is off (D17), only its settings are
 * public, and they only say that it's off. Signed-in staff who may see posts
 * get an early look at everything else.
 *
 * These have their own limits instead of the general one, because many
 * phones can share one address (middleware/rate-limit.ts). What people do
 * also has limits for each browser (community/guard.ts). Nothing here is
 * kept by browsers or Cloudflare: the website and the API keep their own
 * copies, which a change clears straight away.
 */

const router = Router();

router.use(communityPublicRouteLimiter, (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res)
      .then((data) => res.json({ status: 'success', data }))
      .catch(next);

/** Staff who may see posts can use the page before it's switched on. */
async function earlyLook(req: Request, res: Response): Promise<boolean> {
  await new Promise<void>((resolve) => {
    void optionalAuth(req, res, () => resolve());
  });
  if (req.user?.role !== 'ADMIN' && req.user?.role !== 'SUPER_ADMIN') return false;
  return (await actorOf(req)).can('community.posts.view');
}

router.get(
  '/settings',
  wrap(async (req, res) => {
    const settings = await getSettings();
    return pageSettings(settings, !settings.page.on && (await earlyLook(req, res)));
  })
);

// Everything from here needs the feed to be on, or an early look at it
router.use((req, res, next) => {
  getSettings()
    .then(async (settings) => {
      if (settings.page.on || (await earlyLook(req, res))) return next();
      throw new AppError('The Community Feed is off at the moment.', 404, 'COMMUNITY_OFF');
    })
    .catch(next);
});

// ── Reading ───────────────────────────────────────────────────────────

const queryOf = (req: Request) => req.query as unknown as FeedQuery;
const slugParams = { params: z.object({ slug: z.string().max(250) }) };
const slugOf = (req: Request) => savable(String(req.params.slug));

router.get(
  '/posts',
  communityReadLimiter,
  validate({ query: feedQuery }),
  wrap((req) => feedPage(queryOf(req)))
);
router.get(
  '/facets',
  communityReadLimiter,
  validate({ query: feedQuery }),
  wrap((req) => feedFacets(queryOf(req)))
);
router.get(
  '/summary',
  communityReadLimiter,
  wrap(() => feedSummary())
);
// For the website's RSS, Atom and JSON feeds: never any contact details
router.get(
  '/latest',
  communityReadLimiter,
  wrap(async () => ({ entries: await latestEntries() }))
);
// From a short list kept in Redis: an open page asks every 20 seconds
router.get(
  '/new',
  validate({ query: z.object({ since: z.coerce.number().int().min(0).catch(0) }) }),
  wrap((req) => newSince(Number(req.query.since)))
);
router.get(
  '/posts/:slug',
  communityReadLimiter,
  validate(slugParams),
  wrap((req) => postPage(slugOf(req)))
);
router.get(
  '/posts/:slug/similar',
  communityReadLimiter,
  validate(slugParams),
  wrap(async (req) => ({ posts: await similarPosts(slugOf(req)) }))
);

// ── What people do ────────────────────────────────────────────────────

const visitor = z.string().regex(VISITOR_CODE);
const idParams = { params: z.object({ id: z.string().uuid() }) };
const idOf = (req: Request) => String(req.params.id);
const shareCode = z.string().regex(/^[A-Za-z0-9]{10}$/);

router.post(
  '/live',
  validate({
    body: z.object({
      ids: z.array(z.string().uuid()).max(50),
      visitor: visitor.nullable().default(null),
    }),
  }),
  wrap((req) => livePosts(req.body.ids, req.body.visitor))
);
router.post(
  '/actions/:id/reaction',
  communityActionLimiter,
  validate({
    ...idParams,
    body: z.object({
      visitor,
      value: z.nativeEnum(CommunityReactionValue).nullable(),
      reason: z.nativeEnum(CommunityNotUsefulReason).nullable().default(null),
    }),
  }),
  wrap(async (req) => {
    const who = whoIs(req, req.body.visitor);
    await guard(req, 'reaction', who);
    return react(idOf(req), req.body, who);
  })
);
router.post(
  '/actions/:id/vote',
  communityActionLimiter,
  validate({
    ...idParams,
    body: z.object({ visitor, options: z.array(z.string().max(60)).min(1).max(10) }),
  }),
  wrap(async (req) => {
    const who = whoIs(req, req.body.visitor);
    await guard(req, 'vote', who);
    return vote(idOf(req), req.body, who);
  })
);
router.post(
  '/actions/:id/contact',
  communityContactLimiter,
  validate({ ...idParams, body: z.object({ visitor: visitor.nullable().default(null) }) }),
  wrap(async (req) => {
    const who = whoIs(req, req.body.visitor);
    await guard(req, 'contact', who);
    return showContact(idOf(req), who);
  })
);
router.post(
  '/actions/:id/share',
  communityActionLimiter,
  validate({
    ...idParams,
    body: z.object({ code: shareCode, channel: z.enum(SHARE_CHANNELS) }),
  }),
  wrap((req) => recordShare(idOf(req), req.body, whoIs(req)))
);
router.post(
  '/actions/:id/report',
  communityActionLimiter,
  validate({
    ...idParams,
    body: z
      .object({
        visitor,
        reason: z.nativeEnum(CommunityReportReason),
        details: typedText.pipe(z.string().max(1_000)).transform(savable).default(''),
        email: z.union([z.literal(''), z.string().trim().max(200).email()]).default(''),
      })
      .refine((r) => r.reason !== 'REMOVE_DETAILS' || r.email !== '', {
        message: 'Add your email address, so we can reply.',
        path: ['email'],
      })
      .refine((r) => r.reason !== 'REMOVE_DETAILS' || r.details !== '', {
        message: 'Say which details to remove.',
        path: ['details'],
      }),
  }),
  wrap(async (req) => {
    const who = whoIs(req, req.body.visitor);
    await guard(req, 'report', who);
    return report(idOf(req), req.body, who);
  })
);
router.post(
  '/opened',
  communityActionLimiter,
  validate({ body: z.object({ code: shareCode }) }),
  wrap((req) => recordOpen(req.body.code, whoIs(req)))
);
router.post(
  '/feedback',
  communityActionLimiter,
  validate({
    body: z.object({ rating: z.number().int().min(1).max(3), filtered: z.boolean() }),
  }),
  wrap((req) => saveFeedback(req.body, whoIs(req)))
);
// Sent as a page closes: nobody waits for the answer
router.post(
  '/events',
  validate({
    body: z.object({
      events: z.array(z.object({ id: z.string().uuid(), type: z.enum(EVENT_TYPES) })).max(40),
    }),
  }),
  wrap(async (req) => {
    await recordEvents(req.body.events, whoIs(req));
    return { received: true };
  })
);

export default router;
