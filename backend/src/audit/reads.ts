import crypto from 'crypto';
import { Role } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import logger from '../config/logger';

/**
 * Staff reads of personal data, in the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Owner decision: every admin view of personal data is logged. A staff
 * member's (ADMIN or SUPER_ADMIN) successful GET of a page that shows people's
 * data writes one entry:
 * - `ADMIN_DATA_VIEWED`: a list or a record (users, applicants,
 *   verifications, claims, tickets, inboxes, billing, resumes...);
 * - `ADMIN_FILE_DOWNLOADED`: a document or resume downloaded;
 * - `DATA_EXPORTED`: an export of a list.
 * Each says what was looked at (the URL, with the search typed, unless its
 * rule leaves it out) and how many rows came back. The same page again within
 * a minute is the same view, and counted once. Statistics, settings and live
 * counters show no one's data, and are not logged. The audit page's own reads
 * are logged by its controller (AUDIT_LOG_VIEWED).
 */

/**
 * How a page is logged: `action` instead of the one its path picks; `always`
 * when it shows people's data although its path reads like statistics (one
 * person's billing summary, email analytics listed by recipient).
 */
interface ReadRule {
  action?: string;
  always?: boolean;
  /** Keep the URL without what was searched for or chosen: that can be someone's details */
  pathOnly?: boolean;
}

/** Pages that show people's data (paths under /api/v1) and the record type they show. */
const PERSONAL: Array<[RegExp, string, ReadRule?]> = [
  [/^\/(?:admin|super-admin)\/(?:users|admins)(?:\/|$)/, 'User'],
  [/^\/admin\/applications(?:\/|$)/, 'JobApplication'],
  [/^\/admin\/companies(?:\/|$)/, 'CompanyProfile'],
  // The newest sign-ups and applications, with their emails (the Analytics
  // pages), and who did what last (the dashboard; its numbers name no one)
  [/^\/admin\/(?:activity|dashboard\/latest)(?:\/|$)/, 'User'],
  // A person's entries in the trail (the user page's Activity tab)
  [/^\/admin\/audit-logs(?:\/|$)/, 'AuditLog', { action: 'AUDIT_LOG_VIEWED' }],
  // Jobs carry the recruiter's name, email and phone
  [/^\/admin\/jobs(?:\/|$)/, 'JobPost'],
  [/^\/super-admin\/jobs\/[^/]+/, 'JobPost'],
  // Events and failed messages, with the people they were about
  [/^\/admin\/kafka-(?:events|dlq)(?:\/|$)/, 'KafkaEvent'],
  // Failed background jobs: a reason can quote the address a message went to
  [/^\/admin\/system\/queues(?:\/|$)/, 'QueueJob'],
  // Who asked for which export
  [/^\/admin\/export-jobs(?:\/|$)/, 'ExportJob'],
  // Staff accounts, who holds a permission, and what staff did (with IPs)
  [/^\/super-admin\/admin-control\/activity(?:\/|$)/, 'AdminActivityLog'],
  [/^\/super-admin\/admin-control\/(?:admins|holders)(?:\/|$)/, 'User'],
  // Candidate search and the candidates suggested for a job
  [/^\/candidates\/?$/, 'CandidateProfile'],
  [/^\/recommendations\/candidates(?:\/|$)/, 'CandidateProfile'],
  // Reviews, with who wrote them
  [/^\/super-admin\/(?:reviews|companies\/[^/]+\/reviews)(?:\/|$)/, 'CompanyReview'],
  // Who redeemed a coupon
  [/^\/super-admin\/coupons\/[^/]+/, 'Coupon'],
  // Who went to apply on an employer's site, with their contact details
  [/^\/super-admin\/external-jobs\/applicants(?:\/|$)/, 'ExternalApplyLead'],
  // Opt-out requests, with the requester's email
  [/^\/super-admin\/external-jobs\/notices\/requests(?:\/|$)/, 'EmployerOptOutRequest'],
  [/^\/super-admin\/billing\/users\/[^/]+\/summary/, 'Order', { always: true }],
  [
    /^\/super-admin\/email\/analytics\/(?:events|bounces|leaderboard)(?:\/|$)/,
    'EmailContact',
    { always: true },
  ],
  [/^\/candidates\/(?!me(?:\/|$))[^/]+/, 'CandidateProfile'],
  [/^\/jobs\/(?:applications\/[^/]+|[^/]+\/applications)/, 'JobApplication'],
  [/^\/verifications(?:\/|$)/, 'Verification'],
  [/^\/super-admin\/company-claims(?:\/|$)/, 'CompanyClaim'],
  [/^\/super-admin\/company-integrity(?:\/|$)/, 'CompanyProfile'],
  [/^\/super-admin\/assisted-hiring(?:\/|$)/, 'AssistedHiringRequest'],
  [/^\/hiring-enquiries(?:\/|$)/, 'HiringEnquiry'],
  [/^\/tickets(?:\/|$)/, 'SupportTicket'],
  [/^\/contact(?:\/|$)/, 'ContactMessage'],
  [
    /^\/super-admin\/email\/(?:threads|mailbox|contacts|sets|platform-users|campaigns\/[^/]+\/(?:recipients|audience)|suppressions|unsubscribes|inbox|messages|scheduled)/,
    'EmailContact',
  ],
  // The recipients' export is logged by its route (WA_RECIPIENTS_EXPORT)
  [
    /^\/super-admin\/whatsapp\/(?:conversations|contacts|messages|inbox|suppressions|campaigns\/[^/]+\/recipients(?!\/export))/,
    'WaContact',
  ],
  [/^\/super-admin\/teams(?:\/|$)/, 'EmployerTeamMember'],
  [/^\/super-admin\/vendors(?:\/|$)/, 'VendorProfile'],
  [/^\/super-admin\/(?:billing|invoices|entitlements|quotes)(?:\/|$)/, 'Order'],
  [/^\/super-admin\/resume-watermark\/(?:(?:on|off)-platform|trace)/, 'CandidateProfile'],
  // The candidate data desk's search (its exports are logged by their routes)
  [/^\/super-admin\/candidate-data\/?$/, 'CandidateProfile'],
  // Which candidate did what with the resume builder and the parser
  [/^\/super-admin\/resume-insights\/(?:events|candidates)(?:\/|$)/, 'ResumeBuilderEvent'],
  [/^\/super-admin\/resume-insights\/parses(?:\/|$)/, 'ResumeParseUsage'],
  [/^\/super-admin\/follows(?:\/|$)/, 'User'],
  // The community feed: recruiters' contact details and staff's own notes,
  // reporters' emails, and what Bulk Post read
  [
    /^\/super-admin\/community\/(?:schedule|posts(?:\/[0-9a-f-]{36}(?:\/removal|\/versions\/\d+)?)?)\/?$/,
    'CommunityPost',
    { pathOnly: true },
  ],
  [/^\/super-admin\/community\/reports\/?$/, 'CommunityReport', { pathOnly: true }],
  [
    /^\/super-admin\/community\/batches\/[^/]+\/(?:items|sources)(?:\/|$)/,
    'CommunityImport',
    { pathOnly: true },
  ],
  [/^\/reports\/[^/]+\/(?:download|rows)/, 'Report'],
  // The quick exports of users and jobs
  [/^\/reports\/(?:users|jobs)\/export/, 'Report'],
  // What AI agents asked, one event at a time, and its export (11 Dec 2026): a
  // question can name someone, so the URL is kept without what was searched for
  [/^\/super-admin\/ai-agents\/events(?:\/|$)/, 'AgentEvent', { pathOnly: true }],
];

/** Within those, the pages that show no one's data. */
const NOT_PERSONAL =
  /\/(?:stats|analytics|counts?|summary|facets|settings|config|health|presence|unread(?:-count)?|options|filters|meta|templates|macros|tags|permissions)(?:\/|$)/;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SECRET_QUERY = /([?&](?:token|secret|otp|password|signature|code)=)[^&#]*/gi;
const REPEAT_SECONDS = 60;

interface StaffRead {
  action: string;
  entity: string;
  entityId: string | null;
  pathOnly?: boolean;
}

/** What a staff GET of this path is, if it shows people's data. */
export function personalRead(path: string): StaffRead | null {
  const statistics = NOT_PERSONAL.test(path);
  const hit = PERSONAL.find(
    ([pattern, , rule]) => (!statistics || rule?.always) && pattern.test(path)
  );
  if (!hit) return null;
  const action =
    hit[2]?.action ??
    (/\/exports?(?:\/|$)/.test(path)
      ? 'DATA_EXPORTED'
      : /\/download(?:\/|$)/.test(path)
        ? 'ADMIN_FILE_DOWNLOADED'
        : 'ADMIN_DATA_VIEWED');
  return {
    action,
    entity: hit[1],
    entityId: UUID.exec(path)?.[0] ?? null,
    ...(hit[2]?.pathOnly ? { pathOnly: true } : {}),
  };
}

/** How many rows a response returned: its list, wherever the controller put it. */
function rowsIn(sent: unknown): number | undefined {
  const top = sent && typeof sent === 'object' ? (sent as Record<string, unknown>) : null;
  const data = top?.data;
  if (Array.isArray(data)) return data.length;
  if (data && typeof data === 'object') {
    for (const key of ['items', 'rows', 'users', 'results', 'data', 'list']) {
      const list = (data as Record<string, unknown>)[key];
      if (Array.isArray(list)) return list.length;
    }
    return 1;
  }
  return undefined;
}

/**
 * Log staff GETs of personal data. Mounted once, before the routers: it
 * learns who asked when the response is sent (authentication runs inside
 * each router).
 */
export function auditStaffReads() {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET') return next();
    // Express finds a route in any case, so this does too
    const path = (req.originalUrl.split('?')[0] ?? '').toLowerCase().replace(/^\/api\/v1/, '');
    const read = personalRead(path);
    if (!read) return next();

    let sent: unknown;
    const json = res.json.bind(res);
    res.json = ((payload?: unknown) => {
      sent = payload;
      return json(payload);
    }) as Response['json'];

    res.once('finish', () => {
      const user = req.user;
      if (!user || (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN)) return;
      if (res.statusCode >= 400 || res.statusCode === 304) return;
      // The route's own audit() entry says it already (middleware/audit.ts)
      if ((res.locals as Record<string, unknown> | undefined)?.auditedByRoute) return;
      void record(req, user.id, read, rowsIn(sent));
    });
    next();
  };
}

async function record(
  req: Request,
  userId: string,
  read: StaffRead,
  rows: number | undefined
): Promise<void> {
  try {
    const url = req.originalUrl.replace(SECRET_QUERY, '$1[REDACTED]');
    const { redis } = await import('../config/redis');
    const key = `audit:read:${userId}:${crypto.createHash('sha1').update(url).digest('hex')}`;
    // The same page again within a minute (a refetch, a second tab) is the same view
    const first = await redis.set(key, '1', 'EX', REPEAT_SECONDS, 'NX').catch(() => 'OK');
    if (first !== 'OK') return;
    const { AuditService } = await import('../services/audit.service');
    await AuditService.log({
      action: read.action,
      entity: read.entity,
      entityId: read.entityId,
      performedBy: userId,
      details: {
        method: 'GET',
        url: read.pathOnly ? url.split('?')[0] : url,
        status: req.res?.statusCode,
        ...(rows !== undefined ? { rows } : {}),
      },
    });
  } catch (err) {
    logger.debug('Staff read not audited', { err: err instanceof Error ? err.message : err });
  }
}
