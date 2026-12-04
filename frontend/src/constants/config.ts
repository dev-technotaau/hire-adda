export const APP_CONFIG = {
  name: 'Hire Adda',
  description: "India's Leading Job Portal & Recruitment Platform",
  url: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
  apiUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1',
  socketUrl: process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000',
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@hireadda.in',
} as const;

/** API base URL without the version prefix (e.g. /api/v1 → /api). Useful for
 *  endpoints that live outside the versioned namespace such as /csrf-token or
 *  /config/*.  */
export const API_BASE_URL = APP_CONFIG.apiUrl.replace(/\/v\d+$/, '');

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  JOBS_PER_PAGE: 20,
  CANDIDATES_PER_PAGE: 20,
  APPLICATIONS_PER_PAGE: 15,
  NOTIFICATIONS_PER_PAGE: 20,
  USERS_PER_PAGE: 25,
  AUDIT_LOGS_PER_PAGE: 50,
} as const;

export const FILE_LIMITS = {
  RESUME_MAX_SIZE: 5 * 1024 * 1024, // 5MB
  AVATAR_MAX_SIZE: 5 * 1024 * 1024, // 5MB
  LOGO_MAX_SIZE: 5 * 1024 * 1024, // 5MB
  COVER_MAX_SIZE: 5 * 1024 * 1024, // 5MB
  RESUME_TYPES: [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
  RESUME_EXTENSIONS: ['.pdf', '.doc', '.docx'],
  IMAGE_EXTENSIONS: ['.jpg', '.jpeg', '.png', '.webp'],
} as const;

/** Fallback defaults — overridden by usePasswordRules() which fetches from backend */
export const PASSWORD_RULES_DEFAULTS = {
  MIN_LENGTH: 8,
  MAX_LENGTH: 128,
  REQUIRE_UPPERCASE: true,
  REQUIRE_LOWERCASE: true,
  REQUIRE_NUMBER: true,
  REQUIRE_SPECIAL: true,
} as const;

export type PasswordRules = {
  MIN_LENGTH: number;
  MAX_LENGTH: number;
  REQUIRE_UPPERCASE: boolean;
  REQUIRE_LOWERCASE: boolean;
  REQUIRE_NUMBER: boolean;
  REQUIRE_SPECIAL: boolean;
};

export type AccountSecurity = {
  MAX_LOGIN_ATTEMPTS: number;
  LOCK_DURATION_MINUTES: number;
  SESSION_TIMEOUT_HOURS: number;
  SESSION_MAX_AGE_HOURS: number;
  ADMIN_SESSION_TIMEOUT_MINUTES: number;
  ADMIN_SESSION_MAX_AGE_HOURS: number;
  MAX_SESSIONS_PER_USER: number;
  PASSWORD_RESET_EXPIRY_HOURS: number;
  PASSWORD_RESET_MAX_ATTEMPTS: number;
};

export const ACCOUNT_SECURITY_DEFAULTS: AccountSecurity = {
  MAX_LOGIN_ATTEMPTS: 5,
  LOCK_DURATION_MINUTES: 15,
  SESSION_TIMEOUT_HOURS: 24,
  SESSION_MAX_AGE_HOURS: 720,
  ADMIN_SESSION_TIMEOUT_MINUTES: 60,
  ADMIN_SESSION_MAX_AGE_HOURS: 24,
  MAX_SESSIONS_PER_USER: 5,
  PASSWORD_RESET_EXPIRY_HOURS: 1,
  PASSWORD_RESET_MAX_ATTEMPTS: 5,
};

export type SecurityConfig = {
  password: PasswordRules;
  account: AccountSecurity;
};

/** Fallback defaults — overridden by useOtpConfig() which fetches from backend */
export const OTP_CONFIG_DEFAULTS = {
  LENGTH: 6,
  RESEND_COOLDOWN: 60, // seconds
  EXPIRY: 600, // 10 minutes (matches backend OTP_EXPIRY_MINUTES)
  MAX_RESEND_ATTEMPTS: 5,
} as const;

export type OtpConfig = {
  LENGTH: number;
  RESEND_COOLDOWN: number;
  EXPIRY: number;
  MAX_RESEND_ATTEMPTS: number;
};

export const QUERY_KEYS = {
  AUTH: {
    ME: ['auth', 'me'],
    CONTACT_REMINDERS: ['auth', 'contact-reminders'],
    WHATSAPP_OPT_IN: ['auth', 'whatsapp-opt-in'],
  },
  JOBS: {
    LIST: ['jobs', 'list'],
    DETAIL: (id: string) => ['jobs', 'detail', id],
    SEARCH: (filters: Record<string, unknown>) => ['jobs', 'search', filters],
    APPLIED: ['jobs', 'applied'],
    SAVED: ['jobs', 'saved'],
    MY_JOBS: ['jobs', 'my-jobs'],
    APPLICATIONS: (jobId: string) => ['jobs', 'applications', jobId],
    APPLICATION_DETAIL: (id: string) => ['jobs', 'application', id],
  },
  CANDIDATES: {
    PROFILE: ['candidates', 'profile'],
    DASHBOARD: ['candidates', 'dashboard'],
    COMPLETENESS: ['candidates', 'completeness'],
    PROJECT_BRIEFS: (skills: string[]) => ['candidates', 'project-briefs', skills],
    // What depends on the career stage goes under PROFILE (as does
    // RECOMMENDATIONS.STAGE_COACH), so saving the profile refreshes it. Until
    // 30 Nov 2026 most didn't, and kept the old stage's for minutes
    STAGE_INSIGHTS: ['candidates', 'profile', 'stage-insights'],
    STAGE_ALERTS: ['candidates', 'profile', 'stage-alerts'],
    PAY_INSIGHTS: ['candidates', 'profile', 'pay-insights'],
    INTERVIEW_PREP: (family: string | null) => ['candidates', 'profile', 'interview-prep', family],
    ANONYMOUS: ['candidates', 'profile', 'anonymous'],
    MENU: ['candidates', 'profile', 'menu'],
    CONNECT_REQUESTS: ['candidates', 'connect-requests'],
    PROFILE_VIEWS: ['candidates', 'profile-views'],
    SEARCH: (filters: Record<string, unknown>) => ['candidates', 'search', filters],
    DETAIL: (id: string) => ['candidates', 'detail', id],
    ANALYTICS: (filters: Record<string, unknown>) => ['candidates', 'analytics', filters],
    JOB_ALERTS: ['candidates', 'job-alerts'],
    JOB_ALERT_MATCHES: (id: string) => ['candidates', 'job-alert-matches', id],
    PARSED_RESUME: ['candidates', 'parsed-resume'],
    RESUME_PARSE_QUOTA: ['candidates', 'resume-parse-quota'],
  },
  EMPLOYERS: {
    DASHBOARD: ['employers', 'dashboard'],
    COMPANY: ['employers', 'company'],
    COMPLETENESS: ['employers', 'completeness'],
    OFFICE_PHOTOS: ['employers', 'office-photos'],
    PROFILE_VIEWS: ['employers', 'profile-views'],
    SAVED_CANDIDATES: ['employers', 'saved-candidates'],
    APPLICATIONS: ['employers', 'applications'],
    ANALYTICS: (filters: Record<string, unknown>) => ['employers', 'analytics', filters],
    PUBLIC_PROFILE: (id: string) => ['employers', 'public-profile', id],
  },
  NOTIFICATIONS: {
    LIST: ['notifications', 'list'],
    UNREAD_COUNT: ['notifications', 'unread-count'],
  },
  SESSIONS: {
    LIST: ['sessions', 'list'],
    REAUTH: ['sessions', 'reauth'],
  },
  DRAFTS: {
    LIST: ['drafts', 'list'],
    DETAIL: (id: string) => ['drafts', 'detail', id],
  },
  ADMIN: {
    STATS: ['admin', 'stats'],
    COMPREHENSIVE_STATS: ['admin', 'comprehensive-stats'],
    USERS: (filters: Record<string, unknown>) => ['admin', 'users', filters],
    USER_DETAIL: (id: string) => ['admin', 'user', id],
    ACTIVITY: ['admin', 'activity'],
    ANALYTICS: (filters: Record<string, unknown>) => ['admin', 'analytics', filters],
    AUDIT_LOGS: (filters: Record<string, unknown>) => ['admin', 'audit-logs', filters],
    JOBS: (filters: Record<string, unknown>) => ['admin', 'jobs', filters],
    APPLICATIONS: (filters: Record<string, unknown>) => ['admin', 'applications', filters],
    APPLICATION_STATS: ['admin', 'application-stats'],
    EMAIL_TEMPLATES: ['admin', 'email-templates'],
    EMAIL_PREVIEW: (template: string) => ['admin', 'email-preview', template],
    MODERATION_KEYWORDS: ['admin', 'moderation-keywords'],
    LIVE_COUNTERS: ['admin', 'live-counters'],
    KAFKA_EVENTS: ['admin', 'kafka-events'],
    DAILY_ACTIVE_USERS: ['admin', 'daily-active-users'],
  },
  WEBAUTHN: {
    CREDENTIALS: ['webauthn', 'credentials'],
  },
  WEBHOOKS: {
    LIST: ['webhooks', 'list'],
    DETAIL: (id: string) => ['webhooks', 'detail', id],
    DELIVERIES: (id: string) => ['webhooks', id, 'deliveries'],
  },
  RECOMMENDATIONS: {
    JOBS: ['recommendations', 'jobs'],
    CANDIDATES: (jobId: string) => ['recommendations', 'candidates', jobId],
    FEED: (filters: Record<string, unknown>) => ['recommendations', 'feed', filters],
    /** A candidate's match on one job (its page) */
    MATCH: (jobId: string) => ['recommendations', 'match', jobId],
    /** A candidate's match on a page's jobs, by their ids */
    JOBS_MATCH: (ids: string[]) => ['recommendations', 'jobs-match', ids],
    /** Searches to offer a candidate on the job search */
    SEARCHES: ['recommendations', 'searches'],
    /** "Companies hiring for you" */
    COMPANIES: ['recommendations', 'companies'],
    /** How a page's companies fit a candidate, by their ids */
    COMPANIES_FIT: (ids: string[]) => ['recommendations', 'companies-fit', ids],
    /** The companies search in a candidate's best-fit order */
    COMPANIES_SEARCH: (filters: Record<string, unknown>) => [
      'recommendations',
      'companies-search',
      filters,
    ],
    /** The match coach for one job (Candidate Premium) */
    COACH: (jobId: string) => ['recommendations', 'coach', jobId],
    /** Jobs one profile step away */
    ONE_STEP: (page: number, limit: number) => ['recommendations', 'one-step', page, limit],
    /** Skill gaps for the target role */
    SKILL_GAPS: ['recommendations', 'skill-gaps'],
    /** Under the profile, as the other cards for their stage are (CANDIDATES) */
    STAGE_COACH: ['candidates', 'profile', 'stage-coach'],
    /** What matters most to the candidate */
    PRIORITIES: ['recommendations', 'priorities'],
    /** Where they stand among a few jobs' applicants */
    STANDING: (jobIds: string[]) => ['recommendations', 'standing', jobIds],
    // The employer plans' matching (20 Nov 2026)
    /** The job coach for one of the company's jobs */
    EMPLOYER_COACH: (jobId: string) => ['recommendations', 'employer', 'coach', jobId],
    /** The job coach for a job being written, by its fields */
    EMPLOYER_DRAFT_COACH: (fields: Record<string, unknown>) => [
      'recommendations',
      'employer',
      'draft-coach',
      fields,
    ],
    /** Close fits for a live job */
    EMPLOYER_CLOSE_FITS: (jobId: string) => ['recommendations', 'employer', 'close-fits', jobId],
    /** A job's hiring priorities */
    EMPLOYER_PRIORITIES: (jobId: string) => ['recommendations', 'employer', 'priorities', jobId],
    /** How a job compares */
    EMPLOYER_BENCHMARK: (jobId: string) => ['recommendations', 'employer', 'benchmark', jobId],
    /** An applicant's breakdown */
    EMPLOYER_APPLICATION_BREAKDOWN: (applicationId: string) => [
      'recommendations',
      'employer',
      'application-breakdown',
      applicationId,
    ],
    /** A candidate's breakdown against one job */
    EMPLOYER_CANDIDATE_BREAKDOWN: (candidateId: string, jobId: string) => [
      'recommendations',
      'employer',
      'candidate-breakdown',
      candidateId,
      jobId,
    ],
  },
  CONFIG: {
    OTP: ['config', 'otp'],
    SECURITY: ['config', 'security'],
  },
  FEATURE_FLAGS: {
    CLIENT: ['feature-flags', 'client'],
    ALL: ['feature-flags', 'all'],
  },
  ADVANCED_ANALYTICS: {
    SKILLS: ['advanced-analytics', 'skills'],
    FUNNEL: (startDate?: string, endDate?: string) => [
      'advanced-analytics',
      'funnel',
      startDate,
      endDate,
    ],
    USER_GROWTH: (startDate?: string, endDate?: string) => [
      'advanced-analytics',
      'user-growth',
      startDate,
      endDate,
    ],
    SALARY: ['advanced-analytics', 'salary'],
    JOB_TRENDS: (startDate?: string, endDate?: string) => [
      'advanced-analytics',
      'job-trends',
      startDate,
      endDate,
    ],
  },
  VERIFICATIONS: {
    MINE: ['verifications', 'mine'],
    PENDING: (filters: Record<string, unknown>) => ['verifications', 'pending', filters],
    ALL: (filters: Record<string, unknown>) => ['verifications', 'all', filters],
    STATS: ['verifications', 'stats'],
    DETAIL: (id: string) => ['verifications', 'detail', id],
    GST_RECHECKS: ['verifications', 'gst-rechecks'],
  },
  SAVED_SEARCHES: {
    LIST: (type?: string) => ['saved-searches', 'list', type],
  },
  TICKETS: {
    MY_LIST: ['tickets', 'my-list'],
    ALL_LIST: ['tickets', 'all-list'],
    DETAIL: (id: string) => ['tickets', 'detail', id],
    STATS: ['tickets', 'stats'],
    ANALYTICS: ['tickets', 'analytics'],
    INSIGHTS: (id: string) => ['tickets', 'insights', id],
    REPLY_ASSIST: (id: string) => ['tickets', 'reply-assist', id],
    AGENTS: ['tickets', 'agents'],
    MACROS: ['tickets', 'macros'],
    RULES: ['tickets', 'automation-rules'],
    SETTINGS: ['tickets', 'settings'],
    PUBLIC: (num: string) => ['tickets', 'public', num],
    CONTACT_MESSAGES: (filters: Record<string, unknown>) => ['contact-messages', filters],
  },
  HIRING_ENQUIRIES: {
    LIST: (filters: Record<string, unknown>) => ['hiring-enquiries', 'list', filters],
    STATS: ['hiring-enquiries', 'stats'],
    TEAM: ['hiring-enquiries', 'team'],
    DETAIL: (id: string) => ['hiring-enquiries', 'detail', id],
    MINE: ['hiring-enquiries', 'mine'],
  },
  SUPER_ADMIN: {
    ADMINS: ['super-admin', 'admins'],
    USER_SESSIONS: (id: string) => ['super-admin', 'user-sessions', id],
  },
} as const;

export const EXPERIENCE_BUCKETS: readonly {
  label: string;
  min: number;
  max: number | undefined;
}[] = [
  { label: 'Fresher', min: 0, max: 1 },
  { label: '1-3 years', min: 1, max: 3 },
  { label: '3-5 years', min: 3, max: 5 },
  { label: '5-8 years', min: 5, max: 8 },
  { label: '8-12 years', min: 8, max: 12 },
  { label: '12+ years', min: 12, max: undefined },
];

/**
 * Largest body the BFF proxy can carry, in bytes.
 *
 * The browser does not talk to the backend directly: every request goes through
 * the Next.js BFF proxy, which buffers the whole body
 * (`await request.arrayBuffer()`) before forwarding it. Serverless platforms cap
 * that request body — Vercel at 4.5 MB — so anything larger dies inside the
 * proxy with a platform error that never reaches our error handling.
 *
 * This is NOT the upload limit any more. It is the threshold at which a file
 * stops riding through the proxy and is PUT straight to storage instead (see
 * `whatsappService.sendMedia`), which is what makes an ordinary 12 MB video or
 * 40 MB PDF sendable at all. Raise NEXT_PUBLIC_MAX_UPLOAD_MB on a self-hosted
 * deployment whose proxy has no such cap, to keep more sends on the simpler
 * one-request path.
 *
 * Hire Adda is self-hosted: the ingress (20m), the BFF (`proxyClientMaxBodySize`
 * 20mb, next.config.ts) and the in-cluster nginx (20M) all take 20 MB bodies,
 * so its default is 19 MB, leaving room for the form's other fields. (The
 * module's 4 MB default was Vercel's limit.) Only a document over that goes
 * straight to storage, which needs the R2 upload origin in the CSP
 * (NEXT_PUBLIC_R2_UPLOAD_ORIGIN, proxy.ts) and the bucket's CORS rule.
 */
export const MAX_UPLOAD_BYTES =
  Math.round(parseFloat(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB || '19') * 1024 * 1024) ||
  19 * 1024 * 1024;

/** Human-readable form of {@link MAX_UPLOAD_BYTES}, for error copy. */
export const MAX_UPLOAD_LABEL = `${(MAX_UPLOAD_BYTES / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;

/**
 * What WhatsApp itself accepts, per kind of attachment.
 *
 * Mirrors META_MEDIA_LIMITS in backend/src/controllers/whatsapp-inbox.controller.ts
 * — keep the two in step. The UI used to enforce a single flat 4 MB cap taken
 * from the proxy's body limit, so a 6 MB contract PDF, a 10 MB brochure and a
 * 12 MB product video were all refused as though WhatsApp could not carry them,
 * with a message ("The maximum upload size is 4 MB") that read like a product
 * decision rather than a hosting artefact.
 */
export const WA_MEDIA_LIMITS = {
  image: 5 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  // Meta's STATIC sticker ceiling; an animated one may be five times as large.
  sticker: 100 * 1024,
  document: 100 * 1024 * 1024,
} as const;

export type WaMediaKind = keyof typeof WA_MEDIA_LIMITS;

/** Meta's ceiling for an ANIMATED WebP sticker. */
export const WA_ANIMATED_STICKER_LIMIT = 500 * 1024;

/**
 * The ceiling this gate applies to a kind.
 *
 * Telling a static WebP from an animated one means reading the file's RIFF
 * header, which the server does on the bytes it receives. The browser gate is a
 * courtesy check, so it uses the permissive figure: refusing a perfectly legal
 * 300 KB animated sticker in the picker would be worse than letting the server
 * be the one to say no to an oversized static one.
 */
export function waMediaLimit(kind: WaMediaKind): number {
  return kind === 'sticker' ? WA_ANIMATED_STICKER_LIMIT : WA_MEDIA_LIMITS[kind];
}

/**
 * Which limit applies to a file, by mime type (and, for WEBP, its size). Mirrors
 * `mediaKindForMime` on the backend: only jpeg/png ride as an `image` and only
 * mp4/3gpp as a `video`; everything else Meta will not take natively is sent as
 * a document.
 */
export function waMediaKind(mime: string, size?: number, animated?: boolean): WaMediaKind {
  if (mime === 'video/mp4' || mime === 'video/3gpp') return 'video';
  if (mime === 'image/jpeg' || mime === 'image/png') return 'image';
  // WEBP goes out as a STICKER, which is how Meta classifies it — the picker
  // used to call it a document, so a sticker arrived as a file card the customer
  // had to download, and the sticker ceiling was never applied to anything.
  // Over that ceiling it cannot be a sticker at all, so it keeps the old
  // document behaviour instead of becoming unsendable.
  if (mime === 'image/webp') {
    // `animated` comes from the file's own RIFF header when the caller has read
    // it (see lib/wa-webp). Without it this keeps the permissive animated
    // ceiling, which is the old courtesy behaviour — but with it, a 300 KB
    // STATIC webp resolves to `document` here exactly as it does on the server,
    // instead of being announced as a sticker and then delivered as a file card.
    const ceiling = animated === false ? WA_MEDIA_LIMITS.sticker : WA_ANIMATED_STICKER_LIMIT;
    return size !== undefined && size > ceiling ? 'document' : 'sticker';
  }
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

/**
 * Throws an operator-readable error when a picked file exceeds WhatsApp's limit
 * for its kind. Call before building the FormData, not after.
 */
const KIND_LABEL: Record<WaMediaKind, string> = {
  image: 'an image',
  video: 'a video',
  audio: 'an audio file',
  sticker: 'a sticker',
  document: 'a document',
};

export function assertWaMediaSize(file: File): void {
  const kind = waMediaKind(file.type || 'application/octet-stream', file.size);
  const limit = waMediaLimit(kind);
  if (file.size > limit) {
    const limitLabel =
      limit < 1024 * 1024
        ? `${Math.round(limit / 1024)} KB`
        : `${Math.round(limit / (1024 * 1024))} MB`;
    throw new Error(
      `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB. ` +
        `WhatsApp accepts at most ${limitLabel} for ${KIND_LABEL[kind]}.`,
    );
  }
}

/**
 * Size gate for uploads that still go THROUGH the proxy (template header
 * samples), where the platform body limit really is the ceiling.
 */
export function assertUploadSize(file: File): void {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB. ` +
        `Files sent this way must be under ${MAX_UPLOAD_LABEL} on this deployment.`,
    );
  }
}

/**
 * How many phone numbers a pasted/uploaded campaign audience may carry.
 *
 * Mirrors WA_UPLOAD_PHONE_MAX in backend/src/schemas/whatsapp.schema.ts — keep
 * the two in step. Stating it next to the textarea is the point: an over-large
 * paste used to be rejected by the body parser as a bare 413, which the wizard
 * surfaced as "Failed to create campaign" and which named no number the operator
 * could act on.
 */
export const WA_UPLOAD_PHONE_MAX = 20_000;

/**
 * How many BYTES of that audience may travel in the request body.
 *
 * Mirrors WA_UPLOAD_PAYLOAD_MAX_BYTES in backend/src/schemas/whatsapp.schema.ts —
 * keep the two in step. The row cap above does not bound a personalised list: the
 * same 20,000 rows are ~310 KB as bare numbers but ~2 MB once each carries a name
 * and two columns, so a fully in-spec upload could pass the row check here and
 * still be refused by the request parser — a 413 the wizard can only render as
 * "Failed to create campaign".
 */
export const WA_UPLOAD_PAYLOAD_MAX_BYTES = 6 * 1024 * 1024;
