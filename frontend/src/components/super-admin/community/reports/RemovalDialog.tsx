'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Film, Music, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { MediaView, Removable } from '@/types/community-admin';
import { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';
import { posts } from '../lists/ListDialogs';

/**
 * Remove someone's details from a post (docs/community-feed/PLAN.md 6.9, 8):
 * the numbers and emails chosen, any names or other words, and photos or
 * files. They go from the post, its unsaved edits, its earlier versions and
 * its batch, and can't be brought back.
 */

const MOST_WORDS = 5;

const PLACES: Record<Removable['details'][number]['where'][number], string> = {
  post: 'the post',
  edits: 'changes not updated yet',
  versions: 'earlier versions',
};

function MediaChoice({
  media,
  chosen,
  onToggle,
}: {
  media: MediaView;
  chosen: boolean;
  onToggle: () => void;
}) {
  const picture = media.still ?? media.sizes[0]?.url ?? (media.kind === 'IMAGE' ? media.url : null);
  const Icon = media.kind === 'VIDEO' ? Film : media.kind === 'AUDIO' ? Music : FileText;
  const name = media.fileName ?? 'Upload';
  return (
    <li
      className={cn(
        'min-w-0 space-y-2 rounded-lg border p-2',
        chosen ? 'border-error bg-red-50' : 'border-[var(--border)]',
      )}
    >
      <div className="flex h-24 items-center justify-center overflow-hidden rounded bg-[var(--bg-tertiary)]">
        {picture ? (
          // Already a small copy
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt="" className="h-full w-full object-contain" />
        ) : (
          <Icon className="h-8 w-8 text-[var(--text-secondary)]" aria-hidden="true" />
        )}
      </div>
      <Checkbox
        checked={chosen}
        onChange={onToggle}
        labelClassName="min-h-11 items-center sm:min-h-8"
        label={<span className="[overflow-wrap:anywhere]">{name}</span>}
      />
    </li>
  );
}

const toggled = (list: ReadonlySet<string>, id: string): Set<string> => {
  const next = new Set(list);
  if (!next.delete(id)) next.add(id);
  return next;
};

export default function RemovalDialog({
  postId,
  number,
  reportId = null,
  reason: givenReason = '',
  onRemoved,
  onClose,
}: {
  postId: string;
  number: number;
  /** The request this answers */
  reportId?: string | null;
  reason?: string;
  /** Once they've been removed, before the window closes */
  onRemoved?: () => Promise<void>;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: COMMUNITY_KEYS.removable(postId),
    queryFn: () => communityAdmin.removable(postId),
    // Personal details: never kept, and always as they are now
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [media, setMedia] = useState<ReadonlySet<string>>(new Set());
  const [words, setWords] = useState('');
  const [block, setBlock] = useState(false);
  const [reason, setReason] = useState(givenReason);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wordList = words
    .split('\n')
    .map((word) => word.trim())
    .filter(Boolean);

  const remove = async () => {
    if (chosen.size + media.size + wordList.length === 0) {
      setProblem('Choose what to remove.');
      return;
    }
    if (wordList.length > MOST_WORDS) {
      setProblem(`Add up to ${MOST_WORDS} names or words, one on each line.`);
      return;
    }
    if (wordList.some((word) => word.length < 3 || word.length > 80)) {
      setProblem('Each name or word needs 3 to 80 characters.');
      return;
    }
    if (reason.trim().length < 3) {
      setProblem('Say why, in a few words.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const done = await communityAdmin.removeDetails(postId, {
        details: [...chosen],
        words: wordList,
        mediaIds: [...media],
        block,
        reason: reason.trim(),
        reportId,
      });
      if (done.filesLeft > 0) {
        showToast.warning('Some files couldn’t be deleted yet', {
          description:
            'They’re off the post, but storage didn’t answer. The nightly clean-up will try again if it’s switched on in Settings.',
          duration: 15_000,
        });
      }
      if (done.problems.length > 0) {
        showToast.warning(`${postNumber(number)} needs another look`, {
          description: `${done.problems[0]} You may want to fix, close or archive it.`,
          duration: 15_000,
        });
      }
      await onRemoved?.();
      for (const queryKey of [
        COMMUNITY_KEYS.post(postId),
        COMMUNITY_KEYS.history(postId),
        COMMUNITY_KEYS.lists,
        COMMUNITY_KEYS.reports,
        COMMUNITY_KEYS.blocked,
      ]) {
        void client.invalidateQueries({ queryKey });
      }
      showToast.success(
        'Details removed',
        done.blocked > 0
          ? `${done.blocked} ${done.blocked === 1 ? 'was' : 'were'} blocked from being posted again.`
          : undefined,
      );
      onClose();
    } catch (err) {
      setProblem(errorMessage(err, 'They couldn’t be removed. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const others = data?.others.filter(
    (other) => chosen.size === 0 || other.has.some((id) => chosen.has(id)),
  );

  return (
    <Modal
      isOpen
      onClose={busy ? () => undefined : onClose}
      title={`Remove details from ${postNumber(number)}`}
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            isLoading={busy}
            disabled={!data}
            onClick={() => void remove()}
          >
            Remove for good
          </Button>
        </div>
      }
    >
      {isLoading ? (
        <div role="status" aria-label="Looking for details" className="space-y-3">
          <Skeleton variant="rect" height={120} />
          <Skeleton variant="rect" height={120} />
        </div>
      ) : !data ? (
        <div role="alert" className="space-y-3 text-sm text-[var(--text-secondary)]">
          <p>{errorMessage(error, 'The post couldn’t be opened.')}</p>
          <Button
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="space-y-6 text-sm text-[var(--text)]">
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Make sure the details belong to the person who asked. They’re removed from the post,
              its changes, its earlier versions and its batch, and can’t be brought back.
            </span>
          </p>

          <fieldset className="space-y-2">
            <legend className="font-semibold">Numbers and emails</legend>
            {data.details.length === 0 ? (
              <p className="text-[var(--text-secondary)]">There are none in this post.</p>
            ) : (
              <>
                <ul className="space-y-1">
                  {data.details.map((detail) => (
                    <li key={detail.id}>
                      <Checkbox
                        checked={chosen.has(detail.id)}
                        onChange={() => setChosen(toggled(chosen, detail.id))}
                        labelClassName="min-h-11 sm:min-h-0"
                        label={<span className="[overflow-wrap:anywhere]">{detail.value}</span>}
                        description={`In ${detail.where.map((w) => PLACES[w]).join(', ')}${
                          detail.blocked ? '. Already blocked' : ''
                        }`}
                      />
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-[var(--text-secondary)]">
                  If you choose any, every number and email typed in the post’s text is removed too,
                  because it can’t tell whose they are. Contacts you don’t choose stay.
                </p>
                <Checkbox
                  checked={block}
                  disabled={chosen.size === 0}
                  onChange={(e) => setBlock(e.target.checked)}
                  label="Don’t let them be posted again"
                  description="Only a scrambled code is kept. You can undo this on the Reports page."
                />
              </>
            )}
          </fieldset>

          <Textarea
            label="Names or other words"
            rows={2}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            helperText={`One on each line, up to ${MOST_WORDS}. Only whole names are removed, so “Ravi” won’t change “Ravindra”. If one is in the post’s address, the post gets a new one, and links to the old one stop working.`}
          />

          {data.media.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="font-semibold">Photos, videos and files</legend>
              <p className="text-xs text-[var(--text-secondary)]">
                They’re deleted straight away. Saved copies may stay in some browsers for up to a
                day.
              </p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {data.media.map((item) => (
                  <MediaChoice
                    key={item.id}
                    media={item}
                    chosen={media.has(item.id)}
                    onToggle={() => setMedia(toggled(media, item.id))}
                  />
                ))}
              </ul>
            </fieldset>
          )}

          {others && others.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-semibold">
                {chosen.size > 0 ? 'The ones you chose are' : 'Some of these are'} also in{' '}
                {posts(others.length)}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                This only changes {postNumber(number)}. Open the others to remove them there too.
              </p>
              <ul className="max-h-48 space-y-1 overflow-y-auto overscroll-contain">
                {others.map((other) => (
                  <li key={other.id}>
                    <Link
                      href={ROUTES.SUPER_ADMIN.COMMUNITY.POST(other.id)}
                      target="_blank"
                      className="text-primary focus-visible:ring-primary/50 rounded-sm [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {postNumber(other.number)}: {other.headline} ({LISTS[other.status].name})
                      <span className="sr-only"> (opens in a new tab)</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Textarea
            label="Why are you removing them?"
            required
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            helperText="This is kept in the audit log, so don’t write the details here."
          />
          <p role="alert" className="text-error empty:hidden">
            {problem}
          </p>
        </div>
      )}
    </Modal>
  );
}
