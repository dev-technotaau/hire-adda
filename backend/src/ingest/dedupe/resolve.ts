import type { Prisma } from '@prisma/client';
import {
  DuplicateClusterStatus,
  DuplicateMatchType,
  ExternalJobState,
  JobOrigin,
  JobSourceCategory,
  JobSourceLegalBasis,
  JobStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import {
  descriptionKey,
  hammingDistance,
  normaliseCompanyName,
  normaliseTitle,
} from '../pipeline/dedupe-keys';
import { normaliseForMatch } from '../pipeline/text';

/**
 * Only one copy of a job is ever public (free-routes §3.16, master §10.1)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A record is compared with every other copy the engine holds, and with
 * native jobs: the same ATS job, the same canonical apply URL (exact), the
 * same company + title + city posted within 14 days, or the same company
 * with a description within simhash distance 3 and the same title, and city
 * where both say (medium). An employer's own board lists each vacancy once,
 * so another requisition on the same board is another job unless it is the
 * same posting word for word (title, city, workplace and description):
 * employers fill one template description in for many vacancies (Kotak, 155
 * of them across 51 cities, Nov 2026), and open the same role at many
 * branches of one city (Kotak: 29 "Premier Acquisition Manager" openings in
 * Mumbai at 21 branches, 18 Nov 2026). The workplace counts where both
 * records name one (NormalisedJob.siteKey). A word-for-word repeat settles itself. Across boards
 * and sources, when both records name a requisition, its number decides: the
 * same number is the same job and settles itself; another number is another
 * job, whatever the title (5 Nov 2026: Cisco's careers site and its Workday
 * board list the same requisitions, and several openings share one title).
 * The copy that wins:
 *   1 native · 2 employer-consented feed or push · 3 ATS partner feed ·
 *   4 ATS public endpoint · 5 careers-site connector · 6 aggregator
 * then the longer description, then the earlier first sighting. Copies are
 * grouped in a JobDuplicateCluster; exact matches resolve themselves, medium
 * ones are applied and listed for review. A pair marked "not a duplicate"
 * is never clustered again.
 */

/** States in which a record still counts as a copy of something. */
const LIVE_OR_PENDING: ExternalJobState[] = [
  ExternalJobState.ACTIVE,
  ExternalJobState.HIDDEN_TEMP,
  ExternalJobState.STAGED,
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
  ExternalJobState.DUPLICATE,
];

/**
 * Duplicate groups whose hidden copies have no live copy: the public copy (a
 * record, not a native job) is gone, no copy is live or soft-hidden, and one is
 * still listed (warehouse/actions promoteStrandedCopies).
 */
export function strandedGroupsWhere(): Prisma.JobDuplicateClusterWhereInput {
  return {
    status: { not: DuplicateClusterStatus.DISSOLVED },
    canonicalLinkId: { not: null },
    members: {
      some: { state: ExternalJobState.DUPLICATE, missingRuns: 0 },
      none: { state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] } },
    },
  };
}

export function precedenceOf(args: {
  category: JobSourceCategory;
  legalBasis: JobSourceLegalBasis;
  boardLegalBasis?: JobSourceLegalBasis | null;
}): number {
  const basis = args.boardLegalBasis ?? args.legalBasis;
  if (
    basis === JobSourceLegalBasis.EMPLOYER_CONSENT ||
    args.category === JobSourceCategory.EMPLOYER_FEED ||
    args.category === JobSourceCategory.STAFFING_FEED ||
    args.category === JobSourceCategory.GOVERNMENT
  ) {
    return 2;
  }
  if (
    basis === JobSourceLegalBasis.PARTNER_PROGRAMME ||
    args.category === JobSourceCategory.ATS_PARTNER
  ) {
    return 3;
  }
  if (args.category === JobSourceCategory.ATS_PUBLIC) return 4;
  if (args.category === JobSourceCategory.CAREERS_SITE) return 5;
  return 6;
}

/**
 * Bump when the matching rules change: duplicate groups no one confirmed are
 * dissolved and their hidden copies decided again (pipeline/reconsider).
 *   1: same-board copies only word for word (D35, 3 Nov 2026)
 *   2: across boards and sources, the requisition decides (5 Nov 2026)
 *   3: on one board, another workplace (a branch) is another job, where both
 *      records name one (18 Nov 2026; pipeline/reconsider separateWorkplaces)
 */
export const DEDUPE_RULES_VERSION = 3;

/** An id that names a requisition: a short prefix, four digits or more, a posting number. */
const REQUISITION_LIKE = /^[a-z]{0,4}[-_]?\d{4,}(-\d{1,3})?$/i;

/**
 * The employer's requisition number a record's id names, or null when its id
 * isn't one (a UUID, a short code). Its posting number and leading zeros go:
 * Cisco's Workday job `2025941-1` is `2025941` on its careers site, and
 * `R0123456` is `123456`.
 */
export function requisitionKey(externalId: string): string | null {
  const id = externalId.trim();
  if (!REQUISITION_LIKE.test(id)) return null;
  const core = id
    .toLowerCase()
    .replace(/-\d{1,3}$/, '')
    .replace(/\D/g, '')
    .replace(/^0+/, '');
  return core.length >= 4 ? core : null;
}

export interface DedupeSubject {
  linkId: string | null;
  sourceId: string;
  /** The employer's board the record came from, for sources with boards */
  boardId: string | null;
  externalId: string;
  /** descriptionKey of its description (pipeline/dedupe-keys) */
  descriptionKey: string;
  precedence: number;
  descriptionLength: number;
  firstSeenAt: Date;
  atsIdentity: string | null;
  canonicalApplyUrl: string | null;
  fingerprint: string;
  simhash: bigint | null;
  simhashBands: string[];
  companyId: string | null;
  companyName: string;
  title: string;
  city: string | null;
  /** The workplace within the city the source names (NormalisedJob.siteKey) */
  siteKey?: string | null;
  postedAt: Date | null;
}

export interface DedupeMatch {
  kind: 'link' | 'native';
  linkId: string | null;
  jobPostId: string | null;
  clusterId: string | null;
  state: ExternalJobState | null;
  precedence: number;
  descriptionLength: number;
  firstSeenAt: Date;
  matchType: DuplicateMatchType;
  confidence: number;
  /** The same posting word for word: title, city and description */
  identical: boolean;
  /**
   * Another board's or source's copy naming the same requisition (owner
   * decision, 5 Nov 2026): the same job for certain, so it settles itself.
   */
  sameRequisition: boolean;
  key: string;
}

export interface DedupeVerdict {
  /** The copy that should be public; null means the subject itself */
  winner: DedupeMatch | null;
  /** Live copies the subject beats (to be demoted once it goes live) */
  beaten: DedupeMatch[];
  matches: DedupeMatch[];
  /** The same text across more than five companies */
  templateSpam: boolean;
}

export const recordKey = (sourceId: string, externalId: string) => `${sourceId}:${externalId}`;
export const nativeKey = (jobPostId: string) => `native:${jobPostId}`;

function pairKeys(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

const STRENGTH: Record<DuplicateMatchType, number> = {
  ATS_IDENTITY: 100,
  APPLY_URL: 95,
  NATIVE: 80,
  FINGERPRINT: 75,
  SIMHASH: 70,
  MANUAL: 100,
};

/** Is `a` the better copy than `b`? */
function beats(
  a: { precedence: number; descriptionLength: number; firstSeenAt: Date },
  b: { precedence: number; descriptionLength: number; firstSeenAt: Date }
): boolean {
  if (a.precedence !== b.precedence) return a.precedence < b.precedence;
  if (a.descriptionLength !== b.descriptionLength) return a.descriptionLength > b.descriptionLength;
  return a.firstSeenAt.getTime() <= b.firstSeenAt.getTime();
}

type LinkRow = {
  id: string;
  sourceId: string;
  boardId: string | null;
  externalId: string;
  title: string;
  city: string | null;
  jobPostId: string | null;
  clusterId: string | null;
  state: ExternalJobState;
  firstSeenAt: Date;
  simhash: bigint | null;
  companyId: string | null;
  sourcePostedAt: Date | null;
  normalised: Prisma.JsonValue;
  source: { category: JobSourceCategory; legalBasis: JobSourceLegalBasis };
  board: { legalBasis: JobSourceLegalBasis | null } | null;
};

const LINK_SELECT = {
  id: true,
  sourceId: true,
  boardId: true,
  externalId: true,
  title: true,
  city: true,
  jobPostId: true,
  clusterId: true,
  state: true,
  firstSeenAt: true,
  simhash: true,
  companyId: true,
  sourcePostedAt: true,
  normalised: true,
  source: { select: { category: true, legalBasis: true } },
  board: { select: { legalBasis: true } },
} satisfies Prisma.ExternalJobLinkSelect;

function descriptionOf(normalised: Prisma.JsonValue): string {
  const text = (normalised as { descriptionText?: unknown } | null)?.descriptionText;
  return typeof text === 'string' ? text : '';
}

function descLength(normalised: Prisma.JsonValue): number {
  return descriptionOf(normalised).length;
}

/** The workplace a stored record names within its city (NormalisedJob.siteKey), if any. */
export function siteKeyOf(normalised: Prisma.JsonValue): string | null {
  const key = (normalised as { siteKey?: unknown } | null)?.siteKey;
  return typeof key === 'string' && key ? key : null;
}

/** Find the subject's copies and decide which one is public. */
export async function findDuplicates(subject: DedupeSubject): Promise<DedupeVerdict> {
  const matches = new Map<string, DedupeMatch>();
  const subjectTitle = normaliseTitle(subject.title);
  const subjectCity = normaliseForMatch(subject.city ?? '');
  const cityOf = (row: LinkRow) => normaliseForMatch(row.city ?? '');
  const sameTitle = (row: LinkRow) => normaliseTitle(row.title) === subjectTitle;
  /** The employer's own board: another requisition there is another vacancy. */
  const sameBoard = (row: LinkRow) =>
    row.sourceId === subject.sourceId && row.boardId !== null && row.boardId === subject.boardId;
  /**
   * The same workplace where both records name one: on an employer's board,
   * another branch is another opening (18 Nov 2026).
   */
  const subjectSite = subject.siteKey ?? null;
  const sameSite = (row: LinkRow) => {
    const site = siteKeyOf(row.normalised);
    return !subjectSite || !site || site === subjectSite;
  };
  /** The same posting word for word: title, city, workplace and description. */
  const identical = (row: LinkRow) =>
    sameTitle(row) &&
    cityOf(row) === subjectCity &&
    sameSite(row) &&
    descriptionKey(descriptionOf(row.normalised)) === subject.descriptionKey;
  const subjectRequisition = requisitionKey(subject.externalId);
  /**
   * Across boards and sources, whether both records name the same requisition;
   * null when either names none. Two copies of one job carry its number (Cisco's
   * careers site and its Workday board); two openings with one title don't
   * (several "Software Engineer, Bengaluru" on Cisco's careers site, 5 Nov 2026).
   */
  const requisitionMatch = (row: LinkRow): boolean | null => {
    if (sameBoard(row) || !subjectRequisition) return null;
    const other = requisitionKey(row.externalId);
    return other ? other === subjectRequisition : null;
  };

  const add = (row: LinkRow, matchType: DuplicateMatchType) => {
    if (row.sourceId === subject.sourceId && row.externalId === subject.externalId) return;
    const key = recordKey(row.sourceId, row.externalId);
    const existing = matches.get(key);
    if (existing && STRENGTH[existing.matchType] >= STRENGTH[matchType]) return;
    matches.set(key, {
      kind: 'link',
      linkId: row.id,
      jobPostId: row.jobPostId,
      clusterId: row.clusterId,
      state: row.state,
      precedence: precedenceOf({
        category: row.source.category,
        legalBasis: row.source.legalBasis,
        boardLegalBasis: row.board?.legalBasis,
      }),
      descriptionLength: descLength(row.normalised),
      firstSeenAt: row.firstSeenAt,
      matchType,
      confidence: STRENGTH[matchType],
      identical: identical(row),
      sameRequisition: requisitionMatch(row) === true,
      key,
    });
  };
  const notSelf: Prisma.ExternalJobLinkWhereInput = subject.linkId
    ? { id: { not: subject.linkId } }
    : {};
  const base: Prisma.ExternalJobLinkWhereInput = { ...notSelf, state: { in: LIVE_OR_PENDING } };

  if (subject.atsIdentity) {
    const rows = await prisma.externalJobLink.findMany({
      where: { ...base, atsIdentity: subject.atsIdentity },
      select: LINK_SELECT,
      take: 20,
    });
    rows.forEach((r) => add(r, DuplicateMatchType.ATS_IDENTITY));
  }
  if (subject.canonicalApplyUrl) {
    const rows = await prisma.externalJobLink.findMany({
      where: { ...base, canonicalApplyUrl: subject.canonicalApplyUrl },
      select: LINK_SELECT,
      take: 20,
    });
    rows.forEach((r) => add(r, DuplicateMatchType.APPLY_URL));
  }
  {
    const rows = await prisma.externalJobLink.findMany({
      where: { ...base, fingerprint: subject.fingerprint },
      select: LINK_SELECT,
      take: 20,
    });
    for (const r of rows) {
      const a = subject.postedAt?.getTime();
      const b = r.sourcePostedAt?.getTime();
      if (a && b && Math.abs(a - b) > 14 * 86_400_000) continue;
      // Another requisition with this title and city on the employer's own
      // board is another opening (another team, another branch).
      if (sameBoard(r) && !identical(r)) continue;
      // So is one another board or source lists under another requisition.
      if (requisitionMatch(r) === false) continue;
      add(r, DuplicateMatchType.FINGERPRINT);
    }
  }
  let templateSpam = false;
  if (subject.simhash !== null && subject.simhashBands.length) {
    const rows = await prisma.externalJobLink.findMany({
      where: { ...base, simhashBands: { hasSome: subject.simhashBands } },
      select: LINK_SELECT,
      take: 200,
    });
    const companies = new Set<string>();
    for (const r of rows) {
      if (r.simhash === null || hammingDistance(subject.simhash, r.simhash) > 3) continue;
      if (r.companyId) companies.add(r.companyId);
      if (!subject.companyId || r.companyId !== subject.companyId) continue;
      // A shared description alone is the employer's template, not one job: the
      // same title too, and the same city where both say; on the employer's
      // own board, the same posting word for word.
      const sameCity = !subjectCity || !cityOf(r) || cityOf(r) === subjectCity;
      if (sameBoard(r) ? !identical(r) : !(sameTitle(r) && sameCity)) continue;
      if (requisitionMatch(r) === false) continue;
      add(r, DuplicateMatchType.SIMHASH);
    }
    if (subject.companyId) companies.add(subject.companyId);
    templateSpam = companies.size > 5;
  }

  // Native jobs: a consultancy's own posting for the same client, title and city.
  const nameKey = normaliseCompanyName(subject.companyName);
  const titleKey = normaliseTitle(subject.title);
  const natives = await prisma.jobPost.findMany({
    where: {
      origin: JobOrigin.NATIVE,
      status: JobStatus.OPEN,
      OR: [
        { clientCompanyName: { equals: subject.companyName, mode: 'insensitive' } },
        ...(subject.companyId ? [{ companyId: subject.companyId }] : []),
      ],
      title: { contains: subject.title.split(' ')[0] ?? subject.title, mode: 'insensitive' },
    },
    select: {
      id: true,
      title: true,
      location: true,
      clientCompanyName: true,
      description: true,
      createdAt: true,
    },
    take: 20,
  });
  for (const n of natives) {
    if (normaliseTitle(n.title) !== titleKey) continue;
    if (
      n.clientCompanyName &&
      normaliseCompanyName(n.clientCompanyName) !== nameKey &&
      !subject.companyId
    ) {
      continue;
    }
    if (subject.city && !n.location.toLowerCase().includes(subject.city.toLowerCase())) continue;
    const key = nativeKey(n.id);
    matches.set(key, {
      kind: 'native',
      linkId: null,
      jobPostId: n.id,
      clusterId: null,
      state: null,
      precedence: 1,
      descriptionLength: n.description.length,
      firstSeenAt: n.createdAt,
      matchType: DuplicateMatchType.NATIVE,
      confidence: STRENGTH.NATIVE,
      identical: false,
      sameRequisition: false,
      key,
    });
  }

  // Drop pairs a person marked "not a duplicate".
  if (matches.size) {
    const self = recordKey(subject.sourceId, subject.externalId);
    const pairs = [...matches.keys()].map((k) => pairKeys(self, k));
    const decided = await prisma.jobDuplicateDecision.findMany({
      where: { OR: pairs.map(([keyA, keyB]) => ({ keyA, keyB })) },
      select: { keyA: true, keyB: true },
    });
    for (const d of decided) {
      const other = d.keyA === self ? d.keyB : d.keyA;
      matches.delete(other);
    }
  }

  const all = [...matches.values()];
  const me = {
    precedence: subject.precedence,
    descriptionLength: subject.descriptionLength,
    firstSeenAt: subject.firstSeenAt,
  };
  // The public copy among the others: native, or a live record.
  const contenders = all.filter(
    (m) =>
      m.kind === 'native' ||
      m.state === ExternalJobState.ACTIVE ||
      m.state === ExternalJobState.HIDDEN_TEMP
  );
  let winner: DedupeMatch | null = null;
  for (const c of contenders) {
    if (!beats(me, c) && (!winner || beats(c, winner))) winner = c;
  }
  const beaten = winner ? [] : contenders.filter((c) => c.kind === 'link' && beats(me, c));
  return { winner, beaten, matches: all, templateSpam };
}

/**
 * Put the subject and its matches in one cluster (an existing one if any
 * member has it), with the canonical copy and the strongest match type.
 */
export async function upsertCluster(args: {
  subjectLinkId: string;
  verdict: DedupeVerdict;
  canonical: { linkId: string | null; jobPostId: string | null };
}): Promise<string | null> {
  const { verdict } = args;
  if (verdict.matches.length === 0) return null;
  const strongest = verdict.matches.reduce((a, b) =>
    STRENGTH[a.matchType] >= STRENGTH[b.matchType] ? a : b
  );
  // Exact matches, a posting repeated word for word, and another source's copy
  // of the same requisition need no one to look.
  const exact =
    strongest.matchType === DuplicateMatchType.ATS_IDENTITY ||
    strongest.matchType === DuplicateMatchType.APPLY_URL ||
    strongest.identical ||
    strongest.sameRequisition;
  const existingClusterId = verdict.matches.find((m) => m.clusterId)?.clusterId ?? null;
  const linkIds = [
    args.subjectLinkId,
    ...verdict.matches.map((m) => m.linkId).filter((id): id is string => Boolean(id)),
  ];
  const existingCluster = existingClusterId
    ? await prisma.jobDuplicateCluster.findUnique({
        where: { id: existingClusterId },
        select: { status: true },
      })
    : null;
  // A person's decision on a cluster (its canonical copy) is kept.
  const reviewed = existingCluster?.status === DuplicateClusterStatus.REVIEWED;
  const data = {
    ...(reviewed
      ? {}
      : { canonicalLinkId: args.canonical.linkId, canonicalJobPostId: args.canonical.jobPostId }),
    matchType: strongest.matchType,
    confidence: strongest.confidence,
    status: reviewed
      ? DuplicateClusterStatus.REVIEWED
      : exact
        ? DuplicateClusterStatus.AUTO_RESOLVED
        : DuplicateClusterStatus.NEEDS_REVIEW,
  };
  const clusterId = existingCluster
    ? (
        await prisma.jobDuplicateCluster.update({
          where: { id: existingClusterId! },
          data,
          select: { id: true },
        })
      ).id
    : (
        await prisma.jobDuplicateCluster.create({
          data: {
            ...data,
            canonicalLinkId: args.canonical.linkId,
            canonicalJobPostId: args.canonical.jobPostId,
          },
          select: { id: true },
        })
      ).id;
  await prisma.externalJobLink.updateMany({ where: { id: { in: linkIds } }, data: { clusterId } });
  const memberCount = await prisma.externalJobLink.count({ where: { clusterId } });
  await prisma.jobDuplicateCluster.update({ where: { id: clusterId }, data: { memberCount } });
  return clusterId;
}
