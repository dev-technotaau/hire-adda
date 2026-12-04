import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireAnyPermission, requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { communityFileUpload } from '../middleware/community-file-upload';
import { communityPhotoUpload } from '../middleware/community-photo-upload';
import {
  communityEditorLimiter,
  communityExportLimiter,
  communityLinkLimiter,
  communityReadFileLimiter,
  communityUploadLimiter,
  isCommunityEditor,
} from '../middleware/rate-limit';
import { richText } from '../middleware/rich-text';
import { bodyAsSent } from '../middleware/xss-sanitize';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import { prisma } from '../config/prisma';
import { actorOf, assertMaySee, type Actor } from '../community/access';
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
  unpinPost,
} from '../community/actions';
import { refusalCodes } from '../community/audit';
import { bulkInput, labelList, planInput, planSchedule, runBulk } from '../community/bulk';
import { storageSummary } from '../community/clean-up';
import {
  CONTENT_LIMITS,
  contentSchema,
  isDay,
  RICH_TEXT_FIELDS,
  typedText,
} from '../community/content';
import {
  itemDetail,
  itemsQuery,
  listItems,
  saveItem,
  selectInput,
  selectItems,
  type ItemsQuery,
} from '../community/imports/batch-items';
import {
  addFile,
  addText,
  changePictures,
  picturesInput,
  previewQuery,
  previewSource,
  removeSource,
  saveSetup,
  setupInput,
  textInput,
  type PreviewQuery,
} from '../community/imports/batch-sources';
import {
  backToAdding,
  batchesQuery,
  batchView,
  cancelBatch,
  listBatches,
  nameInput,
  openAgain,
  planInput as batchPlanInput,
  planRun,
  renameBatch,
  startBatch,
  startInput,
  startReading,
  startRun,
  undoBatch,
} from '../community/imports/batches';
import { COLUMN_GROUPS, columnOf } from '../community/imports/columns';
import { failedRows, sampleFile, SAMPLES } from '../community/imports/downloads';
import { READABLE } from '../community/imports/read-document';
import { IMPORT_LIMITS } from '../community/imports/sources';
import { endOfIndiaDay, startOfIndiaDay } from '../community/india-time';
import {
  exportInput,
  exportInsights,
  insights,
  insightsPosts,
  periodQuery,
  postsQuery,
  splitBy,
  splitQuery,
  type Period,
} from '../community/insights';
import {
  exportPosts,
  listFilters,
  listOptions,
  listPosts,
  listQuery,
  matchingIds,
  MAX_SELECTED,
  staffRow,
  type ListQuery,
} from '../community/list';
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
} from '../community/posts';
import { previewLink } from '../community/link-preview';
import { previewPost, VIEW_COLUMNS } from '../community/public-view';
import {
  deletePublisher,
  listPublishers,
  publisherInput,
  savePublisher,
} from '../community/publishers';
import { removable, removalInput, removeDetails, unblock } from '../community/remove-details';
import {
  blockedList,
  handleInput,
  handleReport,
  listReports,
  reportQuery,
  type ReportQuery,
} from '../community/reports';
import { getSettings, settingsSchema } from '../community/settings';
import { editorSetup, settingsPage, updateSettings } from '../community/settings-admin';
import { shareImageFile, type ShareShape } from '../community/share-images';
import { shareKit } from '../community/share-kit';
import { MESSAGE_MAX, smartFill } from '../community/smart-fill';
import { postHistory, postVersion, savedState, staffPost } from '../community/staff-post';
import {
  finishUpload,
  mediaByIds,
  photoToEdit,
  startUpload,
  storePhoto,
} from '../community/uploads';

/**
 * The community feed in the panel (30 Nov 2026; docs/community-feed/PLAN.md
 * 6, 7.7).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every route checks a permission. What depends on the post itself (whose it
 * is, whether it's live) is checked again by the code that changes it, while
 * it's locked (community/access.ts). Every change is in the audit log: that
 * code writes the entry, and `audit()` here adds refused attempts, without a
 * post's words or anyone's details.
 */

const router = Router();

// These aren't in the general limit (middleware/rate-limit.ts), so they're
// counted before anything else runs. Nor are they staff activity: the editor
// sends them while someone types, and saving the post is what's recorded.
router.use((req, res, next) =>
  isCommunityEditor(req) ? communityEditorLimiter(req, res, next) : next()
);
router.use(protect, restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use((req, res, next) =>
  isCommunityEditor(req) ? next() : trackAdminActivity(req, res, next)
);

const wrap =
  (fn: (req: Request, res: Response, actor: Actor) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    actorOf(req)
      .then((actor) => fn(req, res, actor))
      .catch((err: unknown) => {
        // What the audit log says of it (middleware/audit.ts)
        res.locals.auditReason = refusalCodes(err);
        next(err);
      });
const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ status: 'success', data });
const idOf = (req: Request) => String(req.params.id);

const idParams = { params: z.object({ id: z.string().uuid() }) };

/**
 * For every `audit()` here. Never in the audit log: a post's words, anyone's
 * details, searches, and what staff typed about them.
 */
const PRIVATE = {
  failuresOnly: true,
  redact: [
    ...['content', 'add', 'remove', 'publisher', 'name', 'line', 'forAll', 'url'],
    ...['overrideReason', 'reason', 'details', 'words', 'filters', 'q'],
  ],
};

/** The editor's fields keep their formatting; every other field stays plain text */
const rich = richText(
  'post',
  RICH_TEXT_FIELDS.map((field) => `content.${field}`)
);

const writes = requireAnyPermission('community.posts.create', 'community.posts.edit');
/** Bulk Post's posts are written in the same form */
const writesOrBulk = requireAnyPermission(
  'community.posts.create',
  'community.posts.edit',
  'community.bulk'
);
const bulk = requirePermission('community.bulk');

/** Text as it was pasted: cleaning it would take "<priya@abc.com>" out */
const asPasted = (req: Request, _res: Response, next: NextFunction) => {
  req.body = bodyAsSent(req) ?? req.body;
  next();
};
const messageInput = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Paste a message first')
    .max(
      MESSAGE_MAX,
      `Paste one requirement at a time (up to ${MESSAGE_MAX.toLocaleString('en-IN')} characters)`
    ),
});

const version = z.number().int().min(1);
const save = z.object({
  content: contentSchema,
  version,
  pendingAt: z.string().datetime().nullable().optional(),
});
const overrideReason = typedText.pipe(z.string().max(500)).optional();
const send = z.object({
  content: contentSchema.optional(),
  version: version.optional(),
  overrideReason,
});

/** After an action, the post as its list shows it */
const row = async (res: Response, id: string, actor: Actor, more: object = {}) =>
  ok(res, { post: await staffRow(id, actor), ...more });

// ── Lists ─────────────────────────────────────────────────────────────

// Someone who only writes posts sees just their own drafts (list.ts, `mayList`)
const lists = requireAnyPermission('community.posts.view', 'community.posts.create');
router.get(
  '/posts',
  lists,
  validate({ query: listQuery }),
  wrap(async (req, res, actor) =>
    ok(res, await listPosts(req.query as unknown as ListQuery, actor))
  )
);
router.get(
  '/posts/ids',
  lists,
  validate({ query: listFilters }),
  wrap(async (req, res, actor) =>
    ok(res, await matchingIds(req.query as unknown as z.infer<typeof listFilters>, actor))
  )
);
router.get(
  '/posts/options',
  lists,
  validate({ query: listFilters.pick({ status: true }) }),
  wrap(async (req, res, actor) =>
    ok(res, await listOptions((req.query as unknown as ListQuery).status, actor))
  )
);
router.post(
  '/posts/export',
  requirePermission('community.posts.export'),
  communityExportLimiter,
  validate({
    body: z.object({
      filters: listFilters,
      ids: z.array(z.string().uuid()).min(1).max(MAX_SELECTED).nullable().default(null),
      contacts: z.boolean().default(false),
    }),
  }),
  audit('COMMUNITY_POSTS_EXPORTED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const { csv, rows } = await exportPosts(req.body, actor);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="community-posts-${day}.csv"`);
    res.setHeader('X-Row-Count', String(rows));
    res.send(csv);
  })
);
router.get(
  '/schedule',
  requirePermission('community.posts.view'),
  validate({
    query: z
      .object({ from: z.string().refine(isDay), to: z.string().refine(isDay) })
      .refine((q) => q.from <= q.to, { message: 'The last day is before the first' }),
  }),
  wrap(async (req, res) => {
    const { from, to } = req.query as unknown as { from: string; to: string };
    // The calendar's month, with the days around it
    const posts = await prisma.communityPost.findMany({
      where: {
        status: 'SCHEDULED',
        scheduledAt: { gte: startOfIndiaDay(from), lte: endOfIndiaDay(to) },
      },
      select: {
        id: true,
        number: true,
        type: true,
        headline: true,
        publisherName: true,
        scheduledAt: true,
        scheduleProblem: true,
        scheduleNote: true,
      },
      orderBy: [{ scheduledAt: 'asc' }, { number: 'asc' }],
      take: MAX_SELECTED + 1,
    });
    ok(res, { posts: posts.slice(0, MAX_SELECTED), more: posts.length > MAX_SELECTED });
  })
);
router.post(
  '/schedule/plan',
  requirePermission('community.posts.publish'),
  validate({ body: planInput }),
  wrap(async (req, res, actor) => ok(res, { times: await planSchedule(req.body, actor) }))
);

// ── Writing ───────────────────────────────────────────────────────────

router.get(
  '/editor',
  requireAnyPermission(
    'community.posts.view',
    'community.posts.create',
    'community.posts.edit',
    'community.bulk'
  ),
  wrap(async (_req, res) => {
    const [setup, publishers] = await Promise.all([editorSetup(), listPublishers()]);
    ok(res, { setup, publishers });
  })
);
router.post(
  '/posts',
  requirePermission('community.posts.create'),
  rich,
  validate({ body: z.object({ id: z.string().uuid(), content: contentSchema }) }),
  audit('COMMUNITY_POST_CREATED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, savedState(await createPost(req.body, actor)), 201))
);
router.post(
  '/posts/preview',
  writesOrBulk,
  rich,
  validate({
    body: z.object({
      content: contentSchema,
      postId: z.string().uuid().nullable().default(null),
    }),
  }),
  wrap(async (req, res, actor) => {
    const facts = req.body.postId
      ? await prisma.communityPost.findUnique({
          where: { id: req.body.postId },
          select: { ...VIEW_COLUMNS, createdById: true },
        })
      : null;
    if (facts) assertMaySee(actor, facts);
    ok(res, await previewPost(req.body.content, await getSettings(), facts));
  })
);
router.post(
  '/posts/check',
  writesOrBulk,
  rich,
  validate({
    body: z.object({
      content: contentSchema,
      postId: z.string().uuid().nullable().default(null),
      /** When it's due to go out; left out, now */
      at: z.coerce.date().nullable().default(null),
    }),
  }),
  wrap(async (req, res) =>
    ok(res, await checkForEditor(req.body.content, { postId: req.body.postId, at: req.body.at }))
  )
);
router.post(
  '/posts/bulk',
  requireAnyPermission(
    'community.posts.publish',
    'community.posts.delete',
    'community.posts.edit',
    'community.posts.create'
  ),
  validate({ body: bulkInput }),
  audit('COMMUNITY_POSTS_BULK', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, { results: await runBulk(req.body, actor) }))
);
router.get(
  '/posts/:id',
  // Someone who only writes posts can open their own, to carry on with one
  requireAnyPermission('community.posts.view', 'community.posts.create', 'community.posts.edit'),
  validate(idParams),
  wrap(async (req, res, actor) => ok(res, await staffPost(idOf(req), actor)))
);
router.put(
  '/posts/:id/autosave',
  writes,
  rich,
  validate({ ...idParams, body: save }),
  wrap(async (req, res, actor) =>
    ok(res, savedState(await autosavePost(idOf(req), req.body, actor)))
  )
);
router.put(
  '/posts/:id/draft',
  writes,
  rich,
  validate({ ...idParams, body: save }),
  audit('COMMUNITY_POST_SAVED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, savedState(await saveDraft(idOf(req), req.body, actor))))
);
router.put(
  '/posts/:id',
  writes,
  rich,
  validate({ ...idParams, body: save.extend({ overrideReason }) }),
  audit('COMMUNITY_POST_UPDATED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, savedState(await updatePost(idOf(req), req.body, actor))))
);
router.delete(
  '/posts/:id/edits',
  writes,
  validate(idParams),
  audit('COMMUNITY_POST_EDITS_DISCARDED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    await discardPending(idOf(req), actor);
    ok(res, await staffPost(idOf(req), actor));
  })
);
router.post(
  '/posts/:id/copy',
  requirePermission('community.posts.create'),
  validate({ ...idParams, body: z.object({ newId: z.string().uuid() }) }),
  audit('COMMUNITY_POST_COPIED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) =>
    ok(res, savedState(await copyPost(idOf(req), req.body.newId, actor)), 201)
  )
);

// ── Publishing and scheduling ─────────────────────────────────────────

router.post(
  '/posts/:id/publish',
  requirePermission('community.posts.publish'),
  rich,
  validate({ ...idParams, body: send }),
  audit('COMMUNITY_POST_PUBLISHED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const { post, pinFull } = await publishPost(idOf(req), actor, req.body);
    await row(res, post.id, actor, { state: savedState(post), pinFull });
  })
);
router.post(
  '/posts/:id/schedule',
  requirePermission('community.posts.publish'),
  rich,
  validate({ ...idParams, body: send.extend({ at: z.coerce.date() }) }),
  audit('COMMUNITY_POST_SCHEDULED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const post = await schedulePost(idOf(req), actor, req.body);
    await row(res, post.id, actor, { state: savedState(post) });
  })
);
router.post(
  '/posts/:id/reschedule',
  requirePermission('community.posts.publish'),
  validate({ ...idParams, body: z.object({ at: z.coerce.date() }) }),
  audit('COMMUNITY_POST_RESCHEDULED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const post = await reschedulePost(idOf(req), req.body.at, actor);
    await row(res, post.id, actor, { state: savedState(post) });
  })
);
router.post(
  '/posts/:id/unschedule',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_UNSCHEDULED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const post = await unschedulePost(idOf(req), actor);
    await row(res, post.id, actor, { state: savedState(post) });
  })
);

// ── Archive, Trash, closing and pinning ───────────────────────────────

router.post(
  '/posts/:id/archive',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_ARCHIVED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await archivePost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/unarchive',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_UNARCHIVED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await unarchivePost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/close',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_CLOSED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await closePost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/reopen',
  requirePermission('community.posts.publish'),
  validate({ ...idParams, body: z.object({ endsOn: z.string().nullable().default(null) }) }),
  audit('COMMUNITY_POST_REOPENED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) =>
    row(res, (await reopenPost(idOf(req), req.body.endsOn, actor)).id, actor)
  )
);
router.post(
  '/posts/:id/pin',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_PINNED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await pinPost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/unpin',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_UNPINNED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await unpinPost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/top',
  requirePermission('community.posts.publish'),
  validate(idParams),
  audit('COMMUNITY_POST_MOVED_TO_TOP', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await moveToTop(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/trash',
  requirePermission('community.posts.delete'),
  validate(idParams),
  audit('COMMUNITY_POST_TRASHED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await trashPost(idOf(req), actor)).id, actor))
);
router.post(
  '/posts/:id/restore',
  requirePermission('community.posts.delete'),
  validate(idParams),
  audit('COMMUNITY_POST_RESTORED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => row(res, (await restorePost(idOf(req), actor)).id, actor))
);
router.delete(
  '/posts/:id',
  requirePermission('community.posts.delete'),
  validate(idParams),
  audit('COMMUNITY_POST_DELETED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    await deletePost(idOf(req), actor);
    ok(res, { deleted: true });
  })
);

// ── The publisher, labels and poll ────────────────────────────────────

router.post(
  '/posts/:id/publisher',
  writes,
  validate({ ...idParams, body: z.object({ publisher: publisherInput.nullable() }) }),
  audit('COMMUNITY_POST_PUBLISHER_CHANGED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) =>
    row(res, (await changePublisher(idOf(req), req.body.publisher, actor)).id, actor)
  )
);
router.post(
  '/posts/:id/labels',
  writes,
  validate({ ...idParams, body: z.object({ add: labelList, remove: labelList }) }),
  audit('COMMUNITY_POST_LABELS_CHANGED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) =>
    row(res, (await changeLabels(idOf(req), req.body, actor)).id, actor)
  )
);
router.post(
  '/posts/:id/poll',
  writes,
  validate({ ...idParams, body: z.object({ ended: z.boolean() }) }),
  audit('COMMUNITY_POLL_ENDED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) =>
    row(res, (await setPollEnded(idOf(req), req.body.ended, actor)).id, actor)
  )
);

// ── History ───────────────────────────────────────────────────────────

const versionParams = {
  params: z.object({ id: z.string().uuid(), number: z.coerce.number().int().min(1) }),
};
// Its pictures are made the first time it's asked for
router.get(
  '/posts/:id/share-kit',
  requirePermission('community.posts.view'),
  validate(idParams),
  wrap(async (req, res) => ok(res, await shareKit(idOf(req))))
);
// From here, not from storage: browsers only download files from the same site
router.get(
  '/posts/:id/share-pictures/:shape',
  requirePermission('community.posts.view'),
  validate({ params: idParams.params.extend({ shape: z.enum(['wide', 'square']) }) }),
  wrap(async (req, res) => {
    const { file, name } = await shareImageFile(idOf(req), req.params.shape as ShareShape);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    if (file.contentLength) res.setHeader('Content-Length', String(file.contentLength));
    file.body.on('error', () => res.destroy());
    file.body.pipe(res);
  })
);
router.get(
  '/posts/:id/history',
  requirePermission('community.posts.view'),
  validate(idParams),
  wrap(async (req, res) => ok(res, await postHistory(idOf(req))))
);
router.get(
  '/posts/:id/versions/:number',
  requirePermission('community.posts.view'),
  validate(versionParams),
  wrap(async (req, res) => ok(res, await postVersion(idOf(req), Number(req.params.number))))
);
router.post(
  '/posts/:id/versions/:number/restore',
  requirePermission('community.posts.edit'),
  validate({ ...versionParams, body: z.object({ version }) }),
  audit('COMMUNITY_POST_VERSION_RESTORED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    await restoreVersion(idOf(req), Number(req.params.number), req.body, actor);
    ok(res, await staffPost(idOf(req), actor));
  })
);

// ── Reports and removing details ──────────────────────────────────────

router.get(
  '/reports',
  requirePermission('community.reports.view'),
  validate({ query: reportQuery }),
  wrap(async (req, res, actor) =>
    ok(res, await listReports(req.query as unknown as ReportQuery, actor))
  )
);
router.post(
  '/reports/:id/handle',
  requirePermission('community.reports.resolve'),
  validate({ ...idParams, body: handleInput }),
  audit('COMMUNITY_REPORT_HANDLED', 'CommunityReport', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await handleReport(idOf(req), req.body, actor)))
);
// What's in a post that can be removed. Needs permission to edit it too.
router.get(
  '/posts/:id/removal',
  requirePermission('community.reports.resolve'),
  validate(idParams),
  wrap(async (req, res, actor) => ok(res, await removable(idOf(req), actor)))
);
router.post(
  '/posts/:id/removal',
  requirePermission('community.reports.resolve'),
  validate({ ...idParams, body: removalInput }),
  audit('COMMUNITY_DETAILS_REMOVED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await removeDetails(idOf(req), req.body, actor)))
);
router.get(
  '/blocked',
  requirePermission('community.reports.view'),
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).max(100_000).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }),
  }),
  wrap(async (req, res, actor) => {
    const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
    ok(res, await blockedList(Number(page), Number(pageSize), actor));
  })
);
router.post(
  '/blocked/:id/unblock',
  requirePermission('community.reports.resolve'),
  validate({
    ...idParams,
    body: z.object({ reason: typedText.pipe(z.string().min(3).max(500)) }),
  }),
  audit('COMMUNITY_CONTACT_UNBLOCKED', 'CommunityBlockedContact', PRIVATE),
  wrap(async (req, res, actor) => {
    await unblock(idOf(req), req.body.reason, actor);
    ok(res, { unblocked: true });
  })
);

// ── Uploads and link previews ─────────────────────────────────────────

router.get(
  '/media',
  requireAnyPermission(
    'community.posts.view',
    'community.posts.create',
    'community.posts.edit',
    'community.bulk'
  ),
  validate({
    query: z.object({
      ids: z
        .string()
        .max(5_000)
        .transform((v) => [...new Set(v.split(',').filter(Boolean))])
        .pipe(z.array(z.string().uuid()).min(1).max(100)),
    }),
  }),
  wrap(async (req, res) =>
    ok(res, { media: await mediaByIds((req.query as unknown as { ids: string[] }).ids) })
  )
);
// `community.settings.edit` is for the default publisher's logo
router.post(
  '/media/photo',
  requireAnyPermission(
    'community.posts.create',
    'community.posts.edit',
    'community.bulk',
    'community.settings.edit'
  ),
  communityUploadLimiter,
  communityPhotoUpload,
  audit('COMMUNITY_MEDIA_UPLOADED', 'CommunityMedia', PRIVATE),
  wrap(async (req, res, actor) => {
    const use = (req.body as { as?: unknown } | undefined)?.as === 'PICTURE';
    ok(res, await storePhoto(req.file, use ? 'PICTURE' : 'IMAGE', actor), 201);
  })
);
router.post(
  '/media/uploads',
  writesOrBulk,
  communityUploadLimiter,
  validate({
    body: z.object({
      kind: z.enum(['VIDEO', 'AUDIO', 'FILE']),
      fileName: typedText.pipe(z.string().min(1).max(300)),
      size: z.number().int().min(0),
    }),
  }),
  wrap(async (req, res, actor) => ok(res, await startUpload(req.body, actor), 201))
);
const measure = z.number().nullable().optional().catch(null);
router.post(
  '/media/:id/complete',
  writesOrBulk,
  validate({
    ...idParams,
    body: z.object({ width: measure, height: measure, durationMs: measure }),
  }),
  audit('COMMUNITY_MEDIA_UPLOADED', 'CommunityMedia', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await finishUpload(idOf(req), req.body, actor)))
);
router.get(
  '/media/:id/file',
  writesOrBulk,
  validate(idParams),
  wrap(async (req, res) => {
    const file = await photoToEdit(idOf(req));
    res.setHeader('Content-Type', file.contentType ?? 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (file.contentLength) res.setHeader('Content-Length', String(file.contentLength));
    file.body.on('error', () => res.destroy());
    file.body.pipe(res);
  })
);
router.post(
  '/smart-fill',
  writesOrBulk,
  asPasted,
  validate({ body: messageInput }),
  wrap(async (req, res) => ok(res, { content: await smartFill(req.body.text) }))
);
router.post(
  '/link-preview',
  writesOrBulk,
  communityLinkLimiter,
  validate({ body: z.object({ url: z.string().min(1).max(CONTENT_LIMITS.url) }) }),
  audit('COMMUNITY_LINK_PREVIEWED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await previewLink(req.body.url, actor)))
);

// ── Bulk Post ─────────────────────────────────────────────────────────
// Setting a batch up posts nothing, so only what happens to its posts is
// audited. Its text and details are never in the audit log.

const sourceParams = {
  params: z.object({ id: z.string().uuid(), sourceId: z.string().uuid() }),
};
const itemParams = { params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }) };
const download = (res: Response, file: Buffer, type: string, name: string) => {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(file);
};

router.get(
  '/batches',
  bulk,
  validate({ query: batchesQuery }),
  wrap(async (req, res) =>
    ok(res, await listBatches(req.query as unknown as z.infer<typeof batchesQuery>))
  )
);
// What the page needs besides the batch itself
router.get(
  '/batches/setup',
  bulk,
  wrap(async (_req, res) =>
    ok(res, {
      files: READABLE,
      limits: { ...IMPORT_LIMITS, message: MESSAGE_MAX },
      columns: COLUMN_GROUPS.map(({ name, columns }) => ({
        name,
        columns: columns.map((key) => ({
          key,
          name: columnOf(key).name,
          // Several of the sheet's columns can be matched to it
          many: Boolean(columnOf(key).joins),
        })),
      })),
      samples: Object.entries(SAMPLES).map(([type, { name }]) => ({ type, name })),
    })
  )
);
router.get(
  '/batches/samples/:type',
  bulk,
  wrap(async (req, res) => {
    const { file, type, name } = await sampleFile(String(req.params.type));
    download(res, file, type, name);
  })
);
router.post(
  '/batches',
  bulk,
  wrap(async (_req, res, actor) => ok(res, await startBatch(actor), 201))
);
router.get(
  '/batches/:id',
  bulk,
  validate(idParams),
  wrap(async (req, res) => ok(res, await batchView(idOf(req))))
);

/** After a change, the batch as its page shows it */
const batch = async (req: Request, res: Response) => ok(res, await batchView(idOf(req)));

router.patch(
  '/batches/:id',
  bulk,
  validate({ ...idParams, body: nameInput }),
  wrap(async (req, res) => {
    await renameBatch(idOf(req), req.body.name);
    await batch(req, res);
  })
);

// Adding to it
router.post(
  '/batches/:id/files',
  bulk,
  communityReadFileLimiter,
  validate(idParams),
  communityFileUpload,
  wrap(async (req, res) => {
    await addFile(idOf(req), req.file);
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/text',
  bulk,
  communityReadFileLimiter,
  asPasted,
  validate({ ...idParams, body: textInput }),
  wrap(async (req, res) => {
    await addText(idOf(req), req.body);
    await batch(req, res);
  })
);
router.patch(
  '/batches/:id/pictures',
  bulk,
  validate({ ...idParams, body: picturesInput }),
  wrap(async (req, res, actor) => {
    await changePictures(idOf(req), req.body, actor);
    await batch(req, res);
  })
);
router.get(
  '/batches/:id/sources/:sourceId',
  bulk,
  validate({ ...sourceParams, query: previewQuery }),
  wrap(async (req, res) =>
    ok(
      res,
      await previewSource(
        idOf(req),
        String(req.params.sourceId),
        req.query as unknown as PreviewQuery
      )
    )
  )
);
router.put(
  '/batches/:id/sources/:sourceId/setup',
  bulk,
  validate({ ...sourceParams, body: setupInput, query: previewQuery }),
  wrap(async (req, res) =>
    ok(
      res,
      await saveSetup(
        idOf(req),
        String(req.params.sourceId),
        req.body.setup,
        req.query as unknown as PreviewQuery
      )
    )
  )
);
router.delete(
  '/batches/:id/sources/:sourceId',
  bulk,
  validate(sourceParams),
  wrap(async (req, res) => {
    await removeSource(idOf(req), String(req.params.sourceId));
    await batch(req, res);
  })
);

// Checking its posts
router.post(
  '/batches/:id/read',
  bulk,
  validate(idParams),
  wrap(async (req, res) => {
    await startReading(idOf(req));
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/back',
  bulk,
  validate(idParams),
  wrap(async (req, res) => {
    await backToAdding(idOf(req));
    await batch(req, res);
  })
);
router.get(
  '/batches/:id/items',
  bulk,
  validate({ ...idParams, query: itemsQuery }),
  wrap(async (req, res) => ok(res, await listItems(idOf(req), req.query as unknown as ItemsQuery)))
);
router.post(
  '/batches/:id/items/select',
  bulk,
  validate({ ...idParams, body: selectInput }),
  wrap(async (req, res) => ok(res, await selectItems(idOf(req), req.body)))
);
router.get(
  '/batches/:id/items/:itemId',
  bulk,
  validate(itemParams),
  wrap(async (req, res) => ok(res, await itemDetail(idOf(req), String(req.params.itemId))))
);
router.put(
  '/batches/:id/items/:itemId',
  bulk,
  rich,
  validate({
    ...itemParams,
    body: z.object({ content: contentSchema, updatedAt: z.string().datetime() }),
  }),
  wrap(async (req, res) => ok(res, await saveItem(idOf(req), String(req.params.itemId), req.body)))
);

// Posting them
router.post(
  '/batches/:id/plan',
  bulk,
  validate({ ...idParams, body: batchPlanInput }),
  wrap(async (req, res, actor) => ok(res, await planRun(idOf(req), req.body.action, actor)))
);
router.post(
  '/batches/:id/run',
  bulk,
  validate({ ...idParams, body: startInput }),
  audit('COMMUNITY_BATCH_STARTED', 'CommunityImport', PRIVATE),
  wrap(async (req, res, actor) => {
    await startRun(idOf(req), req.body, actor);
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/cancel',
  bulk,
  validate(idParams),
  audit('COMMUNITY_BATCH_CANCELLED', 'CommunityImport', PRIVATE),
  wrap(async (req, res, actor) => {
    await cancelBatch(idOf(req), actor);
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/again',
  bulk,
  validate(idParams),
  wrap(async (req, res) => {
    await openAgain(idOf(req));
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/undo',
  bulk,
  requirePermission('community.posts.delete'),
  validate(idParams),
  audit('COMMUNITY_BATCH_UNDONE', 'CommunityImport', PRIVATE),
  wrap(async (req, res, actor) => {
    await undoBatch(idOf(req), actor);
    await batch(req, res);
  })
);
router.post(
  '/batches/:id/failed-rows',
  bulk,
  communityExportLimiter,
  validate(idParams),
  audit('COMMUNITY_BATCH_FAILED_ROWS_DOWNLOADED', 'CommunityImport', PRIVATE),
  wrap(async (req, res, actor) => {
    const { file } = await failedRows(idOf(req), actor);
    download(res, file, SAMPLES.xlsx.type, 'bulk-post-rows-to-fix.xlsx');
  })
);

// ── Saved publishers ──────────────────────────────────────────────────

router.get(
  '/publishers',
  requireAnyPermission(
    'community.publishers.manage',
    'community.settings.view',
    'community.posts.create',
    'community.posts.edit',
    'community.bulk'
  ),
  wrap(async (_req, res) => ok(res, { publishers: await listPublishers() }))
);
router.post(
  '/publishers',
  requirePermission('community.publishers.manage'),
  validate({ body: publisherInput }),
  audit('COMMUNITY_PUBLISHER_SAVED', 'CommunityPublisher', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await savePublisher(req.body, actor), 201))
);
router.put(
  '/publishers/:id',
  requirePermission('community.publishers.manage'),
  validate({ ...idParams, body: publisherInput }),
  audit('COMMUNITY_PUBLISHER_SAVED', 'CommunityPublisher', PRIVATE),
  wrap(async (req, res, actor) => ok(res, await savePublisher(req.body, actor, idOf(req))))
);
router.delete(
  '/publishers/:id',
  requirePermission('community.publishers.manage'),
  validate(idParams),
  audit('COMMUNITY_PUBLISHER_DELETED', 'CommunityPublisher', PRIVATE),
  wrap(async (req, res, actor) => {
    await deletePublisher(idOf(req), actor);
    ok(res, { deleted: true });
  })
);

// ── Insights ──────────────────────────────────────────────────────────

const insightsOnly = requirePermission('community.insights.view');

router.get(
  '/insights',
  insightsOnly,
  validate({ query: periodQuery }),
  wrap(async (req, res) => {
    const { from, to } = req.query as unknown as Period;
    ok(res, await insights({ from, to }));
  })
);
router.get(
  '/insights/posts',
  insightsOnly,
  validate({ query: postsQuery }),
  wrap(async (req, res) =>
    ok(res, await insightsPosts(req.query as unknown as z.infer<typeof postsQuery>))
  )
);
router.get(
  '/insights/split',
  insightsOnly,
  validate({ query: splitQuery }),
  wrap(async (req, res) => {
    const { by, from, to } = req.query as unknown as z.infer<typeof splitQuery>;
    ok(res, await splitBy({ from, to }, by));
  })
);
router.post(
  '/insights/export',
  insightsOnly,
  communityExportLimiter,
  validate({ body: exportInput }),
  audit('COMMUNITY_INSIGHTS_EXPORTED', 'CommunityPost', PRIVATE),
  wrap(async (req, res, actor) => {
    const { what, from, to } = req.body as z.infer<typeof exportInput>;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="community-${what}-${from}-to-${to}.csv"`
    );
    res.send(await exportInsights({ what, from, to }, actor));
  })
);

// ── Settings ──────────────────────────────────────────────────────────

router.get(
  '/settings',
  requirePermission('community.settings.view'),
  wrap(async (_req, res) => ok(res, await settingsPage()))
);
router.put(
  '/settings',
  requirePermission('community.settings.edit'),
  validate({
    body: z.object({
      settings: settingsSchema,
      /** When the page loaded them: a save made from older ones is refused */
      lastSeen: z.string().nullable(),
    }),
  }),
  audit('COMMUNITY_SETTINGS_UPDATED', 'SystemConfig', PRIVATE),
  wrap(async (req, res, actor) =>
    ok(res, await updateSettings(req.body.settings, req.body.lastSeen, actor))
  )
);
router.get(
  '/storage',
  requireAnyPermission('community.settings.view', 'community.insights.view'),
  wrap(async (_req, res) => ok(res, await storageSummary()))
);

export default router;
