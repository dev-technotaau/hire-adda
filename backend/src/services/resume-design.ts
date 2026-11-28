/**
 * A resume's design: the candidate's choices (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * What the resume builder's panel controls, saved per resume version
 * (ResumeDesign rows, resume-design.service.ts) and applied by the templates
 * (resume-view.ts, templates/resume/*.hbs). Content always comes from the
 * profile; a design decides how it looks and what of it shows.
 *
 * Free and Premium (Candidate Premium's feature.candidate_ai_resume_premium):
 * - free: the 2 free templates, 8 colours, 3 font pairings, text size,
 *   spacing, page size, date style, how much detail a long profile prints
 *   (fitting it to one page included), page numbers, the photo (on or off,
 *   its shape), icons, how links print,
 *   which contact details show, sections shown, hidden, reordered and
 *   renamed, and the optional parts (availability, personal details, a
 *   career break, a declaration). What shows is never paid for: hiding a
 *   phone number or a section is the candidate's right on any plan, and
 *   ordering and naming sections is what every resume builder offers.
 * - Premium: the 13 premium templates, every colour and any colour of one's
 *   own, every font pairing, fine-tuning (margins, line height, section
 *   gaps), which side a sidebar sits and which
 *   column a section goes in, skill bars and dots, hiding single entries,
 *   a title line and summary just for one resume, and more than one saved
 *   version (resume-design.service.ts).
 * `premiumFeaturesUsed` names the Premium choices in a design. Without
 * Premium a candidate can still try them: the preview shows them under a
 * "Premium preview" mark, and making the PDF is refused (402) until they
 * upgrade or switch those choices back (`withoutPremiumFeatures`).
 *
 * Anything a client sends goes through `normalizeDesign`: unknown keys are
 * dropped, wrong values fall back to the defaults, numbers are clamped and
 * text is trimmed and capped. A design saved by an older version reads the
 * same way.
 */
import {
  DEFAULT_RESUME_TEMPLATE_ID,
  getResumeTemplate,
  RESUME_TEMPLATES,
} from '../config/resume-templates';
import { FONT_PAIRINGS, type FontPairingId } from './resume-fonts';
import { HEX_COLOUR, isFreeColour } from './resume-theme';
import type { ResumeLinkKind } from './resume-document';

export const RESUME_SECTION_IDS = [
  'summary',
  'experience',
  'projects',
  'education',
  'skills',
  'itSkills',
  'certifications',
  'awards',
  'publications',
  'patents',
  'volunteering',
  'courses',
  'memberships',
  'testScores',
  'languages',
  'interests',
  'availability',
  'personal',
  'declaration',
] as const;

export type ResumeSectionId = (typeof RESUME_SECTION_IDS)[number];

/** The headings a resume prints unless the candidate renames one. */
export const DEFAULT_SECTION_TITLES: Record<ResumeSectionId, string> = {
  summary: 'Summary',
  experience: 'Experience',
  projects: 'Projects',
  education: 'Education',
  skills: 'Skills',
  itSkills: 'Tools & Technologies',
  certifications: 'Certifications',
  awards: 'Awards & Achievements',
  publications: 'Publications',
  patents: 'Patents',
  volunteering: 'Volunteering',
  courses: 'Courses & Training',
  memberships: 'Memberships',
  testScores: 'Test Scores',
  languages: 'Languages',
  interests: 'Interests',
  availability: 'Availability',
  personal: 'Personal Details',
  declaration: 'Declaration',
};

/**
 * Sections that read well in a narrow sidebar as well as the main column;
 * with Premium a two-column template can move these between the columns.
 * The rest (summary, experience, projects, publications, patents and the
 * declaration) always take the main column.
 */
export const MOVABLE_SECTIONS: ResumeSectionId[] = [
  'education',
  'skills',
  'itSkills',
  'certifications',
  'awards',
  'volunteering',
  'courses',
  'memberships',
  'testScores',
  'languages',
  'interests',
  'availability',
  'personal',
];

export const LINK_KINDS: ResumeLinkKind[] = [
  'linkedin',
  'github',
  'portfolio',
  'stackoverflow',
  'twitter',
  'blog',
  'dribbble',
  'behance',
  'medium',
  'youtube',
  'video',
];

export const FONT_SIZES = ['sm', 'md', 'lg'] as const;
export const DENSITIES = ['compact', 'balanced', 'airy'] as const;
export const PAGE_SIZES = ['A4', 'LETTER'] as const;
export const DATE_FORMATS = ['MMM_YYYY', 'MMMM_YYYY', 'MM_YYYY', 'YYYY'] as const;
export const PHOTO_SHAPES = ['circle', 'rounded', 'square'] as const;
export const SKILL_STYLES = ['auto', 'tags', 'text', 'bars', 'dots'] as const;
export const SIDEBAR_SIDES = ['auto', 'left', 'right'] as const;
export const LINK_STYLES = ['short', 'label'] as const;
export const COLUMNS = ['main', 'side'] as const;
/**
 * How much of a long profile prints (resume-view.ts condense):
 * - full: everything, as written;
 * - focused: the 3 most recent roles in full, earlier ones as title,
 *   employer and dates; Class 10 and 12 on a line each; write-ups for the
 *   first 4 projects;
 * - brief: the 2 most recent roles with their first points, the rest in a
 *   line; school results left off once there is a degree (kept for someone
 *   starting out); write-ups for the first 2 projects; no descriptions on
 *   the shorter lists;
 * - onepage: whatever it takes to fit one page, in a fixed order (tighter
 *   spacing first, then less detail, then the least read sections and the
 *   ends of long lists): `fit` says how far along that ladder the resume
 *   is (resume-view.ts onePageRules, resume-styles.ts renderedDesign). The
 *   builder finds the step by measuring; the PDF checks it again.
 */
export const DETAIL_LEVELS = ['full', 'focused', 'brief', 'onepage'] as const;
/** The one-page ladder's last step */
export const ONE_PAGE_MAX = 20;

export type FontSize = (typeof FONT_SIZES)[number];
export type Density = (typeof DENSITIES)[number];
export type PageSize = (typeof PAGE_SIZES)[number];
export type DateFormat = (typeof DATE_FORMATS)[number];
export type PhotoShape = (typeof PHOTO_SHAPES)[number];
export type SkillStyle = (typeof SKILL_STYLES)[number];
export type SidebarSide = (typeof SIDEBAR_SIDES)[number];
export type LinkStyle = (typeof LINK_STYLES)[number];
export type Column = (typeof COLUMNS)[number];
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

/** Skill styles that come with Premium (unless the template shows skills that way) */
export const PREMIUM_SKILL_STYLES: SkillStyle[] = ['bars', 'dots'];
/** Font pairings every candidate can choose; the rest come with Premium */
export const FREE_FONT_PAIRINGS: FontPairingId[] = ['inter', 'sans', 'source'];

/** Fine-tuning's ranges (Premium); null keeps what the spacing preset gives */
export const FINE_TUNE = {
  /** Page margin at the sides, in mm */
  margin: { min: 8, max: 24, step: 1 },
  /** Line height of body text */
  lineHeight: { min: 1.15, max: 1.8, step: 0.05 },
  /** Space between sections and entries, as a multiple of the preset's */
  sectionGap: { min: 0.6, max: 1.8, step: 0.1 },
} as const;

export const MAX_TITLE_LENGTH = 40;
export const MAX_HEADLINE_LENGTH = 140;
export const MAX_SUMMARY_LENGTH = 1500;
export const MAX_PLACE_LENGTH = 60;
export const MAX_HIDDEN_ITEMS = 300;

export interface ResumeDesignSettings {
  /** The shape of these settings, for later changes */
  v: 1;
  templateId: string;
  /** A #rrggbb colour; null keeps the template's own */
  accent: string | null;
  /** A font pairing; null keeps the template's own */
  font: FontPairingId | null;
  fontSize: FontSize;
  density: Density;
  /** How much of a long profile prints (DETAIL_LEVELS) */
  detail: DetailLevel;
  /**
   * One page (detail onepage): the step on the ladder that keeps it to one
   * page (0: nothing changed, ONE_PAGE_MAX: everything that can give). Free
   */
  fit: number;
  /** The name and "Page 2 of 3" at the foot of each page, when a resume runs over one */
  pageNumbers: boolean;
  /** Fine-tuning over the spacing preset (Premium); null keeps the preset's */
  fineTune: {
    margin: number | null;
    lineHeight: number | null;
    sectionGap: number | null;
  };
  pageSize: PageSize;
  dateFormat: DateFormat;
  photo: {
    /** null: as the template has it */
    show: boolean | null;
    shape: PhotoShape;
  };
  skillStyle: SkillStyle;
  sidebar: SidebarSide;
  /** Icons beside the contact details (null: as the template has it) */
  icons: boolean | null;
  linkStyle: LinkStyle;
  contact: {
    email: boolean;
    phone: boolean;
    location: boolean;
    /** The profile's second email and phone (off unless turned on) */
    altEmail: boolean;
    altPhone: boolean;
    /** The profile's pronouns beside the contact details (off unless turned on) */
    pronouns: boolean;
    /** The full postal address in place of the city (off unless turned on) */
    address: boolean;
    /** Links left off (every link shows unless listed here) */
    hiddenLinks: ResumeLinkKind[];
  };
  sections: {
    /** The candidate's order (empty: the template's) */
    order: ResumeSectionId[];
    hidden: ResumeSectionId[];
    titles: Partial<Record<ResumeSectionId, string>>;
    /** The column a movable section goes in, on two-column templates (Premium) */
    placement: Partial<Record<ResumeSectionId, Column>>;
  };
  /** Entries left off (keys from resume-view.ts entryKey) */
  hiddenItems: string[];
  /** A title line just for this resume (null: the profile headline) */
  headline: string | null;
  /** A summary just for this resume (null: the profile's) */
  summary: string | null;
  include: {
    availability: boolean;
    personal: boolean;
    /** The profile's career break (its kind and reason), with the availability */
    careerBreak: boolean;
    declaration: boolean;
  };
  /** The place the declaration names (null: the candidate's city) */
  declarationPlace: string | null;
}

export function defaultDesign(
  templateId: string = DEFAULT_RESUME_TEMPLATE_ID
): ResumeDesignSettings {
  return {
    v: 1,
    templateId: getResumeTemplate(templateId).id,
    accent: null,
    font: null,
    fontSize: 'md',
    density: 'balanced',
    detail: 'full',
    fit: 0,
    pageNumbers: true,
    fineTune: { margin: null, lineHeight: null, sectionGap: null },
    pageSize: 'A4',
    dateFormat: 'MMM_YYYY',
    photo: { show: null, shape: 'circle' },
    skillStyle: 'auto',
    sidebar: 'auto',
    icons: null,
    linkStyle: 'short',
    contact: {
      email: true,
      phone: true,
      location: true,
      altEmail: false,
      altPhone: false,
      pronouns: false,
      address: false,
      hiddenLinks: [],
    },
    sections: { order: [], hidden: [], titles: {}, placement: {} },
    hiddenItems: [],
    headline: null,
    summary: null,
    include: { availability: true, personal: false, careerBreak: false, declaration: false },
    declarationPlace: null,
  };
}

// ── Reading what a client sends ─────────────────────────────────────────

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};

function oneOf<T extends string>(list: readonly T[], v: unknown, fallback: T): T {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const boolOrNull = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);

/** A number within a range, on its step; null when not a number. */
function stepped(v: unknown, range: { min: number; max: number; step: number }): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const clamped = Math.min(range.max, Math.max(range.min, v));
  const onStep = Math.round((clamped - range.min) / range.step) * range.step + range.min;
  return Math.round(onStep * 100) / 100;
}

// Control characters (a NUL, an escape...): never printed, never stored
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_BUT_NEWLINES = /[\u0000-\u0009\u000b-\u001f\u007f]/g;

/** One line of text: control characters out, spaces collapsed, capped; null when empty. */
function line(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

/** A paragraph: line breaks kept (at most one blank line), other control characters out. */
function paragraph(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARACTERS_BUT_NEWLINES, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t ? t.slice(0, max) : null;
}

function uniqueOf<T extends string>(list: readonly T[], v: unknown): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const x of v) {
    if (typeof x === 'string' && (list as readonly string[]).includes(x) && !out.includes(x as T)) {
      out.push(x as T);
    }
  }
  return out;
}

const FONT_IDS = FONT_PAIRINGS.map((p) => p.id);
/** An entry's key: its section and a short hash (resume-view.ts entryKey) */
const ITEM_KEY = /^[a-z][a-zA-Z]{1,20}:[a-z0-9]{1,16}$/;

/** A design as the server keeps it, from anything a client sent. */
export function normalizeDesign(input: unknown): ResumeDesignSettings {
  const d = obj(input);
  const base = defaultDesign();
  const askedTemplate = typeof d.templateId === 'string' ? d.templateId.trim().toLowerCase() : '';
  const templateId = RESUME_TEMPLATES.some((t) => t.id === askedTemplate)
    ? askedTemplate
    : base.templateId;

  const accentRaw = typeof d.accent === 'string' ? d.accent.trim().toLowerCase() : null;
  const fineTune = obj(d.fineTune);
  const photo = obj(d.photo);
  const contact = obj(d.contact);
  const sections = obj(d.sections);
  const include = obj(d.include);

  const titles: Partial<Record<ResumeSectionId, string>> = {};
  for (const [key, value] of Object.entries(obj(sections.titles))) {
    if (!(RESUME_SECTION_IDS as readonly string[]).includes(key)) continue;
    const id = key as ResumeSectionId;
    const t = line(value, MAX_TITLE_LENGTH);
    if (t && t !== DEFAULT_SECTION_TITLES[id]) titles[id] = t;
  }

  const placement: Partial<Record<ResumeSectionId, Column>> = {};
  for (const [key, value] of Object.entries(obj(sections.placement))) {
    if (!MOVABLE_SECTIONS.includes(key as ResumeSectionId)) continue;
    if (value === 'main' || value === 'side') placement[key as ResumeSectionId] = value;
  }

  const hiddenItems = Array.isArray(d.hiddenItems)
    ? [
        ...new Set(
          d.hiddenItems.filter((k): k is string => typeof k === 'string' && ITEM_KEY.test(k))
        ),
      ].slice(0, MAX_HIDDEN_ITEMS)
    : [];

  const font = typeof d.font === 'string' && FONT_IDS.includes(d.font as FontPairingId);

  return {
    v: 1,
    templateId,
    accent: accentRaw && HEX_COLOUR.test(accentRaw) ? accentRaw : null,
    font: font ? (d.font as FontPairingId) : null,
    fontSize: oneOf(FONT_SIZES, d.fontSize, base.fontSize),
    density: oneOf(DENSITIES, d.density, base.density),
    detail: oneOf(DETAIL_LEVELS, d.detail, base.detail),
    fit:
      typeof d.fit === 'number' && Number.isFinite(d.fit)
        ? Math.min(ONE_PAGE_MAX, Math.max(0, Math.round(d.fit)))
        : 0,
    pageNumbers: bool(d.pageNumbers, base.pageNumbers),
    fineTune: {
      margin: stepped(fineTune.margin, FINE_TUNE.margin),
      lineHeight: stepped(fineTune.lineHeight, FINE_TUNE.lineHeight),
      sectionGap: stepped(fineTune.sectionGap, FINE_TUNE.sectionGap),
    },
    pageSize: oneOf(PAGE_SIZES, d.pageSize, base.pageSize),
    dateFormat: oneOf(DATE_FORMATS, d.dateFormat, base.dateFormat),
    photo: {
      show: boolOrNull(photo.show),
      shape: oneOf(PHOTO_SHAPES, photo.shape, base.photo.shape),
    },
    skillStyle: oneOf(SKILL_STYLES, d.skillStyle, base.skillStyle),
    sidebar: oneOf(SIDEBAR_SIDES, d.sidebar, base.sidebar),
    icons: boolOrNull(d.icons),
    linkStyle: oneOf(LINK_STYLES, d.linkStyle, base.linkStyle),
    contact: {
      email: bool(contact.email, true),
      phone: bool(contact.phone, true),
      location: bool(contact.location, true),
      altEmail: bool(contact.altEmail, false),
      altPhone: bool(contact.altPhone, false),
      pronouns: bool(contact.pronouns, false),
      address: bool(contact.address, false),
      hiddenLinks: uniqueOf(LINK_KINDS, contact.hiddenLinks),
    },
    sections: {
      order: uniqueOf(RESUME_SECTION_IDS, sections.order),
      hidden: uniqueOf(RESUME_SECTION_IDS, sections.hidden),
      titles,
      placement,
    },
    hiddenItems,
    headline: line(d.headline, MAX_HEADLINE_LENGTH),
    summary: paragraph(d.summary, MAX_SUMMARY_LENGTH),
    include: {
      availability: bool(include.availability, base.include.availability),
      personal: bool(include.personal, base.include.personal),
      careerBreak: bool(include.careerBreak, base.include.careerBreak),
      declaration: bool(include.declaration, base.include.declaration),
    },
    declarationPlace: line(d.declarationPlace, MAX_PLACE_LENGTH),
  };
}

// ── Free and Premium ────────────────────────────────────────────────────

export type PremiumFeature =
  | 'template'
  | 'colour'
  | 'font'
  | 'fineTune'
  | 'sidebar'
  | 'placement'
  | 'skillStyle'
  | 'hiddenItems'
  | 'headline'
  | 'summary'
  /**
   * A version other than the default, for a candidate who no longer has
   * Premium but kept the versions they made with it: their default stays
   * theirs to use, the others need Premium again (or making one the default).
   * Not a design choice, so premiumFeaturesUsed never names it; the builder's
   * routes add it (resume-builder.service versionLocked).
   */
  | 'versions';

/** What each Premium choice is called, for the builder and the 402 message. */
export const PREMIUM_FEATURE_LABELS: Record<PremiumFeature, string> = {
  template: 'Premium template',
  colour: 'Premium colour',
  font: 'Premium font pairing',
  fineTune: 'Fine-tuned spacing',
  sidebar: 'Sidebar side',
  placement: 'Sections moved between columns',
  skillStyle: 'Skill bars or dots',
  hiddenItems: 'Hidden entries',
  headline: 'Title line for this resume',
  summary: 'Summary for this resume',
  versions: 'More than one resume version',
};

/** The Premium choices a design makes. */
export function premiumFeaturesUsed(design: ResumeDesignSettings): PremiumFeature[] {
  const template = getResumeTemplate(design.templateId);
  const used: PremiumFeature[] = [];
  if (template.requiresPremium) used.push('template');
  if (design.accent && !isFreeColour(design.accent)) used.push('colour');
  if (design.font && design.font !== template.font && !FREE_FONT_PAIRINGS.includes(design.font)) {
    used.push('font');
  }
  const ft = design.fineTune;
  if (ft.margin !== null || ft.lineHeight !== null || ft.sectionGap !== null) used.push('fineTune');
  if (template.layout === 'sidebar') {
    if (design.sidebar !== 'auto' && design.sidebar !== template.sidebar) used.push('sidebar');
    if (Object.keys(design.sections.placement).length) used.push('placement');
  }
  if (
    PREMIUM_SKILL_STYLES.includes(design.skillStyle) &&
    design.skillStyle !== template.skillStyle
  ) {
    used.push('skillStyle');
  }
  if (design.hiddenItems.length) used.push('hiddenItems');
  if (design.headline) used.push('headline');
  if (design.summary) used.push('summary');
  return used;
}

/**
 * The design with its Premium choices switched to free ones: a free
 * template (the one the candidate last had, else the first), a free colour
 * and font, the preset spacing, the template's sidebar and skills, every
 * entry shown and the profile's own title line and summary.
 */
export function withoutPremiumFeatures(
  design: ResumeDesignSettings,
  fallbackTemplateId?: string
): ResumeDesignSettings {
  const template = getResumeTemplate(design.templateId);
  const fallback = fallbackTemplateId ? getResumeTemplate(fallbackTemplateId) : undefined;
  const freeTemplate = !template.requiresPremium
    ? template
    : fallback && !fallback.requiresPremium
      ? fallback
      : (RESUME_TEMPLATES.find((t) => !t.requiresPremium) ?? template);
  const keepFont =
    design.font && (FREE_FONT_PAIRINGS.includes(design.font) || design.font === freeTemplate.font);
  return {
    ...design,
    templateId: freeTemplate.id,
    accent: design.accent && isFreeColour(design.accent) ? design.accent : null,
    font: keepFont ? design.font : null,
    fineTune: { margin: null, lineHeight: null, sectionGap: null },
    sidebar: 'auto',
    skillStyle: PREMIUM_SKILL_STYLES.includes(design.skillStyle) ? 'auto' : design.skillStyle,
    sections: { ...design.sections, placement: {} },
    hiddenItems: [],
    headline: null,
    summary: null,
  };
}
