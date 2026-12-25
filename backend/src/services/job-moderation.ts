import type { Prisma } from '@prisma/client';
import { AppError } from '../exceptions';
import { htmlToPlainText } from '../utils/rich-text';
import { moderationService } from './moderation.service';
import { ASKED_NOW } from './screening-questions';

/**
 * What candidates read on a job, screened for prohibited terms
 * (moderation.service, the Super Admin's keyword list) when it's posted, when
 * it's edited and when it goes live (28 Nov 2026;
 * docs/benefits-and-job-fields/PLAN.md section 7). Before, only the title,
 * description and requirements were screened, and only when a job was
 * posted: the rest of a job, and every edit, never were.
 */

/** Text fields (rich text is read as its words) */
export const JOB_SCREENED_TEXT = [
  'title',
  'role',
  'summary',
  'description',
  'keyResponsibilities',
  'keyTechnicalSkills',
  'preferredSkillsText',
  'requirements',
  'benefits',
  'interviewProcess',
  'walkInVenue',
  'walkInInstructions',
  'clientCompanyName',
] as const;

/** Lists of words the employer typed */
export const JOB_SCREENED_LISTS = [
  'skillsRequired',
  'niceToHaveSkills',
  'certificationsRequired',
  'tags',
  'jobPerks',
] as const;

const SCREENED = new Set<string>([
  ...JOB_SCREENED_TEXT,
  ...JOB_SCREENED_LISTS,
  'benefitItems',
  'screeningQuestions',
]);

type AnyJob = Record<string, unknown>;

const words = (v: unknown): string => (typeof v === 'string' && v.trim() ? htmlToPlainText(v) : '');

/** The words of the employer's own benefit items and the notes on any item */
function benefitWords(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const { label, note } = item as { label?: unknown; note?: unknown };
    if (typeof label === 'string') out.push(label);
    if (typeof note === 'string') out.push(note);
  }
  return out;
}

/** A screening question's words: the question, its options, the ideal answer */
function questionWords(questions: unknown): string[] {
  if (!Array.isArray(questions)) return [];
  const out: string[] = [];
  for (const q of questions) {
    if (!q || typeof q !== 'object') continue;
    const { question, idealAnswer, options } = q as {
      question?: unknown;
      idealAnswer?: unknown;
      options?: unknown;
    };
    if (typeof question === 'string') out.push(question);
    if (typeof idealAnswer === 'string') out.push(idealAnswer);
    if (Array.isArray(options)) {
      for (const o of options) {
        if (typeof o === 'string') out.push(o);
        else if (
          o &&
          typeof o === 'object' &&
          typeof (o as { label?: unknown }).label === 'string'
        ) {
          out.push((o as { label: string }).label);
        }
      }
    }
  }
  return out;
}

/** All the words a job shows candidates, as one text */
export function jobScreenText(job: AnyJob): string {
  const parts: string[] = [];
  for (const field of JOB_SCREENED_TEXT) parts.push(words(job[field]));
  for (const field of JOB_SCREENED_LISTS) {
    const list = job[field];
    if (Array.isArray(list)) for (const v of list) if (typeof v === 'string') parts.push(v);
  }
  parts.push(...benefitWords(job.benefitItems), ...questionWords(job.screeningQuestions));
  return parts.filter(Boolean).join(' \n ');
}

/** A job's screened fields, as the database holds them (for an edit's whole-job check) */
export const JOB_SCREEN_SELECT = {
  ...Object.fromEntries([...JOB_SCREENED_TEXT, ...JOB_SCREENED_LISTS].map((f) => [f, true])),
  benefitItems: true,
  status: true,
  screeningQuestions: {
    where: ASKED_NOW,
    select: { question: true, idealAnswer: true, options: true },
  },
} as Prisma.JobPostSelect;

/** Whether an edit touches anything candidates read */
export function touchesScreenedText(update: AnyJob): boolean {
  return Object.keys(update ?? {}).some((key) => SCREENED.has(key));
}

/**
 * Refuse a job whose words carry prohibited terms, as a new post always was
 * (two or more terms: medium or high severity), naming the terms.
 */
export function assertJobContentClean(job: AnyJob): void {
  const result = moderationService.screenContent(jobScreenText(job));
  if (result.severity === 'high' || result.severity === 'medium') {
    throw new AppError(
      `Job content contains prohibited terms: ${result.flaggedTerms.join(', ')}. Please revise your listing.`,
      400,
      'CONTENT_FLAGGED'
    );
  }
}

/**
 * A company's own benefit names and its notes (28 Nov 2026): they show on
 * every one of its job pages ("Also at {Company}"), so they're screened as a
 * job's words are, on every save of the profile (the employer, onboarding
 * and staff alike).
 */
export function assertBenefitItemsClean(items: unknown): void {
  const text = benefitWords(items).join(' \n ');
  if (!text.trim()) return;
  const result = moderationService.screenContent(text);
  if (result.severity === 'high' || result.severity === 'medium') {
    throw new AppError(
      `Benefits contain prohibited terms: ${result.flaggedTerms.join(', ')}. Please revise them.`,
      400,
      'CONTENT_FLAGGED'
    );
  }
}
