'use client';

import { useState } from 'react';
import { ClipboardList, FileSpreadsheet } from 'lucide-react';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { SHEET_ACCEPT } from '@/lib/upload-accept';
import {
  ISSUE_LABEL,
  MAX_FILE_BYTES,
  SEEDS_PER_REQUEST,
  columnLetter,
  guessColumns,
  readSheetFile,
  seedsOf,
  sheetEmployers,
  type ColumnChoice,
  type EmployerRow,
  type SeedScope,
  type Sheet,
} from '@/lib/employer-sheet';
import { cn } from '@/lib/utils';
import { Field, Notice, T, fmtNum, textareaCls, useAct } from './ui';

type Mode = 'paste' | 'file';
type SeedInput = { name: string; website?: string; scope: SeedScope };

const NONE = '__none__';
const PREVIEW_ROWS = 10;
/** The paste box's own limit (one request) */
const PASTE_MAX = SEEDS_PER_REQUEST;

const SCOPE_OPTIONS = [
  { value: 'INDIA', label: 'India employer' },
  { value: 'GLOBAL', label: 'Global employer hiring in India' },
];

const NO_CHOICE: ColumnChoice = { header: null, name: null, url: null, scope: null };

function short(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** The paste box's lines: "name, website" or "name<TAB>website" */
function pastedSeeds(text: string, scope: SeedScope): SeedInput[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, website] = line.split(/\s*[,\t]\s*/);
      return { name: name?.trim() ?? '', website: website?.trim() || undefined, scope };
    })
    .filter((s) => s.name.length >= 2);
}

/** A sheet's columns, named by their heading (or, without one, by a value under it) */
function columnOptions(sheet: Sheet, header: number | null) {
  const width = sheet.rows.reduce((n, r) => Math.max(n, r.length), 0);
  const from = header === null ? 0 : header + 1;
  return Array.from({ length: width }, (_, c) => {
    const heading = header === null ? '' : (sheet.rows[header]?.[c] ?? '').trim();
    let sample = '';
    for (let i = from; i < sheet.rows.length && !sample; i++) {
      sample = (sheet.rows[i]?.[c] ?? '').trim();
    }
    const label = heading || (sample ? `e.g. ${sample}` : '(empty)');
    return { value: String(c), label: `${columnLetter(c)}: ${short(label, 48)}` };
  });
}

/** The rows that could be the header: the first ten with anything in them */
function headerOptions(sheet: Sheet) {
  const options = [{ value: NONE, label: 'No header row: every row is an employer' }];
  let seen = 0;
  for (let i = 0; i < sheet.rows.length && seen < 10; i++) {
    const cells = (sheet.rows[i] ?? []).filter(Boolean);
    if (cells.length === 0) continue;
    seen++;
    options.push({
      value: String(i),
      label: `Row ${i + 1}: ${short(cells.slice(0, 3).join(' · '), 60)}`,
    });
  }
  return options;
}

const pick = (value: number | null) => (value === null ? NONE : String(value));
const unpick = (value: string) => (value === NONE || value === '' ? null : Number(value));

/**
 * Add employers to fingerprint (External Jobs → Boards → Discovery seeds): a
 * pasted list, or a CSV, TSV or Excel file whose columns are guessed from its
 * header and can be changed, with a preview before anything is added. Either
 * way the same list goes to the server, 5,000 at a time; known domains are
 * skipped there.
 */
export default function AddEmployersModal({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const [mode, setMode] = useState<Mode>('paste');
  const [scope, setScope] = useState<SeedScope>('INDIA');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [choice, setChoice] = useState<ColumnChoice>(NO_CHOICE);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [notesOnly, setNotesOnly] = useState(false);

  const sheet: Sheet | null = sheets[sheetIndex] ?? null;
  const rows: EmployerRow[] = mode === 'file' && sheet ? sheetEmployers(sheet, choice, scope) : [];
  const seeds: SeedInput[] = mode === 'paste' ? pastedSeeds(text, scope) : seedsOf(rows);
  const count = (issue: EmployerRow['issue']) => rows.filter((r) => r.issue === issue).length;
  const noted = rows.filter((r) => r.issue);
  const preview = (notesOnly ? noted : rows).slice(0, PREVIEW_ROWS);
  const tooMany = mode === 'paste' && seeds.length > PASTE_MAX;

  async function pickFile(picked: File | undefined) {
    if (!picked) return;
    setReading(true);
    setReadError(null);
    try {
      const read = await readSheetFile(picked);
      setSheets(read);
      setSheetIndex(0);
      setFile(picked);
      setChoice(guessColumns(read[0]));
      setNotesOnly(false);
    } catch (e) {
      setSheets([]);
      setFile(null);
      setChoice(NO_CHOICE);
      setReadError(e instanceof Error ? e.message : 'The file could not be read');
    } finally {
      setReading(false);
    }
  }

  /** Back to no file: nothing read, no columns chosen */
  function clearFile() {
    setSheets([]);
    setSheetIndex(0);
    setFile(null);
    setChoice(NO_CHOICE);
    setReadError(null);
    setNotesOnly(false);
  }

  async function save() {
    const list = seeds;
    const res = await act(
      'add',
      async () => {
        let added = 0;
        let skipped = 0;
        const refused: string[] = [];
        for (let i = 0; i < list.length; i += SEEDS_PER_REQUEST) {
          const r = await xjService.addSeeds(list.slice(i, i + SEEDS_PER_REQUEST));
          added += r.added;
          skipped += r.skipped;
          refused.push(...r.refused);
        }
        return { added, skipped, refused };
      },
      {
        success: (r) =>
          `${fmtNum(r.added)} added, ${fmtNum(r.skipped)} already known${r.refused.length ? `, ${r.refused.length} refused (job boards)` : ''}`,
      },
    );
    if (res) onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add employers to fingerprint"
      size="xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-[var(--text-muted)]">
            {fmtNum(seeds.length)} employer(s)
            {tooMany ? ` (at most ${fmtNum(PASTE_MAX)} pasted at once)` : ''}
          </span>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!seeds.length || tooMany || reading}
            isLoading={busy === 'add'}
            onClick={save}
          >
            Add
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div
          className="inline-flex rounded-lg border border-[var(--border)] p-0.5"
          role="group"
          aria-label="How to add them"
        >
          {(['paste', 'file'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                mode === m
                  ? 'bg-[var(--bg-secondary)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]',
              )}
            >
              {m === 'paste' ? (
                <ClipboardList className="h-4 w-4" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              )}
              {m === 'paste' ? 'Paste a list' : 'Upload a file'}
            </button>
          ))}
        </div>

        {mode === 'paste' ? (
          <Field
            label="Employers"
            hint="One per line: name, website. Up to 5,000. Known domains are skipped."
          >
            <textarea
              rows={10}
              className={`${textareaCls} font-mono text-xs`}
              placeholder={'Acme Technologies, acme.com\nGlobex India, https://globex.in'}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
        ) : (
          <div className="space-y-4">
            <Field
              as="div"
              label="File"
              hint="The columns are guessed from the header row; change them below if they are wrong."
            >
              <FileUpload
                accept={SHEET_ACCEPT}
                maxSize={MAX_FILE_BYTES}
                hint="CSV, TSV or Excel (.xlsx)"
                disabled={reading}
                onDrop={(files) => void pickFile(files[0])}
                files={file ? [file] : []}
                onRemove={clearFile}
              />
            </Field>
            {reading && <p className="text-sm text-[var(--text-muted)]">Reading the file…</p>}
            {readError && <Notice tone="error">{readError}</Notice>}

            {sheet && (
              <>
                <p className="text-xs text-[var(--text-muted)]">
                  {sheets.length > 1 ? `Sheet “${sheet.name}” · ` : ''}
                  {fmtNum(sheet.rows.filter((r) => r.some(Boolean)).length)} rows
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {sheets.length > 1 && (
                    <Select
                      label="Sheet"
                      clearable={false}
                      value={String(sheetIndex)}
                      onChange={(v) => {
                        const i = Number(v);
                        setSheetIndex(i);
                        setChoice(guessColumns(sheets[i]));
                      }}
                      options={sheets.map((s, i) => ({ value: String(i), label: s.name }))}
                    />
                  )}
                  <Select
                    label="Header row"
                    clearable={false}
                    value={pick(choice.header)}
                    onChange={(v) => setChoice(guessColumns(sheet, unpick(v)))}
                    options={headerOptions(sheet)}
                  />
                  <Select
                    label="Company name"
                    clearable={false}
                    value={pick(choice.name)}
                    onChange={(v) => setChoice({ ...choice, name: unpick(v) })}
                    options={[
                      { value: NONE, label: 'Choose a column' },
                      ...columnOptions(sheet, choice.header),
                    ]}
                  />
                  <Select
                    label="Website or careers URL"
                    clearable={false}
                    value={pick(choice.url)}
                    onChange={(v) => setChoice({ ...choice, url: unpick(v) })}
                    options={[
                      { value: NONE, label: 'None: find them by name' },
                      ...columnOptions(sheet, choice.header),
                    ]}
                  />
                  <Select
                    label="Scope column"
                    clearable={false}
                    value={pick(choice.scope)}
                    onChange={(v) => setChoice({ ...choice, scope: unpick(v) })}
                    options={[
                      { value: NONE, label: 'None: the scope below for all' },
                      ...columnOptions(sheet, choice.header),
                    ]}
                  />
                </div>
              </>
            )}
          </div>
        )}

        <Field
          label={mode === 'file' && choice.scope !== null ? 'Scope (rows without one)' : 'Scope'}
        >
          <Select
            clearable={false}
            value={scope}
            onChange={(v) => setScope(v as SeedScope)}
            options={SCOPE_OPTIONS}
          />
        </Field>

        {mode === 'file' && sheet && choice.name === null && (
          <Notice tone="warning">Choose the column with the company names.</Notice>
        )}

        {mode === 'file' && rows.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-[var(--text)]">
              <strong>{fmtNum(seeds.length)}</strong> to add
              {count('duplicate') > 0 &&
                ` · ${fmtNum(count('duplicate'))} repeated in the file (left out)`}
              {count('no-url') > 0 && ` · ${fmtNum(count('no-url'))} without a website`}
              {count('not-a-url') > 0 && ` · ${fmtNum(count('not-a-url'))} not a web address`}
              {count('job-board') > 0 &&
                ` · ${fmtNum(count('job-board'))} job-board links (refused)`}
            </p>
            {noted.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={notesOnly}
                  onChange={(e) => setNotesOnly(e.target.checked)}
                />
                Show only the rows with a note ({fmtNum(noted.length)})
              </label>
            )}
            <div className={T.wrap}>
              <table className={T.table}>
                <thead className={T.head}>
                  <tr>
                    <th className={T.th}>Row</th>
                    <th className={T.th}>Company</th>
                    <th className={T.th}>Website or careers URL</th>
                    <th className={T.th}>Scope</th>
                    <th className={T.th}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r) => (
                    <tr key={r.line} className={T.row}>
                      <td className={cn(T.td, 'text-xs text-[var(--text-muted)]')}>{r.line}</td>
                      <td className={T.td}>{r.name}</td>
                      <td className={cn(T.td, 'font-mono text-xs break-all')}>
                        {r.website ?? '—'}
                      </td>
                      <td className={cn(T.td, 'text-xs')}>
                        {r.scope === 'GLOBAL' ? 'Global' : 'India'}
                      </td>
                      <td
                        className={cn(
                          T.td,
                          'text-xs',
                          r.issue === 'job-board' || r.issue === 'not-a-url'
                            ? 'text-amber-700'
                            : 'text-[var(--text-muted)]',
                        )}
                      >
                        {r.issue ? ISSUE_LABEL[r.issue] : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(notesOnly ? noted : rows).length > PREVIEW_ROWS && (
              <p className="text-xs text-[var(--text-muted)]">
                The first {PREVIEW_ROWS} of {fmtNum((notesOnly ? noted : rows).length)} shown.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
