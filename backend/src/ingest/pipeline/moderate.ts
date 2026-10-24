import { JobSeoMode } from '@prisma/client';
import type { NormalisedJob } from '../types';
import type { SourcePolicy } from '../policy/source-policy';
import { moderationService } from '../../services/moderation.service';

/**
 * The moderate stage: India job-scam rules, keyword moderation, quality
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Never throws (the native path throws on flagged content; here a flagged
 * job is quarantined for a person to decide). Master §10.2:
 *   - hard rules reject outright: the applicant pays (fee, deposit), identity
 *     or bank details asked up front, fake "sarkari" jobs;
 *   - other signals add to a scam score, weighted per source (ATS boards are
 *     low-risk): 60 or more quarantines; 30–59 is admitted but never indexed
 *     and ranked low.
 * Rules are code for the hard set and data for the rest (blocklists, mapping
 * rules), so a super-admin can extend them.
 */

export interface ScamRuleHit {
  rule: string;
  score: number;
  /** A hard rule rejects regardless of score */
  hard?: boolean;
  evidence?: string;
}

export interface ModerationOutcome {
  /** reject (hard rule), quarantine, or pass */
  verdict: 'reject' | 'quarantine' | 'pass';
  scamScore: number;
  qualityScore: number;
  hits: ScamRuleHit[];
  keywordTerms: string[];
  flags: string[];
  rejectCode?: string;
}

const FEE =
  /\b(registration\s+(fee|charges?|amount)|security\s+(deposit|amount|fee)|refundable\s+(deposit|amount|fee)|training\s+(fee|charges?)|kit\s+(charges?|fee)|processing\s+(fee|charges?)|joining\s+(fee|amount|charges?)|interview\s+(fee|charges?)|(pay|deposit)\s+(rs\.?|₹|inr)\s*\d+\s*(to|for)\s+(apply|registration|joining|confirm))/i;
const UPI = /\b[a-z0-9._-]{2,}@(upi|ybl|okaxis|oksbi|okhdfcbank|okicici|paytm|ibl|axl|apl)\b/i;
const IDENTITY_UPFRONT =
  /\b(send|share|submit|provide)\b[^.]{0,60}\b(aadhaa?r|pan\s+card|bank\s+(account|details|passbook)|otp|atm\s+card|cancelled\s+cheque)\b[^.]{0,60}\b(before|to\s+(apply|register|confirm|book))/i;
// "Earn ₹800 a day" alone is ordinary gig-work copy; from home or online it's the task scam.
const TASK_SCAM =
  /\b(earn\s+(rs\.?|₹|inr)?\s*\d[\d,]*\s*(per|\/|a)\s*(day|hour)[^.\n]{0,40}\b(from\s+home|at\s+home|online|on\s+your\s+phone)|like\s+(and|&)\s+subscribe|rate\s+(products|hotels|movies)|prepaid\s+tasks?|daily\s+payout|youtube\s+likes|google\s+review\s+tasks?|telegram\s+(group|channel|task))/i;
const CLERICAL =
  /\b(data\s+entry|typing\s+(job|work)|form\s+filling|sms\s+sending|copy[-\s]paste|captcha\s+(entry|typing))\b/i;
const MLM =
  /\b(network\s+marketing|chain\s+system|joining\s+amount|direct\s+selling|mlm|multi[-\s]level\s+marketing|binary\s+plan)\b/i;
const OVERSEAS =
  /\b(gulf|dubai|saudi|qatar|kuwait|oman|bahrain|uae|europe|canada|poland|malaysia|singapore|abroad|overseas)\b[^.]{0,80}\b(placement|recruitment|visa|vacanc|job)/i;
const EMIGRATE_RA =
  /\b(RA\s*[-:]?\s*\w{1,6}\s*\/\s*\d{2,6}|emigrate|B-\d{4}\/[A-Z]{2,4}\/[A-Z]{3}\/\d{3,6})\b/i;
const NO_INTERVIEW =
  /\b(no\s+interview|direct\s+joining|without\s+interview|instant\s+joining|joining\s+letter\s+(immediately|same\s+day))\b/i;
const PERSONAL_EMAIL =
  /\b[a-z0-9._%+-]+@(gmail|yahoo|hotmail|outlook|rediffmail|ymail)\.(com|co\.in|in)\b/i;
const MESSAGING_ONLY =
  /\b(whatsapp\s+(only|your\s+(cv|resume))|apply\s+(on|via|through)\s+whatsapp|telegram)\b/i;
// Recruitment-notice wording, not any mention of government (a company may
// serve government clients).
const GOVT_WORDS =
  /\b(sarkari\s+(naukri|jobs?|result)|govt\.?\s+jobs?|government\s+jobs?\s+(vacanc\w*|recruitment|notification)|railway\s+recruitment|rrb\s+(ntpc|group\s*d|alp|je)|ssc\s+(cgl|chsl|mts|gd)\s+recruitment|upsc\s+recruitment|psc\s+recruitment|bank\s+po\s+recruitment|psu\s+recruitment)\b/i;
const GOVT_HOST = /(\.gov\.in|\.nic\.in|\.gov|\.ac\.in)$/i;

/** Well-known employers whose name on a job not hosted by them or an ATS is suspicious. */
const BRANDS: Array<[RegExp, RegExp]> = [
  [
    /\b(air\s+india|indigo|spicejet|vistara|akasa)\b/i,
    /(airindia|goindigo|spicejet|airvistara|akasaair)\./i,
  ],
  [/\b(tcs|tata\s+consultancy)\b/i, /(tcs\.com|tata\.com)/i],
  [/\binfosys\b/i, /infosys\.com/i],
  [/\bwipro\b/i, /wipro\.com/i],
  [/\b(hcl|hcltech)\b/i, /hcl(tech)?\.com/i],
  [/\b(amazon)\b/i, /(amazon\.(jobs|com|in)|amazon\.jobs)/i],
  [/\b(flipkart)\b/i, /flipkart(careers)?\.com/i],
  [/\b(sbi|state\s+bank\s+of\s+india)\b/i, /(sbi\.co\.in|bank\.sbi)/i],
  [/\b(hdfc\s+bank)\b/i, /hdfcbank\.com/i],
  [/\b(icici\s+bank)\b/i, /icicibank\.com/i],
  [
    /\b(ongc|iocl|indian\s+oil|bhel|ntpc|gail|sail)\b/i,
    /(ongcindia|iocl|bhel|ntpc|gailonline|sail)\./i,
  ],
];
const KNOWN_ATS_HOSTS =
  /(workable|lever\.co|ashbyhq|greenhouse|smartrecruiters|myworkday|personio|breezy|bamboohr|teamtailor|icims|successfactors|taleo|oraclecloud|zohorecruit|darwinbox|keka|jobvite|recruitee|applytojob|freshteam)/i;

function textOf(job: NormalisedJob): string {
  return `${job.title}\n${job.descriptionText}\n${job.requirements ?? ''}`;
}

/** Monthly rupees from the job's salary, when it states one in rupees. */
function monthlyInr(job: NormalisedJob): number | null {
  if (job.currency !== 'INR') return null;
  const top = job.salaryMax ?? job.salaryMin;
  if (!top) return null;
  if (job.salaryType === 'MONTHLY') return top;
  if (job.salaryType === 'ANNUAL') return top / 12;
  if (job.salaryType === 'HOURLY') return top * 160;
  return null;
}

/** The scam rules (master §10.2). */
export function scamRules(job: NormalisedJob, opts: { official?: boolean } = {}): ScamRuleHit[] {
  const text = textOf(job);
  const hits: ScamRuleHit[] = [];
  const fee = text.match(FEE) ?? text.match(UPI);
  // An official notice's application fee is a fact, not a scam (§8): flagged, never rejected.
  if (fee) {
    hits.push({
      rule: 'APPLICANT_PAYS',
      score: opts.official ? 0 : 100,
      hard: !opts.official,
      evidence: fee[0],
    });
  }
  const identity = text.match(IDENTITY_UPFRONT);
  if (identity) {
    hits.push({ rule: 'IDENTITY_UPFRONT', score: 100, hard: true, evidence: identity[0] });
  }
  const govt = text.match(GOVT_WORDS);
  if (govt && !opts.official && !GOVT_HOST.test(job.applyHost)) {
    hits.push({ rule: 'FAKE_SARKARI', score: 100, hard: true, evidence: govt[0] });
  }
  const task = text.match(TASK_SCAM);
  if (task) hits.push({ rule: 'TASK_SCAM', score: 70, evidence: task[0] });
  const monthly = monthlyInr(job);
  const clerical = text.match(CLERICAL);
  if (clerical && ((monthly !== null && monthly >= 40_000) || !job.companyDomain)) {
    hits.push({ rule: 'WFH_CLERICAL', score: 50, evidence: clerical[0] });
  }
  const mlm = text.match(MLM);
  if (mlm) hits.push({ rule: 'MLM', score: fee ? 100 : 60, hard: Boolean(fee), evidence: mlm[0] });
  const overseas = text.match(OVERSEAS);
  if (overseas && !EMIGRATE_RA.test(text)) {
    hits.push({ rule: 'OVERSEAS_WITHOUT_RA', score: 60, evidence: overseas[0] });
  }
  if (
    job.flags.includes('PII_SCRUBBED') &&
    (MESSAGING_ONLY.test(text) || PERSONAL_EMAIL.test(text))
  ) {
    hits.push({ rule: 'OFF_PLATFORM_CONTACT', score: 40 });
  } else if (job.flags.includes('PII_SCRUBBED')) {
    hits.push({ rule: 'CONTACT_IN_TEXT', score: 10 });
  }
  for (const [brand, hosts] of BRANDS) {
    const name = `${job.companyName} ${job.title}`;
    if (brand.test(name) && !hosts.test(job.applyHost) && !KNOWN_ATS_HOSTS.test(job.applyHost)) {
      hits.push({ rule: 'BRAND_IMPERSONATION', score: 60, evidence: job.companyName });
      break;
    }
  }
  // Salary outliers: freshers above ₹1 lakh a month; contradictory ranges.
  const fresher = job.experienceKnown && job.experienceMin === 0 && (job.experienceMax ?? 0) <= 1;
  if (fresher && monthly !== null && monthly > 100_000) {
    hits.push({
      rule: 'SALARY_OUTLIER',
      score: 40,
      evidence: `₹${Math.round(monthly)} a month for a fresher role`,
    });
  }
  if (job.flags.includes('SALARY_MIN_ABOVE_MAX')) {
    hits.push({ rule: 'SALARY_CONTRADICTION', score: 30 });
  }
  if (job.flags.includes('SALARY_WEEK_RATE') || job.flags.includes('SALARY_DAY_RATE')) {
    hits.push({ rule: 'DAILY_OR_WEEKLY_PAY', score: 20 });
  }
  const noInterview = text.match(NO_INTERVIEW);
  if (noInterview) {
    hits.push({
      rule: 'NO_INTERVIEW',
      score: monthly !== null && monthly >= 40_000 ? 40 : 20,
      evidence: noInterview[0],
    });
  }
  return hits;
}

/** 0–100: how complete and useful the job is. */
export function qualityScore(job: NormalisedJob): number {
  let score = 0;
  const len = job.descriptionText.length;
  if (len >= 1500) score += 30;
  else if (len >= 600) score += 22;
  else if (len >= 200) score += 12;
  if (!job.snippetOnly) score += 10;
  if (job.city) score += 10;
  else if (job.region || job.isRemote) score += 5;
  if (job.sourcePostedAt) score += 8;
  if (job.experienceKnown) score += 8;
  if (job.jobTypeKnown) score += 5;
  if (job.salaryDisclosed) score += 8;
  if (job.skills.length >= 3) score += 7;
  if (job.functionalArea) score += 7;
  if (job.companyDomain) score += 7;
  return Math.min(100, score);
}

/** Run the moderate stage. Never throws. */
/**
 * 'official': a government notice whose link is on its source's allow-list of
 * official domains (free-routes §8): the sarkari and fee rules read it as the
 * real thing.
 */
export function moderateJob(
  job: NormalisedJob,
  policy: SourcePolicy,
  opts: { official?: boolean } = {}
): ModerationOutcome {
  const hits = scamRules(job, opts);
  const flags: string[] = [];
  const hard = hits.find((h) => h.hard);
  if (hits.some((h) => h.rule === 'APPLICANT_PAYS')) flags.push('FEE_MENTIONED');
  const weight = Math.max(0, Math.min(1, policy.quality.scamWeight));
  // Hard rules count in full; the soft ones are weighted per source.
  const raw = hits.reduce((sum, h) => sum + (h.hard ? h.score : h.score * (0.5 + weight / 2)), 0);
  const scamScore = Math.min(100, Math.round(raw));
  const qualityScore_ = qualityScore(job);

  let keywordTerms: string[] = [];
  try {
    const screened = moderationService.screenContent(`${job.title}\n${job.descriptionText}`);
    keywordTerms = screened.flaggedTerms;
    if (screened.severity === 'medium' || screened.severity === 'high') {
      hits.push({
        rule: 'KEYWORDS',
        score: screened.severity === 'high' ? 60 : 40,
        evidence: keywordTerms.join(', '),
      });
    }
  } catch {
    // Keyword screening is best-effort; the scam rules above still apply.
  }

  if (hard) {
    return {
      verdict: 'reject',
      scamScore: 100,
      qualityScore: qualityScore_,
      hits,
      keywordTerms,
      flags,
      rejectCode: `SCAM_${hard.rule}`,
    };
  }
  const total = Math.min(
    100,
    scamScore + hits.filter((h) => h.rule === 'KEYWORDS').reduce((s, h) => s + h.score, 0)
  );
  return {
    verdict: total >= 60 ? 'quarantine' : 'pass',
    scamScore: total,
    qualityScore: qualityScore_,
    hits,
    keywordTerms,
    flags,
  };
}

/** What the quality gate looks at. */
export interface IndexGateInput {
  descriptionText: string;
  flags: string[];
  companyResolved: boolean;
  qualityScore: number;
  scamScore: number;
}

/**
 * The SEO mode a job is published with. Employers are listed until they opt
 * out (owner decision, 23 Oct 2026), so an external job is indexed from the
 * start, like an employer's own, when its policy allows it and it passes
 * the quality gate; CANONICAL_SOURCE where the source points search engines
 * at the employer's page; NOINDEX otherwise. The SEO ramp (seo/ramp.ts) adds
 * the daily quotas and health checks, and promotes jobs that waited.
 */
export function admissionSeoMode(
  policy: SourcePolicy,
  job: IndexGateInput,
  opts: { official?: boolean } = {}
): JobSeoMode {
  if (policy.seo.mode === JobSeoMode.CANONICAL_SOURCE) return JobSeoMode.CANONICAL_SOURCE;
  return indexableSeoMode(policy, job, opts);
}

/**
 * The quality gate (master §9.11): the indexable mode a job may have, or
 * NOINDEX. 'official': a government notice, whose application fee is a fact;
 * it is indexed without JobPosting markup (free-routes §8).
 */
export function indexableSeoMode(
  policy: SourcePolicy,
  job: IndexGateInput,
  opts: { official?: boolean } = {}
): JobSeoMode {
  const mode = policy.seo.mode;
  if (mode !== JobSeoMode.INDEX_MARKUP && mode !== JobSeoMode.INDEX_NO_MARKUP) return mode;
  const fee = job.flags.includes('FEE_MENTIONED');
  if (
    job.descriptionText.length < policy.seo.minDescriptionCharsForIndex ||
    job.flags.includes('SNIPPET_ONLY') ||
    (fee && !opts.official) ||
    !job.companyResolved ||
    job.qualityScore < policy.quality.minQualityScore ||
    job.scamScore >= 30
  ) {
    return JobSeoMode.NOINDEX;
  }
  return fee ? JobSeoMode.INDEX_NO_MARKUP : mode;
}
