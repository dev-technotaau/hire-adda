import type {
  SuggestionEntryRow,
  SuggestionOwnerKind,
  SuggestionSource,
  SuggestionStatus,
} from '@/types/suggestions-admin';

/** How the suggestion lists' admin pages name things (/super-admin/suggestions). */

export const STATUS_LABEL: Record<SuggestionStatus, string> = {
  PENDING: 'Waiting for review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  MERGED: 'Other spelling',
};

export const STATUS_BADGE: Record<
  SuggestionStatus,
  'success' | 'warning' | 'error' | 'neutral' | 'info'
> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'error',
  MERGED: 'neutral',
};

export const SOURCE_LABEL: Record<SuggestionSource, string> = {
  SEED: 'Starter list',
  ADMIN: 'Added by an admin',
  USER: 'Added by people',
  JOB_FEED: 'From job feeds',
};

export const KIND_LABEL: Record<SuggestionOwnerKind, string> = {
  CANDIDATE: 'Candidate',
  COMPANY: 'Company',
  JOB: 'Job',
};

export const STATUS_OPTIONS = (Object.keys(STATUS_LABEL) as SuggestionStatus[]).map((value) => ({
  value,
  label: STATUS_LABEL[value],
}));

export const SOURCE_OPTIONS = (Object.keys(SOURCE_LABEL) as SuggestionSource[]).map((value) => ({
  value,
  label: SOURCE_LABEL[value],
}));

const NUMBER = new Intl.NumberFormat('en-IN');
export const fmtNum = (n: number) => NUMBER.format(n);

export const fmtWhen = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';

export const fmtDate = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

/** "3 people", "1 open job" */
export const plural = (n: number, one: string, many: string) =>
  `${fmtNum(n)} ${n === 1 ? one : many}`;

/**
 * Why an entry is or isn't offered to everyone, in a sentence: the rule is
 * approved, or waiting with `people` people or an open job using it.
 */
export function offeredBecause(
  e: Pick<SuggestionEntryRow, 'status' | 'live' | 'peopleCount' | 'jobCount' | 'mergedInto'>,
  people: number,
): string {
  switch (e.status) {
    case 'APPROVED':
      return 'Offered to everyone: approved.';
    case 'REJECTED':
      return 'Offered to no one: rejected. What people already saved stays on their records.';
    case 'MERGED':
      return e.mergedInto
        ? `Another spelling of “${e.mergedInto.text}”: typing it saves “${e.mergedInto.text}”, and its uses count there.`
        : 'Another spelling of an entry that no longer exists.';
    case 'PENDING':
      if (e.live) {
        return e.jobCount > 0
          ? `Offered to everyone while it waits: ${plural(e.jobCount, 'open job uses', 'open jobs use')} it.`
          : `Offered to everyone while it waits: ${plural(e.peopleCount, 'person uses', 'people use')} it.`;
      }
      return `Not offered yet: it needs ${people} people or an open job using it (${plural(
        e.peopleCount,
        'person',
        'people',
      )} now), or your approval.`;
  }
}

/** An audit action of the suggestion lists, in words. */
export const ACTION_LABEL: Record<string, string> = {
  SUGGESTION_APPROVE: 'Approved',
  SUGGESTION_REJECT: 'Rejected',
  SUGGESTION_SEND_TO_REVIEW: 'Sent back to review',
  SUGGESTION_CREATE: 'Added',
  SUGGESTION_IMPORT: 'Added in bulk',
  SUGGESTION_UPDATE: 'Edited',
  SUGGESTION_MERGE: 'Merged',
  SUGGESTION_UNMERGE: 'Merge undone',
  SUGGESTION_PIN: 'Pinned',
  SUGGESTION_UNPIN: 'Unpinned',
  SUGGESTION_DELETE: 'Deleted',
  SUGGESTION_BULK: 'Changed in bulk',
  SUGGESTION_RECORDS_UPDATED: 'Spelling changed in records',
  SUGGESTION_GROUP_UPDATE: 'Contextual list edited',
};

/** The error code and message an action failed with. */
export function errorOf(err: unknown): { code?: string; message: string; details?: unknown } {
  const e = err as { code?: string; message?: string; details?: unknown } | undefined;
  return {
    code: e?.code,
    message: e?.message || 'Something went wrong. Try again.',
    details: e?.details,
  };
}
