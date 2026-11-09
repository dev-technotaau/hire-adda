'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Columns3,
  Download,
  FileSpreadsheet,
  Lock,
  ShieldAlert,
  Stamp,
  Users,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { candidateDataService, downloadError } from '@/services/candidate-data.service';
import type {
  CandidateFilters,
  CandidateSort,
  CvKind,
  DeskOptions,
  ExportFormat,
} from '@/types/candidate-data';

const FORMATS: Array<{ value: ExportFormat; label: string; hint: string }> = [
  { value: 'xlsx', label: 'Excel', hint: 'a sheet, with a tab about the export' },
  { value: 'csv', label: 'CSV', hint: 'opens anywhere' },
  { value: 'json', label: 'JSON', hint: 'for other tools' },
  { value: 'pdf', label: 'PDF', hint: 'a card per candidate, to read or print' },
];

const CV_KINDS: Array<{ value: CvKind; label: string }> = [
  { value: 'any', label: 'The uploaded CV, else the one built on Hire Adda' },
  { value: 'uploaded', label: 'Only uploaded CVs' },
  { value: 'built', label: 'Only CVs built on Hire Adda' },
];

const SHEETS = [
  { value: 'xlsx', label: 'With an Excel sheet of them' },
  { value: 'csv', label: 'With a CSV of them' },
  { value: 'none', label: 'CVs only' },
];

/** This browser remembers the fields and format last used. */
const REMEMBER_KEY = 'ha:candidate-data:export';

interface Remembered {
  fields?: string[];
  format?: ExportFormat;
}

function remembered(): Remembered {
  try {
    const raw = window.localStorage.getItem(REMEMBER_KEY);
    return raw ? (JSON.parse(raw) as Remembered) : {};
  } catch {
    return {};
  }
}

function remember(r: Remembered) {
  try {
    window.localStorage.setItem(REMEMBER_KEY, JSON.stringify(r));
  } catch {
    // Not kept: the essentials next time
  }
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((k) => b.includes(k));

interface Props {
  options: DeskOptions;
  filters: CandidateFilters;
  sort: CandidateSort;
  /** Candidates matching the filters (undefined while counting) */
  total: number | undefined;
  /** Candidates ticked by hand */
  selectedIds: string[];
}

export default function ExportPanel({ options, filters, sort, total, selectedIds }: Props) {
  const { limits, can } = options;
  const usable = useMemo(
    () =>
      new Set(
        options.groups
          .flatMap((g) => g.fields)
          .filter((f) => can.private || !f.private)
          .map((f) => f.key),
      ),
    [options, can.private],
  );
  const essentials = useMemo(
    () => options.presets.find((p) => p.key === 'essentials')?.fields ?? [],
    [options],
  );

  const [who, setWho] = useState<'matching' | 'ticked'>('matching');
  const [limit, setLimit] = useState('1000');
  const [fields, setFields] = useState<string[]>(essentials);
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [exporting, setExporting] = useState(false);

  const [cvKind, setCvKind] = useState<CvKind>('any');
  const [watermark, setWatermark] = useState(false);
  const [sheet, setSheet] = useState<'xlsx' | 'csv' | 'none'>('xlsx');
  const [cvLimit, setCvLimit] = useState('50');
  const [bundling, setBundling] = useState(false);

  // What this browser used last time, kept to the fields still allowed
  useEffect(() => {
    const r = remembered();
    const kept = (r.fields ?? []).filter((k) => usable.has(k));
    if (kept.length) setFields(kept);
    if (r.format && FORMATS.some((f) => f.value === r.format)) setFormat(r.format);
  }, [usable]);

  // With no one ticked, it is everyone matching (whatever was chosen before)
  const ticked = who === 'ticked' && selectedIds.length > 0;
  const rowCap = format === 'pdf' ? limits.pdfRows : limits.rows;
  const cvCap = watermark ? limits.watermarkedCvs : limits.cvs;
  // A box left empty (or not a number) means as many as one file or bundle takes
  const count = (v: string, cap: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 1 ? n : cap;
  };
  const asked = count(limit, rowCap);
  const askedCvs = count(cvLimit, cvCap);
  const tooManyTicked = selectedIds.length > limits.selected;

  /** Who goes out: the ticked ones exactly (whatever the filters now), or the matching ones. */
  const selection = () =>
    ticked ? { filters: { status: 'all' as const }, ids: selectedIds, sort } : { filters, sort };

  const expected = ticked
    ? Math.min(selectedIds.length, rowCap)
    : total === undefined
      ? undefined
      : Math.min(total, asked, rowCap);

  const toggleField = (key: string, on: boolean) =>
    setFields((prev) => (on ? [...prev, key] : prev.filter((k) => k !== key)));

  const setGroup = (keys: string[], on: boolean) =>
    setFields((prev) =>
      on
        ? [...prev, ...keys.filter((k) => !prev.includes(k))]
        : prev.filter((k) => !keys.includes(k)),
    );

  const exportData = async () => {
    if (!fields.length) {
      showToast.error('Choose at least one field.');
      return;
    }
    setExporting(true);
    try {
      await candidateDataService.exportFile({
        ...selection(),
        fields,
        format,
        limit: ticked ? Math.min(selectedIds.length, rowCap) : Math.min(asked, rowCap),
      });
      remember({ fields, format });
      showToast.success(
        expected !== undefined
          ? `Downloaded ${expected.toLocaleString('en-IN')} candidate${expected === 1 ? '' : 's'}.`
          : 'Downloaded.',
      );
    } catch (err) {
      showToast.error(downloadError(err));
    } finally {
      setExporting(false);
    }
  };

  const exportCvs = async () => {
    setBundling(true);
    try {
      await candidateDataService.cvBundle({
        ...selection(),
        limit: ticked ? Math.min(selectedIds.length, cvCap) : Math.min(askedCvs, cvCap),
        cv: cvKind,
        watermark,
        sheet,
        fields: sheet === 'none' ? [] : fields,
      });
      showToast.success('CV bundle downloaded. Its README lists anyone whose CV isn’t in it.');
    } catch (err) {
      showToast.error(downloadError(err));
    } finally {
      setBundling(false);
    }
  };

  if (!can.export && !can.cvs) {
    return (
      <section className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-sm text-[var(--text-muted)]">
        You can search candidates here. Exporting them needs the “Export” or “CV bundles” permission
        under Candidate data.
      </section>
    );
  }

  const privateChosen = fields.some((k) =>
    options.groups.some((g) => g.fields.some((f) => f.key === k && f.private)),
  );

  return (
    <section className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
          <Download className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
          Export
        </h2>
        <p className="mt-0.5 text-sm text-[var(--text-muted)]">
          Choose who, how many and which details. Every export is recorded in the audit log with
          what it held.
        </p>
      </div>

      {/* Who */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Users className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" /> Who
          </h3>
          <div className="space-y-2 text-sm">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="radio"
                name="export-who"
                checked={!ticked}
                onChange={() => setWho('matching')}
                className="mt-0.5"
              />
              <span>
                Everyone matching the filters
                <span className="text-[var(--text-muted)]">
                  {' '}
                  ({total === undefined ? 'counting…' : total.toLocaleString('en-IN')}), in the
                  list’s order
                </span>
              </span>
            </label>
            <label
              className={`flex items-start gap-2 ${selectedIds.length ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
            >
              <input
                type="radio"
                name="export-who"
                checked={ticked}
                disabled={!selectedIds.length}
                onChange={() => setWho('ticked')}
                className="mt-0.5"
              />
              <span>
                Only the candidates ticked
                <span className="text-[var(--text-muted)]">
                  {' '}
                  ({selectedIds.length.toLocaleString('en-IN')})
                </span>
              </span>
            </label>
            {ticked && tooManyTicked && (
              <p className="text-xs text-[var(--error)]">
                At most {limits.selected.toLocaleString('en-IN')} ticked candidates go in one
                export. Untick some, or export everyone matching instead.
              </p>
            )}
          </div>
        </div>

        {can.export && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="How many"
              type="number"
              min={1}
              max={rowCap}
              value={ticked ? String(Math.min(selectedIds.length, rowCap)) : limit}
              onChange={(e) => setLimit(e.target.value)}
              disabled={ticked}
              helperText={`Up to ${rowCap.toLocaleString('en-IN')}${format === 'pdf' ? ' in a PDF' : ''} in one file`}
            />
            <Select
              label="Format"
              options={FORMATS.map((f) => ({ value: f.value, label: `${f.label}: ${f.hint}` }))}
              value={format}
              onChange={(v) => setFormat(v as ExportFormat)}
              clearable={false}
              className="w-full"
            />
          </div>
        )}
      </div>

      {/* Which details */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Columns3 className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            Details
            <span className="font-normal text-[var(--text-muted)]">({fields.length} chosen)</span>
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {options.presets.map((p) => (
              <Button
                key={p.key}
                size="sm"
                variant={sameSet(fields, p.fields) ? 'primary' : 'outline'}
                onClick={() => setFields(p.fields)}
              >
                {p.label}
              </Button>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setFields([])}>
              None
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {options.groups.map((g) => {
            const locked = g.private && !can.private;
            const keys = g.fields.map((f) => f.key);
            const chosen = keys.filter((k) => fields.includes(k)).length;
            return (
              <fieldset
                key={g.key}
                disabled={locked}
                className={`rounded-lg border p-3 ${
                  locked
                    ? 'border-dashed border-[var(--border)] bg-[var(--bg-secondary)]'
                    : g.private
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-[var(--border)]'
                }`}
              >
                <legend className="sr-only">{g.label}</legend>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                    {g.private && <Lock className="h-3 w-3" aria-hidden="true" />}
                    {g.label}
                  </span>
                  {!locked && (
                    <button
                      type="button"
                      onClick={() => setGroup(keys, chosen < keys.length)}
                      className="text-primary text-xs hover:underline"
                    >
                      {chosen < keys.length ? 'All' : 'None'}
                    </button>
                  )}
                </div>
                {locked ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Needs the “Private details” permission.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2">
                    {g.fields.map((f) => (
                      <Checkbox
                        key={f.key}
                        checked={fields.includes(f.key)}
                        onChange={(e) => toggleField(f.key, e.target.checked)}
                        label={f.label}
                      />
                    ))}
                  </div>
                )}
              </fieldset>
            );
          })}
        </div>

        {privateChosen && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
            This export holds private details (contact, salary or personal). Share it only with the
            people who need it, keep it off shared drives and delete it when done.
          </p>
        )}
      </div>

      {/* Download the data */}
      {can.export && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <p className="text-sm text-[var(--text-secondary)]">
            {expected === undefined
              ? 'Counting…'
              : expected === 0
                ? 'No candidates to export with these filters.'
                : `${expected.toLocaleString('en-IN')} candidate${expected === 1 ? '' : 's'} × ${fields.length} detail${fields.length === 1 ? '' : 's'}`}
            {!ticked && total !== undefined && total > Math.min(asked, rowCap) && (
              <span className="text-[var(--text-muted)]">
                {' '}
                (the first {Math.min(asked, rowCap).toLocaleString('en-IN')} of{' '}
                {total.toLocaleString('en-IN')})
              </span>
            )}
          </p>
          <Button
            onClick={() => void exportData()}
            isLoading={exporting}
            disabled={exporting || !fields.length || expected === 0 || (ticked && tooManyTicked)}
            leftIcon={<FileSpreadsheet className="h-4 w-4" />}
          >
            Download {FORMATS.find((f) => f.value === format)?.label}
          </Button>
        </div>
      )}

      {/* CVs */}
      {can.cvs && (
        <div className="space-y-3 border-t border-[var(--border)] pt-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
              <Archive className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" /> CV bundle
              (ZIP)
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              The CVs of the same candidates (only those who have the CV asked for), named by
              candidate, with a sheet of the details chosen above. Up to{' '}
              {limits.cvs.toLocaleString('en-IN')} CVs, {limits.watermarkedCvs} when watermarked,
              and {limits.bundleMb} MB in one bundle.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Select
              label="Which CV"
              options={CV_KINDS}
              value={cvKind}
              onChange={(v) => setCvKind(v as CvKind)}
              clearable={false}
              className="w-full"
            />
            <Select
              label="With it"
              options={SHEETS}
              value={sheet}
              onChange={(v) => setSheet(v as 'xlsx' | 'csv' | 'none')}
              clearable={false}
              className="w-full"
            />
            <Input
              label="How many CVs"
              type="number"
              min={1}
              max={cvCap}
              value={ticked ? String(Math.min(selectedIds.length, cvCap)) : cvLimit}
              onChange={(e) => setCvLimit(e.target.value)}
              disabled={ticked}
              helperText={`Up to ${cvCap} in one bundle`}
            />
            <div className="flex items-end pb-1">
              <Checkbox
                checked={watermark}
                onChange={(e) => setWatermark(e.target.checked)}
                label="Add the Hire Adda watermark"
                description="Slower: each CV is stamped (Word files become PDFs)"
              />
            </div>
          </div>
          {ticked && selectedIds.length > cvCap && (
            <p className="text-xs text-[var(--warning-dark,#92400e)]">
              Only the first {cvCap} ticked candidates fit in one bundle.
            </p>
          )}
          <div className="flex justify-end">
            <Button
              variant="secondary"
              onClick={() => void exportCvs()}
              isLoading={bundling}
              disabled={
                bundling ||
                (sheet !== 'none' && !fields.length) ||
                (!ticked && total === 0) ||
                (ticked && tooManyTicked)
              }
              leftIcon={watermark ? <Stamp className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            >
              Download CVs
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
