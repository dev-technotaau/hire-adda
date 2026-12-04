import { JobType, NoticePeriodPreference, SalaryType, SpecificDegree } from '@prisma/client';
import { findBenefitKeysInText } from '../../services/benefits-catalog';
import { PII_REPLACEMENT } from './pii';
import { parseSalaryText } from './salary';

/**
 * What a job's description says about who may apply
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md §5 (27 Nov 2026). Imported
 * jobs write their degrees, batch years, notice periods, walk-in drives and
 * pay in the description rather than in fields. This reads them out with
 * fixed patterns (no AI) from text the engine already has, so no request
 * leaves for it.
 *
 * Honest by design: only what is written plainly is read. A degree counts
 * where the line is about qualifications, a branch only next to a degree, a
 * year only beside "batch", "pass-outs" or "year of passing", a notice period
 * only when it's about joining, a walk-in only when the text says "walk-in
 * interview" or "walk-in drive", and pay only beside "salary", "CTC",
 * "stipend" and the like (or written in LPA). Anything unclear (two different
 * pay figures, a year "onwards", a degree on a course being sold) is left out.
 * Each value keeps the words it came from (`evidence`), so staff can check it.
 *
 * Since 28 Nov 2026 (docs/benefits-and-job-fields/PLAN.md, D7) it also reads
 * the labelled lines Indian job sites end a description with ("Role:",
 * "Industry Type:", "Department:", "Employment Type:", "Role Category:"),
 * and what the job offers, from a "Benefits", "Perks" or "What we offer" part
 * only (and the source's own benefits text), never the rest: an insurance
 * sales job says "insurance" everywhere.
 *
 * Pure: the persist step fills the job's empty fields with it (job-data.ts
 * `requirementFills`), and the walk in requirements-walk.ts reads stored jobs
 * again when REQUIREMENTS_RULES_VERSION moves.
 */

/**
 * Bump when these rules change: stored jobs are read again (requirements-walk.ts).
 * 2 (28 Nov 2026): labelled lines and benefits parts.
 */
export const REQUIREMENTS_RULES_VERSION = 2;

export type ReadingField =
  | 'degrees'
  | 'branches'
  | 'batches'
  | 'notice'
  | 'walkIn'
  | 'pay'
  | 'role'
  | 'industry'
  | 'department'
  | 'roleCategory'
  | 'employmentType'
  | 'benefits';

export interface ReadingEvidence {
  field: ReadingField;
  /** The words the value was read from (at most 160 characters) */
  text: string;
}

export interface WalkInReading {
  startDate: Date | null;
  endDate: Date | null;
  /** "10:00 AM to 4:00 PM" */
  time: string | null;
  venue: string | null;
}

/** What a description's labelled lines say ("Role: Back End Developer") */
export interface LabelledReading {
  role: string | null;
  industry: string | null;
  department: string | null;
  roleCategory: string | null;
  /** "Full Time, Permanent", as a job type */
  employmentType: JobType | null;
}

export interface RequirementsReading {
  /** In the enum's order */
  degrees: SpecificDegree[];
  /** Fields of study, as the suggestion list names them ("Computer Science") */
  branches: string[];
  /** Years of passing, ascending */
  batches: number[];
  /** Every notice period the job accepts, shortest first */
  notice: NoticePeriodPreference[];
  walkIn: WalkInReading | null;
  /** Rupees a year */
  pay: { min: number | null; max: number | null } | null;
  labelled: LabelledReading;
  /** Benefits catalogue keys (services/benefits-catalog.ts), from a benefits part only */
  benefits: string[];
  evidence: ReadingEvidence[];
}

export interface RequirementsInput {
  title: string;
  /** Plain text, lines kept */
  description: string;
  requirements?: string | null;
  /** The source's own benefits text, plain: read as a benefits part */
  benefits?: string | null;
  /** The posting date: a walk-in date written without a year is read against it */
  postedAt?: Date | null;
  now?: Date;
}

const NO_LABELS: LabelledReading = {
  role: null,
  industry: null,
  department: null,
  roleCategory: null,
  employmentType: null,
};

export const EMPTY_READING: RequirementsReading = {
  degrees: [],
  branches: [],
  batches: [],
  notice: [],
  walkIn: null,
  pay: null,
  labelled: NO_LABELS,
  benefits: [],
  evidence: [],
};

// ── Lines ─────────────────────────────────────────────────────────────

/** The text as lines: bullets, semicolons and " | " separate them too. */
function linesOf(text: string): string[] {
  return text
    .split(/\n|•|;|\s\|\s/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** Up to 160 characters of a line around a match. */
function excerpt(line: string, index = 0): string {
  if (line.length <= 160) return line;
  const start = Math.max(0, Math.min(index - 40, line.length - 160));
  const end = start + 160;
  return `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${end < line.length ? '…' : ''}`;
}

// ── Degrees ───────────────────────────────────────────────────────────

/**
 * A line is about qualifications when it says so, or sits under a heading
 * that does. Degrees named elsewhere (a company's alumni, a course on sale)
 * aren't requirements.
 */
const QUALIFICATION_WORDS =
  /\b(?:qualifications?|education(?:al)?|degrees?|graduat\w*|post[- ]?graduat\w*|eligib\w*|required|requirements?|must|should|preferred|preferably|candidates?|applicants?|pursuing|passed|pass[- ]?outs?|passing|completed|freshers?|bachelor(?:'|’)?s?|master(?:'|’)?s?|diploma|criteria|minimum|holders?|equivalent|background|qualified|looking\s+for)\b/i;

const QUALIFICATION_HEADING =
  /^(?:educational\s+|academic\s+|minimum\s+)?(?:qualifications?|education|eligibility(?:\s+criteria)?|requirements?|who\s+can\s+apply|desired\s+(?:candidate\s+)?profile|candidate(?:'|’)?s?\s+profile|what\s+we(?:'|’)?re\s+looking\s+for|what\s+you(?:'|’)?ll\s+need|what\s+you\s+need|must[- ]haves?|skills?\s+(?:required|and\s+qualifications?|&\s+qualifications?))\s*:?$/i;

/** A short line ending in a colon, or a known heading: a section changes. */
const ANY_HEADING =
  /^(?:[A-Za-z][A-Za-z &/'’()-]{1,50}:|(?:about\s+(?:us|the\s+(?:company|role|job))|job\s+description|roles?\s+(?:and|&)\s+responsibilities|responsibilities|key\s+responsibilities|benefits|perks(?:\s+and\s+benefits)?|what\s+we\s+offer|why\s+join\s+us|how\s+to\s+apply))$/i;

/** Degrees as a product: an admissions counsellor sells MBAs, they don't need one. */
const DEGREE_AS_PRODUCT =
  /\b(?:admissions?|counsel+(?:ing|ors?)|enrol+(?:ment|ments|ling|ing)?|sell(?:ing|s)?|universit(?:y|ies)\s+partners?|students?\s+(?:for|seeking|looking)|lead\s+generation)\b/i;

/** Right after a degree: "MBA programme", "B.Tech colleges": the degree is the subject. */
const DEGREE_FOLLOWED_BY_PRODUCT =
  /^\s*(?:programs?|programmes?|courses?|admissions?|colleges?|institutes?|universit|students?\s+(?:for|seeking))/i;

const DEGREE_PATTERNS: Array<[SpecificDegree, RegExp[]]> = [
  [
    SpecificDegree.BTECH_BE,
    [
      /\bB\.?\s?-?Tech\b/gi,
      /\bB\.\s?E\b\.?/g,
      /\bBE\b(?=\s*(?:\/|\(|-\s|in\s|,\s*B\.?\s?Tech))/g,
      /(?:\/|\bor)\s*BE\b/g,
      /\bbachelor(?:'|’)?s?\s+(?:of|in)\s+(?:engineering|technology)\b/gi,
      /\bengineering\s+(?:graduates?|degree)\b/gi,
    ],
  ],
  [
    SpecificDegree.BCA,
    [/\bBCA\b/g, /\bbachelor(?:'|’)?s?\s+(?:of|in)\s+computer\s+applications?\b/gi],
  ],
  [SpecificDegree.BSC, [/\bB\.?\s?S[cC]\b\.?/g, /\bbachelor(?:'|’)?s?\s+of\s+science\b/gi]],
  [SpecificDegree.BCOM, [/\bB\.?\s?Com\b\.?/gi, /\bbachelor(?:'|’)?s?\s+of\s+commerce\b/gi]],
  [SpecificDegree.BA, [/\bB\.A\b\.?/g, /\bbachelor(?:'|’)?s?\s+of\s+arts\b/gi]],
  [
    SpecificDegree.BBA,
    [/\bBBA\b/g, /\bB\.B\.A\b\.?/g, /\bbachelor(?:'|’)?s?\s+of\s+business\s+administration\b/gi],
  ],
  [SpecificDegree.MBBS, [/\bMBBS\b/gi]],
  [SpecificDegree.LLB, [/\bLL\.?\s?B\b\.?/g, /\bbachelor(?:'|’)?s?\s+of\s+laws?\b/gi]],
  [SpecificDegree.BARCH, [/\bB\.?\s?Arch\b\.?/gi]],
  [SpecificDegree.BDES, [/\bB\.\s?Des\b\.?/gi, /\bBDes\b/g]],
  [SpecificDegree.BPHARM, [/\bB\.?\s?Pharm(?:a|acy)?\b\.?/gi]],
  [
    SpecificDegree.DIPLOMA_ENGINEERING,
    [
      /\bdiploma\s+(?:in\s+)?(?:engineering|mechanical|electrical|civil|electronics|computer|automobile|instrumentation|chemical|production|mechatronics)\b/gi,
      /\b(?:mechanical|electrical|civil|electronics|computer|automobile|instrumentation|chemical|production)\s+(?:engineering\s+)?diploma\b/gi,
      /\bpolytechnic\s+diploma\b/gi,
      /\bdiploma\s+(?:holders?\s+)?\(\s*(?:mech|mechanical|electrical|civil|ece|eee|cse|electronics)\b/gi,
      /\bdiploma\s*\/\s*(?:B\.?\s?E|B\.?\s?Tech)\b/gi,
      /\b(?:B\.?\s?E|B\.?\s?Tech)\.?\s*\/\s*diploma\b/gi,
    ],
  ],
  [
    SpecificDegree.MCA,
    [/\bMCA\b/g, /\bmaster(?:'|’)?s?\s+(?:of|in)\s+computer\s+applications?\b/gi],
  ],
  [SpecificDegree.MSC, [/\bM\.?\s?S[cC]\b\.?/g, /\bmaster(?:'|’)?s?\s+of\s+science\b/gi]],
  [SpecificDegree.MCOM, [/\bM\.?\s?Com\b\.?/gi, /\bmaster(?:'|’)?s?\s+of\s+commerce\b/gi]],
  [SpecificDegree.MA, [/\bM\.A\b\.?/g, /\bmaster(?:'|’)?s?\s+of\s+arts\b/gi]],
  [
    SpecificDegree.MBA_PGDM,
    [
      /\bMBA\b/g,
      /\bPGDM\b/g,
      /\bPGDBM\b/g,
      /\bPGDBA\b/g,
      /\bmaster(?:'|’)?s?\s+(?:of|in)\s+business\s+administration\b/gi,
      /\bpost[- ]?graduate\s+diploma\s+in\s+(?:business\s+)?management\b/gi,
    ],
  ],
  [
    SpecificDegree.MTECH_ME,
    [
      /\bM\.?\s?-?Tech\b/gi,
      /\bM\.\s?E\b\.?(?!\s*(?:mail|-?commerce))/g,
      /\bmaster(?:'|’)?s?\s+(?:of|in)\s+(?:engineering|technology)\b/gi,
    ],
  ],
  [
    SpecificDegree.MS,
    [/\bM\.?S\.?\s+in\s+(?=[A-Z])/g, /\bMS\s*\(\s*(?:research|engineering|by\s+research)\b/gi],
  ],
  [SpecificDegree.LLM, [/\bLL\.\s?M\b\.?/g, /\bmaster(?:'|’)?s?\s+of\s+laws?\b/gi]],
  [
    SpecificDegree.MD,
    [
      /\bMD\s*\/\s*(?:MS|DNB)\b/g,
      /\b(?:MS|DNB)\s*\/\s*MD\b/g,
      /\bMD\s*\(\s*(?:medicine|paediatrics|pediatrics|radiology|anaesthesia|anesthesia|pathology|psychiatry|dermatology|general\s+medicine)\b/gi,
      /\bdoctor\s+of\s+medicine\b/gi,
    ],
  ],
  [
    SpecificDegree.CA,
    [
      /\bchartered\s+accountants?\b/gi,
      /\b(?:[Qq]ualified|[Ss]emi[- ]?[Qq]ualified)\s+CAs?\b/g,
      /\bCA\s+(?:[Ii]nter(?:mediate)?|[Ff]inal|[Ff]reshers?|[Qq]ualified|[Aa]rticleship)\b/g,
      /\bCA\s*\/\s*(?:CMA|ICWA|CS|MBA|CPA|ACCA)\b/g,
      /\b(?:CMA|ICWA|CS|MBA|CPA|ACCA)\s*\/\s*CA\b/g,
    ],
  ],
  [
    SpecificDegree.CS,
    [
      /\bcompany\s+secretar(?:y|ies)\b/gi,
      /\b[Qq]ualified\s+CS\b/g,
      /\bCS\s+(?:[Ee]xecutive|[Pp]rofessional|[Ff]inal|[Qq]ualified)\b/g,
      /\bCA\s*\/\s*CS\b/g,
      /\bCS\s*\/\s*CA\b/g,
    ],
  ],
  [
    SpecificDegree.ICWA,
    [
      /\bICWAI?\b/g,
      /\bcost\s+(?:and\s+management\s+)?accountants?\b/gi,
      /\bCMA\s+(?:[Ii]nter(?:mediate)?|[Ff]inal|[Qq]ualified)\b/g,
      /\b[Qq]ualified\s+CMA\b/g,
      /\bCA\s*\/\s*CMA\b/g,
    ],
  ],
  [SpecificDegree.PHD, [/\bPh\.?\s?D\b\.?/gi, /\bdoctorate\b/gi]],
  [
    SpecificDegree.ANY_GRADUATE,
    [
      /\bany\s+(?:graduate|graduation|bachelor(?:'|’)?s?(?:\s+degree)?|(?:UG\s+)?degree)\b/gi,
      /\bgraduat(?:e|es|ion)\s+(?:in|from|of)\s+any\s+(?:stream|discipline|field|specialization|specialisation|branch)\b/gi,
      /\ball\s+graduates\b/gi,
    ],
  ],
  [
    SpecificDegree.ANY_POSTGRADUATE,
    [
      /\bany\s+post[- ]?graduat(?:e|ion)\b/gi,
      /\bany\s+PG\b/g,
      /\bpost[- ]?graduat(?:e|es|ion)\s+in\s+any\s+(?:stream|discipline|field|specialization|specialisation)\b/gi,
    ],
  ],
];

/** "Qualification: Graduate" said alone means any graduate. */
const GRADUATE_ALONE =
  /^(?:educational\s+)?(?:qualifications?|education|eligibility)\s*[:\-–]\s*(?:a\s+)?graduat(?:e|es|ion)\s*\.?$/i;

/** The degrees that name a field of study after them ("B.Tech in…", "MBA (Finance)"). */
const BRANCH_LEADS: RegExp[] = [
  /\bB\.?\s?-?Tech\b/gi,
  /\bB\.\s?E\b\.?/g,
  /\bBE\b(?=\s*(?:\/|\(|-\s|in\s))/g,
  /\bM\.?\s?-?Tech\b/gi,
  /\bM\.\s?E\b\.?/g,
  /\bdiploma\b/gi,
  /\bB\.?\s?S[cC]\b\.?/g,
  /\bM\.?\s?S[cC]\b\.?/g,
  /\bMBA\b/g,
  /\bPGDM\b/g,
  /\bBBA\b/g,
  /\bB\.A\b\.?/g,
  /\bM\.A\b\.?/g,
  /\bPh\.?\s?D\b\.?/gi,
  /\bbachelor(?:'|’)?s?\b/gi,
  /\bmaster(?:'|’)?s?\b/gi,
  /\bdegree\b/gi,
  /\bgraduat(?:e|es|ion)\s+in\b/gi,
  /\bpost[- ]?graduat(?:e|ion)\s+in\b/gi,
  /\bengineering\s+graduates?\b/gi,
];

/** Where a degree's clause ends: what follows is about experience, not the subject. */
const CLAUSE_END =
  /\b(?:with|having|experience|who|which|that|from|along|plus|preferably\s+with|and\s+\d|minimum\s+\d|\d+\s*(?:\+\s*)?years?)\b|[.;](?=\s+[A-Z])|\.$/i;

const ANY_BRANCH =
  /\b(?:any|all)\s+(?:branch(?:es)?|streams?|specializations?|specialisations?|disciplines?)\b/i;

/** Fields of study, labelled as the suggestion list labels them (field_of_study). */
const BRANCHES: Array<[string, RegExp[]]> = [
  [
    'Computer Science',
    [
      /\bCSE\b/,
      /\bCS\b(?=\s*(?:\/|,|&|\)|and\b|or\b))/,
      /(?:\/|,|\(|&)\s*CS\b/,
      /\bcomputer\s+science\b/i,
      /\bcomputer\s+engineering\b/i,
    ],
  ],
  [
    'Information Technology',
    [
      /\bIT\b(?=\s*(?:\/|,|&|\)|and\b|or\b))(?!\s*\/\s*ITE[Ss])/,
      /(?:\/|,|\(|&)\s*IT\b(?!\s*\/\s*ITE[Ss])/,
      /\binformation\s+technology\b/i,
    ],
  ],
  ['Electronics & Communication', [/\bECE\b/, /\belectronics\s*(?:&|and)\s*communications?\b/i]],
  [
    'Electronics & Telecommunication',
    [/\bE\s?&\s?TC\b/, /\bENTC\b/, /\belectronics\s*(?:&|and)\s*tele-?communications?\b/i],
  ],
  ['Electrical & Electronics', [/\bEEE\b/, /\belectrical\s*(?:&|and)\s*electronics?\b/i]],
  [
    'Electronics & Instrumentation',
    [/\bEIE\b/, /\bE\s?&\s?I\b/, /\belectronics\s*(?:&|and)\s*instrumentation\b/i],
  ],
  ['Electrical Engineering', [/\belectrical\b(?!\s*(?:&|and)\s*electronic)/i]],
  [
    'Electronics Engineering',
    [
      /(?<!electrical\s*(?:&|and)\s*)\belectronics\b(?!\s*(?:&|and)\s*(?:communication|tele-?communication|instrumentation))/i,
    ],
  ],
  ['Mechanical Engineering', [/\bmech(?:anical)?\b/i]],
  ['Civil Engineering', [/\bcivil\b/i]],
  ['Chemical Engineering', [/\bchemical\b(?!\s+(?:industry|plants?|compan))/i]],
  ['Instrumentation Engineering', [/(?<!electronics\s*(?:&|and)\s*)\binstrumentation\b/i]],
  ['Aerospace Engineering', [/\baero(?:space|nautical)\b/i]],
  ['Automobile Engineering', [/\bautomobile\b/i, /\bautomotive\s+engineering\b/i]],
  ['Production Engineering', [/\bproduction\s+engineering\b/i, /(?:\/|,|&)\s*production\b/i]],
  ['Industrial Engineering', [/\bindustrial\s+engineering\b/i]],
  ['Metallurgical Engineering', [/\bmetallurg(?:y|ical)\b/i]],
  ['Mining Engineering', [/\bmining\b/i]],
  ['Textile Engineering', [/\btextiles?\b/i]],
  ['Mechatronics', [/\bmechatronics\b/i]],
  ['Biotechnology', [/\bbio-?tech(?:nology)?\b/i]],
  ['Biomedical Engineering', [/\bbio-?medical\b/i]],
  ['Data Science', [/\bdata\s+science\b/i]],
  ['Artificial Intelligence', [/\bAI\s*(?:&|\/|and)\s*ML\b/, /\bartificial\s+intelligence\b/i]],
  ['Software Engineering', [/\bsoftware\s+engineering\b/i]],
  ['Mathematics', [/\bmath(?:s|ematics)\b/i]],
  ['Statistics', [/\bstatistics\b/i]],
  ['Physics', [/\bphysics\b/i]],
  ['Chemistry', [/\bchemistry\b/i]],
  ['Commerce', [/(?<![-\w])(?<!of\s)commerce\b/i]],
  ['Economics', [/\beconomics\b/i]],
  ['Finance', [/\bfinance\b/i]],
  ['Marketing', [/\bmarketing\b/i]],
  ['Human Resource Management', [/\bHR\b/, /\bhuman\s+resources?\b/i]],
  ['Accounting', [/\baccount(?:ing|ancy)\b/i]],
  ['Nursing', [/\bnursing\b/i]],
  ['Agricultural Science', [/\bagricultur(?:e|al)\b/i]],
  ['Food Technology', [/\bfood\s+(?:technology|science)\b/i]],
  ['Psychology', [/\bpsychology\b/i]],
  ['Journalism & Mass Communication', [/\bjournalism\b/i, /\bmass\s+comm(?:unication)?\b/i]],
  ['Hospitality Management', [/\bhotel\s+management\b/i, /\bhospitality\b/i]],
  ['Fashion Design', [/\bfashion\s+design(?:ing)?\b/i]],
];

function readDegrees(
  qualifying: string[],
  evidence: ReadingEvidence[]
): { degrees: SpecificDegree[]; branches: string[] } {
  const degrees = new Set<SpecificDegree>();
  const branches = new Set<string>();
  let degreeEvidence = 0;
  let branchSaid = false;
  for (const line of qualifying) {
    if (DEGREE_AS_PRODUCT.test(line)) continue;
    for (const [degree, patterns] of DEGREE_PATTERNS) {
      for (const re of patterns) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        let hit = false;
        while ((m = re.exec(line))) {
          if (DEGREE_FOLLOWED_BY_PRODUCT.test(line.slice(m.index + m[0].length))) continue;
          hit = true;
          if (!degrees.has(degree)) {
            degrees.add(degree);
            const text = excerpt(line, m.index);
            if (
              degreeEvidence < 4 &&
              !evidence.some((e) => e.field === 'degrees' && e.text === text)
            ) {
              evidence.push({ field: 'degrees', text });
              degreeEvidence += 1;
            }
          }
          break;
        }
        if (hit) break;
      }
    }
    if (GRADUATE_ALONE.test(line) && !degrees.has(SpecificDegree.ANY_GRADUATE)) {
      degrees.add(SpecificDegree.ANY_GRADUATE);
      evidence.push({ field: 'degrees', text: excerpt(line) });
    }

    // Fields of study: only in the clause right after a degree.
    for (const lead of BRANCH_LEADS) {
      lead.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = lead.exec(line))) {
        const after = line.slice(m.index + m[0].length, m.index + m[0].length + 200);
        const end = after.search(CLAUSE_END);
        const clause = end >= 0 ? after.slice(0, end) : after;
        if (!clause.trim() || ANY_BRANCH.test(clause)) continue;
        for (const [label, patterns] of BRANCHES) {
          if (branches.has(label)) continue;
          if (patterns.some((re) => re.test(clause))) {
            branches.add(label);
            if (!branchSaid) {
              evidence.push({ field: 'branches', text: excerpt(line, m.index) });
              branchSaid = true;
            }
          }
        }
      }
    }
  }
  const order = Object.values(SpecificDegree);
  const labels = BRANCHES.map(([label]) => label);
  return {
    degrees: [...degrees].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    branches: [...branches].sort((a, b) => labels.indexOf(a) - labels.indexOf(b)),
  };
}

/** The lines a degree may be read from: the title, qualification lines, lines under such a heading. */
function qualifyingLines(title: string, lines: string[]): string[] {
  const out: string[] = [title];
  let inSection = false;
  for (const line of lines) {
    if (line.length <= 60 && QUALIFICATION_HEADING.test(line)) {
      inSection = true;
      continue;
    }
    if (line.length <= 60 && ANY_HEADING.test(line)) {
      // "Qualification: B.Tech" is a heading with its value on the line.
      if (QUALIFICATION_WORDS.test(line)) out.push(line);
      inSection = false;
      continue;
    }
    if (inSection || QUALIFICATION_WORDS.test(line)) out.push(line);
  }
  return out;
}

// ── Batches ───────────────────────────────────────────────────────────

const BATCH_WORDS =
  /\b(?:batch(?:es)?|pass(?:ed)?[- ]?outs?|passouts?|passing\s+out|year\s+of\s+passing|YOP|class\s+of)\b/gi;
const GRADUATING =
  /\bgraduat(?:ing|ed|es)\s+(?:in\s+|of\s+)?((?:19|20)\d{2})\b|\b((?:19|20)\d{2})\s+graduates\b/gi;
/** A year that isn't a plain list: "2023 onwards", "before 2020". */
const NOT_A_LIST =
  /\b(?:onwards|before|after|prior\s+to|or\s+(?:earlier|later|above|below)|till|until|since|established|founded|incorporated)\b/i;
const YEAR_GROUP = /((?:19|20)\d{2})(?:\s*(?:,|\/|&|and|or|-|–|to)\s*(?:(?:19|20)\d{2}))*/g;

function yearsIn(group: string): number[] {
  const out: number[] = [];
  const range = group.match(/^((?:19|20)\d{2})\s*(?:-|–|to)\s*((?:19|20)\d{2})$/);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (b >= a && b - a <= 6) for (let y = a; y <= b; y++) out.push(y);
    return out;
  }
  for (const y of group.match(/(?:19|20)\d{2}/g) ?? []) out.push(Number(y));
  return out;
}

function readBatches(lines: string[], now: Date, evidence: ReadingEvidence[]): number[] {
  const year = now.getUTCFullYear();
  const valid = (y: number) => y >= year - 8 && y <= year + 3;
  const found = new Set<number>();
  for (const line of lines) {
    if (!/(?:19|20)\d{2}/.test(line)) continue;
    let said = false;
    BATCH_WORDS.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BATCH_WORDS.exec(line))) {
      // The words around it, within its sentence ("founded in 2020. Hiring 2025 batch")
      let left = line.slice(Math.max(0, m.index - 30), m.index);
      let right = line.slice(m.index, Math.min(line.length, m.index + m[0].length + 40));
      const leftStop = left.lastIndexOf('. ');
      if (leftStop >= 0) left = left.slice(leftStop + 2);
      const rightStop = right.indexOf('. ');
      if (rightStop >= 0) right = right.slice(0, rightStop);
      const window = left + right;
      if (NOT_A_LIST.test(window)) continue;
      YEAR_GROUP.lastIndex = 0;
      let g: RegExpExecArray | null;
      while ((g = YEAR_GROUP.exec(window))) {
        const years = yearsIn(g[0].trim()).filter(valid);
        if (years.length === 0) continue;
        years.forEach((y) => found.add(y));
        if (!said) {
          evidence.push({ field: 'batches', text: excerpt(line, m.index) });
          said = true;
        }
      }
    }
    GRADUATING.lastIndex = 0;
    while ((m = GRADUATING.exec(line))) {
      const y = Number(m[1] ?? m[2]);
      const window = line.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20);
      if (!valid(y) || NOT_A_LIST.test(window)) continue;
      found.add(y);
      if (!said) {
        evidence.push({ field: 'batches', text: excerpt(line, m.index) });
        said = true;
      }
    }
  }
  return [...found].sort((a, b) => a - b);
}

// ── Notice periods ────────────────────────────────────────────────────

/** The notice periods a job accepts, up to the longest it names. */
export function noticeUpTo(days: number): NoticePeriodPreference[] {
  const out: NoticePeriodPreference[] = [NoticePeriodPreference.IMMEDIATE];
  if (days >= 15) out.push(NoticePeriodPreference.FIFTEEN_DAYS);
  if (days >= 30) out.push(NoticePeriodPreference.ONE_MONTH);
  if (days >= 60) out.push(NoticePeriodPreference.TWO_MONTHS);
  if (days >= 90) out.push(NoticePeriodPreference.THREE_MONTHS);
  return out;
}

const IMMEDIATE_JOINING =
  /\b(?:immediate\s+joiners?|immediate(?:ly)?\s+(?:joining|join|available)|join(?:\s+us)?\s+immediately|can\s+join\s+immediately|notice\s+period\s*[:\-–]?\s*immediate)\b/i;
/** "notice period up to 30 days", "can join within 15 days", "0-30 days notice" */
const NOTICE_AMOUNT =
  /\b(?:notice(?:\s+period)?|join(?:ing)?|joiners?)\b[^.\n]{0,40}?(?:(\d{1,3})\s*(?:-|–|to)\s*)?(\d{1,3})\s*(days?|months?)\b/i;
const AMOUNT_NOTICE =
  /\b(?:(\d{1,3})\s*(?:-|–|to)\s*)?(\d{1,3})\s*(days?|months?)(?:'|’)?\s*(?:of\s+)?(?:notice|joiners?|joining)\b/i;
/** Words that make a phrase about joining (a candidate's notice), not about leaving. */
const JOINING_WORDS =
  /\b(?:joiners?|joining|join|serving|available|up\s*to|upto|max(?:imum)?|less\s+than|within|not\s+more\s+than|or\s+less|immediate)\b/i;
/** A notice period that is the job's own terms of leaving. */
const EXIT_TERMS =
  /\b(?:after\s+confirmation|during\s+probation|probation|company\s+policy|as\s+per\s+policy|resign\w*|buy[- ]?out|bond|serve\s+a\s+notice|termination)\b/i;
/** Days that aren't a notice period: a joining bonus, leave, training. */
const NOT_NOTICE = /\b(?:bonus|salary|leaves?|training|holidays?|week\s*offs?|probation)\b/i;
const NEGOTIABLE_NOTICE = /\bnotice\s+period\s*[:\-–]?\s*(?:negotiable|flexible)\b/i;

function readNotice(lines: string[], evidence: ReadingEvidence[]): NoticePeriodPreference[] {
  let longest: number | null = null;
  let negotiable = false;
  for (const line of lines) {
    if (!/\bnotice\b|\bjoin/i.test(line)) continue;
    if (EXIT_TERMS.test(line)) continue;
    const before: number | null = longest;
    if (IMMEDIATE_JOINING.test(line)) longest = Math.max(longest ?? 0, 0);
    const led = line.match(NOTICE_AMOUNT);
    const trailing = line.match(AMOUNT_NOTICE);
    const m = led ?? trailing;
    if (m && !NOT_NOTICE.test(m[0])) {
      const n = Number(m[2]);
      const days = /month/i.test(m[3]) ? n * 30 : n;
      const plainKeyValue = /^notice(?:\s+period)?\s*[:\-–]/i.test(line) && line.length <= 70;
      const plain = !led || JOINING_WORDS.test(m[0]) || plainKeyValue || Boolean(m[1]);
      if (days > 0 && days <= 180 && plain) longest = Math.max(longest ?? 0, days);
    }
    if (NEGOTIABLE_NOTICE.test(line)) negotiable = true;
    const noted = evidence.filter((e) => e.field === 'notice').length;
    if (
      (longest !== before || negotiable) &&
      noted < 2 &&
      !evidence.some((e) => e.text === excerpt(line))
    ) {
      evidence.push({ field: 'notice', text: excerpt(line) });
    }
  }
  const out = longest !== null ? noticeUpTo(longest) : [];
  if (negotiable) out.push(NoticePeriodPreference.NEGOTIABLE);
  return out;
}

// ── Walk-in drives ────────────────────────────────────────────────────

const WALK_IN =
  /\bwalk[- ]?ins?\s+(?:interviews?|drives?|recruitment|hiring|on\b|date|venue|timings?)/i;
/** A title that starts with "Walk-in" names a drive ("Walk-in for Freshers", "Walk In - Support"). */
const WALK_IN_TITLE = /^walk[- ]?ins?\b|\bwalk[- ]?ins?\s*(?:[-:|]|$)/i;
const NO_WALK_IN =
  /\bno\s+walk[- ]?ins?\b|\bwalk[- ]?ins?\s+(?:are\s+)?not\s+(?:allowed|entertained|accepted)\b/i;

const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};
/** "3rd Dec 2026", "1st to 5th December", "05-Dec-2026" */
const DAY_MONTH = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|till|until|&|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?[\\s\\-/.,]*(?:of\\s+)?${MONTH}\\b\\.?[\\s,\\-/.']*(\\d{4})?`,
  'gi'
);
/** "December 3, 2026", "Dec 3rd to 5th" */
const MONTH_DAY = new RegExp(
  `\\b${MONTH}\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to|till|&|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s*(\\d{4}))?`,
  'gi'
);
/** "05/12/2026" (day first, as written in India) */
const NUMERIC_DATE = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g;
const DATE_LINE = /\b(?:walk[- ]?ins?|walkin|interview|drive|dates?|when|schedule|day)\b/i;
const NOT_DRIVE_DATE =
  /\b(?:last\s+date|apply\s+(?:by|before)|deadline|posted|closing|dob|date\s+of\s+birth|born|joining\s+date|start\s+date|date\s+of\s+joining)\b/i;
const TIME_RANGE =
  /\b(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm|a\.m\.?|p\.m\.?)?\s*(?:-|–|to|till|until)\s*(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm|a\.m\.?|p\.m\.?)(?![a-z])/i;
const TIME_LINE = /\b(?:time|timings?|between|from|walk[- ]?ins?|walkin|reporting)\b/i;
const VENUE_LINE =
  /\b(?:interview\s+|walk[- ]?in\s+|drive\s+)?venue(?:\s+details)?\s*[:\-–]\s*(.*)$/i;
const ADDRESS_LINE =
  /\b(?:address|interview\s+location|walk[- ]?in\s+location|location\s+of\s+(?:the\s+)?(?:walk[- ]?in|interview))\s*[:\-–]\s*(.*)$/i;

interface FoundDate {
  day: number;
  month: number;
  year: number | null;
  endDay: number | null;
  index: number;
  length: number;
}

function monthIndex(word: string): number {
  // "may" in lower case is the verb ("candidates may apply"), not the month.
  if (word === 'may') return -1;
  return MONTHS[word.slice(0, 3).toLowerCase()] ?? -1;
}

function datesIn(line: string): FoundDate[] {
  const out: FoundDate[] = [];
  const add = (d: FoundDate) => {
    if (d.day < 1 || d.day > 31 || d.month < 0 || d.month > 11) return;
    if (out.some((o) => Math.abs(o.index - d.index) < 3)) return;
    out.push(d);
  };
  for (const re of [DAY_MONTH, MONTH_DAY, NUMERIC_DATE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      if (re === DAY_MONTH) {
        add({
          day: Number(m[1]),
          endDay: m[2] ? Number(m[2]) : null,
          month: monthIndex(m[3]),
          year: m[4] ? Number(m[4]) : null,
          index: m.index,
          length: m[0].length,
        });
      } else if (re === MONTH_DAY) {
        add({
          day: Number(m[2]),
          endDay: m[3] ? Number(m[3]) : null,
          month: monthIndex(m[1]),
          year: m[4] ? Number(m[4]) : null,
          index: m.index,
          length: m[0].length,
        });
      } else {
        const y = Number(m[3]);
        add({
          day: Number(m[1]),
          endDay: null,
          month: Number(m[2]) - 1,
          year: m[3].length === 2 ? 2000 + y : y,
          index: m.index,
          length: m[0].length,
        });
      }
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

const DAY_MS = 86_400_000;

/** A date as UTC midnight; a missing year is the one that puts it nearest after `base`. */
function resolveDate(day: number, month: number, year: number | null, base: Date): Date | null {
  const make = (y: number) => {
    const d = new Date(Date.UTC(y, month, day));
    return d.getUTCMonth() === month ? d : null;
  };
  if (year !== null) return make(year);
  const same = make(base.getUTCFullYear());
  if (!same) return null;
  if (same.getTime() < base.getTime() - 14 * DAY_MS) return make(base.getUTCFullYear() + 1);
  return same;
}

function ampm(word: string | undefined): string {
  return word ? (word.toLowerCase().startsWith('a') ? 'AM' : 'PM') : '';
}

function cleanVenue(text: string): string | null {
  const v = text
    .split(PII_REPLACEMENT)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;\-–|]+|[\s,:;\-–|]+$/g, '')
    .slice(0, 300)
    .trim();
  return v.length >= 8 && /[a-z]/i.test(v) ? v : null;
}

function readWalkIn(
  title: string,
  lines: string[],
  base: Date,
  evidence: ReadingEvidence[]
): WalkInReading | null {
  const all = [title, ...lines];
  const said =
    (WALK_IN_TITLE.test(title) && !NO_WALK_IN.test(title) ? title : null) ??
    all.find((l) => WALK_IN.test(l) && !NO_WALK_IN.test(l));
  if (!said) return null;
  evidence.push({ field: 'walkIn', text: excerpt(said, Math.max(0, said.search(/walk/i))) });

  let startDate: Date | null = null;
  let endDate: Date | null = null;
  for (const line of all) {
    if (!DATE_LINE.test(line) || NOT_DRIVE_DATE.test(line)) continue;
    const dates = datesIn(line);
    if (dates.length === 0) continue;
    const first = dates[0];
    // A second date joined by "to", "till" or a dash ends the drive.
    const second = dates.find(
      (d) =>
        d !== first &&
        /^\s*(?:-|–|to|till|until|&|and)\s*$/i.test(line.slice(first.index + first.length, d.index))
    );
    const endYear = second?.year ?? null;
    const startYear =
      first.year ??
      (endYear !== null && second && first.month > second.month ? endYear - 1 : endYear);
    const start = resolveDate(first.day, first.month, startYear, base);
    if (!start) continue;
    let end: Date | null = null;
    if (second) {
      end = resolveDate(second.day, second.month, second.year ?? start.getUTCFullYear(), start);
    } else if (first.endDay) {
      end = resolveDate(first.endDay, first.month, start.getUTCFullYear(), start);
    }
    if (
      start.getTime() < base.getTime() - 30 * DAY_MS ||
      start.getTime() > base.getTime() + 180 * DAY_MS
    ) {
      continue;
    }
    if (end && (end.getTime() < start.getTime() || end.getTime() - start.getTime() > 60 * DAY_MS)) {
      end = null;
    }
    startDate = start;
    endDate = end;
    evidence.push({ field: 'walkIn', text: excerpt(line, first.index) });
    break;
  }

  let time: string | null = null;
  for (const line of all) {
    if (!TIME_LINE.test(line)) continue;
    const m = line.match(TIME_RANGE);
    if (!m) continue;
    const from = `${m[1].replace('.', ':')}${m[2] ? ` ${ampm(m[2])}` : ''}`;
    time = `${from} to ${m[3].replace('.', ':')} ${ampm(m[4])}`;
    evidence.push({ field: 'walkIn', text: excerpt(line, m.index ?? 0) });
    break;
  }

  let venue: string | null = null;
  for (const re of [VENUE_LINE, ADDRESS_LINE]) {
    for (let i = 0; i < lines.length && !venue; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      const rest = m[1].trim() ? m[1] : (lines[i + 1] ?? '');
      venue = cleanVenue(rest);
      if (venue) evidence.push({ field: 'walkIn', text: excerpt(lines[i]) });
    }
    if (venue) break;
  }

  return { startDate, endDate, time, venue };
}

// ── Pay ───────────────────────────────────────────────────────────────

const PAY_LEAD =
  /\b(?:salary|ctc|package|stipend|compensation|remuneration|in[- ]?hand|take[- ]?home|emoluments?)\b/gi;
/** Not the job's pay: a government pay band, incentives, a fee, a company's money. */
const NOT_PAY =
  /\b(?:pay\s*(?:scale|level|matrix|band)|grade\s+pay|incentives?|bonus(?:es)?|allowances?|reimburse\w*|fees?|deposit|insurance|loans?|revenue|turnover|funding|budget|valuation|per\s+(?:day|week|hour)|daily|weekly|hourly)\b/i;
const NOT_PAY_BEFORE =
  /\b(?:relocation|joining|medical|insurance|benefits?|welcome|severance|referral)\s*$/i;
const LPA_PHRASE =
  /(?:(?:up\s*to|upto|max(?:imum)?|min(?:imum)?|from|starting(?:\s+at)?)\s*)?(?:₹|rs\.?|inr)?\s*\d[\d,.]*\s*(?:(?:-|–|to)\s*(?:₹|rs\.?|inr)?\s*\d[\d,.]*\s*)?(?:lpa|lakhs?\s+per\s+annum|lacs?\s+per\s+annum)\b/gi;

/** A pay phrase made yearly, in rupees; null when it isn't one. */
function yearlyPay(phrase: string): { min: number | null; max: number | null } | null {
  const { salary } = parseSalaryText(phrase);
  if (!salary || salary.currency !== 'INR') return null;
  const factor =
    salary.type === SalaryType.ANNUAL ? 1 : salary.type === SalaryType.MONTHLY ? 12 : null;
  if (factor === null) return null;
  const min = salary.min !== null ? salary.min * factor : null;
  const max = salary.max !== null ? salary.max * factor : null;
  const ok = (v: number | null) => v === null || (v >= 36_000 && v <= 15_000_000);
  if (!ok(min) || !ok(max)) return null;
  if (min !== null && max !== null && (min > max || max > min * 5)) return null;
  return { min, max };
}

/** The phrase from a pay word to its figure: cut before what isn't pay and after the sentence. */
function payPhrase(line: string, from: number): string {
  let phrase = line.slice(from, from + 90);
  const not = phrase.search(NOT_PAY);
  if (not > 0) phrase = phrase.slice(0, not);
  const digit = phrase.search(/\d/);
  if (digit < 0) return '';
  const stop = phrase.slice(digit).search(/[;|]|\.\s/);
  return stop >= 0 ? phrase.slice(0, digit + stop) : phrase;
}

function readPay(
  lines: string[],
  evidence: ReadingEvidence[]
): { min: number | null; max: number | null } | null {
  const found: Array<{ pay: { min: number | null; max: number | null }; text: string }> = [];
  for (const line of lines) {
    if (!/\d/.test(line)) continue;
    PAY_LEAD.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PAY_LEAD.exec(line))) {
      if (NOT_PAY_BEFORE.test(line.slice(Math.max(0, m.index - 20), m.index))) continue;
      const phrase = payPhrase(line, m.index);
      if (!phrase) continue;
      const pay = yearlyPay(phrase);
      if (pay) found.push({ pay, text: excerpt(line, m.index) });
    }
    // Every figure in LPA too: "3.6 LPA for freshers and 6 LPA for experienced" disagrees.
    LPA_PHRASE.lastIndex = 0;
    while ((m = LPA_PHRASE.exec(line))) {
      const before = line.slice(Math.max(0, m.index - 30), m.index);
      if (NOT_PAY.test(before)) continue;
      const pay = yearlyPay(m[0]);
      if (pay) found.push({ pay, text: excerpt(line, m.index) });
    }
  }
  if (found.length === 0) return null;
  const key = (p: { min: number | null; max: number | null }) => `${p.min}|${p.max}`;
  const distinct = new Set(found.map((f) => key(f.pay)));
  // Two different figures (a fresher's and an experienced hire's, monthly
  // and yearly that disagree): not plain, so neither is taken.
  if (distinct.size > 1) return null;
  evidence.push({ field: 'pay', text: found[0].text });
  return found[0].pay;
}

// ── Labelled lines (D7, 28 Nov 2026) ──────────────────────────────────

/**
 * "Role: …", "Industry Type: …", "Department: …", "Employment Type: …" and
 * "Role Category: …" at the start of a line, as Indian job sites end a
 * description; several on one line when the line breaks were lost.
 */
const LABEL =
  /(?:^|\s)(role\s+category|role|industry\s+type|industry|department|employment\s+type|job\s+type)\s*:\s*/gi;
/** A line that starts with one of the labels */
const LABEL_START =
  /^(?:role\s+category|role|industry\s+type|industry|department|employment\s+type|job\s+type)\s*:/i;
const LABEL_FIELD: Record<string, keyof LabelledReading> = {
  'role category': 'roleCategory',
  role: 'role',
  'industry type': 'industry',
  industry: 'industry',
  department: 'department',
  'employment type': 'employmentType',
  'job type': 'employmentType',
};
const NOT_A_VALUE = /^(?:n\/?a|nil|none|-+|not\s+(?:disclosed|mentioned|specified)|others?)$/i;

/** A label's value: a short name, not a sentence, nothing hidden in it */
function labelValue(raw: string): string | null {
  const value = raw.replace(/[\s.,;:|–-]+$/, '').trim();
  if (!value || value.length > 100 || NOT_A_VALUE.test(value)) return null;
  if (value.split(/\s+/).length > 12 || value.includes(PII_REPLACEMENT)) return null;
  return value;
}

/** "Full Time, Permanent" → FULL_TIME; "Full Time, Temporary/Contractual" → CONTRACT */
function employmentTypeOf(value: string): JobType | null {
  const v = value.toLowerCase();
  if (/\bintern(?:ship)?s?\b/.test(v)) return JobType.INTERNSHIP;
  if (/\bfreelanc\w*/.test(v)) return JobType.FREELANCE;
  if (/\bpart[\s-]?time\b/.test(v)) return JobType.PART_TIME;
  if (/\b(?:contract\w*|temporary)\b/.test(v)) return JobType.CONTRACT;
  if (/\b(?:full[\s-]?time|permanent|regular)\b/.test(v)) return JobType.FULL_TIME;
  return null;
}

function readLabelled(lines: string[], evidence: ReadingEvidence[]): LabelledReading {
  const out: LabelledReading = { ...NO_LABELS };
  for (const line of lines) {
    if (line.length > 400) continue;
    const found = [...line.matchAll(LABEL)];
    // A label starts the line: "The role: …" mid-sentence is no label
    if (found.length === 0 || (found[0].index ?? 0) > 0) continue;
    for (let i = 0; i < found.length; i += 1) {
      const m = found[i];
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < found.length ? (found[i + 1].index ?? line.length) : line.length;
      const field = LABEL_FIELD[m[1].toLowerCase().replace(/\s+/g, ' ')];
      if (!field || out[field] !== null) continue;
      const value = labelValue(line.slice(start, end));
      if (!value) continue;
      if (field === 'employmentType') {
        const type = employmentTypeOf(value);
        if (!type) continue;
        out.employmentType = type;
      } else {
        out[field] = value;
      }
      evidence.push({ field, text: excerpt(line, m.index ?? 0) });
    }
  }
  return out;
}

// ── What the job offers (D7) ──────────────────────────────────────────

/**
 * A benefits part's heading: the line alone ("Benefits", "Perks & Benefits:",
 * "What we offer") or with its list after a colon ("Benefits: PF, ESI, cab").
 * Never "Benefits administration: …" (an HR job's duties).
 */
const BENEFITS_HEADING =
  /^(?:(?:employee\s+)?benefits?|perks|perks\s*(?:and|&)\s*benefits|benefits\s*(?:and|&)\s*perks|what\s+we\s+offer|what\s+(?:we|you)(?:'|’)?ll\s+(?:offer|get)|what\s+you\s+get|we\s+offer)\s*(?:[:\-–]\s*(.*))?$/i;
/** How far a benefits part runs without a heading ending it */
const SECTION_LINES = 20;

function readBenefits(
  lines: string[],
  sourceBenefits: string | null | undefined,
  evidence: ReadingEvidence[]
): string[] {
  const parts: string[] = [];
  if (sourceBenefits?.trim()) parts.push(sourceBenefits);
  for (let i = 0; i < lines.length; i += 1) {
    const heading = BENEFITS_HEADING.exec(lines[i]);
    if (!heading) continue;
    const section: string[] = heading[1]?.trim() ? [heading[1].trim()] : [];
    for (let j = i + 1; j < lines.length && j <= i + SECTION_LINES; j += 1) {
      // Another heading or a labelled line ends it
      const line = lines[j];
      if (ANY_HEADING.test(line) || BENEFITS_HEADING.test(line)) break;
      if (QUALIFICATION_HEADING.test(line) || LABEL_START.test(line)) break;
      section.push(line);
    }
    if (section.length) parts.push(section.join('\n'));
  }
  const keys: string[] = [];
  for (const part of parts) {
    const found = findBenefitKeysInText(part);
    if (found.length && !keys.length) {
      evidence.push({ field: 'benefits', text: excerpt(part.replace(/\s+/g, ' ').trim()) });
    }
    for (const key of found) if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

// ── The reading ───────────────────────────────────────────────────────

export function readRequirements(input: RequirementsInput): RequirementsReading {
  const now = input.now ?? new Date();
  const title = (input.title ?? '').replace(/\s+/g, ' ').trim();
  const lines = linesOf([input.description ?? '', input.requirements ?? ''].join('\n'));
  if (!title && lines.length === 0 && !input.benefits?.trim()) {
    return { ...EMPTY_READING, evidence: [] };
  }
  const evidence: ReadingEvidence[] = [];

  const { degrees, branches } = readDegrees(qualifyingLines(title, lines), evidence);
  const batches = readBatches([title, ...lines], now, evidence);
  const notice = readNotice(lines, evidence);
  const walkIn = readWalkIn(title, lines, input.postedAt ?? now, evidence);
  const pay = readPay(lines, evidence);
  const labelled = readLabelled(lines, evidence);
  const benefits = readBenefits(lines, input.benefits, evidence);

  return { degrees, branches, batches, notice, walkIn, pay, labelled, benefits, evidence };
}

/** Whether a reading found anything. */
export function readingIsEmpty(r: RequirementsReading): boolean {
  return (
    r.degrees.length === 0 &&
    r.branches.length === 0 &&
    r.batches.length === 0 &&
    r.notice.length === 0 &&
    !r.walkIn &&
    !r.pay &&
    Object.values(r.labelled ?? NO_LABELS).every((v) => v === null) &&
    (r.benefits ?? []).length === 0
  );
}

// ── A candidate's own degree and field, in the jobs' terms (H3) ─────────

/** Degrees a candidate's own degree field names, written alone ("BE", "MS") included. */
const DEGREE_ALONE: Record<string, SpecificDegree> = {
  be: SpecificDegree.BTECH_BE,
  btech: SpecificDegree.BTECH_BE,
  me: SpecificDegree.MTECH_ME,
  mtech: SpecificDegree.MTECH_ME,
  ms: SpecificDegree.MS,
  md: SpecificDegree.MD,
  ca: SpecificDegree.CA,
  cs: SpecificDegree.CS,
  ba: SpecificDegree.BA,
  ma: SpecificDegree.MA,
  llm: SpecificDegree.LLM,
  bsc: SpecificDegree.BSC,
  msc: SpecificDegree.MSC,
  bcom: SpecificDegree.BCOM,
  mcom: SpecificDegree.MCOM,
};

/**
 * The degrees a candidate's own degree names ("B.Tech", "Bachelor of
 * Technology", "BE"): the same patterns jobs are read with, without the
 * qualification-line rule (the field is a degree by definition).
 */
export function degreesIn(text: string | null | undefined): SpecificDegree[] {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const alone = DEGREE_ALONE[t.toLowerCase().replace(/[.\s-]/g, '')];
  if (alone) return [alone];
  const out = new Set<SpecificDegree>();
  for (const [degree, patterns] of DEGREE_PATTERNS) {
    if (degree === SpecificDegree.ANY_GRADUATE || degree === SpecificDegree.ANY_POSTGRADUATE) {
      continue;
    }
    for (const re of patterns) {
      re.lastIndex = 0;
      if (re.test(t)) {
        out.add(degree);
        break;
      }
    }
  }
  const order = Object.values(SpecificDegree);
  return [...out].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** The fields of study a candidate's field names ("CSE", "Computer Science and Engineering"). */
export function branchesIn(text: string | null | undefined): string[] {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  // Written alone, an acronym is the field ("IT", "CS", "EE"): the job-side
  // patterns want a list around them.
  const alone: Record<string, string> = {
    cs: 'Computer Science',
    cse: 'Computer Science',
    it: 'Information Technology',
    ece: 'Electronics & Communication',
    eee: 'Electrical & Electronics',
    ee: 'Electrical Engineering',
    eie: 'Electronics & Instrumentation',
    entc: 'Electronics & Telecommunication',
    mech: 'Mechanical Engineering',
    hr: 'Human Resource Management',
  };
  const key = t.toLowerCase().replace(/[.\s&-]/g, '');
  if (alone[key]) return [alone[key]];
  return BRANCHES.filter(([, patterns]) => patterns.some((re) => re.test(t))).map(
    ([label]) => label
  );
}
