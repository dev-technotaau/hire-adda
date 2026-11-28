/**
 * Resume insights (/super-admin/resume-insights) and a candidate's resume
 * files on their console page: the shapes the backend sends
 * (backend/src/services/resume-insights.service.ts,
 * candidate-resume-files.service.ts).
 */

export type ResumeBuilderAction = 'PREVIEW' | 'GENERATE' | 'USE_GENERATED';
export type ResumeBuilderOutcome = 'SUCCEEDED' | 'FAILED' | 'BLOCKED';
export type ResumeParseState = 'QUEUED' | 'SUCCEEDED' | 'FAILED' | 'STUCK';

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface TemplateUsage {
  templateId: string;
  name: string;
  premium: boolean;
  previews: number;
  previewers: number;
  generated: number;
  generators: number;
  blocked: number;
  failed: number;
  used: number;
}

export interface ResumeDesignChoice {
  value: string;
  count: number;
}

export interface ResumeInsightsSummary {
  range: { from: string; to: string };
  /** The design choices behind the resumes made (recorded from 25 Nov 2026) */
  design?: {
    total: number;
    fonts: ResumeDesignChoice[];
    densities: ResumeDesignChoice[];
    /** Full, focused, brief or one page (26 Nov 2026) */
    lengths?: Array<{ value: string; count: number }>;
    accents: ResumeDesignChoice[];
    pageSizes: ResumeDesignChoice[];
    withPhoto: number;
    premiumFeatures: ResumeDesignChoice[];
  };
  builder: {
    generated: number;
    generators: number;
    previews: number;
    previewers: number;
    blocked: number;
    failed: number;
    usedAsProfileResume: number;
    premiumGenerated: number;
    freeGenerated: number;
    avgDurationMs: number | null;
    maxDurationMs: number | null;
    avgBytes: number | null;
    withPersonal: number;
    withPreferences: number;
    sections: Array<{ section: string; resumes: number; share: number }>;
    problems: Array<{ code: string; count: number }>;
    byTemplate: TemplateUsage[];
    byDay: Array<{
      day: string;
      previews: number;
      generated: number;
      blocked: number;
      failed: number;
    }>;
  };
  parsing: {
    total: number;
    succeeded: number;
    failed: number;
    running: number;
    stuck: number;
    successRate: number | null;
    candidates: number;
    avgConfidence: number | null;
    avgSkills: number | null;
    avgExperience: number | null;
    avgEducation: number | null;
    avgWarnings: number | null;
    avgFileSize: number | null;
    avgDurationMs: number | null;
    p90DurationMs: number | null;
    avgProcessingMs: number | null;
    failureReasons: Array<{ reason: string; n: number }>;
    fileTypes: Array<{ mimeType: string; count: number }>;
    byDay: Array<{ day: string; succeeded: number; failed: number; queued: number }>;
  };
}

export interface ResumeEventRow {
  id: string;
  at: string;
  action: ResumeBuilderAction;
  outcome: ResumeBuilderOutcome;
  templateId: string | null;
  template: string;
  premium: boolean;
  durationMs: number | null;
  bytes: number | null;
  sections: string[];
  personal: boolean;
  preferences: boolean;
  errorCode: string | null;
  candidate: Person | null;
}

export interface ResumeParseRow {
  id: string;
  at: string;
  completedAt: string | null;
  status: ResumeParseState;
  /** Asked to done */
  durationMs: number | null;
  /** The parser's own work */
  processingMs: number | null;
  mimeType: string | null;
  fileSize: number | null;
  /** 0 to 1 */
  confidence: number | null;
  skills: number | null;
  experience: number | null;
  education: number | null;
  warnings: number | null;
  attempts: number | null;
  error: string | null;
  candidate: Person | null;
}

export interface ResumeCandidateRow {
  candidate: Person | null;
  userId: string;
  generated: number;
  previews: number;
  usedAsProfileResume: number;
  blocked: number;
  templates: string[];
  previewed: string[];
  parses: number;
  parsesFailed: number;
  lastAt: string;
}

export interface InsightsRangeQuery {
  from?: string;
  to?: string;
}

export interface EventQuery extends InsightsRangeQuery {
  action?: ResumeBuilderAction;
  outcome?: ResumeBuilderOutcome;
  templateId?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface ParseQuery extends InsightsRangeQuery {
  status?: 'QUEUED' | 'SUCCEEDED' | 'FAILED';
  q?: string;
  page?: number;
  limit?: number;
}

export interface CandidateQuery extends InsightsRangeQuery {
  q?: string;
  page?: number;
  limit?: number;
}

export type ExportKind = 'events' | 'parses' | 'candidates';

// ── A candidate's resume files ──────────────────────────────────────────

export interface CandidateResumeFile {
  id: string;
  kind: 'profile' | 'additional' | 'generated';
  name: string;
  mimeType: string;
  size: number | null;
  addedAt: string | null;
  isProfileResume: boolean;
  generated: boolean;
  template: string | null;
  viewable: boolean;
}

export interface CandidateResumes {
  files: CandidateResumeFile[];
  activity: {
    generated: number;
    previews: number;
    usedAsProfileResume: number;
    blocked: number;
    templatesUsed: string[];
    recent: ResumeEventRow[];
    parses: ResumeParseRow[];
  };
}
