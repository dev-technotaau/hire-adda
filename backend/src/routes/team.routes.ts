import { Router } from 'express';
import { Role } from '@prisma/client';
import { optionalAuth, protect } from '../middleware/auth';
import { restrictTo } from '../middleware/rbac';
import { planGate } from '../middleware/plan-gate';
import { teamActionLimiter, teamInvitationLimiter } from '../middleware/rate-limit';
import { validate } from '../validators/validate';
import {
  activityQuerySchema,
  blockBodySchema,
  idParamsSchema,
  invitationsQuerySchema,
  inviteBodySchema,
  legacyInviteBodySchema,
  membersQuerySchema,
  preferencesBodySchema,
  reasonBodySchema,
  tokenParamsSchema,
  transferBodySchema,
  updateSeatBodySchema,
  usageQuerySchema,
} from '../schemas/team.schema';
import { decideJoinRequestBodySchema } from '../schemas/company-integrity.schema';
import * as teamController from '../controllers/team.controller';
import { audit } from '../middleware/audit';

/**
 * /api/v1/employer/team: the company's team (services/team.service.ts)
 *
 * The invitation page (anyone holding the link; it was sent to them):
 *   GET  /invitations/:token                 what the invitation is
 *   POST /invitations/:token/decline         turn it down
 * The invitee, signed in:
 *   POST /invitations/:token/accept          take the seat
 *   GET  /my-invitations                     open invitations to my email
 *   POST /my-invitations/:id/accept|decline
 * Everyone working in the company:
 *   GET  /me                                 my company, role, permissions
 *   GET|PUT /me/preferences                  my notification settings (the owner's are the company's)
 *   GET  /catalog                            roles and permissions
 *   POST /leave                              leave the team (members)
 * By permission (checked by the service):
 *   GET  /            team.view              members (?former=true)
 *   GET  /activity    team.view              the team's history
 *   GET  /usage       team.manage|billing.view  credit use per member
 *   GET  /invites, POST /invites, /invites/:id/resend|revoke, PATCH /invites/:id   team.invite
 *   GET  /join-requests, POST /join-requests/:id/decision, GET|POST /blocks, DELETE /blocks/:id   team.invite
 *   PATCH /members/:id, /members/:id/suspend|reactivate, DELETE /members/:id   team.manage
 *   POST /transfer-ownership                 the owner
 */

const router = Router();

const seatsPlan = planGate({
  require: ['feature.multi_seat'],
  skipForRoles: ['SUPER_ADMIN', 'ADMIN'],
});

router.get(
  '/invitations/:token',
  optionalAuth,
  teamInvitationLimiter,
  validate({ params: tokenParamsSchema }),
  teamController.previewInvitation
);
router.post(
  '/invitations/:token/decline',
  optionalAuth,
  teamInvitationLimiter,
  validate({ params: tokenParamsSchema, body: reasonBodySchema }),
  audit('TEAM_INVITE_DECLINED', 'EmployerTeamMember', { failuresOnly: true, anonymous: true }),
  teamController.declineInvitation
);

router.use(protect);
router.use(restrictTo(Role.EMPLOYER));

router.post(
  '/invitations/:token/accept',
  teamInvitationLimiter,
  validate({ params: tokenParamsSchema }),
  audit('TEAM_INVITE_ACCEPTED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.acceptInvitation
);
// Pages opened from invitations sent before the invitation page
router.post(
  '/accept/:token',
  teamInvitationLimiter,
  validate({ params: tokenParamsSchema }),
  audit('TEAM_INVITE_ACCEPTED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.acceptInvitation
);

router.get('/me', teamController.myTeam);
router.get('/me/preferences', teamController.myPreferences);
router.put(
  '/me/preferences',
  teamActionLimiter,
  validate({ body: preferencesBodySchema }),
  audit('TEAM_PREFERENCES_UPDATE', 'EmployerTeamMember'),
  teamController.saveMyPreferences
);
router.get('/catalog', teamController.catalog);
router.get('/my-invitations', teamController.myInvitations);
router.post(
  '/my-invitations/:id/accept',
  teamInvitationLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_INVITE_ACCEPTED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.acceptMine
);
router.post(
  '/my-invitations/:id/decline',
  teamInvitationLimiter,
  validate({ params: idParamsSchema, body: reasonBodySchema }),
  audit('TEAM_INVITE_DECLINED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.declineMine
);
router.post(
  '/leave',
  teamActionLimiter,
  validate({ body: reasonBodySchema }),
  audit('TEAM_MEMBER_LEFT', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.leave
);

router.get('/', validate({ query: membersQuerySchema }), teamController.list);
router.get('/usage', validate({ query: usageQuerySchema }), teamController.usage);
router.get('/activity', validate({ query: activityQuerySchema }), teamController.activity);

router.get('/invites', validate({ query: invitationsQuerySchema }), teamController.invitations);
router.post(
  '/invites',
  teamActionLimiter,
  seatsPlan,
  validate({ body: inviteBodySchema }),
  audit('TEAM_INVITE_SENT', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.invite
);
router.post(
  '/invite',
  teamActionLimiter,
  seatsPlan,
  validate({ body: legacyInviteBodySchema }),
  audit('TEAM_INVITE_SENT', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.inviteOne
);
router.post(
  '/invites/:id/resend',
  teamActionLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_INVITE_RESENT', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.resend
);
router.post(
  '/invites/:id/revoke',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: reasonBodySchema }),
  audit('TEAM_INVITE_REVOKED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.revoke
);
router.patch(
  '/invites/:id',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: updateSeatBodySchema }),
  audit('TEAM_INVITE_UPDATED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.updateMember
);

router.get('/join-requests', teamController.joinRequests);
router.post(
  '/join-requests/:id/decision',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: decideJoinRequestBodySchema }),
  audit('COMPANY_JOIN_REQUEST_DECIDE', 'CompanyJoinRequest', { failuresOnly: true }),
  teamController.decideJoin
);
router.get('/blocks', teamController.blocks);
router.post(
  '/blocks',
  teamActionLimiter,
  validate({ body: blockBodySchema }),
  audit('TEAM_REQUESTER_BLOCKED', 'CompanyProfile', { failuresOnly: true }),
  teamController.block
);
router.delete(
  '/blocks/:id',
  teamActionLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_REQUESTER_UNBLOCKED', 'CompanyProfile', { failuresOnly: true }),
  teamController.unblock
);

router.patch(
  '/members/:id',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: updateSeatBodySchema }),
  audit('TEAM_ROLE_CHANGED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.updateMember
);
router.post(
  '/members/:id/suspend',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: reasonBodySchema }),
  audit('TEAM_MEMBER_SUSPENDED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.suspend
);
router.post(
  '/members/:id/reactivate',
  teamActionLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_MEMBER_REACTIVATED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.reactivate
);
router.delete(
  '/members/:id',
  teamActionLimiter,
  validate({ params: idParamsSchema, body: reasonBodySchema }),
  audit('TEAM_MEMBER_REMOVED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.remove
);

router.post(
  '/transfer-ownership',
  teamActionLimiter,
  validate({ body: transferBodySchema }),
  audit('TEAM_OWNERSHIP_TRANSFERRED', 'CompanyProfile', { failuresOnly: true }),
  teamController.transferOwnership
);

// Older clients
router.delete(
  '/:id',
  teamActionLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_MEMBER_REMOVED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.remove
);
router.patch(
  '/:id/role',
  teamActionLimiter,
  validate({ params: idParamsSchema }),
  audit('TEAM_ROLE_CHANGED', 'EmployerTeamMember', { failuresOnly: true }),
  teamController.changeRole
);

export default router;
