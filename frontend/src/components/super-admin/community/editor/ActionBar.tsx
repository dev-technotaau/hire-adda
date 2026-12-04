'use client';

import {
  AlertCircle,
  CalendarClock,
  Check,
  CloudOff,
  Eye,
  Loader2,
  Save,
  Send,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { timeLabel } from '@/lib/community/india-time';
import { cn } from '@/lib/utils';
import type { PostIssue } from '@/types/community-admin';
import ShortButton from './ShortButton';
import type { PostEditor } from './use-post-editor';

/**
 * The bar under the form (docs/community-feed/PLAN.md 6.2): whether
 * everything's saved, what the post still needs, and its buttons.
 */

/** What to say about the last save */
function saveText(editor: PostEditor): { text: string; icon: LucideIcon; bad?: boolean } {
  const { status, savedAt, isLive, state, problem } = editor;
  switch (status) {
    case 'new':
      return { text: 'Not saved yet', icon: Save };
    case 'unsaved':
      return { text: 'Unsaved changes', icon: Save };
    case 'saving':
      return { text: 'Saving…', icon: Loader2 };
    case 'offline':
      return {
        text: 'No connection. Your changes are safe on this computer, and will save when it’s back.',
        icon: CloudOff,
        bad: true,
      };
    case 'failed':
      return { text: problem ?? 'Your changes couldn’t be saved.', icon: AlertCircle, bad: true };
    case 'conflict':
      return { text: 'Not saved: this post has changed.', icon: AlertCircle, bad: true };
    case 'saved': {
      const when = savedAt ? ` at ${timeLabel(savedAt)}` : '';
      if (!isLive) return { text: `Draft saved${when}`, icon: Check };
      return state?.pendingAt
        ? { text: `Changes saved${when}, but not updated on the post yet`, icon: Check }
        : { text: savedAt ? `Updated${when}` : 'No changes', icon: Check };
    }
  }
}

export default function ActionBar({
  editor,
  missing,
  tried,
  readOnly,
  canPublish,
  busy,
  onGoTo,
  onPreview,
  onSave,
  onSchedule,
  onSend,
  onDiscard,
}: {
  editor: PostEditor;
  /** The first thing the post needs before it can go out */
  missing: PostIssue | null;
  /** Posting has been tried, so what's missing stands out */
  tried: boolean;
  readOnly: boolean;
  canPublish: boolean;
  busy: boolean;
  onGoTo: (issue: PostIssue) => void;
  onPreview: () => void;
  onSave: () => void;
  onSchedule: () => void;
  /** Post, or Update post */
  onSend: () => void;
  /** Take back the changes that aren't on the post yet */
  onDiscard: () => void;
}) {
  const { isLive, status, state } = editor;
  const saved = saveText(editor);
  const hasEdits = isLive && (Boolean(state?.pendingAt) || editor.dirty);

  return (
    <div className="shrink-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 shadow-sm sm:px-4 [@media(max-height:520px)]:py-1.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56 space-y-0.5">
          <p
            role="status"
            className={cn(
              'flex items-start gap-1.5 text-xs',
              saved.bad ? 'text-error font-medium' : 'text-[var(--text-secondary)]',
            )}
          >
            <saved.icon
              className={cn('mt-px h-3.5 w-3.5 shrink-0', status === 'saving' && 'animate-spin')}
              aria-hidden="true"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{saved.text}</span>
          </p>
          {!readOnly && canPublish && missing && (
            <button
              type="button"
              onClick={() => onGoTo(missing)}
              className={cn(
                'focus-visible:ring-primary/50 flex max-w-full items-start gap-1.5 rounded text-left text-sm underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none',
                tried ? 'text-error font-medium' : 'text-[var(--text)]',
              )}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">
                {missing.message}
              </span>
            </button>
          )}
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2 max-sm:w-full">
          <ShortButton label="Preview" icon={Eye} onClick={onPreview} className="xl:hidden" />
          {!readOnly && !isLive && (
            <ShortButton label="Save draft" icon={Save} disabled={busy} onClick={onSave} />
          )}
          {!readOnly && hasEdits && (
            <ShortButton label="Discard changes" icon={Undo2} disabled={busy} onClick={onDiscard} />
          )}
          {!readOnly && canPublish && !isLive && (
            <ShortButton
              label="Schedule"
              icon={CalendarClock}
              disabled={busy}
              onClick={onSchedule}
            />
          )}
          {!readOnly && canPublish && (
            <Tooltip
              content={`${isLive ? 'Update post' : 'Post'} (Ctrl+Enter)`}
              className="max-sm:flex-1"
            >
              <Button
                isLoading={busy}
                disabled={isLive && !hasEdits}
                leftIcon={<Send className="h-4 w-4" />}
                onClick={onSend}
                className="min-h-11 max-sm:w-full sm:min-h-0"
              >
                {isLive ? 'Update post' : 'Post'}
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
      {!readOnly && !canPublish && (
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {isLive
            ? 'Your changes are saved for someone who can publish to check and update.'
            : 'Someone who can publish posts can check this draft and post it.'}
        </p>
      )}
    </div>
  );
}
