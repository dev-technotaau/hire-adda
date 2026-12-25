/**
 * Canonical permission registry for the admin PBAC system.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * This file is the SINGLE SOURCE OF TRUTH for what an admin can be granted.
 * Everything else — the middleware, the grant editor, the sidebar, the
 * control centre matrix — derives from this tree. Nothing may check a
 * permission key that does not resolve here (`isKnownPermission` guards the
 * write path so typos become 400s instead of silently-ungrantable strings).
 *
 * ── Key shape ──────────────────────────────────────────────────────────
 * Keys are dot-delimited paths built from each node's `segment`:
 *
 *     users.candidates.account.suspend
 *     └┬──┘ └────┬───┘ └──┬──┘ └──┬───┘
 *   domain   subject   group   action
 *
 * Depth is 2–4 levels. Leaves are actions; branches are containers.
 *
 * ── Implication ────────────────────────────────────────────────────────
 * Granting a BRANCH grants every descendant. `users` implies
 * `users.candidates.account.suspend` and everything else beneath it. This
 * is pure prefix logic (see `permission.service.ts#matches`) — there is no
 * expansion step and no stored closure, so adding a node to this tree
 * immediately widens every existing branch grant that contains it. That is
 * deliberate: a "give them Email" grant should cover Email features shipped
 * next quarter without a backfill migration.
 *
 * The inverse — granting a LEAF — grants only that leaf.
 *
 * ── DENY ───────────────────────────────────────────────────────────────
 * Grants carry an effect (ALLOW | DENY) and resolution is longest-prefix-
 * wins, DENY breaking ties. That makes the common enterprise shape
 * expressible in two rows: ALLOW `email`, DENY `email.settings`.
 *
 * ── superAdminOnly ─────────────────────────────────────────────────────
 * Nodes marked `superAdminOnly` can never be granted to an ADMIN — the API
 * rejects them and the editor renders them locked. Per the product rule,
 * admin/super-admin management and the permission system itself are
 * SUPER_ADMIN-exclusive: an admin must never be able to widen their own
 * access or mint a peer. `assertGrantable()` is the enforcement point.
 */

export type PermissionEffect = 'ALLOW' | 'DENY';

export interface PermissionNode {
  /** Path segment — NOT the full key. Full keys are composed on compile. */
  segment: string;
  label: string;
  description?: string;
  /**
   * Never grantable to an ADMIN. Marks the self-referential surfaces
   * (admin management, the permission system, break-glass infra).
   */
  superAdminOnly?: true;
  /**
   * Marks a permission whose grant is high-blast-radius. Purely advisory —
   * the editor renders a warning and the audit trail flags it. Does not
   * change enforcement.
   */
  sensitive?: true;
  children?: PermissionNode[];
}

/** A compiled, flattened view of one node. */
export interface CompiledPermission {
  key: string;
  segment: string;
  label: string;
  description?: string;
  /** Dot-path of the parent, or null for a domain root. */
  parent: string | null;
  /** 1 for domain roots. */
  depth: number;
  isLeaf: boolean;
  /** True when this node OR any ancestor is superAdminOnly. */
  superAdminOnly: boolean;
  sensitive: boolean;
  /** Full keys of every descendant (not including self). */
  descendants: string[];
}

// ═══════════════════════════════════════════════════════════════════════
// Reusable action clusters
//
// Most subjects expose the same verbs. These builders keep the tree honest
// (the same verb means the same thing everywhere) and keep this file
// readable — a hand-written 900-line literal drifts within a month.
// ═══════════════════════════════════════════════════════════════════════

const view = (what: string): PermissionNode => ({
  segment: 'view',
  label: 'View',
  description: `Read ${what}.`,
});
const create = (what: string): PermissionNode => ({
  segment: 'create',
  label: 'Create',
  description: `Create ${what}.`,
});
const edit = (what: string): PermissionNode => ({
  segment: 'edit',
  label: 'Edit',
  description: `Modify ${what}.`,
});
const remove = (what: string, sensitive?: true): PermissionNode => ({
  segment: 'delete',
  label: 'Delete',
  description: `Permanently delete ${what}.`,
  ...(sensitive ? { sensitive } : {}),
});
const exportData = (what: string): PermissionNode => ({
  segment: 'export',
  label: 'Export',
  description: `Download ${what} as CSV/XLSX.`,
  sensitive: true,
});

/** view + create + edit + delete, in that order. */
const crud = (what: string, deleteSensitive?: true): PermissionNode[] => [
  view(what),
  create(what),
  edit(what),
  remove(what, deleteSensitive),
];

/**
 * The account-lifecycle cluster shared by candidates and employers. Split
 * from profile editing on purpose: a support agent usually needs
 * `account.view` + `profile.edit` but must NOT be able to delete accounts.
 */
const accountGroup = (who: string): PermissionNode => ({
  segment: 'account',
  label: 'Account',
  description: `Account lifecycle for ${who}.`,
  children: [
    view(`${who} accounts, including contact details and status`),
    {
      segment: 'suspend',
      label: 'Suspend',
      description: `Suspend a ${who} account, blocking sign-in.`,
    },
    {
      segment: 'activate',
      label: 'Activate',
      description: `Lift a suspension and restore ${who} access.`,
    },
    {
      segment: 'deactivate',
      label: 'Deactivate',
      description: `Soft-disable a ${who} account.`,
    },
    {
      segment: 'delete',
      label: 'Delete',
      description: `Permanently erase a ${who} account and its data.`,
      sensitive: true,
    },
    // No `export` node: per-subject exports run through
    // `users.bulk.export` (the bulk endpoint) and `reports.exports.users`.
  ],
});

/**
 * Credential operations. Every one of these can be used to take over an
 * account, so the whole group is sensitive and is deliberately NOT bundled
 * into `account` — a help-desk role gets `account.view` without ever being
 * able to rotate someone's email out from under them.
 */
const credentialsGroup = (who: string): PermissionNode => ({
  segment: 'credentials',
  label: 'Credentials',
  description: `Managed credential changes for ${who} (each step is OTP-verified).`,
  sensitive: true,
  children: [
    {
      segment: 'password',
      label: 'Reset password',
      description: 'Send a reset OTP and set a new password.',
      sensitive: true,
    },
    {
      segment: 'email',
      label: 'Change email',
      description: 'Initiate and confirm an email change.',
      sensitive: true,
    },
    {
      segment: 'mobile',
      label: 'Change mobile',
      description: 'Initiate, confirm or remove the mobile number.',
    },
    {
      segment: 'whatsapp',
      label: 'Change WhatsApp',
      description: 'Verify, change or remove the WhatsApp number.',
    },
    // No `mfa` node: the MFA endpoints (`/users/:id/mfa/*`) are
    // `superAdminOnly` and exist solely to manage ADMIN accounts, which
    // `denyAdminTargets` keeps out of every delegable route anyway.
  ],
});

const sessionsGroup = (who: string): PermissionNode => ({
  segment: 'sessions',
  label: 'Sessions',
  description: `Active device sessions for ${who}.`,
  children: [
    view('active sessions, devices and sign-in locations'),
    {
      segment: 'revoke',
      label: 'Revoke',
      description: 'Force sign-out of one or all sessions.',
    },
  ],
});

// ═══════════════════════════════════════════════════════════════════════
// The tree
// ═══════════════════════════════════════════════════════════════════════

export const PERMISSION_TREE: PermissionNode[] = [
  // ── Users ────────────────────────────────────────────────────────────
  {
    segment: 'users',
    label: 'Users',
    description: 'Candidate and employer account administration.',
    children: [
      {
        segment: 'candidates',
        label: 'Candidates',
        description: 'Job-seeker accounts.',
        children: [
          accountGroup('candidate'),
          credentialsGroup('candidates'),
          sessionsGroup('candidates'),
          {
            segment: 'profile',
            label: 'Profile',
            description: 'The candidate profile record itself.',
            children: [
              view('profile, resume metadata, skills and experience'),
              edit('profile fields on the candidate’s behalf'),
              {
                segment: 'avatar',
                label: 'Manage avatar',
                description: 'Upload or remove the profile photo.',
              },
              {
                segment: 'resume',
                label: 'Access resume',
                description: 'Download the candidate’s resume file.',
                sensitive: true,
              },
              {
                segment: 'contact',
                label: 'View contact fields',
                description:
                  'Reveal the candidate’s private phone and email — the data an employer must spend a CV unlock to see.',
                sensitive: true,
              },
            ],
          },
          {
            segment: 'activity',
            label: 'Activity',
            description: 'What the candidate has done on the platform.',
            children: [
              {
                segment: 'applications',
                label: 'View applications',
                description: 'See every job this candidate applied to.',
              },
              {
                segment: 'verifications',
                label: 'View verifications',
                description: 'See submitted verification requests.',
              },
              {
                segment: 'audit',
                label: 'View audit trail',
                description: 'See the account’s audit-log entries.',
              },
            ],
          },
        ],
      },
      {
        segment: 'employers',
        label: 'Employers',
        description: 'Hiring-side accounts.',
        children: [
          accountGroup('employer'),
          credentialsGroup('employers'),
          sessionsGroup('employers'),
          {
            segment: 'company',
            label: 'Company profile',
            description: 'The company record attached to the employer.',
            children: [
              view('company profile, branding and contact details'),
              edit('company profile fields'),
              {
                segment: 'logo',
                label: 'Manage branding',
                description: 'Upload or remove logo and cover image.',
              },
              {
                segment: 'contact',
                label: 'View contact fields',
                description:
                  'Reveal the private employer contact fields (email, phone) that are stripped from public payloads.',
                sensitive: true,
              },
            ],
          },
          {
            segment: 'activity',
            label: 'Activity',
            description: 'What the employer has done on the platform.',
            children: [
              {
                segment: 'jobs',
                label: 'View posted jobs',
                description: 'See every job this employer posted.',
              },
              {
                segment: 'verifications',
                label: 'View verifications',
                description: 'See submitted verification requests.',
              },
              {
                segment: 'audit',
                label: 'View audit trail',
                description: 'See the account’s audit-log entries.',
              },
            ],
          },
        ],
      },
      {
        segment: 'create',
        label: 'Create user',
        description: 'Provision a new candidate or employer account.',
        sensitive: true,
      },
      {
        segment: 'bulk',
        label: 'Bulk operations',
        description: 'Actions that fan out across many accounts at once.',
        sensitive: true,
        children: [
          {
            segment: 'export',
            label: 'Bulk export',
            description: 'Export a filtered user set to file.',
            sensitive: true,
          },
          {
            segment: 'notify',
            label: 'Bulk notify',
            description: 'Send a notification to many users at once.',
            sensitive: true,
          },
          { segment: 'suspend', label: 'Bulk suspend', description: 'Suspend many accounts.' },
          {
            segment: 'activate',
            label: 'Bulk activate',
            description: 'Reactivate many accounts: lift suspensions and deactivations.',
          },
          {
            segment: 'deactivate',
            label: 'Bulk deactivate',
            description: 'Deactivate many accounts; each is signed out everywhere.',
            sensitive: true,
          },
          {
            segment: 'sign_out',
            label: 'Bulk sign out',
            description: 'Sign many accounts out of every device.',
          },
          {
            segment: 'reset_link',
            label: 'Bulk password reset links',
            description:
              'Email many candidates and employers a one-hour link to set a new password.',
            sensitive: true,
          },
          {
            segment: 'delete',
            label: 'Bulk delete',
            description:
              'Permanently delete many accounts, with the same checks and clean-up as deleting one.',
            sensitive: true,
          },
        ],
      },
      {
        // Excluded from every admin grant by product rule: an admin must not
        // be able to mint, edit or delete a peer or a super-admin.
        segment: 'admins',
        label: 'Admin accounts',
        description: 'Create, edit and remove admin accounts.',
        superAdminOnly: true,
        children: [
          view('admin accounts'),
          create('admin accounts'),
          edit('admin accounts'),
          remove('admin accounts', true),
        ],
      },
    ],
  },

  // ── Candidate data ───────────────────────────────────────────────────
  // The candidate data desk (/super-admin/candidate-data, 9 Nov 2026):
  // search Hire Adda's candidates, choose who and which fields, and take
  // them offline. Every export is in the audit trail with what it held.
  {
    segment: 'candidate_data',
    label: 'Candidate data',
    description: 'Search, preview and export Hire Adda’s candidate data, with their CVs.',
    sensitive: true,
    children: [
      view('candidates on the candidate data desk (search, filters and preview)'),
      {
        segment: 'export',
        label: 'Export',
        description:
          'Download the candidates and fields chosen as CSV, Excel, JSON or PDF (up to 20,000 at a time).',
        sensitive: true,
      },
      {
        segment: 'private',
        label: 'Private details',
        description:
          'See and export contact details (email, phone numbers, address), salary and personal details (date of birth, gender, category, disability).',
        sensitive: true,
      },
      {
        segment: 'cvs',
        label: 'CV bundles',
        description:
          'Download the chosen candidates’ CVs together in one ZIP, as uploaded or watermarked.',
        sensitive: true,
      },
    ],
  },

  // ── Resume insights ──────────────────────────────────────────────────
  // What candidates do with the resume builder and the resume parser
  // (/super-admin/resume-insights, 9 Nov 2026)
  {
    segment: 'resume_insights',
    label: 'Resume insights',
    description:
      'Statistics of the resume builder (previews, resumes generated, templates) and the resume parser, with which candidate did what.',
    children: [
      view('resume builder and parsing statistics, and which candidate did what'),
      exportData('resume builder and parsing activity'),
    ],
  },

  // ── Jobs ─────────────────────────────────────────────────────────────
  {
    segment: 'jobs',
    label: 'Jobs',
    description: 'Job postings across the platform.',
    children: [
      {
        segment: 'listing',
        label: 'Listings',
        description: 'Browsing and reading job posts.',
        // No `export` node: job exports run through `reports.exports.jobs`
        // (report.routes.ts). A second key here would be inert.
        children: [view('all job posts, including drafts and expired')],
      },
      {
        segment: 'moderation',
        label: 'Moderation',
        description: 'Approving, rejecting and policing job content.',
        children: [
          {
            segment: 'approve',
            label: 'Approve',
            description: 'Publish a pending job post.',
          },
          {
            segment: 'reject',
            label: 'Reject',
            description: 'Reject a job post with a reason.',
          },
          { segment: 'flag', label: 'Flag / unflag', description: 'Mark a job for review.' },
          {
            segment: 'delete',
            label: 'Delete',
            description: 'Remove a job post from the platform.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'authoring',
        label: 'Post on behalf',
        description: 'Create and edit jobs for a company, bypassing plan gating.',
        sensitive: true,
        children: [create('a job on behalf of any company'), edit('any job regardless of owner')],
      },
      {
        segment: 'applications',
        label: 'Applications',
        description: 'Candidate applications to job posts.',
        children: [
          view('applications and their pipeline status'),
          {
            segment: 'stats',
            label: 'View statistics',
            description: 'Aggregate application funnel metrics.',
          },
          // No `export` node — application extracts run through `reports.*`.
        ],
      },
    ],
  },

  // ── Verifications ────────────────────────────────────────────────────
  {
    segment: 'verifications',
    label: 'Verifications',
    description: 'Identity, document and employment verification review.',
    children: [
      {
        segment: 'candidate',
        label: 'Candidate verifications',
        children: [
          view('candidate verification requests'),
          { segment: 'approve', label: 'Approve', description: 'Mark a request verified.' },
          { segment: 'reject', label: 'Reject', description: 'Reject with a reason.' },
          {
            segment: 'revoke',
            label: 'Revoke',
            description: 'Withdraw an approval later, with a reason.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'employer',
        label: 'Employer verifications',
        children: [
          view('employer/company verification requests'),
          { segment: 'approve', label: 'Approve', description: 'Mark a request verified.' },
          { segment: 'reject', label: 'Reject', description: 'Reject with a reason.' },
          {
            segment: 'revoke',
            label: 'Revoke',
            description: "Withdraw an approval and take the company's verified badge off.",
            sensitive: true,
          },
        ],
      },
      {
        segment: 'documents',
        label: 'Documents',
        description: 'The uploaded evidence itself.',
        sensitive: true,
        // No separate `download` node: opening a document sends the file
        // (GET /verifications/:id/document), so viewing and downloading are
        // the same act. Splitting them would have promised a distinction the
        // API cannot make. `view` is what the payload redaction checks.
        children: [
          {
            segment: 'view',
            label: 'View documents',
            description: 'Open and download submitted identity and employment documents.',
            sensitive: true,
          },
        ],
      },
    ],
  },

  // ── Moderation ───────────────────────────────────────────────────────
  {
    segment: 'moderation',
    label: 'Moderation',
    description: 'Content policy enforcement.',
    children: [
      {
        segment: 'keywords',
        label: 'Keyword filters',
        description: 'The banned-term list applied to user content.',
        children: [
          view('the moderation keyword list'),
          { segment: 'add', label: 'Add keyword', description: 'Add a term to the filter.' },
          {
            segment: 'remove',
            label: 'Remove keyword',
            description: 'Remove a term from the filter.',
          },
        ],
      },
      // No `queue` node: there is no moderation-queue endpoint. Flagged
      // jobs are actioned through `jobs.moderation.*` and flagged reviews
      // through `reviews.*`; a standalone queue key enforced nothing.
    ],
  },

  // ── Reviews ──────────────────────────────────────────────────────────
  {
    segment: 'reviews',
    label: 'Company reviews',
    description: 'Employer reviews written by candidates.',
    children: [
      view('submitted company reviews'),
      { segment: 'approve', label: 'Approve', description: 'Publish a pending review.' },
      { segment: 'reject', label: 'Reject', description: 'Reject a pending review.' },
      remove('a published review', true),
      {
        segment: 'reports',
        label: 'Abuse reports',
        description: 'Reader reports against a review.',
        // Resolving a report IS moderating the review it targets, which is
        // `reviews.approve` / `.reject` / `.delete` — there is no separate
        // resolve endpoint, so no `resolve` node.
        children: [view('abuse reports filed against reviews')],
      },
      // No `aggregates` node: rating rollups are public data served by the
      // company endpoints, with no admin-only surface to gate.
    ],
  },

  // ── Help desk ────────────────────────────────────────────────────────
  {
    segment: 'support',
    label: 'Help desk',
    description: 'Support tickets and inbound contact messages.',
    children: [
      {
        segment: 'tickets',
        label: 'Support tickets',
        children: [
          view('tickets assigned to you'),
          {
            segment: 'view_all',
            label: 'View all tickets',
            description: 'See every ticket, not just your own assignments.',
          },
          { segment: 'reply', label: 'Reply', description: 'Post a reply to the requester.' },
          {
            segment: 'notes',
            label: 'Internal notes',
            description: 'Read and write notes not visible to the requester.',
          },
          { segment: 'assign', label: 'Assign', description: 'Route a ticket to an agent.' },
          {
            segment: 'status',
            label: 'Change status',
            description: 'Move a ticket through its lifecycle.',
          },
          {
            segment: 'triage',
            label: 'Triage',
            description: "Change a ticket's priority, category, tags and subject.",
          },
          {
            segment: 'merge',
            label: 'Merge duplicates',
            description: 'Fold a duplicate ticket into another one.',
          },
          {
            segment: 'spam',
            label: 'Mark as spam',
            description: 'Close a ticket quietly as spam, or restore it.',
          },
          {
            segment: 'create',
            label: 'Open for someone',
            description: 'Open a ticket on behalf of a caller or an emailer.',
          },
          { segment: 'close', label: 'Close / reopen', description: 'Close or reopen a ticket.' },
          // NOTE: there is deliberately no `delete` here. A ticket-deletion
          // node existed but no `deleteTicket` endpoint has ever been
          // implemented, so it was an inert toggle — the Access Matrix
          // advertised a power that did nothing. Re-add it alongside the
          // endpoint, not before.
        ],
      },
      {
        segment: 'contact',
        label: 'Contact messages',
        description: 'Submissions from the public contact form.',
        // Replies to a contact message are sent from the mailbox, not
        // through an API route, so there is no `respond` node to enforce.
        children: [view('inbound contact-form messages'), remove('a contact message')],
      },
      {
        segment: 'macros',
        label: 'Canned replies',
        description: 'The reply library agents insert from the composer.',
        // Using a canned reply is part of replying (`tickets.reply`).
        children: [
          view('the canned reply library'),
          {
            segment: 'manage',
            label: 'Manage',
            description: 'Create, edit and delete canned replies.',
          },
        ],
      },
      {
        segment: 'automation',
        label: 'Auto-reply rules',
        description: 'Automatic replies and actions on new tickets and replies.',
        children: [
          view('auto-reply rules'),
          {
            segment: 'manage',
            label: 'Manage',
            description: 'Create, edit, switch off and delete rules.',
          },
        ],
      },
      {
        segment: 'settings',
        label: 'Help desk settings',
        description: 'Business hours, service levels, surveys, auto-close and assignment.',
        children: [view('help desk settings'), edit('help desk settings')],
      },
      {
        segment: 'enquiries',
        label: 'Hiring enquiries',
        description: 'Employers asking Hire Adda to help them hire.',
        children: [
          view('hiring enquiries, their details and history'),
          {
            segment: 'manage',
            label: 'Manage',
            description: 'Work enquiries: status, owner, follow-ups, notes, calls and emails.',
          },
        ],
      },
      {
        segment: 'analytics',
        label: 'Support analytics',
        description: 'Ticket volume, SLA and agent performance.',
      },
    ],
  },

  // ── WhatsApp ─────────────────────────────────────────────────────────
  {
    segment: 'whatsapp',
    label: 'WhatsApp',
    description: 'The WhatsApp Business messaging system.',
    children: [
      {
        segment: 'inbox',
        label: 'Inbox',
        description: 'Live conversations with contacts.',
        children: [
          view('conversations and message history'),
          { segment: 'reply', label: 'Reply', description: 'Send a message in a conversation.' },
          {
            segment: 'media',
            label: 'Send media',
            description: 'Attach images, documents and audio to a reply.',
          },
          { segment: 'assign', label: 'Assign', description: 'Assign a conversation to an agent.' },
          {
            segment: 'notes',
            label: 'Conversation notes',
            description: 'Read and write internal notes on a conversation.',
          },
          {
            segment: 'status',
            label: 'Change status',
            description: 'Open, close or mark a conversation read.',
          },
          {
            segment: 'csat',
            label: 'CSAT',
            description: 'Trigger and read satisfaction surveys.',
          },
        ],
      },
      {
        segment: 'contacts',
        label: 'Contacts',
        children: [
          // `view` + `edit` only. Contacts arrive by import or inbound
          // message — there is no create route; blocking is a status set
          // through the same PATCH as any other edit; and deletion is the
          // DPDP `erase` below, which is deliberately its own key.
          view('the WhatsApp contact list'),
          edit('contact details, tags and status'),
          {
            segment: 'import',
            label: 'Import',
            description: 'Bulk-import contacts from CSV/XLSX/vCard.',
          },
          exportData('the contact list'),
          {
            segment: 'platform_users',
            label: 'Platform users',
            description: 'Browse and sync platform accounts into contacts.',
          },
          {
            segment: 'merge',
            label: 'Merge duplicates',
            description:
              'Fold a duplicate contact into another: its history moves over and the number it used is retired. Cannot be undone.',
            sensitive: true,
          },
          {
            segment: 'erase',
            label: 'Erase (DPDP)',
            description: 'Hard-erase a contact and its messages for a data-deletion request.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'templates',
        label: 'Templates',
        children: [
          view('message templates and their approval status'),
          create('a message template for Meta approval'),
          edit('a submitted template (Meta keeps its name and language)'),
          remove('a message template'),
          {
            segment: 'sync',
            label: 'Sync with Meta',
            description: 'Pull template status from Meta.',
          },
          {
            segment: 'analytics',
            label: 'Template analytics',
            description: 'Per-template delivery and read metrics.',
          },
        ],
      },
      {
        segment: 'campaigns',
        label: 'Campaigns',
        children: [
          ...crud('campaigns', true),
          {
            segment: 'send',
            label: 'Send',
            description: 'Launch a campaign to its audience.',
            sensitive: true,
          },
          {
            segment: 'control',
            label: 'Pause / resume / cancel',
            description: 'Control a running campaign.',
          },
          {
            // Large broadcasts wait for sign-off (POST /campaigns/:id/approval)
            segment: 'approve',
            label: 'Approve large broadcasts',
            description: 'Approve or reject a broadcast that needs sign-off before it can be sent.',
            sensitive: true,
          },
          {
            segment: 'analytics',
            label: 'Campaign analytics',
            description: 'Delivery, read and conversion metrics.',
          },
        ],
      },
      {
        segment: 'automation',
        label: 'Automation',
        description: 'Rules that reply without a human.',
        children: [
          {
            segment: 'keyword_rules',
            label: 'Keyword rules',
            description: 'Manage auto-reply keyword triggers.',
          },
          {
            segment: 'canned_replies',
            label: 'Canned replies',
            description: 'Manage saved reply snippets.',
          },
          { segment: 'faqs', label: 'FAQs', description: 'Manage the auto-answer FAQ set.' },
          {
            segment: 'scheduled',
            label: 'Scheduled messages',
            description: 'Manage queued one-off sends.',
          },
          {
            segment: 'bot_flows',
            label: 'Bot flows',
            description: 'Manage multi-step automated conversations.',
          },
          {
            segment: 'rules',
            label: 'Automations',
            description:
              'When something happens to a contact, run steps: tag, set a field, send a message, start a bot, put them on a drip, assign, tell someone, call a webhook.',
          },
          {
            segment: 'flows',
            label: 'WhatsApp Flows',
            description:
              'Build, publish and retire native WhatsApp forms, and read what customers submitted.',
          },
        ],
      },
      {
        segment: 'groups',
        label: 'Groups',
        description:
          'WhatsApp groups made through Meta’s Groups API (numbers with the blue tick): up to 8 people besides the business, who join by invite link.',
        children: [
          view('groups, their members and messages'),
          {
            segment: 'message',
            label: 'Message',
            description: 'Send messages and files to a group, pin them, and read its invite link.',
          },
          {
            segment: 'manage',
            label: 'Manage',
            description:
              'Create, rename and delete groups; reset invite links; let people in or turn them away; remove people.',
          },
        ],
      },
      {
        segment: 'segments',
        label: 'Segments',
        description: 'Saved audience definitions.',
        children: [view('saved segments'), edit('segment definitions')],
      },
      {
        segment: 'suppression',
        label: 'Suppression list',
        children: [
          view('suppressed numbers'),
          edit('the suppression list'),
          exportData('the suppression list'),
        ],
      },
      {
        segment: 'analytics',
        label: 'Analytics',
        children: [
          view('WhatsApp analytics dashboards'),
          exportData('WhatsApp analytics and click-to-WhatsApp ad leads'),
          {
            segment: 'record',
            label: 'Record conversions',
            description: 'Log a campaign conversion event into the funnel dataset.',
          },
        ],
      },
      {
        segment: 'channels',
        label: 'Channels',
        description: 'The connected WhatsApp Business numbers.',
        children: [
          view('channel configuration and health'),
          { segment: 'sync', label: 'Sync', description: 'Refresh channel state from Meta.' },
          {
            segment: 'manage',
            label: 'Manage numbers',
            description:
              'Connect a number or change its token, choose the default sender, register or deregister a number and set its two-step PIN; request a new display name or the blue tick; manage the Flows encryption keys.',
            sensitive: true,
          },
          {
            segment: 'profile',
            label: 'Business profile',
            description:
              "Edit what customers see: the number's profile and photo, ice breakers and commands, catalog and cart, QR codes and chat links, and the welcome messages of click-to-WhatsApp ads.",
          },
        ],
      },
      {
        segment: 'settings',
        label: 'Settings',
        description: 'Business hours, auto-reply behaviour and channel defaults.',
        sensitive: true,
        children: [
          view('WhatsApp settings'),
          edit('WhatsApp settings'),
          {
            segment: 'webhook_events',
            label: 'Webhook events',
            description:
              'Inspect the raw events Meta sent (they carry message content) and reprocess a stuck one.',
          },
          {
            // WhatsApp → Webhooks: Hire Adda's own URLs for the WhatsApp events
            // (services/webhooks/endpoints.ts, the 'whatsapp' scope)
            segment: 'webhooks',
            label: 'Webhooks',
            description:
              "Send WhatsApp events, customers' messages included, to Hire Adda's own systems: add, change, test and remove the URLs, and read what each was sent. A URL stops sending if the person who set it up loses this.",
            sensitive: true,
          },
        ],
      },
    ],
  },

  // ── Email ────────────────────────────────────────────────────────────
  {
    segment: 'email',
    label: 'Email',
    description: 'The campaign email system and reply inbox.',
    children: [
      {
        segment: 'inbox',
        label: 'Reply inbox',
        description: 'Inbound replies to campaigns.',
        children: [
          view('email threads and messages'),
          { segment: 'reply', label: 'Reply', description: 'Send a reply in a thread.' },
          { segment: 'assign', label: 'Assign', description: 'Assign a thread to an agent.' },
          {
            segment: 'notes',
            label: 'Thread notes',
            description: 'Read and write internal notes.',
          },
          { segment: 'status', label: 'Change status', description: 'Open, close or mark read.' },
          {
            segment: 'attachments',
            label: 'Send attachments',
            description: 'Attach files to a reply.',
          },
        ],
      },
      {
        segment: 'mailbox',
        label: 'Webmail',
        description: 'The one-on-one IMAP/SMTP client.',
        sensitive: true,
        children: [
          view('mailbox folders and messages'),
          {
            segment: 'send',
            label: 'Send mail',
            description: 'Compose and send from a connected account.',
          },
          {
            segment: 'accounts',
            label: 'Manage accounts',
            description: 'Add or remove connected IMAP/SMTP accounts.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'contacts',
        label: 'Contacts',
        children: [
          ...crud('email contacts', true),
          {
            segment: 'import',
            label: 'Import',
            description: 'Bulk-import from CSV/XLSX/JSON/vCard.',
          },
          exportData('the contact list'),
          {
            segment: 'bulk',
            label: 'Bulk actions',
            description: 'Tag, re-status, block or delete in bulk.',
            sensitive: true,
          },
          {
            segment: 'platform_users',
            label: 'Platform users',
            description: 'Browse and sync platform accounts into contacts.',
          },
        ],
      },
      {
        segment: 'sets',
        label: 'Contact sets',
        description: 'Frozen, explicitly-membered lists.',
        children: crud('contact sets'),
      },
      {
        segment: 'segments',
        label: 'Segments',
        description: 'Dynamic, filter-backed audiences.',
        children: [view('saved segments'), edit('segment definitions')],
      },
      {
        segment: 'templates',
        label: 'Templates',
        children: [
          ...crud('email templates', true),
          {
            segment: 'versions',
            label: 'Version history',
            description: 'View and restore template versions.',
          },
          {
            segment: 'preview',
            label: 'Preview',
            description: 'Render a template with sample data.',
          },
          {
            segment: 'test_send',
            label: 'Test send',
            description: 'Send a one-off test to yourself.',
          },
        ],
      },
      {
        segment: 'campaigns',
        label: 'Campaigns',
        children: [
          ...crud('campaigns', true),
          {
            segment: 'send',
            label: 'Send',
            description: 'Launch a campaign to its audience.',
            sensitive: true,
          },
          {
            segment: 'control',
            label: 'Pause / resume / cancel',
            description: 'Control a running campaign.',
          },
          {
            segment: 'test_send',
            label: 'Test send',
            description: 'Send a test copy before launching.',
          },
          {
            segment: 'analytics',
            label: 'Campaign analytics',
            description: 'Open, click and conversion metrics.',
          },
          {
            segment: 'recipients',
            label: 'Recipients',
            description: 'Inspect and export the recipient roster.',
          },
          {
            segment: 'archive',
            label: 'Archive',
            description: 'Soft-archive a finished campaign.',
          },
        ],
      },
      {
        segment: 'senders',
        label: 'Sending identities',
        description: 'From-addresses and their domain verification.',
        sensitive: true,
        children: [
          ...crud('sending identities'),
          { segment: 'verify', label: 'Verify', description: 'Run domain/DKIM verification.' },
        ],
      },
      {
        segment: 'suppression',
        label: 'Suppression list',
        children: [view('suppressed addresses'), edit('the suppression list')],
      },
      {
        segment: 'unsubscribes',
        label: 'Unsubscribes',
        children: [view('unsubscribe records'), edit('unsubscribe records')],
      },
      {
        segment: 'automation',
        label: 'Automation',
        children: [
          {
            segment: 'rules',
            label: 'Inbound rules',
            description: 'Keyword rules applied to inbound replies.',
          },
          {
            segment: 'canned_replies',
            label: 'Canned replies',
            description: 'Manage saved reply snippets.',
          },
          {
            segment: 'scheduled',
            label: 'Scheduled messages',
            description: 'Manage queued one-off sends.',
          },
          // No `autoreply` node: the welcome/away responder is configured
          // entirely inside the email settings document, so it is governed by
          // `email.settings.edit` — the only route that can change it.
        ],
      },
      {
        segment: 'analytics',
        label: 'Analytics',
        children: [view('email analytics dashboards'), exportData('analytics data')],
      },
      {
        segment: 'bulk_jobs',
        label: 'Bulk jobs',
        description: 'Offloaded bulk operations and their undo snapshots.',
        children: [
          view('bulk job progress'),
          { segment: 'undo', label: 'Undo', description: 'Roll back a completed bulk operation.' },
        ],
      },
      {
        segment: 'settings',
        label: 'Settings',
        description: 'Business hours, auto-reply and deliverability defaults.',
        sensitive: true,
        children: [view('email settings'), edit('email settings')],
      },
    ],
  },

  // ── Billing ──────────────────────────────────────────────────────────
  {
    segment: 'billing',
    label: 'Billing centre',
    description: 'Payments, plans, invoices and revenue operations.',
    sensitive: true,
    children: [
      {
        segment: 'dashboard',
        label: 'Financial dashboard',
        description: 'Revenue, MRR and collection overview.',
      },
      {
        segment: 'orders',
        label: 'Orders',
        children: [
          // No `export` or `notes` node: the orders API is list/detail plus
          // force-cancel and mark-paid. Order exports run through
          // `reports.*`, and there is no order-annotation endpoint or column.
          view('orders and their payment state'),
          { segment: 'cancel', label: 'Cancel', description: 'Cancel an unpaid or pending order.' },
        ],
      },
      {
        segment: 'transactions',
        label: 'Transactions',
        children: [view('payment transactions')],
      },
      {
        segment: 'subscriptions',
        label: 'Subscriptions',
        // Subscribers pause / resume / cancel their own subscription on
        // /billing/subscriptions/:id/*; `pause` and `cancel` gate the admin
        // routes that do it to a customer's subscription.
        children: [
          view('subscriptions and their billing cycle'),
          {
            segment: 'pause',
            label: 'Pause / resume',
            description: "Pause or resume a customer's subscription.",
          },
          {
            segment: 'cancel',
            label: 'Cancel',
            description: "Cancel a customer's subscription, at cycle end or immediately.",
            sensitive: true,
          },
        ],
      },
      {
        segment: 'invoices',
        label: 'Invoices',
        children: [
          // Admin invoice routes are list, void and regenerate. PDF download
          // is the CUSTOMER's own /me/invoices/:id/pdf, and invoices are
          // emailed automatically on issue — neither is a delegable action.
          // Since 23 Nov 2026 view also covers GST invoice requests and the
          // month's GST return, and regenerate re-issues an invoice with the
          // customer's GSTIN (a credit note and a new invoice).
          view('issued invoices, credit notes, GST invoice requests and the monthly GST return'),
          {
            segment: 'regenerate',
            label: 'Regenerate',
            description:
              "Rebuild or void an invoice document, or re-issue one with the customer's GSTIN.",
            sensitive: true,
          },
        ],
      },
      {
        segment: 'refunds',
        label: 'Refunds',
        sensitive: true,
        children: [
          view('refunds and refund requests'),
          {
            segment: 'approve',
            label: 'Approve',
            description: 'Approve a refund request.',
            sensitive: true,
          },
          { segment: 'reject', label: 'Reject', description: 'Reject a refund request.' },
          {
            segment: 'process',
            label: 'Process',
            description: 'Execute the refund against the gateway.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'settlements',
        label: 'Settlements',
        children: [view('gateway settlements')],
      },
      {
        segment: 'disputes',
        label: 'Disputes',
        // View only: dispute evidence is submitted in the Razorpay
        // dashboard, not through this API.
        children: [view('chargebacks and disputes')],
      },
      {
        segment: 'plans',
        label: 'Plan catalogue',
        sensitive: true,
        children: [
          // No `delete`: retiring a plan is `archive` (below). Hard-deleting
          // one would orphan every order that referenced it, so no endpoint
          // does it.
          view('the plan catalogue'),
          create('a plan'),
          edit('plan pricing and features'),
          {
            segment: 'publish',
            label: 'Publish',
            description: 'Make a plan version live.',
            sensitive: true,
          },
          {
            segment: 'archive',
            label: 'Archive',
            description: 'Retire a plan from the catalogue.',
          },
        ],
      },
      {
        segment: 'coupons',
        label: 'Coupons',
        children: [
          ...crud('coupons', true),
          {
            segment: 'analytics',
            label: 'Coupon analytics',
            description: 'Redemption and revenue impact.',
          },
        ],
      },
      {
        segment: 'quotes',
        label: 'Quote requests',
        children: [
          view('enterprise quote requests'),
          { segment: 'respond', label: 'Respond', description: 'Send a custom offer.' },
          { segment: 'convert', label: 'Convert', description: 'Turn a quote into an order.' },
        ],
      },
      {
        segment: 'fraud',
        label: 'Fraud queue',
        sensitive: true,
        children: [
          view('fraud signals and flagged payments'),
          { segment: 'resolve', label: 'Resolve', description: 'Clear or uphold a fraud signal.' },
          // No `rules` node: the fraud RULESET is what the Billing Settings
          // page edits, so it is governed by `billing.settings.{view,edit}`.
          // A second key for the same two routes would have meant one of the
          // pair always enforcing nothing.
        ],
      },
      {
        segment: 'entitlements',
        label: 'Entitlements & credits',
        sensitive: true,
        children: [
          view('entitlements, credits and quota balances'),
          {
            segment: 'grant',
            label: 'Grant',
            description: 'Award credits or an entitlement manually.',
            sensitive: true,
          },
          {
            segment: 'revoke',
            label: 'Revoke',
            description: 'Withdraw an entitlement.',
            sensitive: true,
          },
          // No `adjust`: the entitlement API grants and revokes. A balance
          // correction is a grant of the delta or a revoke — both covered.
        ],
      },
      {
        segment: 'ledger',
        label: 'Billing ledger',
        children: [view('the double-entry billing ledger')],
      },
      {
        segment: 'webhooks',
        label: 'Gateway webhooks',
        children: [
          view('Razorpay webhook events'),
          {
            segment: 'replay',
            label: 'Replay',
            description: 'Re-process a webhook event.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'audit',
        label: 'Billing audit',
        description: 'The billing-specific audit trail.',
      },
      {
        segment: 'settings',
        label: 'Billing settings',
        description: 'Tax, invoicing and gateway configuration.',
        sensitive: true,
        children: [view('billing settings'), edit('billing settings')],
      },
    ],
  },

  // ── Vendors ──────────────────────────────────────────────────────────
  {
    segment: 'vendors',
    label: 'Vendors',
    description: 'Recruitment-partner directory and moderation.',
    children: [
      view('the vendor directory and individual vendor profiles'),
      {
        segment: 'verify',
        label: 'Verify / unverify',
        description: 'Toggle a vendor’s verified badge.',
      },
      {
        segment: 'visibility',
        label: 'Manage visibility',
        description: 'Show or hide a vendor from the public directory.',
      },
      {
        segment: 'reviews',
        label: 'Vendor reviews',
        children: [
          // There is no separate list ROUTE — reviews ride inside the vendor
          // detail payload, each carrying the reviewer's id, email and name.
          // So this gates the FIELD, not a route: `vendors.view` means "read
          // the vendor's own profile", which is not the same disclosure as
          // "read the identities of everyone who reviewed them".
          view('vendor reviews, including reviewer identity'),
          remove('a vendor review', true),
        ],
      },
      {
        segment: 'leads',
        label: 'View leads',
        description:
          'Reveal the hiring requirements routed to vendors and the employers vendors connected with — including the employer’s identity and email — on a vendor’s page, the vendor activity page and an employer’s Vendors tab.',
        sensitive: true,
      },
      {
        segment: 'placements',
        label: 'Recorded hires',
        description:
          'Remove a hire an employer recorded through a vendor (a fake or mistaken one), or put it back. Hires show on the vendor’s public profile and rank it in matching.',
      },
      {
        segment: 'analytics',
        label: 'Vendor analytics',
        description: 'Directory and lead-flow metrics.',
      },
    ],
  },

  // ── Assisted hiring ──────────────────────────────────────────────────
  {
    segment: 'assisted_hiring',
    label: 'Assisted hiring',
    description: 'The done-for-you sourcing service queue.',
    children: [
      view('the assisted-hiring request queue'),
      { segment: 'claim', label: 'Claim', description: 'Take ownership of a request.' },
      {
        segment: 'assign',
        label: 'Assign',
        description: 'Give a request to a specialist, or take it off them.',
      },
      {
        segment: 'edit',
        label: 'Edit brief',
        description: "Write or correct a request's requirement brief.",
      },
      {
        segment: 'workflow',
        label: 'Workflow',
        description: 'Move a request through its stages.',
        children: [
          {
            segment: 'schedule_call',
            label: 'Schedule call',
            description: 'Book or move the requirement call, and record how it went.',
          },
          { segment: 'start', label: 'Start sourcing', description: 'Begin the sourcing stage.' },
          {
            segment: 'deliver',
            label: 'Deliver',
            description: 'Send matched profiles to the employer.',
          },
          { segment: 'complete', label: 'Complete', description: 'Close a fulfilled request.' },
          { segment: 'cancel', label: 'Cancel', description: 'Cancel a request.' },
          {
            segment: 'extend',
            label: 'Extend validity',
            description: 'Give a request more days, with a reason the employer sees.',
          },
        ],
      },
      {
        segment: 'profiles',
        label: 'Matched profiles',
        children: [
          { segment: 'add', label: 'Add profile', description: 'Attach a candidate to a request.' },
          {
            segment: 'edit',
            label: 'Edit profile',
            description: "Change, reorder or upload the CV of a profile before it's delivered.",
          },
          {
            segment: 'remove',
            label: 'Remove profile',
            description: 'Detach a candidate from a request.',
          },
        ],
      },
      {
        segment: 'notes',
        label: 'Internal notes',
        description: "Write notes on a request (the employer doesn't see them).",
      },
      {
        segment: 'messages',
        label: 'Message the employer',
        description: "Send a message on a request to the employer's team.",
      },
      {
        segment: 'job_post',
        label: 'Job post',
        description:
          'Link the job post set up for a request (posting one also needs Jobs → Authoring → Create).',
      },
      {
        segment: 'create',
        label: 'Open requests',
        description: 'Open a request for a company without an order (complimentary, enterprise).',
      },
      {
        segment: 'settings',
        label: 'Settings',
        description: 'Change the service-level targets, reminders and delivery options.',
      },
    ],
  },

  // ── Curated listings ─────────────────────────────────────────────────
  {
    segment: 'curated_listings',
    label: 'Curated listings',
    description: 'Hand-picked job collections surfaced on the public site.',
    children: [
      ...crud('curated listings'),
      { segment: 'reorder', label: 'Reorder', description: 'Change the display order.' },
      // No `publish` node: visibility is a field on the listing, changed
      // through the same PATCH as any other field — `curated_listings.edit`.
    ],
  },

  // ── Suggestion lists (11 Nov 2026) ───────────────────────────────────
  // The values every typed field suggests and the contextual lists the
  // forms show first (/super-admin/suggestions, services/suggestions).
  {
    segment: 'suggestions',
    label: 'Suggestion lists',
    description:
      'The lists behind every typed field (skills, places, job titles, schools, companies…) and the contextual lists the forms show first.',
    children: [
      view('every suggestion list, its entries, who uses each entry and its history'),
      {
        segment: 'review',
        label: 'Review',
        description:
          'Approve what people added (offered to everyone), reject it (offered to no one) or send it back to review.',
      },
      {
        segment: 'edit',
        label: 'Edit',
        description:
          'Add entries, rename them, pin them, merge spellings or undo a merge, and edit the contextual lists.',
      },
      remove('suggestion-list entries nothing uses'),
      {
        segment: 'records',
        label: 'Change records',
        description:
          'When merging or renaming, also change the old spelling in the candidate profiles, companies and jobs that hold it.',
        sensitive: true,
      },
      {
        segment: 'rebuild',
        label: 'Rebuild',
        description: 'Read every profile, company and open job again and rebuild the lists now.',
      },
    ],
  },

  // ── Webhooks and API keys (/super-admin/webhooks, services/webhooks) ──
  // Every company's webhook URLs and API keys. The /webhooks routes stay a
  // self-service surface (see the note further down): this node is the
  // staff page's.
  {
    segment: 'integrations',
    label: 'Webhooks and API keys',
    description:
      "Every company's webhook URLs and API keys: how each URL is doing, its deliveries, and the limits they work within.",
    children: [
      view("every company's webhook URLs, their deliveries' outcomes and the API keys"),
      {
        segment: 'payloads',
        label: 'What was sent',
        description:
          'Read what a delivery sent. Application messages hold candidates’ names and contact details.',
        sensitive: true,
      },
      {
        segment: 'manage',
        label: 'Switch off and resend',
        description:
          "Switch a company's webhook URL off (the company can't switch it back on, and is told why) or on again, send a delivery again, and revoke an API key. Also needed to keep a webhook URL of your own for the platform's events (every company's), which stops sending if you lose it.",
      },
      {
        segment: 'settings',
        label: 'Limits',
        description:
          'The limits every company works within: URLs and keys per company, requests a minute, retries and how long deliveries are kept.',
      },
    ],
  },

  // ── Career stage (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md §9.2) ──
  {
    segment: 'career_stage',
    label: 'Career stage',
    description:
      'The features for freshers and experienced candidates: their content and their settings.',
    children: [
      {
        segment: 'content',
        label: 'Career content',
        description: 'Project briefs and first-job interview questions for candidates.',
        children: [
          view('career content'),
          edit('career content (write, change, delete drafts, load the drafts)'),
          {
            segment: 'approve',
            label: 'Approve',
            description:
              'Approve content so candidates see it, archive it, or take it back to a draft.',
          },
        ],
      },
      {
        segment: 'settings',
        label: 'Settings',
        description:
          'A switch per feature, the jobs a pay figure needs, how long numbers are kept, walk-in distance.',
        children: [view('career-stage settings'), edit('career-stage settings')],
      },
    ],
  },

  // ── Community feed (30 Nov 2026; docs/community-feed/PLAN.md 6.10) ──
  {
    segment: 'community',
    label: 'Community feed',
    description:
      'The public feed of hiring requirements and posts that staff write. It has no link to the companies, candidates or jobs on Hire Adda.',
    children: [
      {
        segment: 'posts',
        label: 'Posts',
        description: 'Posts in every list: Feed, Drafts, Scheduled, Archive and Trash.',
        children: [
          view('every list, post and count, with the posts’ contact details'),
          {
            segment: 'create',
            label: 'Write',
            description:
              'Write drafts and change their own posts, upload photos and files, use smart fill, and copy posts.',
          },
          {
            segment: 'edit',
            label: 'Edit anyone’s',
            description:
              'Edit anyone’s posts, including their publisher, labels and contact details, and restore earlier versions.',
          },
          {
            segment: 'publish',
            label: 'Publish',
            description:
              'Post, schedule, change times, archive, unarchive, close, reopen, pin and move to top. Also needed to save changes to a live or scheduled post.',
          },
          {
            segment: 'delete',
            label: 'Delete',
            description: 'Move posts to Trash, restore them, and delete them for good.',
            sensitive: true,
          },
          {
            segment: 'export',
            label: 'Export',
            description:
              'Download lists as CSV. Contact details are included only if they’re chosen.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'bulk',
        label: 'Bulk Post',
        description:
          'Make many posts from files or pasted text. Publishing or scheduling them also needs Posts › Publish.',
      },
      {
        segment: 'publishers',
        label: 'Publishers',
        children: [
          {
            segment: 'manage',
            label: 'Manage',
            description:
              'Add, edit and remove saved publishers. The default one is changed in Settings.',
          },
        ],
      },
      {
        segment: 'reports',
        label: 'Reports',
        description: 'Posts visitors reported, and requests to remove details.',
        children: [
          {
            segment: 'view',
            label: 'View',
            description: 'Read reports. Reporters’ email addresses also need Resolve.',
          },
          {
            segment: 'resolve',
            label: 'Resolve',
            description:
              'Handle reports and removal requests, and the list of contact details not to post again. Changing the post also needs its own permission.',
          },
        ],
      },
      {
        segment: 'insights',
        label: 'Insights',
        children: [view('the feed’s results over time')],
      },
      {
        segment: 'settings',
        label: 'Settings',
        description:
          'The page’s on/off switch, the default publisher, limits, end dates, safety and search engines.',
        children: [view('the feed’s settings'), edit('the feed’s settings')],
      },
    ],
  },

  // ── Resume watermark ─────────────────────────────────────────────────
  {
    segment: 'resume_watermark',
    label: 'Resume watermark',
    description: 'On- and off-platform resume watermarking.',
    sensitive: true,
    children: [
      {
        segment: 'config',
        label: 'Configuration',
        children: [view('watermark defaults'), edit('watermark defaults')],
      },
      {
        segment: 'on_platform',
        label: 'On-platform resumes',
        sensitive: true,
        children: [
          view('platform candidate resumes eligible for watermarking'),
          {
            segment: 'download',
            label: 'Download',
            description: 'Download a watermarked resume.',
            sensitive: true,
          },
          {
            segment: 'bulk_download',
            label: 'Bulk download',
            description: 'Download many watermarked resumes at once.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'off_platform',
        label: 'Off-platform candidates',
        children: [
          ...crud('off-platform candidate records', true),
          {
            segment: 'upload',
            label: 'Upload resume',
            description: 'Attach a resume file to an off-platform candidate.',
          },
          {
            segment: 'download',
            label: 'Download',
            description: 'Download a watermarked resume.',
            sensitive: true,
          },
          {
            segment: 'bulk_download',
            label: 'Bulk download',
            description: 'Download many watermarked resumes at once.',
            sensitive: true,
          },
        ],
      },
    ],
  },

  // ── Follow graph ─────────────────────────────────────────────────────
  {
    segment: 'follows',
    label: 'Follow graph',
    description: 'Who follows which company.',
    children: [
      view('follow relationships and per-company follower lists'),
      {
        segment: 'stats',
        label: 'View statistics',
        description: 'Aggregate follow-graph metrics.',
      },
      // No `export` node — the follow graph has no export endpoint.
    ],
  },

  // ── Teams ────────────────────────────────────────────────────────────
  {
    segment: 'teams',
    label: 'Employer teams',
    description:
      "Companies' teams: members, roles and permissions, invitations, requests to join and their history.",
    children: [
      view('employer teams, their members, invitations, requests to join and history'),
      {
        segment: 'manage',
        label: 'Manage members',
        description:
          "Change a member's role, permissions or title, suspend and reactivate members, withdraw invitations and lift blocks on people asking to join. The member and the company's owner are told.",
        sensitive: true,
      },
      {
        segment: 'revoke',
        label: 'Revoke member',
        description: 'Force-remove a seat from a team.',
        sensitive: true,
      },
      {
        segment: 'transfer',
        label: 'Change owner',
        description:
          "Move a company, with its plan, credits and billing history, to another active member when its owner has left or can't be reached.",
        sensitive: true,
      },
    ],
  },

  // ── Company claims ───────────────────────────────────────────────────
  {
    segment: 'company_claims',
    label: 'Company claims',
    description:
      'Claims by people who represent a company listed on Hire Adda: an unclaimed profile, or a registered company that is not verified.',
    children: [
      view('company claims, the claimants and their details'),
      {
        segment: 'documents',
        label: 'View documents',
        description:
          "Open claimants' GST, PAN, authorisation and identity documents. Each opening is logged.",
        sensitive: true,
      },
      {
        segment: 'decide',
        label: 'Decide claims',
        description:
          'Approve, reject or ask for more information. An approved claim hands the company, verified, to the claimant.',
        sensitive: true,
      },
    ],
  },

  // ── Company integrity ────────────────────────────────────────────────
  {
    segment: 'company_integrity',
    label: 'Company integrity',
    description:
      'Duplicate and impersonating companies: the cases the checks, the nightly sweep and reports open, and what is done about them.',
    children: [
      view('integrity cases, the companies in them and the evidence'),
      {
        segment: 'decide',
        label: 'Decide cases',
        description:
          'Dismiss or resolve cases, add notes, change severity, merge unclaimed pages, open cases and ask the GST registry.',
        sensitive: true,
      },
      {
        segment: 'restrict',
        label: 'Hold and restrict companies',
        description:
          "Hold a company for review, or restrict it: its jobs pause, it leaves search and nothing new goes live. Suspending the owner's account also needs the employer-suspend grant.",
        sensitive: true,
      },
      {
        segment: 'blocklist',
        label: 'Manage the blocklist',
        description:
          'Block GSTINs, PANs, CINs, LLPINs, domains, emails and names from new companies, or protect brand names.',
        sensitive: true,
      },
      {
        segment: 'settings',
        label: 'Integrity settings',
        description: 'How strict the registration checks are, who is alerted, the nightly sweep.',
        sensitive: true,
      },
    ],
  },

  // ── Analytics ────────────────────────────────────────────────────────
  {
    segment: 'analytics',
    label: 'Analytics',
    description: 'Platform-wide metrics and dashboards.',
    children: [
      {
        segment: 'overview',
        label: 'Overview',
        description:
          'The Analytics page: its overview, how much every feature is used and the messages sent. The other tabs go by the permission of what they show. Also the sign-ups and applications on the dashboard.',
      },
      {
        segment: 'users',
        label: 'User analytics',
        description:
          'The Candidates and Employers tabs of the Analytics page: who joins, how far they get, who comes back and who they are.',
      },
      {
        segment: 'jobs',
        label: 'Job analytics',
        description:
          'The Jobs tab of the Analytics page: what is open, what arrives and closes, and what it pays.',
      },
      {
        segment: 'applications',
        label: 'Application analytics',
        description:
          'The Applications tab of the Analytics page: applications here and on employers’ own sites, how fast they are answered and what follows.',
      },
      // No `revenue` node: the Analytics page's Money tab goes by
      // `billing.dashboard`, as every figure of money does.
      {
        segment: 'live',
        label: 'Live counters',
        description: 'Who is on the site at this moment (the staff dashboard).',
      },
      {
        segment: 'trending',
        label: 'Trending',
        description: 'Trending searches and job categories.',
      },
      {
        segment: 'search',
        label: 'Search insights',
        description:
          'What people search for and open, what finds nothing, where searches go wrong, what turns into applications, and the search engine’s slowest searches (/super-admin/search-insights). Aggregates only, never who searched.',
      },
      {
        segment: 'shares',
        label: 'Job shares',
        description:
          'Every shared job link and what followed (/super-admin/job-shares): who shared which job and where, how often each link was opened and by whom, and the sign-ups, saves and applications that came after.',
      },
      {
        segment: 'conversions',
        label: 'Conversions & tracking',
        description:
          'Conversions, funnels and the steps people leave them at (sign-up, onboarding, posting a job, checkout, applying), forms, events, traffic sources and campaigns, and which tags load (/super-admin/conversions); and the visitor analytics there: traffic, pages and how they grow or fall, landing pages, journeys, the buttons and links that lead to sign-up, sign-in, enquiries and contact, heatmaps, where visitors are, the problems they hit, campaign links and what needs attention. Aggregates only, never who did what.',
      },
      {
        segment: 'journeys',
        label: 'Visitor journeys, one by one',
        description:
          'Single visits at /super-admin/conversions (Visits): the pages in order with the time on each, what was clicked to get there, the source, place, device and the conversions made. Never who made them (no account, name or email), but more detail than the aggregates.',
        sensitive: true,
      },
      {
        segment: 'manage',
        label: 'Manage visitor analytics',
        description:
          'Acknowledge, snooze and resolve the visitor analytics’ alerts (Needs attention) and make, change, archive and delete campaign links (/super-admin/conversions). Every change is audited.',
      },
      {
        segment: 'agents',
        label: 'AI agents',
        description:
          'What AI agents ask of the website’s agent features (/super-admin/ai-agents): searches, pages read as Markdown, MCP calls and the discovery files; which agents ask, what they got, fallbacks and their reasons, tokens saved, speed, a live view and the events themselves, with CSV export. Reading or exporting the events list is in the audit trail.',
      },
      // No `export` node: downloads are gated by `reports.exports.*`, the
      // Analytics page's own by `reports.exports.analytics`.
    ],
  },

  // ── Reports ──────────────────────────────────────────────────────────
  {
    segment: 'reports',
    label: 'Reports & exports',
    description: 'Ad-hoc and scheduled data exports.',
    sensitive: true,
    children: [
      view('available report datasets'),
      {
        segment: 'preview',
        label: 'Preview',
        description: 'Render a report before generating it.',
      },
      {
        segment: 'generate',
        label: 'Generate',
        description: 'Run a report and produce a file.',
        sensitive: true,
      },
      {
        segment: 'exports',
        label: 'Canned exports',
        sensitive: true,
        children: [
          {
            segment: 'users',
            label: 'Export users',
            description: 'Full user export to Excel.',
            sensitive: true,
          },
          {
            segment: 'jobs',
            label: 'Export jobs',
            description: 'Full job export to Excel.',
            sensitive: true,
          },
          { segment: 'analytics', label: 'Export analytics', description: 'Analytics PDF export.' },
        ],
      },
      {
        segment: 'jobs_monitor',
        label: 'Export job monitor',
        description: 'Track and cancel running export jobs.',
        children: [
          view('running and completed export jobs'),
          { segment: 'cancel', label: 'Cancel', description: 'Abort a running export job.' },
        ],
      },
    ],
  },

  // ── Platform ─────────────────────────────────────────────────────────
  {
    segment: 'platform',
    label: 'Platform',
    description: 'Infrastructure, configuration and operational tooling.',
    sensitive: true,
    children: [
      {
        segment: 'audit_logs',
        label: 'Audit logs',
        // The trail itself never changes through the app: these keys open
        // reading it, taking it out, its data-access entries, and its upkeep
        // (backend/src/audit, 6 Nov 2026).
        children: [
          view('the platform audit trail'),
          {
            segment: 'export',
            label: 'Export',
            description:
              'Download the audit trail, or any part of it, as CSV or JSON. Every export is itself audited.',
            sensitive: true,
          },
          {
            segment: 'view_sensitive',
            label: 'See data-access entries',
            description:
              "See who viewed, downloaded or exported people's data (the Data access category).",
            sensitive: true,
          },
          {
            segment: 'manage',
            label: 'Manage',
            description:
              'Change how long entries are kept, place and release legal holds, restore archives, set alerts and streaming, and run integrity checks.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'feature_flags',
        label: 'Feature flags',
        sensitive: true,
        // Read-only: the flags API exposes no write route. Flag VALUES live
        // in SystemConfig and are changed through `platform.system_config.edit`.
        children: [view('feature flags and their rollout state')],
      },
      {
        segment: 'system_config',
        label: 'System configuration',
        sensitive: true,
        children: [view('system configuration values'), edit('system configuration values')],
      },
      {
        segment: 'tracking',
        label: 'Tags & conversion settings',
        description:
          'The Google Ads account and conversion labels, LinkedIn and X conversion ids, Meta Conversions API, GA4 server events, a switch per tag and how long tracking events are kept (/super-admin/conversions → Tags & settings).',
        sensitive: true,
        children: [view('tag and conversion settings'), edit('tag and conversion settings')],
      },
      // No `maintenance` node: the switch is the `maintenanceMode` entry in
      // SystemConfig, read publicly via /feature-flags/client and written
      // through PATCH /super-admin/config — i.e. `platform.system_config.*`
      // already governs it, and a second pair of keys enforced nothing.
      {
        segment: 'email_templates',
        label: 'Transactional templates',
        description: 'The system email templates (not campaigns).',
        children: [
          view('transactional email templates'),
          {
            segment: 'preview',
            label: 'Preview',
            description: 'Render a template with sample data.',
          },
          {
            segment: 'test_send',
            label: 'Test send',
            description: 'Send a template to a test address.',
          },
        ],
      },
      // No `webhooks` node: /webhooks is a SELF-SERVICE surface — every
      // handler scopes to the caller (an employer's company, or an admin's
      // own platform endpoints), so an admin there manages only their own
      // endpoints. Platform-wide webhook administration is the staff page's
      // `integrations.*` node (/super-admin/webhooks, 11 Nov 2026). (Razorpay's
      // inbound events are separate, under `billing.webhooks.*`.)
      //
      // An admin's own platform endpoint still receives EVERY company's events,
      // so since 13 Nov an admin needs `integrations.manage` to keep one: checked
      // in the controller for staff only (controllers/webhook.controller.ts),
      // and again when each message goes out (services/webhooks/access.ts), so
      // an admin who loses it stops receiving. The WhatsApp events are not
      // here at all: they are Hire Adda's own, on WhatsApp → Webhooks
      // (`whatsapp.settings.webhooks`).
      //
      // Stronger reason it can never come back as-is: the router admits
      // EMPLOYER, and `requirePermission` denies any non-ADMIN outright
      // (require-permission.ts — `if (req.user.role !== 'ADMIN') return
      // next(denial(keys))`). Attaching a permission to these routes would
      // 403 every employer managing their own webhook. The node was not
      // merely unwired, it was UNWIREABLE on the endpoint it named.
      // No `security` node: session listing and revocation are per-USER and
      // already gated by `users.{candidates,employers}.sessions.{view,revoke}`
      // through `requireSubjectPermission`. A parallel platform-wide trio
      // named nothing the routes actually check.
      // ── Break-glass infrastructure: SUPER_ADMIN only ──
      {
        segment: 'queues',
        label: 'Job queues',
        description: 'The Bull Board queue monitor — can drain and retry live jobs.',
        superAdminOnly: true,
      },
      {
        segment: 'kafka',
        label: 'Kafka',
        description: 'Event stream viewer, dead-letter queue and replay.',
        superAdminOnly: true,
        children: [
          view('recent Kafka events'),
          { segment: 'dlq', label: 'Dead-letter queue', description: 'Inspect failed events.' },
          { segment: 'replay', label: 'Replay', description: 'Re-emit events into the stream.' },
        ],
      },
    ],
  },

  // ── External jobs engine (external-jobs-free-routes-scope.md §3.10) ──
  // The master switch (engine state), hide-all, purge, credential edits, the
  // notice template and global settings are super-admin only.
  {
    segment: 'external_jobs',
    label: 'External jobs',
    description:
      'The external jobs engine: routes, sources, schedules, the warehouse, moderation, live external jobs, employer notices and reports.',
    sensitive: true,
    children: [
      {
        segment: 'overview',
        label: 'Overview',
        children: [view('the engine overview, KPIs and source health')],
      },
      {
        segment: 'engine',
        label: 'Engine state',
        description: 'Start, pause, resume or stop the engine, and hide every external job.',
        superAdminOnly: true,
      },
      {
        segment: 'routes',
        label: 'Routes',
        children: [
          ...crud('routes and their defaults', true),
          {
            segment: 'pause',
            label: 'Pause / resume',
            description: 'Pause or resume a route and everything under it.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'sources',
        label: 'Sources',
        children: [
          ...crud('job sources, their mediums and policies', true),
          {
            segment: 'licence',
            label: 'Licence',
            description: "Edit a source's legal basis, licence reference and dates.",
            sensitive: true,
          },
          {
            segment: 'credentials',
            label: 'Credentials',
            description: "Set or rotate a source's credentials and push API key.",
            superAdminOnly: true,
          },
          {
            segment: 'run',
            label: 'Run',
            description: 'Test a connection, dry run, run now and backfill.',
          },
          {
            segment: 'lifecycle',
            label: 'Lifecycle',
            children: [
              {
                segment: 'pause',
                label: 'Pause / resume',
                description: 'Pause or resume a source.',
              },
              {
                segment: 'hide',
                label: 'Hide',
                description: 'Soft-hide every job from a source.',
                sensitive: true,
              },
              {
                segment: 'purge',
                label: 'Purge',
                description: "Close and purge a source's jobs.",
                superAdminOnly: true,
              },
            ],
          },
        ],
      },
      {
        segment: 'boards',
        label: 'Boards',
        children: [
          view('boards found by discovery'),
          edit('board cadence and contacts'),
          {
            segment: 'approve',
            label: 'Approve / reject',
            description: 'Approve a candidate board (starting its notice period) or reject it.',
          },
        ],
      },
      {
        segment: 'schedules',
        label: 'Schedules',
        children: [
          view('operation schedules and one-time runs'),
          edit('operation schedules and one-time runs'),
        ],
      },
      {
        segment: 'runs',
        label: 'Runs and logs',
        children: [
          view('run history and issues'),
          { segment: 'retry', label: 'Re-run', description: 'Re-run a failed or partial run.' },
          {
            segment: 'decide',
            label: 'Confirm suspect runs',
            description: 'Confirm or ignore a run held as suspect.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'warehouse',
        label: 'Warehouse',
        children: [
          view('every fetched record and its versions'),
          edit('records before publishing'),
          {
            segment: 'publish',
            label: 'Publish / hold / reject',
            description: 'Publish, hold, reject or restore records.',
          },
          {
            segment: 'bulk',
            label: 'Bulk operations',
            description: 'Act on a selection or on everything matching a filter.',
            sensitive: true,
          },
          exportData('warehouse records'),
        ],
      },
      {
        segment: 'review',
        label: 'Review',
        children: [
          view('quarantine, unmapped values and company matches'),
          {
            segment: 'decide',
            label: 'Decide',
            description: 'Approve or reject quarantined records and confirm company matches.',
          },
        ],
      },
      {
        segment: 'duplicates',
        label: 'Duplicates',
        children: [
          view('duplicate clusters'),
          {
            segment: 'decide',
            label: 'Decide',
            description: 'Swap the canonical copy, split, merge, or mark "not a duplicate".',
          },
        ],
      },
      {
        segment: 'jobs',
        label: 'Live jobs',
        children: [
          view('published external jobs'),
          { segment: 'hide', label: 'Hide', description: 'Hide a live external job.' },
          { segment: 'pin', label: 'Pin', description: 'Pin a job past the caps, with a weight.' },
          {
            segment: 'override',
            label: 'Lock / override',
            description: 'Edit a field and lock it against syncs.',
          },
          { segment: 'recheck', label: 'Re-check', description: 'Queue a liveness check.' },
          {
            segment: 'bulk',
            label: 'Bulk',
            description: 'Act on many live jobs at once.',
            sensitive: true,
          },
        ],
      },
      {
        segment: 'changes',
        label: 'Change feed',
        children: [
          view('automatic updates to live jobs'),
          {
            segment: 'revert',
            label: 'Revert / lock',
            description: 'Revert an automatic change, or lock its new values.',
          },
        ],
      },
      {
        segment: 'notices',
        label: 'Employer notices',
        children: [
          view('notice, opt-out and consent status per board'),
          {
            segment: 'send',
            label: 'Send / resend',
            description: 'Resend a notice, change its contact, or change the notice period.',
          },
          {
            segment: 'decide',
            label: 'Record opt-out / opt-in',
            description: 'Record a manual opt-out or consent with evidence.',
            sensitive: true,
          },
          {
            segment: 'template',
            label: 'Notice template',
            description: 'Edit and approve the notice email template.',
            superAdminOnly: true,
          },
        ],
      },
      {
        segment: 'companies',
        label: 'Companies',
        children: [
          view('company profiles created for external jobs'),
          edit('aliases and directory visibility'),
          {
            segment: 'merge',
            label: 'Merge',
            description: "Merge an unclaimed profile into a registered employer's own.",
            sensitive: true,
          },
          {
            segment: 'claims',
            label: 'Registration matches',
            description: 'Decide registrations that match an unclaimed company.',
          },
        ],
      },
      {
        segment: 'rules',
        label: 'Rules',
        children: [
          view('mapping rules, filters and blocklists'),
          edit('mapping rules, filters and blocklists'),
        ],
      },
      {
        segment: 'government',
        label: 'Government notices',
        children: [
          view('watched official pages, new-notice flags and entered notices'),
          edit('watched official pages, and enter notices (a second person publishes them)'),
        ],
      },
      {
        segment: 'applicants',
        label: 'Applicants',
        description:
          "People who went to apply on an employer's site through us: a guest's name, email and location from the apply form, a candidate's from their account.",
        sensitive: true,
        children: [
          view('who went to apply, with their contact details'),
          exportData('the applicants list'),
        ],
      },
      {
        segment: 'reports',
        label: 'Reports and takedowns',
        children: [
          view('job reports and takedown requests'),
          {
            segment: 'resolve',
            label: 'Resolve',
            description: 'Hide, blocklist, dismiss or respond to a report.',
          },
        ],
      },
      {
        segment: 'analytics',
        label: 'Analytics',
        children: [view('external jobs analytics'), exportData('external jobs analytics')],
      },
      {
        segment: 'settings',
        label: 'Settings',
        children: [
          view('global caps, ranking, SEO and notification settings'),
          {
            segment: 'edit',
            label: 'Edit',
            description: 'Change global settings, including the counsel gate.',
            superAdminOnly: true,
          },
        ],
      },
    ],
  },

  // ── Admin control: SUPER_ADMIN only, never grantable ─────────────────
  {
    segment: 'admin_control',
    label: 'Admin control centre',
    description:
      'The permission system itself — roles, grants, the access matrix and admin activity oversight.',
    superAdminOnly: true,
    children: [
      view('the admin control centre'),
      {
        segment: 'grants',
        label: 'Manage grants',
        description: 'Grant and revoke permissions on an admin.',
      },
      {
        segment: 'roles',
        label: 'Manage roles',
        description: 'Create and edit reusable permission role templates.',
      },
      {
        segment: 'activity',
        label: 'Admin activity',
        description: 'The cross-admin activity feed.',
      },
      {
        segment: 'locks',
        label: 'Session locks',
        description: 'View and force-release editing locks held by admins.',
      },
    ],
  },
];

// ═══════════════════════════════════════════════════════════════════════
// Compilation + lookup
// ═══════════════════════════════════════════════════════════════════════

const INDEX = new Map<string, CompiledPermission>();

function compile(
  nodes: PermissionNode[],
  parent: string | null,
  depth: number,
  inheritedSuperAdminOnly: boolean
): string[] {
  const keysAtThisLevel: string[] = [];

  for (const node of nodes) {
    const key = parent ? `${parent}.${node.segment}` : node.segment;
    const superAdminOnly = inheritedSuperAdminOnly || node.superAdminOnly === true;

    if (INDEX.has(key)) {
      // A duplicate key silently shadows an earlier node and would make
      // grants ambiguous. Fail at import time rather than in production.
      throw new Error(`Duplicate permission key in registry: "${key}"`);
    }

    const descendants = node.children?.length
      ? compile(node.children, key, depth + 1, superAdminOnly)
      : [];

    INDEX.set(key, {
      key,
      segment: node.segment,
      label: node.label,
      description: node.description,
      parent,
      depth,
      isLeaf: !node.children?.length,
      superAdminOnly,
      sensitive: node.sensitive === true,
      descendants,
    });

    keysAtThisLevel.push(key, ...descendants);
  }

  return keysAtThisLevel;
}

compile(PERMISSION_TREE, null, 1, false);

/** Every key in the registry, in tree order. */
export const ALL_PERMISSION_KEYS: string[] = [...INDEX.keys()];

/** Keys an ADMIN may actually be granted (excludes the super-admin-only subtrees). */
export const GRANTABLE_PERMISSION_KEYS: string[] = ALL_PERMISSION_KEYS.filter(
  (k) => !INDEX.get(k)!.superAdminOnly
);

export function getPermission(key: string): CompiledPermission | undefined {
  return INDEX.get(key);
}

export function isKnownPermission(key: string): boolean {
  return INDEX.has(key);
}

/** True when the key exists AND may be granted to a non-super-admin. */
export function isGrantablePermission(key: string): boolean {
  const node = INDEX.get(key);
  return Boolean(node) && !node!.superAdminOnly;
}

/**
 * Expand a set of keys to include every descendant. Used by the UI's
 * "what does this actually unlock?" preview and by the role-diff view —
 * NOT by enforcement, which uses prefix matching and needs no expansion.
 */
export function expandKeys(keys: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const key of keys) {
    const node = INDEX.get(key);
    if (!node) continue;
    out.add(key);
    for (const d of node.descendants) out.add(d);
  }
  return out;
}

/** Ancestor chain for a key, nearest-first: `a.b.c` → `['a.b', 'a']`. */
export function ancestorsOf(key: string): string[] {
  const parts = key.split('.');
  const out: string[] = [];
  for (let i = parts.length - 1; i > 0; i--) out.push(parts.slice(0, i).join('.'));
  return out;
}

/**
 * Stable fingerprint of the registry's shape. The frontend compares this
 * against the tree it last fetched so a deploy that adds permissions
 * invalidates any cached copy instead of rendering a stale editor.
 */
export const PERMISSION_REGISTRY_VERSION: string = (() => {
  let hash = 0;
  for (const key of ALL_PERMISSION_KEYS) {
    for (let i = 0; i < key.length; i++) {
      hash = (hash << 5) - hash + key.charCodeAt(i);
      hash |= 0;
    }
  }
  return `v1-${ALL_PERMISSION_KEYS.length}-${(hash >>> 0).toString(36)}`;
})();
