import type { CompanyIdentityBlockType, Prisma } from '@prisma/client';
import {
  CompanyClaimStatus,
  CompanyIdentityBlockAction,
  CompanyIntegrityStatus,
  Role,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { normaliseCompanyName } from '../ingest/pipeline/dedupe-keys';
import { companyDomainOf, nameSimilarity } from '../ingest/companies/resolve';
import { emailDomainOf, officialDomainOf } from '../utils/email-domain';
import { normalizeGstin, normalizeLegalCode, normalizeLlpin } from '../utils/legal-identity';
import { accountConfirmed } from './company-integrity-groups';
import { getIntegritySettings, type IntegritySettings } from './company-integrity-settings.service';

/**
 * Who else is this company? (company integrity, part 1: matching)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every way a new or changed company can collide with one already on Hire
 * Adda, and what each collision means:
 *
 *   GSTIN, CIN, LLPIN        one legal registration, one profile         BLOCK
 *   PAN of a verified co.    the same legal entity (one PAN per entity)  BLOCK
 *   domain of a verified co. its website or work-email domain            BLOCK
 *   name of a verified co.   the same name, legal suffixes aside         CONFIRM → held
 *   protected name           a brand the super-admin protects            CONFIRM → held
 *   an unclaimed page with a website (made from a known employer's
 *     public listings): its name, or its website typed in                CONFIRM → held
 *   the same with a company that isn't verified                          FLAG → a case
 *   a similar or containing name of a verified co.                       FLAG → a case
 *   an unclaimed page matched by the account's email domain, or one
 *     with no known website                                             SUGGEST: claim it
 *   a blocked identifier (after a fraud)                                 BLOCK
 *
 * BLOCK refuses the save, offering what to do instead (join the company's
 * team, claim its page, contact support). CONFIRM lets it through once the
 * person says it's a different business, with the company held for review:
 * nothing goes live until a reviewer clears it or the company is verified.
 * FLAG lets it through and opens a case for the integrity reviewers. Of several
 * companies that share a name, only the main one gets a case
 * (company-integrity-groups.ts).
 *
 * The person is shown only what is already public about the other company
 * (its name, page and badge), never its owner or contact details, and
 * nothing at all about a company that isn't public.
 */

export type MatchReason =
  | 'GSTIN'
  | 'PAN'
  | 'CIN'
  | 'LLPIN'
  | 'DOMAIN'
  | 'EMAIL_DOMAIN'
  | 'NAME_EXACT'
  | 'NAME_LIKE'
  | 'NAME_SIMILAR'
  | 'NAME_CONTAINS';

export const LEGAL_REASONS: MatchReason[] = ['GSTIN', 'PAN', 'CIN', 'LLPIN'];
export const NAME_REASONS: MatchReason[] = [
  'NAME_EXACT',
  'NAME_LIKE',
  'NAME_SIMILAR',
  'NAME_CONTAINS',
];

export type IdentityField =
  | 'companyName'
  | 'website'
  | 'email'
  | 'gstNumber'
  | 'panNumber'
  | 'cinNumber'
  | 'llpinNumber';

export type MatchDecision = 'BLOCK' | 'CONFIRM' | 'FLAG' | 'SUGGEST';

export interface IdentityInput {
  companyName?: string | null;
  website?: string | null;
  /** The account's (or claimant's) email: its domain is matched when `checkEmailDomain` */
  email?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  cinNumber?: string | null;
  llpinNumber?: string | null;
}

export interface NormalisedIdentity {
  name: string | null;
  /** Lower-cased, punctuation and legal forms (Pvt, Ltd, LLP…) removed */
  strictKey: string | null;
  /** Also without generic words (Technologies, Services, India…), as the ingest engine matches */
  likeKey: string | null;
  /** The ingest engine's own key, as CompanyAlias stores NAME values */
  aliasKey: string | null;
  domain: string | null;
  emailDomain: string | null;
  email: string | null;
  gstin: string | null;
  /** The PAN given, or the one inside the GSTIN */
  pan: string | null;
  cin: string | null;
  llpin: string | null;
}

const PLACEHOLDER_NAMES = new Set(['my company']);

const LEGAL_FORMS =
  /\b(private|pvt|limited|ltd|llp|llc|inc|incorporated|corporation|corp|co|company|plc|opc|pte|pty|gmbh)\b/g;

/** "M/s. The Acme Technologies Pvt. Ltd." → "acme technologies". */
export function strictNameKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!base) return null;
  const stripped = base
    .replace(/^(m s|messrs|the)\s+/, '')
    .replace(/^the\s+/, '')
    .replace(LEGAL_FORMS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || base;
}

/** The ingest engine's key ("Acme Technologies Pvt Ltd" → "acme"). */
export function likeNameKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = normaliseCompanyName(name)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return key || null;
}

export function normaliseIdentity(input: IdentityInput): NormalisedIdentity {
  const name = input.companyName?.trim() || null;
  const usableName = name && !PLACEHOLDER_NAMES.has(name.toLowerCase()) ? name : null;
  const strictKey = strictNameKey(usableName);
  const likeKey = likeNameKey(usableName);
  const gstin = normalizeGstin(input.gstNumber);
  const pan =
    normalizeLegalCode(input.panNumber) ??
    (gstin && gstin.length === 15 ? gstin.slice(2, 12) : null);
  const email = input.email?.trim().toLowerCase() || null;
  return {
    name: usableName,
    strictKey: strictKey && strictKey.length >= 2 ? strictKey : null,
    likeKey: likeKey && likeKey.length >= 2 ? likeKey : null,
    aliasKey: usableName ? normaliseCompanyName(usableName) || null : null,
    domain: companyDomainOf(input.website),
    emailDomain: officialDomainOf(email),
    email,
    gstin,
    pan,
    cin: normalizeLegalCode(input.cinNumber),
    llpin: normalizeLlpin(input.llpinNumber),
  };
}

// ── Candidates ──────────────────────────────────────────────────────────

const CANDIDATE_SELECT = {
  id: true,
  companyName: true,
  slug: true,
  logo: true,
  userId: true,
  origin: true,
  claimStatus: true,
  isVerified: true,
  mergedIntoId: true,
  publicSearchable: true,
  integrityStatus: true,
  primaryDomain: true,
  website: true,
  gstNumber: true,
  panNumber: true,
  cinNumber: true,
  llpinNumber: true,
  createdAt: true,
  user: {
    select: {
      role: true,
      isActive: true,
      isSuspended: true,
      isEmailVerified: true,
      lastLoginAt: true,
    },
  },
  aliases: {
    where: { kind: { in: ['DOMAIN', 'NAME'] } },
    select: { kind: true, value: true },
    take: 20,
  },
} satisfies Prisma.CompanyProfileSelect;

export type CandidateCompany = Prisma.CompanyProfileGetPayload<{ select: typeof CANDIDATE_SELECT }>;

/** The companies with these ids, ready for reasonsBetween: the nightly sweep and the case page. */
export async function companiesToCompare(ids: string[]) {
  return prisma.companyProfile.findMany({
    where: { id: { in: ids } },
    select: {
      ...CANDIDATE_SELECT,
      user: { select: { ...CANDIDATE_SELECT.user.select, email: true } },
    },
  });
}

/**
 * The distinctive words of a name to find candidates by: the generic-free key
 * first ("infosys" from "Infosys Technologies Ltd"), so a common word
 * ("technologies", "india") never crowds the real match out.
 */
function searchTokens(id: NormalisedIdentity): string[] {
  const pick = (key: string | null) => (key?.split(' ') ?? []).filter((w) => w.length >= 3);
  const words = pick(id.likeKey);
  return [...new Set(words.length ? words : pick(id.strictKey))].slice(0, 4);
}

/**
 * Companies that could collide, in two queries: the exact ones (legal
 * numbers, domains, aliases, the same name), never cut short; and those
 * sharing a distinctive name word, capped.
 */
async function findCandidates(
  id: NormalisedIdentity,
  excludeCompanyId: string | null
): Promise<CandidateCompany[]> {
  const base: Prisma.CompanyProfileWhereInput = {
    mergedIntoId: null,
    ...(excludeCompanyId ? { id: { not: excludeCompanyId } } : {}),
  };
  const exact: Prisma.CompanyProfileWhereInput[] = [];
  if (id.gstin) exact.push({ gstNumber: { equals: id.gstin, mode: 'insensitive' } });
  if (id.pan) {
    exact.push(
      { panNumber: { equals: id.pan, mode: 'insensitive' } },
      // A company whose GSTIN carries this PAN is the same legal entity
      { gstNumber: { contains: id.pan, mode: 'insensitive' } }
    );
  }
  if (id.cin) exact.push({ cinNumber: { equals: id.cin, mode: 'insensitive' } });
  if (id.llpin) exact.push({ llpinNumber: { equals: id.llpin, mode: 'insensitive' } });
  for (const d of new Set([id.domain, id.emailDomain].filter((x): x is string => Boolean(x)))) {
    exact.push(
      { primaryDomain: d },
      { aliases: { some: { kind: 'DOMAIN', value: d } } },
      { website: { contains: d, mode: 'insensitive' } }
    );
  }
  if (id.aliasKey) exact.push({ aliases: { some: { kind: 'NAME', value: id.aliasKey } } });
  if (id.name) exact.push({ companyName: { equals: id.name, mode: 'insensitive' } });
  const tokens = searchTokens(id);

  const [precise, byName] = await Promise.all([
    exact.length
      ? prisma.companyProfile.findMany({
          where: { ...base, OR: exact },
          select: CANDIDATE_SELECT,
          take: 200,
        })
      : Promise.resolve([]),
    tokens.length
      ? prisma.companyProfile.findMany({
          where: {
            ...base,
            OR: tokens.map((t) => ({ companyName: { contains: t, mode: 'insensitive' as const } })),
          },
          select: CANDIDATE_SELECT,
          // Verified companies first: the ones a look-alike name matters for
          orderBy: [{ isVerified: 'desc' }, { createdAt: 'asc' }],
          take: 300,
        })
      : Promise.resolve([]),
  ]);
  const seen = new Set<string>();
  return [...precise, ...byName].filter((c) => !seen.has(c.id) && Boolean(seen.add(c.id)));
}

/** Every word of `inner` is a word of `outer` ("acme" in "acme careers hiring"). */
function containsWords(outer: string, inner: string): boolean {
  const words = new Set(outer.split(' '));
  return inner.split(' ').every((w) => words.has(w));
}

export function reasonsFor(
  id: NormalisedIdentity,
  c: CandidateCompany,
  similarThreshold: number
): { reasons: MatchReason[]; nameScore: number | null } {
  const reasons = new Set<MatchReason>();
  const cGstin = normalizeGstin(c.gstNumber);
  if (id.gstin && cGstin === id.gstin) reasons.add('GSTIN');
  const cPan =
    normalizeLegalCode(c.panNumber) ??
    (cGstin && cGstin.length === 15 ? cGstin.slice(2, 12) : null);
  if (id.pan && (cPan === id.pan || (cGstin && cGstin.slice(2, 12) === id.pan))) {
    reasons.add('PAN');
  }
  if (id.cin && normalizeLegalCode(c.cinNumber) === id.cin) reasons.add('CIN');
  if (id.llpin && normalizeLlpin(c.llpinNumber) === id.llpin) reasons.add('LLPIN');

  const cDomains = new Set(
    [
      c.primaryDomain?.toLowerCase(),
      companyDomainOf(c.website),
      ...c.aliases.filter((a) => a.kind === 'DOMAIN').map((a) => a.value),
    ].filter((x): x is string => Boolean(x))
  );
  if (id.domain && cDomains.has(id.domain)) reasons.add('DOMAIN');
  if (id.emailDomain && cDomains.has(id.emailDomain)) reasons.add('EMAIL_DOMAIN');

  let nameScore: number | null = null;
  const cName = c.companyName?.trim() ?? '';
  if ((id.strictKey || id.likeKey) && cName && !PLACEHOLDER_NAMES.has(cName.toLowerCase())) {
    const cStrict = strictNameKey(cName);
    const cLike = likeNameKey(cName);
    const aliasLike = c.aliases.some((a) => a.kind === 'NAME' && a.value === id.aliasKey);
    if (id.strictKey && cStrict === id.strictKey) {
      reasons.add('NAME_EXACT');
      nameScore = 1;
    } else if ((id.likeKey && cLike === id.likeKey) || aliasLike) {
      reasons.add('NAME_LIKE');
      nameScore = 1;
    } else if (id.likeKey && cLike) {
      nameScore = nameSimilarity(id.likeKey, cLike);
      if (nameScore >= similarThreshold) reasons.add('NAME_SIMILAR');
      else if (cLike.length >= 5 && containsWords(id.likeKey, cLike)) {
        reasons.add('NAME_CONTAINS');
      }
    }
  }
  return { reasons: [...reasons], nameScore };
}

type ComparableCompany = Awaited<ReturnType<typeof companiesToCompare>>[number];

/** What two companies share as they are today, whichever of them is asked about. */
export function reasonsBetween(
  a: ComparableCompany,
  b: ComparableCompany,
  similarThreshold: number
): MatchReason[] {
  const seenFrom = (one: ComparableCompany, other: ComparableCompany) =>
    reasonsFor(
      normaliseIdentity({
        ...one,
        website: one.website ?? one.primaryDomain,
        email: one.user?.email ?? null,
      }),
      other,
      similarThreshold
    ).reasons;
  return [...new Set([...seenFrom(a, b), ...seenFrom(b, a)])];
}

// ── Decisions ───────────────────────────────────────────────────────────

export interface IdentityMatch {
  company: CandidateCompany;
  reasons: MatchReason[];
  nameScore: number | null;
  /** Verified and in good standing */
  verified: boolean;
  owned: boolean;
  unclaimed: boolean;
  decision: MatchDecision;
  field: IdentityField;
  message: string;
}

export interface BlockHit {
  id: string;
  type: CompanyIdentityBlockType;
  value: string;
  action: CompanyIdentityBlockAction;
  field: IdentityField;
}

export interface IdentityVerdict {
  decision: 'ALLOW' | 'FLAG' | 'CONFIRM' | 'BLOCK';
  field: IdentityField | null;
  message: string | null;
  matches: IdentityMatch[];
  blocks: BlockHit[];
  /** What the person must acknowledge to go ahead (company ids, "block:{id}") */
  confirmKeys: string[];
  /** Hold the company for review if the person goes ahead */
  holdOnProceed: boolean;
  normalised: NormalisedIdentity;
}

const SUPPORT = 'support@hireadda.in';
const RANK: Record<MatchDecision | 'NONE', number> = {
  NONE: 0,
  SUGGEST: 1,
  FLAG: 2,
  CONFIRM: 3,
  BLOCK: 4,
};

/** Whether the person may be told which company this is (it is public). */
export function revealable(m: {
  company: CandidateCompany;
  reasons: MatchReason[];
  verified: boolean;
  unclaimed: boolean;
}): boolean {
  const c = m.company;
  if (!c.publicSearchable || c.integrityStatus === CompanyIntegrityStatus.RESTRICTED) return false;
  if (m.verified || m.unclaimed) return true;
  // A registered, unverified company matched only on a legal number stays private
  return m.reasons.some((r) => !LEGAL_REASONS.includes(r));
}

/** The website an unclaimed page was made for, when the ingest engine knew it. */
function pageDomainOf(c: CandidateCompany): string | null {
  return (
    c.primaryDomain?.toLowerCase() ??
    companyDomainOf(c.website) ??
    c.aliases.find((a) => a.kind === 'DOMAIN')?.value ??
    null
  );
}

const LEGAL_LABEL: Record<string, string> = {
  GSTIN: 'GSTIN',
  PAN: 'PAN',
  CIN: 'CIN',
  LLPIN: 'LLPIN',
};

const LEGAL_FIELD: Record<string, IdentityField> = {
  GSTIN: 'gstNumber',
  PAN: 'panNumber',
  CIN: 'cinNumber',
  LLPIN: 'llpinNumber',
};

function decide(
  id: NormalisedIdentity,
  c: CandidateCompany,
  reasons: MatchReason[],
  s: IntegritySettings,
  enforce: boolean
): Pick<
  IdentityMatch,
  'decision' | 'field' | 'message' | 'verified' | 'owned' | 'unclaimed'
> | null {
  const verified = c.isVerified && c.integrityStatus !== CompanyIntegrityStatus.RESTRICTED;
  const owned = Boolean(c.userId);
  const unclaimed = !owned && c.claimStatus === CompanyClaimStatus.UNCLAIMED;
  const base = { verified, owned, unclaimed };
  const show = revealable({ company: c, reasons, verified, unclaimed });
  const name = show ? c.companyName : null;

  // One legal registration, one profile: always, whatever the settings say
  const legal = (['GSTIN', 'CIN', 'LLPIN'] as const).find((r) => reasons.includes(r));
  if (legal) {
    const label = LEGAL_LABEL[legal];
    return {
      ...base,
      decision: 'BLOCK',
      field: LEGAL_FIELD[legal],
      message: unclaimed
        ? `This ${label} belongs to ${name ?? 'a company page'} already on Hire Adda. Claim that page instead, or write to ${SUPPORT} and we'll link it to your account.`
        : verified && name
          ? `This ${label} is registered to ${name}, which is already verified on Hire Adda. If you work there, ask its admin to add you to their team.`
          : `This ${label} is already registered to a company on Hire Adda. If it's your company, ask its admin to add you to their team, or write to ${SUPPORT}.`,
    };
  }
  if (!enforce) return null;

  if (reasons.includes('PAN')) {
    if (verified && s.enforcement.blockVerifiedPanReuse) {
      return {
        ...base,
        decision: 'BLOCK',
        field: 'panNumber',
        message: `This PAN belongs to ${name ?? 'a company'} already verified on Hire Adda. One business has one company profile: ask its admin to add you to their team. If yours is a separate business, write to ${SUPPORT}.`,
      };
    }
    if (owned) {
      return {
        ...base,
        decision: 'FLAG',
        field: 'panNumber',
        message: 'Same PAN as another company.',
      };
    }
  }

  // An unclaimed page made from a known employer's public listings (it has a
  // website): an account whose email is on that domain is the employer and
  // is offered the page to claim or link; anyone else taking its name, or
  // typing in its website, is held like a verified company's look-alike, so
  // no job goes live in a real employer's name before someone checks it.
  const holdForPage =
    unclaimed &&
    !reasons.includes('EMAIL_DOMAIN') &&
    s.enforcement.holdOnUnclaimedNameMatch &&
    Boolean(pageDomainOf(c));

  const domainReason = reasons.includes('DOMAIN')
    ? 'DOMAIN'
    : reasons.includes('EMAIL_DOMAIN')
      ? 'EMAIL_DOMAIN'
      : null;
  if (domainReason) {
    const domain = domainReason === 'DOMAIN' ? id.domain : id.emailDomain;
    const field: IdentityField = domainReason === 'DOMAIN' ? 'website' : 'email';
    if (verified && s.enforcement.blockVerifiedDomainReuse) {
      return {
        ...base,
        decision: 'BLOCK',
        field,
        message:
          domainReason === 'DOMAIN'
            ? `${domain} is the website of ${name ?? 'a company'} already verified on Hire Adda. If you work there, ask its admin to add you to their team instead of creating a second company profile.`
            : `Your email is on ${domain}, the domain of ${name ?? 'a company'} already verified on Hire Adda. Ask its admin to add you to their team instead of creating a second company profile.`,
      };
    }
    if (owned) {
      return {
        ...base,
        decision: 'FLAG',
        field,
        message: `Same domain (${domain}) as another company.`,
      };
    }
    if (unclaimed) {
      // Its website typed in, without an email on that domain to back it
      return holdForPage && domainReason === 'DOMAIN'
        ? {
            ...base,
            decision: 'CONFIRM',
            field,
            message: `${domain} is the website of ${name ?? 'a company'}, whose page on Hire Adda is made from its public job listings, so your company is checked before its jobs go live. If it's your company, verifying yours (GST certificate or the owner's ID) links the two.`,
          }
        : {
            ...base,
            decision: 'SUGGEST',
            field,
            message: `${name ?? 'A company'} already has a page on Hire Adda, made from its public job listings.`,
          };
    }
  }

  const exactName = reasons.includes('NAME_EXACT') || reasons.includes('NAME_LIKE');
  if (exactName) {
    if (verified) {
      return s.enforcement.holdOnVerifiedNameMatch
        ? {
            ...base,
            decision: 'CONFIRM',
            field: 'companyName',
            message: `${name ?? 'A company with this name'} is already verified on Hire Adda. If you work there, ask to join its team. If yours is a different business, confirm it: your company is then checked before its jobs go live.`,
          }
        : {
            ...base,
            decision: 'FLAG',
            field: 'companyName',
            message: 'Named like a verified company.',
          };
    }
    if (owned) {
      return {
        ...base,
        decision: 'FLAG',
        field: 'companyName',
        message: 'Same name as another company.',
      };
    }
    if (unclaimed) {
      return holdForPage
        ? {
            ...base,
            decision: 'CONFIRM',
            field: 'companyName',
            message: `${name ?? 'A company with this name'} already has a page on Hire Adda, made from its public job listings, so your company is checked before its jobs go live. If it's your company, verifying yours (GST certificate or the owner's ID) links the two; if not, confirm yours is a different business.`,
          }
        : {
            ...base,
            decision: 'SUGGEST',
            field: 'companyName',
            message: `${name ?? 'A company'} already has a page on Hire Adda, made from its public job listings.`,
          };
    }
  }
  if (verified && (reasons.includes('NAME_SIMILAR') || reasons.includes('NAME_CONTAINS'))) {
    return {
      ...base,
      decision: 'FLAG',
      field: 'companyName',
      message: 'Named much like a verified company.',
    };
  }
  return null;
}

async function blocklistHits(id: NormalisedIdentity): Promise<BlockHit[]> {
  const probes: Array<{ type: CompanyIdentityBlockType; value: string; field: IdentityField }> = [];
  if (id.gstin) probes.push({ type: 'GSTIN', value: id.gstin, field: 'gstNumber' });
  if (id.pan) probes.push({ type: 'PAN', value: id.pan, field: 'panNumber' });
  if (id.cin) probes.push({ type: 'CIN', value: id.cin, field: 'cinNumber' });
  if (id.llpin) probes.push({ type: 'LLPIN', value: id.llpin, field: 'llpinNumber' });
  if (id.domain) probes.push({ type: 'DOMAIN', value: id.domain, field: 'website' });
  if (id.email) {
    probes.push({ type: 'EMAIL', value: id.email, field: 'email' });
    const d = emailDomainOf(id.email);
    if (d) probes.push({ type: 'DOMAIN', value: d, field: 'email' });
  }
  for (const key of new Set([id.strictKey, id.likeKey].filter((x): x is string => Boolean(x)))) {
    probes.push({ type: 'NAME', value: key, field: 'companyName' });
  }
  const now = new Date();
  const rows = probes.length
    ? await prisma.companyIdentityBlock.findMany({
        where: {
          OR: probes.map((p) => ({ type: p.type, value: p.value })),
          AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
        },
        select: { id: true, type: true, value: true, action: true },
      })
    : [];
  const hits: BlockHit[] = rows.map((r) => ({
    ...r,
    field: probes.find((p) => p.type === r.type && p.value === r.value)?.field ?? 'companyName',
  }));
  // A protected name (REVIEW) also catches names that contain it: "Amazon Careers"
  if (id.likeKey) {
    const protectedNames = await prisma.companyIdentityBlock.findMany({
      where: {
        type: 'NAME',
        action: 'REVIEW',
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { id: true, type: true, value: true, action: true },
      take: 2000,
    });
    for (const p of protectedNames) {
      if (hits.some((h) => h.id === p.id)) continue;
      if (p.value.length >= 3 && containsWords(id.likeKey, p.value)) {
        hits.push({ ...p, field: 'companyName' });
      }
    }
  }
  return hits;
}

const BLOCK_LABEL: Record<CompanyIdentityBlockType, string> = {
  GSTIN: 'GSTIN',
  PAN: 'PAN',
  CIN: 'CIN',
  LLPIN: 'LLPIN',
  DOMAIN: 'domain',
  EMAIL: 'email address',
  NAME: 'company name',
};

/**
 * Check a company's identity against every company on Hire Adda.
 * `excludeCompanyId`: the company being saved (it doesn't collide with
 * itself). `checkEmailDomain`: also match the email's domain (a new company:
 * registration or its first save).
 */
export async function evaluateIdentity(
  input: IdentityInput,
  ctx: { excludeCompanyId?: string | null; checkEmailDomain?: boolean } = {}
): Promise<IdentityVerdict> {
  const settings = await getIntegritySettings();
  const id = normaliseIdentity(ctx.checkEmailDomain ? input : { ...input, email: null });
  const enforce = settings.enforcement.enabled;

  const [candidates, blocks] = await Promise.all([
    findCandidates(id, ctx.excludeCompanyId ?? null),
    blocklistHits(id),
  ]);

  const matches: IdentityMatch[] = [];
  for (const c of candidates) {
    const found = reasonsFor(id, c, settings.matching.similarNameThreshold);
    const { nameScore } = found;
    // A sign-up that never confirmed its email counts by its legal numbers
    // only (staff can fill those in), never by its name or domain
    const reasons = accountConfirmed(c)
      ? found.reasons
      : found.reasons.filter((r) => LEGAL_REASONS.includes(r));
    if (reasons.length === 0) continue;
    const d = decide(id, c, reasons, settings, enforce);
    if (!d) continue;
    matches.push({ company: c, reasons, nameScore, ...d });
  }
  matches.sort(
    (a, b) =>
      RANK[b.decision] - RANK[a.decision] ||
      Number(b.verified) - Number(a.verified) ||
      (b.nameScore ?? 0) - (a.nameScore ?? 0)
  );

  let decision: IdentityVerdict['decision'] = 'ALLOW';
  let field: IdentityField | null = null;
  let message: string | null = null;
  const blockHit = blocks.find((b) => b.action === CompanyIdentityBlockAction.BLOCK);
  const protectedHit = blocks.find((b) => b.action === CompanyIdentityBlockAction.REVIEW);
  const top = matches[0];

  if (blockHit) {
    decision = 'BLOCK';
    field = blockHit.field;
    message = `This ${BLOCK_LABEL[blockHit.type]} can't be used for a company on Hire Adda. If you think that's wrong, write to ${SUPPORT}.`;
  } else if (top?.decision === 'BLOCK') {
    decision = 'BLOCK';
    field = top.field;
    message = top.message;
  } else if (top?.decision === 'CONFIRM' || (protectedHit && enforce)) {
    decision = 'CONFIRM';
    field = top?.decision === 'CONFIRM' ? top.field : 'companyName';
    message =
      top?.decision === 'CONFIRM'
        ? top.message
        : `"${id.name}" uses a protected name on Hire Adda. If yours is a different business, confirm it: your company is then checked before its jobs go live.`;
  } else if (top?.decision === 'FLAG') {
    decision = 'FLAG';
  }

  const confirmKeys =
    decision === 'CONFIRM'
      ? [
          ...matches.filter((m) => m.decision === 'CONFIRM').map((m) => m.company.id),
          ...(protectedHit ? [`block:${protectedHit.id}`] : []),
        ]
      : [];
  return {
    decision,
    field,
    message,
    matches,
    blocks,
    confirmKeys,
    holdOnProceed: decision === 'CONFIRM',
    normalised: id,
  };
}

/** Every key the person must acknowledge is in what they sent. */
export function acknowledged(verdict: IdentityVerdict, sent: string[] | null | undefined): boolean {
  const have = new Set(sent ?? []);
  return verdict.confirmKeys.every((k) => have.has(k));
}

// ── What the person is shown ────────────────────────────────────────────

export interface PublicIdentityMatch {
  /** The company's id: what a join request or an acknowledgement names */
  id: string;
  companyName: string;
  slug: string | null;
  logo: string | null;
  status: 'VERIFIED' | 'REGISTERED' | 'UNCLAIMED';
  matchedOn: Array<'NAME' | 'DOMAIN' | 'EMAIL_DOMAIN' | 'LEGAL_ID'>;
  decision: MatchDecision;
  /** Its owner can be asked to add the person to the team */
  canJoin: boolean;
  /** It can be claimed (unclaimed, or registered and never verified) */
  canClaim: boolean;
}

function claimable(c: CandidateCompany, verified: boolean, unclaimed: boolean): boolean {
  if (verified || c.isVerified || c.mergedIntoId || !c.publicSearchable) return false;
  if (unclaimed) return true;
  const owner = c.user;
  return Boolean(owner && owner.role === Role.EMPLOYER && owner.isActive && !owner.isSuspended);
}

export function publicMatch(m: IdentityMatch, index = 0): PublicIdentityMatch | null {
  const show = revealable(m);
  if (!show && m.decision !== 'BLOCK') return null;
  const c = m.company;
  const matchedOn = new Set<PublicIdentityMatch['matchedOn'][number]>();
  for (const r of m.reasons) {
    if (LEGAL_REASONS.includes(r)) matchedOn.add('LEGAL_ID');
    else if (r === 'DOMAIN') matchedOn.add('DOMAIN');
    else if (r === 'EMAIL_DOMAIN') matchedOn.add('EMAIL_DOMAIN');
    else matchedOn.add('NAME');
  }
  const owner = c.user;
  return {
    // A company that isn't public isn't named, nor identified
    id: show ? c.id : `hidden-${index}`,
    companyName: show ? c.companyName : 'A company on Hire Adda',
    slug: show ? c.slug : null,
    logo: show ? c.logo : null,
    status: m.verified ? 'VERIFIED' : m.unclaimed ? 'UNCLAIMED' : 'REGISTERED',
    matchedOn: [...matchedOn],
    decision: m.decision,
    canJoin: Boolean(
      show &&
      m.owned &&
      owner &&
      owner.role === Role.EMPLOYER &&
      owner.isActive &&
      !owner.isSuspended &&
      c.integrityStatus !== CompanyIntegrityStatus.RESTRICTED
    ),
    canClaim: show && claimable(c, m.verified, m.unclaimed),
  };
}

export function publicMatches(verdict: IdentityVerdict): PublicIdentityMatch[] {
  return verdict.matches
    .map((m, i) => publicMatch(m, i))
    .filter((m): m is PublicIdentityMatch => m !== null)
    .slice(0, 8);
}

/**
 * The 409 a refused or unconfirmed save answers with. `details` keeps the
 * VALIDATION_ERROR shape ([{ field, message, code }]) so forms can point at
 * the field, plus what to show: the matches and whether a confirmation lets
 * it through.
 */
export function identityConflictError(
  verdict: IdentityVerdict,
  opts: { choose?: boolean } = {}
): AppError {
  const decision =
    opts.choose && verdict.decision !== 'BLOCK' && verdict.decision !== 'CONFIRM'
      ? 'CHOOSE'
      : verdict.decision;
  const message =
    verdict.message ??
    'This company may already be on Hire Adda. Check the companies below before you go on.';
  const err = new AppError(message, 409, 'COMPANY_IDENTITY_CONFLICT') as AppError & {
    details?: unknown;
  };
  err.details = [
    {
      field: verdict.field ?? 'companyName',
      message,
      code: 'company_identity',
      decision,
      acknowledgeable: decision === 'CONFIRM' || decision === 'CHOOSE',
      confirmKeys: decision === 'CONFIRM' ? verdict.confirmKeys : [],
      matches: publicMatches(verdict),
    },
  ];
  return err;
}

/** Plain-language match reasons, for case signals and reviewers. */
export const REASON_LABEL: Record<MatchReason, string> = {
  GSTIN: 'Same GSTIN',
  PAN: 'Same PAN (the same legal entity)',
  CIN: 'Same CIN',
  LLPIN: 'Same LLPIN',
  DOMAIN: 'Same website domain',
  EMAIL_DOMAIN: "The account's email is on the other company's domain",
  NAME_EXACT: 'Same name (legal suffixes aside)',
  NAME_LIKE: 'Same name (generic words aside)',
  NAME_SIMILAR: 'A very similar name',
  NAME_CONTAINS: "Its name contains the other company's",
};

/** Whether any of these identifiers is blocked outright (BLOCK, not expired). */
export async function isIdentityBlocked(
  probes: Array<{ type: CompanyIdentityBlockType; value: string | null | undefined }>
): Promise<boolean> {
  const usable = probes.filter((p): p is { type: CompanyIdentityBlockType; value: string } =>
    Boolean(p.value)
  );
  if (!usable.length) return false;
  const now = new Date();
  const hit = await prisma.companyIdentityBlock.findFirst({
    where: {
      action: CompanyIdentityBlockAction.BLOCK,
      OR: usable.map((p) => ({ type: p.type, value: p.value })),
      AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
    },
    select: { id: true },
  });
  return Boolean(hit);
}
