/**
 * The resume checkup (backend services/resume-checkup.ts): what a
 * candidate's resume has, what the PDF can't be made without, and what would
 * make it stronger. The profile page's Generate section and the resume
 * builder show it (components/candidate/resume-builder/ResumeCheckup.tsx).
 */

export type CheckLevel = 'required' | 'recommended' | 'optional';

/** The profile page's section where a check is put right */
export type CheckupSection =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'projects'
  | 'certifications'
  | 'awards'
  | 'languages'
  | 'social';

export type ResumeStrength = 'not-ready' | 'getting-there' | 'good' | 'strong' | 'excellent';

export interface ResumeCheck {
  id: string;
  level: CheckLevel;
  done: boolean;
  /** What the resume has, as a name: "Phone number" */
  label: string;
  /** What to do while it isn't done: "Add your phone number" */
  action: string;
  /** Why it matters */
  why: string;
  /** The entries it's about, or how far along it is */
  detail?: string;
  section: CheckupSection;
  /** The field's id in that section, to scroll to */
  focus?: string;
  /** The check this one waits on: shown once that one is done */
  after?: string;
  /** Asked before the PDF is made while this isn't done; never blocks (27 Nov 2026) */
  confirm?: string;
}

/** The old lists' item (before 25 Nov 2026) */
export interface ResumeReadinessItem {
  field: string;
  message: string;
  section: string;
}

export interface ResumeCheckup {
  /** Every required check is done: the PDF can be made */
  canGenerate: boolean;
  /** 0 to 100 */
  score: number;
  strength: ResumeStrength;
  /** The next strength, and how many of the next steps reach it */
  next: { strength: ResumeStrength; steps: number } | null;
  /** Asked for projects and passing years rather than jobs */
  fresher: boolean;
  /** What the PDF still needs, as a sentence (null once it can be made) */
  needs: string | null;
  /** Required, then recommended, then optional; most useful first within each */
  checks: ResumeCheck[];
  errors: ResumeReadinessItem[];
  warnings: ResumeReadinessItem[];
  suggestions: ResumeReadinessItem[];
}
