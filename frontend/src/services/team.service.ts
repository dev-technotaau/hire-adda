import api from '@/lib/api';
import type {
  IncomingTeamJoinRequest,
  InvitationPreview,
  InvitationState,
  InviteInput,
  InviteResult,
  JoinDecisionInput,
  MyInvitation,
  MyTeam,
  TeamActivityPage,
  TeamCatalog,
  TeamInvitationsResponse,
  TeamMembersResponse,
  TeamRequesterBlock,
  TeamUsage,
} from '@/types/team';
import type { AssignableTeamRole, TeamPermission, TeamRole } from '@/constants/team-permissions';

/**
 * /api/v1/employer/team: the company's team (backend team.routes.ts).
 * Who may do what is decided by the server; the pages use GET /me to show
 * only what the person can use.
 */

export type { TeamRole };
export type TeamMemberStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'DECLINED'
  | 'REVOKED'
  | 'EXPIRED';

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

const enc = encodeURIComponent;

export const teamService = {
  // ── My place ──
  async me(): Promise<MyTeam> {
    const { data } = await api.get<BackendEnvelope<MyTeam>>('/employer/team/me');
    return data.data;
  },

  async catalog(): Promise<TeamCatalog> {
    const { data } = await api.get<BackendEnvelope<TeamCatalog>>('/employer/team/catalog');
    return data.data;
  },

  async myPreferences(): Promise<{ notificationPreferences: Record<string, unknown> }> {
    const { data } = await api.get<
      BackendEnvelope<{ notificationPreferences: Record<string, unknown> }>
    >('/employer/team/me/preferences');
    return data.data;
  },

  async saveMyPreferences(
    notificationPreferences: Record<string, unknown>,
  ): Promise<{ notificationPreferences: Record<string, unknown> }> {
    const { data } = await api.put<
      BackendEnvelope<{ notificationPreferences: Record<string, unknown> }>
    >('/employer/team/me/preferences', { notificationPreferences });
    return data.data;
  },

  async leave(reason?: string): Promise<void> {
    await api.post('/employer/team/leave', { reason: reason || undefined });
  },

  // ── Members ──
  async list(opts: { former?: boolean } = {}): Promise<TeamMembersResponse> {
    const { data } = await api.get<BackendEnvelope<TeamMembersResponse>>('/employer/team', {
      params: opts.former ? { former: 'true' } : undefined,
    });
    return data.data;
  },

  async updateMember(
    seatId: string,
    input: {
      role?: AssignableTeamRole;
      permissions?: TeamPermission[] | null;
      title?: string | null;
    },
  ): Promise<{ changed: boolean }> {
    const { data } = await api.patch<BackendEnvelope<{ changed: boolean }>>(
      `/employer/team/members/${enc(seatId)}`,
      input,
    );
    return data.data;
  },

  async suspend(seatId: string, reason?: string): Promise<void> {
    await api.post(`/employer/team/members/${enc(seatId)}/suspend`, {
      reason: reason || undefined,
    });
  },

  async reactivate(seatId: string): Promise<void> {
    await api.post(`/employer/team/members/${enc(seatId)}/reactivate`);
  },

  async remove(seatId: string, reason?: string): Promise<void> {
    await api.delete(`/employer/team/members/${enc(seatId)}`, {
      data: { reason: reason || undefined },
    });
  },

  /** Older pages: change a member's role only (resets their permissions to its preset). */
  async changeRole(seatId: string, role: AssignableTeamRole): Promise<{ changed: boolean }> {
    return teamService.updateMember(seatId, { role });
  },

  async transferOwnership(
    targetUserId: string,
    confirmCompanyName?: string,
  ): Promise<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }> {
    const { data } = await api.post<
      BackendEnvelope<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }>
    >('/employer/team/transfer-ownership', { targetUserId, confirmCompanyName });
    return data.data;
  },

  async getUsage(daysBack = 30): Promise<TeamUsage> {
    const { data } = await api.get<BackendEnvelope<TeamUsage>>('/employer/team/usage', {
      params: { days: daysBack },
    });
    return data.data;
  },

  async activity(
    opts: {
      before?: string | null;
      limit?: number;
      action?: string | null;
      /** One member's or invitation's history */
      seatId?: string | null;
    } = {},
  ): Promise<TeamActivityPage> {
    const { data } = await api.get<BackendEnvelope<TeamActivityPage>>('/employer/team/activity', {
      params: {
        before: opts.before || undefined,
        limit: opts.limit,
        action: opts.action || undefined,
        seat: opts.seatId || undefined,
      },
    });
    return data.data;
  },

  // ── Invitations: the company's side ──
  async invitations(status?: InvitationState): Promise<TeamInvitationsResponse> {
    const { data } = await api.get<BackendEnvelope<TeamInvitationsResponse>>(
      '/employer/team/invites',
      { params: status ? { status } : undefined },
    );
    return data.data;
  },

  async inviteMany(invites: InviteInput[], message?: string | null): Promise<InviteResult> {
    const { data } = await api.post<BackendEnvelope<InviteResult>>('/employer/team/invites', {
      invites,
      message: message || null,
    });
    return data.data;
  },

  /** Older pages: invite one person by email and role. */
  async invite(input: { email: string; role: AssignableTeamRole }): Promise<InviteResult> {
    return teamService.inviteMany([{ email: input.email, role: input.role }]);
  },

  async resendInvitation(
    seatId: string,
  ): Promise<{ seatId: string; inviteUrl: string; expiresAt: string | null }> {
    const { data } = await api.post<
      BackendEnvelope<{ seatId: string; inviteUrl: string; expiresAt: string | null }>
    >(`/employer/team/invites/${enc(seatId)}/resend`);
    return data.data;
  },

  async revokeInvitation(seatId: string, reason?: string): Promise<void> {
    await api.post(`/employer/team/invites/${enc(seatId)}/revoke`, {
      reason: reason || undefined,
    });
  },

  async updateInvitation(
    seatId: string,
    input: {
      role?: AssignableTeamRole;
      permissions?: TeamPermission[] | null;
      title?: string | null;
    },
  ): Promise<{ changed: boolean }> {
    const { data } = await api.patch<BackendEnvelope<{ changed: boolean }>>(
      `/employer/team/invites/${enc(seatId)}`,
      input,
    );
    return data.data;
  },

  // ── Requests to join ──
  async joinRequests(): Promise<IncomingTeamJoinRequest[]> {
    const { data } = await api.get<BackendEnvelope<IncomingTeamJoinRequest[]>>(
      '/employer/team/join-requests',
    );
    return data.data;
  },

  async decideJoinRequest(id: string, input: JoinDecisionInput): Promise<{ status: string }> {
    const { data } = await api.post<BackendEnvelope<{ status: string }>>(
      `/employer/team/join-requests/${enc(id)}/decision`,
      input,
    );
    return data.data;
  },

  async blocks(): Promise<TeamRequesterBlock[]> {
    const { data } = await api.get<BackendEnvelope<TeamRequesterBlock[]>>('/employer/team/blocks');
    return data.data;
  },

  /** Block someone by email from asking to join (before they ever ask). */
  async block(email: string, reason?: string): Promise<void> {
    await api.post('/employer/team/blocks', { email, reason: reason || undefined });
  },

  async unblock(blockId: string): Promise<void> {
    await api.delete(`/employer/team/blocks/${enc(blockId)}`);
  },

  // ── Invitations: the invitee's side ──
  /** What an invitation link is (works signed out). */
  async previewInvitation(token: string): Promise<InvitationPreview> {
    const { data } = await api.get<BackendEnvelope<InvitationPreview>>(
      `/employer/team/invitations/${enc(token)}`,
    );
    return data.data;
  },

  async acceptInvitation(token: string): Promise<{ companyId: string; alreadyMember: boolean }> {
    const { data } = await api.post<BackendEnvelope<{ companyId: string; alreadyMember: boolean }>>(
      `/employer/team/invitations/${enc(token)}/accept`,
    );
    return data.data;
  },

  /** Older pages: accept by link. */
  async accept(token: string): Promise<{ companyId: string; alreadyMember: boolean }> {
    return teamService.acceptInvitation(token);
  },

  async declineInvitation(token: string, reason?: string): Promise<void> {
    await api.post(`/employer/team/invitations/${enc(token)}/decline`, {
      reason: reason || undefined,
    });
  },

  async myInvitations(): Promise<MyInvitation[]> {
    const { data } = await api.get<BackendEnvelope<MyInvitation[]>>(
      '/employer/team/my-invitations',
    );
    return data.data;
  },

  async acceptMyInvitation(seatId: string): Promise<{ companyId: string; alreadyMember: boolean }> {
    const { data } = await api.post<BackendEnvelope<{ companyId: string; alreadyMember: boolean }>>(
      `/employer/team/my-invitations/${enc(seatId)}/accept`,
    );
    return data.data;
  },

  async declineMyInvitation(seatId: string, reason?: string): Promise<void> {
    await api.post(`/employer/team/my-invitations/${enc(seatId)}/decline`, {
      reason: reason || undefined,
    });
  },
};

export default teamService;
