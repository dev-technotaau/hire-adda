import {
  CompanyClaimStatus,
  CompanyIdentityCaseKind,
  CompanyIdentityCaseSource,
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
  REASON_LABEL,
  likeNameKey,
  strictNameKey,
  type MatchReason,
} from './company-identity.service';
import { recordCase } from './company-integrity.service';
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
 * hasn't. It also lapses old requests to join a team, and pauses any live job
 * or hides any visible page a held or restricted company still has.
 *
 *   one GSTIN, CIN or LLPIN on two companies            HIGH
 *   one PAN on two companies                            HIGH with a verified one, else MEDIUM
 *   one website domain on two registered companies      HIGH with a verified one, else MEDIUM
 *   the same name (legal suffixes or generic words aside)   as the domain
 *   a name very like a verified company's               MEDIUM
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
      },
    });
    out.push(...rows);
    if (rows.length < BATCH) return out;
    cursor = rows[rows.length - 1].id;
  }
}

const trusted = (r: Row) => r.isVerified && r.integrityStatus !== CompanyIntegrityStatus.RESTRICTED;
const unclaimed = (r: Row) => !r.userId && r.claimStatus === CompanyClaimStatus.UNCLAIMED;

/** The company the others in a group are measured against: verified first, then the oldest. */
function anchorOf(group: Row[]): Row {
  return [...group].sort(
    (a, b) =>
      Number(trusted(b)) - Number(trusted(a)) || a.createdAt.getTime() - b.createdAt.getTime()
  )[0];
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

export async function runIntegritySweep(): Promise<{
  scanned: number;
  pairs: number;
  opened: number;
  updated: number;
  expiredJoinRequests: number;
  enforced: { pausedJobs: number; hiddenCompanies: number };
  skipped?: string;
}> {
  const expiredJoinRequests = await expireJoinRequests();
  // Whatever the duplicate scan's setting: holds and restrictions always hold
  const enforced = await enforceHolds();
  const settings = await getIntegritySettings();
  if (!settings.sweep.enabled) {
    return {
      scanned: 0,
      pairs: 0,
      opened: 0,
      updated: 0,
      expiredJoinRequests,
      enforced,
      skipped: 'disabled',
    };
  }

  const all = await loadCompanies();
  const byId = new Map(all.map((r) => [r.id, r]));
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
    if (unclaimed(r)) continue;
    const domain = r.primaryDomain?.toLowerCase() ?? companyDomainOf(r.website);
    add(domain ? `DOMAIN|${domain}` : null, r);
    const strict =
      r.companyName && r.companyName !== 'My Company' ? strictNameKey(r.companyName) : null;
    add(strict && strict.length >= 2 ? `NAME_EXACT|${strict}` : null, r);
    const like =
      r.companyName && r.companyName !== 'My Company' ? likeNameKey(r.companyName) : null;
    add(like && like.length >= 2 ? `NAME_LIKE|${like}` : null, r);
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

  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const [reason, value] = key.split('|') as [MatchReason, string];
    // A name shared only by companies none of which is verified, registered
    // or otherwise known is common ("Sunrise Enterprises"): pair them anyway,
    // a reviewer dismisses the honest ones once and the pair stays quiet.
    const anchor = anchorOf(group);
    for (const r of group) {
      if (r.id === anchor.id) continue;
      if (
        reason === 'NAME_LIKE' &&
        strictNameKey(r.companyName) === strictNameKey(anchor.companyName)
      ) {
        continue; // already NAME_EXACT
      }
      const detail =
        reason === 'PAN'
          ? maskPan(value)
          : reason.startsWith('NAME')
            ? `"${r.companyName}" and "${anchor.companyName}"`
            : value;
      note(r, anchor, reason, detail);
    }
  }

  // Names very like a verified company's (blocked by first word, to stay cheap)
  const verified = all.filter((r) => trusted(r) && !unclaimed(r));
  const registered = all.filter((r) => r.userId && !trusted(r));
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

  let opened = 0;
  let updated = 0;
  for (const [key, reasons] of pairs) {
    const [subjectId, matchedId] = key.split('|');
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

  const summary = {
    at: new Date().toISOString(),
    scanned: all.length,
    pairs: pairs.size,
    opened,
    updated,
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
    `Company integrity sweep: ${all.length} companies, ${pairs.size} pair(s), ${opened} case(s) opened, ${updated} updated, ${expiredJoinRequests} join request(s) expired`
  );
  return { scanned: all.length, pairs: pairs.size, opened, updated, expiredJoinRequests, enforced };
}
