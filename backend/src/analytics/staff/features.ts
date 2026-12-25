/**
 * Staff analytics, Features: every part of the product, how many people used
 * it and how often, against the period before (24 Dec 2026). The old page knew
 * sign-ups, jobs and applications; this is the rest.
 *
 * A new feature joins the list below with one query of ("at", "id"): when it
 * was used and by whom. What has no person (a visitor without an account) goes
 * by the visit.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { many, type Block, type Step } from '../blocks';
import { inEither } from '../measure';
import type { Period } from '../period';
import { covers, recordsBegan, type RecordKind } from '../records';
import type { Part } from '../run';
import { KEEP, type StaffContext } from './context';

type Who = 'Candidates' | 'Employers' | 'Visitors' | 'Everyone';
interface Feature {
  label: string;
  who: Who;
  href?: string;
  /** Rows of ("at", "id") over both periods; `during` keeps a column of moments to them */
  rows: (during: (at: Prisma.Sql) => Prisma.Sql) => Prisma.Sql;
  /** Records younger than the site: a period before them isn't compared */
  record?: RecordKind;
}

const table = (name: string, at: string, id: string, more?: string): Feature['rows'] => {
  const column = (c: string) => Prisma.raw(`x."${c}"`);
  return (during) => Prisma.sql`SELECT ${column(at)} AS "at", ${column(id)}::text AS "id"
    FROM ${Prisma.raw(`"${name}"`)} x WHERE ${during(column(at))}${more ? Prisma.raw(` AND ${more}`) : Prisma.empty}`;
};
/** Something the audit log keeps, done by the person themselves */
const audited =
  (...actions: string[]): Feature['rows'] =>
  (during) => Prisma.sql`
  SELECT l."createdAt" AS "at", l."performedBy" AS "id" FROM "AuditLog" l
  WHERE l."action" IN (${Prisma.join(actions)}) AND COALESCE(l."outcome", 'SUCCESS') = 'SUCCESS'
    AND COALESCE(l."actorRole", 'USER') NOT IN ('ADMIN', 'SUPER_ADMIN') AND ${during(Prisma.sql`l."createdAt"`)}`;
/** Something a page reported, by the visit it was done in */
const event =
  (...names: string[]): Feature['rows'] =>
  (during) => Prisma.sql`
  SELECT e."createdAt" AS "at", COALESCE(e."userId", e."sessionId", e."id") AS "id" FROM "TrackingEvent" e
  WHERE e."name" IN (${Prisma.join(names)}) AND ${during(Prisma.sql`e."createdAt"`)}`;
const searches =
  (...surfaces: string[]): Feature['rows'] =>
  (during) => Prisma.sql`
  SELECT e."createdAt" AS "at", COALESCE(e."userId", e."sessionId", e."searchId") AS "id" FROM "SearchEvent" e
  -- With words typed: landing pages show results too, to every crawler that runs scripts
  WHERE e."kind" = 'SEARCH' AND e."surface"::text IN (${Prisma.join(surfaces)}) AND e."query" IS NOT NULL
    AND COALESCE(e."page", 1) = 1 AND ${during(Prisma.sql`e."createdAt"`)}`;
const spent =
  (refType: string): Feature['rows'] =>
  (during) => Prisma.sql`
  SELECT l."createdAt" AS "at", l."userId" AS "id" FROM "ResourceLedger" l
  WHERE l."refType" = ${refType} AND l."reason" = 'CONSUME' AND ${during(Prisma.sql`l."createdAt"`)}`;
const verification = (types: string): Feature['rows'] =>
  table('VerificationRequest', 'createdAt', 'userId', `x."type"::text IN (${types})`);

export const FEATURES = {
  // ── Finding a job ──
  jobSearch: {
    label: 'Job search with words',
    who: 'Everyone',
    href: '/super-admin/search-insights',
    rows: searches('JOBS', 'CANDIDATE_JOBS'),
    record: 'searches',
  },
  apply: {
    label: 'Applying on Hire Adda',
    who: 'Candidates',
    href: '/admin/applications',
    rows: (during) => Prisma.sql`
      SELECT a."appliedAt" AS "at", a."candidateId" AS "id" FROM "JobApplication" a
      WHERE COALESCE(a."source", '') NOT IN ('EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED')
        AND ${during(Prisma.sql`a."appliedAt"`)}`,
  },
  applyElsewhere: {
    label: 'Applying on an employer’s site',
    who: 'Everyone',
    href: '/super-admin/external-jobs/applicants',
    rows: table('ExternalApplyLead', 'firstAt', 'email'),
    record: 'leads',
  },
  savedJobs: {
    label: 'Saving a job',
    who: 'Candidates',
    rows: table('SavedJob', 'createdAt', 'userId'),
  },
  alerts: {
    label: 'Job alerts made',
    who: 'Candidates',
    rows: table('JobAlert', 'createdAt', 'userId'),
  },
  matches: {
    label: 'Turning down a suggestion',
    who: 'Candidates',
    rows: table('DismissedRecommendation', 'createdAt', 'userId'),
  },
  shares: {
    label: 'Sharing a job',
    who: 'Everyone',
    href: '/super-admin/job-shares',
    rows: (during) => Prisma.sql`
      SELECT s."createdAt" AS "at", COALESCE(s."sharerId", s."sharerAnonId", s."id") AS "id"
      FROM "JobShare" s WHERE s."status" = 'SHARED' AND ${during(Prisma.sql`s."createdAt"`)}`,
  },
  companySearch: {
    label: 'Company search with words',
    who: 'Everyone',
    rows: searches('COMPANIES'),
    record: 'searches',
  },
  follows: {
    label: 'Following a company',
    who: 'Candidates',
    href: '/super-admin/follows',
    rows: table('CompanyFollow', 'createdAt', 'userId'),
  },
  reviews: {
    label: 'Reviewing a company',
    who: 'Everyone',
    href: '/super-admin/reviews',
    rows: table('CompanyReview', 'createdAt', 'fingerprintHash'),
  },
  // ── Being found ──
  resumeUpload: {
    label: 'Uploading a resume',
    who: 'Candidates',
    rows: audited('RESUME_UPLOAD'),
  },
  resumeRead: {
    label: 'AI resume reading',
    who: 'Candidates',
    href: '/super-admin/resume-insights',
    rows: table('ResumeParseUsage', 'createdAt', 'userId'),
  },
  resumeBuilder: {
    label: 'Resume Builder PDFs',
    who: 'Candidates',
    href: '/super-admin/resume-insights',
    rows: table(
      'ResumeBuilderEvent',
      'createdAt',
      'userId',
      `x."action" = 'GENERATE' AND x."userId" IS NOT NULL`
    ),
  },
  boost: { label: 'Profile Boost', who: 'Candidates', rows: spent('PROFILE_BOOST') },
  anonymous: {
    label: 'Anonymous profile changed',
    who: 'Candidates',
    rows: audited('CANDIDATE_ANONYMOUS_SET'),
  },
  idCheck: {
    label: 'ID and past job checks',
    who: 'Candidates',
    href: '/admin/verifications',
    rows: verification(`'IDENTITY', 'EMPLOYMENT'`),
  },
  // ── Hiring ──
  postJob: {
    label: 'Posting a job',
    who: 'Employers',
    href: '/super-admin/jobs',
    rows: table('JobPost', 'createdAt', 'companyId', `x."origin" = 'NATIVE'`),
  },
  templates: {
    label: 'Job templates',
    who: 'Employers',
    rows: table('JobTemplate', 'createdAt', 'companyId'),
  },
  applicants: {
    label: 'Moving an applicant',
    who: 'Employers',
    rows: audited('APPLICATION_STATUS_UPDATE', 'APPLICATION_SHORTLIST', 'APPLICATION_SELECT'),
  },
  cvSearch: {
    label: 'CV database search with words',
    who: 'Employers',
    rows: searches('CANDIDATES'),
    record: 'searches',
  },
  profileViews: {
    label: 'Opening a candidate',
    who: 'Employers',
    rows: table('ProfileView', 'createdAt', 'viewerId'),
    record: 'profileViews',
  },
  unlocks: { label: 'Unlocking a contact', who: 'Employers', rows: spent('CV_UNLOCK') },
  savedCandidates: {
    label: 'Saving a candidate',
    who: 'Employers',
    rows: table('SavedCandidate', 'savedAt', 'employerId'),
  },
  cvDownloads: {
    label: 'Downloading a resume',
    who: 'Employers',
    href: '/super-admin/resume-watermark',
    rows: table('CvDownload', 'createdAt', 'companyId', `x."companyId" IS NOT NULL`),
  },
  connects: {
    label: 'Asking to connect',
    who: 'Employers',
    rows: table('CandidateConnectRequest', 'createdAt', 'companyId'),
  },
  savedSearches: {
    label: 'Saving a search',
    who: 'Everyone',
    rows: table('SavedSearch', 'createdAt', 'userId'),
  },
  gst: {
    label: 'Company verification',
    who: 'Employers',
    href: '/admin/verifications',
    rows: verification(`'GST'`),
  },
  teams: {
    label: 'Inviting a teammate',
    who: 'Employers',
    href: '/super-admin/teams',
    rows: table('EmployerTeamMember', 'invitedAt', 'companyId'),
  },
  webhooks: {
    label: 'Webhooks and API keys made',
    who: 'Employers',
    href: '/super-admin/webhooks',
    rows: (during) => Prisma.sql`
      SELECT w."createdAt" AS "at", w."companyId" AS "id" FROM "WebhookEndpoint" w
      WHERE w."companyId" IS NOT NULL AND ${during(Prisma.sql`w."createdAt"`)}
      UNION ALL
      SELECT k."createdAt", k."companyId" FROM "ApiKey" k WHERE ${during(Prisma.sql`k."createdAt"`)}`,
  },
  ats: {
    label: 'Connecting hiring software',
    who: 'Employers',
    rows: table('AtsConnectRequest', 'createdAt', 'companyId'),
  },
  assisted: {
    label: 'Assisted Hiring requests',
    who: 'Employers',
    href: '/super-admin/assisted-hiring',
    rows: table('AssistedHiringRequest', 'createdAt', 'employerId'),
  },
  quotes: {
    label: 'Asking for a quote',
    who: 'Everyone',
    href: '/super-admin/billing/quotes',
    rows: table('QuoteRequest', 'createdAt', 'email'),
  },
  agencies: {
    label: 'Asking a recruitment agency',
    who: 'Employers',
    href: '/super-admin/vendors/activity',
    rows: table('VendorLead', 'createdAt', 'employerId'),
  },
  vendorConnects: {
    label: 'Agencies unlocking an employer',
    who: 'Employers',
    href: '/super-admin/vendors/activity',
    rows: table('VendorEmployerConnect', 'createdAt', 'vendorUserId'),
  },
  purchases: {
    label: 'Buying a plan',
    who: 'Everyone',
    href: '/super-admin/billing/orders',
    rows: table('Order', 'paidAt', 'userId'),
  },
  // ── Around it ──
  communityShares: {
    label: 'Sharing a Community post',
    who: 'Visitors',
    href: '/super-admin/community/insights',
    rows: table('CommunityShare', 'createdAt', 'id', `NOT x."byStaff"`),
  },
  communityReactions: {
    label: 'Marking a Community post useful',
    who: 'Visitors',
    href: '/super-admin/community/insights',
    rows: table('CommunityReaction', 'createdAt', 'visitorKey'),
  },
  tickets: {
    label: 'Help tickets',
    who: 'Everyone',
    href: '/admin/tickets',
    rows: (during) => Prisma.sql`
      SELECT t."createdAt" AS "at", COALESCE(t."userId", t."guestEmail", t."id") AS "id"
      FROM "SupportTicket" t WHERE NOT t."isSpam" AND ${during(Prisma.sql`t."createdAt"`)}`,
  },
  enquiries: {
    label: 'Hiring enquiries',
    who: 'Everyone',
    href: '/super-admin/hiring-enquiries',
    rows: table('HiringEnquiry', 'createdAt', 'email', `x."status" <> 'SPAM'`),
  },
  contactTaps: {
    label: 'Calling, WhatsApp or email to us',
    who: 'Visitors',
    href: '/super-admin/conversions',
    rows: event('call_click', 'whatsapp_click', 'email_click'),
    record: 'events',
  },
  channel: {
    label: 'Opening our WhatsApp channel',
    who: 'Visitors',
    rows: event('whatsapp_channel_click'),
    record: 'events',
  },
  push: {
    label: 'Turning on browser notifications',
    who: 'Everyone',
    rows: table('PushSubscription', 'createdAt', 'userId'),
  },
  passkeys: {
    label: 'Adding a passkey',
    who: 'Everyone',
    rows: table('WebAuthnCredential', 'createdAt', 'userId'),
  },
  dataDownload: {
    label: 'Downloading their data',
    who: 'Everyone',
    rows: table('AccountDataExport', 'requestedAt', 'userId'),
  },
} satisfies Record<string, Feature>;

export type FeatureKey = keyof typeof FEATURES;
const KEYS = Object.keys(FEATURES) as FeatureKey[];
const featureOf = (key: FeatureKey): Feature => FEATURES[key];

export interface FeatureUse {
  key: FeatureKey;
  uses: number;
  people: number;
  usesBefore: number | null;
  peopleBefore: number | null;
}

/** Each feature's uses and people, in the period and the one before */
export async function featureUse(p: Period): Promise<FeatureUse[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  // A few at a time: one query over forty tables would hold them all at once
  const groups: FeatureKey[][] = [];
  for (let i = 0; i < KEYS.length; i += 11) groups.push(KEYS.slice(i, i + 11));
  const rows: Array<{ kind: string; now: boolean; uses: number; people: number }> = [];
  for (const keys of groups) {
    rows.push(
      ...(await prisma.$queryRaw<typeof rows>`
        SELECT u."kind", (u."at" >= ${p.from}) AS "now", COUNT(*)::int AS "uses",
               COUNT(DISTINCT u."id")::int AS "people"
        FROM (${Prisma.join(
          keys.map(
            (key) =>
              Prisma.sql`SELECT ${key}::text AS "kind", r."at", r."id" FROM (${featureOf(key).rows(during)}) r`
          ),
          ' UNION ALL '
        )}) u GROUP BY 1, 2`)
    );
  }
  const of = (key: string, now: boolean) => rows.find((r) => r.kind === key && r.now === now);
  return Promise.all(
    KEYS.map(async (key) => {
      const { record } = featureOf(key);
      const compared = p.before !== null && (!record || covers(p, await recordsBegan(record)));
      return {
        key,
        uses: of(key, true)?.uses ?? 0,
        people: of(key, true)?.people ?? 0,
        usesBefore: compared ? (of(key, false)?.uses ?? 0) : null,
        peopleBefore: compared ? (of(key, false)?.people ?? 0) : null,
      };
    })
  );
}

async function adoption(_c: StaffContext, p: Period): Promise<Block[]> {
  const uses = await featureUse(p);
  const used = uses.filter((u) => u.uses > 0);
  const unused = uses.filter((u) => u.uses === 0);
  const compared = uses.filter((u) => u.usesBefore !== null);
  // Some records are younger than the site: said, so nobody adds the two up to all of them
  const comparable =
    compared.length && compared.length < uses.length
      ? `of ${compared.length} on record in both periods`
      : undefined;
  return [
    {
      kind: 'tiles',
      key: 'reach',
      title: 'The product at a glance',
      wide: true,
      tiles: [
        {
          key: 'used',
          label: 'Features used',
          value: used.length,
          before:
            compared.length === uses.length
              ? uses.filter((u) => (u.usesBefore ?? 0) > 0).length
              : undefined,
          good: 'up',
          note: `of ${uses.length} counted here`,
        },
        {
          key: 'more',
          label: 'Used more than before',
          value: compared.length
            ? compared.filter((u) => u.uses > (u.usesBefore ?? 0)).length
            : null,
          note: comparable,
        },
        {
          key: 'less',
          label: 'Used less than before',
          value: compared.length
            ? compared.filter((u) => u.uses < (u.usesBefore ?? 0)).length
            : null,
          note: comparable,
        },
        { key: 'unused', label: 'Not used at all', value: unused.length },
      ],
    },
    {
      kind: 'table',
      key: 'features',
      title: 'Every feature, and who used it',
      text: 'People: different accounts, companies, or visits where there is no account. Uses: every time.',
      wide: true,
      columns: [
        { key: 'feature', label: 'Feature' },
        { key: 'who', label: 'For' },
        { key: 'people', label: 'People', unit: 'count' },
        { key: 'peopleBefore', label: 'Before', unit: 'count' },
        { key: 'uses', label: 'Uses', unit: 'count' },
        { key: 'usesBefore', label: 'Before', unit: 'count' },
      ],
      rows: [...uses]
        .sort((a, b) => b.people - a.people || b.uses - a.uses)
        .map((u) => ({
          feature: featureOf(u.key).label,
          href: featureOf(u.key).href ?? null,
          who: featureOf(u.key).who,
          people: u.people,
          peopleBefore: u.peopleBefore,
          uses: u.uses,
          usesBefore: u.usesBefore,
        })),
    },
  ];
}

/** Enough to be a change and not one person's afternoon */
const ENOUGH = 8;

/** What moved most against the period before, in words, the largest first */
export async function whatChanged(p: Period): Promise<Block> {
  const moved = (p.before ? await featureUse(p) : [])
    .flatMap((u) =>
      u.usesBefore === null
        ? []
        : [{ ...u, before: u.usesBefore, by: Math.log((u.uses + 1) / (u.usesBefore + 1)) }]
    )
    .filter((u) => Math.max(u.uses, u.before) >= ENOUGH)
    .filter((u) => Math.abs(u.by) >= 0.4)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    .slice(0, 6);
  return {
    kind: 'steps',
    key: 'changed',
    title: 'What changed most',
    text: `Features used at least ${ENOUGH} times, against the period before.`,
    items: moved.map((u): Step => {
      const f = featureOf(u.key);
      const up = u.uses > u.before;
      return {
        key: u.key,
        tone: up ? 'good' : 'warning',
        title: `${f.label}: ${up ? 'up' : 'down'} to ${u.uses.toLocaleString('en-IN')} from ${u.before.toLocaleString('en-IN')}`,
        text: u.people
          ? `By ${many(u.people, 'person', 'people')}, ${(u.peopleBefore ?? 0).toLocaleString('en-IN')} before.`
          : `Nobody used it now; ${many(u.peopleBefore ?? 0, 'person', 'people')} did before.`,
        ...(f.href ? { action: { label: 'Look into it', href: f.href } } : {}),
      };
    }),
    link: { label: 'Every feature', href: '?tab=features' },
    empty: {
      text: p.before
        ? 'Nothing moved much against the period before.'
        : 'Choose a period to compare with, and what moved most shows here.',
    },
  };
}

export const FEATURES_TAB: Array<Part<StaffContext>> = [
  {
    key: 'adoption',
    title: 'Every feature, and who used it',
    can: (c) => c.can('analytics.overview'),
    keep: KEEP.events,
    load: adoption,
  },
];
