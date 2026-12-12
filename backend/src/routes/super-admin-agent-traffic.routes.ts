import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requireMfaEnabled } from '../middleware/require-mfa';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { cache } from '../middleware/cache';
import { validate } from '../validators/validate';
import * as ctrl from '../controllers/agent-traffic.controller';
import { agentTrafficQuerySchema } from '../agent-traffic/report';

/**
 * /api/v1/super-admin/ai-agents (11 Dec 2026): what AI agents ask of the
 * website's agent features. That covers search (/.well-known/search and the
 * MCP search tool), pages as Markdown (Accept, .md addresses, the MCP
 * read_page tool), the MCP server's calls and the discovery files. Covered
 * by period, against the period before: agents, outcomes, fallbacks and their
 * reasons, token savings, latency, the questions asked, a live view and the
 * events themselves (src/agent-traffic/report.ts).
 *
 * Admins and super admins with MFA and `analytics.agents` (roles holding
 * `analytics` have it). The reports are the same for every viewer, so they
 * are cached a minute; the live view and the events are not. Reading the
 * events list or exporting it is in the audit trail (audit/reads.ts): a
 * question can say something about someone.
 */
const router = Router();
router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(requireMfaEnabled);
router.use(trackAdminActivity);
router.use(requirePermission('analytics.agents'));

const reading = [validate({ query: agentTrafficQuerySchema }), cache({ ttl: 60 })];
const fresh = [validate({ query: agentTrafficQuerySchema })];

router.get('/overview', ...reading, ctrl.overview);
router.get('/search', ...reading, ctrl.search);
router.get('/markdown', ...reading, ctrl.markdown);
router.get('/mcp', ...reading, ctrl.mcp);
router.get('/discovery', ...reading, ctrl.discovery);
router.get('/agents', ...reading, ctrl.agents);
router.get('/live', ...fresh, ctrl.live);
router.get('/events', ...fresh, ctrl.events);
router.get('/events/export', ...fresh, ctrl.exportEvents);

export default router;
