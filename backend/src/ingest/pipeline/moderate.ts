import { JobSeoMode, JobSourceCategory } from '@prisma/client';
import type { NormalisedJob } from '../types';
import type { SourcePolicy } from '../policy/source-policy';
import { keywordSeverity, moderationService } from '../../services/moderation.service';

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
 * The rules read a posting without the employer's own warnings to applicants
 * (a recruitment-fraud notice names fees, scams and bank details to refuse
 * them), and a fee counts only when it's asked of the applicant, not one the
 * employer's business charges its customers.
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

/**
 * Bump when a scam rule changes. The re-score walk (pipeline/rescore.ts) then
 * reads the stored records again: a record is otherwise scored only when its
 * source changes it.
 *   2: employers' fraud notices, applicant fees, business fees (3 Nov 2026)
 *   3: a fraud or risk role's own words don't count as keywords (D39, 5 Nov 2026)
 */
export const SCAM_RULES_VERSION = 3;

/**
 * Words the keyword list holds that fraud and risk work names as its subject:
 * "investigate fraud and scams", "phishing simulations". In a job whose title
 * names such a role they aren't counted as keywords (D39, owner decision,
 * 5 Nov 2026: a U.S. Bancorp "Fraud Risk Analyst" was kept out of search for
 * "scam, fraud"). The rest of the list (send money, pay to join, advance fee,
 * investment required…) still counts there, and so does every scam rule.
 */
const FRAUD_SUBJECT_TERMS: ReadonlySet<string> = new Set(['fraud', 'scam', 'phishing']);

/** A title naming fraud, risk, financial-crime, security or audit work ("Fraud Risk Analyst"). */
const FRAUD_ROLE_TITLE =
  /\b(fraud|scams?|anti[-\s]?(fraud|money[-\s]?laundering|scam)|aml|kyc|cdd|financial[-\s]crimes?|fin[-\s]?crime|risk(?![-\s]?free)|compliance|trust\s*(and|&)\s*safety|investigat\w*|forensics?|cyber\w*|security|soc|threats?|phishing|sanctions|chargebacks?|disputes?|loss[-\s]prevention|vigilance|audit\w*)\b/i;

/** The flagged terms that count as scam keywords for this title. */
export function countedKeywordTerms(title: string, flaggedTerms: string[]): string[] {
  if (!FRAUD_ROLE_TITLE.test(title)) return flaggedTerms;
  return flaggedTerms.filter((term) => !FRAUD_SUBJECT_TERMS.has(term.toLowerCase()));
}

// Whole words, so "interview feedback" isn't an interview fee.
const FEE =
  /\b(registration\s+(fees?|charges?|amounts?)|security\s+(deposits?|amounts?|fees?)|refundable\s+(deposits?|amounts?|fees?)|training\s+(fees?|charges?)|kit\s+(charges?|fees?)|processing\s+(fees?|charges?)|joining\s+(fees?|amounts?|charges?)|interview\s+(fees?|charges?)|(pay|deposit)\s+(rs\.?|₹|inr)\s*\d+\s*(to|for)\s+(apply|registration|joining|confirm))\b/i;
const FEE_ALL = new RegExp(FEE.source, 'gi');
const UPI = /\b[a-z0-9._-]{2,}@(upi|ybl|okaxis|oksbi|okhdfcbank|okicici|paytm|ibl|axl|apl)\b/i;

// ── An employer's warnings to applicants ───────────────────────────────
// Large employers end their postings with a recruitment-fraud notice ("we
// never ask for money", "beware of fake offers"). It names fees, scams and
// bank details to refuse them, so the rules read the text without it: from
// where the warning starts to the end of its sentence, or to an "only" or a
// "but" that goes on to ask for something. What comes before it still
// counts, and a sentence that states a sum of money is never a warning.
const AMOUNT = /(₹|\brs\.?|\binr)\s*\d|\b\d[\d,]*\s*(\/-|rupees\b|rs\b|inr\b)/i;
const PROTECTS =
  /(\bnever|\bnot|n['’]t)\s+(ever\s+)?(ask|request|charge|require|seek|demand|solicit|collect|accept|send|pay|share|transfer)\w*\s+((you|your|candidates?|applicants?|anyone|any|for|to|a|an|the|of)\s+){0,3}(money|payments?|pay(ing)?|fees?|charges?|deposits?|funds?|bank|aadhaa?r|pan|otp|personal|details|information|anything|amounts?|costs?|cash)\b/i;
const FRAUD_WORD =
  /\b(fraud\w*|scam\w*|phishing|fake|bogus|impersonat\w*|beware|be\s+(aware|wary|careful|cautious|vigilant|suspicious))\b/gi;
const RECRUITING =
  /\b(recruit\w*|hiring|job\s*(seekers?|offers?|postings?|ads?|adverts?|listings?|opportunit\w*)|candidates?|applicants?|employment|interviews?|offer\s+letters?|on\s+behalf\s+of|posing|claiming)\b/i;
const RESUMES =
  /\b(only|but|however|just|except|apart\s+from|other\s+than|instead|though|although|yet)\b/i;
// What comes just before a word that denies it: "no registration fee", "without
// any deposit"; and "not a scam", "no fake recruitment", which are a promise
// about the posting itself, not a warning.
const NEGATED_BEFORE = /(\b(no|not|non|zero|never|without|free\s+of)|n['’]t)\s+(\w+\s+)?$/i;
// And just after it: "a registration fee is not required".
const NEGATED_AFTER =
  /^\s*(\w+\s+){0,3}(is|are|will\s+be|shall\s+be)\s+(not|never)\s+(required|needed|necessary|charged|collected|applicable|asked|payable)\b/i;

/**
 * Sentences and list items. A full stop before a digit ("Rs. 500") doesn't
 * end one, and zero-width characters count as spaces.
 */
export function sentencesOf(text: string): string[] {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"'“‘(])|\n+|\s*[•·▪●◦]\s*|;\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Where a sentence warns applicants against fraud, as [start, end), or null. */
export function warningSpan(sentence: string): [number, number] | null {
  if (AMOUNT.test(sentence)) return null;
  let start = sentence.search(PROTECTS);
  if (RECRUITING.test(sentence)) {
    for (const m of sentence.matchAll(FRAUD_WORD)) {
      const at = m.index ?? 0;
      if (NEGATED_BEFORE.test(sentence.slice(0, at))) continue;
      if (start < 0 || at < start) start = at;
      break;
    }
  }
  if (start < 0) return null;
  const resumes = sentence.slice(start).search(RESUMES);
  return [start, resumes > 0 ? start + resumes : sentence.length];
}

/** The text without the employer's warnings to applicants. */
export function withoutWarnings(text: string): string {
  return sentencesOf(text)
    .map((s) => {
      const span = warningSpan(s);
      return span ? `${s.slice(0, span[0])} ${s.slice(span[1])}`.trim() : s;
    })
    .filter(Boolean)
    .join('\n');
}

// A fee the employer's business earns from its customers ("fee income through
// higher processing fees", "recovery of processing fees and penal interest"),
// in a sentence that asks nothing of the applicant.
const BUSINESS =
  /\b(income|revenue|cross[-\s]?sell\w*|disburs\w*|loans?|borrowers?|customers?|clients?|portfolio|asset\s+book|recover(y|ies)|penal|interest|collect(s|ed|ion|ions)?|billing|invoic\w*|waivers?|product\s+offerings?|non[-\s]interest|tenants?|students?|patients?)\b/i;
const APPLICANT =
  /\b(you|your|candidates?|applicants?|job\s*seekers?|freshers?|selected|shortlisted|to\s+(apply|register|join|confirm|book)|offer\s+letters?)\b/i;

/**
 * A fee or deposit asked of the applicant (master §10.2), as its evidence:
 * not one a warning names, one written as "no registration fee" or "is not
 * required", or one the employer's business charges its customers.
 */
export function applicantFee(text: string): string | null {
  for (const sentence of sentencesOf(text)) {
    const span = warningSpan(sentence);
    const inWarning = (at: number) => span !== null && at >= span[0] && at < span[1];
    const business = BUSINESS.test(sentence) && !APPLICANT.test(sentence) && !AMOUNT.test(sentence);
    for (const m of sentence.matchAll(FEE_ALL)) {
      const at = m.index ?? 0;
      if (inWarning(at) || business) continue;
      if (NEGATED_BEFORE.test(sentence.slice(0, at))) continue;
      if (NEGATED_AFTER.test(sentence.slice(at + m[0].length))) continue;
      return m[0];
    }
    const upi = UPI.exec(sentence);
    if (upi && !inWarning(upi.index)) return upi[0];
  }
  return null;
}
const IDENTITY_UPFRONT =
  /\b(send|share|submit|provide)\b[^.]{0,60}\b(aadhaa?r|pan\s+card|bank\s+(account|details|passbook)|otp|atm\s+card|cancelled\s+cheque)\b[^.]{0,60}\b(before|to\s+(apply|register|confirm|book))/i;

/**
 * Identity or bank details asked of the applicant up front, as its evidence
 * (not one a warning names). The community feed's posts are checked with it
 * too (community/check.ts).
 */
export function identityUpfront(text: string): string | null {
  return withoutWarnings(text).match(IDENTITY_UPFRONT)?.[0] ?? null;
}

// "Earn ₹800 a day" alone is ordinary gig-work copy; from home or online it's the task scam.
const TASK_SCAM =
  /\b(earn\s+(rs\.?|₹|inr)?\s*\d[\d,]*\s*(per|\/|a)\s*(day|hour)[^.\n]{0,40}\b(from\s+home|at\s+home|online|on\s+your\s+phone)|like\s+(and|&)\s+subscribe|rate\s+(products|hotels|movies)|prepaid\s+tasks?|daily\s+payout|youtube\s+likes|google\s+review\s+tasks?|telegram\s+(group|channel|task))/i;
const CLERICAL =
  /\b(data\s+entry|typing\s+(job|work)|form\s+filling|sms\s+sending|copy[-\s]paste|captcha\s+(entry|typing))\b/i;
const MLM =
  /\b(network\s+marketing|chain\s+system|joining\s+amount|mlm|multi[-\s]level\s+marketing|binary\s+plan)\b/i;
// Banks sell through direct selling agents and teams, so "direct selling"
// counts only with a fee (master §10.2: "combined with a fee").
const DIRECT_SELLING = /\bdirect\s+selling\b/i;
const ABROAD =
  '(gulf|dubai|saudi|qatar|kuwait|oman|bahrain|uae|europe|canada|poland|malaysia|singapore|abroad|overseas)';
// Placement abroad: recruiting words near the place, or "Gulf jobs", "overseas vacancies".
const OVERSEAS = new RegExp(
  `\\b${ABROAD}\\b[^.]{0,80}\\b(placement|recruitment|visa|vacanc)|\\b${ABROAD}\\s+(based\\s+)?(jobs?|vacanc\\w*|openings?|placements?)\\b`,
  'i'
);
// Where a role based in India works ("across India and overseas"), not a placement abroad.
const ABROAD_SCOPE =
  /\b(india|domestic|national|pan[-\s]india|local)\s+(and|&|or|as\s+well\s+as|\/)\s+(overseas|abroad|international)\b/gi;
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

/**
 * A government notice whose link is on its source's allow-list of official
 * domains (free-routes §8); null: not a government source.
 */
export function officialNotice(
  source: { category: JobSourceCategory; config: unknown },
  applyHost: string
): boolean | null {
  if (source.category !== JobSourceCategory.GOVERNMENT) return null;
  const domains = ((source.config as { officialDomains?: unknown } | null)?.officialDomains ??
    []) as string[];
  const host = applyHost.toLowerCase();
  return domains.some((d) => host === d.toLowerCase() || host.endsWith('.' + d.toLowerCase()));
}

function textOf(job: NormalisedJob): string {
  return `${job.title}\n${job.descriptionText}\n${job.requirements ?? ''}`;
}

/**
 * Signs of a task or chain-selling scam in any text, as their evidence: for
 * the community feed's posts (community/check.ts), where they only warn staff.
 */
export function scamSigns(text: string): string[] {
  const plain = withoutWarnings(text);
  return [plain.match(TASK_SCAM)?.[0], plain.match(MLM)?.[0]].filter((hit): hit is string =>
    Boolean(hit)
  );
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
  // The rules read the posting without the employer's warnings to applicants.
  const plain = withoutWarnings(text);
  const hits: ScamRuleHit[] = [];
  const fee = applicantFee(text);
  // An official notice's application fee is a fact, not a scam (§8): flagged, never rejected.
  if (fee) {
    hits.push({
      rule: 'APPLICANT_PAYS',
      score: opts.official ? 0 : 100,
      hard: !opts.official,
      evidence: fee,
    });
  }
  const identity = plain.match(IDENTITY_UPFRONT);
  if (identity) {
    hits.push({ rule: 'IDENTITY_UPFRONT', score: 100, hard: true, evidence: identity[0] });
  }
  const govt = plain.match(GOVT_WORDS);
  if (govt && !opts.official && !GOVT_HOST.test(job.applyHost)) {
    hits.push({ rule: 'FAKE_SARKARI', score: 100, hard: true, evidence: govt[0] });
  }
  const task = plain.match(TASK_SCAM);
  if (task) hits.push({ rule: 'TASK_SCAM', score: 70, evidence: task[0] });
  const monthly = monthlyInr(job);
  const clerical = plain.match(CLERICAL);
  // Clerical work with high pay from a company with no website (master §10.2):
  // "data entry" alone is an ordinary skill.
  if (clerical && monthly !== null && monthly >= 40_000 && !job.companyDomain) {
    hits.push({ rule: 'WFH_CLERICAL', score: 50, evidence: clerical[0] });
  }
  const mlm = plain.match(MLM) ?? (fee ? plain.match(DIRECT_SELLING) : null);
  if (mlm) hits.push({ rule: 'MLM', score: fee ? 100 : 60, hard: Boolean(fee), evidence: mlm[0] });
  const overseas = plain.replace(ABROAD_SCOPE, ' ').match(OVERSEAS);
  if (overseas && !EMIGRATE_RA.test(text)) {
    hits.push({ rule: 'OVERSEAS_WITHOUT_RA', score: 60, evidence: overseas[0] });
  }
  if (
    job.flags.includes('PII_SCRUBBED') &&
    (MESSAGING_ONLY.test(plain) || PERSONAL_EMAIL.test(text))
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
  const noInterview = plain.match(NO_INTERVIEW);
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
    // Without the employer's warnings: a fraud notice is full of "fraud" and "send money".
    const screened = moderationService.screenContent(
      withoutWarnings(`${job.title}\n${job.descriptionText}`)
    );
    // Every term found stays on the record (the warehouse shows them); a fraud
    // or risk role's own words don't count toward the score (D39).
    keywordTerms = screened.flaggedTerms;
    const counted = countedKeywordTerms(job.title, keywordTerms);
    const severity = keywordSeverity(counted.length);
    if (severity === 'medium' || severity === 'high') {
      hits.push({
        rule: 'KEYWORDS',
        score: severity === 'high' ? 60 : 40,
        evidence: counted.join(', '),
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
    job.qualityScore < policy.seo.minQualityScoreForIndex ||
    job.scamScore >= 30
  ) {
    return JobSeoMode.NOINDEX;
  }
  // JobPosting markup must carry the job's description: a job whose employer
  // published none is indexed without it.
  const bare = !job.descriptionText.trim();
  return fee || bare ? JobSeoMode.INDEX_NO_MARKUP : mode;
}
