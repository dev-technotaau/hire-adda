/**
 * The candidate data desk (/super-admin/candidate-data): the shapes the
 * backend sends and takes (backend/src/candidate-data).
 */

export interface DeskField {
  key: string;
  label: string;
  /** In the Essentials set */
  essential: boolean;
  /** Needs the "Private details" permission */
  private: boolean;
}

export interface DeskGroup {
  key: string;
  label: string;
  private: boolean;
  fields: DeskField[];
}

export interface DeskPreset {
  key: string;
  label: string;
  /** Only the fields this admin may use */
  fields: string[];
}

export interface DeskChoice {
  value: string;
  label: string;
}

export interface DeskLimits {
  rows: number;
  pdfRows: number;
  cvs: number;
  watermarkedCvs: number;
  bundleMb: number;
  selected: number;
  pageSize: number;
}

export interface DeskOptions {
  groups: DeskGroup[];
  presets: DeskPreset[];
  choices: {
    noticePeriods: DeskChoice[];
    workStatuses: DeskChoice[];
    openToWork: DeskChoice[];
    educationLevels: DeskChoice[];
    experienceLevels: DeskChoice[];
    jobTypes: DeskChoice[];
    workModes: DeskChoice[];
  };
  sorts: DeskChoice[];
  limits: DeskLimits;
  can: { private: boolean; export: boolean; cvs: boolean };
}

export interface CandidateFilters {
  /** Name; with private details, also email or phone */
  q?: string;
  /** Headline, role, company, summary or a skill */
  keywords?: string;
  skills?: string[];
  skillMatch?: 'any' | 'all';
  locations?: string[];
  alsoPreferred?: boolean;
  expMin?: number;
  expMax?: number;
  experienceLevels?: string[];
  /** Freshers, experienced (any level) or not chosen yet (27 Nov 2026) */
  careerStage?: 'FRESHER' | 'EXPERIENCED' | 'UNSET';
  noticePeriods?: string[];
  workStatuses?: string[];
  openToWork?: string[];
  educationLevels?: string[];
  jobTypes?: string[];
  workModes?: string[];
  industry?: string;
  company?: string;
  /** Expected salary a year the budget allows (those who haven't said are kept) */
  salaryUpTo?: number;
  relocate?: boolean;
  servingNotice?: boolean;
  /** Anonymous to employers (STAGE-FEATURES EP4) */
  anonymous?: boolean;
  hasCv?: boolean;
  emailVerified?: boolean;
  mobileVerified?: boolean;
  minCompleteness?: number;
  /** ISO instants */
  registeredFrom?: string;
  registeredTo?: string;
  activeWithinDays?: number;
  status?: 'active' | 'all';
}

export type CandidateSort = 'recent' | 'active' | 'updated' | 'experience' | 'complete' | 'name';

export interface DeskRow {
  userId: string;
  name: string | null;
  avatar: string | null;
  headline: string | null;
  currentRole: string | null;
  currentCompany: string | null;
  location: string | null;
  experienceYears: number;
  skills: string[];
  moreSkills: number;
  noticePeriod: string | null;
  openToWork: string | null;
  completeness: number;
  cv: 'uploaded' | 'built' | null;
  registeredAt: string;
  lastActiveAt: string | null;
  status: 'Active' | 'Suspended' | 'Deactivated';
  /** Only with the "Private details" permission */
  email?: string | null;
  mobile?: string | null;
}

export interface DeskPage {
  items: DeskRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'pdf';
export type CvKind = 'uploaded' | 'built' | 'any';

interface Selection {
  filters: CandidateFilters;
  /** Candidates ticked by hand (user ids) */
  ids?: string[];
  sort?: CandidateSort;
}

export interface ExportRequest extends Selection {
  fields: string[];
  format: ExportFormat;
  limit: number;
}

export interface CvBundleRequest extends Selection {
  limit: number;
  cv: CvKind;
  watermark: boolean;
  sheet: 'xlsx' | 'csv' | 'none';
  fields: string[];
}
