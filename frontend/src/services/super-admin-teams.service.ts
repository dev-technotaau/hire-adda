import api from '@/lib/api';
import type {
  AssignableTeamRole,
  SeatSummary,
  TeamMemberStatus,
  TeamPermission,
  TeamRole,
  TeamSeatSource,
} from '@/types/team';

/**
 * /api/v1/super-admin/teams: every employer team (backend
 * super-admin-teams.service.ts). Changes need a reason; they're recorded in
 * the company's team history as Hire Adda's support team, audited under the
 * admin, and the member and the company's owner are told.
 */

export type { TeamRole, TeamMemberStatus };

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

export type SaTeamFilter = 'all' | 'with_team' | 'pending' | 'suspended';
export type SaTeamSort = 'recent' | 'name' | 'created';

export interface SaTeamRow {
  companyId: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  isVerifiedCompany: boolean;
  integrityStatus: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
  ownerUserId: string;
  ownerEmail: string;
  ownerName: string;
  activeMembers: number;
  suspendedMembers: number;
  formerMembers: number;
  pendingInvites: number;
  pendingJoinRequests: number;
  roles: Partial<Record<TeamRole, number>>;
  /** The owner and every active or suspended member */
  totalSeats: number;
  ownerHasActivePlan: boolean;
  planNames: string[];
  multiSeat: boolean;
  seatLimit: number | null;
  overLimit: boolean;
  lastActivityAt: string | null;
  createdAt: string;
}

export interface SaTeamListResponse {
  items: SaTeamRow[];
  pagination: { total: number; page: number; limit: number; pages: number };
}

export interface SaTeamStats {
  teams: number;
  activeMembers: number;
  suspendedMembers: number;
  pendingInvitations: number;
  pendingJoinRequests: number;
  roles: Partial<Record<TeamRole, number>>;
  last30Days: {
    invitationsSent: number;
    invitationsAccepted: number;
    invitationsDeclined: number;
    joinRequestsApproved: number;
    membersRemoved: number;
    membersLeft: number;
    ownershipTransfers: number;
  };
}

export interface SaTeamMember {
  /** The seat's id, or `owner:<userId>` */
  id: string;
  userId: string | null;
  email: string;
  name: string;
  avatar: string | null;
  role: TeamRole;
  roleLabel: string;
  title: string | null;
  status: TeamMemberStatus;
  permissions: TeamPermission[];
  customized: boolean;
  permissionGrants: string[];
  permissionRevokes: string[];
  source: TeamSeatSource | null;
  invitedAt: string | null;
  joinedAt: string | null;
  lastActiveAt: string | null;
  invitedBy: { id: string; name: string } | null;
  suspendedAt: string | null;
  suspendedBy: string | null;
  suspendReason: string | null;
  /** Suspended by Hire Adda's support team (the company can't lift it) */
  suspendedByPlatform: boolean;
  revokedAt: string | null;
  revokedBy: string | null;
  removeReason: string | null;
  /** Removed and kept off the team by Hire Adda's support team */
  keptOff: boolean;
  seatCovered: boolean | null;
  account: { active: boolean; emailVerified: boolean; lastLoginAt: string | null } | null;
  isOwner: boolean;
  usage30d: { perUnit: Record<string, number>; total: number };
}

export interface SaTeamInvitation {
  id: string;
  email: string;
  role: AssignableTeamRole;
  roleLabel: string;
  title: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
  permissions: TeamPermission[];
  invitedAt: string;
  lastSentAt: string;
  sendCount: number;
  expiresAt: string | null;
  respondedAt: string | null;
  declineReason: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  removeReason: string | null;
  invitedBy: { id: string; name: string } | null;
}

export interface SaJoinRequest {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  requester: { id: string; name: string; email: string } | null;
  title: string | null;
  message: string | null;
  role: TeamRole | null;
  createdAt: string;
  expiresAt: string;
  notified: boolean;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
}

export interface SaTeamBlock {
  id: string;
  email: string;
  userId: string | null;
  reason: string | null;
  createdAt: string;
  createdBy: string | null;
}

/** Someone Hire Adda's support team removed and keeps off the team. */
export interface SaPlatformBlock {
  id: string;
  /** Every address they were on the team under */
  emails: string[];
  userId: string | null;
  name: string | null;
  reason: string;
  /** The seat they were removed from */
  seatId: string | null;
  createdAt: string;
  /** The admin who removed them */
  createdBy: string | null;
}

export interface SaActivityItem {
  id: string;
  action: string;
  createdAt: string;
  byPlatform: boolean;
  actor: { id: string; name: string; email: string } | null;
  target: { id: string | null; name: string; email: string | null } | null;
  data: Record<string, unknown> | null;
}

export interface SaActivityPage {
  items: SaActivityItem[];
  nextBefore: string | null;
}

export interface SaAuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  performedBy: string;
  details: unknown;
  createdAt: string;
}

export interface SaTeamDetail {
  company: {
    id: string;
    userId: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    isVerified: boolean;
    integrityStatus: 'CLEAR' | 'UNDER_REVIEW' | 'RESTRICTED';
    createdAt: string;
    user: {
      id: string;
      email: string;
      firstName: string | null;
      lastName: string | null;
      avatar: string | null;
    };
  };
  seats: SeatSummary;
  members: SaTeamMember[];
  invitations: SaTeamInvitation[];
  joinRequests: SaJoinRequest[];
  blocks: SaTeamBlock[];
  platformBlocks: SaPlatformBlock[];
  activity: SaActivityPage;
  audit: SaAuditEntry[];
}

const enc = encodeURIComponent;

export const superAdminTeamsService = {
  async list(
    args: {
      query?: string;
      filter?: SaTeamFilter;
      sort?: SaTeamSort;
      /** A column sorted from the table header; wins over `sort` */
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
      page?: number;
      limit?: number;
    } = {},
  ): Promise<SaTeamListResponse> {
    const { data } = await api.get<BackendEnvelope<SaTeamListResponse>>('/super-admin/teams', {
      params: args,
    });
    return data.data;
  },

  async stats(): Promise<SaTeamStats> {
    const { data } = await api.get<BackendEnvelope<SaTeamStats>>('/super-admin/teams/stats');
    return data.data;
  },

  async detail(companyId: string): Promise<SaTeamDetail> {
    const { data } = await api.get<BackendEnvelope<SaTeamDetail>>(
      `/super-admin/teams/${enc(companyId)}`,
    );
    return data.data;
  },

  async activity(
    companyId: string,
    opts: { before?: string | null; limit?: number } = {},
  ): Promise<SaActivityPage> {
    const { data } = await api.get<BackendEnvelope<SaActivityPage>>(
      `/super-admin/teams/${enc(companyId)}/activity`,
      { params: { before: opts.before || undefined, limit: opts.limit } },
    );
    return data.data;
  },

  async updateMember(
    memberId: string,
    input: {
      role?: AssignableTeamRole;
      permissions?: TeamPermission[] | null;
      title?: string | null;
      reason: string;
    },
  ): Promise<{ changed: boolean }> {
    const { data } = await api.patch<BackendEnvelope<{ changed: boolean }>>(
      `/super-admin/teams/members/${enc(memberId)}`,
      input,
    );
    return data.data;
  },

  async suspend(memberId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/teams/members/${enc(memberId)}/suspend`, { reason });
  },

  async reactivate(memberId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/teams/members/${enc(memberId)}/reactivate`, { reason });
  },

  /**
   * Take someone off a team (an open invitation is withdrawn instead).
   * `keepOff`: the company can't add them again until the support team lifts it.
   */
  async forceRevoke(memberId: string, reason: string, keepOff = true): Promise<void> {
    await api.delete(`/super-admin/teams/members/${enc(memberId)}`, {
      data: { reason, keepOff },
    });
  },

  async revokeInvitation(memberId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/teams/invitations/${enc(memberId)}/revoke`, { reason });
  },

  async transferOwnership(
    companyId: string,
    input: {
      targetUserId: string;
      reason: string;
      keepPreviousOwner: boolean;
      confirmCompanyName: string;
    },
  ): Promise<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }> {
    const { data } = await api.post<
      BackendEnvelope<{ companyId: string; newOwnerUserId: string; autopayStopped: boolean }>
    >(`/super-admin/teams/${enc(companyId)}/transfer-ownership`, input);
    return data.data;
  },

  async unblock(companyId: string, blockId: string, reason: string): Promise<void> {
    await api.delete(`/super-admin/teams/${enc(companyId)}/blocks/${enc(blockId)}`, {
      data: { reason },
    });
  },

  /** Let someone the support team kept off the team be added to it again. */
  async liftPlatformBlock(companyId: string, blockId: string, reason: string): Promise<void> {
    await api.delete(`/super-admin/teams/${enc(companyId)}/platform-blocks/${enc(blockId)}`, {
      data: { reason },
    });
  },
};

export default superAdminTeamsService;
