import { TeamRole } from '@prisma/client';

/**
 * Team permissions: what a seat on an employer's team may do
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A company is one workspace: its owner and its team members work in the
 * same jobs, applicants, CV database credits and plan. What each of them
 * may do is a set of the permissions below. A role is a preset of them; a
 * seat can be given more (`permissionGrants`) or fewer
 * (`permissionRevokes`) than its role's preset.
 *
 * The owner holds every permission and a few things that are never
 * grantable (handing the company over, saved payment methods and
 * autopay mandates, closing the company). The frontend mirrors this file
 * (frontend/src/constants/team-permissions.ts): keep the two in step.
 *
 * Routes enforce these with `requireTeamPermission` (middleware/team-permission.ts);
 * services only check that the person works in the company.
 */

export const TEAM_PERMISSIONS = [
  {
    key: 'jobs.view',
    group: 'Jobs',
    label: 'See jobs',
    description: "See the company's jobs and how they are doing.",
  },
  {
    key: 'jobs.manage',
    group: 'Jobs',
    label: 'Post and edit jobs',
    description: 'Post, edit, close, reopen and copy jobs, and use job templates.',
  },
  {
    key: 'applications.view',
    group: 'Applicants',
    label: 'See applicants',
    description: 'See who applied and read their applications and CVs.',
  },
  {
    key: 'applications.manage',
    group: 'Applicants',
    label: 'Manage applicants',
    description: 'Shortlist, reject and move applicants through the hiring stages.',
  },
  {
    key: 'candidates.search',
    group: 'CV database',
    label: 'Search candidates',
    description: 'Search the CV database and keep saved candidates and lists.',
  },
  {
    key: 'candidates.unlock',
    group: 'CV database',
    label: 'Unlock contacts',
    description: "Unlock candidates' contact details with the company's credits.",
  },
  {
    key: 'company.edit',
    group: 'Company',
    label: 'Edit the company page',
    description: "Edit the company's profile, logo and cover, and reply to reviews.",
  },
  {
    key: 'company.verification',
    group: 'Company',
    label: 'Company verification',
    description: "Submit and follow the company's verification.",
  },
  {
    key: 'analytics.view',
    group: 'Insights',
    label: 'See analytics',
    description: 'Hiring analytics, profile views and followers.',
  },
  {
    key: 'billing.view',
    group: 'Billing',
    label: 'See billing',
    description: "See the company's plan, credits, orders and invoices.",
  },
  {
    key: 'billing.manage',
    group: 'Billing',
    label: 'Buy and manage plans',
    description: 'Buy, upgrade and renew plans, and manage billing details and refunds.',
  },
  {
    key: 'team.view',
    group: 'Team',
    label: 'See the team',
    description: "See who is on the team and each person's role.",
  },
  {
    key: 'team.invite',
    group: 'Team',
    label: 'Invite people',
    description: 'Invite people to the team and answer requests to join it.',
  },
  {
    key: 'team.manage',
    group: 'Team',
    label: 'Manage members',
    description: "Change members' roles and permissions, suspend and remove them.",
  },
  {
    key: 'integrations.manage',
    group: 'Integrations',
    label: 'Integrations',
    description: 'ATS connections and webhooks.',
  },
  {
    key: 'vendors.manage',
    group: 'Vendor Connect',
    label: 'Vendor Connect',
    description: 'Recruitment partners, vendor requests, leads and the vendor profile.',
  },
  {
    key: 'services.manage',
    group: 'Hiring services',
    label: 'Hiring services',
    description: 'Assisted hiring and hiring enquiries.',
  },
] as const;

export type TeamPermission = (typeof TEAM_PERMISSIONS)[number]['key'];

export const ALL_TEAM_PERMISSIONS: TeamPermission[] = TEAM_PERMISSIONS.map((p) => p.key);

const KNOWN = new Set<string>(ALL_TEAM_PERMISSIONS);

export function isTeamPermission(value: string): value is TeamPermission {
  return KNOWN.has(value);
}

/**
 * Only the owner can give or take these, or make someone an Admin: a
 * member who could manage the team or the company's money could otherwise
 * hand themselves the rest.
 */
export const OWNER_GRANTED_PERMISSIONS: TeamPermission[] = ['team.manage', 'billing.manage'];

/** Each role's preset. OWNER and ADMIN hold everything (an admin can be given less). */
export const ROLE_PRESETS: Record<TeamRole, TeamPermission[]> = {
  OWNER: ALL_TEAM_PERMISSIONS,
  ADMIN: ALL_TEAM_PERMISSIONS,
  RECRUITER: [
    'jobs.view',
    'jobs.manage',
    'applications.view',
    'applications.manage',
    'candidates.search',
    'candidates.unlock',
    'analytics.view',
    'team.view',
  ],
  HIRING_MANAGER: [
    'jobs.view',
    'applications.view',
    'applications.manage',
    'candidates.search',
    'analytics.view',
    'team.view',
  ],
  BILLING_MANAGER: ['billing.view', 'billing.manage', 'jobs.view', 'analytics.view', 'team.view'],
  VIEWER: ['jobs.view', 'applications.view', 'analytics.view', 'team.view'],
};

export const ROLE_LABEL: Record<TeamRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  RECRUITER: 'Recruiter',
  HIRING_MANAGER: 'Hiring Manager',
  BILLING_MANAGER: 'Billing Manager',
  VIEWER: 'Viewer',
};

/** "an Admin", "a Recruiter": for sentences. */
export function roleWithArticle(role: TeamRole): string {
  const label = ROLE_LABEL[role];
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
}

export const ROLE_DESCRIPTION: Record<TeamRole, string> = {
  OWNER: 'Owns the company account: everything, including handing the company over.',
  ADMIN: 'Runs the workspace: jobs, applicants, the CV database, billing and the team.',
  RECRUITER: 'Posts jobs, works with applicants and searches the CV database.',
  HIRING_MANAGER: 'Reviews applicants for the jobs and moves them through the stages.',
  BILLING_MANAGER: "Looks after the company's plan, credits, orders and invoices.",
  VIEWER: 'Sees jobs, applicants and analytics without changing anything.',
};

/** Roles that can be given to a team member (OWNER only by handing the company over). */
export const ASSIGNABLE_ROLES: TeamRole[] = [
  TeamRole.ADMIN,
  TeamRole.RECRUITER,
  TeamRole.HIRING_MANAGER,
  TeamRole.BILLING_MANAGER,
  TeamRole.VIEWER,
];

/** Keep only known permissions, once each. */
export function cleanPermissions(values: readonly string[] | null | undefined): TeamPermission[] {
  return [...new Set((values ?? []).filter(isTeamPermission))];
}

/** What a seat may do: its role's preset, plus what it was given, minus what was taken. */
export function effectivePermissions(seat: {
  role: TeamRole;
  permissionGrants?: readonly string[] | null;
  permissionRevokes?: readonly string[] | null;
}): TeamPermission[] {
  if (seat.role === TeamRole.OWNER) return [...ALL_TEAM_PERMISSIONS];
  const out = new Set<TeamPermission>(ROLE_PRESETS[seat.role] ?? []);
  for (const p of cleanPermissions(seat.permissionGrants)) out.add(p);
  for (const p of cleanPermissions(seat.permissionRevokes)) out.delete(p);
  // Seeing comes with doing: managing jobs or applicants needs to see them
  if (out.has('jobs.manage')) out.add('jobs.view');
  if (out.has('applications.manage')) out.add('applications.view');
  if (out.has('billing.manage')) out.add('billing.view');
  if (out.has('team.manage') || out.has('team.invite')) out.add('team.view');
  return ALL_TEAM_PERMISSIONS.filter((p) => out.has(p));
}

/**
 * The grants and revokes that turn a role's preset into `wanted`: what is
 * stored on a seat when someone picks its permissions one by one.
 */
export function overridesFor(
  role: TeamRole,
  wanted: readonly string[]
): { permissionGrants: TeamPermission[]; permissionRevokes: TeamPermission[] } {
  const preset = new Set<TeamPermission>(ROLE_PRESETS[role] ?? []);
  const target = new Set<TeamPermission>(cleanPermissions(wanted));
  return {
    permissionGrants: ALL_TEAM_PERMISSIONS.filter((p) => target.has(p) && !preset.has(p)),
    permissionRevokes: ALL_TEAM_PERMISSIONS.filter((p) => preset.has(p) && !target.has(p)),
  };
}
