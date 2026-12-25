/**
 * The staff dashboard's headline figures: each with the permission of the
 * page it opens, the period before to compare with, and its last 30 days.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { realViews } from '../analytics/visits';
import { countOf, type Count } from './counts';
import { peopleSeen } from './people-active';
import type { When } from './when';

/** When the visitor records begin (16 Nov 2026; later on, what the retention keeps) */
async function viewsBegan(): Promise<Date | null> {
  const [row] = await prisma.$queryRaw<Array<{ since: Date | null }>>`
    SELECT MIN(v."createdAt") AS "since" FROM "PageView" v`;
  return row?.since ?? null;
}

const visits = async (when: When) =>
  countOf(
    Prisma.sql`SELECT v."createdAt" AS "at", v."sessionId" AS "id" FROM "PageView" v
      WHERE ${realViews(when.since, when.to)}`,
    when,
    { distinct: true, recordsSince: await viewsBegan() }
  );

const activePeople = async (when: When) =>
  countOf(peopleSeen(when.since), when, { distinct: true, recordsSince: await viewsBegan() });

const signUps = (role: 'CANDIDATE' | 'EMPLOYER') => (when: When) =>
  countOf(
    Prisma.sql`SELECT u."createdAt" AS "at", 1 AS "n" FROM "User" u
      WHERE u."createdAt" >= ${when.since} AND u."role"::text = ${role}`,
    when
  );

const applications = (when: When) =>
  countOf(
    Prisma.sql`SELECT a."appliedAt" AS "at", 1 AS "n" FROM "JobApplication" a
      WHERE a."appliedAt" >= ${when.since}`,
    when
  );

/** People who left their details and went to apply on the employer's own site, once a job */
const employerSiteApplies = async (when: When) => {
  const [row] = await prisma.$queryRaw<Array<{ since: Date | null }>>`
    SELECT MIN(l."firstAt") AS "since" FROM "ExternalApplyLead" l`;
  return countOf(
    Prisma.sql`SELECT l."firstAt" AS "at", 1 AS "n" FROM "ExternalApplyLead" l
      WHERE l."firstAt" >= ${when.since}`,
    when,
    { recordsSince: row?.since ?? null }
  );
};

/** Payments taken, in paise, as the Financial Centre counts them */
const revenue = (when: When) =>
  countOf(
    Prisma.sql`SELECT p."capturedAt" AS "at", p."capturedPaise" AS "n" FROM "Payment" p
      WHERE p."status" = 'CAPTURED' AND p."capturedAt" >= ${when.since}`,
    when
  );

/** Who wrote in, each by the way they did. Nobody is counted twice: a contact
 *  message that became a ticket is the ticket, an enquiry made from one too. */
const tickets = (when: When) =>
  countOf(
    Prisma.sql`SELECT t."createdAt" AS "at", 1 AS "n" FROM "SupportTicket" t
      WHERE t."createdAt" >= ${when.since} AND NOT t."isSpam"`,
    when
  );
const contactMessages = (when: When) =>
  countOf(
    Prisma.sql`SELECT m."createdAt" AS "at", 1 AS "n" FROM "ContactMessage" m
      WHERE m."createdAt" >= ${when.since} AND m."ticketId" IS NULL`,
    when
  );
const hiringEnquiries = (when: When) =>
  countOf(
    Prisma.sql`SELECT h."createdAt" AS "at", 1 AS "n" FROM "HiringEnquiry" h
      WHERE h."createdAt" >= ${when.since} AND h."status" <> 'SPAM'
        AND h."convertedFromTicketId" IS NULL`,
    when
  );
const quoteRequests = (when: When) =>
  countOf(
    Prisma.sql`SELECT q."createdAt" AS "at", 1 AS "n" FROM "QuoteRequest" q
      WHERE q."createdAt" >= ${when.since}`,
    when
  );

export const FIGURES = {
  visits: { permission: 'analytics.conversions', count: visits },
  candidates: { permission: 'analytics.overview', count: signUps('CANDIDATE') },
  employers: { permission: 'analytics.overview', count: signUps('EMPLOYER') },
  activePeople: { permission: 'analytics.users', count: activePeople },
  applications: { permission: 'analytics.overview', count: applications },
  employerSiteApplies: { permission: 'analytics.overview', count: employerSiteApplies },
  revenue: { permission: 'billing.dashboard', count: revenue },
  tickets: { permission: 'support.tickets.view_all', count: tickets },
  contactMessages: { permission: 'support.contact.view', count: contactMessages },
  hiringEnquiries: { permission: 'support.enquiries.view', count: hiringEnquiries },
  quoteRequests: { permission: 'billing.quotes.view', count: quoteRequests },
} satisfies Record<string, { permission: string; count: (when: When) => Promise<Count> }>;

export type FigureKey = keyof typeof FIGURES;
export const FIGURE_KEYS = Object.keys(FIGURES) as FigureKey[];
