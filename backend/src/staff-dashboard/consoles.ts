/**
 * What each part of the staff menu has to say on the dashboard: three or four
 * numbers a console, counted as the console's own pages count them, each with
 * the permission of the page it opens.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { addDays, dateColumn, indiaDay, startOfIndiaDay } from '../community/india-time';
import { codeMasterOn } from '../ingest/engine';
import { getGlobalSettings } from '../ingest/policy/global-settings';
import { messageTotals } from '../services/whatsapp-analytics.service';
import { reportingTz } from '../services/whatsapp-reporting-tz';
import type { When } from './when';

/** A number, a word (the engine's state), a moment, or nothing to tell */
export type ConsoleValue = number | string | null;

interface Console {
  /** Each figure and the permission it needs; SUPER_ADMIN: super admins only */
  needs: Record<string, string>;
  load: (when: When) => Promise<Record<string, ConsoleValue>>;
}

export const SUPER_ADMIN_ONLY = 'SUPER_ADMIN';

/** One row of counts, its bigints as numbers and its moments as text */
async function counts(select: Prisma.Sql): Promise<Record<string, ConsoleValue>> {
  const [row] = await prisma.$queryRaw<Array<Record<string, unknown>>>(select);
  return Object.fromEntries(
    Object.entries(row ?? {}).map(([key, value]) => [
      key,
      value === null || value === undefined
        ? null
        : value instanceof Date
          ? value.toISOString()
          : Number(value),
    ])
  );
}

export const CONSOLES = {
  analytics: {
    needs: {
      searches: 'analytics.search',
      searchesNothing: 'analytics.search',
      agentRequests: 'analytics.agents',
      jobShares: 'analytics.shares',
      resumesRead: 'resume_insights.view',
    },
    // Searches with words typed, as Search Insights counts them
    load: (when) =>
      counts(Prisma.sql`
        WITH s AS (
          SELECT "searchId", BOOL_OR("query" IS NOT NULL) AS "worded",
                 BOOL_OR("resultCount" = 0) AS "nothing"
          FROM "SearchEvent" WHERE "kind" = 'SEARCH' AND "createdAt" >= ${when.from}
          GROUP BY 1
        )
        SELECT (SELECT COUNT(*) FROM s WHERE s."worded") AS "searches",
               (SELECT COUNT(*) FROM s WHERE s."worded" AND s."nothing") AS "searchesNothing",
               (SELECT COUNT(*) FROM "AgentEvent" WHERE "at" >= ${when.from}) AS "agentRequests",
               (SELECT COUNT(*) FROM "JobShare" WHERE "createdAt" >= ${when.from}) AS "jobShares",
               (SELECT COUNT(*) FROM "ResumeParseUsage"
                WHERE "createdAt" >= ${when.from} AND "status" = 'SUCCEEDED') AS "resumesRead"`),
  },
  people: {
    needs: {
      candidates: 'users.candidates.account.view',
      employers: 'users.employers.account.view',
      teams: 'teams.view',
      staff: SUPER_ADMIN_ONLY,
    },
    load: () =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "User" WHERE "role" = 'CANDIDATE') AS "candidates",
               (SELECT COUNT(*) FROM "User" WHERE "role" = 'EMPLOYER') AS "employers",
               (SELECT COUNT(DISTINCT "companyId") FROM "EmployerTeamMember"
                WHERE "status" = 'ACTIVE') AS "teams",
               (SELECT COUNT(*) FROM "User" WHERE "role" IN ('ADMIN', 'SUPER_ADMIN')) AS "staff"`),
  },
  content: {
    needs: {
      employerJobs: 'jobs.listing.view',
      applications: 'jobs.applications.view',
      verifiedCompanies: 'verifications.employer.view',
      reviews: 'reviews.view',
    },
    load: () =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "JobPost"
                WHERE "origin" = 'NATIVE' AND "status" = 'OPEN') AS "employerJobs",
               (SELECT COUNT(*) FROM "JobApplication") AS "applications",
               (SELECT COUNT(*) FROM "CompanyProfile" WHERE "isVerified") AS "verifiedCompanies",
               (SELECT COUNT(*) FROM "CompanyReview" WHERE "status" = 'APPROVED') AS "reviews"`),
  },
  community: {
    needs: {
      posts: 'community.insights.view',
      views: 'community.insights.view',
      contacts: 'community.insights.view',
    },
    // Its daily counts are kept by India's day, as its Insights page asks for them
    load: (when) => {
      const firstDay = addDays(indiaDay(when.to), 1 - when.days);
      return counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "CommunityPost"
                WHERE "publishedAt" >= ${startOfIndiaDay(firstDay)}) AS "posts",
               (SELECT COALESCE(SUM("views"), 0) FROM "CommunityPostDaily"
                WHERE "day" >= ${dateColumn(firstDay)}::date) AS "views",
               (SELECT COALESCE(SUM("contacts"), 0) FROM "CommunityPostDaily"
                WHERE "day" >= ${dateColumn(firstDay)}::date) AS "contacts"`);
    },
  },
  hiring: {
    needs: {
      vendors: 'vendors.view',
      vendorRequests: 'vendors.leads',
      connects: 'vendors.leads',
      assistedOpen: 'assisted_hiring.view',
    },
    load: (when) =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "VendorProfile") AS "vendors",
               (SELECT COUNT(*) FROM "VendorLead"
                WHERE "createdAt" >= ${when.from}) AS "vendorRequests",
               (SELECT COUNT(*) FROM "VendorEmployerConnect"
                WHERE "createdAt" >= ${when.from}) AS "connects",
               (SELECT COUNT(*) FROM "AssistedHiringRequest"
                WHERE "status" IN ('PENDING', 'CALL_SCHEDULED', 'IN_PROGRESS', 'DELIVERED'))
                 AS "assistedOpen"`),
  },
  support: {
    needs: {
      ticketsOpen: 'support.tickets.view_all',
      enquiriesOpen: 'support.enquiries.view',
      firstReplySeconds: 'support.analytics',
    },
    load: (when) =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "SupportTicket"
                WHERE "status" IN ('OPEN', 'IN_PROGRESS', 'AWAITING_REPLY') AND NOT "isSpam")
                 AS "ticketsOpen",
               (SELECT COUNT(*) FROM "HiringEnquiry"
                WHERE "status" IN ('NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL_SENT'))
                 AS "enquiriesOpen",
               (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (
                         ORDER BY EXTRACT(EPOCH FROM t."firstResponseAt" - t."createdAt"))
                FROM "SupportTicket" t
                WHERE t."firstResponseAt" >= ${when.from} AND NOT t."isSpam")
                 AS "firstReplySeconds"`),
  },
  whatsapp: {
    needs: {
      sent: 'whatsapp.analytics.view',
      delivered: 'whatsapp.analytics.view',
      received: 'whatsapp.analytics.view',
      lastMessage: 'whatsapp.analytics.view',
    },
    // The analytics page's own totals: old messages are pruned, their daily counts are kept
    load: async (when) => {
      const [totals, last] = await Promise.all([
        messageTotals({ tz: await reportingTz(), fromDaysAgo: when.days }),
        counts(Prisma.sql`SELECT MAX("createdAt") AS "lastMessage" FROM "WaMessage"`),
      ]);
      return {
        sent: totals.outbound,
        delivered: totals.delivered,
        received: totals.inbound,
        ...last,
      };
    },
  },
  email: {
    needs: {
      sent: 'email.analytics.view',
      opened: 'email.analytics.view',
      bounced: 'email.analytics.view',
      contacts: 'email.contacts.view',
    },
    load: (when) =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "EmailCampaignRecipient"
                WHERE NOT "isSeed" AND "sentAt" >= ${when.from}) AS "sent",
               (SELECT COUNT(*) FROM "EmailCampaignRecipient"
                WHERE NOT "isSeed" AND "openedAt" >= ${when.from}) AS "opened",
               (SELECT COUNT(*) FROM "EmailEvent"
                WHERE "eventType" = 'BOUNCE' AND "createdAt" >= ${when.from}) AS "bounced",
               (SELECT COUNT(*) FROM "EmailContact") AS "contacts"`),
  },
  externalJobs: {
    needs: {
      engine: 'external_jobs.overview.view',
      engineSince: 'external_jobs.overview.view',
      live: 'external_jobs.overview.view',
      added: 'external_jobs.overview.view',
      closed: 'external_jobs.overview.view',
      lastAdded: 'external_jobs.overview.view',
    },
    // The state first: a stopped engine is why no jobs were added
    load: async (when) => {
      const [settings, codeOn, jobs] = await Promise.all([
        getGlobalSettings(),
        codeMasterOn(),
        counts(Prisma.sql`
          SELECT COUNT(*) FILTER (WHERE "state" = 'ACTIVE') AS "live",
                 COUNT(*) FILTER (WHERE "publishedAt" >= ${when.from}) AS "added",
                 COUNT(*) FILTER (WHERE "closedAt" >= ${when.from}) AS "closed",
                 MAX("publishedAt") AS "lastAdded"
          FROM "ExternalJobLink"`),
      ]);
      return {
        engine: codeOn ? settings.state : 'OFF_IN_CODE',
        engineSince: codeOn ? settings.stateChangedAt : null,
        ...jobs,
      };
    },
  },
  billing: {
    needs: {
      ordersPaid: 'billing.dashboard',
      ordersUnpaid: 'billing.dashboard',
      activePlans: 'billing.dashboard',
      subscriptions: 'billing.dashboard',
    },
    load: (when) =>
      counts(Prisma.sql`
        SELECT (SELECT COUNT(*) FROM "Order" WHERE "paidAt" >= ${when.from}) AS "ordersPaid",
               (SELECT COUNT(*) FROM "Order"
                WHERE "createdAt" >= ${when.from}
                  AND "status" IN ('CREATED', 'ATTEMPTED', 'FAILED', 'EXPIRED')) AS "ordersUnpaid",
               (SELECT COUNT(*) FROM "Entitlement" e JOIN "Plan" p ON p."id" = e."planId"
                WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${when.to}
                  AND p."basePricePaise" > 0) AS "activePlans",
               (SELECT COUNT(*) FROM "Subscription"
                WHERE "status" IN ('ACTIVE', 'AUTHENTICATED')) AS "subscriptions"`),
  },
} satisfies Record<string, Console>;

export type ConsoleKey = keyof typeof CONSOLES;
export const CONSOLE_KEYS = Object.keys(CONSOLES) as ConsoleKey[];
/** Each console with its figures' names as plain text, for the code that walks them */
export const consoleOf = (key: ConsoleKey): Console => CONSOLES[key];
