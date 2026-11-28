import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { CareerContentStatus, Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { validate } from '../validators/validate';
import { audit } from '../middleware/audit';
import {
  careerContentCounts,
  careerContentInputSchema,
  careerContentListSchema,
  createCareerContent,
  deleteCareerContent,
  listCareerContent,
  loadCareerContentDrafts,
  ROLE_FAMILY_LABELS,
  setCareerContentStatus,
  updateCareerContent,
} from '../services/career-content.service';
import {
  getStageSettings,
  STAGE_FEATURE_SWITCHES,
  updateStageSettings,
} from '../services/stage-settings.service';

/**
 * The super admin's Career stage page (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2): the career content
 * (FP2 project briefs, FP4 interview questions) drafted, reviewed and
 * approved here, and the features' settings. Every change is audited.
 */

const router = Router();
router.use(protect, restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(trackAdminActivity);

const actor = (req: Request) => req.user!.id;
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);
const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ status: 'success', data });

const idParams = { params: z.object({ id: z.string().uuid() }) };

// ── Career content ────────────────────────────────────────────────────
router.get(
  '/content',
  requirePermission('career_stage.content.view'),
  validate({ query: careerContentListSchema }),
  wrap(async (req, res) => {
    const [rows, counts] = await Promise.all([
      listCareerContent(req.query as z.infer<typeof careerContentListSchema>),
      careerContentCounts(),
    ]);
    ok(res, { rows, counts, families: ROLE_FAMILY_LABELS });
  })
);
router.post(
  '/content',
  requirePermission('career_stage.content.edit'),
  validate({ body: careerContentInputSchema }),
  audit('CAREER_CONTENT_CREATE', 'CareerContent'),
  wrap(async (req, res) => ok(res, await createCareerContent(req.body, actor(req)), 201))
);
router.patch(
  '/content/:id',
  requirePermission('career_stage.content.edit'),
  validate({ ...idParams, body: careerContentInputSchema.partial() }),
  audit('CAREER_CONTENT_UPDATE', 'CareerContent'),
  wrap(async (req, res) =>
    ok(res, await updateCareerContent(String(req.params.id), req.body, actor(req)))
  )
);
router.post(
  '/content/status',
  requirePermission('career_stage.content.approve'),
  validate({
    body: z.object({
      ids: z.array(z.string().uuid()).min(1).max(500),
      status: z.nativeEnum(CareerContentStatus),
    }),
  }),
  audit('CAREER_CONTENT_STATUS', 'CareerContent'),
  wrap(async (req, res) =>
    ok(res, { changed: await setCareerContentStatus(req.body.ids, req.body.status, actor(req)) })
  )
);
router.delete(
  '/content/:id',
  requirePermission('career_stage.content.edit'),
  validate(idParams),
  audit('CAREER_CONTENT_DELETE', 'CareerContent'),
  wrap(async (req, res) => {
    await deleteCareerContent(String(req.params.id));
    ok(res, { deleted: true });
  })
);
router.post(
  '/content/load-drafts',
  requirePermission('career_stage.content.edit'),
  audit('CAREER_CONTENT_LOAD_DRAFTS', 'CareerContent'),
  wrap(async (req, res) => ok(res, await loadCareerContentDrafts(actor(req))))
);

// ── Settings ──────────────────────────────────────────────────────────
router.get(
  '/settings',
  requirePermission('career_stage.settings.view'),
  wrap(async (_req, res) => ok(res, await getStageSettings({ fresh: true })))
);
router.put(
  '/settings',
  requirePermission('career_stage.settings.edit'),
  validate({
    body: z
      .object({
        enabled: z
          .object(
            Object.fromEntries(STAGE_FEATURE_SWITCHES.map((k) => [k, z.boolean().optional()]))
          )
          .partial()
          .optional(),
        payMinJobs: z.number().int().min(10).max(200).optional(),
        cacheHours: z.number().int().min(1).max(72).optional(),
        walkInKm: z.number().int().min(5).max(100).optional(),
      })
      .strict(),
  }),
  audit('STAGE_SETTINGS_UPDATE', 'SystemConfig'),
  wrap(async (req, res) => ok(res, await updateStageSettings(req.body, actor(req))))
);

export default router;
