'use client';

import { useId, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CalendarClock, CalendarRange, Save, Send } from 'lucide-react';
import PublisherAvatar from '@/components/community/PublisherAvatar';
import SuggestionInput from '@/components/onboarding/SuggestionInput';
import AutoSuggest from '@/components/ui/AutoSuggest';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Checkbox from '@/components/ui/Checkbox';
import DatePicker from '@/components/ui/DatePicker';
import Spinner from '@/components/ui/Spinner';
import { confirmDialog } from '@/components/ui/dialog-service';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useSettled } from '@/hooks/use-settled';
import { errorMessage } from '@/lib/api';
import { addDays, dateTimeLabel, indiaDay, pickerDate } from '@/lib/community/india-time';
import type { Publisher } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { communityBulk } from '@/services/community-bulk.service';
import type { EditorSetup, SavedPublisher } from '@/types/community-admin';
import type { Batch, BatchAction, ForAll } from '@/types/community-bulk';
import BottomBar, { BottomBarSpace } from '../BottomBar';
import { PublisherDialog } from '../editor/PublisherField';
import ShortButton from '../editor/ShortButton';
import PlanFields, {
  asPlan,
  planProblem,
  startTimes,
  type PlanTimes,
} from '../schedule/PlanFields';
import { many } from './names';
import { batchKey, type BatchState } from './use-batch';

/**
 * What's the same for every post in a batch, and what happens to them
 * (docs/community-feed/PLAN.md 6.7). A post's own values win. Contact
 * permission is given once, for all of them (D10).
 */

type Mode = BatchAction['mode'];

const MODES: Array<{
  mode: Mode;
  label: string;
  about: string;
  icon: typeof Send;
  /** Needs permission to publish */
  publishes: boolean;
}> = [
  {
    mode: 'PUBLISH',
    label: 'Publish now',
    about: 'They go in the feed one after another, straight away',
    icon: Send,
    publishes: true,
  },
  {
    mode: 'SPREAD',
    label: 'Spread them out',
    about: 'One after another, in posting hours',
    icon: CalendarRange,
    publishes: true,
  },
  {
    mode: 'SAME',
    label: 'Schedule for one time',
    about: 'All of them together',
    icon: CalendarClock,
    publishes: true,
  },
  {
    mode: 'DRAFTS',
    label: 'Save as drafts',
    about: 'To check and publish later. They can still need a fix',
    icon: Save,
    publishes: false,
  },
];

const BLANK: ForAll = {
  publisher: null,
  labels: [],
  hashtags: [],
  source: '',
  endsOn: null,
  contactConsent: false,
};

const asList = (value: string | string[]): string[] =>
  (Array.isArray(value) ? value : [value]).filter(Boolean);

const actionFor = (mode: Mode, times: PlanTimes): BatchAction =>
  mode === 'SAME' || mode === 'SPREAD' ? asPlan(mode, times) : { mode };

/** When the first and last would go out */
function Times({
  batch,
  action,
  problem,
}: {
  batch: Batch;
  action: BatchAction;
  problem: string | null;
}) {
  const asked = JSON.stringify(problem ? null : action);
  const settled = useSettled(asked, 400);
  const { data, error } = useQuery({
    queryKey: [...batchKey(batch.id), 'plan', settled, batch.toPost.publish],
    queryFn: () => communityBulk.plan(batch.id, JSON.parse(settled) as BatchAction),
    enabled: settled !== 'null' && batch.toPost.publish > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (problem) return <p className="text-sm text-[var(--text-secondary)]">{problem}</p>;
  if (error && asked === settled) {
    return (
      <p role="alert" className="text-error text-sm">
        {errorMessage(error, 'The times couldn’t be worked out. Please try again.')}
      </p>
    );
  }
  if (batch.toPost.publish === 0) return null;
  if (asked !== settled || !data?.first || !data.last) return <Spinner size="sm" />;
  return (
    <p className="text-sm text-[var(--text)]">
      {data.first === data.last ? (
        <>
          {data.posts === 1 ? 'It goes' : 'They all go'} out{' '}
          <strong className="font-semibold">{dateTimeLabel(data.first)}</strong>.
        </>
      ) : (
        <>
          The first goes out <strong className="font-semibold">{dateTimeLabel(data.first)}</strong>,
          and the last <strong className="font-semibold">{dateTimeLabel(data.last)}</strong>.
        </>
      )}
    </p>
  );
}

export default function PostStep({
  state,
  batch,
  setup,
  publishers,
  alongside,
  onBack,
  onStarted,
}: {
  state: BatchState;
  batch: Batch;
  setup: EditorSetup;
  publishers: SavedPublisher[];
  alongside: RefObject<HTMLElement | null>;
  onBack: () => void;
  onStarted: () => void;
}) {
  const id = useId();
  const { can } = usePermissions();
  const canPublish = can(PERM.COMMUNITY_POSTS_PUBLISH);
  const modes = MODES.filter((m) => canPublish || !m.publishes);
  const { choices } = batch;

  const [forAll, setForAll] = useState<ForAll>({ ...BLANK, ...choices?.forAll });
  const [mode, setMode] = useState<Mode>(
    modes.some((m) => m.mode === choices?.action.mode)
      ? (choices?.action.mode as Mode)
      : modes[0].mode,
  );
  const [times, setTimes] = useState<PlanTimes>(() => {
    const start = startTimes(setup.scheduling);
    const last = choices?.action;
    return last?.mode === 'SPREAD'
      ? { ...start, gap: last.gapMinutes, from: last.from, to: last.to }
      : start;
  });
  const [choosing, setChoosing] = useState(false);
  const set = (change: Partial<ForAll>) => setForAll((old) => ({ ...old, ...change }));

  const timed = mode === 'SAME' || mode === 'SPREAD';
  const problem = timed ? planProblem(mode, times) : null;
  const action = actionFor(mode, times);
  const count = mode === 'DRAFTS' ? batch.toPost.drafts : batch.toPost.publish;
  const notReady = batch.toPost.drafts - batch.toPost.publish;
  const today = indiaDay();

  const { publisher } = forAll;
  const saved = publisher && publishers.find((p) => p.name === publisher.name);
  const shown: Publisher = !publisher
    ? setup.publisher
    : (saved ?? {
        name: publisher.name,
        line: publisher.line || null,
        logo: null,
        letter: publisher.name.trim().charAt(0).toUpperCase() || '#',
        gradient: 0,
        official: false,
        kind: publisher.kind,
      });

  const verb = { PUBLISH: 'Publish', DRAFTS: 'Save', SAME: 'Schedule', SPREAD: 'Schedule' }[mode];
  const label =
    mode === 'DRAFTS' ? `Save ${many(count, 'draft')}` : `${verb} ${many(count, 'post')}`;

  const start = async () => {
    if (mode !== 'DRAFTS') {
      const sure = await confirmDialog({
        title: `${label}?`,
        message: [
          timed
            ? 'You can change their times on the Scheduled page.'
            : setup.pageOn
              ? 'They’ll be live in the feed within a few minutes.'
              : 'The Community Feed is off, so they stay private until it’s switched on.',
          'If something’s wrong, you can stop the batch, or undo it afterwards.',
        ].join(' '),
        confirmLabel: label,
      });
      if (!sure) return;
    }
    const started = await state.act(() =>
      communityBulk.run(batch.id, { posts: count, forAll, action }),
    );
    if (started) onStarted();
  };

  return (
    <>
      <div className="space-y-6">
        <Card>
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[var(--text)]">For every post</h2>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                These fill in what a post doesn’t say itself. Labels and hashtags are added to its
                own.
              </p>
            </div>

            <div className="flex min-w-0 items-center gap-3 rounded-lg border border-[var(--border)] p-3">
              <PublisherAvatar publisher={shown} />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-[var(--text-secondary)]">Publisher</p>
                <p
                  dir="auto"
                  className="text-sm leading-snug font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
                >
                  {shown.name}
                </p>
                {shown.line && (
                  <p
                    dir="auto"
                    className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]"
                  >
                    {shown.line}
                  </p>
                )}
              </div>
              <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
                Change
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <AutoSuggest
                label="Labels"
                multiple
                allowCreate
                minChars={0}
                value={forAll.labels}
                suggestions={setup.posting.labels.map((value) => ({ value, label: value }))}
                maxSelections={setup.limits.labels}
                maxItemLength={setup.limits.label}
                itemNoun="label"
                helperText={`A post can have up to ${setup.limits.labels}, its own first.`}
                onChange={(value) => set({ labels: asList(value) })}
              />
              <AutoSuggest
                label="Hashtags"
                multiple
                allowCreate
                minChars={0}
                value={forAll.hashtags}
                suggestions={[]}
                maxSelections={setup.limits.hashtags}
                maxItemLength={40}
                itemNoun="hashtag"
                placeholder="NoidaJobs"
                helperText={`A post can have up to ${setup.limits.hashtags}, its own first.`}
                onChange={(value) =>
                  set({
                    hashtags: asList(value)
                      .map((tag) => tag.replace(/^#+/, ''))
                      .filter(Boolean),
                  })
                }
              />
              <SuggestionInput
                label="Where they came from (staff only)"
                value={forAll.source}
                suggestions={setup.posting.sources}
                emptySuggestions={setup.posting.sources}
                placeholder="Choose one, or type the group’s or channel’s name"
                onChange={(source) => set({ source: source.slice(0, setup.limits.source) })}
              />
              <DatePicker
                label="Last day (optional)"
                clearable
                value={forAll.endsOn ?? ''}
                minDate={pickerDate(today)}
                maxDate={pickerDate(addDays(today, 366))}
                helperText={`Requirements close at the end of their last date to apply, if that’s first. Without either, they close ${many(setup.endDates.openDays, 'day')} after they’re published.`}
                onChange={(day) => set({ endsOn: day || null })}
              />
            </div>
          </div>
        </Card>

        <Card>
          <div className="space-y-5">
            <h2 id={id} className="text-base font-semibold text-[var(--text)]">
              What should happen to them?
            </h2>
            <div
              role="group"
              aria-labelledby={id}
              className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4"
            >
              {modes.map(({ mode: value, label: name, about, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={cn(
                    'focus-visible:ring-primary/50 flex items-start gap-3 rounded-lg border px-3 py-3 text-left focus-visible:ring-2 focus-visible:outline-none',
                    mode === value
                      ? 'border-primary bg-blue-50'
                      : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[var(--text)]">{name}</span>
                    <span className="block text-xs text-[var(--text-secondary)]">{about}</span>
                  </span>
                </button>
              ))}
            </div>
            {!canPublish && (
              <p className="text-sm text-[var(--text-secondary)]">
                You can save these as drafts. Someone who can publish posts can check them and send
                them out.
              </p>
            )}
            {timed && (
              <div className="space-y-3">
                <PlanFields mode={mode} times={times} onChange={setTimes} />
                <div aria-live="polite">
                  <Times batch={batch} action={action} problem={problem} />
                </div>
              </div>
            )}
            {mode !== 'DRAFTS' && notReady > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {many(notReady, 'ticked post')} {notReady === 1 ? 'needs' : 'need'} a fix, so{' '}
                {notReady === 1 ? 'it won’t' : 'they won’t'} go out. Go back and fix{' '}
                {notReady === 1 ? 'it' : 'them'}, or save everything as drafts.
              </p>
            )}
            {setup.contactConsent && (
              <Checkbox
                label="For every post with contact details, the recruiter has made them public, or agreed to us showing them"
                description="Needed to publish or schedule any post with a number, email or chat link, including in its text. We keep a record of who ticked it, and when."
                checked={forAll.contactConsent}
                onChange={(e) => set({ contactConsent: e.target.checked })}
              />
            )}
          </div>
        </Card>
        <BottomBarSpace />
      </div>

      <BottomBar alongside={alongside} label="Post the batch">
        <p
          className="mr-auto min-w-0 flex-1 basis-40 text-sm text-[var(--text)]"
          aria-live="polite"
        >
          {count === 0
            ? 'No posts are ticked and ready. Go back and tick some.'
            : `${many(count, 'post')} ticked${mode === 'DRAFTS' ? '' : ' and ready'}`}
        </p>
        <div className="flex gap-2 max-sm:w-full">
          <ShortButton
            label="Back to checking"
            icon={ArrowLeft}
            disabled={state.busy}
            onClick={onBack}
          />
          <Button
            disabled={count === 0 || problem !== null}
            isLoading={state.busy}
            className="max-sm:flex-1"
            onClick={() => void start()}
          >
            {label}
          </Button>
        </div>
      </BottomBar>

      {choosing && (
        <PublisherDialog
          value={publisher}
          standard={setup.publisher}
          saved={publishers}
          limits={setup.limits}
          title="Who are these posts from?"
          confirmLabel="Use for these posts"
          onChoose={(next) => set({ publisher: next })}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  );
}
