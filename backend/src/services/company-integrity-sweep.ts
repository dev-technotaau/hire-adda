import {
  CompanyClaimStatus,
  CompanyIdentityCaseKind,
  CompanyIdentityCaseSource,
  CompanyIdentityCaseStatus,
  CompanyIntegrityStatus,
  IntegritySeverity,
  JobOrigin,
  JobStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { companyDomainOf, nameSimilarity } from '../ingest/companies/resolve';
import {
  maskPan,
  normalizeGstin,
  normalizeLegalCode,
  normalizeLlpin,
} from '../utils/legal-identity';
import {
  LEGAL_REASONS,
  REASON_LABEL,
  companiesToCompare,
  likeNameKey,
  reasonsBetween,
  strictNameKey,
  type MatchReason,
} from './company-identity.service';
import {
  CONFIRMED_ACCOUNT,
  accountConfirmed,
  connected,
  mainFirst,
  outranks,
  whyClose,
  type SelfClosed,
} from './company-integrity-groups';
import { addCaseEvent, openCaseForHold, recordCase } from './company-integrity.service';
import { getIntegritySettings } from './company-integrity-settings.service';
import { expireJoinRequests } from './company-join-request.service';

/**
 * The nightly integrity sweep
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The checks at registration and on every save stop most duplicates; this
 * finds the rest — companies from before the checks, two saves racing, a
 * rename that only looks harmless — and opens (or adds to) a case for each
 * pair. Decided pairs stay decided unless the sweep sees a reason the case
 * hasn't. It also lapses old requests to join a team, pauses any live job or
 * hides any visible page a held or restricted company still has, and gives a
 * held company without a case one.
 *
 * Since 26 Dec 2026 it closes cases too, the ones nothing supports any more
 * (closeSpentCases), and leaves out sign-ups that never confirmed their email,
 * except by a legal number.
 *
 *   one GSTIN, CIN or LLPIN on two companies            HIGH
 *   one PAN on two companies                            HIGH with a verified one, else MEDIUM
 *   one website domain on two registered companies      HIGH with a verified one, else MEDIUM
 *   the same name (legal suffixes or generic words aside)   as the domain
 *   a name very like a verified company's               MEDIUM
 *
 * Each group is measured against its main company, so three companies of one
 * name are two pairs, not three (company-integrity-groups.ts).
 *
 * Unclaimed pages are left out: one matching a registered company is a
 * registration match (merged from the console), and two unclaimed pages are
 * the ingest engine's to resolve.
 */

export const LAST_SWEEP_KEY = 'company_integrity.lastSweep';

interface Row {
  id: string;
  companyName: string;
  userId: string | null;
  claimStatus: CompanyClaimStatus;
  isVerified: boolean;
  integrityStatus: CompanyIntegrityStatus;
  primaryDomain: string | null;
  website: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  cinNumber: string | null;
  llpinNumber: string | null;
  createdAt: Date;
  user: { isEmailVerified: boolean; lastLoginAt: Date | null } | null;
}

const BATCH = 1000;

async function loadCompanies(): Promise<Row[]> {
  const out: Row[] = [];
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.companyProfile.findMany({
      where: { mergedIntoId: null },
      orderBy: { id: 'asc' },
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: {
        id: true,
        companyName: true,
        userId: true,
        claimStatus: true,
        isVerified: true,
        integrityStatus: true,
        primaryDomain: true,
        website: true,
        gstNumber: true,
        panNumber: true,
        cinNumber: true,
        llpinNumber: true,
        createdAt: true,
        user: { select: { isEmailVerified: true, lastLoginAt: true } },
      },
    });
    out.push(...rows);
    if (rows.length < BATCH) return out;
    cursor = rows[rows.length - 1].id;
  }
}

const trusted = (r: Row) => r.isVerified && r.integrityStatus !== CompanyIntegrityStatus.RESTRICTED;
const unclaimed = (r: Row) => !r.userId && r.claimStatus === CompanyClaimStatus.UNCLAIMED;

/** A group with the company the others are measured against first: verified, else the oldest. */
const mainOneFirst = (group: Row[]): Row[] =>
  [...group].sort((a, b) =>
    mainFirst(
      { trusted: trusted(a), createdAt: a.createdAt },
      { trusted: trusted(b), createdAt: b.createdAt }
    )
  );

/** The two forms of a name that make two companies one, where they say enough. */
function nameKeysOf(r: Row): { strict: string | null; like: string | null } {
  if (!r.companyName || r.companyName === 'My Company') return { strict: null, like: null };
  const long = (key: string | null) => (key && key.length >= 2 ? key : null);
  return { strict: long(strictNameKey(r.companyName)), like: long(likeNameKey(r.companyName)) };
}

/**
 * Holds and restrictions keep a company's native jobs paused and its page
 * hidden. Put right whatever still shows (a job that went live as a hold
 * landed, a page made visible by hand): each one is logged, as it points at
 * a path that let it through.
 */
async function enforceHolds(): Promise<{ pausedJobs: number; hiddenCompanies: number }> {
  const notClear = {
    in: [CompanyIntegrityStatus.UNDER_REVIEW, CompanyIntegrityStatus.RESTRICTED],
  };
  const stray = await prisma.jobPost.findMany({
    where: {
      origin: JobOrigin.NATIVE,
      status: JobStatus.OPEN,
      company: { integrityStatus: notClear },
    },
    select: { id: true, company: { select: { userId: true } } },
    take: 5000,
  });
  if (stray.length) {
    await prisma.jobPost.updateMany({
      where: { id: { in: stray.map((j) => j.id) }, status: JobStatus.OPEN },
      data: { status: JobStatus.PAUSED },
    });
  }
  const visible = await prisma.companyProfile.findMany({
    where: { integrityStatus: notClear, publicSearchable: true },
    select: { id: true, integrityPrevPublic: true, userId: true },
    take: 5000,
  });
  for (const c of visible) {
    await prisma.companyProfile.update({
      where: { id: c.id },
      data: { publicSearchable: false, integrityPrevPublic: c.integrityPrevPublic ?? true },
    });
  }
  if (stray.length || visible.length) {
    // Each one in the trail too, as the system (audit/system-changes.ts)
    const { recordSystemChanges, changed } = await import('../audit/system-changes');
    await recordSystemChanges(
      'JOB_PAUSED_BY_HOLD',
      'JobPost',
      stray.map((j) => ({
        entityId: j.id,
        subjectId: j.company?.userId ?? null,
        changes: changed('status', JobStatus.OPEN, JobStatus.PAUSED),
      })),
      'Its company is held for an identity check, or restricted'
    );
    await recordSystemChanges(
      'COMPANY_HIDDEN_BY_HOLD',
      'CompanyProfile',
      visible.map((c) => ({
        entityId: c.id,
        subjectId: c.userId,
        changes: changed('publicSearchable', true, false),
      })),
      'It is held for an identity check, or restricted'
    );
    logger.warn(
      `Company integrity sweep: ${stray.length} job(s) of held or restricted companies were live and ${visible.length} such company page(s) visible; paused and hidden`
    );
    try {
      const { SEARCH_TAGS, bumpTags } = await import('./cache-tags');
      await bumpTags([SEARCH_TAGS.employers, SEARCH_TAGS.jobs]);
    } catch {
      // Caches catch up on their own
    }
  }
  return { pausedJobs: stray.length, hiddenCompanies: visible.length };
}

/** Held companies no reviewer could clear, as nothing points at them: a case each. */
async function openCasesForHolds(): Promise<number> {
  const held = await prisma.companyProfile.findMany({
    where: {
      userId: { not: null },
      mergedIntoId: null,
      integrityStatus: CompanyIntegrityStatus.UNDER_REVIEW,
      identityCasesAsSubject: { none: {} },
      ...CONFIRMED_ACCOUNT,
    },
    select: { id: true, integrityStatus: true, integrityReason: true },
    take: 500,
  });
  let opened = 0;
  for (const company of held) {
    const recorded = await openCaseForHold({
      ...company,
      source: CompanyIdentityCaseSource.SWEEP,
    }).catch(() => null);
    if (recorded?.created) opened++;
  }
  return opened;
}

// ── Cases that have run their course ────────────────────────────────────

const AUTOMATIC: CompanyIdentityCaseSource[] = [
  CompanyIdentityCaseSource.REGISTRATION,
  CompanyIdentityCaseSource.PROFILE_UPDATE,
  CompanyIdentityCaseSource.VERIFICATION,
  CompanyIdentityCaseSource.CLAIM,
  CompanyIdentityCaseSource.SWEEP,
];
const pairOf = (a: string, b: string) => [a, b].sort().join('|');

const CLOSED_WORDS: Record<SelfClosed, string> = {
  NO_LONGER_MATCHES: 'what the two companies shared was changed or removed',
  COVERED: 'another case asks the same',
  NEVER_CONFIRMED: 'the account behind one of them never confirmed its email',
};

/** Who each company was measured against in this run, by group; a group's main one, itself. */
type Mains = Map<string, Map<string, string>>;
/** What this run found, by pair (pairOf) */
type Found = Map<string, MatchReason[]>;

/**
 * Close the open cases nothing supports any more: a PAN was corrected, a
 * company was renamed, merged or deleted, its account never confirmed its
 * email, or another case asks the same. Before, they stayed open for good.
 *
 * Never a HIGH or CRITICAL one (those hold companies), never one a reviewer
 * has touched or a verified owner answered, and never a report. Each keeps its
 * history, and opens again by itself if what matched comes back (recordCase).
 */
async function closeSpentCases(
  mains: Mains,
  found: Found,
  similarNameThreshold: number
): Promise<number> {
  const open = await prisma.companyIdentityCase.findMany({
    where: {
      status: CompanyIdentityCaseStatus.OPEN,
      severity: { in: [IntegritySeverity.LOW, IntegritySeverity.MEDIUM] },
      source: { in: AUTOMATIC },
      kind: { not: CompanyIdentityCaseKind.REPORT },
      ownerResponse: null,
      subject: { integrityStatus: CompanyIntegrityStatus.CLEAR },
      events: { none: { actorId: { not: null } } },
    },
    select: {
      id: true,
      reference: true,
      severity: true,
      reasonCodes: true,
      subjectCompanyId: true,
      matchedCompanyId: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
    take: 2000,
  });
  if (!open.length) return 0;

  const ids = [
    ...new Set(open.flatMap((c) => [c.subjectCompanyId, c.matchedCompanyId ?? []]).flat()),
  ];
  const company = new Map((await companiesToCompare(ids)).map((c) => [c.id, c]));
  const about = await prisma.companyIdentityCase.findMany({
    where: {
      status: CompanyIdentityCaseStatus.OPEN,
      kind: { not: CompanyIdentityCaseKind.REPORT },
      OR: [{ subjectCompanyId: { in: ids } }, { matchedCompanyId: { in: ids } }],
    },
    select: {
      id: true,
      reference: true,
      severity: true,
      reasonCodes: true,
      subjectCompanyId: true,
      matchedCompanyId: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  const between = new Map<string, typeof about>();
  for (const c of about) {
    if (!c.matchedCompanyId) continue;
    const key = pairOf(c.subjectCompanyId, c.matchedCompanyId);
    between.set(key, [...(between.get(key) ?? []), c]);
  }

  /**
   * The open case that asks the same: a better one about the same two, or, for
   * two of a group measured against others, the subject's own (when both have one)
   */
  const covering = (c: (typeof about)[number]) => {
    const { subjectCompanyId: one, matchedCompanyId: other } = c;
    if (!other) return null;
    const better = between.get(pairOf(one, other))?.find((x) => outranks(x, c));
    if (better) return better;
    const groups = [...(mains.get(one) ?? [])].filter(([key]) => mains.get(other)?.has(key));
    if (!groups.length || found.has(pairOf(one, other))) return null;
    for (const [key, itsMain] of groups) {
      const own = between.get(pairOf(one, itsMain))?.[0];
      if (own && between.has(pairOf(other, mains.get(other)!.get(key)!))) return own;
    }
    return null;
  };

  let closed = 0;
  for (const c of open) {
    const one = company.get(c.subjectCompanyId);
    const other = c.matchedCompanyId ? company.get(c.matchedCompanyId) : undefined;
    const bothHere = Boolean(one && other && !one.mergedIntoId && !other.mergedIntoId);
    const bothConfirmed = Boolean(one && other && accountConfirmed(one) && accountConfirmed(other));
    let sharedNow: MatchReason[] = [];
    let twins = 0;
    if (one && other) {
      const pair = pairOf(one.id, other.id);
      twins = between.get(pair)?.filter((x) => x.id !== c.id).length ?? 0;
      const verified = one.isVerified || other.isVerified;
      const reasons = reasonsBetween(one, other, similarNameThreshold).filter((r) => {
        if (!bothConfirmed) return LEGAL_REASONS.includes(r);
        // A name merely like another only means something beside a verified company
        return verified || (r !== 'NAME_SIMILAR' && r !== 'NAME_CONTAINS');
      });
      // What this very run found always counts, so it never closes what it opened
      sharedNow = [...new Set([...reasons, ...(found.get(pair) ?? [])])];
    }
    const by = covering(c);
    const why = whyClose({
      reasonCodes: c.reasonCodes,
      bothHere,
      bothConfirmed,
      sharedNow,
      hasTwin: twins > 0,
      covered: Boolean(by),
    });
    if (!why) continue;
    const note = `The nightly check closed it: ${CLOSED_WORDS[why]}${why === 'COVERED' && by ? ` (${by.reference})` : ''}.`;
    const done = await prisma
      .$transaction(async (tx) => {
        const res = await tx.companyIdentityCase.updateMany({
          where: { id: c.id, status: CompanyIdentityCaseStatus.OPEN },
          data: {
            status: CompanyIdentityCaseStatus.RESOLVED,
            resolution: why,
            decidedBy: null,
            decidedAt: new Date(),
            decisionNote: note,
          },
        });
        if (res.count === 0) return false;
        await addCaseEvent(tx, c.id, 'RESOLVED', { message: note, data: { resolution: why } });
        return true;
      })
      .catch((err) => {
        logger.warn('Integrity sweep: case not closed', {
          caseId: c.id,
          err: err instanceof Error ? err.message : err,
        });
        return false;
      });
    if (done) closed++;
  }
  return closed;
}

export async function runIntegritySweep(): Promise<{
  scanned: number;
  pairs: number;
  opened: number;
  updated: number;
  closed: number;
  expiredJoinRequests: number;
  enforced: { pausedJobs: number; hiddenCompanies: number };
  skipped?: string;
}> {
  const expiredJoinRequests = await expireJoinRequests();
  // Whatever the duplicate scan's setting: holds and restrictions always hold
  const enforced = await enforceHolds();
  const openedForHolds = await openCasesForHolds();
  const settings = await getIntegritySettings();
  if (!settings.sweep.enabled) {
    return {
      scanned: 0,
      pairs: 0,
      opened: openedForHolds,
      updated: 0,
      closed: 0,
      expiredJoinRequests,
      enforced,
      skipped: 'disabled',
    };
  }

  const all = await loadCompanies();
  const byId = new Map(all.map((r) => [r.id, r]));
  const named = all.filter((r) => !unclaimed(r) && accountConfirmed(r));
  const names = new Map(named.map((r) => [r.id, nameKeysOf(r)]));
  /** Two companies' names: the same, the same but for generic words, or neither */
  const sameName = (a: Row, b: Row): MatchReason | null => {
    const [x, y] = [names.get(a.id), names.get(b.id)];
    if (x?.strict && x.strict === y?.strict) return 'NAME_EXACT';
    return x?.like && x.like === y?.like ? 'NAME_LIKE' : null;
  };
  const groups = new Map<string, Row[]>();
  const add = (key: string | null, row: Row) => {
    if (!key) return;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  };
  for (const r of all) {
    const gstin = normalizeGstin(r.gstNumber);
    add(gstin ? `GSTIN|${gstin}` : null, r);
    const pan =
      normalizeLegalCode(r.panNumber) ?? (gstin && gstin.length === 15 ? gstin.slice(2, 12) : null);
    add(pan ? `PAN|${pan}` : null, r);
    const cin = normalizeLegalCode(r.cinNumber);
    add(cin ? `CIN|${cin}` : null, r);
    const llpin = normalizeLlpin(r.llpinNumber);
    add(llpin ? `LLPIN|${llpin}` : null, r);
    if (unclaimed(r) || !accountConfirmed(r)) continue;
    const domain = r.primaryDomain?.toLowerCase() ?? companyDomainOf(r.website);
    add(domain ? `DOMAIN|${domain}` : null, r);
  }
  // One name, however it is written: "Kavi Pvt Ltd", "M/s Kavi", "Kavi India Services"
  for (const group of connected(named, (r) => {
    const { strict, like } = names.get(r.id)!;
    return [...(strict ? [`=${strict}`] : []), ...(like ? [`~${like}`] : [])];
  })) {
    groups.set(`NAME|${group[0].id}`, group);
  }

  // subject → matched → reasons (and what each reason was about)
  const pairs = new Map<string, Map<MatchReason, string | null>>();
  const note = (subject: Row, matched: Row, reason: MatchReason, detail: string | null) => {
    if (subject.id === matched.id) return;
    // Two unclaimed pages are the engine's; unclaimed and registered is a registration match
    if (unclaimed(subject) || unclaimed(matched)) {
      if (!['GSTIN', 'CIN', 'LLPIN', 'PAN'].includes(reason)) return;
    }
    const key = `${subject.id}|${matched.id}`;
    const reasons = pairs.get(key) ?? new Map<MatchReason, string | null>();
    if (!reasons.has(reason)) reasons.set(reason, detail);
    pairs.set(key, reasons);
  };

  const mains: Mains = new Map();
  const measured = (r: Row, key: string, main: Row) =>
    mains.set(r.id, (mains.get(r.id) ?? new Map<string, string>()).set(key, main.id));
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const [family, value] = key.split('|');
    // A name shared only by companies none of which is verified, registered
    // or otherwise known is common ("Sunrise Enterprises"): pair them anyway,
    // a reviewer dismisses the honest ones once and the pair stays quiet.
    const [main, ...rest] = mainOneFirst(group);
    measured(main, key, main);
    for (const r of rest) {
      if (family !== 'NAME') {
        const reason = family as MatchReason;
        measured(r, key, main);
        note(r, main, reason, reason === 'PAN' ? maskPan(value) : value);
        continue;
      }
      // The main one, or the first whose name is really its own: "M/s Kavi" is
      // "Kavi", which is "Kavi India", but the first and the last aren't alike
      const like = [main, ...rest].find((x) => x.id !== r.id && sameName(r, x));
      if (!like) continue;
      measured(r, key, like);
      note(r, like, sameName(r, like)!, `"${r.companyName}" and "${like.companyName}"`);
    }
  }

  // Names very like a verified company's (blocked by first word, to stay cheap)
  const verified = all.filter((r) => trusted(r) && !unclaimed(r));
  const registered = all.filter((r) => r.userId && !trusted(r) && accountConfirmed(r));
  const byFirstWord = new Map<string, Row[]>();
  for (const r of registered) {
    const first = likeNameKey(r.companyName)
      ?.split(' ')
      .find((w) => w.length >= 3);
    if (!first) continue;
    const list = byFirstWord.get(first);
    if (list) list.push(r);
    else byFirstWord.set(first, [r]);
  }
  for (const v of verified) {
    const vKey = likeNameKey(v.companyName);
    const first = vKey?.split(' ').find((w) => w.length >= 3);
    if (!vKey || !first) continue;
    for (const r of byFirstWord.get(first) ?? []) {
      const rKey = likeNameKey(r.companyName);
      if (!rKey || rKey === vKey) continue;
      const score = nameSimilarity(rKey, vKey);
      if (score >= settings.matching.similarNameThreshold) {
        note(
          r,
          v,
          'NAME_SIMILAR',
          `"${r.companyName}" and "${v.companyName}" (${Math.round(score * 100)}% alike)`
        );
      }
    }
  }

  let opened = openedForHolds;
  let updated = 0;
  const found: Found = new Map();
  for (const [key, reasons] of pairs) {
    const [subjectId, matchedId] = key.split('|');
    const pair = pairOf(subjectId, matchedId);
    found.set(pair, [...(found.get(pair) ?? []), ...reasons.keys()]);
    const subject = byId.get(subjectId);
    const matched = byId.get(matchedId);
    if (!subject || !matched) continue;
    const codes = [...reasons.keys()];
    const legalOnly = codes.every((c) => ['GSTIN', 'PAN', 'CIN', 'LLPIN'].includes(c));
    const hardLegal = codes.some((c) => ['GSTIN', 'CIN', 'LLPIN'].includes(c));
    const kind = legalOnly
      ? CompanyIdentityCaseKind.SHARED_IDENTIFIER
      : trusted(matched)
        ? CompanyIdentityCaseKind.IMPERSONATION
        : CompanyIdentityCaseKind.DUPLICATE;
    const strongWithVerified =
      trusted(matched) && codes.some((c) => c !== 'NAME_SIMILAR' && c !== 'NAME_CONTAINS');
    const severity =
      hardLegal || strongWithVerified ? IntegritySeverity.HIGH : IntegritySeverity.MEDIUM;
    const recorded = await recordCase({
      subjectCompanyId: subject.id,
      matchedCompanyId: matched.id,
      kind,
      severity,
      source: CompanyIdentityCaseSource.SWEEP,
      signals: codes.map((c) => ({
        code: c,
        label: REASON_LABEL[c],
        detail: reasons.get(c) ?? null,
      })),
    }).catch((err) => {
      logger.warn('Integrity sweep: case not recorded', {
        pair: key,
        err: err instanceof Error ? err.message : err,
      });
      return null;
    });
    if (recorded?.created) opened++;
    else if (recorded && (recorded.reopened || recorded.escalated)) updated++;
  }

  const closed = await closeSpentCases(mains, found, settings.matching.similarNameThreshold).catch(
    (err) => {
      logger.warn('Integrity sweep: spent cases not closed', {
        err: err instanceof Error ? err.message : err,
      });
      return 0;
    }
  );

  const summary = {
    at: new Date().toISOString(),
    scanned: all.length,
    pairs: pairs.size,
    opened,
    updated,
    closed,
    expiredJoinRequests,
    enforced,
  };
  await prisma.systemConfig
    .upsert({
      where: { key: LAST_SWEEP_KEY },
      create: {
        key: LAST_SWEEP_KEY,
        value: summary as unknown as Prisma.InputJsonValue,
        updatedBy: null,
      },
      update: { value: summary as unknown as Prisma.InputJsonValue },
    })
    .catch(() => {});
  logger.info(
    `Company integrity sweep: ${all.length} companies, ${pairs.size} pair(s), ${opened} case(s) opened, ${updated} updated, ${closed} closed, ${expiredJoinRequests} join request(s) expired`
  );
  return {
    scanned: all.length,
    pairs: pairs.size,
    opened,
    updated,
    closed,
    expiredJoinRequests,
    enforced,
  };
}
