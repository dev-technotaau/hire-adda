/**
 * Resume template registry: the single source of truth for the templates
 * a candidate can pick in the resume builder (15 since 26 Nov 2026: 2 free,
 * 13 with Candidate Premium).
 *
 * A template is a layout file under `src/templates/resume/<file>.hbs`; the
 * sections inside it are shared partials (`templates/resume/partials`), so
 * every template prints the same content and differs in design only. Adding
 * one = a new `.hbs` file and an entry below.
 *
 * Templates are code, not database rows: they are HTML and CSS that run in
 * the PDF renderer, so they go through review and the template tests like
 * any other code. What a candidate chooses (colour, fonts, sections...) is
 * data: their ResumeDesign rows (services/resume-design.ts).
 *
 * Free vs paid:
 *   - `requiresPremium: false` → available to every candidate.
 *   - `requiresPremium: true`  → gated by the `feature.candidate_ai_resume_premium`
 *     entitlement (CAND_PREMIUM plan). The generator refuses the PDF without
 *     it (402); the builder shows the template under a "Premium preview"
 *     mark so it can be tried first.
 *
 * Ids are permanent: insight events and saved designs keep them.
 */
import type { FontPairingId } from '../services/resume-fonts';
import type { ResumeSectionId } from '../services/resume-design';

export interface ResumeTemplateConfig {
  /** Stable identifier — used in saved designs and insight events. */
  id: string;
  /** Human-readable label shown in the picker. */
  name: string;
  /** One-line description shown under the name. */
  description: string;
  /** Filename inside `src/templates/resume/` (without the .hbs extension). */
  file: string;
  /** Whether the template is gated by the candidate-Premium feature flag. */
  requiresPremium: boolean;
  /** The template's own colour (#rrggbb), used unless the candidate picks one. */
  accentColor: string;
  /** One column, or a main column with a sidebar */
  layout: 'single' | 'sidebar';
  /** The sidebar's side (sidebar layouts) */
  sidebar?: 'left' | 'right';
  /** The template's own font pairing */
  font: FontPairingId;
  /** How it shows skills unless the candidate picks another way */
  skillStyle: 'tags' | 'text' | 'bars' | 'dots';
  /** It has a place for the profile photo */
  photo: boolean;
  /** The photo shows unless the candidate turns it off */
  photoDefault: boolean;
  /** Icons beside the contact details unless turned off */
  icons: boolean;
  /**
   * Where an entry's dates go: on the title's line, right-aligned, or on
   * the line under it with the organisation (what every text reader keeps
   * in order).
   */
  dates: 'right' | 'line';
  /** Colour runs to the paper's edge (bands, sidebars): the page margins are drawn inside */
  bleed?: boolean;
  /** Wider (+) or narrower (-) side margins than the spacing preset's, in mm */
  marginAdjust?: number;
  /**
   * How text-reading software takes it, from tests of Chromium PDFs with
   * four kinds of text extractor (25 Nov 2026): A reads in order in every
   * one; B keeps order but one kind detaches dates or labels; C has two
   * columns, in order for most systems, side by side for line-based ones.
   */
  ats: 'A' | 'B' | 'C';
  /** Who it suits, shown on the card */
  bestFor: string[];
  /** Short facts for the gallery's filters and badges */
  tags: string[];
  /** New in this release (a badge on the card) */
  isNew?: boolean;
  /** The order it puts sections in (the rest follow in the standard order) */
  order?: ResumeSectionId[];
  /** Sections its sidebar holds (sidebar layouts) */
  sideSections?: ResumeSectionId[];
  /** Its own headings for some sections */
  titles?: Partial<Record<ResumeSectionId, string>>;
}

export const RESUME_TEMPLATES: ResumeTemplateConfig[] = [
  {
    id: 'classic',
    name: 'Classic',
    description:
      'Timeless and recruiter-friendly: a serif name over a ledger rule, ruled section headings and a clear date line on every entry.',
    file: 'classic',
    requiresPremium: false,
    accentColor: '#1f3a5f',
    layout: 'single',
    font: 'source',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: false,
    dates: 'line',
    ats: 'A',
    bestFor: ['Any role', 'Government & PSU', 'Banking', 'Freshers'],
    tags: ['One column', 'ATS-safe', 'Optional photo'],
  },
  {
    id: 'slate',
    name: 'Slate',
    description:
      'Crisp modern sans with accent-bar headings, skills as tags and an optional photo. The all-rounder.',
    file: 'slate',
    requiresPremium: false,
    accentColor: '#1e5caf',
    layout: 'single',
    font: 'inter',
    skillStyle: 'tags',
    photo: true,
    photoDefault: false,
    icons: true,
    dates: 'line',
    ats: 'A',
    bestFor: ['IT & software', 'Analytics', 'Operations', 'Early career'],
    tags: ['One column', 'ATS-safe', 'Optional photo'],
    isNew: true,
  },
  {
    id: 'executive',
    name: 'Executive',
    description:
      'Garamond, centred and generous: hairline-flanked headings and a two-page rhythm for leadership roles.',
    file: 'executive',
    requiresPremium: true,
    accentColor: '#8c1d40',
    layout: 'single',
    font: 'garamond',
    skillStyle: 'text',
    photo: false,
    photoDefault: false,
    icons: false,
    dates: 'right',
    marginAdjust: 3,
    ats: 'B',
    bestFor: ['Directors & VPs', 'Consulting', 'Law & finance'],
    tags: ['One column', 'Serif', 'Senior'],
    order: [
      'summary',
      'skills',
      'experience',
      'awards',
      'education',
      'certifications',
      'memberships',
      'publications',
      'patents',
      'projects',
    ],
    titles: {
      summary: 'Executive Summary',
      skills: 'Core Competencies',
      awards: 'Selected Achievements',
      memberships: 'Boards & Memberships',
    },
  },
  {
    id: 'modern',
    name: 'Modern',
    description:
      'A tinted sidebar for skills, tools and languages beside a roomy main column, with your photo up top.',
    file: 'modern',
    requiresPremium: true,
    accentColor: '#0f766e',
    layout: 'sidebar',
    sidebar: 'left',
    font: 'manrope',
    skillStyle: 'bars',
    photo: true,
    photoDefault: true,
    icons: true,
    dates: 'right',
    bleed: true,
    ats: 'C',
    bestFor: ['Product & marketing', 'HR & operations', 'Many skills'],
    tags: ['Two columns', 'Photo', 'Skill bars'],
    sideSections: [
      'skills',
      'itSkills',
      'languages',
      'certifications',
      'courses',
      'testScores',
      'memberships',
      'interests',
      'availability',
      'personal',
    ],
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description:
      'Swiss grid: an oversized name, numbered section labels in their own column and nothing that isn’t needed.',
    file: 'minimal',
    requiresPremium: true,
    accentColor: '#b91c3c',
    layout: 'single',
    font: 'inter',
    skillStyle: 'text',
    photo: false,
    photoDefault: false,
    icons: false,
    dates: 'line',
    ats: 'B',
    bestFor: ['Design & UX', 'Architecture', 'Product'],
    tags: ['One column', 'Grid', 'Typographic'],
  },
  {
    id: 'tech',
    name: 'Tech',
    description:
      'IBM Plex with a monospace layer for dates, stacks and links, skills first: made for engineers.',
    file: 'tech',
    requiresPremium: true,
    accentColor: '#3730a3',
    layout: 'single',
    font: 'plex',
    skillStyle: 'text',
    photo: false,
    photoDefault: false,
    icons: false,
    dates: 'line',
    ats: 'A',
    bestFor: ['Software & data', 'DevOps & cloud', 'Engineering'],
    tags: ['One column', 'ATS-safe', 'Monospace'],
    order: [
      'summary',
      'skills',
      'itSkills',
      'experience',
      'projects',
      'education',
      'certifications',
      'publications',
      'patents',
      'awards',
    ],
    titles: { itSkills: 'Tools & Platforms' },
  },
  {
    id: 'horizon',
    name: 'Horizon',
    description:
      'A bold colour band carries your name and contact, with an at-a-glance strip below. Confident and clear.',
    file: 'horizon',
    requiresPremium: true,
    accentColor: '#1d4ed8',
    layout: 'single',
    font: 'poppins',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: true,
    dates: 'right',
    bleed: true,
    ats: 'A',
    bestFor: ['Sales & business development', 'Customer success', 'Marketing'],
    tags: ['One column', 'Header band', 'Optional photo'],
    isNew: true,
  },
  {
    id: 'duo',
    name: 'Duo',
    description:
      'Two-tone: a deep colour sidebar with your portrait, skills and languages beside an elegant serif main column.',
    file: 'duo',
    requiresPremium: true,
    accentColor: '#6b2d5c',
    layout: 'sidebar',
    sidebar: 'right',
    font: 'serif',
    skillStyle: 'dots',
    photo: true,
    photoDefault: true,
    icons: true,
    dates: 'right',
    bleed: true,
    ats: 'C',
    bestFor: ['Hospitality & aviation', 'Front office', 'Customer-facing roles'],
    tags: ['Two columns', 'Photo', 'Dark sidebar'],
    isNew: true,
    sideSections: [
      'skills',
      'languages',
      'itSkills',
      'certifications',
      'interests',
      'availability',
      'personal',
    ],
  },
  {
    id: 'campus',
    name: 'Campus',
    description:
      'The placement-cell one-pager: dense, ruled bars, education first and every achievement in view.',
    file: 'campus',
    requiresPremium: true,
    accentColor: '#155e75',
    layout: 'single',
    font: 'sans',
    skillStyle: 'text',
    photo: false,
    photoDefault: false,
    icons: false,
    dates: 'right',
    marginAdjust: -3,
    ats: 'A',
    bestFor: ['Freshers & interns', 'Campus placements', 'Engineering & MBA'],
    tags: ['One column', 'ATS-safe', 'One page'],
    isNew: true,
    order: [
      'summary',
      'education',
      'experience',
      'projects',
      'skills',
      'itSkills',
      'certifications',
      'awards',
      'courses',
      'volunteering',
      'memberships',
      'testScores',
    ],
    titles: { awards: 'Achievements', courses: 'Coursework & Training' },
  },
  {
    id: 'studio',
    name: 'Studio',
    description:
      'Editorial and expressive: a large Playfair name, italic headings and a framed portfolio strip.',
    file: 'studio',
    requiresPremium: true,
    accentColor: '#a3401e',
    layout: 'single',
    font: 'playfair',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: true,
    dates: 'line',
    ats: 'B',
    bestFor: ['Design & media', 'Marketing & content', 'Creative roles'],
    tags: ['One column', 'Display serif', 'Optional photo'],
    isNew: true,
  },
  {
    id: 'chronicle',
    name: 'Chronicle',
    description:
      'Your career as a timeline: a spine down the page, a node for every role, promotions hanging off their company and dates in pills.',
    file: 'chronicle',
    requiresPremium: true,
    accentColor: '#047857',
    layout: 'single',
    font: 'manrope',
    skillStyle: 'tags',
    photo: true,
    photoDefault: false,
    icons: true,
    dates: 'right',
    ats: 'A',
    bestFor: ['Steady career growth', 'Team leads & managers', 'Operations & sales'],
    tags: ['One column', 'Timeline', 'Optional photo'],
    isNew: true,
  },
  {
    id: 'scholar',
    name: 'Scholar',
    description:
      'The academic CV: a centred serif masthead, education and publications first, numbered citations and room for as many pages as your work needs.',
    file: 'scholar',
    requiresPremium: true,
    accentColor: '#5a3e2b',
    layout: 'single',
    font: 'serif',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: false,
    dates: 'right',
    ats: 'B',
    bestFor: ['Academia & research', 'PhD & postdoc', 'Teaching & science'],
    tags: ['One column', 'Serif', 'Numbered publications'],
    isNew: true,
    order: [
      'summary',
      'education',
      'publications',
      'experience',
      'projects',
      'patents',
      'awards',
      'certifications',
      'courses',
      'memberships',
      'testScores',
      'skills',
      'itSkills',
      'languages',
      'volunteering',
      'interests',
    ],
    titles: {
      summary: 'Profile',
      experience: 'Appointments & Experience',
      projects: 'Research & Projects',
      awards: 'Honours & Awards',
      courses: 'Training & Courses',
      memberships: 'Professional Memberships',
      skills: 'Skills & Methods',
      itSkills: 'Tools & Software',
      volunteering: 'Service & Outreach',
    },
  },
  {
    id: 'metro',
    name: 'Metro',
    description:
      'Built from cards: a profile card with contact chips, at-a-glance tiles, pill headings and every role on a card with an accent edge.',
    file: 'metro',
    requiresPremium: true,
    accentColor: '#334155',
    layout: 'single',
    font: 'poppins',
    skillStyle: 'tags',
    photo: true,
    photoDefault: true,
    icons: true,
    dates: 'right',
    ats: 'B',
    bestFor: ['Product & tech', 'Startups', 'Digital & e-commerce'],
    tags: ['One column', 'Cards', 'Photo'],
    isNew: true,
  },
  {
    id: 'vertex',
    name: 'Vertex',
    description:
      'Editorial two columns without a colour band: a split masthead, a magazine’s ruled section labels and a narrow column for education and skills.',
    file: 'vertex',
    requiresPremium: true,
    accentColor: '#166534',
    layout: 'sidebar',
    sidebar: 'right',
    font: 'plex',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: true,
    dates: 'right',
    ats: 'C',
    bestFor: ['Consulting & strategy', 'Finance & banking', 'Managers'],
    tags: ['Two columns', 'Editorial', 'Optional photo'],
    isNew: true,
    sideSections: [
      'education',
      'skills',
      'itSkills',
      'languages',
      'certifications',
      'courses',
      'testScores',
      'memberships',
      'interests',
      'availability',
      'personal',
    ],
  },
  {
    id: 'prestige',
    name: 'Prestige',
    description:
      'For the boardroom: a deep band with your name in spaced capitals, a line of key facts, Playfair headings and your summary set as a quotation.',
    file: 'prestige',
    requiresPremium: true,
    accentColor: '#8a5a00',
    layout: 'single',
    font: 'playfair',
    skillStyle: 'text',
    photo: true,
    photoDefault: false,
    icons: false,
    dates: 'right',
    bleed: true,
    marginAdjust: 2,
    ats: 'A',
    bestFor: ['CXOs & directors', 'Senior leadership', 'Board roles'],
    tags: ['One column', 'Header band', 'Senior'],
    isNew: true,
    order: [
      'summary',
      'experience',
      'awards',
      'skills',
      'education',
      'certifications',
      'memberships',
      'publications',
      'patents',
      'projects',
    ],
    titles: {
      summary: 'Profile',
      skills: 'Areas of Expertise',
      awards: 'Key Achievements',
      memberships: 'Boards & Memberships',
    },
  },
];

export const DEFAULT_RESUME_TEMPLATE_ID = 'classic';

export function getResumeTemplate(id: string | undefined | null): ResumeTemplateConfig {
  const normalised = (id ?? '').trim().toLowerCase() || DEFAULT_RESUME_TEMPLATE_ID;
  const found = RESUME_TEMPLATES.find((t) => t.id === normalised);
  return found ?? RESUME_TEMPLATES[0];
}
