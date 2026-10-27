/**
 * Team permissions: what a seat on an employer's team may do
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Mirrors backend/src/config/team-permissions.ts (keep the two in step).
 * The server decides every request; the UI uses this to show the role
 * presets, label permissions and hide what someone can't use. The live
 * catalog is also served at GET /employer/team/catalog.
 */

export type TeamRole =
  | 'OWNER'
  | 'ADMIN'
  | 'RECRUITER'
  | 'HIRING_MANAGER'
  | 'BILLING_MANAGER'
  | 'VIEWER';

export type AssignableTeamRole = Exclude<TeamRole, 'OWNER'>;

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

const PERMISSION_BY_KEY = new Map<string, (typeof TEAM_PERMISSIONS)[number]>(
  TEAM_PERMISSIONS.map((p) => [p.key, p]),
);

export function permissionLabel(key: string): string {
  return PERMISSION_BY_KEY.get(key)?.label ?? key;
}

export function permissionDescription(key: string): string {
  return PERMISSION_BY_KEY.get(key)?.description ?? '';
}

/** The permissions in catalog order, grouped ("Jobs", "Applicants", …). */
export const TEAM_PERMISSION_GROUPS: Array<{
  group: string;
  permissions: Array<(typeof TEAM_PERMISSIONS)[number]>;
}> = TEAM_PERMISSIONS.reduce(
  (groups, p) => {
    const last = groups[groups.length - 1];
    if (last && last.group === p.group) last.permissions.push(p);
    else groups.push({ group: p.group, permissions: [p] });
    return groups;
  },
  [] as Array<{ group: string; permissions: Array<(typeof TEAM_PERMISSIONS)[number]> }>,
);

/**
 * Only the owner gives or takes these, or makes someone an Admin: a member
 * who could manage the team or the company's money could otherwise hand
 * themselves the rest.
 */
export const OWNER_GRANTED_PERMISSIONS: TeamPermission[] = ['team.manage', 'billing.manage'];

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

export const ROLE_DESCRIPTION: Record<TeamRole, string> = {
  OWNER: 'Owns the company account: everything, including handing the company over.',
  ADMIN: 'Runs the workspace: jobs, applicants, the CV database, billing and the team.',
  RECRUITER: 'Posts jobs, works with applicants and searches the CV database.',
  HIRING_MANAGER: 'Reviews applicants for the jobs and moves them through the stages.',
  BILLING_MANAGER: "Looks after the company's plan, credits, orders and invoices.",
  VIEWER: 'Sees jobs, applicants and analytics without changing anything.',
};

/** Roles that can be given to a team member (OWNER only by handing the company over). */
export const ASSIGNABLE_ROLES: AssignableTeamRole[] = [
  'ADMIN',
  'RECRUITER',
  'HIRING_MANAGER',
  'BILLING_MANAGER',
  'VIEWER',
];

export function roleLabel(role: string | null | undefined): string {
  return (role && ROLE_LABEL[role as TeamRole]) || role || '';
}

/** "an Admin", "a Recruiter": for sentences. */
export function roleWithArticle(role: TeamRole): string {
  const label = ROLE_LABEL[role];
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
}

/** What a seat may do: its role's preset, plus what was given, minus what was taken. */
export function effectivePermissions(
  role: TeamRole,
  grants: readonly string[] = [],
  revokes: readonly string[] = [],
): TeamPermission[] {
  if (role === 'OWNER') return [...ALL_TEAM_PERMISSIONS];
  const out = new Set<string>(ROLE_PRESETS[role] ?? []);
  for (const p of grants) if (PERMISSION_BY_KEY.has(p)) out.add(p);
  for (const p of revokes) out.delete(p);
  // Seeing comes with doing
  if (out.has('jobs.manage')) out.add('jobs.view');
  if (out.has('applications.manage')) out.add('applications.view');
  if (out.has('billing.manage')) out.add('billing.view');
  if (out.has('team.manage') || out.has('team.invite')) out.add('team.view');
  return ALL_TEAM_PERMISSIONS.filter((p) => out.has(p));
}

/** A permission that comes with another one ticked (it can't be unticked alone). */
export function impliedBy(permission: TeamPermission, picked: readonly string[]): string | null {
  const implied: Record<string, string[]> = {
    'jobs.view': ['jobs.manage'],
    'applications.view': ['applications.manage'],
    'billing.view': ['billing.manage'],
    'team.view': ['team.manage', 'team.invite'],
  };
  return (implied[permission] ?? []).find((p) => picked.includes(p)) ?? null;
}

/** Whether `picked` differs from the role's preset (the seat is customised). */
export function differsFromPreset(role: TeamRole, picked: readonly string[]): boolean {
  const preset = effectivePermissions(role);
  const mine = new Set(picked);
  return preset.length !== mine.size || preset.some((p) => !mine.has(p));
}

/** The look of a role badge, everywhere a role is shown. */
export const ROLE_BADGE: Record<TeamRole, { className: string; dotClassName: string }> = {
  OWNER: {
    className:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    dotClassName: 'bg-amber-500',
  },
  ADMIN: {
    className:
      'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
    dotClassName: 'bg-indigo-500',
  },
  RECRUITER: {
    className:
      'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
    dotClassName: 'bg-sky-500',
  },
  HIRING_MANAGER: {
    className:
      'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    dotClassName: 'bg-emerald-500',
  },
  BILLING_MANAGER: {
    className:
      'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    dotClassName: 'bg-violet-500',
  },
  VIEWER: {
    className:
      'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-900/60 dark:text-slate-300',
    dotClassName: 'bg-slate-400',
  },
};
