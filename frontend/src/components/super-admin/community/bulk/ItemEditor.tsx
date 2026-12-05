'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Eye,
  ListChecks,
  RotateCcw,
  Save,
} from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { useListHref } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { sameContent } from '@/lib/community/post-content';
import { stillFilled, type SmartFilled } from '@/lib/community/smart-fill';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import { communityBulk } from '@/services/community-bulk.service';
import type { ApiError } from '@/types/api';
import type {
  EditorSetup,
  MediaView,
  PostContent,
  PostIssue,
  SavedPublisher,
} from '@/types/community-admin';
import type { Batch, BatchItemDetail } from '@/types/community-bulk';
import { EditorProvider, goToField, type EditorContextValue } from '../editor/context';
import Notice from '../editor/Notice';
import PostFields from '../editor/PostFields';
import PreviewPanel from '../editor/PreviewPanel';
import ShortButton from '../editor/ShortButton';
import {
  CHECK_MS,
  loadChecks,
  loadPreview,
  PREVIEW_MS,
  useFollowing,
} from '../editor/use-following';
import { useLeaveGuard } from '../editor/use-leave-guard';
import { usePostUploads } from '../editor/use-post-uploads';
import { COMMUNITY_KEYS } from '../keys';
import { FIXED } from './names';
import { batchKey, itemsKey, useBatch } from './use-batch';

/**
 * Changing a post in a batch before it's posted (docs/community-feed/
 * PLAN.md 6.7), in Create Post's own form. It's only saved when staff press
 * Save, and nothing is posted from here.
 */

/** Asked for once, for the whole batch */
const ASKED_LATER = 'CONSENT';

/** What the post was read from, to compare it with */
function Original({ rows }: { rows: BatchItemDetail['original'] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="focus-visible:ring-primary/50 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-4 py-3 text-left text-sm font-semibold text-[var(--text)] focus-visible:ring-2 focus-visible:outline-none sm:px-5"
      >
        What this was read from
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      <div
        id={id}
        hidden={!open}
        data-lenis-prevent
        className="relative max-h-96 space-y-4 overflow-y-auto overscroll-contain border-t border-[var(--border)] px-4 py-3 sm:px-5"
      >
        {rows.map((cells, i) => (
          <dl key={i} className="space-y-2 text-sm">
            {cells.map(({ name, value }) => (
              <div key={name}>
                <dt className="text-xs font-medium text-[var(--text-secondary)]">{name}</dt>
                <dd
                  dir="auto"
                  className="[overflow-wrap:anywhere] whitespace-pre-wrap text-[var(--text)]"
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </div>
  );
}

function Form({
  batch,
  item,
  setup,
  publishers,
  onReload,
}: {
  batch: Batch;
  item: BatchItemDetail;
  setup: EditorSetup;
  publishers: SavedPublisher[];
  onReload: () => void;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const back = useListHref(ROUTES.SUPER_ADMIN.COMMUNITY.BATCH(batch.id));

  const [content, setContent] = useState(item.content as PostContent);
  const [media, setMedia] = useState<Record<string, MediaView>>(item.media);
  const [saved, setSaved] = useState({ content, updatedAt: item.updatedAt });
  const [saving, setSaving] = useState(false);
  /** Someone else changed it, or the batch has moved on */
  const [conflict, setConflict] = useState<string | null>(null);
  const [tried, setTried] = useState(item.status === 'NEEDS_FIX' || item.status === 'BLOCKED');
  const [fill, setFill] = useState<SmartFilled | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const change = useCallback<EditorContextValue['change']>(
    (make) => setContent((old) => (typeof make === 'function' ? make(old) : { ...old, ...make })),
    [],
  );
  const addMedia = useCallback(
    (view: MediaView) => setMedia((all) => ({ ...all, [view.id]: view })),
    [],
  );
  const uploads = usePostUploads({ startMedia: item.media, addMedia, change });

  const done = FIXED.has(item.status) || item.made !== null;
  const readOnly = done || batch.status !== 'REVIEW' || conflict !== null;
  const changed = content !== saved.content && !sameContent(content, saved.content);

  const preview = useFollowing(content, null, PREVIEW_MS, loadPreview);
  const checks = useFollowing(content, null, CHECK_MS, loadChecks);
  const errors = useMemo(
    () => (checks.data?.errors ?? []).filter((issue) => issue.code !== ASKED_LATER),
    [checks.data],
  );
  const missing: PostIssue | null =
    errors[0] ??
    (uploads.busy
      ? { code: 'UPLOADING', field: 'media', message: 'Wait for your uploads to finish.' }
      : null);

  const filled = useMemo(() => stillFilled(fill, content), [fill, content]);
  const context = useMemo<EditorContextValue>(
    () => ({
      content,
      change,
      media,
      addMedia,
      uploads,
      // Contact permission is for the whole batch, so the form doesn't ask for it
      setup: { ...setup, contactConsent: false },
      publishers,
      readOnly,
      pollLocked: false,
      filled,
      issues: tried ? errors : [],
    }),
    [content, change, media, addMedia, uploads, setup, publishers, readOnly, filled, tried, errors],
  );

  const toFix = batch.counts.NEEDS_FIX ?? 0;
  const othersToFix = toFix - (item.status === 'NEEDS_FIX' ? 1 : 0);

  useLeaveGuard({
    reason: () => {
      if (uploads.busy) return 'Your uploads haven’t finished. They’ll stop if you leave now.';
      return changed ? 'Your changes to this post haven’t been saved.' : null;
    },
    save: async () => undefined,
  });

  /** Save it. Null: it wasn't, and they've been told why. */
  const save = async (): Promise<BatchItemDetail | null> => {
    if (saving || readOnly) return null;
    if (uploads.busy) {
      showToast.info('Wait for your uploads to finish.');
      return null;
    }
    setSaving(true);
    const sent = content;
    try {
      const next = await communityBulk.saveItem(batch.id, item.id, {
        content: sent,
        updatedAt: saved.updatedAt,
      });
      setSaved({ content: sent, updatedAt: next.updatedAt });
      setFill(null);
      await client.invalidateQueries({ queryKey: itemsKey(batch.id) });
      await client.invalidateQueries({ queryKey: batchKey(batch.id), exact: true });
      return next;
    } catch (err) {
      const { code } = (err ?? {}) as Partial<ApiError>;
      if (code?.startsWith('COMMUNITY_BATCH')) setConflict(errorMessage(err));
      showToast.error(errorMessage(err, 'It couldn’t be saved. Please try again.'));
      return null;
    } finally {
      setSaving(false);
    }
  };

  /** Show what it still needs. */
  const stillWrong = (next: BatchItemDetail): boolean => {
    if (next.status !== 'NEEDS_FIX' && next.status !== 'BLOCKED') return false;
    setTried(true);
    showToast.info('It’s saved, but it isn’t ready yet.', next.errors[0]?.message);
    const field = next.errors[0]?.field;
    if (field) requestAnimationFrame(() => goToField(field));
    return true;
  };

  const onSave = async () => {
    const next = await save();
    if (!next || stillWrong(next)) return;
    showToast.success('Saved');
    router.push(back);
  };

  const onNext = async () => {
    const next = changed ? await save() : item;
    if (!next || (changed && stillWrong(next))) return;
    try {
      const { rows } = await communityBulk.items(batch.id, {
        status: 'NEEDS_FIX',
        page: 1,
        pageSize: 50,
      });
      const others = rows.filter((row) => row.id !== item.id);
      const following = others.find((row) => row.position > item.position) ?? others[0];
      if (following) {
        router.push(ROUTES.SUPER_ADMIN.COMMUNITY.BATCH_POST(batch.id, following.id));
      } else {
        showToast.success('That was the last one to fix');
        router.push(back);
      }
    } catch (err) {
      showToast.error(errorMessage(err, 'The next one couldn’t be found. Please try again.'));
    }
  };

  // Ctrl+S saves, instead of the browser saving the page
  const shortcut = useRef(onSave);
  useEffect(() => {
    shortcut.current = onSave;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const saves = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      if (!saves || e.key.toLowerCase() !== 's') return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      if (!e.repeat) void shortcut.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const panel = (
    <PreviewPanel
      post={preview.data}
      setup={setup}
      updating={!preview.current}
      failed={preview.failed}
      onRetry={preview.retry}
    />
  );
  const look = [
    ...item.notes,
    ...item.repeats.map((other) => `It may repeat ${postNumber(other.number)}: ${other.headline}.`),
    ...(item.repeatsInBatch.length > 0
      ? [`It may repeat number ${item.repeatsInBatch.slice(0, 5).join(', ')} in this batch.`]
      : []),
  ];

  return (
    <EditorProvider value={context}>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex min-h-0 flex-1 gap-6">
          <div
            data-lenis-prevent
            // Room for the fields' focus rings, which scrolling would cut off
            className="relative -m-1 min-w-0 flex-1 overflow-y-auto overscroll-contain p-1"
          >
            <div className="mx-auto max-w-4xl space-y-4">
              <div>
                <Link
                  href={back}
                  className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" /> Back to the batch
                </Link>
                <h1 className="text-2xl font-bold text-[var(--text)]">
                  Change post {item.position}
                </h1>
                <p
                  dir="auto"
                  className="text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
                >
                  {[item.source, item.ref].filter(Boolean).join(' · ')}
                </p>
              </div>

              {conflict && (
                <Notice
                  tone="red"
                  title="Your changes weren’t saved"
                  actions={
                    <Button size="sm" variant="outline" className="bg-white" onClick={onReload}>
                      Open it again
                    </Button>
                  }
                >
                  {conflict}
                </Notice>
              )}
              {!conflict && done && (
                <Notice tone="blue" title="This post can’t be changed here any more">
                  {item.made
                    ? `It has become ${postNumber(item.made.number)}. Change it there instead.`
                    : 'It has been posted, or someone’s details were removed from it.'}
                </Notice>
              )}
              {!conflict && !done && batch.status !== 'REVIEW' && (
                <Notice tone="blue" title="Posts can only be changed while the batch is checked">
                  Go back to the batch to see how it’s going.
                </Notice>
              )}
              {!readOnly && item.error && (
                <Notice tone="amber" title="It couldn’t be posted">
                  {item.error}
                </Notice>
              )}
              {look.length > 0 && (
                <Notice tone="amber" title={look.length === 1 ? 'To look at' : 'Things to look at'}>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {look.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </Notice>
              )}

              <Original rows={item.original} />
              <PostFields
                preview={preview.data}
                offered={checks.data?.offered ?? []}
                typeFixed={false}
                onFilled={setFill}
              />
            </div>
          </div>

          <aside
            aria-label="Preview"
            data-lenis-prevent
            className="relative hidden w-[25rem] shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border)] bg-[var(--bg-tertiary)] p-4 min-[1800px]:w-[46.5rem] xl:block 2xl:w-[30rem]"
          >
            {panel}
          </aside>
        </div>

        <div className="shrink-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 shadow-sm sm:px-4 [@media(max-height:520px)]:py-1.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-56 space-y-0.5">
              <p
                role="status"
                className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]"
              >
                {changed ? (
                  <Save className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Check className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                {changed ? 'Not saved yet' : 'No unsaved changes'}
              </p>
              {!readOnly && missing && (
                <button
                  type="button"
                  onClick={() => {
                    setTried(true);
                    requestAnimationFrame(() => goToField(missing.field));
                  }}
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
              <ShortButton
                label="Preview"
                icon={Eye}
                className="xl:hidden"
                onClick={() => setPreviewing(true)}
              />
              {!readOnly && (
                <Button
                  variant={othersToFix > 0 ? 'outline' : 'primary'}
                  disabled={!changed}
                  isLoading={saving}
                  leftIcon={<Save className="h-4 w-4" />}
                  className="max-sm:flex-auto"
                  onClick={() => void onSave()}
                >
                  Save
                </Button>
              )}
              {!readOnly && othersToFix > 0 && (
                <Button
                  disabled={saving}
                  leftIcon={<ListChecks className="h-4 w-4" />}
                  className="max-sm:flex-auto"
                  onClick={() => void onNext()}
                >
                  {changed ? 'Save and fix the next one' : 'Fix the next one'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {previewing && (
        <Modal isOpen onClose={() => setPreviewing(false)} title="How it will look" size="xl">
          {panel}
        </Modal>
      )}
    </EditorProvider>
  );
}

export default function ItemEditor({ batchId, itemId }: { batchId: string; itemId: string }) {
  const { batch, error: batchError, refetch: refetchBatch } = useBatch(batchId);
  const back = useListHref(ROUTES.SUPER_ADMIN.COMMUNITY.BATCH(batchId));
  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });
  const item = useQuery({
    // Read afresh each time it's opened, then left alone while it's changed
    queryKey: [...batchKey(batchId), 'to-edit', itemId],
    queryFn: () => communityBulk.item(batchId, itemId),
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  /** Opened again after a conflict: the form starts over with what's on the server */
  const [opened, setOpened] = useState(0);

  const error = item.error ?? batchError ?? editor.error;
  const cleared = item.data !== undefined && item.data.content === null;
  if (cleared || (error && (!item.data || !batch || !editor.data))) {
    const { code } = ((error as unknown as ApiError | null) ?? {}) as Partial<ApiError>;
    const gone = cleared || code?.endsWith('NOT_FOUND');
    return (
      <Card className="mx-auto w-full max-w-lg">
        <div className="space-y-4" role="alert">
          <h1 className="text-lg font-semibold text-[var(--text)]">
            {cleared ? 'This post’s details have been cleared' : 'This post couldn’t be opened'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {cleared
              ? 'What Bulk Post reads is kept for 30 days, or until someone’s details in it are removed.'
              : errorMessage(error, 'Check your connection, then try again.')}
          </p>
          <div className="flex flex-wrap gap-2">
            {!gone && (
              <Button
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={() => {
                  void item.refetch();
                  void refetchBatch();
                  void editor.refetch();
                }}
              >
                Try again
              </Button>
            )}
            <Link href={back} className={buttonVariants({ variant: 'outline' })}>
              Back to the batch
            </Link>
          </div>
        </div>
      </Card>
    );
  }
  if (!item.data || !batch || !editor.data) {
    return (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_25rem]" role="status">
        <span className="sr-only">Opening the post</span>
        <div className="space-y-4">
          <Skeleton variant="rect" height={48} />
          <Skeleton variant="rect" height={96} />
          <Skeleton variant="rect" height={280} />
        </div>
        <div className="hidden xl:block">
          <Skeleton variant="rect" height={440} />
        </div>
      </div>
    );
  }
  return (
    <Form
      key={opened}
      batch={batch}
      item={item.data}
      setup={editor.data.setup}
      publishers={editor.data.publishers}
      onReload={() => {
        void refetchBatch();
        void item.refetch().then(() => setOpened((n) => n + 1));
      }}
    />
  );
}
