/**
 * Permission keys referenced by the UI itself.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The full tree (400+ nodes, with labels and descriptions) lives on the
 * server and is fetched for the grant editor. This file holds only the
 * subset the frontend hard-codes: nav item gates and page guards.
 *
 * ── Why a partial copy is safe here ────────────────────────────────────
 * A typo in this file FAILS CLOSED. An unknown key resolves to "not
 * allowed", so the nav item hides and the page guard blocks — visible and
 * harmless. The dangerous direction (a stale key silently granting access)
 * cannot happen, because the server never consults this file.
 *
 * Keys must match `backend/src/config/permissions.ts`. When you add a
 * navigable surface, add its key in both places.
 * A backend test (config/__tests__/permission-keys.test.ts) fails when a key
 * here, or one a backend route requires, is missing from that registry.
 */

export const PERM = {
  // ── Users ──
  USERS: 'users',
  USERS_CANDIDATES_VIEW: 'users.candidates.account.view',
  USERS_EMPLOYERS_VIEW: 'users.employers.account.view',
  USERS_CREATE: 'users.create',
  USERS_CANDIDATES_ACTIVITY_APPS: 'users.candidates.activity.applications',
  USERS_EMPLOYERS_ACTIVITY_JOBS: 'users.employers.activity.jobs',
  USERS_BULK: 'users.bulk',

  // A candidate's resume files (view and download)
  USERS_CANDIDATES_RESUME: 'users.candidates.profile.resume',

  // Editing a candidate's profile, or an employer's company profile, for them
  USERS_CANDIDATES_PROFILE_EDIT: 'users.candidates.profile.edit',
  USERS_CANDIDATES_PROFILE_AVATAR: 'users.candidates.profile.avatar',
  USERS_EMPLOYERS_COMPANY_EDIT: 'users.employers.company.edit',
  USERS_EMPLOYERS_COMPANY_LOGO: 'users.employers.company.logo',

  // ── Candidate data desk ──
  CANDIDATE_DATA_VIEW: 'candidate_data.view',
  CANDIDATE_DATA_EXPORT: 'candidate_data.export',
  CANDIDATE_DATA_PRIVATE: 'candidate_data.private',
  CANDIDATE_DATA_CVS: 'candidate_data.cvs',

  // ── Resume insights (the resume builder and parser) ──
  RESUME_INSIGHTS_VIEW: 'resume_insights.view',
  RESUME_INSIGHTS_EXPORT: 'resume_insights.export',

  // ── Jobs ──
  JOBS_VIEW: 'jobs.listing.view',
  JOBS_MODERATION: 'jobs.moderation',
  JOBS_AUTHOR_CREATE: 'jobs.authoring.create',
  JOBS_AUTHOR_EDIT: 'jobs.authoring.edit',
  JOBS_APPLICATIONS_VIEW: 'jobs.applications.view',

  // ── Trust & safety ──
  VERIFICATIONS_CANDIDATE_VIEW: 'verifications.candidate.view',
  VERIFICATIONS_EMPLOYER_VIEW: 'verifications.employer.view',
  VERIFICATIONS_CANDIDATE_APPROVE: 'verifications.candidate.approve',
  VERIFICATIONS_CANDIDATE_REJECT: 'verifications.candidate.reject',
  VERIFICATIONS_EMPLOYER_APPROVE: 'verifications.employer.approve',
  VERIFICATIONS_EMPLOYER_REJECT: 'verifications.employer.reject',
  VERIFICATIONS_CANDIDATE_REVOKE: 'verifications.candidate.revoke',
  VERIFICATIONS_EMPLOYER_REVOKE: 'verifications.employer.revoke',
  VERIFICATIONS_DOCUMENTS_VIEW: 'verifications.documents.view',
  MODERATION_KEYWORDS_VIEW: 'moderation.keywords.view',
  REVIEWS_VIEW: 'reviews.view',

  // ── Help desk ──
  SUPPORT_TICKETS_VIEW: 'support.tickets.view',
  SUPPORT_TICKETS_VIEW_ALL: 'support.tickets.view_all',
  SUPPORT_CONTACT_VIEW: 'support.contact.view',
  SUPPORT_ANALYTICS: 'support.analytics',
  SUPPORT_TICKETS_ASSIGN: 'support.tickets.assign',
  SUPPORT_TICKETS_STATUS: 'support.tickets.status',
  SUPPORT_TICKETS_REPLY: 'support.tickets.reply',
  SUPPORT_TICKETS_NOTES: 'support.tickets.notes',
  SUPPORT_TICKETS_CLOSE: 'support.tickets.close',
  SUPPORT_TICKETS_TRIAGE: 'support.tickets.triage',
  SUPPORT_TICKETS_MERGE: 'support.tickets.merge',
  SUPPORT_TICKETS_SPAM: 'support.tickets.spam',
  SUPPORT_TICKETS_CREATE: 'support.tickets.create',
  SUPPORT_CONTACT_DELETE: 'support.contact.delete',
  SUPPORT_MACROS_VIEW: 'support.macros.view',
  SUPPORT_MACROS_MANAGE: 'support.macros.manage',
  SUPPORT_AUTOMATION_VIEW: 'support.automation.view',
  SUPPORT_AUTOMATION_MANAGE: 'support.automation.manage',
  SUPPORT_SETTINGS_VIEW: 'support.settings.view',
  SUPPORT_SETTINGS_EDIT: 'support.settings.edit',
  SUPPORT_ENQUIRIES_VIEW: 'support.enquiries.view',
  SUPPORT_ENQUIRIES_MANAGE: 'support.enquiries.manage',

  // ── WhatsApp ──
  WA_INBOX_VIEW: 'whatsapp.inbox.view',
  /** Assigning chats, and managing agents and routing rules */
  WA_INBOX_ASSIGN: 'whatsapp.inbox.assign',
  WA_INBOX_REPLY: 'whatsapp.inbox.reply',
  WA_INBOX_STATUS: 'whatsapp.inbox.status',
  WA_TEMPLATES_VIEW: 'whatsapp.templates.view',
  WA_CONTACTS_VIEW: 'whatsapp.contacts.view',
  WA_CONTACTS_EDIT: 'whatsapp.contacts.edit',
  /** Automations: when something happens to a contact, run steps */
  WA_AUTOMATIONS: 'whatsapp.automation.rules',
  /** Groups (Meta's Groups API): see them; message them; make, change and delete them */
  WA_GROUPS_VIEW: 'whatsapp.groups.view',
  WA_GROUPS_MESSAGE: 'whatsapp.groups.message',
  WA_GROUPS_MANAGE: 'whatsapp.groups.manage',
  /** Send files in a chat, and keep the media library */
  WA_INBOX_MEDIA: 'whatsapp.inbox.media',
  /** Approve or turn down a large broadcast */
  WA_CAMPAIGNS_APPROVE: 'whatsapp.campaigns.approve',
  WA_CONTACTS_PLATFORM_USERS: 'whatsapp.contacts.platform_users',
  WA_CAMPAIGNS_VIEW: 'whatsapp.campaigns.view',
  // Making and changing tracked links; what clickers went on to buy
  WA_CAMPAIGNS_EDIT: 'whatsapp.campaigns.edit',
  WA_CAMPAIGNS_ANALYTICS: 'whatsapp.campaigns.analytics',
  WA_ANALYTICS_VIEW: 'whatsapp.analytics.view',
  WA_SETTINGS_VIEW: 'whatsapp.settings.view',
  WA_SETTINGS_WEBHOOK_EVENTS: 'whatsapp.settings.webhook_events',
  WA_WEBHOOKS_MANAGE: 'whatsapp.settings.webhooks',
  WA_SCHEDULED: 'whatsapp.automation.scheduled',
  WA_FLOWS: 'whatsapp.automation.flows',
  WA_BOT_FLOWS: 'whatsapp.automation.bot_flows',
  WA_CHANNELS_VIEW: 'whatsapp.channels.view',

  // ── Email ──
  EMAIL_INBOX_VIEW: 'email.inbox.view',
  EMAIL_MAILBOX_VIEW: 'email.mailbox.view',
  EMAIL_TEMPLATES_VIEW: 'email.templates.view',
  EMAIL_CAMPAIGNS_VIEW: 'email.campaigns.view',
  EMAIL_CONTACTS_VIEW: 'email.contacts.view',
  EMAIL_SETS_VIEW: 'email.sets.view',
  EMAIL_CONTACTS_PLATFORM_USERS: 'email.contacts.platform_users',
  EMAIL_ANALYTICS_VIEW: 'email.analytics.view',
  EMAIL_SUPPRESSION_VIEW: 'email.suppression.view',
  EMAIL_UNSUBSCRIBES_VIEW: 'email.unsubscribes.view',
  EMAIL_SETTINGS_VIEW: 'email.settings.view',

  // ── Billing ──
  BILLING_DASHBOARD: 'billing.dashboard',
  BILLING_ORDERS_VIEW: 'billing.orders.view',
  BILLING_TRANSACTIONS_VIEW: 'billing.transactions.view',
  BILLING_SUBSCRIPTIONS_VIEW: 'billing.subscriptions.view',
  BILLING_SUBSCRIPTIONS_PAUSE: 'billing.subscriptions.pause',
  BILLING_SUBSCRIPTIONS_CANCEL: 'billing.subscriptions.cancel',
  BILLING_INVOICES_VIEW: 'billing.invoices.view',
  // Re-issue an invoice with the customer's GSTIN, rebuild or void one (23 Nov 2026)
  BILLING_INVOICES_REGENERATE: 'billing.invoices.regenerate',
  BILLING_REFUNDS_VIEW: 'billing.refunds.view',
  BILLING_REFUNDS_APPROVE: 'billing.refunds.approve',
  BILLING_REFUNDS_REJECT: 'billing.refunds.reject',
  BILLING_REFUNDS_PROCESS: 'billing.refunds.process',
  BILLING_SETTLEMENTS_VIEW: 'billing.settlements.view',
  BILLING_DISPUTES_VIEW: 'billing.disputes.view',
  BILLING_PLANS_VIEW: 'billing.plans.view',
  BILLING_COUPONS_VIEW: 'billing.coupons.view',
  BILLING_QUOTES_VIEW: 'billing.quotes.view',
  BILLING_FRAUD_VIEW: 'billing.fraud.view',
  BILLING_ENTITLEMENTS_VIEW: 'billing.entitlements.view',
  BILLING_LEDGER_VIEW: 'billing.ledger.view',
  BILLING_WEBHOOKS_VIEW: 'billing.webhooks.view',
  BILLING_AUDIT: 'billing.audit',
  BILLING_SETTINGS_VIEW: 'billing.settings.view',

  // ── Other domains ──
  VENDORS_VIEW: 'vendors.view',
  VENDORS_ANALYTICS: 'vendors.analytics',
  /** Names employers in vendor requests and connects (the activity page, an employer's Vendors tab) */
  VENDORS_LEADS: 'vendors.leads',
  ASSISTED_HIRING_VIEW: 'assisted_hiring.view',
  ASSISTED_HIRING_CLAIM: 'assisted_hiring.claim',
  ASSISTED_HIRING_ASSIGN: 'assisted_hiring.assign',
  ASSISTED_HIRING_EDIT: 'assisted_hiring.edit',
  ASSISTED_HIRING_SCHEDULE_CALL: 'assisted_hiring.workflow.schedule_call',
  ASSISTED_HIRING_START: 'assisted_hiring.workflow.start',
  ASSISTED_HIRING_DELIVER: 'assisted_hiring.workflow.deliver',
  ASSISTED_HIRING_COMPLETE: 'assisted_hiring.workflow.complete',
  ASSISTED_HIRING_CANCEL: 'assisted_hiring.workflow.cancel',
  ASSISTED_HIRING_EXTEND: 'assisted_hiring.workflow.extend',
  ASSISTED_HIRING_PROFILES_ADD: 'assisted_hiring.profiles.add',
  ASSISTED_HIRING_PROFILES_EDIT: 'assisted_hiring.profiles.edit',
  ASSISTED_HIRING_PROFILES_REMOVE: 'assisted_hiring.profiles.remove',
  ASSISTED_HIRING_NOTES: 'assisted_hiring.notes',
  ASSISTED_HIRING_MESSAGES: 'assisted_hiring.messages',
  ASSISTED_HIRING_JOB_POST: 'assisted_hiring.job_post',
  ASSISTED_HIRING_CREATE: 'assisted_hiring.create',
  ASSISTED_HIRING_SETTINGS: 'assisted_hiring.settings',
  CURATED_VIEW: 'curated_listings.view',
  // Career stage (STAGE-FEATURES.md §9.2): content and settings
  CAREER_CONTENT_VIEW: 'career_stage.content.view',
  CAREER_CONTENT_EDIT: 'career_stage.content.edit',
  CAREER_CONTENT_APPROVE: 'career_stage.content.approve',
  CAREER_SETTINGS_VIEW: 'career_stage.settings.view',
  CAREER_SETTINGS_EDIT: 'career_stage.settings.edit',
  // Community feed (docs/community-feed/PLAN.md 6.10)
  COMMUNITY_POSTS_VIEW: 'community.posts.view',
  COMMUNITY_POSTS_CREATE: 'community.posts.create',
  COMMUNITY_POSTS_EDIT: 'community.posts.edit',
  COMMUNITY_POSTS_PUBLISH: 'community.posts.publish',
  COMMUNITY_POSTS_DELETE: 'community.posts.delete',
  COMMUNITY_POSTS_EXPORT: 'community.posts.export',
  COMMUNITY_BULK: 'community.bulk',
  COMMUNITY_PUBLISHERS: 'community.publishers.manage',
  COMMUNITY_REPORTS_VIEW: 'community.reports.view',
  COMMUNITY_REPORTS_RESOLVE: 'community.reports.resolve',
  COMMUNITY_INSIGHTS_VIEW: 'community.insights.view',
  COMMUNITY_SETTINGS_VIEW: 'community.settings.view',
  COMMUNITY_SETTINGS_EDIT: 'community.settings.edit',
  RESUME_WATERMARK_CONFIG_VIEW: 'resume_watermark.config.view',
  RESUME_WATERMARK_ON_PLATFORM_VIEW: 'resume_watermark.on_platform.view',
  RESUME_WATERMARK_OFF_PLATFORM_VIEW: 'resume_watermark.off_platform.view',
  FOLLOWS_VIEW: 'follows.view',
  FOLLOWS_STATS: 'follows.stats',
  TEAMS_VIEW: 'teams.view',
  TEAMS_MANAGE: 'teams.manage',
  TEAMS_REVOKE: 'teams.revoke',
  TEAMS_TRANSFER: 'teams.transfer',
  COMPANY_CLAIMS_VIEW: 'company_claims.view',
  COMPANY_CLAIMS_DOCUMENTS: 'company_claims.documents',
  COMPANY_CLAIMS_DECIDE: 'company_claims.decide',
  COMPANY_INTEGRITY_VIEW: 'company_integrity.view',
  COMPANY_INTEGRITY_DECIDE: 'company_integrity.decide',
  COMPANY_INTEGRITY_RESTRICT: 'company_integrity.restrict',
  COMPANY_INTEGRITY_BLOCKLIST: 'company_integrity.blocklist',
  COMPANY_INTEGRITY_SETTINGS: 'company_integrity.settings',

  // ── External jobs engine ──
  EXTERNAL_JOBS: 'external_jobs',
  EXTERNAL_JOBS_OVERVIEW_VIEW: 'external_jobs.overview.view',
  EXTERNAL_JOBS_ENGINE: 'external_jobs.engine',
  EXTERNAL_JOBS_ROUTES_VIEW: 'external_jobs.routes.view',
  EXTERNAL_JOBS_ROUTES_CREATE: 'external_jobs.routes.create',
  EXTERNAL_JOBS_ROUTES_EDIT: 'external_jobs.routes.edit',
  EXTERNAL_JOBS_ROUTES_DELETE: 'external_jobs.routes.delete',
  EXTERNAL_JOBS_ROUTES_PAUSE: 'external_jobs.routes.pause',
  EXTERNAL_JOBS_SOURCES_VIEW: 'external_jobs.sources.view',
  EXTERNAL_JOBS_SOURCES_CREATE: 'external_jobs.sources.create',
  EXTERNAL_JOBS_SOURCES_EDIT: 'external_jobs.sources.edit',
  EXTERNAL_JOBS_SOURCES_DELETE: 'external_jobs.sources.delete',
  EXTERNAL_JOBS_SOURCES_LICENCE: 'external_jobs.sources.licence',
  EXTERNAL_JOBS_SOURCES_CREDENTIALS: 'external_jobs.sources.credentials',
  EXTERNAL_JOBS_SOURCES_RUN: 'external_jobs.sources.run',
  EXTERNAL_JOBS_SOURCES_PAUSE: 'external_jobs.sources.lifecycle.pause',
  EXTERNAL_JOBS_SOURCES_HIDE: 'external_jobs.sources.lifecycle.hide',
  EXTERNAL_JOBS_SOURCES_PURGE: 'external_jobs.sources.lifecycle.purge',
  EXTERNAL_JOBS_BOARDS_VIEW: 'external_jobs.boards.view',
  EXTERNAL_JOBS_BOARDS_EDIT: 'external_jobs.boards.edit',
  EXTERNAL_JOBS_BOARDS_APPROVE: 'external_jobs.boards.approve',
  EXTERNAL_JOBS_SCHEDULES_VIEW: 'external_jobs.schedules.view',
  EXTERNAL_JOBS_SCHEDULES_EDIT: 'external_jobs.schedules.edit',
  EXTERNAL_JOBS_RUNS_VIEW: 'external_jobs.runs.view',
  EXTERNAL_JOBS_RUNS_RETRY: 'external_jobs.runs.retry',
  EXTERNAL_JOBS_RUNS_DECIDE: 'external_jobs.runs.decide',
  EXTERNAL_JOBS_WAREHOUSE_VIEW: 'external_jobs.warehouse.view',
  EXTERNAL_JOBS_WAREHOUSE_EDIT: 'external_jobs.warehouse.edit',
  EXTERNAL_JOBS_WAREHOUSE_PUBLISH: 'external_jobs.warehouse.publish',
  EXTERNAL_JOBS_WAREHOUSE_BULK: 'external_jobs.warehouse.bulk',
  EXTERNAL_JOBS_WAREHOUSE_EXPORT: 'external_jobs.warehouse.export',
  EXTERNAL_JOBS_REVIEW_VIEW: 'external_jobs.review.view',
  EXTERNAL_JOBS_REVIEW_DECIDE: 'external_jobs.review.decide',
  EXTERNAL_JOBS_DUPLICATES_VIEW: 'external_jobs.duplicates.view',
  EXTERNAL_JOBS_DUPLICATES_DECIDE: 'external_jobs.duplicates.decide',
  EXTERNAL_JOBS_JOBS_VIEW: 'external_jobs.jobs.view',
  EXTERNAL_JOBS_JOBS_HIDE: 'external_jobs.jobs.hide',
  EXTERNAL_JOBS_JOBS_PIN: 'external_jobs.jobs.pin',
  EXTERNAL_JOBS_JOBS_OVERRIDE: 'external_jobs.jobs.override',
  EXTERNAL_JOBS_JOBS_RECHECK: 'external_jobs.jobs.recheck',
  EXTERNAL_JOBS_JOBS_BULK: 'external_jobs.jobs.bulk',
  EXTERNAL_JOBS_CHANGES_VIEW: 'external_jobs.changes.view',
  EXTERNAL_JOBS_CHANGES_REVERT: 'external_jobs.changes.revert',
  EXTERNAL_JOBS_NOTICES_VIEW: 'external_jobs.notices.view',
  EXTERNAL_JOBS_NOTICES_SEND: 'external_jobs.notices.send',
  EXTERNAL_JOBS_NOTICES_DECIDE: 'external_jobs.notices.decide',
  EXTERNAL_JOBS_NOTICES_TEMPLATE: 'external_jobs.notices.template',
  EXTERNAL_JOBS_COMPANIES_VIEW: 'external_jobs.companies.view',
  EXTERNAL_JOBS_COMPANIES_EDIT: 'external_jobs.companies.edit',
  EXTERNAL_JOBS_COMPANIES_MERGE: 'external_jobs.companies.merge',
  EXTERNAL_JOBS_COMPANIES_CLAIMS: 'external_jobs.companies.claims',
  EXTERNAL_JOBS_RULES_VIEW: 'external_jobs.rules.view',
  EXTERNAL_JOBS_RULES_EDIT: 'external_jobs.rules.edit',
  EXTERNAL_JOBS_GOVERNMENT_VIEW: 'external_jobs.government.view',
  EXTERNAL_JOBS_GOVERNMENT_EDIT: 'external_jobs.government.edit',
  EXTERNAL_JOBS_REPORTS_VIEW: 'external_jobs.reports.view',
  EXTERNAL_JOBS_REPORTS_RESOLVE: 'external_jobs.reports.resolve',
  EXTERNAL_JOBS_APPLICANTS_VIEW: 'external_jobs.applicants.view',
  EXTERNAL_JOBS_APPLICANTS_EXPORT: 'external_jobs.applicants.export',
  EXTERNAL_JOBS_ANALYTICS_VIEW: 'external_jobs.analytics.view',
  EXTERNAL_JOBS_ANALYTICS_EXPORT: 'external_jobs.analytics.export',
  EXTERNAL_JOBS_SETTINGS_VIEW: 'external_jobs.settings.view',
  EXTERNAL_JOBS_SETTINGS_EDIT: 'external_jobs.settings.edit',

  // ── Analytics & reports ──
  ANALYTICS: 'analytics',
  ANALYTICS_OVERVIEW: 'analytics.overview',
  ANALYTICS_USERS: 'analytics.users',
  ANALYTICS_JOBS: 'analytics.jobs',
  ANALYTICS_APPLICATIONS: 'analytics.applications',
  ANALYTICS_LIVE: 'analytics.live',
  ANALYTICS_TRENDING: 'analytics.trending',
  /** Search insights: what people search for and open, and where search goes wrong */
  ANALYTICS_SEARCH: 'analytics.search',
  ANALYTICS_SHARES: 'analytics.shares',
  /** Conversions, funnels and drop-off, forms, sources, events and tag health, and the visitor analytics */
  ANALYTICS_CONVERSIONS: 'analytics.conversions',
  /** Single visits, page by page (never who made them; 16 Nov 2026) */
  ANALYTICS_JOURNEYS: 'analytics.journeys',
  /** The visitor analytics' alerts and campaign links (16 Nov 2026) */
  ANALYTICS_MANAGE: 'analytics.manage',
  /** What AI agents ask of search, pages as Markdown, MCP and the discovery files (11 Dec 2026) */
  ANALYTICS_AGENTS: 'analytics.agents',

  // ── Suggestion lists (the values typed fields suggest; 11 Nov 2026) ──
  SUGGESTIONS_VIEW: 'suggestions.view',
  SUGGESTIONS_REVIEW: 'suggestions.review',
  SUGGESTIONS_EDIT: 'suggestions.edit',
  SUGGESTIONS_DELETE: 'suggestions.delete',
  SUGGESTIONS_RECORDS: 'suggestions.records',
  SUGGESTIONS_REBUILD: 'suggestions.rebuild',

  // ── Webhooks and API keys (every company's; 11 Nov 2026) ──
  INTEGRATIONS_VIEW: 'integrations.view',
  INTEGRATIONS_PAYLOADS: 'integrations.payloads',
  INTEGRATIONS_MANAGE: 'integrations.manage',
  INTEGRATIONS_SETTINGS: 'integrations.settings',

  JOBS_APPLICATIONS_STATS: 'jobs.applications.stats',
  REPORTS_VIEW: 'reports.view',
  REPORTS_EXPORTS_USERS: 'reports.exports.users',
  REPORTS_EXPORTS_JOBS: 'reports.exports.jobs',
  REPORTS_EXPORTS_ANALYTICS: 'reports.exports.analytics',

  // ── Per-action keys used to gate controls inside a page ──
  JOBS_MODERATION_APPROVE: 'jobs.moderation.approve',
  /** Reject a job (one waiting for review goes back to the employer, with the reason) */
  JOBS_MODERATION_REJECT: 'jobs.moderation.reject',
  JOBS_MODERATION_FLAG: 'jobs.moderation.flag',
  JOBS_MODERATION_DELETE: 'jobs.moderation.delete',
  MODERATION_KEYWORDS_ADD: 'moderation.keywords.add',
  MODERATION_KEYWORDS_REMOVE: 'moderation.keywords.remove',
  REVIEWS_APPROVE: 'reviews.approve',
  REVIEWS_DELETE: 'reviews.delete',
  USERS_CANDIDATES_SUSPEND: 'users.candidates.account.suspend',
  USERS_CANDIDATES_ACTIVATE: 'users.candidates.account.activate',
  USERS_CANDIDATES_DELETE: 'users.candidates.account.delete',
  USERS_EMPLOYERS_SUSPEND: 'users.employers.account.suspend',
  USERS_EMPLOYERS_ACTIVATE: 'users.employers.account.activate',
  USERS_EMPLOYERS_DELETE: 'users.employers.account.delete',
  WA_SETTINGS_EDIT: 'whatsapp.settings.edit',
  BILLING_SETTINGS_EDIT: 'billing.settings.edit',
  BILLING_COUPONS_ANALYTICS: 'billing.coupons.analytics',

  // ── Platform ──
  PLATFORM_AUDIT_LOGS_VIEW: 'platform.audit_logs.view',
  PLATFORM_AUDIT_LOGS_EXPORT: 'platform.audit_logs.export',
  PLATFORM_AUDIT_LOGS_VIEW_SENSITIVE: 'platform.audit_logs.view_sensitive',
  PLATFORM_AUDIT_LOGS_MANAGE: 'platform.audit_logs.manage',
  PLATFORM_FEATURE_FLAGS_VIEW: 'platform.feature_flags.view',
  PLATFORM_SYSTEM_CONFIG_VIEW: 'platform.system_config.view',
  /** The tag and conversion settings (Google Ads, Meta Conversions API, LinkedIn, X, GA4) */
  PLATFORM_TRACKING_VIEW: 'platform.tracking.view',
  PLATFORM_TRACKING_EDIT: 'platform.tracking.edit',
  PLATFORM_EMAIL_TEMPLATES_VIEW: 'platform.email_templates.view',

  // ── Super-admin only (never grantable) ──
  ADMIN_CONTROL: 'admin_control',
  ADMIN_CONTROL_VIEW: 'admin_control.view',
  ADMIN_CONTROL_GRANTS: 'admin_control.grants',
  ADMIN_CONTROL_ROLES: 'admin_control.roles',
  ADMIN_CONTROL_ACTIVITY: 'admin_control.activity',
  ADMIN_CONTROL_LOCKS: 'admin_control.locks',
  USERS_ADMINS: 'users.admins',
} as const;

export type PermissionKey = (typeof PERM)[keyof typeof PERM];

/**
 * Accent classes for role chips, keyed by the `color` token stored on
 * AdminRole. Kept as a static map (not interpolated) so Tailwind's JIT can
 * see every class name at build time.
 */
export const ROLE_COLORS: Record<string, string> = {
  blue: 'bg-blue-100 text-blue-700 ring-blue-200',
  violet: 'bg-violet-100 text-violet-700 ring-violet-200',
  emerald: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-100 text-amber-700 ring-amber-200',
  rose: 'bg-rose-100 text-rose-700 ring-rose-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  cyan: 'bg-cyan-100 text-cyan-700 ring-cyan-200',
};

export const ROLE_COLOR_OPTIONS = Object.keys(ROLE_COLORS);

export function roleColorClass(color: string | null | undefined): string {
  return ROLE_COLORS[color ?? 'slate'] ?? ROLE_COLORS.slate;
}
