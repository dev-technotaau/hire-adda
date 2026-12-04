/**
 * JSON bodies larger than the global 10 KB parser allows (app.ts), by path.
 *
 * Most routes take a few fields, so the global parser keeps bodies small. These
 * paths take more because their schemas do: lists of ids, long messages,
 * imports, WhatsApp content. Until 16 Nov 2026 a valid request to any of them
 * past 10 KB was refused with "The request body is larger than 10 KB"; each
 * limit below now holds what its schemas allow (`npm run audit:body-limits`
 * sizes every route's body schema against the parser in front of it).
 *
 * Sized for text in any script: a schema caps characters, the parser counts
 * bytes, and Hindi in UTF-8 is 3 bytes a character, so a valid 5,000-character
 * message in Devanagari is about 15 KB. The sizes noted are that worst case.
 * The schemas still cap each field, and a body past these limits is still
 * refused with a 413.
 *
 * `sessionOnly`: every route behind the path needs a signed-in user, so the
 * bigger parser is only used for a request that carries a session (body parsers
 * run before authentication: middleware/large-json.ts).
 *
 * app.ts mounts these after its narrower parsers (WhatsApp campaigns and bulk
 * lists, email, external jobs, the job editor), so those paths keep their own.
 */
export const LARGER_JSON_BODIES: ReadonlyArray<{
  limit: string;
  paths: readonly string[];
  sessionOnly?: boolean;
}> = [
  {
    limit: '64kb',
    paths: [
      // Beacons; the browser caps sendBeacon and keepalive fetches at 64 KB anyway.
      // Visitor analytics batches 30 events, 10 page views and 60 clicks
      '/api/v1/public/track',
      '/api/v1/public/search-events', // 20 search events (~40 KB)
      '/api/v1/hiring-enquiries', // the enquiry form and staff emails
      '/api/v1/contact', // the contact form (~16 KB)
      '/api/v1/candidates/me', // a candidate's profile (~14 KB) and job alerts
      '/api/v1/saved-candidates', // saving or removing up to 500 candidates (~19 KB)
      '/api/v1/super-admin/curated-listings', // reordering (~42 KB)
      // Career content: up to 500 approved or archived at once, or a long one (~20 KB)
      '/api/v1/super-admin/career-stage',
      '/api/v1/reports', // report filters (~16 KB)
      '/api/v1/external-jobs/bot/opt-out', // an employer's opt-out form (~18 KB)
      '/api/v1/auth/me/ui-preferences', // (~13 KB)
      // The job coach reads a draft job: its skills, places and degrees (~22 KB;
      // 27 Nov 2026: a job with long lists got a 413 and no coaching)
      '/api/v1/recommendations/employer/job-coach',
    ],
  },
  {
    limit: '128kb',
    paths: [
      '/api/v1/tickets', // help desk messages, macros and automation rules (~112 KB)
      // A quote request: CV Enterprise (~16 KB), Assisted Hiring's 25 roles (~105 KB)
      '/api/v1/billing/quotes',
      // An offer: an Assisted Hiring one's roles and notes (~12 KB)
      '/api/v1/super-admin/quotes',
      '/api/v1/assisted-hiring', // a requirement and messages (~84 KB)
      '/api/v1/super-admin/assisted-hiring', // requests, profiles, deliveries, notes (~72 KB)
      '/api/v1/admin/locks', // a batch of record locks (~76 KB)
    ],
  },
  {
    limit: '256kb',
    sessionOnly: true,
    paths: [
      '/api/v1/employer', // team invites (~162 KB) and ATS connections (~15 KB)
      '/api/v1/employers/me', // the company profile, with its benefits (~195 KB)
      // Bulk actions on up to 1,000 users (~39 KB); new users and their profiles (~198 KB)
      '/api/v1/super-admin/users',
      '/api/v1/super-admin/admins', // new admins (~198 KB)
    ],
  },
  {
    limit: '512kb',
    sessionOnly: true,
    paths: [
      '/api/v1/super-admin/admin-control', // an admin's permissions (~352 KB of ids), roles
      '/api/v1/super-admin/candidate-data', // CV bundles and exports (~205 KB)
    ],
  },
  {
    limit: '2mb',
    sessionOnly: true,
    paths: [
      '/api/v1/super-admin/suggestions', // list imports (~1.2 MB) and bulk actions
    ],
  },
  {
    limit: '4mb',
    sessionOnly: true,
    paths: [
      // Template groups (500 ids added and 500 removed), templates, Flow JSON, bot
      // flows, canned replies, automations and settings
      '/api/v1/super-admin/whatsapp',
      // Community posts: 20 roles of rich text each (~2.3 MB), and Bulk Post's text
      '/api/v1/super-admin/community',
    ],
  },
];
