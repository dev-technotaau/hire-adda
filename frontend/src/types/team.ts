/**
 * Employer teams: one company, one workspace, many people. Mirrors
 * backend/src/services/team.service.ts and company-join-request.service.ts.
 */
import type { AssignableTeamRole, TeamPermission, TeamRole } from '@/constants/team-permissions';

export type { AssignableTeamRole, TeamPermission, TeamRole };

export type TeamMemberStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'DECLINED'
  | 'REVOKED'
  | 'EXPIRED';

export type TeamSeatSource = 'INVITE' | 'JOIN_REQUEST' | 'OWNERSHIP_TRANSFER';

/** ACTIVE works; SUSPENDED blocked by the company; NO_SEAT the plan doesn't cover the seat. */
export type TeamSeatStatus = 'ACTIVE' | 'SUSPENDED' | 'NO_SEAT';

export interface SeatSummary {
  /** The owner and every active or suspended member */
  used: number;
  /** Open invitations (they take a seat once accepted) */
  pendingInvites: number;
  /** null: no cap */
  limit: number | null;
  /** The plan includes team seats at all */
  multiSeat: boolean;
}

export interface TeamCompanyBrief {
  id: string;
  name: string;
  slug: string | null;
  logo: string | null;
  verified: boolean;
}

/** GET /employer/team/me */
export interface MyTeam {
  context: {
    company: TeamCompanyBrief;
    role: TeamRole;
    roleLabel: string;
    isOwner: boolean;
    title: string | null;
    status: TeamSeatStatus;
    /** What they may do now */
    permissions: TeamPermission[];
    /** What their seat allows while it works */
    seatPermissions: TeamPermission[];
    seatId: string | null;
    joinedAt: string | null;
  } | null;
  /** Why a seat waits (NO_SEAT) */
  seatIssue: {
    reason: 'NO_TEAM_PLAN' | 'OVER_LIMIT';
    limit: number | null;
    used: number;
  } | null;
  seats: SeatSummary | null;
  pending: { joinRequests: number; invitations: number };
  /** For someone in no company: invitations waiting for them */
  invitations: MyInvitation[];
}

export interface TeamCatalog {
  permissions: Array<{ key: TeamPermission; group: string; label: string; description: string }>;
  ownerGranted: TeamPermission[];
  roles: Array<{
    role: TeamRole;
    label: string;
    description: string;
    permissions: TeamPermission[];
    assignable: boolean;
  }>;
}

export interface TeamPersonRef {
  id: string;
  name: string;
}

export interface TeamMemberRow {
  /** The seat's id, or `owner:<userId>` for the owner */
  id: string;
  userId: string | null;
  name: string;
  email: string;
  avatar: string | null;
  role: TeamRole;
  roleLabel: string;
  title: string | null;
  status: TeamMemberStatus;
  permissions: TeamPermission[];
  customized: boolean;
  source: TeamSeatSource | null;
  joinedAt: string | null;
  lastActiveAt: string | null;
  invitedBy: TeamPersonRef | null;
  suspendedAt: string | null;
  suspendReason: string | null;
  /** Suspended by Hire Adda's support team: only it can lift it */
  suspendedByPlatform: boolean;
  revokedAt: string | null;
  removeReason: string | null;
  /** Removed by Hire Adda's support team, which keeps them off the team */
  keptOffByPlatform: boolean;
  accountActive: boolean;
  /** The plan covers the seat (null for former members) */
  seatCovered: boolean | null;
  isOwner: boolean;
  isYou: boolean;
  can: {
    edit: boolean;
    suspend: boolean;
    reactivate: boolean;
    remove: boolean;
    makeOwner: boolean;
  };
}

/** GET /employer/team */
export interface TeamMembersResponse {
  company: { id: string; companyName: string; userId: string };
  viewer: {
    role: TeamRole;
    isOwner: boolean;
    permissions: TeamPermission[];
    canInvite: boolean;
    canManage: boolean;
  };
  viewerRole: TeamRole;
  canManage: boolean;
  seats: SeatSummary;
  members: TeamMemberRow[];
}

export type InvitationState = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';

export interface TeamInvitation {
  id: string;
  email: string;
  role: AssignableTeamRole;
  roleLabel: string;
  title: string | null;
  message: string | null;
  status: InvitationState;
  permissions: TeamPermission[];
  customized: boolean;
  invitedAt: string;
  lastSentAt: string;
  sendCount: number;
  expiresAt: string | null;
  respondedAt: string | null;
  declineReason: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  invitedBy: TeamPersonRef | null;
  member: TeamPersonRef | null;
  can: { resend: boolean; revoke: boolean; edit: boolean };
}

/** GET /employer/team/invites */
export interface TeamInvitationsResponse {
  items: TeamInvitation[];
  counts: Record<InvitationState, number>;
  seats: SeatSummary;
}

export interface InviteInput {
  email: string;
  role: AssignableTeamRole;
  /** The exact permissions; the role's preset when absent */
  permissions?: TeamPermission[] | null;
  title?: string | null;
}

export type InviteOutcome =
  | 'INVITED'
  | 'REINVITED'
  | 'ALREADY_MEMBER'
  | 'IS_OWNER'
  | 'INVALID_EMAIL'
  | 'DUPLICATE'
  /** A candidate's (or admin's) address: it can never take a seat */
  | 'NOT_EMPLOYER_ACCOUNT'
  /** Hire Adda's support team removed this person and keeps them off the team */
  | 'BLOCKED_BY_HIRE_ADDA';

/** Sent, but they have to do something first to accept */
export type InviteWarning = 'OWNS_COMPANY' | 'ON_OTHER_TEAM';

/** POST /employer/team/invites */
export interface InviteResult {
  results: Array<{
    email: string;
    outcome: InviteOutcome;
    warning?: InviteWarning;
    seatId?: string;
    inviteUrl?: string;
  }>;
  seats: SeatSummary;
}

export type JoinRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';

/** GET /employer/team/join-requests */
export interface IncomingTeamJoinRequest {
  id: string;
  status: JoinRequestStatus;
  message: string | null;
  title: string | null;
  role: TeamRole | null;
  decisionNote: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  notifiedAt: string | null;
  decidedByName: string | null;
  blocked: boolean;
  requester: {
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    avatar: string | null;
    createdAt: string;
  };
}

export interface JoinDecisionInput {
  decision: 'APPROVE' | 'DECLINE' | 'BLOCK';
  role?: AssignableTeamRole;
  permissions?: TeamPermission[] | null;
  title?: string | null;
  note?: string | null;
}

export interface TeamRequesterBlock {
  id: string;
  email: string;
  /** Every address it covers (Hire Adda's can cover more than one) */
  emails: string[];
  name: string | null;
  reason: string | null;
  createdAt: string;
  createdBy: string | null;
  /** Hire Adda's support team removed them and keeps them off the team: only it lifts this */
  byPlatform: boolean;
}

export interface TeamActivityItem {
  id: string;
  action: string;
  createdAt: string;
  actor: { id: string | null; name: string; platform: boolean } | null;
  target: { id: string | null; name: string } | null;
  data: Record<string, unknown> | null;
}

export interface TeamActivityPage {
  items: TeamActivityItem[];
  nextBefore: string | null;
}

export interface TeamUsage {
  windowDays: number;
  rows: Array<{
    userId: string;
    name: string;
    email: string;
    isOwner: boolean;
    role: TeamRole;
    perUnit: Record<string, number>;
    total: number;
  }>;
}

/** GET /employer/team/invitations/:token (no sign-in needed) */
export interface InvitationPreview {
  status: InvitationState;
  company: {
    name: string;
    slug: string | null;
    logo: string | null;
    verified: boolean;
    industry: string | null;
    city: string | null;
  };
  inviterName: string;
  role: AssignableTeamRole;
  roleLabel: string;
  roleDescription: string;
  permissions: Array<{ key: TeamPermission; label: string }>;
  title: string | null;
  message: string | null;
  email: string;
  emailMasked: string;
  hasAccount: boolean;
  /** The signed-in account is the invited one (null when signed out) */
  isRecipient: boolean | null;
  expiresAt: string | null;
  invitedAt: string;
}

/** GET /employer/team/my-invitations */
export interface MyInvitation {
  id: string;
  company: {
    id: string;
    companyName: string;
    slug: string | null;
    logo: string | null;
    isVerified: boolean;
  };
  role: AssignableTeamRole;
  roleLabel: string;
  title: string | null;
  message: string | null;
  inviterName: string;
  /** Permission labels */
  permissions: string[];
  invitedAt: string;
  expiresAt: string | null;
}
