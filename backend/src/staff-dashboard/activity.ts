/**
 * The latest things people did, for the staff dashboard's one list: each kind
 * only for someone who may open the page where it's listed.
 */
import { prisma } from '../config/prisma';

const EACH = 8;

export const ACTIVITY_KINDS = [
  'candidate',
  'employer',
  'job',
  'application',
  'employerSiteApply',
  'payment',
  'ticket',
  'contactMessage',
  'hiringEnquiry',
  'quoteRequest',
  'companyClaim',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ActivityItem {
  kind: ActivityKind;
  /** The record to open */
  id: string;
  at: string;
  /** Who: a person, or a company */
  who: string | null;
  /** What: a job's title, a ticket's subject, a plan's name */
  what: string | null;
  /** The job's company, or the person's */
  company: string | null;
  paise?: number;
}

type Loaded = Omit<ActivityItem, 'kind' | 'at'> & { at: Date | null };

const nameOf = (
  p: { firstName?: string | null; lastName?: string | null } | null | undefined
): string | null => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim() || null;

const signUps = (role: 'CANDIDATE' | 'EMPLOYER') => async (): Promise<Loaded[]> => {
  const users = await prisma.user.findMany({
    where: { role },
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      createdAt: true,
      companyProfile: { select: { companyName: true } },
    },
  });
  return users.map((u) => ({
    id: u.id,
    at: u.createdAt,
    who: nameOf(u),
    what: null,
    company: u.companyProfile?.companyName ?? null,
  }));
};

const jobs = async (): Promise<Loaded[]> => {
  // Employers' postings: the external jobs engine adds hundreds an hour
  const rows = await prisma.jobPost.findMany({
    where: { origin: 'NATIVE', status: { not: 'DRAFT' } },
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      title: true,
      createdAt: true,
      company: { select: { companyName: true } },
    },
  });
  return rows.map((j) => ({
    id: j.id,
    at: j.createdAt,
    who: null,
    what: j.title,
    company: j.company?.companyName ?? null,
  }));
};

const applications = async (): Promise<Loaded[]> => {
  const rows = await prisma.jobApplication.findMany({
    orderBy: { appliedAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      appliedAt: true,
      job: { select: { title: true, company: { select: { companyName: true } } } },
      candidate: { select: { user: { select: { firstName: true, lastName: true } } } },
    },
  });
  return rows.map((a) => ({
    id: a.id,
    at: a.appliedAt,
    who: nameOf(a.candidate?.user),
    what: a.job?.title ?? null,
    company: a.job?.company?.companyName ?? null,
  }));
};

const employerSiteApplies = async (): Promise<Loaded[]> => {
  const rows = await prisma.externalApplyLead.findMany({
    orderBy: { firstAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      name: true,
      firstAt: true,
      jobPost: { select: { title: true, company: { select: { companyName: true } } } },
    },
  });
  return rows.map((l) => ({
    id: l.id,
    at: l.firstAt,
    who: l.name.trim() || null,
    what: l.jobPost?.title ?? null,
    company: l.jobPost?.company?.companyName ?? null,
  }));
};

const payments = async (): Promise<Loaded[]> => {
  const rows = await prisma.order.findMany({
    where: { paidAt: { not: null } },
    orderBy: { paidAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      paidAt: true,
      totalPaise: true,
      plan: { select: { name: true } },
      user: {
        select: {
          firstName: true,
          lastName: true,
          companyProfile: { select: { companyName: true } },
        },
      },
    },
  });
  return rows.map((o) => ({
    id: o.id,
    at: o.paidAt,
    who: nameOf(o.user),
    what: o.plan?.name ?? null,
    company: o.user?.companyProfile?.companyName ?? null,
    paise: o.totalPaise,
  }));
};

const tickets = async (): Promise<Loaded[]> => {
  const rows = await prisma.supportTicket.findMany({
    where: { isSpam: false },
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      subject: true,
      createdAt: true,
      guestName: true,
      user: { select: { firstName: true, lastName: true } },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    at: t.createdAt,
    who: nameOf(t.user) ?? t.guestName,
    what: t.subject,
    company: null,
  }));
};

const contactMessages = async (): Promise<Loaded[]> => {
  const rows = await prisma.contactMessage.findMany({
    where: { ticketId: null },
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: { id: true, name: true, subject: true, createdAt: true },
  });
  return rows.map((m) => ({
    id: m.id,
    at: m.createdAt,
    who: m.name,
    what: m.subject,
    company: null,
  }));
};

const hiringEnquiries = async (): Promise<Loaded[]> => {
  const rows = await prisma.hiringEnquiry.findMany({
    where: { status: { not: 'SPAM' } },
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: { id: true, contactName: true, companyName: true, hiringFor: true, createdAt: true },
  });
  return rows.map((h) => ({
    id: h.id,
    at: h.createdAt,
    who: h.contactName,
    what: h.hiringFor,
    company: h.companyName,
  }));
};

const quoteRequests = async (): Promise<Loaded[]> => {
  const rows = await prisma.quoteRequest.findMany({
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: { id: true, contactPerson: true, companyName: true, createdAt: true },
  });
  return rows.map((q) => ({
    id: q.id,
    at: q.createdAt,
    who: q.contactPerson,
    what: null,
    company: q.companyName,
  }));
};

const companyClaims = async (): Promise<Loaded[]> => {
  const rows = await prisma.companyClaim.findMany({
    orderBy: { createdAt: 'desc' },
    take: EACH,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      createdAt: true,
      company: { select: { companyName: true } },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    at: c.createdAt,
    who: nameOf(c),
    what: null,
    company: c.company?.companyName ?? null,
  }));
};

export const ACTIVITY: Record<ActivityKind, { permission: string; load: () => Promise<Loaded[]> }> =
  {
    candidate: { permission: 'users.candidates.account.view', load: signUps('CANDIDATE') },
    employer: { permission: 'users.employers.account.view', load: signUps('EMPLOYER') },
    job: { permission: 'jobs.listing.view', load: jobs },
    application: { permission: 'jobs.applications.view', load: applications },
    employerSiteApply: { permission: 'external_jobs.applicants.view', load: employerSiteApplies },
    payment: { permission: 'billing.orders.view', load: payments },
    ticket: { permission: 'support.tickets.view_all', load: tickets },
    contactMessage: { permission: 'support.contact.view', load: contactMessages },
    hiringEnquiry: { permission: 'support.enquiries.view', load: hiringEnquiries },
    quoteRequest: { permission: 'billing.quotes.view', load: quoteRequests },
    companyClaim: { permission: 'company_claims.view', load: companyClaims },
  };

/** The latest of one kind, newest first */
export async function latestOf(kind: ActivityKind): Promise<ActivityItem[]> {
  const rows = await ACTIVITY[kind].load();
  return rows.flatMap(({ at, ...row }) => (at ? [{ ...row, kind, at: at.toISOString() }] : []));
}
