'use client';

import { useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  ExternalLink,
  Link2,
  Lock,
  MousePointerClick,
  Plus,
  Trash2,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import DatePicker from '@/components/ui/DatePicker';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { addDays, fromPicker, indiaDay, pickerDate, toPicker } from '@/lib/community/india-time';
import { blankPoll, optionKey } from '@/lib/community/post-content';
import { communityAdmin } from '@/services/community-admin.service';
import type {
  LinkContent,
  PollContent,
  PollResultsWhen,
  PostContent,
} from '@/types/community-admin';
import { Field, Section, useEditorContext, useIssue } from './context';

/**
 * What can be added to a post (docs/community-feed/PLAN.md 6.2): a poll, a
 * YouTube or Vimeo video, a link with its preview, and a button. Each
 * appears once it's added. Settings can switch any of them off, but one
 * already in a post can always be changed or removed.
 */

/** A part's heading, with its button to take it out of the post */
function Added({
  title,
  icon: Icon,
  onRemove,
  locked,
  children,
}: {
  title: string;
  icon: LucideIcon;
  /** Left out when it can't be removed */
  onRemove?: () => void;
  locked?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Icon className="text-primary h-4 w-4 shrink-0" aria-hidden="true" /> {title}
        </h3>
        {onRemove && (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Trash2 className="h-4 w-4" />}
            onClick={onRemove}
            aria-label={`Remove the ${title.toLowerCase()}`}
            className="text-error"
          >
            Remove
          </Button>
        )}
      </div>
      {locked && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{locked}</span>
        </p>
      )}
      <div className="space-y-4">{children}</div>
    </div>
  );
}

// ── Poll ──────────────────────────────────────────────────────────────

const RESULTS: Array<{ value: PollResultsWhen; label: string }> = [
  { value: 'AFTER_VOTE', label: 'After someone votes' },
  { value: 'ALWAYS', label: 'Always' },
  { value: 'AFTER_END', label: 'Once the poll ends' },
];

function PollField({ poll }: { poll: PollContent }) {
  const { change, setup, readOnly, pollLocked } = useEditorContext();
  const { limits } = setup;
  const questionIssue = useIssue('poll.question');
  const closesIssue = useIssue('poll.closesAt');
  const fixed = readOnly || pollLocked;
  const set = (patch: Partial<PollContent>) =>
    change((c) => (c.poll ? { ...c, poll: { ...c.poll, ...patch } } : c));
  const setOptions = (make: (options: PollContent['options']) => PollContent['options']) =>
    change((c) => (c.poll ? { ...c, poll: { ...c.poll, options: make(c.poll.options) } } : c));
  const move = (index: number, by: -1 | 1) =>
    setOptions((options) => {
      const next = [...options];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  const today = indiaDay();

  return (
    <Field path="poll">
      <Added
        title="Poll"
        icon={BarChart3}
        onRemove={fixed ? undefined : () => change({ poll: null })}
        locked={
          pollLocked &&
          'People have voted, so the question, the options and how many can be chosen can’t change. You can still change when it ends.'
        }
      >
        <Field path="poll.question" quiet>
          <Input
            label="Question"
            value={poll.question}
            maxLength={limits.pollQuestion}
            error={questionIssue}
            disabled={fixed}
            onChange={(e) => set({ question: e.target.value })}
          />
        </Field>
        <Field path="poll.options">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-[var(--text)]">Options</legend>
            <ul className="space-y-2">
              {poll.options.map((option, i) => (
                <li key={option.key} className="flex items-center gap-1">
                  <Input
                    aria-label={`Option ${i + 1}`}
                    placeholder={`Option ${i + 1}`}
                    value={option.text}
                    maxLength={limits.pollOption}
                    disabled={fixed}
                    onChange={(e) =>
                      setOptions((options) =>
                        options.map((o) =>
                          o.key === option.key ? { ...o, text: e.target.value } : o,
                        ),
                      )
                    }
                  />
                  {!fixed && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0 max-[420px]:hidden"
                        aria-label={`Move option ${i + 1} up`}
                        tooltip="Move up"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0 max-[420px]:hidden"
                        aria-label={`Move option ${i + 1} down`}
                        tooltip="Move down"
                        disabled={i === poll.options.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0"
                        aria-label={`Remove option ${i + 1}`}
                        tooltip="Remove"
                        disabled={poll.options.length <= 2}
                        onClick={() =>
                          setOptions((options) => options.filter((o) => o.key !== option.key))
                        }
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </fieldset>
          {!fixed && poll.options.length < limits.pollOptions && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setOptions((o) => [...o, { key: optionKey(), text: '' }])}
            >
              Add an option
            </Button>
          )}
        </Field>
        <Switch
          label="People can choose several options"
          checked={poll.multiple}
          disabled={fixed}
          onChange={(e) => set({ multiple: e.target.checked })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Show the results"
            options={RESULTS}
            clearable={false}
            value={poll.results}
            disabled={readOnly}
            onChange={(results) => set({ results: results as PollResultsWhen })}
          />
          <Field path="poll.closesAt" quiet>
            <DatePicker
              label="Ends (India time, optional)"
              mode="datetime"
              clearable
              value={poll.closesAt ? toPicker(poll.closesAt) : ''}
              minDate={pickerDate(today)}
              maxDate={pickerDate(addDays(today, 366))}
              error={closesIssue}
              disabled={readOnly}
              onChange={(value) => set({ closesAt: fromPicker(value) })}
            />
          </Field>
        </div>
      </Added>
    </Field>
  );
}

// ── Video link ────────────────────────────────────────────────────────

function VideoField({ onRemove }: { onRemove: () => void }) {
  const { content, change, readOnly } = useEditorContext();
  const issue = useIssue('video');
  return (
    <Added title="Video link" icon={Video} onRemove={readOnly ? undefined : onRemove}>
      <Field path="video" quiet>
        <Input
          label="YouTube or Vimeo link"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          helperText="It only loads when someone taps it, which saves their data."
          value={content.video}
          error={issue}
          disabled={readOnly}
          onChange={(e) => change({ video: e.target.value.trim() })}
        />
      </Field>
    </Added>
  );
}

// ── Link and its preview ──────────────────────────────────────────────

function LinkField({ link }: { link: LinkContent }) {
  const { change, media, addMedia, readOnly } = useEditorContext();
  const issue = useIssue('link.url');
  const [busy, setBusy] = useState(false);
  const picture = link.pictureId ? media[link.pictureId] : undefined;
  const set = (patch: Partial<LinkContent>) =>
    change((c) => (c.link ? { ...c, link: { ...c.link, ...patch } } : c));

  const preview = async () => {
    const asked = link.url;
    if (!asked) return showToast.error('Add the link first.');
    setBusy(true);
    try {
      const found = await communityAdmin.linkPreview(asked);
      if (found.picture) addMedia(found.picture);
      change((c) =>
        // The link may have been changed or removed while this was loading
        c.link?.url === asked
          ? {
              ...c,
              link: {
                url: found.url,
                site: found.site,
                title: found.title,
                description: found.description,
                pictureId: found.picture?.id ?? null,
              },
            }
          : c,
      );
      if (!found.found) {
        showToast.info('This site has no preview.', 'You can write the title and description.');
      }
    } catch (err) {
      showToast.error(errorMessage(err, 'The preview couldn’t be loaded. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Added
      title="Link with a preview"
      icon={Link2}
      onRemove={readOnly ? undefined : () => change({ link: null })}
    >
      <Field path="link.url" quiet>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <Input
            aria-label="Link"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={link.url}
            error={issue}
            disabled={readOnly}
            onChange={(e) => set({ url: e.target.value.trim(), site: '', pictureId: null })}
          />
          {!readOnly && (
            <Button
              variant="outline"
              className="shrink-0"
              isLoading={busy}
              leftIcon={<ExternalLink className="h-4 w-4" />}
              onClick={() => void preview()}
            >
              Get the preview
            </Button>
          )}
        </div>
      </Field>
      <Input
        label="Title"
        value={link.title}
        maxLength={200}
        disabled={readOnly}
        onChange={(e) => set({ title: e.target.value })}
      />
      <Textarea
        label="Description (optional)"
        rows={2}
        value={link.description}
        maxLength={400}
        disabled={readOnly}
        onChange={(e) => set({ description: e.target.value })}
      />
      {picture?.url && (
        <div className="flex items-center gap-3">
          {/* Already a small, clean copy */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={picture.url}
            alt="The preview’s picture"
            className="h-16 w-28 rounded-lg border border-[var(--border)] bg-white object-contain"
          />
          {!readOnly && (
            <Button size="sm" variant="ghost" onClick={() => set({ pictureId: null })}>
              Remove the picture
            </Button>
          )}
        </div>
      )}
    </Added>
  );
}

// ── Button ────────────────────────────────────────────────────────────

function ButtonField({ button }: { button: NonNullable<PostContent['button']> }) {
  const { change, setup, readOnly } = useEditorContext();
  const textIssue = useIssue('button.text');
  const urlIssue = useIssue('button.url');
  const set = (patch: Partial<typeof button>) =>
    change((c) => (c.button ? { ...c, button: { ...c.button, ...patch } } : c));
  return (
    <Added
      title="Button"
      icon={MousePointerClick}
      onRemove={readOnly ? undefined : () => change({ button: null })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field path="button.text" quiet>
          <Input
            label="Words on the button"
            placeholder="Join the group"
            value={button.text}
            maxLength={setup.limits.buttonText}
            error={textIssue}
            disabled={readOnly}
            onChange={(e) => set({ text: e.target.value })}
          />
        </Field>
        <Field path="button.url" quiet>
          <Input
            label="Link"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={button.url}
            error={urlIssue}
            disabled={readOnly}
            onChange={(e) => set({ url: e.target.value.trim() })}
          />
        </Field>
      </div>
    </Added>
  );
}

// ── Adding them ───────────────────────────────────────────────────────

export function ExtrasSection() {
  const { content, change, setup, readOnly } = useEditorContext();
  const { posting } = setup;
  // An empty video link is still a part that was added
  const [addingVideo, setAddingVideo] = useState(false);
  const hasVideo = Boolean(content.video) || addingVideo;

  const choices = [
    {
      key: 'poll',
      label: 'Poll',
      icon: BarChart3,
      show: posting.polls && !content.poll,
      add: () => change({ poll: blankPoll() }),
    },
    {
      key: 'video',
      label: 'YouTube or Vimeo video',
      icon: Video,
      show: posting.videoLinks && !hasVideo,
      add: () => setAddingVideo(true),
    },
    {
      key: 'link',
      label: 'Link with a preview',
      icon: Link2,
      show: posting.linkPreviews && !content.link,
      add: () =>
        change({ link: { url: '', title: '', description: '', site: '', pictureId: null } }),
    },
    {
      key: 'button',
      label: 'Button',
      icon: MousePointerClick,
      show: posting.buttons && !content.button,
      add: () => change({ button: { text: '', url: '' } }),
    },
  ].filter((choice) => choice.show);

  if (
    (readOnly || choices.length === 0) &&
    !content.poll &&
    !hasVideo &&
    !content.link &&
    !content.button
  ) {
    return null;
  }

  return (
    <Section title="Add to the post">
      {!readOnly && choices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <Button
              key={choice.key}
              variant="outline"
              size="sm"
              leftIcon={<choice.icon className="h-4 w-4" />}
              onClick={choice.add}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      )}
      {content.poll && <PollField poll={content.poll} />}
      {hasVideo && (
        <VideoField
          onRemove={() => {
            setAddingVideo(false);
            change({ video: '' });
          }}
        />
      )}
      {content.link && <LinkField link={content.link} />}
      {content.button && <ButtonField button={content.button} />}
    </Section>
  );
}
