'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Building2, CalendarClock, FileSearch, Route, UserRound } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import {
  resumeWatermarkService,
  type CvTrace,
} from '@/services/super-admin-resume-watermark.service';
import type { ApiError } from '@/types/api';

const CHANNEL: Record<string, string> = {
  dashboard: 'Downloaded from the employer dashboard',
  bulk: 'In a bulk resume export (ZIP)',
  api: 'Through the company’s API key',
  link: 'From a CV link in a webhook message',
};

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/**
 * Trace a CV (26 Nov 2026): every CV an employer downloads carries
 * "Downloaded via Hire Adda by <company> · <date> · Ref HA-XXXX-XXXX" at the
 * foot of its pages (backend services/cv-trace.service). The reference
 * names the download: the company, the person, when, how, and whose CV.
 */
export default function TraceTab() {
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CvTrace | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trace = async (e: FormEvent) => {
    e.preventDefault();
    if (!reference.trim()) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await resumeWatermarkService.traceCv(reference.trim());
      setResult(res.data ?? null);
    } catch (err) {
      setError((err as ApiError).message || 'That reference couldn’t be traced.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
          <FileSearch className="h-5 w-5 flex-none text-[var(--text-muted)]" aria-hidden="true" />
          Trace a CV
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
          Every CV an employer takes out of Hire Adda carries a line at the foot of its pages:
          “Downloaded via Hire Adda by &lt;company&gt; · &lt;date&gt; · Ref HA-XXXX-XXXX”. Type the
          reference from a CV found elsewhere to see which download it came from.
        </p>
        <form onSubmit={trace} className="mt-4 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-56 sm:max-w-xs">
            <Input
              label="Reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="HA-7F3K-2Q9M"
              autoComplete="off"
              spellCheck={false}
              maxLength={20}
            />
          </div>
          <Button type="submit" isLoading={busy} disabled={!reference.trim()}>
            Trace
          </Button>
        </form>
        {error && (
          <p className="mt-3 text-sm text-[var(--error)]" role="alert">
            {error}
          </p>
        )}
      </div>

      {result && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
          <p className="font-mono text-sm font-semibold text-[var(--text)]">{result.reference}</p>
          <dl className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 gap-3">
              <Building2
                className="mt-0.5 h-5 w-5 flex-none text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--text-muted)]">Company</dt>
                <dd className="text-sm break-words text-[var(--text)]">
                  {result.company ? (
                    result.company.slug ? (
                      <Link
                        href={`/companies/${result.company.slug}`}
                        className="text-primary hover:underline"
                      >
                        {result.company.name}
                      </Link>
                    ) : (
                      result.company.name
                    )
                  ) : (
                    'No longer on Hire Adda'
                  )}
                </dd>
              </div>
            </div>
            <div className="flex min-w-0 gap-3">
              <UserRound
                className="mt-0.5 h-5 w-5 flex-none text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--text-muted)]">Downloaded by</dt>
                <dd className="text-sm break-words text-[var(--text)]">
                  {result.downloadedBy
                    ? `${result.downloadedBy.name ?? 'Unnamed'} (${result.downloadedBy.email})`
                    : 'An account no longer on Hire Adda'}
                </dd>
              </div>
            </div>
            <div className="flex min-w-0 gap-3">
              <CalendarClock
                className="mt-0.5 h-5 w-5 flex-none text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--text-muted)]">When</dt>
                <dd className="text-sm text-[var(--text)]">{when(result.at)}</dd>
              </div>
            </div>
            <div className="flex min-w-0 gap-3">
              <Route
                className="mt-0.5 h-5 w-5 flex-none text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--text-muted)]">How</dt>
                <dd className="text-sm text-[var(--text)]">
                  {CHANNEL[result.channel] ?? result.channel}
                  {!result.stamped && (
                    <span className="block text-xs text-[var(--text-muted)]">
                      This file couldn’t take the footer (an old .doc or a protected PDF).
                    </span>
                  )}
                </dd>
              </div>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs font-medium text-[var(--text-muted)]">Whose CV</dt>
              <dd className="text-sm break-words text-[var(--text)]">
                {result.candidate.name ?? 'Unnamed candidate'}
                {result.application?.jobTitle && (
                  <span className="text-[var(--text-secondary)]">
                    {' '}
                    · sent with their application to “{result.application.jobTitle}”
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
