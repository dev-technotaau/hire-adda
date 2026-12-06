'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import AutoSuggest from '@/components/ui/AutoSuggest';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import DatePicker from '@/components/ui/DatePicker';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import ProgressBar from '@/components/ui/ProgressBar';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { addDays, indiaDay, longDay, pickerDate } from '@/lib/community/india-time';
import type { BulkResult } from '@/types/community-admin';

/** The lists' windows (docs/community-feed/PLAN.md 6.5). Each stays open if it fails. */

export const posts = (n: number): string =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? 'post' : 'posts'}`;

/** Runs something, and shows why it didn't work */
function useTry(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onDone();
    } catch (err) {
      setProblem(errorMessage(err, 'It didn’t work. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

const asList = (value: string | string[]): string[] =>
  (Array.isArray(value) ? value : [value]).filter(Boolean);

/** Add labels to posts, or take them off. */
export function LabelsDialog({
  count,
  current,
  suggestions,
  limits,
  onSave,
  onClose,
}: {
  count: number;
  /** One post's labels; for several, none */
  current: string[];
  suggestions: string[];
  limits: { labels: number; label: number };
  onSave: (add: string[], remove: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const one = count === 1;
  // One post shows its labels to change. Several are given some, and lose others.
  const [labels, setLabels] = useState(current);
  const [remove, setRemove] = useState<string[]>([]);
  const { busy, problem, setProblem, run } = useTry(onClose);

  const options = [...new Set([...suggestions, ...current])].map((label) => ({
    value: label,
    label,
  }));
  const has = (list: string[], label: string) =>
    list.some((l) => l.toLowerCase() === label.toLowerCase());

  const save = () => {
    const add = one ? labels.filter((label) => !has(current, label)) : labels;
    const gone = one ? current.filter((label) => !has(labels, label)) : remove;
    if (add.length === 0 && gone.length === 0) {
      if (one) onClose();
      else setProblem('Choose labels to add or remove.');
      return;
    }
    if (add.some((label) => has(gone, label))) {
      setProblem('A label can’t be both added and removed.');
      return;
    }
    void run(() => onSave(add, gone));
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={one ? 'Change labels' : `Change the labels of ${posts(count)}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <div className="min-h-64 space-y-4">
        <AutoSuggest
          label={one ? 'Labels' : 'Add'}
          multiple
          allowCreate
          minChars={0}
          value={labels}
          suggestions={options}
          maxSelections={limits.labels}
          maxItemLength={limits.label}
          itemNoun="label"
          helperText={`A post can have up to ${limits.labels}.`}
          onChange={(value) => setLabels(asList(value))}
        />
        {!one && (
          <AutoSuggest
            label="Remove"
            multiple
            allowCreate
            minChars={0}
            value={remove}
            suggestions={options}
            maxSelections={limits.labels}
            maxItemLength={limits.label}
            itemNoun="label"
            onChange={(value) => setRemove(asList(value))}
          />
        )}
        <p role="alert" className="text-error text-sm empty:hidden">
          {problem}
        </p>
      </div>
    </Modal>
  );
}

/** Reopen posts. One whose end date has passed needs a new one. */
export function ReopenDialog({
  count,
  needsDate,
  onReopen,
  onClose,
}: {
  count: number;
  /** It can't be reopened without one */
  needsDate: boolean;
  onReopen: (endsOn: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [endsOn, setEndsOn] = useState('');
  const { busy, problem, setProblem, run } = useTry(onClose);
  const today = indiaDay();
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={count === 1 ? 'Reopen this post' : `Reopen ${posts(count)}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            onClick={() => {
              if (needsDate && !endsOn) setProblem('Choose a new last day.');
              else void run(() => onReopen(endsOn || null));
            }}
          >
            Reopen
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          {needsDate
            ? 'Its end date has passed, so it needs a new one.'
            : 'Posts whose end date has passed need a new one. If you leave this empty, they’re skipped and the rest are reopened.'}
        </p>
        <DatePicker
          label="New last day"
          clearable
          value={endsOn}
          minDate={pickerDate(today)}
          maxDate={pickerDate(addDays(today, 365))}
          error={problem ?? undefined}
          helperText={
            endsOn
              ? `Open until the end of ${longDay(endsOn)}. A last date to apply before then moves to that day.`
              : undefined
          }
          onChange={(day) => {
            setEndsOn(day);
            setProblem(null);
          }}
        />
      </div>
    </Modal>
  );
}

/** Deleting for good can't be undone. Several at once also means typing DELETE. */
export function DeleteDialog({
  count,
  name,
  onDelete,
  onClose,
}: {
  count: number;
  /** Which post, when it's one */
  name: string | null;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const { busy, problem, run } = useTry(onClose);
  const ready = count === 1 || typed.trim() === 'DELETE';
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={count === 1 ? 'Delete this post for good?' : `Delete ${posts(count)} for good?`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!ready}
            isLoading={busy}
            onClick={() => void run(onDelete)}
          >
            Delete for good
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-[var(--text)]">
        {name && <p className="font-medium [overflow-wrap:anywhere]">{name}</p>}
        <p>
          {count === 1 ? 'The post goes' : 'The posts go'} with {count === 1 ? 'its' : 'their'}{' '}
          history, counts, votes and reports. This can’t be undone. The photos and files are removed
          later, by the nightly clean-up.
        </p>
        {count > 1 && (
          <Input
            label="Type DELETE to confirm"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        )}
        <p role="alert" className="text-error text-sm empty:hidden">
          {problem}
        </p>
      </div>
    </Modal>
  );
}

/** Export posts as a CSV, with their contact details only if that's chosen. */
export function ExportDialog({
  count,
  max,
  onExport,
  onClose,
}: {
  count: number;
  max: number;
  onExport: (contacts: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [contacts, setContacts] = useState(false);
  const { busy, problem, run } = useTry(onClose);
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Export ${posts(Math.min(count, max))}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy}
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => void run(() => onExport(contacts))}
          >
            Export as CSV
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-[var(--text)]">
        <p>
          The file opens in Excel or Google Sheets. It has each post’s details, dates and counts.
        </p>
        {count > max && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
            An export has up to {posts(max)}, and {posts(count)} match. It will have the first{' '}
            {max.toLocaleString('en-IN')} in this order. Add a filter, such as dates, to export the
            rest.
          </p>
        )}
        <Checkbox
          label="Include contact details"
          description="Without this, numbers and emails typed anywhere in the posts, their notes or their source are hidden too. The audit log records each export, and whether it had contact details."
          checked={contacts}
          onChange={(e) => setContacts(e.target.checked)}
        />
        <p role="alert" className="text-error text-sm empty:hidden">
          {problem}
        </p>
      </div>
    </Modal>
  );
}

// ── Several at once ───────────────────────────────────────────────────

export interface BulkProgress {
  /** "Archiving" */
  doing: string;
  done: number;
  total: number;
  stopping: boolean;
}

/** How far a bulk action has got. Stopping it finishes the few that are on their way. */
export function ProgressDialog({
  progress,
  onStop,
}: {
  progress: BulkProgress;
  onStop: () => void;
}) {
  const { doing, done, total, stopping } = progress;
  return (
    <Modal
      isOpen
      onClose={onStop}
      title={`${doing} ${posts(total)}`}
      size="sm"
      footer={
        <div className="flex justify-end">
          <Button variant="outline" disabled={stopping} onClick={onStop}>
            {stopping ? 'Stopping…' : 'Stop'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <ProgressBar value={total > 0 ? (done / total) * 100 : 0} />
        <p className="text-sm text-[var(--text-secondary)]" aria-live="polite">
          {done.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}. Keep this page open
          until it finishes.
        </p>
      </div>
    </Modal>
  );
}

export interface BulkOutcome {
  /** "archived" */
  done: string;
  results: BulkResult[];
  /** Posts it didn't get to, when it was stopped or the connection dropped */
  left: number;
  /** Why it ended early, if it did by itself */
  stopped: string | null;
}

/** How a bulk action went: how many worked, and why any were skipped. */
export function OutcomeDialog({
  outcome,
  onUndo,
  onClose,
}: {
  outcome: BulkOutcome;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const { done, results, left, stopped } = outcome;
  const worked = results.filter((r) => r.ok).length;
  const skipped = new Map<string, BulkResult[]>();
  for (const result of results) {
    if (result.ok) continue;
    const why = result.message ?? 'It couldn’t be changed.';
    skipped.set(why, [...(skipped.get(why) ?? []), result]);
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="How it went"
      footer={
        <div className="flex justify-end gap-2">
          {onUndo && worked > 0 && (
            <Button variant="outline" onClick={onUndo}>
              Undo
            </Button>
          )}
          <Button onClick={onClose}>Done</Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-[var(--text)]" role="status">
        <p className="flex items-start gap-2 font-medium">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          {worked === 0 ? 'No posts were changed' : `${posts(worked)} ${done}`}
        </p>
        {[...skipped].map(([why, list]) => (
          <div key={why} className="rounded-lg bg-amber-50 p-3 text-amber-950">
            <p className="flex items-start gap-2 font-medium">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="[overflow-wrap:anywhere]">
                {posts(list.length)} skipped: {why}
              </span>
            </p>
            <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto overscroll-contain pl-6">
              {list
                .filter((r) => r.number !== undefined)
                .map((r) => (
                  <li key={r.id} dir="auto" className="[overflow-wrap:anywhere]">
                    {postNumber(r.number ?? null)}: {r.headline}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {left > 0 && (
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              {posts(left)} {left === 1 ? 'wasn’t' : 'weren’t'} reached
              {stopped ? `: ${stopped}` : ', because you stopped it.'} You can run it again for{' '}
              {left === 1 ? 'that one' : 'them'}.
            </span>
          </p>
        )}
      </div>
    </Modal>
  );
}
