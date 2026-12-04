import {
  extractSkills,
  getSkillsDictionary,
  type SkillsDictionary,
} from '../ingest/pipeline/skills';
import { readTitle, ROLE_WORDS } from '../ingest/pipeline/title';
import { contactValue } from './blocked';
import { chatHtml, plainHtml, pointsHtml, tidyMessage } from './chat-text';
import { findContacts, isContactLink, isWhatsAppLink, type FoundContact } from './contact-text';
import {
  CONTENT_LIMITS,
  contentSchema,
  type CommunityContactContent,
  type CommunityContent,
} from './content';
import {
  dayIn,
  LEFT_OVER,
  listItems,
  looksLikeEducation,
  looksLikeExperience,
  looksLikePay,
  looksLikePlace,
  onlyHas,
  readAge,
  readEducation,
  readExperience,
  readGender,
  readJobType,
  readLicence,
  readOpenings,
  readPay,
  readPlaceList,
  readShift,
  readWalkIn,
  readWorkMode,
  type Reading,
  type RolePart,
} from './message-fields';
import { FIELDS, labelKey, type MessageField } from './message-labels';
import { getSettings } from './settings';

/**
 * Smart fill (docs/community-feed/PLAN.md 6.4): a pasted message as a filled
 * requirement form, for staff to check. Bulk Post reads texts with it too.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Fixed rules on our own server, not AI. It goes line by line: labelled
 * lines ("Salary: 15k-20k"), headings with points under them, lists of
 * roles ("1. Accountant - 2 posts - 20k"), contacts and links. What's said
 * before the first role, or after a list of them, is for every role.
 *
 * Nothing is lost. A line goes in the introduction unless every word of it
 * is in a field. It never publishes anything.
 */

type Contact = Partial<CommunityContactContent>;
type PointsField = 'responsibilities' | 'requirements' | 'benefits';
type TextList = 'about' | 'venue' | 'documents';

/** Fields whose heading can have lines under it */
const HEADINGS: ReadonlySet<MessageField> = new Set([
  'responsibilities',
  'requirements',
  'requirement',
  'profile',
  'benefits',
  'skills',
  'goodSkills',
  'languages',
  'documents',
  'venue',
  'address',
  'about',
  'title',
  'wanted',
  'openings',
  'place',
  'contact',
]);

/** Headings that can be followed by a list of roles */
const NAMES_ROLES: ReadonlySet<MessageField> = new Set([
  'title',
  'wanted',
  'openings',
  'requirement',
  'profile',
]);

/** Headings whose points go on after an empty line */
const LONG_LISTS: ReadonlySet<MessageField> = new Set([
  'responsibilities',
  'requirements',
  'requirement',
  'profile',
  'benefits',
]);

/** Labels that also work with no colon: "Salary 15k to 20k" */
const WITHOUT_COLON: ReadonlyArray<[RegExp, MessageField]> = [
  [/^(?:salary|ctc|stipend)\s+(?=.*\d)(.+)$/i, 'pay'],
  [/^(?:experience|exp)\.?\s+(?=.*(?:\d|fresher))(.+)$/i, 'experience'],
  [/^age(?:\s+(?:limit|group))?\s+(?=.*\d)(.+)$/i, 'age'],
  [/^(?:job\s+)?location\s+(.+)$/i, 'place'],
  [/^(?:qualification|education)\s+(.+)$/i, 'education'],
  [/^(?:vacanc(?:y|ies)|openings?)\s+(\d.*)$/i, 'openings'],
];

/** Fields that hold text of any length */
const TEXT_FIELDS: ReadonlySet<MessageField> = new Set([
  'responsibilities',
  'requirements',
  'requirement',
  'profile',
  'benefits',
  'about',
  'venue',
  'address',
  'documents',
  'contact',
  'link',
]);

/** How long each value can be and still fit its field */
const MAX: Partial<Record<MessageField, number>> = {
  company: CONTENT_LIMITS.roleTitle,
  agency: CONTENT_LIMITS.roleTitle,
  title: CONTENT_LIMITS.roleTitle,
  industry: CONTENT_LIMITS.chip,
  reference: CONTENT_LIMITS.chip,
  department: CONTENT_LIMITS.chip,
  incentives: CONTENT_LIMITS.shortText,
  joining: CONTENT_LIMITS.shortText,
  bond: CONTENT_LIMITS.shortText,
  interviewMode: CONTENT_LIMITS.shortText,
  interviewRounds: CONTENT_LIMITS.shortText,
};

/** A line's label and what it says, when its label is one we know. */
function labelOf(line: string): { field: MessageField; value: string } | null {
  for (const at of line.matchAll(/\s*(?:[:：=]+\s*[-–—]*|[-–—]+)\s*/g)) {
    if (at.index > 45) break;
    const field = FIELDS.get(labelKey(line.slice(0, at.index)));
    if (field) return { field, value: line.slice(at.index + at[0].length).trim() };
  }
  for (const [pattern, field] of WITHOUT_COLON) {
    const value = pattern.exec(line)?.[1];
    if (value) return { field, value: value.trim() };
  }
  // A heading on its own: "*Job Description*"
  const alone = FIELDS.get(labelKey(line));
  return alone && HEADINGS.has(alone) ? { field: alone, value: '' } : null;
}

// ── Lines ─────────────────────────────────────────────────────────────

const LIST_MARK =
  /^\s*(?:[•·▪●◦‣➢➤►▸✔✓☑✅👉🔹🔸🔰⭐★☆➡→*\-–—]+|\(?\d{1,2}[.)](?!\d)|[①-⑳]|\d\u{20E3})\s*/u;
const EDGE_START = /^[\u{20E3}\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{So}\u{200D}|~_*]+/u;
const EDGE_END = /[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\p{So}\u{200D}|~_*]+$/u;
/**
 * WhatsApp's marks around words; web and email addresses stay as they are.
 * Each part is limited, so a long run of text can't take long to read.
 */
const MARKS =
  /((?:https?:\/\/|www\.)\S+|[^\s@]{1,64}@\S{1,255}|\b[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}\/\S*)|(^|[^\p{L}\p{N}])[*_~]+(?=\S)|(\S)[*_~]+(?![\p{L}\p{N}])/gu;

interface Line {
  /** Which line of the message it's on: a long one is read a sentence at a time */
  row: number;
  /** As it was written, for the introduction */
  text: string;
  /** Without its list mark, emoji and WhatsApp formatting, for reading */
  words: string;
  /** It's a point in a list */
  point: boolean;
}

const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/** Where a sentence ends: not after "Pvt.", "Rs.", "No." or an initial */
const SENTENCE_END =
  /(?<!\b(?:pvt|ltd|rs|mr|mrs|ms|dr|no|nos|st|exp|min|max|approx|etc|co|inc|dept|ph|mob|tel|[a-z]))(?<=[.!?।])\s+(?=[\p{Lu}\p{Lo}\p{N}])/giu;

/** A line, or each sentence of a long one with no label */
function readLines(text: string, row: number): Line[] {
  const whole = readLine(text, row);
  if (text.length <= 90 || labelOf(whole.words)) return [whole];
  return text.split(SENTENCE_END).map((sentence) => readLine(sentence, row));
}

function readLine(text: string, row: number): Line {
  // "*Salary*" is bold, and "* Salary" is a point
  const point = LIST_MARK.test(text) && !/^\s*[*_~]+[\p{L}\p{N}]/u.test(text);
  const bare = (point ? text.replace(LIST_MARK, '') : text)
    .replace(
      MARKS,
      (_m, whole?: string, before?: string, after?: string) =>
        whole ?? `${before ?? ''}${after ?? ''}`
    )
    .trim();
  const words = bare
    .replace(EDGE_START, '')
    // A link can end in one of these
    .replace(/(?:\/\/|www\.|\w\/)\S*$/i.test(bare) ? /\s+$/ : EDGE_END, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { row, text, words, point };
}

/** Longer than this, a line is text: only its contacts and links are read */
const LONG_LINE = 400;

/**
 * Lines that only announce the post: "URGENT HIRING!!", "Hiring Alert". The
 * space between two words can match in only one way: in two, each extra word
 * would double the time.
 */
const BANNER =
  /^(?:(?:very|most)\s+)?(?:(?:urgent(?:ly)?|immediate|mega|bulk|direct|new|big|great|latest|job|golden|we\s+are|we['’]re|now|currently)(?:\s*[-:!]\s*|\s+))*(?:hiring|requirements?|required|vacanc(?:y|ies)|openings?|recruitment|jobs?|opportunit(?:y|ies))\s*(?:alert|now|open|drive|update|post|available|here|notification)?s?(?:\s+for\s+(?:multiple|various|following|below|different|many)(?:\s+\w+)?)?[\s!.,:*-]*$/i;
const HIRING_FOR =
  /^(?:(?:very\s+)?urgent(?:ly)?\s*[-:!]*\s*)?(?:(?:we\s+are|we['’]re|now|currently|immediately?)\s+)*(?:hiring|required?|requirements?|recruiting|looking|wanted|needed|openings?|vacanc(?:y|ies)|job\s+(?:opening|vacancy)s?)\s*(?:alert\s*)?[-:!|]*\s*(?:for|of)?\s*[-:|]?\s*(.+)$/i;
const IS_HIRING =
  /^(.{2,80}?)\s+(?:is|are)\s+(?:(?:now|urgently|currently|immediately)\s+)*(?:hiring|recruiting|looking\s+for)\b\s*(?:for|a|an)?\s*[-:!]*\s*(.*)$/i;
/** "Walk-in interview for Telecallers", "Mega walk-in drive: Sales Executive" */
const WALK_IN_FOR =
  /^(?:(?:mega|direct|urgent|open|today(?:['’]s)?)\s+)?walk[\s-]?in(?:s|\s+interviews?|\s+drive)?\s*(?:for|[-:–])\s*(.+)$/i;
const OURSELVES = /^(?:we|our\s+(?:company|team|organi[sz]ation))$/i;
/** Said instead of a company's name */
const NO_NAME =
  /^(?:our\s+client|(?:an?|one\s+of)\b.*|reputed\b.*|leading\b.*|top\b.*|mnc|confidential|not\s+disclosed|client|company)$/i;
const COMPANY_END =
  /\b(?:pvt\.?|private|ltd\.?|limited|llp|inc\.?|corp(?:oration)?|solutions?|services?|industries|technolog(?:y|ies)|enterprises?|group|hospitals?|school|college|academy|bank|finance|foundation|consultants?|associates|traders?|motors|foods?|pharma|textiles|company|co\.)\b\.?/i;

// ── Roles ─────────────────────────────────────────────────────────────

/** Roles that Indian messages name without an ordinary role word */
const MORE_ROLES: ReadonlySet<string> = new Set(
  (
    'boy boys girl girls faculty hr watchman sweeper telecalling telesales maid bouncer gda anm ' +
    'gnm steno typist gunman crew captain tl bdo cse cre cca dto salesgirl salesboy salesmen ' +
    'saleswoman housekeeping receptionist iti cnc vmc compounder commi commis'
  ).split(' ')
);
const ROLE_PHRASE =
  /\b(?:data\s+entry|back\s+office|front\s+office|(?:field\s+)?sales|security|delivery|accounts|billing|marketing)$/i;
/** Words of a sentence, not a role's name */
const SENTENCE =
  /\b(?:with|the|to|from|by|will|should|must|your|our|you|we|have|has|be|on|an?|is|are|who|can|not|please|contact|apply|salary|interview)\b/i;

const isRoleWord = (word: string): boolean =>
  ROLE_WORDS.has(word) ||
  MORE_ROLES.has(word) ||
  (word.endsWith('s') && ROLE_WORDS.has(word.slice(0, -1)));

/** Whether a short text reads as a role's name: "Field Sales Executive (Female)". */
export function looksLikeRole(text: string): boolean {
  const name = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name || name.length > 80 || SENTENCE.test(name)) return false;
  const words = name.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  if (words.length === 0 || words.length > 8) return false;
  return words.some(isRoleWord) || ROLE_PHRASE.test(name);
}

/** The parts of "Accountant (2 posts) - 20k-25k | Indore", its name first */
function roleParts(text: string): string[] {
  const inside: string[] = [];
  const outside = text.replace(/[([]([^)\]]*)[)\]]/g, (_m, part: string) => {
    inside.push(part);
    return ' | ';
  });
  return [
    // A dash inside a range ("20k - 25k") isn't between two parts
    ...outside.split(/\s*[|;:•]\s*|,\s+|(?<!\d\s?k?\s*)\s+[-–—]+\s+|(?<=\p{L}{2})[-–—]+(?=\d)/iu),
    ...inside.flatMap((part) => part.split(/[,;|]/)),
  ]
    .map((part) => part.replace(/^[\s.\-–—]+|[\s.\-–—]+$/g, ''))
    .filter(hasWords);
}

const nameOf = (text: string): string =>
  text.length > LONG_LINE ? '' : (roleParts(text)[0] ?? '');
/** "Relationship Managers" and "Relationship Manager" are one role */
const oneName = (title = ''): string => title.toLowerCase().replace(/s$/, '');
/** Its name without "in Indore" or "for our plant" */
const roleOnly = (text: string): string =>
  nameOf(text).replace(/\s+(?:in|at|for|with|@)\s.*$/i, '');

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  value === false ||
  (Array.isArray(value) && value.length === 0);

/** Fill in what's still empty. False: none of it was. */
function merge(into: RolePart, part: RolePart): boolean {
  let took = false;
  for (const [key, value] of Object.entries(part) as Array<[keyof RolePart, never]>) {
    if (isEmpty(value) || !isEmpty(into[key])) continue;
    into[key] = value;
    took = true;
  }
  return took;
}

/** One piece of a role's line, read as whatever it looks like. */
function readPart(text: string): Reading {
  if (looksLikePay(text)) return readPay(text);
  if (looksLikeExperience(text)) return readExperience(text);
  const openings = readOpenings(text, 'bare');
  if (openings !== null) return { part: { openings }, whole: true };
  for (const read of [readGender, readWorkMode, readJobType]) {
    const found = read(text);
    if (found.whole) return found;
  }
  if (/\bshift\b/i.test(text)) return readShift(text);
  if (looksLikeEducation(text)) return readEducation(text);
  if (looksLikePlace(text)) return readPlaceList(text);
  return { part: {}, whole: false };
}

const COUNT_IN_NAME =
  /[-–—,]?\s*\b\d{1,5}\s*\+?\s*(?:nos?\.?|openings?|vacanc(?:y|ies)|positions?|posts?)(?![a-z])\.?/i;

const AFTER_NAME = /^(.+?)\s+(?:in|at|for|with|@)\s+(.+?)[\s.!]*$/i;
/** "Driver needed", "Telecallers urgently required" */
const WANTED_AFTER =
  /\s+(?:(?:urgently|immediately)\s+)?(?:needed|required|wanted)(?:\s+(?:urgently|immediately|now|asap))?[\s.!]*$/i;

/** A role from a line that names one, with whatever else the line says about it. */
function readRole(text: string, companyName: string): Reading & { company: string } {
  const [name = '', ...pieces] = roleParts(text);
  // "Telecaller 10 nos": the number isn't part of its name
  const openings = readOpenings(name);
  let bare = name.replace(COUNT_IN_NAME, '').trim();
  let whole = true;
  let company = '';
  const part: RolePart = {};
  // "Delivery Boys in Indore", "Accountant at ABC Pvt Ltd", and what isn't a name
  const [, role = '', after = ''] = AFTER_NAME.exec(bare) ?? [];
  if (looksLikeRole(role)) {
    if (looksLikePlace(after)) merge(part, readPlaceList(after).part);
    else if (COMPANY_END.test(after) && !SENTENCE.test(after)) company = after;
    else if (SENTENCE.test(after) || after.split(' ').length > 3) whole = false;
    if (!whole || company || part.places) bare = role;
  }
  bare = bare.replace(WANTED_AFTER, '') || bare;
  const title = readTitle(bare, { companyName });
  // Longer than any name: it's a sentence, so it stays as one too
  if (bare.length > 90) whole = false;
  part.title = (title.title || bare).slice(0, CONTENT_LIMITS.roleTitle);
  merge(part, {
    openings,
    places: title.places.map((p) => [p.city, p.state].filter(Boolean).join(', ')),
    experienceMin: title.experience?.min ?? null,
    experienceMax: title.experience?.max ?? null,
    workMode: title.workMode,
    jobType: title.jobType,
  });
  for (const piece of pieces) {
    const found = readPart(piece);
    const more = part.places && found.part.places;
    // "Accountant - Indore, Bhopal" has two places
    if (more) part.places = [...new Set([...part.places!, ...found.part.places!])];
    const took = merge(part, found.part) || more;
    if (!found.whole || (!took && Object.keys(found.part).length > 0)) whole = false;
  }
  return { part, whole, company };
}

/** Several roles named in one line, when every part of it names one. */
function roleNames(value: string): string[] {
  const names = value
    .split(/,|\s\|\s/)
    .map((name) => name.trim())
    .filter(hasWords);
  return names.length > 1 && names.every((name) => looksLikeRole(nameOf(name))) ? names : [value];
}

// ── Contacts and links ────────────────────────────────────────────────

const LINK =
  /\b(?:https?:\/\/|www\.)[^\s<>"'*)\]]+|\b(?:forms\.gle|bit\.ly|tinyurl\.com|lnkd\.in|rb\.gy|cutt\.ly)\/[^\s<>"'*)\]]+/gi;
/** `search` starts from the beginning each time, and `test` wouldn't with this pattern */
const hasLink = (text: string): boolean => text.search(LINK) !== -1;
const MAP_LINK = /google\.[a-z.]+\/maps|maps\.(?:app\.goo\.gl|google)|goo\.gl\/maps|g\.co\/kgs/i;
const GROUP_LINK = /chat\.whatsapp\.com|whatsapp\.com\/channel|t\.me\/(?!\+?\d)/i;
const LINK_WORDS =
  /\b(?:apply|here|now|link|online|click|below|on|at|this|register|registration|form|google|fill|job|location|maps?|through|via|using|please|kindly|interested|send|directions?)\b/gi;
const FOR_APPLYING = /\b(?:apply|register|registration|form|fill)\b/i;

/** What a contact line can say besides who and how, without telling anyone anything more */
const CONTACT_WORDS =
  /\b(?:contacts?|call|whats\s?app|message|msg|dm|ping|text|phone|mobile|mob|ph|tel|numbers?|nos?|hr|team|person|details?|us|me|him|her|at|on|via|through|e-?mail|mails?|ids?|your|their|updated|share|send|drop|forward|cvs?|resumes?|bio\s?data|interested|candidates?|kindly|please|plz|pls|directly|now|below|given|this|more|info|information|quer(?:y|ies)|name|mr|mrs|ms|miss|sir|madam|and|or|also|for|can|may|to|the|with|of|only)\b\.?/gi;
/** Never somebody's name, even with a capital letter */
const NOT_A_NAME =
  /\b(?:manager|recruiter|executive|between|timings?|time|am|pm|today|tomorrow|till|after|before|only|walk|interview|salary|location|address|office|jobs?|company|urgent|required|hiring|apply|link|click|join|group|available|days?|working|monday|saturday|sunday|immediately|anytime|subject|mention|photo|regards|thanks|thank|consultancy|consultants?|pvt|ltd|services?|solutions?)\b/gi;
const NAME = /(?<!\p{L})\p{Lu}[\p{L}\p{M}]+(?:\s+\p{Lu}[\p{L}\p{M}]*\.?){0,2}/u;

/** After somebody's name, what they do: "Ravi Kumar, HR Manager", "Priya (Recruiter)" */
const THEIR_JOB =
  /^[\s,(|/–-]{1,4}((?:(?:sr|senior|asst|assistant|deputy)\.? )?(?:(?:hr|admin|recruitment|hiring|talent acquisition|branch|plant|store|office|general|operations|project|area|unit) )?(?:manager|executive|recruiter|head|lead|officer|director|owner|founder|consultant|supervisor|specialist)|hr)\b[\s).:,–-]*$/i;

const jobAfter = (text: string, name: string): string =>
  THEIR_JOB.exec(text.slice(text.indexOf(name) + name.length))?.[1] ?? '';

/** Somebody's name in a few words, or ''. */
function nameIn(text: string): string {
  const left = text
    .replace(CONTACT_WORDS, ' | ')
    .replace(NOT_A_NAME, ' | ')
    .replace(/[^\p{L}\p{M}\s.|]+/gu, ' | ');
  const name = NAME.exec(left)?.[0].trim() ?? '';
  const isOne = name && !looksLikePlace(name) && !looksLikeRole(name) && !COMPANY_END.test(name);
  return isOne ? name : '';
}

interface Person {
  name: string;
  /** What's said next to their name */
  near: string;
  found: FoundContact[];
}

/**
 * Whose the numbers and emails on a line are. When it names several people,
 * each person's follow their name. They come before it when the line starts
 * with one and ends with a name: "98765 43210 (Priya), 98765 43211 (Rahul)".
 * `gaps` is what's before, between and after them.
 */
function peopleIn(gaps: string[], found: FoundContact[]): Person[] {
  const names = gaps.map(nameIn);
  const named = gaps.flatMap((_gap, i) => (names[i] ? [i] : []));
  if (new Set(named.map((i) => names[i])).size < 2) {
    return [{ name: names[named[0]] ?? '', near: gaps.join(' '), found }];
  }
  const namesLast = !names[0] && names[names.length - 1] !== '';
  const people = new Map<number, Person>();
  found.forEach((one, i) => {
    const gap = (namesLast ? named.find((n) => n > i) : named.filter((n) => n <= i).pop()) ?? -1;
    const person = people.get(gap) ?? { name: names[gap] ?? '', near: gaps[gap] ?? '', found: [] };
    person.found.push(one);
    people.set(gap, person);
  });
  return [...people.values()];
}

/**
 * Who a line says to contact, and whether it says anything more. Each extra
 * number or email of someone's is a contact of its own, under their name.
 * `label` is what came before the line ("WhatsApp:").
 */
function readContact(line: string, label = ''): { contacts: Contact[]; whole: boolean } | null {
  const found = findContacts(line);
  if (found.length === 0) return null;
  const said = `${label} ${line}`;
  const chat = /\bwhats\s?app\b|\bwa\b/i.test(said);
  const call = !chat || /\b(?:call|phone|mobile|mob|ph|tel|contact)\b/i.test(said);
  const gaps = found.map(({ index }, i) => line.slice(i === 0 ? 0 : found[i - 1].end, index));
  gaps.push(line.slice(found[found.length - 1].end));

  let rest = gaps.join(' ');
  const contacts = peopleIn(gaps, found).flatMap((person): Contact[] => {
    const all = { phone: [] as string[], whatsapp: [] as string[], email: [] as string[] };
    for (const { text } of person.found) {
      const value = contactValue(text);
      if (!value) continue;
      if (value.kind === 'EMAIL') all.email.push(value.value);
      else if (isWhatsAppLink(text)) all.whatsapp.push(value.value);
      else {
        if (call) all.phone.push(value.value);
        if (chat) all.whatsapp.push(value.value);
      }
    }
    const { name, near } = person;
    const job = name && jobAfter(near, name);
    const title = job || (/\bhr\b/i.test(`${label} ${near}`) ? 'HR' : '');
    rest = rest.replace(name || /(?!)/, ' ').replace(job || /(?!)/, ' ');
    const who: Contact = name ? { name, ...(title ? { title } : {}) } : {};
    const count = Math.max(...Object.values(all).map((values) => values.length));
    return Array.from({ length: count }, (_, i): Contact => {
      const contact = { ...who };
      for (const key of ['phone', 'whatsapp', 'email'] as const) {
        if (all[key][i]) contact[key] = all[key][i];
      }
      return contact;
    });
  });
  return { contacts, whole: !LEFT_OVER.test(rest.replace(CONTACT_WORDS, ' ')) };
}

// ── The whole message ─────────────────────────────────────────────────

const WALK_IN = /\bwalk[\s-]?ins?\b/i;
const NO_WALK_IN = /\b(?:no|not\s+a)\s+walk[\s-]?ins?\b/i;
const WEEKDAY = /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:\b|[a-z]*day\b)|\b(?:daily|every\s?day)\b/i;
const WHEN_WORDS =
  /\b(?:walk[\s-]?ins?|interviews?|drive|date|time|timings?|on|from|to|till|until|between|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|daily|every\s?day|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|am|pm|a\.m\.?|p\.m\.?|st|nd|rd|th)\b|\d+(?:st|nd|rd|th|am|pm)?/gi;

/** Whether the date and time fields say everything a line about a walk-in does. */
function saysOnlyWhen(text: string, now: Date): boolean {
  if (!onlyHas(text, WHEN_WORDS)) return false;
  const read = readWalkIn([`Walk-in interview date: ${text}`], now);
  if (WEEKDAY.test(text) && !read?.from) return false;
  return !/\d/.test(text) || Boolean(read?.from || read?.timeFrom);
}

export interface MessageContext {
  now?: Date;
  /** For the skills a message names without a "Skills:" line */
  skills?: SkillsDictionary | null;
  /** The labels in Settings: only these are added */
  labels?: readonly string[];
}

/** Reads one message. A class, because each line depends on the ones before it. */
class MessageReader {
  private readonly lines: Line[];
  /** It's about an interview people go to, so a date or address is for that */
  private readonly forInterview: boolean;

  private readonly roles: RolePart[] = [];
  /** The role that details belong to; null: every role */
  private current: RolePart | null = null;
  private readonly shared: RolePart = {};
  private readonly points: Record<PointsField, Map<RolePart, string[]>> = {
    responsibilities: new Map(),
    requirements: new Map(),
    benefits: new Map(),
  };
  /** There are more roles than a post can have: the rest stays as text */
  private full = false;

  private readonly rest: Array<{ row: number; text: string }> = [];
  private readonly contacts: Contact[] = [];
  /** "Contact person: Priya", until a line with her number comes */
  private person: { name: string; title: string; line: Line } | null = null;
  private readonly when: string[] = [];

  private companyName = '';
  private companyHidden = false;
  private applyBy: string | null = null;
  private applyUrl = '';
  private mapUrl = '';
  private website = '';
  private readonly once = new Map<MessageField, string>();
  private readonly lists: Record<TextList, string[]> = { about: [], venue: [], documents: [] };

  constructor(
    private readonly message: string,
    private readonly ctx: MessageContext,
    private readonly now: Date
  ) {
    this.lines = message.split('\n').flatMap(readLines);
    this.forInterview = /\bwalk[\s-]?ins?\b|\binterview\b|\bvenue\b/i.test(message);
  }

  read(): CommunityContent {
    this.readLines();
    return this.result();
  }

  // ── Putting things in their fields ──
  // Each says whether the fields now hold everything. If not, the line is kept.

  private setRole({ part, whole }: Reading): boolean {
    if (Object.keys(part).length === 0) return whole;
    return merge(this.current ?? this.shared, part) && whole;
  }

  private addRole(text: string, inList = false): boolean {
    const read = readRole(text, this.companyName);
    const { part } = read;
    if (!part.title) return false;
    const whole = read.whole && (!read.company || this.setCompany(read.company));
    // "Hiring Sales Executive", then "Position: Sales Executive". Two with
    // their own details are two roles ("Sales Executive" in two cities).
    const same = this.roles.find((r) => oneName(r.title) === oneName(part.title));
    if (same && (Object.keys(same).length === 1 || Object.keys(part).length === 1)) {
      merge(same, part);
      // One of them, not several: "Managers" was how they're said to be hiring
      if (part.title.length < (same.title ?? '').length) same.title = part.title;
      this.current = inList ? null : same;
      return whole;
    }
    if (this.roles.length >= CONTENT_LIMITS.roles) {
      this.full = true;
      return false;
    }
    this.roles.push(part);
    this.current = inList ? null : part;
    return whole;
  }

  private addRoles(value: string): boolean {
    const names = roleNames(value);
    return names.map((name) => this.addRole(name, names.length > 1)).every(Boolean);
  }

  private setCompany(value: string): boolean {
    if (this.companyName) return this.companyName.toLowerCase() === value.toLowerCase();
    if (NO_NAME.test(value)) {
      this.companyHidden = true;
      return false;
    }
    this.companyName = value.replace(/[.,!\s]+$/, '');
    this.companyHidden = false;
    return true;
  }

  /** The first value a field gets; another one stays in the introduction. */
  private setOnce(field: MessageField, value: string): boolean {
    if (this.once.has(field)) return false;
    this.once.set(field, value);
    return true;
  }

  private addPoint(field: PointsField, text: string): boolean {
    const target = this.current ?? this.shared;
    this.points[field].set(target, [...(this.points[field].get(target) ?? []), text]);
    return true;
  }

  private addItems(
    key: 'skills' | 'goodSkills' | 'languages' | 'certificates',
    value: string
  ): boolean {
    const items = listItems(value);
    const target = this.current ?? this.shared;
    const all = [...(target[key] ?? []), ...items];
    const most = key === 'skills' || key === 'goodSkills' ? CONTENT_LIMITS.chips : 15;
    target[key] = all.slice(0, most);
    // A long one is a sentence, which reads better where it was
    return all.length <= most && items.every((item) => item.length <= 60);
  }

  private addContact(line: string, label?: string): boolean {
    const read = readContact(line, label);
    if (!read) return false;
    if (this.person && !read.contacts.some((c) => c.name)) {
      const { name, title } = this.person;
      for (const contact of read.contacts) Object.assign(contact, { name }, title && { title });
      this.person = null;
    }
    const added = read.contacts.map((contact, i) => this.addOneContact(contact, i > 0));
    return added.every(Boolean) && read.whole;
  }

  private addOneContact(contact: Contact, another: boolean): boolean {
    const keys = ['phone', 'whatsapp', 'email'] as const;
    const known = this.contacts.find((c) => keys.some((k) => contact[k] && c[k] === contact[k]));
    if (known) {
      for (const key of Object.keys(contact) as Array<keyof Contact>) known[key] ??= contact[key];
      return true;
    }
    // "HR Priya: 98765…", then "Email: hr@abc.com", is one contact
    const last = this.contacts[this.contacts.length - 1];
    if (last && !another && !contact.name && keys.every((k) => !contact[k] || !last[k])) {
      Object.assign(last, contact);
      return true;
    }
    if (this.contacts.length >= CONTENT_LIMITS.contacts) return false;
    this.contacts.push(contact);
    return true;
  }

  private addLinks(line: string, forApplying: boolean): boolean {
    const links = line.match(LINK) ?? [];
    let placed = links.length > 0;
    for (const link of links) {
      const url = link.replace(/[.,;:!?]+$/, '');
      if (GROUP_LINK.test(url) || isContactLink(url)) placed = false;
      else if (MAP_LINK.test(url) && !this.mapUrl) this.mapUrl = url;
      else if (forApplying && !MAP_LINK.test(url) && !this.applyUrl) this.applyUrl = url;
      else placed = false;
    }
    return placed && onlyHas(line, LINK, LINK_WORDS);
  }

  private addWhen(kind: 'date' | 'time', value: string): boolean {
    this.when.push(`Walk-in ${kind === 'date' ? 'interview date' : 'time'}: ${value}`);
    return saysOnlyWhen(value, this.now);
  }

  /** Put what a labelled line says in its field. */
  private place(field: MessageField, value: string, line: Line, below = false): boolean {
    const target = this.current ?? this.shared;
    switch (field) {
      case 'company':
        return this.setCompany(value);
      case 'agency':
      case 'industry':
      case 'reference':
      case 'interviewMode':
      case 'interviewRounds':
        return this.setOnce(field, value);
      case 'website': {
        const link = value.match(LINK)?.[0];
        if (!link || this.website) return false;
        this.website = link;
        return onlyHas(value, LINK);
      }
      case 'about':
      case 'documents':
        this.lists[field].push(value);
        return true;
      case 'venue':
      case 'address':
        if (field === 'address' && !this.forInterview) return false;
        this.lists.venue.push(value);
        return true;
      case 'applyBy': {
        const day = dayIn(value, this.now);
        if (!day || this.applyBy) return false;
        this.applyBy = day;
        return onlyHas(value, WHEN_WORDS);
      }
      case 'interview':
        if (looksLikeRole(nameOf(value))) return this.addRoles(value);
        return readWalkIn([`Walk-in interview date: ${value}`], this.now)?.from
          ? this.addWhen('date', value)
          : this.setOnce('interviewMode', value);
      case 'date':
        // "Walk-in interview: Telecallers"
        if (looksLikeRole(nameOf(value))) return this.addRoles(value);
        return this.forInterview && this.addWhen('date', value);
      case 'time':
        return this.forInterview ? this.addWhen('time', value) : this.setRole(readShift(value));

      case 'contact': {
        const label = line.words.slice(0, line.words.length - value.length);
        if (findContacts(value).length > 0) return this.addContact(value, label);
        const name = value.length <= 80 ? nameIn(value) : '';
        const job = name && jobAfter(value, name);
        const others = value.replace(name, ' ').replace(job, ' ');
        if (!name || !onlyHas(others, CONTACT_WORDS) || this.person) return false;
        this.person = { name, title: job || (/\bhr\b/i.test(line.words) ? 'HR' : ''), line };
        return true;
      }
      case 'link':
        return hasLink(value) ? this.addLinks(line.words, true) : this.addContact(value);
      case 'mapLink':
        return this.addLinks(line.words, false);

      case 'title':
      case 'wanted': {
        // "Posts: 5"
        if (/^\d{1,5}\b(?!\s*[-–/]\s*\d)/.test(value) && !looksLikeRole(nameOf(value))) {
          return this.place('openings', value, line);
        }
        const isRole = looksLikeRole(nameOf(value));
        // "Required: good English" isn't a role, but "Position: …" always is
        if (!isRole && (field === 'wanted' || SENTENCE.test(nameOf(value)))) return false;
        return this.addRoles(value);
      }
      case 'openings': {
        const openings = readOpenings(value, 'label');
        if (openings === null) return looksLikeRole(nameOf(value)) && this.addRoles(value);
        // For several roles this is the total, which no one role has
        if (!this.current && this.roles.length > 1) return false;
        return this.setRole({
          part: { openings },
          whole: onlyHas(
            value,
            /\d[\d,]*|\b(?:nos?|openings?|posts?|positions?|vacanc(?:y|ies)|seats?|candidates?|total)\b/gi
          ),
        });
      }
      case 'profile':
      case 'requirement':
        if (!below && looksLikeRole(nameOf(value))) return this.addRoles(value);
        if (field === 'requirement' && !below && readOpenings(value, 'bare') !== null) {
          return this.place('openings', value, line);
        }
        return this.addPoint(field === 'profile' ? 'responsibilities' : 'requirements', value);
      case 'responsibilities':
      case 'requirements':
      case 'benefits':
        return this.addPoint(field, value);

      case 'place': {
        const read = readPlaceList(value);
        if (!below) return this.setRole(read);
        // Each line under "Locations" adds to them
        target.places = [...new Set([...(target.places ?? []), ...(read.part.places ?? [])])];
        merge(target, { workMode: read.part.workMode ?? null });
        return read.whole;
      }
      case 'pay':
        return this.setRole(readPay(value));
      case 'experience':
        return this.setRole(readExperience(value));
      case 'education':
        return this.setRole(readEducation(value));
      case 'age':
        return this.setRole(readAge(value));
      case 'gender':
        return this.setRole(readGender(value));
      case 'shift':
        return this.setRole(readShift(value));
      case 'licence':
        return this.setRole(readLicence(value));
      case 'jobType':
      case 'workMode': {
        const reads =
          field === 'jobType' ? [readJobType, readWorkMode] : [readWorkMode, readJobType];
        const found = reads.map((read) => read(value)).find((r) => Object.keys(r.part).length > 0);
        return found ? this.setRole(found) : false;
      }
      case 'skills':
      case 'goodSkills':
      case 'languages':
      case 'certificates':
        return this.addItems(field, value);
      case 'incentives':
      case 'joining':
      case 'bond':
      case 'department':
        return merge(target, { [field]: value } as RolePart);
      case 'accommodation':
        if (/\b(?:no|not)\b/i.test(value)) return false;
        merge(target, { accommodation: true });
        return /^(?:yes|free|provided|available)(?:\s+(?:accommodation|by\s+(?:the\s+)?company))?\.?$/i.test(
          value
        );
      case 'travel':
        if (/\b(?:no|not)\b/i.test(value)) return false;
        merge(target, { travel: true });
        return /^(?:yes|required)\.?$/i.test(value);
    }
  }

  private put(field: MessageField, value: string, line: Line, below = false): void {
    const readable = value.length <= LONG_LINE || TEXT_FIELDS.has(field);
    const placed = readable && this.place(field, value, line, below);
    if (!placed || value.length > (MAX[field] ?? Infinity)) this.keep(line);
  }

  /** A line that isn't all in the fields goes in the introduction. */
  private keep({ row, text }: Pick<Line, 'row' | 'text'>): void {
    this.rest.push({ row, text });
  }

  /** Text that was going in a field, as a line of its own */
  private keepText(text: string): void {
    this.keep({ row: -1 - this.rest.length, text });
  }

  /** Whether the next line is a detail ("Salary: …"), so this one heads its own part */
  private detailsFollow(i: number): boolean {
    const next = this.lines.slice(i + 1).find((line) => hasWords(line.words));
    return Boolean(next && labelOf(next.words));
  }

  // ── Going through the lines ──

  /** Where a list of roles that starts here ends: most of its lines name one. */
  private rolesUntil(start: number): number {
    let end = start;
    let named = 0;
    for (; end < this.lines.length; end++) {
      const { point, words } = this.lines[end];
      if (!point || !words || words.length > LONG_LINE) break;
      if (labelOf(words) || findContacts(words).length > 0) break;
      const name = nameOf(words);
      if (name.length > 70) break;
      if (looksLikeRole(name)) named += 1;
    }
    const count = end - start;
    return count >= 2 && named * 2 >= count ? end : start;
  }

  private readLines(): void {
    /** The heading that the lines below it belong to */
    let under: { field: MessageField; started: boolean; inline: boolean } | null = null;
    const keep = (line: Line) => this.keep(line);
    let gap = false;

    for (let i = 0; i < this.lines.length; i++) {
      const line = this.lines[i];
      if (!hasWords(line.words)) {
        // An empty line, or a row of dashes or emoji
        if (!line.text) gap = true;
        continue;
      }
      const afterGap = gap;
      gap = false;

      if (this.full) {
        if (!this.addContact(line.words)) keep(line);
        continue;
      }

      const labelled = labelOf(line.words);
      if (labelled) {
        const { field, value } = labelled;
        // A new part after a role's own details is for every role
        if (afterGap && this.current && this.roles.length > 1) {
          if (Object.keys(this.current).length > 1) this.current = null;
        }
        under = HEADINGS.has(field) ? { field, started: value !== '', inline: value !== '' } : null;
        if (value) this.put(field, value, line);
        continue;
      }

      if (under) {
        const { field, started, inline } = under;
        const goesOn =
          // Straight under its heading, or the first line after it
          ((!afterGap || !started) && (!inline || line.point || this.carriesOn(i, field))) ||
          (line.point && LONG_LISTS.has(field));
        if (goesOn) {
          const first = !under.started;
          under.started = true;
          if (NAMES_ROLES.has(field)) {
            const end = this.rolesUntil(i);
            if (end > i) {
              this.addRoleLines(i, end);
              i = end - 1;
              continue;
            }
            if (looksLikeRole(nameOf(line.words)) && !LONG_LISTS.has(field)) {
              // One role, with its details below it, or one of a list of them
              if (!this.addRole(line.words, !(first && this.detailsFollow(i)))) keep(line);
              continue;
            }
          }
          const contact = findContacts(line.words).length > 0 && !line.point;
          if (field === 'contact' ? contact : !contact && !this.isNewPart(field, line)) {
            this.put(field, line.words, line, true);
            continue;
          }
        }
        under = null;
      }

      if (line.words.length > LONG_LINE) {
        this.addContact(line.words);
        keep(line);
        continue;
      }
      if (BANNER.test(line.words)) continue;
      const end = this.rolesUntil(i);
      if (end > i) {
        this.addRoleLines(i, end);
        i = end - 1;
        continue;
      }
      if (!this.readPlainLine(line, i, afterGap)) keep(line);
    }
  }

  private addRoleLines(from: number, to: number): void {
    for (const line of this.lines.slice(from, to)) {
      if (!this.addRole(line.words, true)) this.keep(line);
    }
  }

  /** An address or a list that goes on after the line its label was on */
  private carriesOn(i: number, field: MessageField): boolean {
    const before = this.lines[i - 1]?.words ?? '';
    if (/,$/.test(before)) return true;
    const address = field === 'venue' || field === 'address';
    const { words } = this.lines[i];
    return address && words.length <= 80 && !SENTENCE.test(words) && !BANNER.test(words);
  }

  /** A line that can't belong to the heading above it */
  private isNewPart(field: MessageField, line: Line): boolean {
    if (LONG_LISTS.has(field)) return false;
    // Only roles go under a heading for them, and only places under theirs
    if (NAMES_ROLES.has(field)) return true;
    if (field === 'place') return !looksLikePlace(line.words) && !line.point;
    return IS_HIRING.test(line.words) || hasLink(line.words);
  }

  /** A line with no label. False: it stays in the introduction. */
  private readPlainLine(line: Line, i: number, afterGap: boolean): boolean {
    const { words } = line;

    const found = findContacts(words);
    if (found.length > 0) {
      if (this.addContact(words)) return true;
      // "Hiring Telecallers in Indore, call 98765 43210" names a role too
      const before = words.slice(0, found[0].index < 0 ? undefined : found[0].index);
      this.readHiring(
        before.replace(/[\s,.;-]+\b(?:call|contact|whats\s?app|send|share|mail|e-?mail)\b.*$/i, '')
      );
      return false;
    }
    const hiring = this.readHiring(words);
    if (hiring !== null) return hiring;

    if (hasLink(words)) {
      // "Apply here:", with the link on the next line
      return this.addLinks(words, FOR_APPLYING.test(`${this.lines[i - 1]?.words ?? ''} ${words}`));
    }
    if (WALK_IN.test(words) || (this.forInterview && /\binterview\b/i.test(words))) {
      this.when.push(words);
      return saysOnlyWhen(words, this.now);
    }

    // A role's name on its own line, with its details below
    const heads = (afterGap || this.roles.length === 0) && words.length <= 70;
    if (heads && looksLikeRole(nameOf(words)) && this.detailsFollow(i)) {
      return this.addRole(words);
    }

    // A detail on its own: "Fresher can apply", "15k to 20k per month"
    if (words.length <= 80) {
      const detail = readPart(words);
      if (Object.keys(detail.part).length > 0 && !detail.part.openings) return this.setRole(detail);
    }

    // The company's name on its own, near the top
    return (
      !this.companyName &&
      i < 6 &&
      words.length <= 80 &&
      COMPANY_END.test(words) &&
      !SENTENCE.test(words) &&
      this.setCompany(words)
    );
  }

  /** "ABC Pvt Ltd is hiring…", "Required Delivery Boys in Indore". Null: it's neither. */
  private readHiring(words: string): boolean | null {
    const hiring = IS_HIRING.exec(words);
    if (hiring) {
      const [, who, what] = hiring;
      const named = OURSELVES.test(who) || this.setCompany(who);
      if (!hasWords(what)) return named;
      return looksLikeRole(roleOnly(what)) && this.addRoles(what) && named;
    }
    const wanted = (HIRING_FOR.exec(words) ?? WALK_IN_FOR.exec(words))?.[1];
    return wanted && looksLikeRole(roleOnly(wanted)) ? this.addRoles(wanted) : null;
  }

  // ── The result ──

  private result(): CommunityContent {
    const { roles, shared, points, message } = this;
    if (this.person) this.keep(this.person.line);

    const hasDetails =
      Object.values(shared).some((value) => !isEmpty(value)) ||
      Object.values(points).some((lists) => lists.size > 0);
    if (roles.length === 0 && hasDetails) roles.push({});

    // What's said for every role, where a role doesn't say its own
    const several = roles.length > 1;
    if (several && shared.openings) this.keepText(`Total openings: ${shared.openings}`);
    // Text too long for a role's field stays as it was
    for (const lists of Object.values(points)) {
      for (const [target, texts] of lists) {
        // A role can have its own points and the ones for every role
        if (pointsHtml(texts).length <= CONTENT_LIMITS.roleHtml / 2) continue;
        texts.forEach((text) => this.keepText(text));
        lists.delete(target);
      }
    }
    for (const role of roles) {
      merge(role, several ? { ...shared, openings: null } : shared);
      for (const field of ['responsibilities', 'requirements', 'benefits'] as const) {
        const own = points[field].get(role) ?? [];
        role[field] = pointsHtml([...own, ...(points[field].get(shared) ?? [])]);
      }
    }

    // A single role's text can name its skills without a list of them
    const [only] = roles;
    if (only && !several && this.ctx.skills && isEmpty(only.skills)) {
      const title = (only.title ?? '').toLowerCase();
      const texts = [...points.requirements.values(), ...points.responsibilities.values()].flat();
      only.skills = extractSkills(this.ctx.skills, texts)
        .filter((skill) => !title.includes(skill.toLowerCase()))
        .slice(0, 10);
    }

    const saidWalkIn = WALK_IN.test(message) && !NO_WALK_IN.test(message);
    const when =
      saidWalkIn || this.when.length > 0
        ? readWalkIn(['Walk-in interview', ...this.when], this.now)
        : null;
    const venue = this.text('venue', 400) || (when?.venue ?? '');
    const on = !NO_WALK_IN.test(message) && (Boolean(when) || venue !== '');
    const documents = this.text('documents', 600);
    if (!on) {
      // These only show with a walk-in
      if (documents) this.keepText(`Documents: ${documents}`);
      if (this.mapUrl) this.keepText(this.mapUrl);
    }

    return contentSchema.parse({
      type: 'REQUIREMENT',
      labels: this.labels(saidWalkIn),
      contacts: this.contacts,
      requirement: {
        companyName: this.companyName,
        companyHidden: this.companyHidden,
        industry: this.once.get('industry'),
        about: this.text('about', CONTENT_LIMITS.about),
        website: this.website,
        agencyName: this.once.get('agency'),
        roles,
        walkIn: {
          on,
          from: when?.from ?? null,
          to: when?.to ?? null,
          timeFrom: when?.timeFrom,
          timeTo: when?.timeTo,
          venue,
          mapUrl: on ? this.mapUrl : '',
          documents: on ? documents : '',
        },
        interviewMode: this.once.get('interviewMode'),
        interviewRounds: this.once.get('interviewRounds'),
        applyUrl: this.applyUrl,
        applyBy: this.applyBy,
        reference: this.once.get('reference'),
      },
      // Last, so it has everything that wasn't placed
      body: this.introduction(),
    });
  }

  /** What's kept, with the sentences of one line back together, as HTML */
  private introduction(): string {
    const lines: string[] = [];
    this.rest.forEach(({ row, text }, i) => {
      if (i > 0 && this.rest[i - 1].row === row) lines[lines.length - 1] += ` ${text}`;
      else lines.push(text);
    });
    const text = lines.join('\n');
    const html = chatHtml(text);
    return html.length <= CONTENT_LIMITS.bodyHtml ? html : plainHtml(text, CONTENT_LIMITS.bodyHtml);
  }

  /** Lines that go in one field, or in the introduction when they're too long for it. */
  private text(list: TextList, max: number): string {
    const all = this.lists[list].join('\n');
    if (all.length <= max) return all;
    this.lists[list].forEach((text) => this.keepText(text));
    this.lists[list] = [];
    return '';
  }

  /** The labels it earns, of the ones Settings has. */
  private labels(walkIn: boolean): string[] {
    const { roles, message } = this;
    const earned = new Set<string>();
    if (/\burgent(?:ly)?\b/i.test(message)) earned.add('urgent');
    if (walkIn) earned.add('walk-in');
    if (roles.some((r) => r.freshers)) earned.add('freshers');
    if (roles.some((r) => r.workMode === 'REMOTE')) earned.add('work from home');
    if (/\bimmediate(?:ly)?\s+join/i.test(message)) earned.add('immediate joining');
    if (roles.some((r) => r.jobType === 'PART_TIME')) earned.add('part-time');
    if (roles.some((r) => r.jobType === 'INTERNSHIP')) earned.add('internship');
    return (this.ctx.labels ?? [])
      .filter((label) => earned.has(label.toLowerCase()))
      .slice(0, CONTENT_LIMITS.labels);
  }
}

/** A message as a requirement. Anything it doesn't say stays empty. */
export const readMessage = (text: string, ctx: MessageContext = {}): CommunityContent =>
  new MessageReader(tidyMessage(text), ctx, ctx.now ?? new Date()).read();

/** The longest text read as one message */
export const MESSAGE_MAX = 20_000;

/** What the form's smart fill button and Bulk Post call. */
export async function smartFill(text: string): Promise<CommunityContent> {
  const [settings, skills] = await Promise.all([getSettings(), getSkillsDictionary()]);
  return readMessage(text, { skills, labels: settings.posting.labels });
}
