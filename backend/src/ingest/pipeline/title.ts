import { JobType, WorkMode } from '@prisma/client';
import { resolveIndiaPlace } from '../geo/india-places';
import { parseExperienceText } from './experience';
import { collapseWhitespace, decodeEntities } from './text';

/**
 * An external job's title, as shown, and what else it says
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Employers' systems send titles like
 *   "Personal Banker-Inbound_BRANCH BANKING_0466_1280_1010640"
 *   "Credit Manager - Midmarket & NBFC| New Delhi"
 *   "Staff Site Reliability Engineer - Bangalore | 10+ Yrs"
 * The shown title is the role and what qualifies it, nothing else:
 *   "Personal Banker (Inbound)", "Credit Manager (Midmarket & NBFC)",
 *   "Staff Site Reliability Engineer"
 * (as Google asks too: no codes, places, dates or salaries in a job title).
 * Hyphens, underscores and pipes that join parts go; qualifiers keep their
 * words, in brackets. Requisition numbers, years and codes go; numbers that
 * mean something stay (Roman grades "Engineer II", "Analyst 2", "L3",
 * "3D", "S/4HANA", "3-Wheeler"). Common abbreviations are spelt out
 * ("Sr." → "Senior"), plain typos of role words fixed and casing tidied.
 *
 * What the title says besides the role comes back too: the cities it names,
 * the years of experience, the work mode and job type, and for an employer's
 * code-style title ("Role_Business Unit_codes_City") the business unit. The
 * caller fills a field with them only when the source gave nothing for it.
 * Terms that set a job apart stay in the shown title as well ("Lead Engineer
 * (Systems, Hybrid)", "Data Analyst (Internship)"), so a source whose own field
 * says otherwise loses nothing; full time, permanent and on site go.
 *
 * Pure. Reads the source's title, never one it produced, so a change of
 * these rules (TITLE_RULES_VERSION) can be applied to stored jobs again.
 */

/** Bump when these rules change: stored jobs' titles are read again (pipeline/retitle.ts). */
export const TITLE_RULES_VERSION = 1;

export interface TitlePlace {
  city: string;
  state: string | null;
}

export interface TitleReading {
  /** The title as shown */
  title: string;
  /** Indian cities the title names, in order, each once */
  places: TitlePlace[];
  /** Years of experience the title states */
  experience: { min: number; max: number | null } | null;
  /** The work mode the title states */
  workMode: WorkMode | null;
  /** The job type the title states */
  jobType: JobType | null;
  /** The business unit of an employer's code-style title ("Housing Finance") */
  department: string | null;
}

export interface TitleContext {
  /** The employer: a part of the title that only names it goes */
  companyName?: string | null;
}

/** The longest shown title: qualifiers past it go, last first. */
const MAX_TITLE = 90;
const MAX_DEPARTMENT = 120;

// ── Words ──────────────────────────────────────────────────────────────

/** Words a role ends with, or is ("Personal Banker", "Team Member", "DBA"). */
export const ROLE_WORDS: ReadonlySet<string> = new Set(
  (
    'manager managers officer executive executives engineer engineers developer developers banker ' +
    'analyst associate specialist consultant lead leader head director president vp avp svp evp ' +
    'architect administrator technician technologist representative coordinator supervisor member ' +
    'agent assistant scientist tester trainer teacher tutor instructor lecturer professor intern ' +
    'trainee apprentice partner owner controller auditor accountant advisor adviser planner ' +
    'programmer operator nurse doctor physician pharmacist therapist dentist driver guard cashier ' +
    'clerk receptionist chef cook steward attendant rider telecaller counsellor counselor recruiter ' +
    'writer editor artist designer photographer animator illustrator strategist economist ' +
    'statistician actuary underwriter surveyor inspector estimator foreman fitter welder electrician ' +
    'plumber machinist mechanic buyer merchandiser stylist beautician housekeeper secretary ' +
    'librarian researcher investigator evangelist advocate lawyer counsel paralegal fellow principal ' +
    'expert practitioner generalist master captain pilot handler picker packer loader helper worker ' +
    'labourer peon chief ceo cfo cto coo cio ciso cxo gm agm dgm cmo dba sre sde sdet mts smts dmts ' +
    'hrbp bde bdm kam champion ambassador staff superintendent warden caretaker psychologist ' +
    'dietitian nutritionist physiotherapist optometrist radiologist pathologist biologist chemist ' +
    'geologist veterinarian surgeon paramedic physicist mathematician bookkeeper storekeeper ' +
    'dispatcher scheduler liaison negotiator copywriter moderator curator producer anchor reporter ' +
    'correspondent journalist presenter modeller modeler draughtsman draftsman carpenter mason ' +
    'painter tailor barista bartender waiter custodian janitor gardener porter conductor courier ' +
    'salesman salesperson promoter collector verifier assessor appraiser valuer adjuster examiner ' +
    'reviewer caregiver nanny cleaner craftsman artisan jeweller goldsmith lineman wireman rigger ' +
    'trader broker support se sse'
  ).split(' ')
);

/** A whole part that is a role's initials ("Sky Service Cards - RM"). */
const ROLE_ABBREVIATIONS: Record<string, string> = {
  rm: 'Relationship Manager',
  srm: 'Senior Relationship Manager',
  bde: 'Business Development Executive',
  bdm: 'Business Development Manager',
  kam: 'Key Account Manager',
};

/** Abbreviations spelt out, as whole words (a trailing full stop optional). */
const ABBREVIATIONS: Record<string, string> = {
  sr: 'Senior',
  snr: 'Senior',
  jr: 'Junior',
  asst: 'Assistant',
  asstt: 'Assistant',
  mgr: 'Manager',
  mngr: 'Manager',
  engr: 'Engineer',
  archt: 'Architect',
  dy: 'Deputy',
  assoc: 'Associate',
  asso: 'Associate',
  mktg: 'Marketing',
  mgmt: 'Management',
  exec: 'Executive',
  rep: 'Representative',
  engg: 'Engineering',
  sw: 'Software',
  hw: 'Hardware',
  mfg: 'Manufacturing',
  mech: 'Mechanical',
  dept: 'Department',
  govt: 'Government',
  intl: 'International',
};

/** Phrases spelt out ("Cyber Sec" is Cyber Security, a lone "Sec" may not be). */
const PHRASES: Array<[RegExp, string]> = [[/\bcyber\s+sec\b\.?/gi, 'Cyber Security']];

/** Plain misspellings of role words. */
const TYPOS: Record<string, string> = {
  excecutive: 'Executive',
  exceutive: 'Executive',
  executve: 'Executive',
  exective: 'Executive',
  excutive: 'Executive',
  execuitve: 'Executive',
  manger: 'Manager',
  managar: 'Manager',
  mananger: 'Manager',
  maneger: 'Manager',
  enginner: 'Engineer',
  engineeer: 'Engineer',
  enginer: 'Engineer',
  engieer: 'Engineer',
  engneer: 'Engineer',
  devloper: 'Developer',
  developper: 'Developer',
  develeoper: 'Developer',
  assitant: 'Assistant',
  assistent: 'Assistant',
  asistant: 'Assistant',
  assisstant: 'Assistant',
  coordinater: 'Coordinator',
  supervisior: 'Supervisor',
  accountent: 'Accountant',
  reprentative: 'Representative',
  representive: 'Representative',
  analayst: 'Analyst',
  analsyt: 'Analyst',
  specailist: 'Specialist',
  specilist: 'Specialist',
  speciallist: 'Specialist',
  specalist: 'Specialist',
  officier: 'Officer',
  adminstrator: 'Administrator',
  administator: 'Administrator',
  consulant: 'Consultant',
  techinician: 'Technician',
  platfrom: 'Platform',
};

/** Acronyms and names with a casing of their own ("Hr" → "HR", "Ui/ux" → "UI/UX"). */
const CANONICAL: Record<string, string> = Object.fromEntries(
  (
    'UI UX AI ML QA QC HR IT SAP AWS GCP API CRM ERP SQL DBA BI ETL SEO SEM PPC B2B B2C D2C SaaS ' +
    'DevOps MLOps DevSecOps NBFC KYC AML CASA MSME SME HNI NRI BPO KPO ITES VP AVP SVP EVP CEO CFO ' +
    'CTO COO CIO CISO GM AGM DGM PMO iOS IoT .NET JavaScript TypeScript Node.js React.js MySQL ' +
    'PostgreSQL MongoDB GitHub SRE SDE SDET HRBP CA CFA MBA BCA MCA PMP FICO ABAP LLM NLP EV HVAC PLC ' +
    'SCADA CNC CAD CAE ASIC FPGA RTL VLSI PCB GST TDS MIS CRE TFE SCV EBS WBG LAP UPI EMI WFH WFO C2H'
  )
    .split(' ')
    .map((w) => [w.toLowerCase(), w])
);

/** Words of four letters or more that stay in capitals ("NBFC", not "Nbfc"). */
const KEEP_UPPER = new Set(
  Object.values(CANONICAL)
    .filter((w) => w === w.toUpperCase())
    .map((w) => w.toLowerCase())
);

/** Words that stay lower case inside a title. */
const SMALL_WORDS = new Set(
  'a an and or of the for in on at to with by from via as per vs into including'.split(' ')
);

const ROMAN = /^(i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)$/i;

// ── What a part says ───────────────────────────────────────────────────

const YEARS_WORD = '(?:years?|yrs?|yoe)';
/** "10+ years exp", "8 to 12 yrs", "5 years to 13Years", "6-9 years of relevant work experience". */
const EXPERIENCE_PHRASE = new RegExp(
  `(?:\\b(?:total\\s+|relevant\\s+|work\\s+)?(?:exp(?:erience)?\\.?|yoe)\\s*[:\\-]?\\s*)?` +
    `\\b\\d{1,2}(?:\\.\\d)?\\s*\\+?\\s*(?:${YEARS_WORD}\\.?\\s*)?` +
    `(?:(?:-|to|–)\\s*\\d{1,2}(?:\\.\\d)?\\s*\\+?\\s*)?${YEARS_WORD}\\b\\.?` +
    `(?:\\s+(?:of\\s+)?(?:(?:relevant|total|work|professional|overall|hands[\\s-]?on|industry)\\s+){0,3}(?:experience|exp)\\b\\.?)?` +
    `(?:\\s+exp\\b\\.?)?`,
  'gi'
);
const FRESHERS =
  /^(?:freshers?(?:\s+(?:only|welcome|can\s+apply))?|no\s+experience(?:\s+required)?)$/i;

const REMOTE =
  /^(?:remote|fully\s+remote|100%\s+remote|remote\s+first|work\s+from\s+home|wfh|remote\s*\(?india\)?|india\s*\(?remote\)?)$/i;
const HYBRID = /^(?:hybrid|hybrid\s+(?:work|mode|role))$/i;
const ON_SITE = /^(?:on[\s-]?site|in[\s-]?office|work\s+from\s+office|wfo|office[\s-]?based)$/i;

const JOB_TYPE_PARTS: Array<[RegExp, JobType]> = [
  [
    /^(?:full[\s-]?time|permanent|permanent\s+role|full[\s-]?time\s+permanent)$/i,
    JobType.FULL_TIME,
  ],
  [/^part[\s-]?time$/i, JobType.PART_TIME],
  [
    /^(?:contract(?:ual)?|temporary|temp|fixed[\s-]?term|contract\s+to\s+hire|c2h)$/i,
    JobType.CONTRACT,
  ],
  [/^freelance$/i, JobType.FREELANCE],
  [/^(?:(?:summer|winter|paid|virtual)\s+)?internship(?:\s+program(?:me)?)?$/i, JobType.INTERNSHIP],
];

/** Parts that only advertise. */
const BOILERPLATE =
  /^(?:urgent(?:ly)?(?:\s+(?:hiring|requirement|opening|vacancy|requirements))?|hiring(?:\s+now)?|we(?:'re|\s+are)\s+hiring|now\s+hiring|immediate(?:ly)?\s+join(?:er|ers|ing)?|immediate\s+(?:opening|requirement)|apply\s+now|job\s+opening|new\s+opening|opening|openings|vacancy|vacancies|walk[\s-]?in(?:\s+(?:interview|drive))?|job\s+(?:code|id)[\s:#-]*\S*|req(?:uisition)?\s*(?:id|no|number|#)?[\s:#-]*\S*|position\s+id[\s:#-]*\S*)$/i;
/** The same, before a role: "Urgent Hiring for Sales Executive". */
const BOILERPLATE_PREFIX =
  /^(?:urgent(?:ly)?\s+)?(?:hiring|required|requirement|opening|vacancy|walk[\s-]?in(?:\s+(?:interview|drive))?)\s*(?:for|of|:|-)?\s+(?=\S)/i;
const IMMEDIATE_JOINER = /\(?\s*\bimmediate(?:ly)?\s+join(?:er|ers|ing)\b\s*\)?/gi;

/** A part that is a code: a requisition number, a year, a fiscal or country tag. */
function isCode(text: string): boolean {
  const t = text.trim();
  return (
    /^#?\s*\d[\d\s#\-/.]*$/.test(t) ||
    /^(?:r|jr|req|reqid|job|jobid|id|ref|pid|jid|jreq|requisition|position)[\s#:-]*\d{3,}$/i.test(
      t
    ) ||
    /^[a-z]{1,4}\d{4,}$/i.test(t) ||
    /^(?:fy|q[1-4]\s*fy)\s?'?\d{2,4}$/i.test(t) ||
    /^(?:in|ind|india)$/i.test(t)
  );
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DAY = '\\d{1,2}(?:st|nd|rd|th)?';
/** "February 2027", "2026 Batch", "2026 Passout", "21st October", "Oct 21, 2026". */
const DATE_PART = new RegExp(
  `^(?:(?:${MONTH}\\s*)?(?:19|20)\\d{2}(?:\\s*batch)?|batch\\s*(?:of\\s*)?(?:19|20)\\d{2}|(?:19|20)\\d{2}\\s*(?:graduates?|passouts?|pass\\s*outs?)|${DAY}\\s+(?:of\\s+)?${MONTH}(?:,?\\s*(?:19|20)\\d{2})?|${MONTH}\\s+${DAY}(?:,?\\s*(?:19|20)\\d{2})?|(?:january|february|march|april|june|july|august|september|october|november|december))$`,
  'i'
);

/** Words of an organisation, never of a place alone ("Hyderabad Office", "South Region"). */
const ORG_WORDS =
  /\b(?:office|branch|branches|region|regional|zone|zonal|cluster|hub|team|desk|cent(?:re|er)|head|unit|department|division|operations|sales|plant|factory|site|campus|store|warehouse|depot|circle|territory|area|group|services?)\b/i;

/** First halves of compound words ("Techno-Functional", "Pre-Sales", "Full-Stack"). */
const COMPOUND_FIRST = new Set(
  'full front back end pre post non co cross multi semi self sub techno e x t b in on off re inter intra mid high low part half well'.split(
    ' '
  )
);
/** Second halves of compound words ("Back-End", "Full-Stack", "Self-Driven"). */
const COMPOUND_SECOND = new Set(
  'end stack based driven facing level time commerce functional wheeler house owned site shore'.split(
    ' '
  )
);

/** Words for "anywhere" that name no place. */
const NOWHERE =
  /^(?:pan[\s-]?india|all\s+india|anywhere(?:\s+in\s+india)?|multiple\s+locations?|various\s+locations?|india)$/i;

/**
 * The places a part names, or null when any of it is something else. A remote
 * option beside them ("Bengaluru / Remote") comes back as written.
 */
function placesIn(text: string): { places: TitlePlace[]; remote: string | null } | null {
  const t = text
    .replace(/^\s*(?:location|locations|loc|city|based\s+(?:in|at))\s*[:-]?\s*/i, '')
    .trim();
  if (!t || /\d/.test(t) || ORG_WORDS.test(t)) return null;
  const parts = t
    .split(/\s*(?:\/|,|;|&|\band\b|\bor\b|\(|\))\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const places: TitlePlace[] = [];
  let remote: string | null = null;
  for (const part of parts) {
    if (REMOTE.test(part)) {
      remote ??= part;
      continue;
    }
    if (NOWHERE.test(part)) continue;
    if (part.split(/\s+/).length > 4) return null;
    const place = resolveIndiaPlace(part);
    if (!place || (!place.city && !place.state)) return null;
    if (place.city) places.push({ city: place.city, state: place.state });
  }
  return { places, remote };
}

// ── Polishing words ────────────────────────────────────────────────────

/** Spell out abbreviations and fix plain typos, word by word. */
function fixWords(text: string): string {
  let out = text;
  for (const [re, phrase] of PHRASES) out = out.replace(re, phrase);
  // "Sr.Sales" → "Sr. Sales"
  out = out.replace(/\b(sr|jr|snr|asst|mgr|engr|dy|assoc|exec)\.(?=[a-z])/gi, '$1. ');
  return out.replace(/[A-Za-z][A-Za-z.]*/g, (word) => {
    const bare = word.replace(/\.+$/, '');
    const key = bare.toLowerCase();
    const trailing = word.slice(bare.length);
    if (TYPOS[key]) return TYPOS[key] + trailing;
    if (ABBREVIATIONS[key]) return ABBREVIATIONS[key];
    return word;
  });
}

/**
 * One word's casing: acronyms and names their own way, then title case. A word
 * in capitals is someone's acronym ("UVKYC", "SDWAN") unless the whole text is
 * written in capitals (`shouting`).
 */
function caseWord(word: string, first: boolean, shouting: boolean): string {
  // The word without the punctuation around it (".net," is ".NET,").
  const head = word.match(/^[("'[]+/)?.[0] ?? '';
  const tail = word.slice(head.length).match(/[)"'\],;:!?]+$/)?.[0] ?? '';
  if (head || tail) {
    const core = word.slice(head.length, word.length - tail.length);
    return core ? head + caseWord(core, first, shouting) + tail : word;
  }
  // No letters, or a number first ("21st", "10th", "3D"): as written.
  if (!/[A-Za-z]/.test(word) || /^\W*\d/.test(word)) return word;
  const canonical = CANONICAL[word.toLowerCase()];
  if (canonical) return canonical;
  // A grade ("Engineer ii" → "II"); a lone lower-case i, v or x is a name's ("IBM i").
  if (ROMAN.test(word) && !first && (word.length > 1 || word === word.toUpperCase())) {
    return word.toUpperCase();
  }
  const letters = word.replace(/[^A-Za-z]/g, '');
  if (letters === letters.toLowerCase()) {
    if (!first && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
    if (!first && word === 'i') return word;
    const i = word.search(/[a-z]/);
    return i < 0 ? word : word.slice(0, i) + word[i].toUpperCase() + word.slice(i + 1);
  }
  if (
    shouting &&
    letters === letters.toUpperCase() &&
    letters.length >= 4 &&
    !KEEP_UPPER.has(word.toLowerCase())
  ) {
    if (!first && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
    const i = word.search(/[A-Za-z]/);
    return word.slice(0, i + 1) + word.slice(i + 1).toLowerCase();
  }
  return word;
}

/** Written in capitals: "BRANCH BANKING", not two acronyms ("DPG, LPDDR"). */
function isShouting(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '');
  return (
    letters.length > 6 &&
    letters === letters.toUpperCase() &&
    (text.match(/[A-Za-z]{4,}/g) ?? []).length >= 2
  );
}

/**
 * Title-case a text, keeping acronyms, names and Roman grades. `loud`: the
 * whole title is in capitals, so a part of one word is too ("- BACKEND").
 */
function caseText(text: string, loud = false): string {
  const shouting = loud || isShouting(text);
  let first = true;
  return text
    .split(/(\s+)/)
    .map((token) => {
      if (/^\s+$/.test(token)) return token;
      // Both halves of "Ui/ux" or "E-commerce", but not "T-SQL" or "3-Wheeler" twice over.
      const cased = token
        .split(/([/-])/)
        .map((piece, i) =>
          piece === '/' || piece === '-' ? piece : caseWord(piece, first && i === 0, shouting)
        )
        .join('');
      const whole = CANONICAL[token.toLowerCase()];
      first = false;
      return whole ?? cased;
    })
    .join('');
}

/** Spaces and punctuation tidied; repeated words once. */
function tidy(text: string): string {
  return collapseWhitespace(text)
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+([,;])/g, '$1')
    .replace(/([,;])(?=[^\s\d])/g, '$1 ')
    .replace(/(\S)\(/g, '$1 (')
    .replace(/\)(?=[A-Za-z0-9])/g, ') ')
    .replace(/\s*\/\s+|\s+\/\s*/g, ' / ')
    .replace(/\(\s*\)/g, '')
    .replace(/\b(\w+)(\s+\1\b)+/gi, '$1')
    .replace(/^[\s,;:|\-–]+|[\s,;:|\-–]+$/g, '')
    .replace(/(?<!\b(?:Sr|Jr|No|Co|Dept|Inc|Ltd))\.+$/i, '')
    .trim();
}

/** Codes, inline requisition numbers and years out of a text; meaningful numbers stay. */
function withoutCodes(text: string): string {
  return text
    .replace(/#\s*\d+/g, ' ')
    .replace(/\b(?:r|jr|req|reqid|job\s*id|jobid|ref|jreq)[\s#:-]*\d{3,}\b/gi, ' ')
    .replace(/\bfy\s?'?\d{2,4}\b/gi, ' ')
    .replace(/\b0\d\b/g, ' ')
    .replace(/(?<![\w/.-])\d{3,}(?![\w/.-])/g, ' ');
}

// ── Splitting ──────────────────────────────────────────────────────────

/** Brackets balanced: a stray closing one goes, an unclosed one is closed. */
function balanceBrackets(text: string): string {
  let depth = 0;
  let out = '';
  for (const ch of text) {
    if (ch === '(') {
      depth += 1;
      out += ch;
    } else if (ch === ')') {
      if (depth === 0) continue;
      depth -= 1;
      out += ch;
    } else {
      out += ch;
    }
  }
  return out + ')'.repeat(depth);
}

/**
 * Split at a separator found outside brackets. While splitting, each bracket
 * group stands in as "\uE000n\uE001" (private-use characters, in no title), so
 * a separator may look for one beside it.
 */
function splitOutside(text: string, separator: RegExp): string[] {
  const holes: string[] = [];
  const masked = text.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, (group) => {
    holes.push(group);
    return `\uE000${holes.length - 1}\uE001`;
  });
  return masked
    .split(separator)
    .map((part) =>
      part.replace(/\uE000(\d+)\uE001/g, (_, i: string) => holes[Number(i)] ?? '').trim()
    )
    .filter(Boolean);
}

/** The bracket groups a part ends with, and the text before them. */
function trailingBrackets(text: string): { text: string; brackets: string[] } {
  const brackets: string[] = [];
  let rest = text.trim();
  for (;;) {
    const m = rest.match(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/);
    if (!m || m.index === undefined) break;
    brackets.unshift(m[1].trim());
    rest = rest.slice(0, m.index).trim();
    // A part that is all bracket ("-(8 Month)") is that bracket's content.
    if (!rest) break;
  }
  return { text: rest, brackets };
}

function isRoleWord(word: string): boolean {
  return ROLE_WORDS.has(word.toLowerCase().replace(/[^a-z]/g, ''));
}

/** Whether a text names a role (a role word in it, outside brackets). */
function hasRoleWord(text: string): boolean {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .split(/[\s/,&-]+/)
    .some(isRoleWord);
}

/**
 * Split a part at hyphens that join a role to what qualifies it: after a role
 * word ("Personal Banker-Inbound", "Head-Electricity"), before or after a code
 * ("FY27-Project Lead", "Officer-811"), and between capitalised words once the
 * role is split off ("Business Banking-Outbound"). "Full-Stack", "E-Commerce",
 * "T-SQL" and "3-Wheeler" stay whole.
 */
function splitHyphens(text: string): string[] {
  const out: string[] = [];
  const pieces = text.split(/(?<=[A-Za-z0-9.)])-(?=[A-Za-z0-9(])/);
  let current = pieces[0] ?? '';
  let afterRole = false;
  for (let i = 1; i < pieces.length; i++) {
    const left = current.trim();
    const right = pieces[i].trim();
    const leftWord = left.split(/\s+/).pop() ?? '';
    const rightWord = right.split(/\s+/)[0] ?? '';
    const compound =
      COMPOUND_FIRST.has(leftWord.toLowerCase()) || COMPOUND_SECOND.has(rightWord.toLowerCase());
    const split =
      isRoleWord(leftWord) ||
      isCode(leftWord) ||
      isCode(rightWord) ||
      (afterRole &&
        !compound &&
        /^[A-Z]/.test(rightWord) &&
        /[a-z]{2,}$|[A-Z]{2,}$/.test(leftWord) &&
        leftWord.length > 1);
    if (split && leftWord.length > 1) {
      out.push(left);
      afterRole = afterRole || isRoleWord(leftWord);
      current = right;
    } else {
      current = `${left}-${right}`;
    }
  }
  out.push(current.trim());
  return out.filter(Boolean);
}

// ── Reading a title ────────────────────────────────────────────────────

interface Found {
  places: TitlePlace[];
  experience: { min: number; max: number | null } | null;
  workMode: WorkMode | null;
  jobType: JobType | null;
  /**
   * Terms that set the job apart ("Remote", "Hybrid", "Contract", "Part Time",
   * "Freelance", "Internship"), in the title's words: they stay in the shown
   * title as qualifiers, wherever they stood, as well as filling the field, so
   * nothing is lost where the source's own field says otherwise. The usual
   * terms (full time, permanent, on site) only fill the field.
   */
  terms: string[];
}

function addPlaces(found: Found, places: TitlePlace[]): void {
  for (const p of places) {
    if (!found.places.some((q) => q.city === p.city)) found.places.push(p);
  }
}

function addTerm(found: Found, text: string): void {
  // Known words: "Remote", "Part Time", "Work from Home", "C2H", however written.
  const term = caseText(tidy(text).toLowerCase());
  if (term && !found.terms.some((t) => t.toLowerCase() === term.toLowerCase())) {
    found.terms.push(term);
  }
}

/** Experience phrases out of a text, the first one read. */
function takeExperience(text: string, found: Found): string {
  return text.replace(EXPERIENCE_PHRASE, (phrase) => {
    if (!found.experience) {
      const parsed =
        parseExperienceText(phrase.replace(/(\d)\s*(?:years?|yrs?)\s*(?=(?:-|to|–))/i, '$1 ')) ??
        parseExperienceText(phrase);
      if (parsed) found.experience = { min: parsed.min, max: parsed.max };
    }
    return ' ';
  });
}

type Kind = 'drop' | 'text';

/** What one part is; what it says is recorded in `found`. */
function classify(part: string, found: Found, company: string | null): Kind {
  const t = part.trim().replace(/^[\s,;:]+|[\s,;:]+$/g, '');
  if (!t) return 'drop';
  if (isCode(t) || DATE_PART.test(t) || BOILERPLATE.test(t)) return 'drop';
  if (company && normaliseName(t) === company) return 'drop';
  if (FRESHERS.test(t)) {
    found.experience ??= { min: 0, max: 1 };
    return 'drop';
  }
  if (REMOTE.test(t)) {
    found.workMode ??= WorkMode.REMOTE;
    addTerm(found, t);
    return 'drop';
  }
  if (HYBRID.test(t)) {
    found.workMode ??= WorkMode.HYBRID;
    addTerm(found, t);
    return 'drop';
  }
  if (ON_SITE.test(t)) {
    found.workMode ??= WorkMode.ON_SITE;
    return 'drop';
  }
  for (const [re, type] of JOB_TYPE_PARTS) {
    if (re.test(t)) {
      found.jobType ??= type;
      if (type !== JobType.FULL_TIME) addTerm(found, t);
      return 'drop';
    }
  }
  const before = found.experience;
  const rest = tidy(takeExperience(t, found));
  if (!rest || (found.experience !== before && !/[A-Za-z]{3,}/.test(rest))) return 'drop';
  if (NOWHERE.test(rest)) return 'drop';
  const places = placesIn(rest);
  if (places) {
    addPlaces(found, places.places);
    if (places.remote) {
      found.workMode ??= WorkMode.REMOTE;
      addTerm(found, places.remote);
    }
    return 'drop';
  }
  return 'text';
}

function normaliseName(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|inc|llp|llc|corp|corporation|co|company)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** A text's capitals, for "HF" ↔ "Housing Finance". */
function initials(text: string): string {
  return text
    .split(/[\s&-]+/)
    .filter((w) => w && !SMALL_WORDS.has(w.toLowerCase()))
    .map((w) => w[0].toUpperCase())
    .join('');
}

/**
 * A text inside a part, cleaned: each of its comma-separated pieces that is a
 * place, years, a code or the employer goes ("AI Testing, 4-9 Yrs, Bangalore");
 * the rest stay together ("Vice President, Data Scientist").
 */
function cleanText(text: string, found: Found, company: string | null): string {
  const pieces = splitOutside(text, /\s*[,;]\s*/);
  const kept =
    pieces.length > 1 ? pieces.filter((p) => classify(p, found, company) === 'text') : pieces;
  return kept
    .map((p) => cleanPiece(p, found))
    .filter(Boolean)
    .join(', ');
}

/** One piece cleaned: codes, experience, places and boilerplate out. */
function cleanPiece(text: string, found: Found): string {
  let t = text.replace(BOILERPLATE_PREFIX, '').replace(IMMEDIATE_JOINER, ' ');
  t = takeExperience(t, found);
  // "… in Mumbai", "… at Pune", "Location: Pune"
  t = t.replace(
    /\s*(?:\b(?:in|at)\s+|\blocations?\s*[:-]\s*)([A-Z][A-Za-z .]+(?:\s*[/,&]\s*[A-Z][A-Za-z .]+)*)\s*$/,
    (whole, where: string) => {
      const places = placesIn(where);
      if (!places || places.places.length === 0) return whole;
      addPlaces(found, places.places);
      return ' ';
    }
  );
  // Brackets inside: a place, years or a code in them goes.
  t = t.replace(/\(([^()]*)\)/g, (group, inner: string) =>
    classify(inner, found, null) === 'drop' ? ' ' : group
  );
  return tidy(withoutCodes(t));
}

/** A bracket's content: its parts that say something else go, the rest stay. */
function cleanBracket(inner: string, found: Found, company: string | null): string {
  const parts = splitOutside(inner, /\s*(?:,|;|\s[–-]\s|\|)\s*/)
    .filter((p) => classify(p, found, company) === 'text')
    .map((p) => cleanText(p, found, company))
    .filter(Boolean);
  return parts.join(', ');
}

/** The business unit of a code-style title, as a department. */
function departmentOf(
  unit: string,
  found: Found,
  company: string | null,
  loud: boolean
): string | null {
  // "Kotak 811-Sales" splits after a code number; "3-Wheeler" stays whole.
  const parts = splitOutside(unit, /\s+[–-]\s+|(?<=[A-Za-z)\uE001]|\d{3})-(?=[A-Za-z(\uE000])/)
    .map((p) => tidy(p))
    .filter((p) => p && classify(p, found, company) === 'text');
  const kept: string[] = [];
  for (const p of parts) {
    const prev = kept[kept.length - 1];
    // "Rural Auto-RA": the initials of the part before add nothing.
    if (prev && /^[A-Z]{2,5}$/.test(p) && initials(prev) === p) continue;
    if (kept.some((k) => k.toLowerCase() === p.toLowerCase())) continue;
    kept.push(p);
  }
  const text = caseText(fixWords(kept.join(', ')), loud);
  return text ? text.slice(0, MAX_DEPARTMENT) : null;
}

/** The parts of the role's own part, as texts in order (brackets after their part). */
function roleParts(text: string): Array<{ text: string; bracket: boolean }> {
  const out: Array<{ text: string; bracket: boolean }> = [];
  const separators =
    /\s+[–:]\s+|\s+-\s+|(?<=[A-Za-z0-9.)\uE001])-\s+|\s+-(?=[A-Za-z0-9(\uE000])|(?<=[A-Za-z0-9.)\uE001]):\s+|\s+:(?=\S)/;
  for (const piece of splitOutside(text, separators)) {
    const { text: body, brackets } = trailingBrackets(piece);
    for (const p of splitHyphens(body)) out.push({ text: p, bracket: false });
    for (const b of brackets) out.push({ text: b, bracket: true });
  }
  return out;
}

/**
 * A warehouse record with its title as shown beside the source's own (the
 * admin lists): records in every state read the same way, published or not.
 */
export function withShownTitle<T extends { title: string; companyName?: string | null }>(
  row: T
): T & { displayTitle: string } {
  return { ...row, displayTitle: readTitle(row.title, { companyName: row.companyName }).title };
}

/** The shown title, and what else the title says. */
export function readTitle(raw: string, ctx: TitleContext = {}): TitleReading {
  const found: Found = { places: [], experience: null, workMode: null, jobType: null, terms: [] };
  const company = ctx.companyName ? normaliseName(ctx.companyName) : null;
  const source = collapseWhitespace(decodeEntities(String(raw ?? '').replace(/<[^>]+>/g, ' ')));
  const light = tidy(caseText(fixWords(withoutCodes(source)))) || source;
  if (!source) {
    return {
      title: '',
      places: [],
      experience: null,
      workMode: null,
      jobType: null,
      department: null,
    };
  }
  const loud = isShouting(withoutCodes(source));

  // Abbreviations spelt out first, so "Mgr-SAP" splits like "Manager-SAP".
  const cleaned = fixWords(
    balanceBrackets(
      source
        .normalize('NFKC')
        .replace(/[‐-―−]/g, ' – ')
        .replace(/\s*(?:\|\|+|::+|•|·|»|►|~)\s*/g, ' | ')
        .replace(/[[{]/g, '(')
        .replace(/[\]}]/g, ')')
    )
  );

  // An employer's code-style title: "Role_Business Unit_codes_City". Underscores
  // between words with no space anywhere are spaces ("Senior_Cloud_Engineer"),
  // unless what follows one is a code or a place ("HRBP_Bangalore").
  const outside = cleaned.replace(/\([^()]*\)/g, '').trim();
  const spaced =
    /_/.test(cleaned) &&
    !/\s/.test(outside) &&
    !outside
      .split('_')
      .slice(1)
      .some((u) => isCode(u) || Boolean(placesIn(u)))
      ? cleaned.replace(/_+/g, ' ')
      : cleaned;
  const units = spaced
    .split('_')
    .map((u) => u.trim())
    .filter(Boolean);
  const codeStyle = units.length > 1;
  let rolePart = units[0] ?? spaced;
  let department: string | null = null;
  if (codeStyle) {
    let unitSeen = false;
    for (const unit of units.slice(1)) {
      if (classify(unit, found, company) === 'drop') continue;
      if (!unitSeen) {
        department = departmentOf(unit, found, company, loud);
        unitSeen = true;
      }
    }
  }

  // "Role - Product | City | 5+ years": what follows the first pipe is said, not shown.
  const pipes = splitOutside(rolePart, /\s*\|\s*/);
  rolePart = pipes[0] ?? rolePart;
  for (const extra of pipes.slice(1)) {
    for (const piece of splitOutside(extra, /\s*[,;]\s*|\s+[–-]\s+/)) {
      classify(piece, found, company);
    }
  }

  // The role's part: the role and what qualifies it.
  const texts: Array<{ text: string; bracket: boolean }> = [];
  for (const part of roleParts(rolePart)) {
    if (part.bracket) {
      const inner = cleanBracket(part.text, found, company);
      if (inner) texts.push({ text: caseText(fixWords(inner), loud), bracket: true });
      continue;
    }
    if (classify(part.text, found, company) === 'drop') continue;
    let text = cleanText(part.text, found, company);
    if (!text || classify(text, found, company) === 'drop') continue;
    const abbreviation = ROLE_ABBREVIATIONS[text.toLowerCase()];
    if (abbreviation) text = abbreviation;
    texts.push({ text: caseText(text, loud), bracket: false });
  }

  // The role: the first part naming one, or ending in a grade ("Technology Support III").
  const roleIndex = Math.max(
    0,
    texts.findIndex(
      (t) => !t.bracket && (hasRoleWord(t.text) || /\s(?:[IVX]{1,4}|[1-9])$/.test(t.text))
    )
  );
  const role = texts.length ? texts[roleIndex] : null;
  let title = light;
  if (role && !role.bracket) {
    const qualifiers: string[] = [];
    const seen = new Set([role.text.toLowerCase()]);
    // What follows the role, in its order, then what came before it.
    const order = [...texts.slice(roleIndex + 1), ...texts.slice(0, roleIndex)];
    for (const q of order) {
      let text = q.text;
      // "Area Sales Manager - HF" over "HOUSING FINANCE": the unit's own words.
      if (department && /^[A-Z]{2,5}$/.test(text)) {
        const unit = department.split(/,\s*/).find((d) => initials(d) === text);
        if (unit) text = unit;
      }
      const key = text.toLowerCase();
      if (seen.has(key) || role.text.toLowerCase().includes(` ${key}`)) continue;
      // "Business Banking Group (BBG)": the initials of another part add nothing.
      if (
        /^[A-Z]{2,5}$/.test(text) &&
        [role, ...order].some((o) => o.text !== text && initials(o.text) === text)
      ) {
        continue;
      }
      seen.add(key);
      qualifiers.push(text);
    }
    // "Lead Engineer - Systems (Hybrid)": the terms that set the job apart, last.
    for (const term of found.terms) {
      const key = term.toLowerCase();
      if (seen.has(key) || ` ${role.text.toLowerCase()} `.includes(` ${key} `)) continue;
      seen.add(key);
      qualifiers.push(term);
    }
    let composed = role.text;
    for (const q of qualifiers) {
      const next = `${role.text} (${[...qualifiers.slice(0, qualifiers.indexOf(q)), q].join(', ')})`;
      if (next.length > MAX_TITLE) break;
      composed = next;
    }
    title = tidy(composed);
  }

  // Never worse than the source: a title must still read as one, and name a
  // role when the role's part of the source did.
  const letters = (title.match(/[A-Za-z]/g) ?? []).length;
  const namesRole = (text: string) => text.split(/[\s/,&()-]+/).some(isRoleWord);
  if (letters < 3 || (namesRole(rolePart) && !namesRole(title))) title = light;

  return {
    title,
    places: found.places,
    experience: found.experience,
    workMode: found.workMode,
    jobType: found.jobType,
    department,
  };
}
