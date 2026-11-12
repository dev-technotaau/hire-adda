import type { EducationEntry } from '@/types/candidate';
import {
  EDUCATION_BOARD_LABELS,
  SCHOOL_MEDIUM_LABELS,
  TWELFTH_STREAM_LABELS,
} from '@/constants/enums';

/** The code as the labels list it ("science" finds SCIENCE), or undefined. */
function codeIn(labels: Record<string, string>, value: string): string | undefined {
  if (!value) return undefined;
  const own = (k: string) => Object.prototype.hasOwnProperty.call(labels, k);
  return own(value) ? value : own(value.toUpperCase()) ? value.toUpperCase() : undefined;
}

/** A code's label, or '' for none and for "Other" (which says nothing). */
function labelOf(labels: Record<string, string>, value: string): string {
  const code = codeIn(labels, value);
  const label = code ? labels[code] : '';
  return label && label !== 'Other' ? label : '';
}

/**
 * An education entry's title as people read it. A 10th or 12th entry keeps
 * its board's code in `degree` and its stream or medium's in `field`, which
 * read as "STATE_BOARD in SCIENCE" when shown as they are:
 *   - 12th (CBSE) in Science
 *   - 10th (Maharashtra State Board · English medium)
 *   - B.Tech in Computer Science Engineering
 * A school entry read from a resume can hold the resume's own words
 * ("Higher Secondary Certificate") instead of a code; those show as written.
 */
export function educationTitle(edu: {
  educationLevel?: string | null;
  degree?: string | null;
  field?: string | null;
  fieldOfStudy?: string | null;
  boardState?: string | null;
}): string {
  const degree = (edu.degree ?? '').trim();
  const field = (edu.field || edu.fieldOfStudy || '').trim();
  if (edu.educationLevel !== 'TENTH' && edu.educationLevel !== 'TWELFTH') {
    return degree ? [degree, field && `in ${field}`].filter(Boolean).join(' ') : field;
  }
  const tenth = edu.educationLevel === 'TENTH';
  // 12th's stream, or 10th's medium: a code's label, or the words as written.
  // Older 10th entries took a stream here, which 10th doesn't have.
  const stream = tenth
    ? ''
    : codeIn(TWELFTH_STREAM_LABELS, field)
      ? labelOf(TWELFTH_STREAM_LABELS, field)
      : field;
  const medium = !tenth
    ? ''
    : codeIn(SCHOOL_MEDIUM_LABELS, field)
      ? labelOf(SCHOOL_MEDIUM_LABELS, field) && `${labelOf(SCHOOL_MEDIUM_LABELS, field)} medium`
      : codeIn(TWELFTH_STREAM_LABELS, field)
        ? ''
        : field;

  const boardCode = codeIn(EDUCATION_BOARD_LABELS, degree) === degree && degree !== '';
  // "10th Standard" stands in until a board is chosen
  const standIn = /^1[02]th standard$/i.test(degree);
  if (degree && !boardCode && !standIn) {
    if (tenth) return medium ? `${degree} (${medium})` : degree;
    return [degree, stream && `in ${stream}`].filter(Boolean).join(' ');
  }

  const board =
    degree === 'CAMBRIDGE'
      ? tenth
        ? 'Cambridge IGCSE'
        : 'Cambridge A Level'
      : degree === 'IB'
        ? 'IB'
        : boardCode
          ? labelOf(EDUCATION_BOARD_LABELS, degree)
          : '';
  const state = edu.boardState?.trim();
  const where = degree === 'STATE_BOARD' && state ? `${state} State Board` : board;
  if (tenth) {
    const inside = [where, medium].filter(Boolean).join(' · ');
    return inside ? `10th (${inside})` : '10th';
  }
  return `12th${where ? ` (${where})` : ''}${stream ? ` in ${stream}` : ''}`;
}

/**
 * Returns a fresh `EducationEntry` with the given level and all other fields reset.
 *
 * Why: when a candidate changes the education level on an entry (e.g. Bachelor → 12th),
 * the downstream fields (institution, degree, field, grade, etc.) carry over from the
 * previous level and no longer match the new context. Resetting avoids mixed state
 * (e.g. a 12th Standard entry still showing a college name or a specialization).
 *
 * Degree is auto-filled for TENTH/TWELFTH since those are fixed values.
 * The top-level `highestEducationLevel` and `highestDegree` fields are unaffected —
 * those live outside entry-level state and are preserved by the caller.
 */
export function resetEducationEntryForLevel(level: string): EducationEntry {
  return {
    educationLevel: level,
    institution: '',
    degree: level === 'TENTH' ? '10th Standard' : level === 'TWELFTH' ? '12th Standard' : '',
    boardState: '',
    field: '',
    fieldOfStudy: '',
    startDate: '',
    endDate: '',
    grade: '',
    gradeType: undefined,
    courseType: undefined,
    specialization: '',
    description: '',
    activities: '',
  };
}
