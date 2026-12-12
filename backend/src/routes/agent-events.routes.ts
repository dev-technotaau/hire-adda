import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { clusterOnly } from '../middleware/cluster-only';
import { isServerRender } from '../utils/server-render';
import { validate } from '../validators/validate';
import { agentEventsBatchSchema } from '../agent-traffic/ingest';
import * as ctrl from '../controllers/agent-traffic.controller';

/**
 * POST /api/v1/internal/agent-events (11 Dec 2026): the website's batches of
 * what AI agents asked of its agent features (frontend lib/agent/traffic.ts;
 * src/agent-traffic/ingest.ts). Only the website's own server: from inside
 * the cluster (clusterOnly; the gateway answers the public
 * /api/v1/internal/* with a 404) and with the BFF secret and its server mark
 * (isServerRender). Anyone else finds no such route. Mounted before the CSRF
 * check (app.ts), as server-to-server calls carry no token.
 */
const router = Router();
router.use(clusterOnly());

/** The website's server renders only: anything else finds no such route */
function websiteServerOnly(req: Request, _res: Response, next: NextFunction) {
  if (isServerRender(req)) next();
  else next('router');
}

router.post('/', websiteServerOnly, validate({ body: agentEventsBatchSchema }), ctrl.ingest);

export default router;
