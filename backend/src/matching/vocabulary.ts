/**
 * The words the match engine reads job titles, roles and skills with
 * (19 Nov 2026). Pure data and small helpers: no database, no network.
 *
 * Role phrases fold the ways Indian job posts and profiles name one job into
 * one word ("Talent Acquisition", "Recruiter" → recruitment), so a title and
 * a desired role compare by meaning. Role families group those words into the
 * kinds of work a person moves within (an HR executive fits HR generalist
 * roles, not software ones). Related skills give partial credit between
 * skills that stand in for each other (React for Next.js, MySQL for SQL).
 *
 * Extend conservatively: two roles or skills merged by mistake make the
 * engine call unrelated jobs a match.
 */
import { SKILL_ALIASES } from '../data/skill-aliases';

/** Lower case, accents dropped, punctuation other than + # . turned to spaces. */
export function fold(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words that say nothing about the work. */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'the',
  'of',
  'for',
  'in',
  'at',
  'to',
  'with',
  'on',
  'by',
  'or',
  'from',
  'as',
  'job',
  'jobs',
  'vacancy',
  'vacancies',
  'opening',
  'openings',
  'hiring',
  'urgent',
  'urgently',
  'required',
  'requirement',
  'wanted',
  'needed',
  'position',
  'post',
  'opportunity',
  'immediate',
  'joiner',
  'joiners',
  'walk',
  'walkin',
  'drive',
  'iii',
  'ii',
  'i',
  'iv',
  'l1',
  'l2',
  'l3',
  'grade',
  'level',
  'band',
  'team',
  'india',
  'pan',
  // "1+ year experience" in a headline or desired role says nothing of the work
  'year',
  'years',
  'yr',
  'yrs',
  'month',
  'months',
  'experience',
  'exp',
  'aspiring',
  // Where the work is, not what it is ("… Jobs in Remote", "WFH")
  'remote',
  'wfh',
  'hybrid',
  'onsite',
  'work',
  'home',
  'based',
]);

/** How senior a title is: dropped from the role words, read for the level. */
export const SENIORITY_WORDS: ReadonlySet<string> = new Set([
  'senior',
  'sr',
  'junior',
  'jr',
  'lead',
  'principal',
  'head',
  'chief',
  'trainee',
  'intern',
  'internship',
  'fresher',
  'freshers',
  'entry',
  'staff',
  'deputy',
  'asst',
  'apprentice',
  'mid',
  'experienced',
]);

/**
 * Words that name the kind of post rather than the work ("executive",
 * "manager"): they count, but for less than the work itself.
 */
export const ROLE_NOUNS: ReadonlySet<string> = new Set([
  'executive',
  'manager',
  'officer',
  'associate',
  'specialist',
  'analyst',
  'engineer',
  'consultant',
  'representative',
  'coordinator',
  'assistant',
  'administrator',
  'supervisor',
  'incharge',
  'advisor',
  'partner',
  'agent',
  'professional',
  'expert',
  'member',
  'operator',
  'worker',
  'helper',
  'director',
  'vp',
  'president',
]);

/**
 * Phrases folded to one word before a title or role is split. Longest
 * phrases first (they're applied in order). The words they become are what
 * the role families below are written in.
 */
const ROLE_PHRASES: ReadonlyArray<[RegExp, string]> = (
  [
    // People
    ['human resources?', 'hr'],
    ['hr business partner|hrbp', 'hr'],
    ['talent acquisition|recruiters?|recruiting|recruitment|hiring partner', 'recruitment'],
    ['payroll', 'payroll'],
    // Selling and serving
    ['business develop(?:ment|ers?)|biz dev|bde|bdm|bdo', 'bizdev'],
    ['tele ?sales|tele ?callers?|tele ?calling|telemarketing|inside sales', 'telesales'],
    ['call cent(?:er|re)|bpo|kpo', 'bpo'],
    [
      'customer (?:support|service|care|success|experience)|client servicing|help ?desk|chat support|voice process|non voice',
      'customersupport',
    ],
    ['relationship managers?|\\brm\\b', 'relationshipmanager'],
    ['key account|account manager', 'accountmanager'],
    [
      'field sales|area sales|territory sales|channel sales|sales officers?|sales executives?',
      'sales',
    ],
    // Money
    ['chartered accountants?|\\bca\\b', 'charteredaccountant'],
    ['accountants?|accounting|accounts|book ?keep(?:ing|er)', 'accounts'],
    ['collections?', 'collections'],
    ['loans?|lending|mortgage', 'loans'],
    ['credit (?:analyst|manager|officer|underwriter)|underwrit(?:er|ing)', 'credit'],
    ['tellers?|cashiers?', 'cashier'],
    // Software and data
    ['software (?:engineer|developer|development)|programmers?|coders?|\\bsde\\b', 'software'],
    ['developers?|\\bdevs?\\b', 'developer'],
    ['front ?end|ui developer', 'frontend'],
    ['back ?end', 'backend'],
    ['full ?stack', 'fullstack'],
    ['dev ?ops|site reliability|\\bsre\\b', 'devops'],
    ['quality assurance|\\bqa\\b|testers?|testing|test engineer|sdet', 'qa'],
    [
      'data scien(?:ce|tist)|machine learning|\\bml\\b|artificial intelligence|\\bai\\b',
      'datascience',
    ],
    [
      'data analy(?:st|sis|tics)|business intelligence|\\bbi\\b|power bi|\\bmis\\b',
      'dataanalytics',
    ],
    ['data entry|\\bdeo\\b', 'dataentry'],
    ['ui ?ux|ux ?ui|user experience|user interface|product design(?:er)?', 'uiux'],
    ['graphics? design(?:er)?|visual design(?:er)?', 'graphicdesign'],
    ['android|ios|mobile app|flutter|react native', 'mobile'],
    // Marketing and writing
    [
      'digital marketing|performance marketing|social media|\\bsmm\\b|\\bseo\\b|\\bsem\\b',
      'digitalmarketing',
    ],
    ['content (?:writer|writing|creator|marketing)|copy ?writer|copy ?writing', 'content'],
    // Care and teaching
    ['staff nurse|nurses?|nursing|\\bgnm\\b|\\banm\\b', 'nursing'],
    ['doctors?|physicians?|medical officer|\\bmbbs\\b', 'doctor'],
    ['pharmacists?|pharmacy', 'pharmacy'],
    ['teachers?|faculty|lecturers?|tutors?|educators?|professors?', 'teaching'],
    // On the ground
    ['delivery (?:boy|executive|partner|associate|agent|person)|riders?', 'delivery'],
    ['drivers?|chauffeurs?', 'driver'],
    ['security (?:guard|officer|supervisor)|watchm[ae]n|bouncers?', 'security'],
    ['receptionists?|front desk|front office', 'frontdesk'],
    ['office boy|peon|office assistant', 'officeassistant'],
    ['back ?office', 'backoffice'],
    ['warehouse|godown|store ?keepers?|inventory', 'warehouse'],
    ['supply chain|logistics', 'logistics'],
    ['housekeep(?:ing|er)', 'housekeeping'],
    ['chefs?|cooks?|commis', 'chef'],
    ['electricians?', 'electrician'],
    ['mechanics?', 'mechanic'],
    ['civil engineer(?:ing)?|site engineer', 'civil'],
    ['mechanical engineer(?:ing)?', 'mechanical'],
    ['electrical engineer(?:ing)?', 'electrical'],
    ['legal|lawyers?|advocates?|law officer', 'legal'],
    ['compliance', 'compliance'],
    ['operations?', 'operations'],
    ['administration|admin', 'admin'],
  ] as Array<[string, string]>
).map(([pattern, word]) => [new RegExp(`(?:^|\\s)(?:${pattern})(?=\\s|$)`, 'g'), ` ${word} `]);

/** Words two titles share that make them the same kind of job. */
const ROLE_FAMILY_WORDS: Readonly<Record<string, readonly string[]>> = {
  recruitment: ['recruitment'],
  hr: ['hr', 'payroll', 'recruitment', 'people'],
  sales: [
    'sales',
    'bizdev',
    'telesales',
    'accountmanager',
    'relationshipmanager',
    'channel',
    'territory',
  ],
  customersupport: ['customersupport', 'bpo', 'telesales', 'chat', 'voice'],
  accounts: [
    'accounts',
    'charteredaccountant',
    'finance',
    'audit',
    'taxation',
    'tax',
    'gst',
    'payroll',
  ],
  banking: [
    'banking',
    'loans',
    'credit',
    'collections',
    'cashier',
    'branch',
    'relationshipmanager',
    'wealth',
  ],
  software: [
    'software',
    'developer',
    'frontend',
    'backend',
    'fullstack',
    'devops',
    'qa',
    'mobile',
    'java',
    'python',
    'javascript',
    'react',
    'node',
    'dotnet',
    'php',
    'web',
    'cloud',
  ],
  data: ['dataanalytics', 'datascience', 'data', 'analytics', 'sql'],
  dataentry: ['dataentry', 'backoffice'],
  design: ['uiux', 'graphicdesign', 'designer', 'design'],
  marketing: ['marketing', 'digitalmarketing', 'content', 'brand'],
  operations: ['operations', 'backoffice', 'admin', 'mis'],
  teaching: ['teaching', 'training', 'trainer'],
  healthcare: ['nursing', 'doctor', 'pharmacy', 'medical', 'clinical', 'lab', 'healthcare'],
  logistics: ['delivery', 'driver', 'warehouse', 'logistics', 'fleet'],
  hospitality: ['chef', 'housekeeping', 'frontdesk', 'steward', 'waiter', 'hotel', 'restaurant'],
  facilities: ['security', 'officeassistant', 'housekeeping', 'facility', 'facilities'],
  trades: ['electrician', 'mechanic', 'plumber', 'welder', 'fitter', 'technician', 'carpenter'],
  engineering: [
    'civil',
    'mechanical',
    'electrical',
    'production',
    'maintenance',
    'manufacturing',
    'quality',
  ],
  legal: ['legal', 'compliance'],
};

/** Each family's functional area (the JobPost.functionalArea codes). */
export const FAMILY_AREA: Readonly<Record<string, string>> = {
  recruitment: 'HR',
  hr: 'HR',
  sales: 'SALES',
  customersupport: 'ITES_BPO',
  accounts: 'FINANCE',
  banking: 'BANKING',
  software: 'IT_SOFTWARE',
  data: 'IT_SOFTWARE',
  dataentry: 'ITES_BPO',
  design: 'MEDIA',
  marketing: 'MARKETING',
  operations: 'OTHER',
  teaching: 'EDUCATION',
  healthcare: 'HEALTHCARE',
  logistics: 'LOGISTICS',
  hospitality: 'HOSPITALITY',
  facilities: 'OTHER',
  trades: 'ENGINEERING',
  engineering: 'ENGINEERING',
  legal: 'LEGAL',
};

const FAMILIES_BY_WORD = new Map<string, string[]>();
for (const [family, words] of Object.entries(ROLE_FAMILY_WORDS)) {
  for (const word of words) {
    FAMILIES_BY_WORD.set(word, [...(FAMILIES_BY_WORD.get(word) ?? []), family]);
  }
}

/** A role or title as words: phrases folded, stop words dropped, seniority read apart. */
export interface RoleWords {
  /** The work words ("recruitment", "java") */
  core: string[];
  /** The kind-of-post words ("executive", "manager") */
  nouns: string[];
  /** Seniority words found ("senior", "trainee") */
  seniority: string[];
  /** The role families its words belong to */
  families: string[];
}

/**
 * Role words read before (20 Nov 2026): the employer job coach scores a job's
 * whole talent pool again for each change it tries, reading the same titles
 * and roles each time. Bounded; read-only results.
 */
const roleWordsSeen = new Map<string, RoleWords>();
const ROLE_WORDS_KEPT = 5000;

export function roleWords(text: string | null | undefined): RoleWords {
  const key = text ?? '';
  const seen = roleWordsSeen.get(key);
  if (seen) return seen;
  const read = readRoleWords(text);
  if (roleWordsSeen.size >= ROLE_WORDS_KEPT) roleWordsSeen.clear();
  roleWordsSeen.set(key, read);
  return read;
}

function readRoleWords(text: string | null | undefined): RoleWords {
  let folded = ` ${fold(text)} `;
  for (const [pattern, word] of ROLE_PHRASES) folded = folded.replace(pattern, word);
  const core: string[] = [];
  const nouns: string[] = [];
  const seniority: string[] = [];
  for (const raw of folded.split(' ')) {
    const word = raw.replace(/\.+$/, '');
    if (!word || (word.length < 2 && !/[+#]/.test(word))) continue;
    if (STOP_WORDS.has(word)) continue;
    if (SENIORITY_WORDS.has(word)) {
      seniority.push(word);
      continue;
    }
    if (ROLE_NOUNS.has(word)) {
      if (!nouns.includes(word)) nouns.push(word);
      continue;
    }
    // Numbers, "1+", "5yrs": counts, not work
    if (/^\d+(\+|yrs?|years?|months?)?$/.test(word)) continue;
    if (!core.includes(word)) core.push(word);
  }
  const families = new Set<string>();
  for (const word of core) for (const f of FAMILIES_BY_WORD.get(word) ?? []) families.add(f);
  // "Developer" or "engineer" alone says software only beside software words
  return { core, nouns, seniority, families: [...families] };
}

/** Words that describe the person, not the work ("Aspiring Data Analyst"). */
const PERSON_WORDS =
  /^(?:an?\s+)?(?:aspiring|experienced|certified|passionate|motivated|enthusiastic|dedicated|skilled|seasoned|budding|future|fresher)\s+/i;
/** A headline that says what someone seeks or studied, not a role ("Looking for…", "B.Tech graduate"). */
const NOT_A_ROLE = [
  /^(?:looking|seeking|searching|open\s+to|in\s+search|actively|currently)\b/i,
  /^(?:b\.?\s?tech|m\.?\s?tech|b\.?\s?e|m\.?\s?e|mba|bba|bca|mca|b\.?\s?sc|m\.?\s?sc|b\.?\s?com|m\.?\s?com|phd)\b/i,
  /\b(?:student|graduated|undergraduate|postgraduate)\b/i,
];

/**
 * A role as typed, as search words (the job search's "Searches for you", 20
 * Nov 2026): "Frontend Developer (1+ year experience)" → "Frontend
 * Developer"; a headline's first part ("Aspiring Data Analyst | SQL, Excel"
 * → "Data Analyst"). Empty when it names no work or reads like a sentence.
 */
export function roleSearchText(text: string | null | undefined): string {
  const first = ((text ?? '').split(/\s*[|,;•·]\s*|\s+[-–—]\s+/)[0] ?? '').trim();
  if (NOT_A_ROLE.some((pattern) => pattern.test(first))) return '';
  const words = first
    .replace(/\([^)]*\)/g, ' ')
    .replace(PERSON_WORDS, '')
    .replace(/\s+(?:with|having|seeking|looking|open\s+to|at)\b.*$/i, '')
    .replace(/\s*\b\d+(?:\.\d+)?\s*\+?\s*(?:years?|yrs?|months?|mos?)\b.*$/i, '')
    .replace(/\s+\d+\s*\+.*$/, '')
    .replace(/\s+(?:experience|exp|experienced|fresher)\.?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words || words.split(' ').length > 6 || !roleWords(words).core.length) return '';
  return words.slice(0, 60);
}

/** A role's role families, from its words. */
export function familiesOf(text: string | null | undefined): string[] {
  return roleWords(text).families;
}

/** Functional area codes as JobPost stores them. */
export const FUNCTIONAL_AREAS: ReadonlySet<string> = new Set([
  'IT_SOFTWARE',
  'IT_HARDWARE',
  'SALES',
  'MARKETING',
  'HR',
  'FINANCE',
  'ITES_BPO',
  'ENGINEERING',
  'PRODUCTION',
  'PHARMA',
  'BANKING',
  'LEGAL',
  'MEDIA',
  'HOSPITALITY',
  'RETAIL',
  'LOGISTICS',
  'EDUCATION',
  'HEALTHCARE',
  'REAL_ESTATE',
  'OTHER',
]);

const AREA_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/\b(it|software|developer|engineering it|tech)\b/, 'IT_SOFTWARE'],
  [/\bhardware|network/, 'IT_HARDWARE'],
  [/\bsales|business development/, 'SALES'],
  [/\bmarketing|advertis|brand/, 'MARKETING'],
  [/\bhr\b|human|recruit|talent|people/, 'HR'],
  [/\bbank/, 'BANKING'],
  [/\bfinanc|account|audit|tax/, 'FINANCE'],
  [/\bbpo|ites|customer|call cent|support/, 'ITES_BPO'],
  [/\bproduction|manufactur|plant/, 'PRODUCTION'],
  [/\bengineer/, 'ENGINEERING'],
  [/\bpharma/, 'PHARMA'],
  [/\blegal|law\b/, 'LEGAL'],
  [/\bmedia|design|content|journal/, 'MEDIA'],
  [/\bhospitality|hotel|restaurant|travel/, 'HOSPITALITY'],
  [/\bretail|store/, 'RETAIL'],
  [/\blogistic|supply|warehouse|delivery/, 'LOGISTICS'],
  [/\beducation|teach|training/, 'EDUCATION'],
  [/\bhealth|medical|hospital|nurs|clinic/, 'HEALTHCARE'],
  [/\breal estate|property/, 'REAL_ESTATE'],
];

/** A functional area code from a code or a label ("FINANCE", "Finance & Accounts"), or null. */
export function functionalAreaCode(text: string | null | undefined): string | null {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase().replace(/[\s/&-]+/g, '_');
  if (FUNCTIONAL_AREAS.has(upper)) return upper;
  const folded = fold(trimmed);
  for (const [pattern, code] of AREA_WORDS) if (pattern.test(folded)) return code;
  return null;
}

/** How close two functional areas are (1 the same; 0 unrelated). */
export function areaCloseness(a: string, b: string): number {
  if (a === b) return 1;
  const pair = [a, b].sort().join('|');
  return AREA_NEIGHBOURS[pair] ?? 0;
}

const AREA_NEIGHBOURS: Readonly<Record<string, number>> = {
  'BANKING|FINANCE': 0.7,
  'BANKING|SALES': 0.45,
  'MARKETING|SALES': 0.5,
  'IT_HARDWARE|IT_SOFTWARE': 0.5,
  'ENGINEERING|PRODUCTION': 0.6,
  'HEALTHCARE|PHARMA': 0.6,
  'ITES_BPO|SALES': 0.35,
  'HOSPITALITY|RETAIL': 0.3,
  'LOGISTICS|RETAIL': 0.3,
  'MEDIA|MARKETING': 0.5,
  'FINANCE|HR': 0.2,
  'ENGINEERING|IT_HARDWARE': 0.3,
};

// ── Skills ─────────────────────────────────────────────────────────────

const LOWER_ALIASES = new Map<string, string>();
for (const [alias, skill] of Object.entries(SKILL_ALIASES)) {
  LOWER_ALIASES.set(alias.toLowerCase(), skill);
}

/**
 * A skill's comparison key: its usual name ("ReactJS" → "react"), lower case,
 * without a trailing version ("Python 3" → "python"). Empty for no skill.
 */
export function skillKey(skill: string | null | undefined): string {
  const raw = (skill ?? '').trim().toLowerCase();
  if (!raw) return '';
  const aliased = LOWER_ALIASES.get(raw) ?? LOWER_ALIASES.get(raw.replace(/\s+/g, ' '));
  const named = (aliased ?? raw).toLowerCase();
  return named
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .replace(/\s+v?\d+(\.\d+)*$/, '')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Skills that stand in for one another in part: someone with one can pick up
 * the other quickly, so a job asking for one gives the other partial credit.
 * Each group with its credit.
 */
const RELATED_SKILL_GROUPS: ReadonlyArray<[number, readonly string[]]> = [
  [0.6, ['react', 'next.js', 'redux', 'react native']],
  [0.5, ['javascript', 'typescript']],
  [0.4, ['react', 'angular', 'vue.js']],
  [0.5, ['node.js', 'express', 'nestjs']],
  [0.5, ['java', 'spring', 'spring boot', 'hibernate', 'j2ee', 'microservices']],
  [0.5, ['python', 'django', 'flask', 'fastapi']],
  [0.4, ['python', 'pandas', 'numpy']],
  [0.5, ['c#', '.net', 'asp.net', '.net core']],
  [0.6, ['sql', 'mysql', 'postgresql', 'sql server', 'oracle', 'pl sql', 't sql']],
  [0.4, ['mongodb', 'nosql', 'dynamodb', 'cassandra']],
  [0.5, ['aws', 'azure', 'gcp', 'cloud']],
  [0.5, ['docker', 'kubernetes', 'jenkins', 'ci cd', 'terraform', 'devops']],
  [0.6, ['excel', 'advanced excel', 'ms excel', 'ms office']],
  [0.5, ['power bi', 'tableau', 'data analysis', 'data visualization', 'looker']],
  [0.6, ['tally', 'tally erp', 'tally prime', 'accounting', 'bookkeeping']],
  [0.5, ['gst', 'taxation', 'tds', 'income tax']],
  [0.5, ['accounts payable', 'accounts receivable', 'reconciliation', 'accounting']],
  [0.6, ['recruitment', 'sourcing', 'screening', 'talent acquisition', 'hiring']],
  [0.5, ['payroll', 'hrms', 'employee engagement', 'onboarding', 'hr operations']],
  [
    0.6,
    [
      'sales',
      'b2b sales',
      'field sales',
      'inside sales',
      'business development',
      'lead generation',
    ],
  ],
  [0.5, ['negotiation', 'cold calling', 'client acquisition', 'relationship management']],
  [0.6, ['customer service', 'customer support', 'customer care', 'voice process', 'chat support']],
  [
    0.5,
    [
      'digital marketing',
      'seo',
      'sem',
      'social media marketing',
      'google ads',
      'content marketing',
    ],
  ],
  [0.5, ['photoshop', 'illustrator', 'coreldraw', 'canva', 'indesign']],
  [0.6, ['figma', 'adobe xd', 'sketch', 'ui design', 'ux design']],
  [0.5, ['selenium', 'manual testing', 'automation testing', 'api testing', 'testing']],
  [0.5, ['android', 'kotlin', 'flutter', 'ios', 'swift']],
  [0.5, ['machine learning', 'deep learning', 'tensorflow', 'pytorch', 'nlp']],
  [0.5, ['autocad', 'revit', 'staad pro', 'solidworks', 'catia']],
];

const RELATED = new Map<string, Map<string, number>>();
for (const [credit, group] of RELATED_SKILL_GROUPS) {
  const keys = group.map(skillKey);
  for (const a of keys) {
    for (const b of keys) {
      if (a === b) continue;
      const row = RELATED.get(a) ?? new Map<string, number>();
      row.set(b, Math.max(row.get(b) ?? 0, credit));
      RELATED.set(a, row);
    }
  }
}

/**
 * How much having skill `have` covers a job asking for `want` (keys from
 * skillKey): 1 the same, a part for a related skill or one that names the
 * other ("advanced excel" for "excel"), 0 none.
 */
export function skillCredit(want: string, have: string): number {
  if (!want || !have) return 0;
  if (want === have) return 1;
  // One names the other, as a whole word: "excel" in "advanced excel"
  const contains = (outer: string, inner: string) =>
    inner.length >= 3 && ` ${outer} `.includes(` ${inner} `);
  const named = contains(have, want) ? 0.9 : contains(want, have) ? 0.7 : 0;
  return Math.max(named, RELATED.get(want)?.get(have) ?? 0);
}
