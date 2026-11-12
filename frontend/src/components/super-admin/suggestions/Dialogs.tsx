'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Checkbox from '@/components/ui/Checkbox';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { suggestionsAdminService as svc } from '@/services/suggestions-admin.service';
import type { ExistingEntry, ImportResult, SuggestionEntryRow } from '@/types/suggestions-admin';
import EntryPicker, { type PickedEntry } from './EntryPicker';
import { STATUS_LABEL, errorOf, fmtNum, plural } from './labels';

/** The same value however it's written, as the server compares them. */
const keyOf = (text: string) =>
  text
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\s,]+/g, ' ')
    .trim();

function ExistsNotice({
  existing,
  onMerge,
}: {
  existing: ExistingEntry;
  onMerge?: (existing: ExistingEntry) => void;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p>
          “{existing.text}” is already in this list ({STATUS_LABEL[existing.status].toLowerCase()}
          ).
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link
            href={ROUTES.SUPER_ADMIN.SUGGESTION(existing.id)}
            className="text-primary font-medium hover:underline"
          >
            Open it
          </Link>
          {onMerge && existing.status !== 'MERGED' && (
            <button
              type="button"
              onClick={() => onMerge(existing)}
              className="text-primary font-medium hover:underline"
            >
              Merge into it instead
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Adding entries ────────────────────────────────────────────────────────

export function AddEntriesDialog({
  isOpen,
  onClose,
  lists,
  defaultList,
  onDone,
}: {
  isOpen: boolean;
  onClose: () => void;
  lists: Array<{ list: string; label: string }>;
  defaultList?: string;
  onDone: () => void;
}) {
  const [list, setList] = useState(defaultList ?? '');
  const [text, setText] = useState('');
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState<ExistingEntry | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (isOpen) {
      setList(defaultList ?? '');
      setText('');
      setPinned(false);
      setExists(null);
      setResult(null);
    }
  }, [isOpen, defaultList]);

  const lines = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [text],
  );

  async function submit() {
    if (!list || lines.length === 0) return;
    setBusy(true);
    setExists(null);
    try {
      if (lines.length === 1) {
        await svc.create({ list, text: lines[0], pinned });
        showToast.success(`“${lines[0]}” added and offered to everyone`);
        onDone();
        onClose();
      } else {
        const r = await svc.importMany({ list, texts: lines });
        setResult(r);
        onDone();
      }
    } catch (err) {
      const e = errorOf(err);
      if (e.code === 'ENTRY_EXISTS' && e.details) setExists(e.details as ExistingEntry);
      else showToast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add entries"
      size="lg"
      footer={
        result ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={submit} isLoading={busy} disabled={!list || lines.length === 0}>
              {lines.length > 1 ? `Add ${fmtNum(lines.length)} entries` : 'Add entry'}
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2 text-[var(--text)]">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden />
            {plural(result.added, 'entry added', 'entries added')}
            {result.approved > 0 &&
              `, ${plural(result.approved, 'waiting one', 'waiting ones')} approved`}
            {result.alreadyThere > 0 && `, ${fmtNum(result.alreadyThere)} already there`}.
          </p>
          {result.refused.length > 0 && (
            <div>
              <p className="font-medium text-[var(--text)]">
                Not added ({fmtNum(result.refused.length)}):
              </p>
              <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-[var(--text-secondary)]">
                {result.refused.map((r) => (
                  <li key={r.text}>
                    “{r.text}”: {r.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <Select
            label="List"
            options={lists.map((l) => ({ value: l.list, label: l.label }))}
            value={list}
            onChange={setList}
            searchable
            placeholder="Choose the list"
            required
          />
          <Textarea
            label="Entries"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder={'One per line, e.g.\nKubeflow\nApache Airflow'}
            helperText="Each is approved and offered to everyone at once. One already waiting for review is approved; email addresses, phone numbers, links, numbers on their own and sentences are left out."
          />
          {lines.length === 1 && (
            <Switch
              label="Pin it"
              description="Listed ahead of other matches"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
          )}
          {exists && <ExistsNotice existing={exists} />}
        </div>
      )}
    </Modal>
  );
}

// ── Editing an entry ──────────────────────────────────────────────────────

export function EditEntryDialog({
  entry,
  isOpen,
  onClose,
  onSaved,
  onMergeInstead,
  canChangeRecords,
}: {
  entry: SuggestionEntryRow | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** Offer a merge into the entry the new name clashes with */
  onMergeInstead?: (existing: ExistingEntry) => void;
  canChangeRecords: boolean;
}) {
  const [text, setText] = useState('');
  const [region, setRegion] = useState('');
  const [parent, setParent] = useState('');
  const [pinned, setPinned] = useState(false);
  const [note, setNote] = useState('');
  const [updateRecords, setUpdateRecords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState<ExistingEntry | null>(null);

  useEffect(() => {
    if (isOpen && entry) {
      setText(entry.text);
      setRegion(entry.region ?? '');
      setParent(entry.parent ?? '');
      setPinned(entry.pinned);
      setNote(entry.reviewNote ?? '');
      setUpdateRecords(false);
      setExists(null);
    }
  }, [isOpen, entry]);

  if (!entry) return null;
  const isPlace = entry.category === 'location' || Boolean(entry.region || entry.parent);
  const renamed = text.trim() !== '' && text.trim() !== entry.text;
  const respelled = renamed && keyOf(text) !== keyOf(entry.text);
  const isSpelling = entry.status === 'MERGED';

  async function save() {
    if (!entry) return;
    setBusy(true);
    setExists(null);
    try {
      const r = await svc.update(entry.id, {
        ...(renamed ? { text: text.trim() } : {}),
        ...(isPlace ? { region: region.trim() || null, parent: parent.trim() || null } : {}),
        ...(pinned !== entry.pinned ? { pinned } : {}),
        ...(note !== (entry.reviewNote ?? '') ? { note: note.trim() || null } : {}),
        ...(respelled && updateRecords ? { updateRecords: true } : {}),
      });
      showToast.success(
        r.rewrite?.queued
          ? 'Saved. The records that hold the old spelling are being changed.'
          : 'Saved',
      );
      onSaved();
      onClose();
    } catch (err) {
      const e = errorOf(err);
      if (e.code === 'ENTRY_EXISTS' && e.details) setExists(e.details as ExistingEntry);
      else showToast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Edit “${entry.text}”`}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} isLoading={busy}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Input
          label="Spelling"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isSpelling}
          helperText={
            isSpelling
              ? 'This is another spelling of an entry: rename that one.'
              : respelled
                ? `The old spelling stays as another spelling of it, so records that hold “${entry.text}” and people who type it still find it.`
                : undefined
          }
        />
        {respelled && canChangeRecords && (
          <Checkbox
            label="Also change the old spelling in the records that hold it"
            description="Candidate profiles, companies and the jobs their people posted. Job feeds' records keep their own."
            checked={updateRecords}
            onChange={(e) => setUpdateRecords(e.target.checked)}
          />
        )}
        {isPlace && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Country code"
              value={region}
              onChange={(e) => setRegion(e.target.value.toUpperCase())}
              placeholder="IN"
              maxLength={10}
            />
            <Input
              label="State or region"
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              placeholder="Karnataka"
            />
          </div>
        )}
        {!isSpelling && entry.status !== 'REJECTED' && (
          <Switch
            label="Pinned"
            description="Listed ahead of other matches"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
          />
        )}
        <Textarea
          label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Why it was approved, rejected or changed (staff only)"
        />
        {exists && <ExistsNotice existing={exists} onMerge={onMergeInstead} />}
      </div>
    </Modal>
  );
}

// ── Merging ───────────────────────────────────────────────────────────────

export function MergeDialog({
  entries,
  list,
  isOpen,
  onClose,
  onDone,
  presetTarget,
  canChangeRecords,
  filterCount,
}: {
  /** The entries to merge (empty with `filterCount`: every entry the filter matches) */
  entries: Array<Pick<SuggestionEntryRow, 'id' | 'text' | 'useCount'>>;
  list: string;
  isOpen: boolean;
  onClose: () => void;
  /** Runs the merge into the chosen entry */
  onDone: (targetId: string, updateRecords: boolean) => Promise<void>;
  presetTarget?: PickedEntry | null;
  canChangeRecords: boolean;
  filterCount?: number;
}) {
  const [target, setTarget] = useState<PickedEntry | null>(presetTarget ?? null);
  const [updateRecords, setUpdateRecords] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTarget(presetTarget ?? null);
      setUpdateRecords(false);
    }
  }, [isOpen, presetTarget]);

  const what =
    filterCount !== undefined
      ? plural(filterCount, 'entry', 'entries')
      : entries.length === 1
        ? `“${entries[0].text}”`
        : plural(entries.length, 'entry', 'entries');

  async function merge() {
    if (!target) return;
    setBusy(true);
    try {
      await onDone(target.id, updateRecords);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Merge into another entry"
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={merge} isLoading={busy} disabled={!target}>
            Merge
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-[var(--text-secondary)]">
          {what} will become another spelling of the entry you choose:{' '}
          {entries.length === 1 && filterCount === undefined ? 'it is' : 'they are'} no longer
          offered, typing {entries.length === 1 && filterCount === undefined ? 'it' : 'one'} saves
          the chosen entry, and the records that hold{' '}
          {entries.length === 1 && filterCount === undefined ? 'it' : 'them'} count for it. You can
          undo it from the entry&rsquo;s page.
        </p>
        <EntryPicker
          list={list}
          value={target}
          onChange={setTarget}
          exclude={entries.map((e) => e.id)}
          label="Merge into"
          autoFocus
        />
        {canChangeRecords && (
          <Checkbox
            label="Also change the spelling in the records that hold it"
            description="Candidate profiles, companies and the jobs their people posted get the chosen entry's spelling. Job feeds' records keep their own."
            checked={updateRecords}
            onChange={(e) => setUpdateRecords(e.target.checked)}
          />
        )}
      </div>
    </Modal>
  );
}

// ── A review with a note ──────────────────────────────────────────────────

export function NoteDialog({
  isOpen,
  onClose,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (note: string | null) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (isOpen) setNote('');
  }, [isOpen]);
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'destructive' : 'primary'}
            isLoading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(note.trim() || null);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-[var(--text-secondary)]">{message}</p>
        <Textarea
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Why (staff only)"
        />
      </div>
    </Modal>
  );
}
