import { FileText, Image, MessagesSquare, Table2, type LucideIcon } from 'lucide-react';
import type {
  Batch,
  BatchRow,
  BatchSource,
  BatchStatus,
  ItemStatus,
  PostsKind,
  SourceKind,
} from '@/types/community-bulk';

/** What Bulk Post's pages call things (docs/community-feed/PLAN.md 6.7). */

type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const many = (n: number, one: string, more = `${one}s`): string =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : more}`;

export const BATCH_STATUS: Record<BatchStatus, { label: string; tone: Tone }> = {
  ADDING: { label: 'Adding files', tone: 'neutral' },
  READING: { label: 'Getting posts ready', tone: 'info' },
  REVIEW: { label: 'Ready to check', tone: 'warning' },
  RUNNING: { label: 'Posting', tone: 'info' },
  DONE: { label: 'Finished', tone: 'success' },
  FAILED: { label: 'Stopped', tone: 'error' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  UNDONE: { label: 'Undone', tone: 'neutral' },
};

export const ITEM_STATUS: Record<ItemStatus, { label: string; tone: Tone }> = {
  READY: { label: 'Ready', tone: 'success' },
  NEEDS_FIX: { label: 'Needs a fix', tone: 'warning' },
  DUPLICATE: { label: 'Possible duplicate', tone: 'info' },
  BLOCKED: { label: 'Not allowed', tone: 'error' },
  FAILED: { label: 'Couldn’t be posted', tone: 'error' },
  CREATED: { label: 'Made', tone: 'success' },
  SKIPPED: { label: 'Details removed', tone: 'neutral' },
};

/** In the order staff look at them */
export const ITEM_ORDER: readonly ItemStatus[] = [
  'READY',
  'NEEDS_FIX',
  'DUPLICATE',
  'BLOCKED',
  'FAILED',
  'CREATED',
  'SKIPPED',
];

/** These can't be ticked or changed */
export const FIXED: ReadonlySet<ItemStatus> = new Set(['CREATED', 'SKIPPED']);

export const SOURCE_ICON: Record<SourceKind, LucideIcon> = {
  TABLE: Table2,
  TEXT: FileText,
  CHAT: MessagesSquare,
  PICTURES: Image,
};

/** How much is in a file, and about how many posts it makes */
export function sourceText({ kind, amount, posts }: BatchSource): string {
  const inIt = {
    TABLE: many(amount, 'row'),
    TEXT: many(amount, 'character'),
    CHAT: many(amount, 'message'),
    PICTURES: many(amount, 'picture'),
  }[kind];
  return `${inIt} · ${posts === 0 ? 'no posts yet' : many(posts, 'post')}`;
}

export const POSTS_KINDS: Array<{ value: PostsKind; label: string }> = [
  { value: 'AUTO', label: 'Requirements if they name a role, and social posts if not' },
  { value: 'REQUIREMENT', label: 'All requirements' },
  { value: 'SOCIAL', label: 'All social posts' },
];

/** A background job is working on it, so its page checks every few seconds */
export const isWorking = (batch: Batch | undefined): boolean =>
  batch?.status === 'READING' ||
  batch?.status === 'RUNNING' ||
  (batch?.status === 'UNDONE' && batch.undo?.done === false);

/** How a batch went, or how far it has got, in a few words */
export function resultText({ status, counts }: Pick<BatchRow, 'status' | 'counts'>): string {
  const made = counts.CREATED ?? 0;
  const failed = counts.FAILED ?? 0;
  const rest = ITEM_ORDER.filter((s) => s !== 'CREATED' && s !== 'FAILED').reduce(
    (n, item) => n + (counts[item] ?? 0),
    0,
  );
  const left = { REVIEW: 'to check', RUNNING: 'left' }[status as string] ?? 'not posted';
  return [
    made > 0 && `${many(made, 'post')} made`,
    failed > 0 && `${failed.toLocaleString('en-IN')} couldn’t be posted`,
    // While they're being made to check, there isn't a whole number yet
    rest > 0 && status !== 'READING' && `${rest.toLocaleString('en-IN')} ${left}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
