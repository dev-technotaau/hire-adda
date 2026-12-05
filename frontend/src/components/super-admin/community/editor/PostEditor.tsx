'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { FileWarning } from 'lucide-react';
import LockBanner from '@/components/admin/LockBanner';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useResourceLock } from '@/hooks/use-resource-lock';
import { errorMessage } from '@/lib/api';
import { dropBackup, tidyBackups } from '@/lib/community/draft-backup';
import { postNumber } from '@/lib/community/format';
import { dateTimeLabel, exactTime } from '@/lib/community/india-time';
import { stillFilled, type SmartFilled } from '@/lib/community/smart-fill';
import { communityAdmin } from '@/services/community-admin.service';
import { useAuthStore } from '@/store/auth.store';
import type {
  EditorSetup,
  PostChecks,
  PostContent,
  PostIssue,
  SavedPublisher,
  SavedState,
} from '@/types/community-admin';
import BackToList, { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';
import ScheduleDialog from '../ScheduleDialog';
import ActionBar from './ActionBar';
import { EditorProvider, goToField, type EditorContextValue } from './context';
import Notice from './Notice';
import PostFields from './PostFields';
import PreviewPanel from './PreviewPanel';
import { OverrideDialog, WarningsDialog } from './SendDialogs';
import { CHECK_MS, loadChecks, loadPreview, PREVIEW_MS, useFollowing } from './use-following';
import { useLeaveGuard } from './use-leave-guard';
import { startFrom, usePostEditor, type EditorStart } from './use-post-editor';
import { usePostUploads } from './use-post-uploads';

/**
 * Writing a post (docs/community-feed/PLAN.md 6.2, 6.3): the form, beside a
 * live preview made by the server with the feed's own card. Drafts save
 * themselves. A live or scheduled post's changes wait for Update post.
 */

/** How it's being sent: straight away, at a time, or as an update */
type Sending = { kind: 'post' } | { kind: 'schedule'; at: string } | { kind: 'update' };

export default function PostEditor({
  start,
  setup,
  publishers,
  canEdit = true,
  pollLocked = false,
}: {
  start: EditorStart;
  setup: EditorSetup;
  publishers: SavedPublisher[];
  /** This person may change this post */
  canEdit?: boolean;
  /** People have already voted in its poll */
  pollLocked?: boolean;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const { can, isSuperAdmin } = usePermissions();
  const canPublish = can(PERM.COMMUNITY_POSTS_PUBLISH);

  const me = useAuthStore((s) => s.user?.id ?? null);
  const editor = usePostEditor(start, me);
  const { id, content, change, state, postStatus, isLive, status } = editor;
  const lock = useResourceLock('CommunityPost', state?.id, {
    enabled: canEdit,
    autoEdit: true,
  });
  const readOnly = !canEdit || lock.isReadOnly || status === 'conflict' || postStatus === 'TRASHED';

  const preview = useFollowing(content, state?.id ?? null, PREVIEW_MS, loadPreview);
  const checks = useFollowing(content, state?.id ?? null, CHECK_MS, loadChecks);
  const uploads = usePostUploads({
    startMedia: start.media,
    addMedia: editor.addMedia,
    change,
  });

  useEffect(() => tidyBackups(), []);

  // ── What's wrong with it ──
  const [tried, setTried] = useState(false);
  /** What the server refused it for, until something changes */
  const [refused, setRefused] = useState<{ of: PostContent; issues: PostIssue[] } | null>(null);
  const errors = useMemo(
    () => (refused?.of === content ? refused.issues : (checks.data?.errors ?? [])),
    [refused, content, checks.data],
  );
  const missing =
    errors[0] ??
    (uploads.busy
      ? { code: 'UPLOADING', field: 'media', message: 'Wait for your uploads to finish.' }
      : null);

  // What smart fill filled in, marked to check until it's changed
  const [fill, setFill] = useState<SmartFilled | null>(null);
  const filled = useMemo(() => stillFilled(fill, content), [fill, content]);

  const context = useMemo<EditorContextValue>(
    () => ({
      content,
      change,
      media: editor.media,
      addMedia: editor.addMedia,
      uploads,
      setup,
      publishers,
      readOnly,
      pollLocked,
      filled,
      issues: tried ? errors : [],
    }),
    [
      content,
      change,
      editor.media,
      editor.addMedia,
      uploads,
      setup,
      publishers,
      readOnly,
      pollLocked,
      filled,
      tried,
      errors,
    ],
  );

  // ── Posting ──
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [scheduling, setScheduling] = useState(false);
  const [warning, setWarning] = useState<{ how: Sending; checks: PostChecks } | null>(null);
  const [overriding, setOverriding] = useState<{ how: Sending; issues: PostIssue[] } | null>(null);
  const [previewing, setPreviewing] = useState(false);

  /** Show what's wrong, and go to the first of them. */
  const showIssues = useCallback((issues: PostIssue[], of: PostContent) => {
    setRefused({ of, issues });
    setTried(true);
    showToast.error(
      issues[0].message,
      issues.length > 1 ? `And ${issues.length - 1} more to fix.` : undefined,
    );
    // Once its message is on the page
    requestAnimationFrame(() => goToField(issues[0].field));
  }, []);

  /**
   * The lists and the post's own pages show what changed. `leaving`: this
   * page is going, so its own copy of the post isn't read again here. A post
   * read again as no longer a draft takes Create Post to its edit page, over
   * wherever it was going instead.
   */
  const refreshLists = (leaving = false) => {
    for (const queryKey of [
      COMMUNITY_KEYS.lists,
      COMMUNITY_KEYS.calendar,
      COMMUNITY_KEYS.options,
    ]) {
      void client.invalidateQueries({ queryKey });
    }
    void client.invalidateQueries({
      queryKey: COMMUNITY_KEYS.post(id),
      refetchType: leaving ? 'none' : 'active',
    });
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.history(id) });
  };

  /**
   * Sent: say so, then go to the list it's in (4 Dec 2026): a post that's
   * out, or an update to one, goes to the Feed. A "published" window used
   * to open here, but the post leaving Drafts swapped the editor for its
   * edit page at once, and nothing said it had gone.
   */
  const finish = (how: Sending, saved: SavedState, pinFull: boolean) => {
    const number = postNumber(saved.number);
    if (how.kind === 'post') {
      showToast.success(
        'Post published',
        setup.pageOn
          ? `${number} is live on the Community Feed.`
          : `${number} is published. Visitors will see it once the Community Feed is switched on.`,
      );
    } else if (how.kind === 'schedule') {
      showToast.success(
        'Post scheduled',
        `${number} will go out on ${exactTime(saved.scheduledAt ?? how.at)}.`,
      );
    } else {
      const changes: Partial<Record<SavedState['status'], string>> = {
        PUBLISHED: `Visitors see the changes to ${number} now.`,
        SCHEDULED: saved.scheduledAt
          ? `${number} goes out with them on ${exactTime(saved.scheduledAt)}.`
          : undefined,
        ARCHIVED: `${number} is archived. The changes will show if it’s unarchived.`,
      };
      showToast.success('Post updated', changes[saved.status]);
    }
    if (pinFull) {
      showToast.warning(
        'It isn’t pinned',
        '3 posts already are. Unpin one on the Feed page first.',
      );
    }
    // Someone who can't open the lists writes the next one, or stays
    if (can(PERM.COMMUNITY_POSTS_VIEW)) router.replace(LISTS[saved.status].href);
    else if (how.kind !== 'update' && can(PERM.COMMUNITY_POSTS_CREATE)) {
      router.replace(ROUTES.SUPER_ADMIN.COMMUNITY.NEW);
    }
  };

  /** Send it. The server's checks have the last word. */
  const send = async (how: Sending, overrideReason?: string): Promise<void> => {
    const from = content;
    try {
      const done = await editor.commit<{ state: SavedState; pinFull?: boolean }>(
        async (postId, now, saved) => {
          if (how.kind === 'update') {
            return {
              state: await communityAdmin.update(postId, {
                content: now,
                version: saved.version,
                pendingAt: saved.pendingAt,
                overrideReason,
              }),
            };
          }
          const body = { content: now, version: saved.version, overrideReason };
          return how.kind === 'post'
            ? communityAdmin.publish(postId, body)
            : communityAdmin.schedule(postId, { ...body, at: how.at });
        },
      );
      setTried(false);
      setRefused(null);
      setFill(null);
      setScheduling(false);
      setOverriding(null);
      refreshLists(true);
      finish(how, done.state, done.pinFull ?? false);
    } catch (err) {
      const { code, details } = (err ?? {}) as { code?: string; details?: unknown };
      const issues = code === 'COMMUNITY_CHECKS' ? ((details as PostIssue[]) ?? []) : [];
      if (issues.length === 0) throw err;
      if (issues.every((i) => i.overridable) && isSuperAdmin && !overrideReason) {
        setScheduling(false);
        setOverriding({ how, issues });
        return;
      }
      setScheduling(false);
      setOverriding(null);
      showIssues(issues, from);
    }
  };

  /** Check it, ask about anything to look at, then send it. One at a time. */
  const begin = async (how: Sending, warned = false): Promise<void> => {
    if (running.current || readOnly || !canPublish) return;
    if (uploads.busy) {
      setTried(true);
      showToast.info('Wait for your uploads to finish.');
      goToField('media');
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      if (!warned) {
        const found = await communityAdmin.check(
          content,
          state?.id ?? null,
          how.kind === 'schedule' ? how.at : null,
        );
        const blocking = found.errors.filter((e) => !e.overridable);
        if (blocking.length > 0) {
          setScheduling(false);
          showIssues([...blocking, ...found.errors.filter((e) => e.overridable)], content);
          return;
        }
        if (found.warnings.length > 0) {
          setScheduling(false);
          setWarning({ how, checks: found });
          return;
        }
      }
      await send(how);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const run = (how: Sending, warned = false) => {
    begin(how, warned).catch((err: unknown) =>
      showToast.error(errorMessage(err, 'It couldn’t be sent. Please try again.')),
    );
  };

  const onSend = () => run(isLive ? { kind: 'update' } : { kind: 'post' });

  const onSave = async () => {
    if (running.current || readOnly) return;
    if (isLive) {
      await editor.autosave();
      if (editor.isSaved()) {
        showToast.success('Changes saved', 'Press Update post to put them on the post.');
      }
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      await editor.commit(async (postId, now, saved) => ({
        state: await communityAdmin.saveDraft(postId, { content: now, version: saved.version }),
      }));
      showToast.success('Draft saved');
      refreshLists();
    } catch (err) {
      showToast.error(errorMessage(err, 'The draft couldn’t be saved. Please try again.'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const onDiscard = async () => {
    const sure = await confirmDialog({
      title: 'Discard these changes?',
      message: 'The post goes back to how it was last updated. Visitors won’t see any difference.',
      confirmLabel: 'Discard changes',
      variant: 'danger',
    });
    if (!sure) return;
    try {
      // Nothing on its way can land after this
      await editor.autosave();
      editor.reset(startFrom(await communityAdmin.discardEdits(id)));
      setTried(false);
      refreshLists();
      showToast.success('Changes discarded');
    } catch (err) {
      showToast.error(errorMessage(err, 'They couldn’t be discarded. Please try again.'));
    }
  };

  // ── Someone else changed it ──
  const [resolving, setResolving] = useState(false);
  const reload = async () => {
    setResolving(true);
    try {
      editor.reset(startFrom(await communityAdmin.post(id)));
      setTried(false);
    } catch (err) {
      showToast.error(errorMessage(err, 'The post couldn’t be loaded. Please try again.'));
    } finally {
      setResolving(false);
    }
  };
  /** Keep what's in the editor, or changes found in this browser, apart from the post */
  const keepAsDraft = async (kept: PostContent, after: () => void) => {
    setResolving(true);
    try {
      const copy = crypto.randomUUID();
      await communityAdmin.create(copy, kept);
      after();
      refreshLists();
      showToast.success('Your version is now a new draft');
      router.push(`${ROUTES.SUPER_ADMIN.COMMUNITY.NEW}?draft=${copy}`);
    } catch (err) {
      showToast.error(errorMessage(err, 'It couldn’t be saved as a draft. Please try again.'));
      setResolving(false);
    }
  };

  // ── Leaving, and shortcuts ──
  useLeaveGuard({
    reason: () => {
      if (uploads.busy) return 'Your uploads haven’t finished. They’ll stop if you leave now.';
      if (status === 'conflict') {
        return 'Your changes haven’t been saved, because someone else changed this post.';
      }
      return editor.isSaved()
        ? null
        : 'Some of your changes haven’t been saved to the server yet. This browser keeps a copy of them.';
    },
    save: editor.autosave,
  });

  const shortcuts = useRef({ onSend, onSave });
  useEffect(() => {
    shortcuts.current = { onSend, onSave };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const enter = e.key === 'Enter';
      const save = e.key.toLowerCase() === 's';
      // A window over the form has its own keys
      if ((!enter && !save) || document.querySelector('[role="dialog"]')) return;
      // Before the text editor, where Ctrl+Enter adds a line
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (enter) shortcuts.current.onSend();
      else void shortcuts.current.onSave();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const previewPanel = (
    <PreviewPanel
      post={preview.data}
      setup={setup}
      updating={!preview.current}
      failed={preview.failed}
      onRetry={preview.retry}
    />
  );

  return (
    <EditorProvider value={context}>
      {/* The form and the preview scroll on their own, above the buttons */}
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex min-h-0 flex-1 gap-6">
          <div
            data-lenis-prevent
            // Room for the fields' focus rings, which scrolling would cut off
            className="relative -m-1 min-w-0 flex-1 overflow-y-auto overscroll-contain p-1"
          >
            <div className="mx-auto max-w-4xl space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <BackToList status={postStatus} />
                <h1 className="basis-full text-2xl font-bold text-[var(--text)]">
                  {isLive && state ? `Edit ${postNumber(state.number)}` : 'Create Post'}
                </h1>
              </div>

              {postStatus === 'TRASHED' && (
                <Notice tone="amber" title="This post is in Trash">
                  Restore it from Trash before you change it.
                </Notice>
              )}
              {!canEdit && postStatus !== 'TRASHED' && (
                <Notice tone="blue" title="You can look at this post, but not change it">
                  You need permission to edit other people’s posts.
                </Notice>
              )}
              {canEdit && <LockBanner lock={lock} entityLabel="post" />}
              {status === 'conflict' && (
                <Notice
                  tone="red"
                  title="This post changed while you were working on it"
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-white"
                        disabled={resolving}
                        onClick={() => void reload()}
                      >
                        Reload
                      </Button>
                      {can(PERM.COMMUNITY_POSTS_CREATE) && (
                        <Button
                          size="sm"
                          isLoading={resolving}
                          onClick={() => void keepAsDraft(content, () => dropBackup(id))}
                        >
                          Keep mine as a new draft
                        </Button>
                      )}
                    </>
                  }
                >
                  {editor.problem} Your last changes weren’t saved. Reloading replaces them with the
                  post as it is now.
                </Notice>
              )}
              {editor.found?.apart && (
                <Notice
                  tone="amber"
                  title="This browser has changes of yours that were never saved"
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-white"
                        disabled={resolving}
                        onClick={editor.ignoreFound}
                      >
                        Discard them
                      </Button>
                      {can(PERM.COMMUNITY_POSTS_CREATE) && (
                        <Button
                          size="sm"
                          isLoading={resolving}
                          onClick={() => {
                            const { found } = editor;
                            if (found) void keepAsDraft(found.content, editor.ignoreFound);
                          }}
                        >
                          Keep them as a new draft
                        </Button>
                      )}
                    </>
                  }
                >
                  They’re from {dateTimeLabel(editor.found.at)}. The post has been saved since, so
                  bringing them back here would undo that.
                </Notice>
              )}
              {editor.found && !editor.found.apart && !readOnly && (
                <Notice
                  tone="blue"
                  title="This browser has newer changes that were never saved"
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="bg-white"
                        onClick={editor.ignoreFound}
                      >
                        Discard them
                      </Button>
                      <Button size="sm" onClick={editor.restoreFound}>
                        Bring them back
                      </Button>
                    </>
                  }
                >
                  They’re from {dateTimeLabel(editor.found.at)}.
                </Notice>
              )}
              {postStatus === 'SCHEDULED' && state?.scheduledAt && (
                <Notice tone="blue" title={`Scheduled for ${exactTime(state.scheduledAt)}`}>
                  Changes go out with it once you press Update post. Until then, the last updated
                  version is the one that’s scheduled.
                </Notice>
              )}
              {postStatus === 'ARCHIVED' && (
                <Notice tone="blue" title="This post is archived">
                  Visitors can’t see it. Your changes will show if it’s unarchived.
                </Notice>
              )}

              <PostFields
                preview={preview.data}
                offered={checks.data?.offered ?? []}
                typeFixed={isLive}
                onFilled={setFill}
              />

              {checks.failed && (
                <p
                  role="status"
                  className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
                >
                  <FileWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  The checks couldn’t run just now. They run again when you post.
                </p>
              )}
            </div>
          </div>

          <aside
            aria-label="Preview"
            data-lenis-prevent
            className="relative hidden w-[25rem] shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border)] bg-[var(--bg-tertiary)] p-4 min-[1800px]:w-[46.5rem] xl:block 2xl:w-[30rem]"
          >
            {previewPanel}
          </aside>
        </div>

        <ActionBar
          editor={editor}
          missing={missing}
          tried={tried}
          readOnly={readOnly}
          canPublish={canPublish}
          busy={busy}
          onGoTo={(issue) => {
            setTried(true);
            requestAnimationFrame(() => goToField(issue.field));
          }}
          onPreview={() => setPreviewing(true)}
          onSave={() => void onSave()}
          onSchedule={() => setScheduling(true)}
          onSend={onSend}
          onDiscard={() => void onDiscard()}
        />
      </div>

      {previewing && (
        <Modal isOpen onClose={() => setPreviewing(false)} title="How it will look" size="xl">
          {previewPanel}
        </Modal>
      )}
      {scheduling && (
        <ScheduleDialog
          postingFrom={setup.scheduling.from}
          onConfirm={(at) => begin({ kind: 'schedule', at })}
          onClose={() => setScheduling(false)}
        />
      )}
      {warning && (
        <WarningsDialog
          checks={warning.checks}
          confirmLabel={
            { post: 'Post anyway', schedule: 'Schedule anyway', update: 'Update anyway' }[
              warning.how.kind
            ]
          }
          onConfirm={() => {
            const { how } = warning;
            setWarning(null);
            run(how, true);
          }}
          onClose={() => setWarning(null)}
        />
      )}
      {overriding && (
        <OverrideDialog
          issues={overriding.issues}
          confirmLabel={
            { post: 'Post anyway', schedule: 'Schedule anyway', update: 'Update anyway' }[
              overriding.how.kind
            ]
          }
          onConfirm={(reason) => send(overriding.how, reason)}
          onClose={() => setOverriding(null)}
        />
      )}
    </EditorProvider>
  );
}
