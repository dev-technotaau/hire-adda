'use client';

import { useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { exactTime } from '@/lib/community/india-time';
import { BULK_CHUNK, communityAdmin } from '@/services/community-admin.service';
import type { ApiError } from '@/types/api';
import type {
  BulkResult,
  EditorSetup,
  PostStatus,
  PublisherContent,
  SavedPublisher,
  StaffRow,
} from '@/types/community-admin';
import { PublisherDialog } from '../editor/PublisherField';
import { COMMUNITY_KEYS } from '../keys';
import ScheduleDialog from '../ScheduleDialog';
import ShareKitDialog from '../ShareKit';
import { ACTIONS, actionLabel, DOING, DONE, UNDO, type ListAction } from './actions';
import BulkTimesDialog from './BulkTimesDialog';
import {
  DeleteDialog,
  LabelsDialog,
  OutcomeDialog,
  posts,
  ProgressDialog,
  ReopenDialog,
  type BulkOutcome,
  type BulkProgress,
} from './ListDialogs';

/**
 * Everything the lists' buttons do (docs/community-feed/PLAN.md 6.5), for
 * one post or several. Several go through the same code in the API as each
 * post's own button, a few at a time. Anything that's skipped says why.
 */

/** Posts to change: one with its row, or several by id */
export interface Target {
  status: PostStatus;
  ids: string[];
  /** The rows that are on screen; all of them, when there's only one */
  rows: StaffRow[];
}

type Open =
  | {
      kind: 'times' | 'publisher' | 'labels' | 'reopen' | 'delete';
      action: ListAction;
      target: Target;
    }
  | { kind: 'share'; row: StaffRow };

type Extra = Record<string, unknown>;
/** What each request sends for some of the posts */
type Body = (ids: string[]) => Extra;

const sameFor =
  (extra: Extra = {}): Body =>
  (ids) => ({ ids, ...extra });

const nameOf = (row: StaffRow): string => postNumber(row.number);

export function usePostActions({
  setup,
  publishers,
  onChanged,
}: {
  /** Null until they've loaded */
  setup: EditorSetup | null;
  publishers: SavedPublisher[];
  /** These posts were changed, and may have left the list */
  onChanged?: (ids: string[]) => void;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<BulkProgress | null>(null);
  const [outcome, setOutcome] = useState<(BulkOutcome & { action: ListAction }) | null>(null);
  const stop = useRef(false);

  const refresh = (ids: string[]) => {
    onChanged?.(ids);
    // Other lists get it too: a post that leaves one goes to another
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.all });
    // The sidebar's badges
    void client.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
  };

  // ── One post ──

  /** Run one post's change. Says what happened, and how to fix or undo it. */
  const one = async (
    action: Exclude<ListAction, 'share' | 'copy'>,
    row: StaffRow,
    run: () => Promise<unknown>,
    about?: string,
  ): Promise<void> => {
    setBusy(row.id);
    try {
      await run();
      refresh([row.id]);
      const undo = UNDO[action];
      showToast.success(`${nameOf(row)} ${DONE[action]}`, {
        description: about,
        ...(undo
          ? { action: { label: 'Undo', onClick: () => void undoOne(row, undo) } }
          : action === 'publish'
            ? { action: { label: 'Share kit', onClick: () => setOpen({ kind: 'share', row }) } }
            : {}),
      });
    } finally {
      setBusy(null);
    }
  };

  const undoOne = async (row: StaffRow, action: 'unarchive' | 'archive' | 'restore') => {
    try {
      const { post } = await communityAdmin[action](row.id);
      refresh([row.id]);
      // Archiving a scheduled post takes it off the schedule
      const lost = row.status === 'SCHEDULED' && post?.status === 'DRAFT';
      if (lost) {
        showToast.info(
          `${nameOf(row)} is in Drafts now`,
          'Schedule it again if you still need to.',
        );
      } else showToast.success(`Undone: ${nameOf(row)} is back where it was`);
    } catch (err) {
      showToast.error(errorMessage(err, 'It couldn’t be undone.'));
    }
  };

  /** What's wrong, with a way to fix a post that didn't pass its checks */
  const failed = (err: unknown, row: StaffRow) => {
    const fixable = (err as Partial<ApiError> | null)?.code === 'COMMUNITY_CHECKS';
    showToast.error(
      errorMessage(err, 'It didn’t work. Please try again.'),
      fixable && row.canEdit
        ? {
            action: {
              label: 'Open it',
              onClick: () => router.push(ROUTES.SUPER_ADMIN.COMMUNITY.EDIT(row.id)),
            },
          }
        : undefined,
    );
    // It may have been changed or moved by someone else
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.lists });
  };

  const copy = async (row: StaffRow) => {
    setBusy(row.id);
    try {
      const made = await communityAdmin.copy(row.id, crypto.randomUUID());
      refresh([]);
      showToast.success(`${nameOf(row)} copied as ${postNumber(made.number)}`, {
        description: 'It’s in Drafts, without its end date, pin or contact permission.',
        action: {
          label: 'Open it',
          onClick: () => router.push(ROUTES.SUPER_ADMIN.COMMUNITY.EDIT(made.id)),
        },
      });
    } catch (err) {
      failed(err, row);
    } finally {
      setBusy(null);
    }
  };

  const startOne = async (action: ListAction, row: StaffRow): Promise<void> => {
    const { id } = row;
    const target: Target = { status: row.status, ids: [id], rows: [row] };
    try {
      switch (action) {
        case 'share':
          return setOpen({ kind: 'share', row });
        case 'copy':
          return await copy(row);
        case 'schedule':
        case 'reschedule':
          return setOpen({ kind: 'times', action, target });
        case 'publisher':
        case 'labels':
        case 'delete':
          return setOpen({ kind: action, action, target });
        case 'reopen': {
          const ended = row.endsAt !== null && new Date(row.endsAt) <= new Date();
          if (ended) return setOpen({ kind: 'reopen', action, target });
          return await one(action, row, () => communityAdmin.reopen(id, null));
        }
        case 'publish': {
          const sure = await confirmDialog({
            title: `${actionLabel(action, row.status)}: ${nameOf(row)}`,
            message: setup?.pageOn
              ? 'It goes live on the Community Feed straight away, as it was last saved.'
              : 'It’s published as it was last saved. The Community Feed is off, so visitors will see it once the feed is switched on.',
            confirmLabel: 'Publish',
            variant: 'warning',
          });
          if (!sure) return undefined;
          return await one(action, row, async () => {
            const { pinFull } = await communityAdmin.publish(id);
            if (pinFull) {
              showToast.info('It isn’t pinned', '3 posts already are. Unpin one first.');
            }
          });
        }
        case 'top':
          return await one(
            action,
            row,
            () => communityAdmin.moveToTop(id),
            'It shows as Reposted. You can do this once a day for each post.',
          );
        case 'unschedule':
        case 'archive':
        case 'unarchive':
        case 'close':
        case 'pin':
        case 'unpin':
        case 'trash':
        case 'restore':
          return await one(action, row, () => communityAdmin[action](id));
      }
    } catch (err) {
      failed(err, row);
    }
    return undefined;
  };

  // ── Several posts ──

  const many = async (action: ListAction, ids: string[], body: Body): Promise<void> => {
    const { bulk } = ACTIONS[action];
    if (!bulk || ids.length === 0) return;
    stop.current = false;
    const doing = DOING[action] ?? 'Changing';
    const show = (done: number) =>
      setProgress({ doing, done, total: ids.length, stopping: stop.current });
    show(0);

    const results: BulkResult[] = [];
    let stopped: string | null = null;
    for (let at = 0; at < ids.length && !stop.current; at += BULK_CHUNK) {
      try {
        const sent = await communityAdmin.bulk({
          action: bulk,
          ...body(ids.slice(at, at + BULK_CHUNK)),
        });
        results.push(...sent.results);
      } catch (err) {
        stopped = errorMessage(err, 'the connection dropped');
        break;
      }
      show(Math.min(ids.length, at + BULK_CHUNK));
    }
    setProgress(null);

    const worked = results.filter((r) => r.ok).map((r) => r.id);
    const left = Math.max(0, ids.length - results.length);
    refresh(results.map((r) => r.id));
    const done = DONE[action as keyof typeof DONE];
    if (results.length === worked.length && left === 0) {
      const undo = UNDO[action];
      showToast.success(
        `${posts(worked.length)} ${done}`,
        undo
          ? { action: { label: 'Undo', onClick: () => void many(undo, worked, sameFor()) } }
          : undefined,
      );
    } else setOutcome({ action, done, results, left, stopped });
  };

  const startMany = async (action: ListAction, target: Target): Promise<void> => {
    const { ids, status } = target;
    const count = ids.length;
    const label = actionLabel(action, status);
    switch (action) {
      case 'schedule':
      case 'reschedule':
        return setOpen({ kind: 'times', action, target });
      case 'publisher':
      case 'labels':
      case 'reopen':
      case 'delete':
        return setOpen({ kind: action, action, target });
      case 'publish':
      case 'trash':
      case 'archive':
      case 'unarchive':
      case 'unschedule':
      case 'close': {
        const about: Record<typeof action, string> = {
          publish: `Each goes ${
            setup?.pageOn ? 'live straight away' : 'out, for visitors to see once the feed is on'
          }, as it was last saved. Any that don’t pass their checks are skipped, with the reason.`,
          trash: `They stay in Trash for a while, and you can restore them from there.`,
          archive:
            'Visitors won’t see them any more. Scheduled posts lose their time, so unarchiving puts those in Drafts.',
          unarchive:
            'Posts that were live go back to their place in the feed. The rest go to Drafts.',
          unschedule: 'They move to Drafts, and won’t go out until they’re scheduled again.',
          close: 'They’re marked Closed, and their contact and apply buttons go.',
        };
        const sure = await confirmDialog({
          title: `${label}: ${posts(count)}`,
          message: about[action],
          confirmLabel: label,
          variant: action === 'trash' ? 'danger' : 'warning',
        });
        return sure ? many(action, ids, sameFor()) : undefined;
      }
      case 'restore':
        return many(action, ids, sameFor());
      default:
        return undefined;
    }
  };

  const start = (action: ListAction, target: Target) => {
    const [row] = target.rows;
    if (target.ids.length === 1 && row?.id === target.ids[0]) void startOne(action, row);
    else void startMany(action, target);
  };

  // ── The windows ──

  const close = () => setOpen(null);

  const windows = (): ReactNode => {
    if (!open) return null;
    if (open.kind === 'share') {
      return <ShareKitDialog id={open.row.id} number={open.row.number} onClose={close} />;
    }
    const { action, target } = open;
    const { ids } = target;
    const single = ids.length === 1 && target.rows[0]?.id === ids[0] ? target.rows[0] : null;
    /** Close the window first, then show how far it's got */
    const go = (body: Body) => {
      close();
      void many(action, ids, body);
    };

    switch (open.kind) {
      case 'times':
        if (!single) {
          return (
            <BulkTimesDialog
              ids={ids}
              action={action as 'schedule' | 'reschedule'}
              scheduling={setup?.scheduling ?? null}
              onConfirm={(times) => {
                // Only the ones it could work out a time for
                const at = new Map(times.map((t) => [t.id, t.at]));
                close();
                void many(action, [...at.keys()], (chunk) => ({
                  items: chunk.map((id) => ({ id, at: at.get(id) })),
                }));
              }}
              onClose={close}
            />
          );
        }
        return (
          <ScheduleDialog
            title={
              action === 'schedule'
                ? `Schedule ${nameOf(single)}`
                : `Change ${nameOf(single)}’s time`
            }
            confirmLabel={action === 'schedule' ? 'Schedule' : 'Change time'}
            initial={single.scheduledAt}
            postingFrom={setup?.scheduling.from}
            onConfirm={async (at) => {
              await one(
                action as 'schedule' | 'reschedule',
                single,
                () =>
                  action === 'schedule'
                    ? communityAdmin.schedule(single.id, { at })
                    : communityAdmin.reschedule(single.id, at),
                `It will go out on ${exactTime(at)}.`,
              );
              close();
            }}
            onClose={close}
          />
        );
      case 'publisher': {
        if (!setup) return null;
        const now = single?.post.publisher;
        return (
          <PublisherDialog
            value={
              now && !now.official ? { name: now.name, line: now.line ?? '', kind: now.kind } : null
            }
            standard={setup.publisher}
            saved={publishers}
            limits={setup.limits}
            title={single ? `Publisher of ${nameOf(single)}` : `Publisher of ${posts(ids.length)}`}
            confirmLabel="Change publisher"
            onChoose={async (publisher: PublisherContent | null) => {
              if (single) {
                await one('publisher', single, () =>
                  communityAdmin.setPublisher(single.id, publisher),
                );
              } else go(sameFor({ publisher }));
            }}
            onClose={close}
          />
        );
      }
      case 'labels':
        return (
          <LabelsDialog
            count={ids.length}
            current={single?.post.labels ?? []}
            suggestions={setup?.posting.labels ?? []}
            limits={setup?.limits ?? { labels: 5, label: 30 }}
            onSave={async (add, remove) => {
              if (single) {
                await one('labels', single, () => communityAdmin.setLabels(single.id, add, remove));
              } else go(sameFor({ add, remove }));
            }}
            onClose={close}
          />
        );
      case 'reopen':
        return (
          <ReopenDialog
            count={ids.length}
            needsDate={single !== null}
            onReopen={async (endsOn) => {
              if (single) {
                await one('reopen', single, () => communityAdmin.reopen(single.id, endsOn));
              } else go(sameFor({ endsOn }));
            }}
            onClose={close}
          />
        );
      case 'delete':
        return (
          <DeleteDialog
            count={ids.length}
            name={single && `${nameOf(single)}: ${single.post.title}`}
            onDelete={async () => {
              if (single) await one('delete', single, () => communityAdmin.remove(single.id));
              else go(sameFor({ confirm: 'DELETE' }));
            }}
            onClose={close}
          />
        );
    }
  };

  const undoOutcome = outcome ? UNDO[outcome.action] : undefined;
  const dialogs = (
    <>
      {windows()}
      {progress && (
        <ProgressDialog
          progress={progress}
          onStop={() => {
            stop.current = true;
            setProgress((now) => now && { ...now, stopping: true });
          }}
        />
      )}
      {outcome && (
        <OutcomeDialog
          outcome={outcome}
          onUndo={
            undoOutcome
              ? () => {
                  const worked = outcome.results.filter((r) => r.ok).map((r) => r.id);
                  setOutcome(null);
                  void many(undoOutcome, worked, sameFor());
                }
              : undefined
          }
          onClose={() => setOutcome(null)}
        />
      )}
    </>
  );

  return {
    start,
    /** The one post being changed now */
    busy,
    /** A bulk action is running */
    running: progress !== null,
    dialogs,
  };
}

export type PostActions = ReturnType<typeof usePostActions>;
