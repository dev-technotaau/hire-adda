'use client';

import { useId, useMemo } from 'react';
import { Check } from 'lucide-react';
import AutoSuggest from '@/components/ui/AutoSuggest';
import Input from '@/components/ui/Input';
import RichTextEditor from '@/components/ui/RichTextEditor';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import Tooltip from '@/components/ui/Tooltip';
import { hashtagsIn, suggestedHashtags } from '@/lib/community/hashtags';
import {
  BACKGROUND_MAX_CHARS,
  gradientOf,
  POST_BACKGROUND_NAMES,
  POST_BACKGROUNDS,
  type PostBackground,
} from '@/lib/community/palette';
import { parsePostHtml, postText } from '@/lib/community/post-html';
import { cn } from '@/lib/utils';
import { Field, Section, useEditorContext, useIssue } from './context';

/** A post's words (docs/community-feed/PLAN.md 6.2): its headline, text, background and labels. */

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** What the reader sees, counted as the API counts it: an emoji is one character */
export const lengthOf = (text: string): number => [...graphemes.segment(text)].length;

export function HeadlineField({ written }: { written?: string }) {
  const { content, change, setup, readOnly } = useEditorContext();
  const issue = useIssue('headline');
  const requirement = content.type === 'REQUIREMENT';
  return (
    <Field path="headline" quiet>
      <Input
        label={requirement ? 'Headline' : 'Headline (optional)'}
        value={content.headline}
        maxLength={setup.limits.headline}
        placeholder={
          requirement ? written || 'Written from the role, place and company' : undefined
        }
        helperText={
          requirement
            ? 'Leave this empty to use the one written from your fields.'
            : 'Shown in bold above the text.'
        }
        error={issue}
        disabled={readOnly}
        onChange={(e) => change({ headline: e.target.value })}
      />
    </Field>
  );
}

export function TextField() {
  const { content, change, setup, readOnly } = useEditorContext();
  const issue = useIssue('body');
  const { maxText } = setup.posting;
  const used = useMemo(
    () => lengthOf(postText(parsePostHtml(content.body)).trim()),
    [content.body],
  );
  const left = maxText - used;
  return (
    <Field path="body" quiet>
      <RichTextEditor
        kind="post"
        label={content.type === 'REQUIREMENT' ? 'Introduction (optional)' : 'Text'}
        placeholder={
          content.type === 'REQUIREMENT'
            ? 'Anything else people should know…'
            : 'What would you like to share?'
        }
        value={content.body}
        error={issue}
        disabled={readOnly}
        contentClassName={content.type === 'REQUIREMENT' ? 'min-h-28' : 'min-h-44'}
        onChange={(body) => change({ body })}
      />
      <p
        className={cn(
          'mt-1 text-right text-xs tabular-nums',
          left < 0 ? 'text-error font-semibold' : 'text-[var(--text-secondary)]',
        )}
      >
        {used.toLocaleString('en-IN')} of {maxText.toLocaleString('en-IN')} characters
      </p>
      {/* Told once it's close, not on every key */}
      <p className="sr-only" aria-live="polite">
        {left < 0
          ? `${-left} characters too long`
          : left <= 100
            ? `${Math.ceil(left / 20) * 20} characters left`
            : ''}
      </p>
    </Field>
  );
}

export function BackgroundField() {
  const { content, change, setup, readOnly } = useEditorContext();
  const id = useId();
  const issue = useIssue('background');
  const { background, body } = content;
  const length = useMemo(() => lengthOf(postText(parsePostHtml(body)).trim()), [body]);
  const off = !setup.posting.backgrounds;
  if (off && !background) return null;

  const alone =
    content.media.length === 0 &&
    content.files.length === 0 &&
    !content.poll &&
    !content.video &&
    !content.link;
  const why = !alone
    ? 'Backgrounds only show on posts with just text.'
    : length > BACKGROUND_MAX_CHARS
      ? `Backgrounds only show on posts of up to ${BACKGROUND_MAX_CHARS} characters. This one has ${length}.`
      : null;
  // Switched off in Settings: it can only be taken off
  const choices: Array<PostBackground | null> = off
    ? [null, background]
    : [null, ...(Object.keys(POST_BACKGROUNDS) as PostBackground[])];

  return (
    <Field path="background">
      <p className="mb-1.5 text-sm font-medium text-[var(--text)]" id={id}>
        Background
      </p>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {choices.map((choice) => {
          const chosen = background === choice;
          const name = choice ? POST_BACKGROUND_NAMES[choice] : 'None';
          return (
            <Tooltip key={choice ?? 'none'} content={name}>
              <button
                type="button"
                aria-pressed={chosen}
                aria-label={name}
                disabled={readOnly}
                onClick={() => change({ background: choice })}
                style={
                  choice ? { backgroundImage: gradientOf(POST_BACKGROUNDS[choice]) } : undefined
                }
                className={cn(
                  'focus-visible:ring-primary flex h-10 w-10 items-center justify-center rounded-lg border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60',
                  choice ? 'border-transparent text-white' : 'border-slate-400 text-slate-700',
                  chosen && 'ring-primary ring-2 ring-offset-2',
                )}
              >
                {chosen ? (
                  <Check className="h-5 w-5" aria-hidden="true" />
                ) : (
                  !choice && <span className="text-xs">None</span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>
      {background && why && (
        <p className="mt-1.5 text-sm text-amber-800">{why} It will show on white.</p>
      )}
      {off && !issue && (
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          Coloured backgrounds are switched off in Settings, so no other can be chosen.
        </p>
      )}
    </Field>
  );
}

const asList = (value: string | string[]): string[] => (Array.isArray(value) ? value : [value]);

export function LabelsField() {
  const { content, change, setup, readOnly } = useEditorContext();
  return (
    <Field path="labels">
      <AutoSuggest
        label="Labels"
        multiple
        allowCreate
        minChars={0}
        value={content.labels}
        suggestions={setup.posting.labels.map((label) => ({ value: label, label }))}
        maxSelections={setup.limits.labels}
        maxItemLength={setup.limits.label}
        itemNoun="label"
        placeholder="Urgent, Walk-in…"
        helperText={`Up to ${setup.limits.labels}. Choose one, or type your own.`}
        disabled={readOnly}
        onChange={(value) => change({ labels: asList(value).filter(Boolean) })}
      />
    </Field>
  );
}

export function HashtagsField() {
  const { content, change, setup, readOnly } = useEditorContext();
  const inText = useMemo(() => hashtagsIn(postText(parsePostHtml(content.body))), [content.body]);
  const taken = new Set([...inText, ...content.hashtags.map((t) => t.toLowerCase())]);
  const offered = suggestedHashtags(content).filter((tag) => !taken.has(tag.toLowerCase()));
  const room = setup.limits.hashtags - taken.size;

  return (
    <Field path="hashtags">
      <AutoSuggest
        label="More hashtags"
        multiple
        allowCreate
        minChars={0}
        value={content.hashtags}
        suggestions={offered.map((tag) => ({ value: tag, label: `#${tag}` }))}
        maxSelections={Math.max(content.hashtags.length, setup.limits.hashtags - inText.length)}
        maxItemLength={40}
        itemNoun="hashtag"
        placeholder="IndoreJobs"
        helperText={
          inText.length > 0
            ? `Already in the text: ${inText.map((t) => `#${t}`).join(' ')}`
            : `Hashtags in the text are found by themselves. A post can have up to ${setup.limits.hashtags}.`
        }
        disabled={readOnly}
        onChange={(value) =>
          change({
            hashtags: asList(value)
              .map((tag) => tag.replace(/^#+/, ''))
              .filter(Boolean),
          })
        }
      />
      {!readOnly && offered.length > 0 && room > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--text-secondary)]">Suggested:</span>
          {offered.slice(0, Math.min(room, 8)).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => change((c) => ({ ...c, hashtags: [...c.hashtags, tag] }))}
              className="hover:border-primary hover:text-primary focus-visible:ring-primary/50 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 focus-visible:ring-2 focus-visible:outline-none"
            >
              + #{tag}
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}

export function PlaceField() {
  const { content, change, setup, readOnly } = useEditorContext();
  return (
    <Field path="place">
      <ServerSuggestionInput
        category="location"
        label="Place (optional)"
        placeholder="Indore, Madhya Pradesh"
        value={content.place}
        disabled={readOnly}
        onChange={(place) => change({ place: place.slice(0, setup.limits.place) })}
      />
    </Field>
  );
}

/** A social post's words */
export function SocialTextSection() {
  return (
    <Section title="Post">
      <HeadlineField />
      <TextField />
      <BackgroundField />
    </Section>
  );
}

/** Labels, hashtags and, for a social post, its place */
export function FindingSection() {
  const { content } = useEditorContext();
  return (
    <Section title="Labels and hashtags" about="They help people find the post.">
      <LabelsField />
      <HashtagsField />
      {content.type === 'SOCIAL' && <PlaceField />}
    </Section>
  );
}
