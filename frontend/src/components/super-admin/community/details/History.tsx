'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History as HistoryIcon, RotateCcw } from 'lucide-react';
import { CommunityUiProvider, type CardSettings } from '@/components/community/CommunityUi';
import PostCard from '@/components/community/PostCard';
import Button from '@/components/ui/Button';
import { confirmDialog } from '@/components/ui/dialog-service';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { dateTimeLabel } from '@/lib/community/india-time';
import { partNames } from '@/lib/community/post-content';
import { communityAdmin } from '@/services/community-admin.service';
import type { PostEvent, PostVersion, StaffPost } from '@/types/community-admin';
import { COMMUNITY_KEYS } from '../keys';
import { eventName, eventNote, versionName } from './names';

/**
 * What happened to a post, and how it was each time it was saved
 * (docs/community-feed/PLAN.md 7.3). Restoring an earlier version adds a new
 * one. For a live or scheduled post, it waits for Update post, like any edit.
 */

const FIRST = 10;

function Events({ events }: { events: PostEvent[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, FIRST);
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {shown.map((event, i) => {
          const note = eventNote(event);
          return (
            <li
              key={`${event.at}-${event.action}-${i}`}
              className="border-l-2 border-[var(--border)] pl-3 text-sm"
            >
              <p className="font-medium [overflow-wrap:anywhere] text-[var(--text)]">
                {eventName(event)}
              </p>
              {note && (
                <p dir="auto" className="[overflow-wrap:anywhere] text-[var(--text-secondary)]">
                  {note}
                </p>
              )}
              <p className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                {dateTimeLabel(event.at)}, {event.by?.name ?? 'Hire Adda (automatic)'}
              </p>
            </li>
          );
        })}
      </ol>
      {events.length > FIRST && (
        <Button size="sm" variant="outline" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${events.length}`}
        </Button>
      )}
    </div>
  );
}

function VersionDialog({
  post,
  number,
  latest,
  settings,
  onRestored,
  onClose,
}: {
  post: StaffPost;
  number: number;
  /** It's how the post is now */
  latest: boolean;
  settings: CardSettings;
  onRestored: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const { can } = usePermissions();
  const [busy, setBusy] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [...COMMUNITY_KEYS.history(post.id), 'version', number, post.version],
    queryFn: () => communityAdmin.version(post.id, number),
    staleTime: 60_000,
  });
  const isDraft = post.status === 'DRAFT';
  const different = data?.different ?? [];
  const canRestore =
    can(PERM.COMMUNITY_POSTS_EDIT) && post.status !== 'TRASHED' && different.length > 0;

  const restore = async () => {
    const sure = await confirmDialog({
      title: `Restore version ${number}?`,
      message: isDraft
        ? 'The draft goes back to how it was then. The way it is now stays in its versions.'
        : `${
            post.pending ? 'It replaces the changes that haven’t been updated yet. ' : ''
          }You can check it first: the post stays as it is until you press Update post.`,
      confirmLabel: 'Restore',
      variant: 'warning',
    });
    if (!sure) return;
    setBusy(true);
    try {
      await communityAdmin.restoreVersion(post.id, number, post.version);
      onRestored();
      if (isDraft) showToast.success(`Version ${number} restored`);
      else {
        showToast.success(`Version ${number} restored`, 'Check it, then press Update post.');
        router.push(ROUTES.SUPER_ADMIN.COMMUNITY.EDIT(post.id));
      }
      onClose();
    } catch (err) {
      showToast.error(errorMessage(err, 'It couldn’t be restored. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Version ${number}`}
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {canRestore && (
            <Button
              isLoading={busy}
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => void restore()}
            >
              Restore this version
            </Button>
          )}
        </div>
      }
    >
      {isLoading ? (
        <div role="status" aria-label="Opening the version">
          <Skeleton variant="rect" height={280} />
        </div>
      ) : !data ? (
        <div className="space-y-3 text-sm text-[var(--text-secondary)]" role="alert">
          <p>{errorMessage(error, 'This version couldn’t be opened.')}</p>
          <Button
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]">
            {versionName(data.version)} {dateTimeLabel(data.version.at)}
            {data.version.by ? ` by ${data.version.by.name}` : ''}.{' '}
            {different.length > 0
              ? `Different from the post now: ${partNames(different)}.`
              : latest
                ? 'This is how the post is now.'
                : 'It’s the same as the post now.'}
          </p>
          <CommunityUiProvider inert settings={settings}>
            <PostCard post={data.post} page />
          </CommunityUiProvider>
        </div>
      )}
    </Modal>
  );
}

function Versions({
  post,
  versions,
  settings,
  onRestored,
}: {
  post: StaffPost;
  versions: PostVersion[];
  settings: CardSettings;
  onRestored: () => void;
}) {
  const [all, setAll] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const shown = all ? versions : versions.slice(0, FIRST);
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-[var(--border)]">
        {shown.map((version, i) => (
          <li
            key={version.number}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm first:pt-0"
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium [overflow-wrap:anywhere] text-[var(--text)]">
                Version {version.number}: {versionName(version)}
                {i === 0 && <span className="sr-only"> (the latest)</span>}
              </p>
              {version.changed.length > 0 && (
                <p className="[overflow-wrap:anywhere] text-[var(--text-secondary)]">
                  {partNames(version.changed)}
                </p>
              )}
              <p className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                {dateTimeLabel(version.at)}, {version.by?.name ?? 'Hire Adda (automatic)'}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setViewing(version.number)}>
              View<span className="sr-only"> version {version.number}</span>
            </Button>
          </li>
        ))}
      </ul>
      {versions.length > FIRST && (
        <Button size="sm" variant="outline" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${versions.length}`}
        </Button>
      )}
      <p className="text-xs text-[var(--text-secondary)]">The last 50 versions are kept.</p>
      {viewing !== null && (
        <VersionDialog
          post={post}
          number={viewing}
          latest={versions[0]?.number === viewing}
          settings={settings}
          onRestored={onRestored}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

export default function History({ post, settings }: { post: StaffPost; settings: CardSettings }) {
  const client = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: COMMUNITY_KEYS.history(post.id),
    queryFn: () => communityAdmin.history(post.id),
  });

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading the history">
        <Skeleton variant="text" lines={4} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-3 text-sm text-[var(--text-secondary)]" role="alert">
        <p>{errorMessage(error, 'The history couldn’t be loaded.')}</p>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<RotateCcw className="h-4 w-4" />}
          onClick={() => void refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="min-w-0 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <HistoryIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> What happened
        </h3>
        {data.events.length > 0 ? (
          <Events events={data.events} />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">Nothing has been recorded yet.</p>
        )}
      </section>
      <section className="min-w-0 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" /> Saved versions
        </h3>
        {data.versions.length > 0 ? (
          <Versions
            post={post}
            versions={data.versions}
            settings={settings}
            onRestored={() => {
              for (const queryKey of [
                COMMUNITY_KEYS.post(post.id),
                COMMUNITY_KEYS.history(post.id),
                COMMUNITY_KEYS.lists,
              ]) {
                void client.invalidateQueries({ queryKey });
              }
            }}
          />
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">There are none yet.</p>
        )}
      </section>
    </div>
  );
}
