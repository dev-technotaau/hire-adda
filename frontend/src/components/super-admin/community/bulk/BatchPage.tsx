'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Ban, Check, Download, Pencil, RotateCcw } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Skeleton from '@/components/ui/Skeleton';
import { confirmDialog } from '@/components/ui/dialog-service';
import { ROUTES } from '@/constants/routes';
import { useListHref, useUrlParam } from '@/hooks/use-url-state';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import { communityBulk } from '@/services/community-bulk.service';
import type { ApiError } from '@/types/api';
import type { Batch, BatchStatus } from '@/types/community-bulk';
import BottomBar, { BottomBarSpace } from '../BottomBar';
import Notice from '../editor/Notice';
import ShortButton from '../editor/ShortButton';
import { COMMUNITY_KEYS } from '../keys';
import AddStep from './AddStep';
import ItemList from './ItemList';
import { BATCH_STATUS, many } from './names';
import PostStep from './PostStep';
import Results, { Working } from './Results';
import { useBatch, useBulkSetup, useRowsToFix, type BatchState } from './use-batch';

/**
 * One batch (docs/community-feed/PLAN.md 6.7): add and set up files, check
 * the posts they make, then post them. Once it's started, how it's going
 * and how it went.
 */

const STEPS = ['Add and set up', 'Check', 'Post'] as const;

/** Which step it's at, from 0 */
const stepOf = (status: BatchStatus, posting: boolean): number => {
  if (status === 'ADDING') return 0;
  return status === 'READING' || (status === 'REVIEW' && !posting) ? 1 : 2;
};

function Steps({ now }: { now: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" aria-label="Steps">
      {STEPS.map((name, i) => (
        <li
          key={name}
          aria-current={i === now ? 'step' : undefined}
          className={cn(
            'flex items-center gap-2',
            i === now ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-secondary)]',
          )}
        >
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              i < now && 'bg-green-700 text-white',
              i === now && 'bg-primary text-white',
              i > now && 'border border-[var(--border-hover)] bg-white',
            )}
          >
            {i < now ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Done:</span>
              </>
            ) : (
              i + 1
            )}
          </span>
          {name}
          {i < STEPS.length - 1 && (
            <span aria-hidden="true" className="ml-1 hidden h-px w-8 bg-[var(--border)] sm:block" />
          )}
        </li>
      ))}
    </ol>
  );
}

function Title({ state, batch }: { state: BatchState; batch: Batch }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(batch.name);
  const { label, tone } = BATCH_STATUS[batch.status];
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);

  if (editing) {
    return (
      <form
        className="flex max-w-xl flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void state
            .act(() => communityBulk.rename(batch.id, name.trim()))
            .then((saved) => saved && setEditing(false));
        }}
      >
        <div className="min-w-0 flex-1 basis-56">
          <Input
            ref={field}
            label="Name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={!name.trim()} isLoading={state.busy}>
          Save
        </Button>
        <Button variant="outline" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1
        dir="auto"
        className="min-w-0 text-2xl font-bold [overflow-wrap:anywhere] text-[var(--text)]"
      >
        {batch.name}
      </h1>
      <Badge variant={tone}>{label}</Badge>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Change its name"
        tooltip="Change its name"
        onClick={() => {
          setName(batch.name);
          setEditing(true);
        }}
      >
        <Pencil className="h-4 w-4" />
      </Button>
    </div>
  );
}

export default function BatchPage({ id }: { id: string }) {
  const state = useBatch(id);
  const { batch, error, refetch, act, busy } = state;
  const bulk = useBulkSetup();
  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });
  const [step, setStep] = useUrlParam<'check' | 'post'>('step', 'check', ['check', 'post']);
  const page = useRef<HTMLDivElement>(null);
  const { download, downloading } = useRowsToFix(id);
  const back = useListHref(ROUTES.SUPER_ADMIN.COMMUNITY.BULK);

  if (!batch) {
    const gone = (error as unknown as ApiError | null)?.code === 'COMMUNITY_BATCH_NOT_FOUND';
    return error ? (
      <Card>
        <div role="alert">
          <EmptyState
            icon={RotateCcw}
            title={gone ? 'This batch doesn’t exist any more' : 'The batch couldn’t be opened'}
            description={errorMessage(error, 'Check your connection, then try again.')}
            action={
              gone ? (
                <Link href={back} className={buttonVariants({ variant: 'outline' })}>
                  Go to Bulk Post
                </Link>
              ) : (
                <Button onClick={() => void refetch()}>Try again</Button>
              )
            }
          />
        </div>
      </Card>
    ) : (
      <div role="status" className="space-y-4">
        <span className="sr-only">Opening the batch</span>
        <Skeleton variant="rect" height={64} />
        <Skeleton variant="rect" height={260} />
      </div>
    );
  }

  const { status } = batch;
  const reviewing = status === 'REVIEW';
  const posting = reviewing && step === 'post';
  const going = ['ADDING', 'READING', 'REVIEW', 'RUNNING'].includes(status);
  const ended = !going;
  const anyMade = Object.keys(batch.posts).length > 0;

  const cancel = async () => {
    const running = status === 'RUNNING';
    const sure = await confirmDialog({
      title: running ? 'Stop this batch?' : 'Cancel this batch?',
      message: running
        ? 'Posts it has already made stay. You can open it again for the rest, or undo it.'
        : 'Nothing more is posted from it. You can open it again later.',
      confirmLabel: running ? 'Stop it' : 'Cancel the batch',
      cancelLabel: 'Keep going',
      variant: 'warning',
    });
    if (sure) void act(() => communityBulk.cancel(id));
  };

  const goBack = async () => {
    const sure = await confirmDialog({
      title: 'Go back and change what’s added?',
      message:
        'The posts are made again when you come back, so any changes you’ve made to them here are lost.',
      confirmLabel: 'Go back',
      cancelLabel: 'Stay here',
      variant: 'warning',
    });
    if (sure) void act(() => communityBulk.back(id));
  };

  const toFix = (batch.counts.NEEDS_FIX ?? 0) + (batch.counts.BLOCKED ?? 0);

  return (
    <div ref={page} className="space-y-6">
      <div className="space-y-4">
        <Link
          href={back}
          className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" /> Back to Bulk Post
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Title key={batch.name} state={state} batch={batch} />
          {going && (
            <Button
              variant="outline"
              className="bg-white"
              disabled={busy}
              leftIcon={<Ban className="h-4 w-4" />}
              onClick={() => void cancel()}
            >
              {status === 'RUNNING' ? 'Stop' : 'Cancel the batch'}
            </Button>
          )}
        </div>
        {going && <Steps now={stepOf(status, posting)} />}
      </div>

      {going && batch.error && (
        <Notice tone="amber" title="The posts couldn’t be made yet">
          {batch.error}
        </Notice>
      )}

      {status === 'ADDING' && (
        <AddStep state={state} batch={batch} setup={bulk.data} alongside={page} />
      )}
      {status === 'ADDING' && bulk.error && !bulk.data && (
        <Notice
          tone="red"
          title="Part of this page couldn’t be loaded"
          actions={
            <Button size="sm" onClick={() => void bulk.refetch()}>
              Try again
            </Button>
          }
        >
          {errorMessage(bulk.error, 'Check your connection, then try again.')}
        </Notice>
      )}
      {(status === 'READING' || status === 'RUNNING') && <Working batch={batch} />}

      {reviewing && !posting && (
        <>
          <div className="space-y-3">
            <p className="max-w-3xl text-sm text-[var(--text-secondary)]">
              Untick any you don’t want. Possible duplicates start unticked, and posts that aren’t
              allowed can’t be posted. A post that doesn’t name a company says “Company name
              hidden”. Contact permission is asked for once, in the next step.
            </p>
            {batch.unused.length > 0 && (
              <Notice
                tone="amber"
                title={`${many(batch.unused.length, 'picture')} ${
                  batch.unused.length === 1 ? 'isn’t' : 'aren’t'
                } used, because no row names ${batch.unused.length === 1 ? 'it' : 'them'}`}
              >
                {batch.unused.slice(0, 10).join(', ')}
                {batch.unused.length > 10 && ` and ${batch.unused.length - 10} more`}
              </Notice>
            )}
            {toFix > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="bg-white"
                isLoading={downloading}
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => void download()}
              >
                Download the {many(toFix, 'row')} to fix
              </Button>
            )}
          </div>
          <ItemList batch={batch} editor={editor.data?.setup} checking />
          <BottomBarSpace />
          <BottomBar alongside={page} label="Carry on with the batch">
            <p
              className="mr-auto min-w-0 flex-1 basis-40 text-sm text-[var(--text)]"
              aria-live="polite"
            >
              <strong className="font-semibold">
                {many(batch.toPost.publish, 'post')} ticked and ready
              </strong>
              {batch.toPost.drafts > batch.toPost.publish &&
                `, and ${many(batch.toPost.drafts - batch.toPost.publish, 'more needs', 'more need')} a fix`}
            </p>
            <div className="flex gap-2 max-sm:w-full">
              {!anyMade && (
                <ShortButton
                  label="Change what’s added"
                  icon={ArrowLeft}
                  disabled={busy}
                  onClick={() => void goBack()}
                />
              )}
              <Button
                disabled={batch.toPost.drafts === 0 || busy}
                rightIcon={<ArrowRight className="h-4 w-4" />}
                className="max-sm:flex-1"
                onClick={() => setStep('post')}
              >
                Next: post them
              </Button>
            </div>
          </BottomBar>
        </>
      )}
      {posting &&
        (editor.data ? (
          <PostStep
            state={state}
            batch={batch}
            setup={editor.data.setup}
            publishers={editor.data.publishers}
            alongside={page}
            onBack={() => setStep('check')}
            onStarted={() => setStep('check')}
          />
        ) : editor.error ? (
          <Notice
            tone="red"
            title="Part of this page couldn’t be loaded"
            actions={
              <Button size="sm" onClick={() => void editor.refetch()}>
                Try again
              </Button>
            }
          >
            {errorMessage(editor.error, 'Check your connection, then try again.')}
          </Notice>
        ) : (
          <div role="status">
            <span className="sr-only">Loading</span>
            <Skeleton variant="rect" height={320} />
          </div>
        ))}

      {ended && <Results state={state} batch={batch} />}
      {(ended || status === 'RUNNING') && Object.keys(batch.counts).length > 0 && (
        <section aria-label="Its posts" className="space-y-3">
          <h2 className="text-lg font-semibold text-[var(--text)]">Its posts</h2>
          <ItemList batch={batch} editor={editor.data?.setup} checking={false} />
        </section>
      )}
    </div>
  );
}
