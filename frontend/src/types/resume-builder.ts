/**
 * The resume builder (25 Nov 2026). Mirrors the backend's
 * services/resume-design.ts (the settings), controllers/resume-builder
 * (what the routes return) and config/resume-templates.ts (the catalogue).
 */
import type { ResumeCheckup } from './resume-checkup';

export type ResumeSectionId =
  | 'summary'
  | 'experience'
  | 'projects'
  | 'education'
  | 'skills'
  | 'itSkills'
  | 'certifications'
  | 'awards'
  | 'publications'
  | 'patents'
  | 'volunteering'
  | 'courses'
  | 'memberships'
  | 'testScores'
  | 'languages'
  | 'interests'
  | 'availability'
  | 'personal'
  | 'declaration';

export type ResumeLinkKind =
  | 'linkedin'
  | 'github'
  | 'portfolio'
  | 'stackoverflow'
  | 'twitter'
  | 'blog'
  | 'dribbble'
  | 'behance'
  | 'medium'
  | 'youtube'
  | 'video';

export type FontPairingId =
  | 'inter'
  | 'sans'
  | 'source'
  | 'serif'
  | 'garamond'
  | 'manrope'
  | 'poppins'
  | 'playfair'
  | 'plex';

export type FontSize = 'sm' | 'md' | 'lg';
export type Density = 'compact' | 'balanced' | 'airy';
export type PageSize = 'A4' | 'LETTER';
export type DateFormat = 'MMM_YYYY' | 'MMMM_YYYY' | 'MM_YYYY' | 'YYYY';
export type PhotoShape = 'circle' | 'rounded' | 'square';
export type SkillStyle = 'auto' | 'tags' | 'text' | 'bars' | 'dots';
export type SidebarSide = 'auto' | 'left' | 'right';
export type LinkStyle = 'short' | 'label';
export type Column = 'main' | 'side';
/** How much of a long profile prints (backend resume-design.ts DETAIL_LEVELS) */
export type DetailLevel = 'full' | 'focused' | 'brief' | 'onepage';

export interface ResumeDesignSettings {
  v: 1;
  templateId: string;
  accent: string | null;
  font: FontPairingId | null;
  fontSize: FontSize;
  density: Density;
  detail: DetailLevel;
  /** One page: the step on the ladder that keeps it to one page (0: nothing changed) */
  fit: number;
  /** The name and "Page 2 of 3" at the foot of each page of a longer resume */
  pageNumbers: boolean;
  fineTune: { margin: number | null; lineHeight: number | null; sectionGap: number | null };
  pageSize: PageSize;
  dateFormat: DateFormat;
  photo: { show: boolean | null; shape: PhotoShape };
  skillStyle: SkillStyle;
  sidebar: SidebarSide;
  icons: boolean | null;
  linkStyle: LinkStyle;
  contact: {
    email: boolean;
    phone: boolean;
    location: boolean;
    altEmail: boolean;
    altPhone: boolean;
    pronouns: boolean;
    /** The full postal address in place of the city */
    address: boolean;
    hiddenLinks: ResumeLinkKind[];
  };
  sections: {
    order: ResumeSectionId[];
    hidden: ResumeSectionId[];
    titles: Partial<Record<ResumeSectionId, string>>;
    placement: Partial<Record<ResumeSectionId, Column>>;
  };
  hiddenItems: string[];
  headline: string | null;
  summary: string | null;
  include: { availability: boolean; personal: boolean; careerBreak: boolean; declaration: boolean };
  declarationPlace: string | null;
}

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
  /** A version other than the default, kept after Premium ended */
  | 'versions';

export interface ResumeBuilderTemplate {
  id: string;
  name: string;
  description: string;
  requiresPremium: boolean;
  accentColor: string;
  layout: 'single' | 'sidebar';
  sidebar: 'left' | 'right' | null;
  font: FontPairingId;
  skillStyle: Exclude<SkillStyle, 'auto'>;
  photo: boolean;
  photoDefault: boolean;
  icons: boolean;
  ats: 'A' | 'B' | 'C';
  bestFor: string[];
  tags: string[];
  isNew: boolean;
}

export interface ResumeBuilderColour {
  id: string;
  name: string;
  hex: string;
  free: boolean;
}

export interface ResumeBuilderFont {
  id: FontPairingId;
  label: string;
  mood: string;
  heading: string;
  body: string;
  headingFamily: string;
  bodyFamily: string;
  free: boolean;
}

export interface FineTuneRange {
  min: number;
  max: number;
  step: number;
}

/** A version's own PDF (each version keeps one since 26 Nov 2026) */
export interface ResumeDesignPdf {
  url: string;
  at: string | null;
  /** False: the profile or the design changed since it was made. Null: not known */
  upToDate: boolean | null;
  /** It is the profile resume: employers and new applications get it */
  isProfileResume: boolean;
}

export interface ResumeDesignRecord {
  id: string;
  name: string;
  templateId: string;
  settings: ResumeDesignSettings;
  isDefault: boolean;
  lastGeneratedAt: string | null;
  pdf: ResumeDesignPdf | null;
  createdAt: string;
  updatedAt: string;
}

/** A PDF on the profile page's list (GET /me/resume/pdfs) */
export interface ResumePdfEntry extends ResumeDesignPdf {
  /** The version it was made from (null: made before versions kept their PDFs) */
  designId: string | null;
  name: string;
  isDefault: boolean;
  templateId: string | null;
}

/** What the profile resume is: an upload, or a version's PDF (and whether it is up to date) */
export type ProfileResumeSource =
  | { kind: 'uploaded' }
  | {
      kind: 'generated';
      designId: string | null;
      name: string;
      upToDate: boolean | null;
      at: string | null;
    };

export interface ResumePdfList {
  pdfs: ResumePdfEntry[];
  profileResume: ProfileResumeSource | null;
}

export interface ResumeBuilderData {
  templates: ResumeBuilderTemplate[];
  palette: ResumeBuilderColour[];
  fonts: ResumeBuilderFont[];
  sections: Array<{ id: ResumeSectionId; defaultTitle: string; movable: boolean }>;
  dateFormats: DateFormat[];
  premiumSkillStyles: SkillStyle[];
  premiumFeatureLabels: Record<PremiumFeature, string>;
  fineTune: { margin: FineTuneRange; lineHeight: FineTuneRange; sectionGap: FineTuneRange };
  /** The one-page ladder's last step */
  onePageMax: number;
  limits: {
    designs: { free: number; premium: number };
    designName: number;
    sectionTitle: number;
    headline: number;
    summary: number;
  };
  premium: boolean;
  designs: ResumeDesignRecord[];
  /** The resume checkup for the version the builder opens with (each preview brings the current one) */
  readiness: ResumeCheckup;
  hasPhoto: boolean;
  profile: {
    name: string;
    headline: string | null;
    summary: string | null;
    city: string | null;
    /** What the optional details would show (each offered only when the profile has it) */
    altEmail: string | null;
    altPhone: string | null;
    pronouns: string | null;
    address: string | null;
    careerBreak: string | null;
  };
  links: ResumeLinkKind[];
  generated: { url: string; at: string | null; isProfileResume: boolean } | null;
}

export interface ResumePageGeometry {
  widthMm: number;
  heightMm: number;
  marginXMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  bleed: boolean;
}

export interface ResumeOutlineItem {
  key: string;
  label: string;
  sub?: string;
  hidden: boolean;
}

export interface ResumeOutlineSection {
  id: ResumeSectionId;
  title: string;
  defaultTitle: string;
  renamed: boolean;
  hidden: boolean;
  column: Column;
  movable: boolean;
  items: ResumeOutlineItem[];
}

/**
 * A picture of a resume (backend services/resume-raster.ts): how a Premium
 * design reaches a candidate without Premium, with the mark drawn in.
 */
export interface ResumeShot {
  /** data:image/webp */
  src: string;
  /** In CSS pixels (the page at 96 dpi; the picture itself is sharper) */
  width: number;
  height: number;
  /** The whole sheet's height (more than `height` for a card) */
  sheetHeight: number;
}

/** A resume as the client may show it: HTML, or a picture */
export interface ResumeSheetSource {
  html?: string | null;
  image?: ResumeShot | null;
  /** The template's sample, not the candidate's resume (Premium templates without Premium) */
  sample?: boolean;
}

export interface ResumePreviewResult {
  /** The resume as HTML (null when it comes as a picture) */
  html: string | null;
  /** A Premium design for a candidate without Premium */
  image: ResumeShot | null;
  page: ResumePageGeometry;
  /**
   * One page: the step drawn and what it changed ("Earlier roles on one
   * line"). `fits` comes with a picture (the server measured it)
   */
  fit: { step: number; notes: string[]; fits?: boolean } | null;
  premium: boolean;
  premiumFeatures: PremiumFeature[];
  locked: boolean;
  outline: { defaultOrder: ResumeSectionId[]; sections: ResumeOutlineSection[] };
  /** The resume checkup in this design (its own headline and summary count; what it hides isn't asked for) */
  checkup?: ResumeCheckup;
  /** The version's PDF, and whether it still matches this design and the profile */
  pdf?: ResumeDesignPdf | null;
}

export interface ResumeGenerateResult {
  url: string;
  generatedAt: string;
  template: string;
  designId: string | null;
  /** A one-page design that needed a later step than its own (the profile grew) */
  fit?: number;
  /** It is the profile resume now: employers get it */
  isProfileResume: boolean;
}
