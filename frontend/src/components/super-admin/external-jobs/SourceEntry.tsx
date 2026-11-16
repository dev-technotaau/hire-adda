'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FileUp, Plus, Send, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import Select from '@/components/ui/Select';
import { ROUTES } from '@/constants/routes';
import { JOB_TYPE_LABELS } from '@/constants/enums';
import { JOBS_FILE_ACCEPT } from '@/lib/upload-accept';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { InboundJob, InboundResult, SourceDetail } from '@/types/external-jobs';
import { Field, Notice, fmtDateTime, inputCls, textareaCls, useAct } from './ui';
import DatePicker from '@/components/ui/DatePicker';

const R = ROUTES.SUPER_ADMIN;
/** As the server takes it (routes/super-admin-external-jobs.routes.ts importUpload) */
const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

/** Upload a file for a FILE_IMPORT source: stored, then read by its column map (free-routes §6.3). */
export function ImportTab({ detail, canRun }: { detail: SourceDetail; canRun: boolean }) {
  const { act, busy } = useAct();
  const [file, setFile] = useState<File | null>(null);
  const [dryRun, setDryRun] = useState(detail.source.status !== 'ACTIVE');
  const [runAfter, setRunAfter] = useState(true);
  const config = detail.source.config as {
    fileName?: string;
    uploadedAt?: string;
    origin?: string;
    url?: string;
  };

  async function upload() {
    if (!file) return;
    const res = await act(
      'upload',
      () => xjService.importFile(detail.source.id, file, { run: runAfter, dryRun }),
      {
        success: (r) =>
          r.runIds.length ? `Uploaded; ${dryRun ? 'dry run' : 'run'} queued` : 'Uploaded',
      },
    );
    if (res) setFile(null);
  }

  return (
    <div className="space-y-4">
      {config.origin === 'url' ? (
        <Notice tone="info">
          This source reads its file from <span className="font-mono">{config.url}</span> on each
          run. Upload a file to switch it to uploads.
        </Notice>
      ) : config.fileName ? (
        <Notice tone="info">
          Current file: <strong>{config.fileName}</strong>, uploaded{' '}
          {fmtDateTime(config.uploadedAt ?? null)}.
        </Notice>
      ) : (
        <Notice tone="warning">No file uploaded yet.</Notice>
      )}
      {canRun ? (
        <div className="space-y-3 rounded-lg border border-[var(--border)] p-4">
          <Field as="div" label="File" hint="Columns are read with the source's column map.">
            <FileUpload
              accept={JOBS_FILE_ACCEPT}
              maxSize={IMPORT_MAX_BYTES}
              hint="CSV, XLSX or JSON"
              disabled={busy === 'upload'}
              onDrop={(files) => {
                if (files[0]) setFile(files[0]);
              }}
              files={file ? [file] : []}
              onRemove={() => setFile(null)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={runAfter}
              onChange={(e) => setRunAfter(e.target.checked)}
              className="accent-primary h-4 w-4"
            />
            Read it now
          </label>
          {runAfter && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="accent-primary h-4 w-4"
              />
              As a dry run (nothing is published)
            </label>
          )}
          <Button
            size="sm"
            leftIcon={<FileUp className="h-4 w-4" />}
            disabled={!file}
            isLoading={busy === 'upload'}
            onClick={upload}
          >
            Upload
          </Button>
        </div>
      ) : (
        <p className="text-sm text-[var(--text-muted)]">
          You need the run permission to upload files.
        </p>
      )}
    </div>
  );
}

interface DraftJob {
  id: string;
  title: string;
  companyName: string;
  companyWebsite: string;
  description: string;
  isHtml: boolean;
  cities: string;
  remote: boolean;
  employmentType: string;
  department: string;
  category: string;
  experience: string;
  salaryMin: string;
  salaryMax: string;
  salaryPeriod: string;
  skills: string;
  postedAt: string;
  expiresAt: string;
  applyUrl: string;
  url: string;
  openings: string;
}

const EMPTY: DraftJob = {
  id: '',
  title: '',
  companyName: '',
  companyWebsite: '',
  description: '',
  isHtml: false,
  cities: '',
  remote: false,
  employmentType: '',
  department: '',
  category: '',
  experience: '',
  salaryMin: '',
  salaryMax: '',
  salaryPeriod: 'year',
  skills: '',
  postedAt: '',
  expiresAt: '',
  applyUrl: '',
  url: '',
  openings: '',
};

function toInbound(d: DraftJob): InboundJob {
  const n = (v: string) => (v.trim() === '' ? undefined : Number(v));
  const list = (v: string) =>
    v
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  return {
    id: d.id.trim(),
    title: d.title.trim(),
    company: {
      name: d.companyName.trim(),
      ...(d.companyWebsite.trim() ? { website: d.companyWebsite.trim() } : {}),
    },
    description: d.description,
    descriptionIsHtml: d.isHtml,
    locations: list(d.cities).map((city) => ({ city, country: 'IN' })),
    remote: d.remote || undefined,
    employmentType: d.employmentType || undefined,
    department: d.department.trim() || undefined,
    category: d.category.trim() || undefined,
    experience: d.experience.trim() || undefined,
    salary:
      n(d.salaryMin) !== undefined || n(d.salaryMax) !== undefined
        ? { min: n(d.salaryMin), max: n(d.salaryMax), currency: 'INR', period: d.salaryPeriod }
        : undefined,
    skills: list(d.skills).length ? list(d.skills) : undefined,
    postedAt: d.postedAt || undefined,
    expiresAt: d.expiresAt || undefined,
    applyUrl: d.applyUrl.trim(),
    url: d.url.trim() || undefined,
    openings: n(d.openings),
  };
}

/**
 * Jobs a super-admin types in for a MANUAL source: the same pipeline as a
 * push (moderation, dedupe, the publish mode), one batch of up to 200.
 */
export function ManualTab({ detail, canRun }: { detail: SourceDetail; canRun: boolean }) {
  const { act, busy } = useAct();
  const [jobs, setJobs] = useState<DraftJob[]>([{ ...EMPTY }]);
  const [closeIds, setCloseIds] = useState('');
  const [result, setResult] = useState<InboundResult | null>(null);

  if (detail.source.category === 'GOVERNMENT') {
    return (
      <Notice tone="info">
        Government notices are entered with the facts-only form on the{' '}
        <Link href={R.XJ_GOVERNMENT} className="font-medium underline">
          Government notices
        </Link>{' '}
        page, and published by a second person.
      </Notice>
    );
  }
  if (!canRun)
    return (
      <p className="text-sm text-[var(--text-muted)]">You need the run permission to enter jobs.</p>
    );

  const set = (i: number, patch: Partial<DraftJob>) =>
    setJobs((list) => list.map((j, k) => (k === i ? { ...j, ...patch } : j)));
  const complete = (j: DraftJob) =>
    j.id.trim() &&
    j.title.trim().length >= 2 &&
    j.companyName.trim() &&
    j.description.trim() &&
    /^https?:\/\//.test(j.applyUrl.trim());
  const filled = jobs.filter((j) => j.id || j.title || j.description);
  const close = closeIds
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ready =
    (filled.length > 0 && filled.every(complete)) || (filled.length === 0 && close.length > 0);

  async function submit() {
    const res = await act(
      'submit',
      () => xjService.manualJobs(detail.source.id, { jobs: filled.map(toInbound), close }),
      {
        success: (r) =>
          `${r.accepted} accepted${r.rejected.length ? `, ${r.rejected.length} rejected` : ''}${r.closed ? `, ${r.closed} closed` : ''}`,
      },
    );
    if (res) {
      setResult(res);
      if (res.rejected.length === 0) {
        setJobs([{ ...EMPTY }]);
        setCloseIds('');
      }
    }
  }

  return (
    <div className="space-y-4">
      {jobs.map((j, i) => (
        <div key={i} className="space-y-3 rounded-lg border border-[var(--border)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Job {i + 1}</h3>
            {jobs.length > 1 && (
              <button
                type="button"
                className="text-[var(--text-muted)] hover:text-red-600"
                aria-label="Remove this job"
                onClick={() => setJobs((list) => list.filter((_, k) => k !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Field label="Id (yours; the same id updates it)">
              <input
                className={`${inputCls} font-mono`}
                value={j.id}
                onChange={(e) => set(i, { id: e.target.value })}
              />
            </Field>
            <Field label="Title" className="lg:col-span-2">
              <input
                className={inputCls}
                value={j.title}
                onChange={(e) => set(i, { title: e.target.value })}
              />
            </Field>
            <Field label="Job type">
              <Select
                size="sm"
                value={j.employmentType}
                onChange={(v) => set(i, { employmentType: v })}
                options={[
                  { value: '', label: 'Not given' },
                  ...Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label })),
                ]}
              />
            </Field>
            <Field label="Company">
              <input
                className={inputCls}
                value={j.companyName}
                onChange={(e) => set(i, { companyName: e.target.value })}
              />
            </Field>
            <Field label="Company website">
              <input
                className={inputCls}
                value={j.companyWebsite}
                onChange={(e) => set(i, { companyWebsite: e.target.value })}
              />
            </Field>
            <Field label="Cities (comma-separated)">
              <input
                className={inputCls}
                value={j.cities}
                onChange={(e) => set(i, { cities: e.target.value })}
              />
            </Field>
            <Field label="Remote">
              <Select
                size="sm"
                value={j.remote ? 'yes' : 'no'}
                onChange={(v) => set(i, { remote: v === 'yes' })}
                options={[
                  { value: 'no', label: 'No' },
                  { value: 'yes', label: 'Yes' },
                ]}
              />
            </Field>
            <Field label="Description" className="md:col-span-2 lg:col-span-4">
              <textarea
                rows={6}
                className={textareaCls}
                value={j.description}
                onChange={(e) => set(i, { description: e.target.value })}
              />
              <label className="mt-1 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={j.isHtml}
                  onChange={(e) => set(i, { isHtml: e.target.checked })}
                  className="accent-primary h-3.5 w-3.5"
                />
                The description is HTML
              </label>
            </Field>
            <Field label="Apply URL">
              <input
                className={inputCls}
                value={j.applyUrl}
                onChange={(e) => set(i, { applyUrl: e.target.value })}
              />
            </Field>
            <Field label="Posting URL (optional)">
              <input
                className={inputCls}
                value={j.url}
                onChange={(e) => set(i, { url: e.target.value })}
              />
            </Field>
            <Field label="Posted on">
              <DatePicker
                value={j.postedAt}
                onChange={(v) => set(i, { postedAt: v })}
                clearable
                ariaLabel="Posted on"
                inputSize="sm"
                className="h-9"
              />
            </Field>
            <Field label="Last date to apply">
              <DatePicker
                value={j.expiresAt}
                onChange={(v) => set(i, { expiresAt: v })}
                clearable
                ariaLabel="Last date to apply"
                inputSize="sm"
                className="h-9"
              />
            </Field>
            <Field label="Salary from (INR)">
              <input
                type="number"
                min={0}
                className={inputCls}
                value={j.salaryMin}
                onChange={(e) => set(i, { salaryMin: e.target.value })}
              />
            </Field>
            <Field label="Salary up to (INR)">
              <input
                type="number"
                min={0}
                className={inputCls}
                value={j.salaryMax}
                onChange={(e) => set(i, { salaryMax: e.target.value })}
              />
            </Field>
            <Field label="Salary per">
              <Select
                size="sm"
                value={j.salaryPeriod}
                onChange={(v) => set(i, { salaryPeriod: v })}
                options={[
                  { value: 'year', label: 'Year' },
                  { value: 'month', label: 'Month' },
                  { value: 'day', label: 'Day' },
                  { value: 'hour', label: 'Hour' },
                ]}
              />
            </Field>
            <Field label="Openings">
              <input
                type="number"
                min={1}
                className={inputCls}
                value={j.openings}
                onChange={(e) => set(i, { openings: e.target.value })}
              />
            </Field>
            <Field label="Experience" hint="e.g. 2-5 years">
              <input
                className={inputCls}
                value={j.experience}
                onChange={(e) => set(i, { experience: e.target.value })}
              />
            </Field>
            <Field label="Department">
              <input
                className={inputCls}
                value={j.department}
                onChange={(e) => set(i, { department: e.target.value })}
              />
            </Field>
            <Field label="Category">
              <input
                className={inputCls}
                value={j.category}
                onChange={(e) => set(i, { category: e.target.value })}
              />
            </Field>
            <Field label="Skills (comma-separated)">
              <input
                className={inputCls}
                value={j.skills}
                onChange={(e) => set(i, { skills: e.target.value })}
              />
            </Field>
          </div>
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        leftIcon={<Plus className="h-4 w-4" />}
        disabled={jobs.length >= 200}
        onClick={() => setJobs((list) => [...list, { ...EMPTY }])}
      >
        Another job
      </Button>
      <Field
        label="Close these ids (optional)"
        hint="Comma- or line-separated ids of jobs this source sent before."
      >
        <textarea
          rows={2}
          className={textareaCls}
          value={closeIds}
          onChange={(e) => setCloseIds(e.target.value)}
        />
      </Field>
      <div className="flex justify-end">
        <Button
          leftIcon={<Send className="h-4 w-4" />}
          disabled={!ready}
          isLoading={busy === 'submit'}
          onClick={submit}
        >
          Send to the warehouse
        </Button>
      </div>
      {result && (
        <Notice tone={result.rejected.length ? 'warning' : 'success'}>
          <p>
            {result.accepted} accepted, {result.rejected.length} rejected, {result.closed} closed.{' '}
            <Link href={R.XJ_RUN(result.runId)} className="font-medium underline">
              Open the run
            </Link>
          </p>
          {result.rejected.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs">
              {result.rejected.map((r, k) => (
                <li key={k}>
                  <span className="font-mono">{r.externalId || '—'}</span>: {r.code} — {r.message}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}
    </div>
  );
}
