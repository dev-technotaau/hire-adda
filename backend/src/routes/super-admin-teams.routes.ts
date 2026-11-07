import { Router } from 'express';
import { Role } from '@prisma/client';
import { protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { requirePermission } from '../middleware/require-permission';
import { trackAdminActivity } from '../middleware/admin-activity';
import { validate } from '../validators/validate';
import {
  activityQuerySchema,
  blockParamsSchema,
  companyParamsSchema,
  listTeamsQuerySchema,
  memberParamsSchema,
  reasonBodySchema,
  removeBodySchema,
  transferBodySchema,
  updateMemberBodySchema,
} from '../schemas/super-admin-teams.schema';
import * as teamsController from '../controllers/super-admin-teams.controller';
import { audit } from '../middleware/audit';

/**
 * /api/v1/super-admin/teams: every employer team (services/super-admin-teams.service.ts)
 *
 *   GET    /                              teams.view      companies and their teams
 *   GET    /stats                         teams.view      platform-wide numbers
 *   GET    /:companyId                    teams.view      one team in full
 *   GET    /:companyId/activity           teams.view      its history, paged
 *   PATCH  /members/:memberId             teams.manage    role, permissions, title
 *   POST   /members/:memberId/suspend     teams.manage
 *   POST   /members/:memberId/reactivate  teams.manage
 *   POST   /invitations/:memberId/revoke  teams.manage    withdraw an open invitation
 *   DELETE /:companyId/blocks/:blockId    teams.manage    lift a company's block on a requester
 *   DELETE /members/:memberId             teams.revoke    take someone off a team (`keepOff`:
 *                                                         keep them off it, the default)
 *   DELETE /:companyId/platform-blocks/:blockId
 *                                         teams.revoke    let someone kept off be added again
 *   POST   /:companyId/transfer-ownership teams.transfer  move the company to a member
 *
 * Each change is audited by the service (SUPER_ADMIN_TEAM_*, with the
 * reason, the admin's IP and browser) and lands in the company's history.
 * Literal segments are declared before `/:companyId`.
 */

const router = Router();

router.use(protect);
router.use(restrictTo(Role.ADMIN, Role.SUPER_ADMIN));
router.use(trackAdminActivity);

router.get(
  '/',
  requirePermission('teams.view'),
  validate({ query: listTeamsQuerySchema }),
  teamsController.list
);
router.get('/stats', requirePermission('teams.view'), teamsController.stats);

router.patch(
  '/members/:memberId',
  requirePermission('teams.manage'),
  validate({ params: memberParamsSchema, body: updateMemberBodySchema }),
  audit('SUPER_ADMIN_TEAM_ROLE_CHANGED', 'EmployerTeamMember', { failuresOnly: true }),
  teamsController.updateMember
);
router.post(
  '/members/:memberId/suspend',
  requirePermission('teams.manage'),
  validate({ params: memberParamsSchema, body: reasonBodySchema }),
  audit('SUPER_ADMIN_TEAM_MEMBER_SUSPENDED', 'EmployerTeamMember', { failuresOnly: true }),
  teamsController.suspend
);
router.post(
  '/members/:memberId/reactivate',
  requirePermission('teams.manage'),
  validate({ params: memberParamsSchema, body: reasonBodySchema }),
  audit('SUPER_ADMIN_TEAM_MEMBER_REACTIVATED', 'EmployerTeamMember', { failuresOnly: true }),
  teamsController.reactivate
);
// Force-remove a member: compliance and abuse
router.delete(
  '/members/:memberId',
  requirePermission('teams.revoke'),
  validate({ params: memberParamsSchema, body: removeBodySchema }),
  audit('SUPER_ADMIN_TEAM_FORCE_REVOKE', 'EmployerTeamMember', { failuresOnly: true }),
  teamsController.forceRevoke
);
router.post(
  '/invitations/:memberId/revoke',
  requirePermission('teams.manage'),
  validate({ params: memberParamsSchema, body: reasonBodySchema }),
  audit('SUPER_ADMIN_TEAM_INVITE_REVOKED', 'EmployerTeamMember', { failuresOnly: true }),
  teamsController.revokeInvitation
);

router.get(
  '/:companyId',
  requirePermission('teams.view'),
  validate({ params: companyParamsSchema }),
  teamsController.detail
);
router.get(
  '/:companyId/activity',
  requirePermission('teams.view'),
  validate({ params: companyParamsSchema, query: activityQuerySchema }),
  teamsController.activity
);
router.post(
  '/:companyId/transfer-ownership',
  requirePermission('teams.transfer'),
  validate({ params: companyParamsSchema, body: transferBodySchema }),
  audit('SUPER_ADMIN_TEAM_OWNERSHIP_TRANSFERRED', 'CompanyProfile', { failuresOnly: true }),
  teamsController.transferOwnership
);
router.delete(
  '/:companyId/blocks/:blockId',
  requirePermission('teams.manage'),
  validate({ params: blockParamsSchema, body: reasonBodySchema }),
  audit('SUPER_ADMIN_TEAM_REQUESTER_UNBLOCKED', 'CompanyProfile', {
    failuresOnly: true,
    idParam: 'companyId',
  }),
  teamsController.unblock
);
router.delete(
  '/:companyId/platform-blocks/:blockId',
  requirePermission('teams.revoke'),
  validate({ params: blockParamsSchema, body: reasonBodySchema }),
  audit('SUPER_ADMIN_TEAM_PLATFORM_BLOCK_LIFTED', 'CompanyProfile', {
    failuresOnly: true,
    idParam: 'companyId',
  }),
  teamsController.liftPlatformBlock
);

export default router;
