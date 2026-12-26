import { OPEN_CONV_PARAM } from '@/lib/wa-open-conv';

export const ROUTES = {
  PUBLIC: {
    HOME: '/',
    ABOUT: '/about',
    CONTACT: '/contact',
    HELP: '/help',
    /** Employers asking us to help them hire (never linked from candidate surfaces) */
    HIRING_ENQUIRY: '/hiring-enquiry',
    /** A guest's ticket, from the link in our emails (?t=<token>) */
    SUPPORT_TICKET: (ticketNumber: string) => `/support/ticket/${ticketNumber}`,
    /** The resolution survey landing page */
    SUPPORT_FEEDBACK: '/support/feedback',
    /**
     * Human-readable site map page. URL is `/site-map` (dashed) because the
     * undashed `/sitemap` conflicts with the `sitemap.xml` metadata file —
     * having both an `app/sitemap/` folder (route segment) and an
     * `app/sitemap.ts` (metadata file) causes Next.js to drop the `.xml`
     * index. Renaming the HTML route removes the shadow without touching
     * the XML sitemap.
     */
    SITEMAP: '/site-map',
    PRIVACY: '/privacy',
    TERMS: '/terms',
    COOKIE_POLICY: '/cookie-policy',
    REFUND_POLICY: '/refund-policy',
    ACCESSIBILITY: '/accessibility',
    DISCLAIMER: '/disclaimer',
    /** Security and the vulnerability disclosure policy */
    SECURITY: '/security',
    /** How the site is hosted and what it does to use less energy (carbon.txt's disclosure) */
    SUSTAINABILITY: '/sustainability',
    /** Legal & Docs: every policy and docs page in one place */
    LEGAL: '/legal',
    /** For developers: webhooks, the integrations API, and search for AI agents */
    DEVELOPERS: '/developers',
    DEVELOPERS_WEBHOOKS: '/developers/webhooks',
    DEVELOPERS_API: '/developers/api',
    /** Search, Markdown and MCP for AI agents (8 Dec 2026; the search is /.well-known/search, the MCP server /mcp) */
    DEVELOPERS_AGENTS: '/developers/agents',
    COMPANY: (id: string) => `/company/${id}`,
    JOBS: '/jobs',
    JOB_DETAIL: (slug: string) => `/jobs/${slug}`,
    JOBS_BY_CITY: (city: string) => `/jobs/in/${city}`,
    JOBS_BY_CATEGORY: (cat: string) => `/jobs/category/${cat}`,
    JOBS_BY_DEPARTMENT: (dept: string) => `/jobs/department/${dept}`,
    JOBS_BY_QUALIFICATION: (qual: string) => `/jobs/qualification/${qual}`,
    JOBS_BY_COLLECTION: (coll: string) => `/jobs/collection/${coll}`,
    JOBS_ROLE_CITY: (role: string, city: string) => `/jobs/${role}-jobs-in-${city}`,
    JOBS_ROLE_EXP: (role: string, years: number) =>
      `/jobs/${role}-jobs-for-${years}-years-experience`,
    COMPANIES: '/companies',
    COMPANY_PUBLIC: (slug: string) => `/companies/${slug}`,
    /** "Claim this company" (signed out only) */
    COMPANY_CLAIM: (slug: string) => `/companies/${slug}/claim`,
    COMPANIES_BY_CATEGORY: (cat: string) => `/companies/category/${cat}`,
    COMPANIES_BY_CITY: (city: string) => `/companies/in/${city}`,
    COMPANIES_BY_INDUSTRY: (ind: string) => `/companies/industry/${ind}`,
    COMPANIES_BY_COLLECTION: (coll: string) => `/companies/collection/${coll}`,
    /** The community feed. Links to it only show while it's on (docs/community-feed/PLAN.md) */
    COMMUNITY: '/community',
    COMMUNITY_POST: (slug: string) => `/community/${slug}`,
    COMMUNITY_GUIDELINES: '/community-guidelines',
  },
  AUTH: {
    LOGIN: '/auth/login',
    LOGIN_CANDIDATE: '/auth/login/candidate',
    LOGIN_EMPLOYER: '/auth/login/employer',
    REGISTER: '/auth/register',
    REGISTER_CANDIDATE: '/auth/register/candidate',
    REGISTER_EMPLOYER: '/auth/register/employer',
    FORGOT_PASSWORD: '/auth/forgot-password',
    RESET_PASSWORD: '/auth/reset-password',
    VERIFY_EMAIL: '/auth/verify-email',
  },
  CANDIDATE: {
    DASHBOARD: '/candidate',
    ONBOARDING: '/candidate/onboarding',
    ANALYTICS: '/candidate/analytics',
    PROFILE: '/candidate/profile',
    PROFILE_PREVIEW: '/candidate/profile/preview',
    RESUME_BUILDER: '/candidate/resume-builder',
    /** First-job interview prep (STAGE-FEATURES FP4) */
    INTERVIEW_PREP: '/candidate/interview-prep',
    /** Employers' requests to connect with an anonymous profile (EP4) */
    CONNECT_REQUESTS: '/candidate/connect-requests',
    JOBS: '/candidate/jobs',
    JOB_DETAIL: (id: string) => `/candidate/jobs/${id}`,
    RECOMMENDATIONS: '/candidate/recommendations',
    APPLICATIONS: '/candidate/applications',
    APPLICATION_DETAIL: (id: string) => `/candidate/applications/${id}`,
    SAVED_JOBS: '/candidate/saved-jobs',
    JOB_ALERTS: '/candidate/job-alerts',
    VERIFICATION: '/candidate/verification',
    SETTINGS: '/candidate/settings',
    HELP: '/candidate/help',
    TICKET_DETAIL: (id: string) => `/candidate/help/${id}`,
  },
  EMPLOYER: {
    DASHBOARD: '/employer',
    ONBOARDING: '/employer/onboarding',
    JOIN_REQUEST: '/employer/join-request',
    PROFILE: '/employer/profile',
    POST_JOB: '/employer/jobs/new',
    MY_JOBS: '/employer/jobs',
    JOB_DETAIL: (id: string) => `/employer/jobs/${id}`,
    JOB_EDIT: (id: string) => `/employer/jobs/${id}/edit`,
    JOB_APPLICATIONS: (id: string) => `/employer/jobs/${id}/applications`,
    APPLICATIONS: '/employer/applications',
    APPLICATION_DETAIL: (id: string) => `/employer/applications/${id}`,
    CANDIDATES: '/employer/candidates',
    CANDIDATE_DETAIL: (id: string) => `/employer/candidates/${id}`,
    SAVED_CANDIDATES: '/employer/candidates/saved',
    /** A finished candidate or CV export (its email links here) */
    EXPORT: (id: string) => `/employer/exports/${id}`,
    TEAM: '/employer/team',
    TEAM_REQUESTS: '/employer/team/requests',
    TEAM_ROLES: '/employer/team/roles',
    TEAM_ACTIVITY: '/employer/team/activity',
    TEAM_USAGE: '/employer/team/usage',
    ANALYTICS: '/employer/analytics',
    PROFILE_PREVIEW: '/employer/profile/preview',
    VERIFICATION: '/employer/verification',
    SETTINGS: '/employer/settings',
    HELP: '/employer/help',
    TICKET_DETAIL: (id: string) => `/employer/help/${id}`,
    ASSISTED_HIRING: '/employer/assisted-hiring',
    ASSISTED_HIRING_DETAIL: (id: string) => `/employer/assisted-hiring/${id}`,
    // Vendor Connect capability (employers with the VENDOR_CONNECT plan).
    VENDOR_HUB: '/employer/vendor',
    VENDOR_PROFILE: '/employer/vendor/profile',
    VENDOR_LEADS: '/employer/vendor/leads',
    VENDOR_JOBS: '/employer/vendor/jobs',
    // Every employer on Hire Adda, to connect with (22 Nov 2026)
    VENDOR_EMPLOYERS: '/employer/vendor/employers',
    // Requests this employer SENT to recruitment partners (any employer).
    VENDOR_REQUESTS: '/employer/vendor/requests',
    /** "Connect your ATS": jobs synced from the employer's own system */
    ATS_CONNECTIONS: '/employer/ats-connections',
  },
  ADMIN: {
    DASHBOARD: '/admin',
    USERS: '/admin/users',
    USER_DETAIL: (id: string) => `/admin/users/${id}`,
    JOBS: '/admin/jobs',
    JOB_DETAIL: (id: string) => `/admin/jobs/${id}`,
    VERIFICATIONS: '/admin/verifications',
    ANALYTICS: '/admin/analytics',
    AUDIT_LOGS: '/admin/audit-logs',
    REPORTS: '/admin/reports',
    SETTINGS: '/admin/settings',
    TICKETS: '/admin/tickets',
    TICKET_DETAIL: (id: string) => `/admin/tickets/${id}`,
    MODERATION: '/admin/moderation',
    APPLICATIONS: '/admin/applications',
    EMAIL_TEMPLATES: '/admin/email-templates',
  },
  SUPER_ADMIN: {
    DASHBOARD: '/super-admin',
    ADMINS: '/super-admin/admins',
    ADMIN_DETAIL: (id: string) => `/super-admin/admins/${id}`,
    USERS: '/super-admin/users',
    USER_DETAIL: (id: string) => `/super-admin/users/${id}`,
    // Everything the person edits on their own profile page, edited for them
    USER_CANDIDATE_PROFILE: (id: string) => `/super-admin/users/${id}/candidate-profile`,
    USER_COMPANY_PROFILE: (id: string) => `/super-admin/users/${id}/company-profile`,
    RESUME_WATERMARK: '/super-admin/resume-watermark',
    /** Career content and the career-stage features' settings */
    CAREER_STAGE: '/super-admin/career-stage',
    /** The community feed: each is its own page (docs/community-feed/PLAN.md 6.1) */
    COMMUNITY: {
      /** `draft` keeps the new post's id in the address, so a reload opens it again */
      NEW: '/super-admin/community/new',
      BULK: '/super-admin/community/bulk',
      BATCH: (id: string) => `/super-admin/community/bulk/${id}`,
      BATCH_POST: (id: string, postId: string) =>
        `/super-admin/community/bulk/${id}/posts/${postId}`,
      FEED: '/super-admin/community/feed',
      SCHEDULED: '/super-admin/community/scheduled',
      DRAFTS: '/super-admin/community/drafts',
      ARCHIVE: '/super-admin/community/archive',
      TRASH: '/super-admin/community/trash',
      REPORTS: '/super-admin/community/reports',
      INSIGHTS: '/super-admin/community/insights',
      SETTINGS: '/super-admin/community/settings',
      POST: (id: string) => `/super-admin/community/posts/${id}`,
      EDIT: (id: string) => `/super-admin/community/posts/${id}/edit`,
    },
    CANDIDATE_DATA: '/super-admin/candidate-data',
    RESUME_INSIGHTS: '/super-admin/resume-insights',
    SEARCH_INSIGHTS: '/super-admin/search-insights',
    JOB_SHARES: '/super-admin/job-shares',
    JOB_SHARE: (id: string) => `/super-admin/job-shares/${id}`,
    // Conversions, funnels, forms, sources and tag settings (12 Nov 2026)
    CONVERSIONS: '/super-admin/conversions',
    // What AI agents ask of search, Markdown, MCP and discovery files (11 Dec 2026)
    AI_AGENTS: '/super-admin/ai-agents',
    // The suggestion lists behind every typed field (11 Nov 2026)
    SUGGESTIONS: '/super-admin/suggestions',
    SUGGESTION: (id: string) => `/super-admin/suggestions/${id}`,
    // Every company's webhook URLs and API keys (11 Nov 2026)
    WEBHOOKS: '/super-admin/webhooks',
    WEBHOOK: (id: string) => `/super-admin/webhooks/${id}`,
    JOBS: '/super-admin/jobs',
    JOB_NEW: '/super-admin/jobs/new',
    JOB_DETAIL: (id: string) => `/super-admin/jobs/${id}`,
    JOB_EDIT: (id: string) => `/super-admin/jobs/${id}/edit`,
    WHATSAPP: '/super-admin/whatsapp',
    WHATSAPP_TEMPLATES: '/super-admin/whatsapp/templates',
    WHATSAPP_CONTACTS: '/super-admin/whatsapp/contacts',
    WHATSAPP_PLATFORM_USERS: '/super-admin/whatsapp/platform-users',
    WHATSAPP_CAMPAIGNS: '/super-admin/whatsapp/campaigns',
    // Every tracked link, made once and used in any message
    WHATSAPP_LINKS: '/super-admin/whatsapp/links',
    WHATSAPP_WALLBOARD: '/super-admin/whatsapp/wallboard',
    WHATSAPP_AUTOMATIONS: '/super-admin/whatsapp/automations',
    WHATSAPP_GROUPS: '/super-admin/whatsapp/groups',
    WHATSAPP_MEDIA_LIBRARY: '/super-admin/whatsapp/media-library',
    WHATSAPP_CAMPAIGN_NEW: '/super-admin/whatsapp/campaigns/new',
    WHATSAPP_CAMPAIGN_DETAIL: (id: string) => `/super-admin/whatsapp/campaigns/${id}`,
    WHATSAPP_ANALYTICS: '/super-admin/whatsapp/analytics',
    WHATSAPP_SETTINGS: '/super-admin/whatsapp/settings',
    // The global send-later queue (every conversation's scheduled messages).
    WHATSAPP_SCHEDULED: '/super-admin/whatsapp/scheduled',
    // WhatsApp Flows (Meta's in-chat forms): build, publish, read the answers
    WHATSAPP_FLOWS: '/super-admin/whatsapp/flows',
    // Every Flow submission, readable; `flowId` narrows to one flow
    WHATSAPP_FLOW_SUBMISSIONS: (flowId?: string) =>
      `/super-admin/whatsapp/flows/submissions${flowId ? `?flow=${encodeURIComponent(flowId)}` : ''}`,
    // Hire Adda's own URLs for the WhatsApp events (outbound webhooks)
    WHATSAPP_WEBHOOKS: '/super-admin/whatsapp/webhooks',
    // Permalink to a single inbox thread. The inbox keeps its open conversation
    // in the query string (lib/wa-open-conv), so this is the address to bookmark,
    // paste into a ticket, or link to from another page — and where the
    // mention and assignment alerts point.
    WHATSAPP_CONVERSATION: (id: string) =>
      `/super-admin/whatsapp?${OPEN_CONV_PARAM}=${encodeURIComponent(id)}`,
    EMAIL: '/super-admin/email',
    EMAIL_TEMPLATES: '/super-admin/email/templates',
    EMAIL_CONTACTS: '/super-admin/email/contacts',
    EMAIL_CONTACT_DETAIL: (id: string) => `/super-admin/email/contacts/${id}`,
    EMAIL_SETS: '/super-admin/email/sets',
    EMAIL_UNSUBSCRIBES: '/super-admin/email/unsubscribes',
    EMAIL_PLATFORM_USERS: '/super-admin/email/platform-users',
    EMAIL_CAMPAIGNS: '/super-admin/email/campaigns',
    EMAIL_CAMPAIGN_NEW: '/super-admin/email/campaigns/new',
    EMAIL_CAMPAIGN_DETAIL: (id: string) => `/super-admin/email/campaigns/${id}`,
    EMAIL_ANALYTICS: '/super-admin/email/analytics',
    EMAIL_SUPPRESSION: '/super-admin/email/suppression',
    EMAIL_SETTINGS: '/super-admin/email/settings',
    EMAIL_MAIL: '/super-admin/email/mail',
    // External jobs console (external-jobs-free-routes-scope.md §3.10)
    XJ: '/super-admin/external-jobs',
    XJ_ROUTES: '/super-admin/external-jobs/routes',
    XJ_ROUTE: (id: string) => `/super-admin/external-jobs/routes/${id}`,
    XJ_SOURCES: '/super-admin/external-jobs/sources',
    XJ_SOURCE_NEW: '/super-admin/external-jobs/sources/new',
    XJ_SOURCE: (id: string) => `/super-admin/external-jobs/sources/${id}`,
    XJ_BOARDS: '/super-admin/external-jobs/boards',
    XJ_SCHEDULES: '/super-admin/external-jobs/schedules',
    XJ_RUNS: '/super-admin/external-jobs/runs',
    XJ_RUN: (id: string) => `/super-admin/external-jobs/runs/${id}`,
    XJ_REQUESTS: '/super-admin/external-jobs/requests',
    XJ_WAREHOUSE: '/super-admin/external-jobs/warehouse',
    XJ_RECORD: (id: string) => `/super-admin/external-jobs/warehouse/${id}`,
    XJ_REVIEW: '/super-admin/external-jobs/review',
    XJ_DUPLICATES: '/super-admin/external-jobs/duplicates',
    XJ_DUPLICATE: (id: string) => `/super-admin/external-jobs/duplicates/${id}`,
    XJ_JOBS: '/super-admin/external-jobs/jobs',
    XJ_CHANGES: '/super-admin/external-jobs/changes',
    XJ_NOTICES: '/super-admin/external-jobs/notices',
    XJ_COMPANIES: '/super-admin/external-jobs/companies',
    COMPANY_CLAIMS: '/super-admin/company-claims',
    COMPANY_CLAIM: (id: string) => `/super-admin/company-claims/${id}`,
    COMPANY_INTEGRITY: '/super-admin/company-integrity',
    COMPANY_INTEGRITY_CASE: (id: string) => `/super-admin/company-integrity/${id}`,
    XJ_COMPANY: (id: string) => `/super-admin/external-jobs/companies/${id}`,
    XJ_RULES: '/super-admin/external-jobs/rules',
    XJ_REPORTS: '/super-admin/external-jobs/reports',
    XJ_APPLICANTS: '/super-admin/external-jobs/applicants',
    XJ_GOVERNMENT: '/super-admin/external-jobs/government',
    XJ_ANALYTICS: '/super-admin/external-jobs/analytics',
    XJ_SETTINGS: '/super-admin/external-jobs/settings',
    ANALYTICS: '/super-admin/analytics',
    FEATURE_FLAGS: '/super-admin/feature-flags',
    TICKETS: '/super-admin/tickets',
    // The systems, the job queues, failed events and replays (24 Dec 2026)
    SYSTEM: '/super-admin/system',
    ASSISTED_HIRING: '/super-admin/assisted-hiring',
    ASSISTED_HIRING_DETAIL: (id: string) => `/super-admin/assisted-hiring/${id}`,
    ASSISTED_HIRING_SETTINGS: '/super-admin/assisted-hiring/settings',
    HIRING_ENQUIRIES: '/super-admin/hiring-enquiries',
    HIRING_ENQUIRY_DETAIL: (id: string) => `/super-admin/hiring-enquiries/${id}`,
    SUPPORT_CANNED_REPLIES: '/super-admin/support/canned-replies',
    SUPPORT_AUTO_REPLIES: '/super-admin/support/auto-replies',
    SUPPORT_SETTINGS: '/super-admin/support/settings',
    SUPPORT_CONTACT_MESSAGES: '/super-admin/support/contact-messages',
    SETTINGS: '/super-admin/settings',
  },
  PORTAL: {
    LOGIN: '/portal/login',
  },
  BILLING: {
    PRICING: '/pricing',
    PRICING_EMPLOYER: '/pricing/employer',
    PRICING_CANDIDATE: '/pricing/candidate',
    ORDERS: '/billing/orders',
    ORDER_DETAIL: (id: string) => `/billing/orders/${id}`,
    INVOICES: '/billing/invoices',
    INVOICE_DETAIL: (id: string) => `/billing/invoices/${id}`,
    SUBSCRIPTIONS: '/billing/subscriptions',
    SUBSCRIPTION_DETAIL: (id: string) => `/billing/subscriptions/${id}`,
    PAYMENT_METHODS: '/billing/payment-methods',
    CREDITS: '/billing/credits',
    /** "My Plans" master page — every plan the user currently holds. */
    MY_PLANS: '/billing/plans',
    /** Per-category detail (JOB_POST / CV_DATABASE / ...). */
    PLAN_CATEGORY: (category: string) => `/billing/plans/${category.toLowerCase()}`,
    /** Per-plan detail, nested under its category. */
    PLAN_DETAIL: (category: string, planCode: string) =>
      `/billing/plans/${category.toLowerCase()}/${encodeURIComponent(planCode)}`,
    CHECKOUT: (planCode: string) => `/billing/checkout/${planCode}`,
    RESUME_CHECKOUT: (orderId: string) => `/billing/checkout/order/${orderId}`,
    UPGRADE: (planCode: string) => `/billing/upgrade/${planCode}`,
    QUOTE: '/billing/quote',
    /** The Assisted Hiring quote (27 Nov 2026): public, guests and employers */
    QUOTE_ASSISTED_HIRING: '/billing/quote/assisted-hiring',
    QUOTE_DETAIL: (id: string) => `/billing/quote/${id}`,
    CANCEL_SUBSCRIPTION: (subId: string) => `/billing/cancel?id=${encodeURIComponent(subId)}`,
  },
  NOTIFICATIONS: '/notifications',
  VENDORS_PUBLIC: {
    LIST: '/vendors',
    DETAIL: (slug: string) => `/vendors/${slug}`,
  },
} as const;

export const PUBLIC_ROUTES = [
  ROUTES.PUBLIC.HOME,
  ROUTES.PUBLIC.ABOUT,
  ROUTES.PUBLIC.CONTACT,
  ROUTES.PUBLIC.HELP,
  ROUTES.PUBLIC.HIRING_ENQUIRY,
  ROUTES.PUBLIC.PRIVACY,
  ROUTES.PUBLIC.TERMS,
  ROUTES.PUBLIC.COOKIE_POLICY,
  ROUTES.PUBLIC.REFUND_POLICY,
  ROUTES.PUBLIC.ACCESSIBILITY,
  ROUTES.PUBLIC.DISCLAIMER,
  ROUTES.PUBLIC.SECURITY,
  ROUTES.PUBLIC.SUSTAINABILITY,
  ROUTES.PUBLIC.LEGAL,
  ROUTES.PUBLIC.DEVELOPERS,
  ROUTES.PUBLIC.DEVELOPERS_WEBHOOKS,
  ROUTES.PUBLIC.DEVELOPERS_API,
  ROUTES.PUBLIC.DEVELOPERS_AGENTS,
  ROUTES.PUBLIC.COMMUNITY,
  ROUTES.PUBLIC.COMMUNITY_GUIDELINES,
  ROUTES.VENDORS_PUBLIC.LIST,
  // The quote forms: public lead capture under /billing (27 Nov 2026)
  ROUTES.BILLING.QUOTE,
  ROUTES.BILLING.QUOTE_ASSISTED_HIRING,
  // Public job + company surfaces (Phase 21).
  ROUTES.PUBLIC.JOBS,
  ROUTES.PUBLIC.COMPANIES,
];

export const AUTH_ROUTES = [
  ROUTES.AUTH.LOGIN,
  ROUTES.AUTH.LOGIN_CANDIDATE,
  ROUTES.AUTH.LOGIN_EMPLOYER,
  ROUTES.AUTH.REGISTER,
  ROUTES.AUTH.REGISTER_CANDIDATE,
  ROUTES.AUTH.REGISTER_EMPLOYER,
  ROUTES.AUTH.FORGOT_PASSWORD,
  ROUTES.AUTH.RESET_PASSWORD,
  ROUTES.AUTH.VERIFY_EMAIL,
  ROUTES.PORTAL.LOGIN,
];

export const ROLE_DASHBOARDS = {
  CANDIDATE: ROUTES.CANDIDATE.DASHBOARD,
  EMPLOYER: ROUTES.EMPLOYER.DASHBOARD,
  ADMIN: ROUTES.ADMIN.DASHBOARD,
  SUPER_ADMIN: ROUTES.SUPER_ADMIN.DASHBOARD,
} as const;
