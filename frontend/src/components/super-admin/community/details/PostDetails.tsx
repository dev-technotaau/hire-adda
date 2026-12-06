'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { CommunityUiProvider, type CardSettings } from '@/components/community/CommunityUi';
import PostCard from '@/components/community/PostCard';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/dialog-service';
import ProgressBar from '@/components/ui/ProgressBar';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel, longDay, shortDate } from '@/lib/community/india-time';
import { ownLastDay, partNames } from '@/lib/community/post-content';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { ApiError } from '@/types/api';
import type { Person, StaffPost } from '@/types/community-admin';
import { useNavParent } from '@/components/layout/nav-parent';
import BackToList, { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';
import { countsOf } from '../lists/Counts';
import { RowActions, RowNote, StatusBadges } from '../lists/RowParts';
import { usePostActions } from '../lists/use-post-actions';
import PostReports from '../reports/PostReports';
import RemovalDialog from '../reports/RemovalDialog';
import History from './History';

/**
 * Everything about one post (docs/community-feed/PLAN.md 6.1): how visitors
 * see it, its counts, contacts and dates, what happened to it, and how it
 * was before.
 */

function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
        {children}
      </section>
    </Card>
  );
}

/** Names beside their values; anything empty is left out */
function Facts({ facts }: { facts: Array<[name: string, value: ReactNode]> }) {
  const shown = facts.filter(([, value]) => value !== null && value !== undefined && value !== '');
  return (
    <dl className="space-y-2.5 text-sm">
      {shown.map(([name, value]) => (
        <div key={name} className="grid grid-cols-1 gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-[var(--text-secondary)]">{name}</dt>
          <dd dir="auto" className="font-medium [overflow-wrap:anywhere] text-[var(--text)]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Notice({
  tone,
  children,
  actions,
}: {
  tone: 'amber' | 'red';
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm',
        tone === 'amber'
          ? 'border-amber-200 bg-amber-50 text-amber-950'
          : 'border-red-200 bg-red-50 text-red-950',
      )}
    >
      <div className="min-w-0 flex-1 basis-64 [overflow-wrap:anywhere]">{children}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const when = (at: string | null, by: Person | null = null): string | null =>
  at ? `${dateTimeLabel(at)}${by ? `, by ${by.name}` : ''}` : null;

function Counts({ post }: { post: StaffPost }) {
  if (post.publishedAt === null) {
    return (
      <p className="text-sm text-[var(--text-secondary)]">
        It hasn’t been published, so it has no counts yet.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-[var(--border)]">
      {countsOf(post).map(({ key, icon: Icon, name, value, more }) => (
        <li key={key} className="py-2.5 text-sm first:pt-0 last:pb-0">
          <p className="flex items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[var(--text)]">{name}</span>
            <span className="font-semibold text-[var(--text)] tabular-nums">
              {value.toLocaleString('en-IN')}
            </span>
          </p>
          {more && (
            <p className="mt-0.5 pl-6 text-xs leading-relaxed [overflow-wrap:anywhere] text-[var(--text-secondary)]">
              {more}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Contacts({ post }: { post: StaffPost }) {
  const { contacts } = post.content;
  const { contactConsent } = post;
  if (contacts.length === 0) {
    return <p className="text-sm text-[var(--text-secondary)]">This post has no contacts.</p>;
  }
  const link = (href: string, text: string) => (
    <a
      href={href}
      className="text-primary focus-visible:ring-primary/50 rounded-sm [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:outline-none"
    >
      {text}
    </a>
  );
  return (
    <div className="space-y-4">
      <ul className="space-y-4">
        {contacts.map((c, i) => (
          <li key={i} className="space-y-1">
            <Facts
              facts={[
                ['Name', [c.name, c.title].filter(Boolean).join(', ')],
                ['Phone', c.phone && link(`tel:${c.phone.replace(/[^\d+]/g, '')}`, c.phone)],
                ['WhatsApp', c.whatsapp],
                ['Email', c.email && link(`mailto:${c.email}`, c.email)],
                ['Best time to call', c.bestTime],
              ]}
            />
          </li>
        ))}
      </ul>
      <p className="text-xs text-[var(--text-secondary)]">
        {contactConsent
          ? `Permission to show them was confirmed ${
              contactConsent.by ? `by ${contactConsent.by.name} ` : ''
            }on ${shortDate(contactConsent.at)}.`
          : 'Nobody has confirmed permission to show them.'}
      </p>
    </div>
  );
}

function Poll({
  post,
  poll,
  canChange,
  onChanged,
}: {
  post: StaffPost;
  poll: NonNullable<StaffPost['poll']>;
  canChange: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const past = poll.closesAt !== null && new Date(poll.closesAt).getTime() <= openedAt;
  const ended = poll.endedAt !== null || past;
  const live = post.status === 'PUBLISHED' || post.status === 'ARCHIVED';

  const change = async (end: boolean) => {
    if (end) {
      const sure = await confirmDialog({
        title: 'End this poll now?',
        message: 'Nobody can vote or change their vote. You can open it again until its end date.',
        confirmLabel: 'End poll',
        variant: 'warning',
      });
      if (!sure) return;
    }
    setBusy(true);
    try {
      await communityAdmin.endPoll(post.id, end);
      showToast.success(end ? 'Poll ended' : 'Poll opened again');
      onChanged();
    } catch (err) {
      showToast.error(errorMessage(err, 'It didn’t work. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-sm">
      <p dir="auto" className="font-medium [overflow-wrap:anywhere] text-[var(--text)]">
        {post.content.poll?.question}
      </p>
      <ul className="space-y-3">
        {poll.options.map((option) => {
          const share = poll.voters > 0 ? Math.round((option.votes / poll.voters) * 100) : 0;
          return (
            <li key={option.key} className="space-y-1">
              <p className="flex items-baseline justify-between gap-3">
                <span dir="auto" className="min-w-0 [overflow-wrap:anywhere] text-[var(--text)]">
                  {option.text}
                </span>
                <span className="shrink-0 text-[var(--text-secondary)] tabular-nums">
                  {option.votes.toLocaleString('en-IN')} ({share}%)
                </span>
              </p>
              <ProgressBar value={share} />
            </li>
          );
        })}
      </ul>
      <p className="text-[var(--text-secondary)]">
        {poll.voters.toLocaleString('en-IN')} {poll.voters === 1 ? 'person' : 'people'} voted.{' '}
        {poll.endedAt
          ? `It was ended early, ${dateTimeLabel(poll.endedAt)}.`
          : poll.closesAt
            ? `${past ? 'It ended' : 'It ends'} ${dateTimeLabel(poll.closesAt)}.`
            : 'It has no end date.'}
      </p>
      {canChange && live && post.publishedAt && !(poll.endedAt && past) && !(past && ended) && (
        <Button
          size="sm"
          variant="outline"
          isLoading={busy}
          onClick={() => void change(poll.endedAt === null)}
        >
          {poll.endedAt === null ? 'End poll now' : 'Open poll again'}
        </Button>
      )}
    </div>
  );
}

export default function PostDetails({ id }: { id: string }) {
  const client = useQueryClient();
  const { can } = usePermissions();
  const {
    data: post,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: COMMUNITY_KEYS.post(id),
    queryFn: () => communityAdmin.post(id),
    staleTime: 10_000,
    retry: 1,
  });
  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });
  const setup = editor.data?.setup ?? null;
  const actions = usePostActions({ setup, publishers: editor.data?.publishers ?? [] });
  const [discarding, setDiscarding] = useState(false);
  const [removing, setRemoving] = useState(false);
  // In the sidebar, under the list it's in
  useNavParent(post ? LISTS[post.status].href : null);

  const gone = (error as unknown as ApiError | null)?.code === 'COMMUNITY_POST_NOT_FOUND';
  if (gone || (error && !post)) {
    return (
      <Card className="mx-auto w-full max-w-lg">
        <div className="space-y-4" role="alert">
          <h1 className="text-lg font-semibold text-[var(--text)]">
            {gone ? 'This post was deleted for good' : 'This post couldn’t be opened'}
          </h1>
          {!gone && (
            <p className="text-sm text-[var(--text-secondary)]">
              {errorMessage(error, 'Check your connection, then try again.')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!gone && (
              <Button leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => void refetch()}>
                Try again
              </Button>
            )}
            <Link
              href={gone ? ROUTES.SUPER_ADMIN.COMMUNITY.TRASH : ROUTES.SUPER_ADMIN.COMMUNITY.FEED}
              className={buttonVariants({ variant: 'outline' })}
            >
              {gone ? 'Go to Trash' : 'Go to Feed'}
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  if (isLoading || !post) {
    return (
      <div className="space-y-5" role="status">
        <span className="sr-only">Opening the post</span>
        <Skeleton variant="rect" height={96} />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,46rem)_minmax(26rem,1fr)]">
          <Skeleton variant="rect" height={480} />
          <Skeleton variant="rect" height={320} />
        </div>
      </div>
    );
  }

  const { content } = post;
  // Its last day or last date to apply, whichever is first: else it's the usual time
  const lastDay = ownLastDay(content);
  const isLive = post.status === 'PUBLISHED';
  const mayChange =
    post.canEdit &&
    (can(PERM.COMMUNITY_POSTS_CREATE) || can(PERM.COMMUNITY_POSTS_EDIT)) &&
    (!isLive || can(PERM.COMMUNITY_POSTS_PUBLISH));
  const mayRemove =
    can(PERM.COMMUNITY_REPORTS_RESOLVE) &&
    can(PERM.COMMUNITY_POSTS_EDIT) &&
    ((!isLive && post.status !== 'SCHEDULED') || can(PERM.COMMUNITY_POSTS_PUBLISH));
  const settings: CardSettings = {
    reactions: setup?.reactions ?? { useful: true, notUseful: true, share: true, polls: true },
    oneTapContact: setup?.oneTapContact ?? true,
    safetyMessage: setup?.safetyMessage ?? '',
  };
  const refresh = () => {
    for (const queryKey of [
      COMMUNITY_KEYS.post(id),
      COMMUNITY_KEYS.history(id),
      COMMUNITY_KEYS.lists,
    ]) {
      void client.invalidateQueries({ queryKey });
    }
  };

  const discard = async () => {
    const sure = await confirmDialog({
      title: 'Discard these changes?',
      message: 'The post stays as it was last updated. Visitors won’t see any difference.',
      confirmLabel: 'Discard changes',
      variant: 'danger',
    });
    if (!sure) return;
    setDiscarding(true);
    try {
      await communityAdmin.discardEdits(id);
      showToast.success('Changes discarded');
      refresh();
    } catch (err) {
      showToast.error(errorMessage(err, 'They couldn’t be discarded. Please try again.'));
    } finally {
      setDiscarding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <BackToList status={post.status} />
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className="text-sm font-semibold text-[var(--text-secondary)] tabular-nums">
              {postNumber(post.number)}
            </span>
            <StatusBadges row={post} />
          </div>
          <h1
            dir="auto"
            className="text-xl leading-snug font-bold [overflow-wrap:anywhere] text-[var(--text)] sm:text-2xl"
          >
            {post.post.title}
          </h1>
        </div>
        <RowActions row={post} actions={actions} details={false} />
      </div>

      <RowNote row={post} />
      {post.hiddenByReportsAt && (
        <Notice tone="red">
          Visitors can’t see this post: it was hidden after several reports,{' '}
          {dateTimeLabel(post.hiddenByReportsAt)}. Handle its reports to decide what happens next.
        </Notice>
      )}
      {post.pending && (
        <Notice
          tone="amber"
          actions={
            mayChange && post.status !== 'TRASHED' ? (
              <>
                <Link
                  href={ROUTES.SUPER_ADMIN.COMMUNITY.EDIT(id)}
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'bg-white')}
                >
                  Open them
                </Link>
                <Button
                  size="sm"
                  variant="outline"
                  className="bg-white"
                  isLoading={discarding}
                  onClick={() => void discard()}
                >
                  Discard
                </Button>
              </>
            ) : undefined
          }
        >
          <p className="font-semibold">Some changes haven’t been updated yet</p>
          <p>
            {post.editedParts.length > 0 ? `${partNames(post.editedParts)}. ` : ''}
            Last changed {when(post.pending.at, post.pending.by)}. Below is the post without them.
          </p>
        </Notice>
      )}
      {post.override && (
        <Notice tone="amber">
          <p className="font-semibold">Published past the money or ID check</p>
          <p>
            Reason: {post.override.reason} ({when(post.override.at, post.override.by)})
          </p>
        </Notice>
      )}

      {/* The card's column is as wide as the card (the feed's own width), and
          the rail takes the rest of the row (4 Dec 2026). The card's column
          used to take the rest, so a wide screen left a gap between the card
          and the rail. The rail stops at 48rem on the widest screens */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,46rem)_minmax(26rem,1fr)]">
        <section className="min-w-0 space-y-3">
          <h2 className="text-base font-semibold text-[var(--text)]">
            {isLive ? 'How visitors see it' : 'How it looks'}
          </h2>
          {isLive && setup && !setup.pageOn && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-950">
              The Community Feed is off, so visitors will see this post once it’s switched on.
            </p>
          )}
          <div className="max-w-[46rem]">
            <CommunityUiProvider inert settings={settings}>
              <PostCard post={post.post} eager />
            </CommunityUiProvider>
          </div>
        </section>

        <div className="min-w-0 space-y-5 xl:max-w-[48rem]">
          <Section title="Counts">
            <Counts post={post} />
          </Section>
          {post.poll && (
            <Section title="Poll">
              <Poll post={post} poll={post.poll} canChange={mayChange} onChanged={refresh} />
            </Section>
          )}
          <Section title="Contacts">
            <Contacts post={post} />
            {mayRemove && (
              <Button size="sm" variant="outline" onClick={() => setRemoving(true)}>
                Remove someone’s details
              </Button>
            )}
          </Section>
          <Section title="Dates and people">
            <Facts
              facts={[
                ['Written', when(post.createdAt, post.createdBy)],
                ['Last saved', when(post.updatedAt, post.updatedBy)],
                [
                  'Goes out',
                  post.status === 'SCHEDULED' ? when(post.scheduledAt, post.scheduledBy) : null,
                ],
                ['Published', when(post.publishedAt, post.publishedBy)],
                ['Reposted', when(post.repostedAt)],
                ['Edited', when(post.editedAt)],
                ['Open until', lastDay ? longDay(lastDay) : when(post.endsAt)],
                [
                  'Closed',
                  post.closedAt
                    ? `${when(post.closedAt)}${
                        post.closedReason === 'ENDED' ? ', on its end date' : ''
                      }`
                    : null,
                ],
                ['Moves to Archive', isLive ? when(post.archiveDueAt) : null],
                ['Archived', post.status === 'ARCHIVED' ? when(post.archivedAt) : null],
                ['Deleted', post.status === 'TRASHED' ? when(post.trashedAt) : null],
                ['Gone for good after', post.deletedOn ? shortDate(post.deletedOn) : null],
              ]}
            />
          </Section>
          {(content.source || content.notes || post.batch) && (
            <Section title="Only for staff">
              <Facts
                facts={[
                  ['Source', content.source],
                  [
                    'Notes',
                    content.notes && <span className="whitespace-pre-line">{content.notes}</span>,
                  ],
                  ['Bulk Post batch', post.batch?.name],
                ]}
              />
            </Section>
          )}
        </div>
      </div>

      {can(PERM.COMMUNITY_REPORTS_VIEW) && post.publishedAt && (
        <Section title="Reports">
          <PostReports postId={id} />
        </Section>
      )}
      <Section title="History">
        <History post={post} settings={settings} />
        {/* Refused attempts and who looked at it are only in the audit log */}
        <AuditHistoryLink kind="record" id={id} entity="CommunityPost" />
      </Section>
      {removing && (
        <RemovalDialog postId={id} number={post.number} onClose={() => setRemoving(false)} />
      )}
      {actions.dialogs}
    </div>
  );
}
