'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import DatePicker from '@/components/ui/DatePicker';
import Select from '@/components/ui/Select';
import TimePicker from '@/components/ui/TimePicker';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { CrawlRequest } from '@/types/external-jobs';
import {
  ErrorBox,
  Field,
  Loading,
  Notice,
  Section,
  T,
  T_DATA_TABLE,
  XJ,
  XjPage,
  fmtBytes,
  fmtDuration,
  fmtNum,
  inputCls,
} from '@/components/super-admin/external-jobs/ui';
import { CRAWL_PURPOSE_LABEL } from '@/components/super-admin/external-jobs/labels';

/**
 * Crawler Log: every request HireAddaBot made to a site, when, and what came
 * back (docs/external-jobs-porting/PLAN.md §5.5). A host that passes on a
 * complaint gives a time, usually in UTC, and expects an answer within a day.
 */

type Zone = 'UTC' | 'IST';
const OFFSET: Record<Zone, string> = { UTC: 'Z', IST: '+05:30' };
const ZONE_NAME: Record<Zone, string> = { UTC: 'UTC', IST: 'Asia/Kolkata' };

interface Asked {
  site: string;
  from: string;
  to: string;
}

/** "2026-12-27" in the zone chosen */
const dayIn = (zone: Zone, at: Date) =>
  at.toLocaleDateString('en-CA', { timeZone: ZONE_NAME[zone] });

export default function CrawlerLogPage() {
  const [zone, setZone] = useState<Zone>('UTC');
  const [site, setSite] = useState('');
  const [fromDay, setFromDay] = useState(() => dayIn('UTC', new Date()));
  const [fromTime, setFromTime] = useState('00:00');
  const [toDay, setToDay] = useState(() => dayIn('UTC', new Date()));
  const [toTime, setToTime] = useState('23:59');
  const [asked, setAsked] = useState<Asked | null>(null);

  const { data, isFetching, error } = useQuery({
    queryKey: [XJ, 'crawl-requests', asked],
    queryFn: () => xjService.crawlRequests({ ...asked!, limit: 1_000 }),
    enabled: asked !== null,
  });

  const moment = (day: string, time: string, seconds: string) =>
    new Date(`${day}T${time || '00:00'}:${seconds}${OFFSET[zone]}`);
  const from = moment(fromDay, fromTime, '00');
  const to = moment(toDay, toTime, '59');
  const problem =
    Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())
      ? 'Choose both days.'
      : from > to
        ? 'The start is after the end.'
        : to.getTime() - from.getTime() > 7 * 86_400_000
          ? 'Search at most 7 days at a time.'
          : null;

  function find(e: FormEvent) {
    e.preventDefault();
    if (problem) return;
    setAsked({ site: site.trim(), from: from.toISOString(), to: to.toISOString() });
  }

  const when = (at: string) =>
    new Date(at).toLocaleString('en-IN', {
      timeZone: ZONE_NAME[zone],
      dateStyle: 'medium',
      timeStyle: 'medium',
      hour12: false,
    });

  const columns: Array<DataTableColumn<CrawlRequest>> = [
    {
      id: 'at',
      header: `Time (${zone})`,
      type: 'date',
      value: (r) => r.at,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => when(r.at),
    },
    {
      id: 'status',
      header: 'Answer',
      type: 'enum',
      filter: true,
      value: (r) => (r.status ? String(r.status) : (r.error ?? 'No answer')),
      headerClassName: T.th,
      cellClassName: T.td,
      cell: (r) => (r.status ? r.status : (r.error ?? 'No answer')),
    },
    {
      id: 'url',
      header: 'Address asked',
      value: (r) => `${r.method} ${r.url}`,
      headerClassName: T.th,
      cellClassName: `${T.td} min-w-64 font-mono text-xs break-all`,
      cell: (r) => (r.method === 'GET' ? r.url : `${r.method} ${r.url}`),
    },
    {
      id: 'for',
      header: 'For',
      type: 'enum',
      filter: true,
      value: (r) => CRAWL_PURPOSE_LABEL[r.for] ?? r.for,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => (
        <>
          {r.run ? (
            <Link href={ROUTES.SUPER_ADMIN.XJ_RUN(r.run)} className={T.link}>
              {CRAWL_PURPOSE_LABEL[r.for] ?? r.for}
            </Link>
          ) : (
            (CRAWL_PURPOSE_LABEL[r.for] ?? r.for)
          )}
          {r.source && <span className="text-xs text-[var(--text-muted)]"> · {r.source}</span>}
        </>
      ),
    },
    {
      id: 'bytes',
      header: 'Size',
      type: 'number',
      value: (r) => r.bytes,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => fmtBytes(r.bytes),
    },
    {
      id: 'ms',
      header: 'Took',
      type: 'number',
      value: (r) => r.ms,
      headerClassName: T.th,
      cellClassName: `${T.td} whitespace-nowrap`,
      cell: (r) => fmtDuration(r.ms),
    },
  ];

  return (
    <XjPage
      title="Crawler Log"
      description="Every request HireAddaBot made to another site: when, for which page, and what came back. Use it to answer a complaint. Credentials in an address are hidden."
      permission={PERM.EXTERNAL_JOBS_RUNS_VIEW}
    >
      <Section title="Find requests">
        <form onSubmit={find} className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field
            label="Site"
            hint="Its www and careers addresses are included. Empty: every site."
            className="col-span-2 md:col-span-3"
          >
            <input
              className={cn(inputCls, 'h-10')}
              value={site}
              onChange={(e) => setSite(e.target.value)}
              placeholder="acme.in"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field label="Times are in" className="col-span-2 md:col-span-1">
            <Select
              value={zone}
              onChange={(v) => setZone(v as Zone)}
              options={[
                { value: 'UTC', label: 'UTC' },
                { value: 'IST', label: 'IST' },
              ]}
              clearable={false}
            />
          </Field>
          <Field label="From" as="div">
            <DatePicker value={fromDay} onChange={setFromDay} ariaLabel="From, day" />
          </Field>
          <Field label="At" as="div">
            <TimePicker
              value={fromTime}
              onChange={setFromTime}
              minuteStep={1}
              ariaLabel="From, time"
            />
          </Field>
          <Field label="To" as="div">
            <DatePicker value={toDay} onChange={setToDay} className="h-10" ariaLabel="To, day" />
          </Field>
          <Field label="At" as="div">
            <TimePicker value={toTime} onChange={setToTime} minuteStep={1} ariaLabel="To, time" />
          </Field>
          <div className="col-span-full flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              size="sm"
              leftIcon={<Search className="h-4 w-4" />}
              isLoading={isFetching}
              disabled={problem !== null}
            >
              Find
            </Button>
            <span className="text-xs text-[var(--text-secondary)]">
              {problem ??
                `Kept for ${data?.keptDays ?? 180} days. The last five minutes may not be stored yet.`}
            </span>
          </div>
        </form>
      </Section>

      {isFetching && !data && <Loading label="Reading the log…" />}
      {error && <ErrorBox error={error} />}
      {data && asked && (
        <Section
          title={`${fmtNum(data.total)} request${data.total === 1 ? '' : 's'}${asked.site ? ` to ${asked.site}` : ''}`}
          description={
            Object.entries(data.byStatus)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 12)
              .map(([status, n]) => `${status}: ${fmtNum(n)}`)
              .join(' · ') || undefined
          }
          bodyClassName="p-3"
        >
          {data.more && (
            <div className="mb-3">
              <Notice>
                The first {fmtNum(data.lines.length)} are listed. Shorten the time to see the rest.
              </Notice>
            </div>
          )}
          <DataTable
            id="xj-crawl-requests"
            data={data.lines}
            rowKey={(r) => `${r.at} ${r.url}`}
            exportCsv="crawler-log"
            searchPlaceholder="Search addresses…"
            pageSize={50}
            emptyText="Nothing was asked of this site in that time."
            columns={columns}
            {...T_DATA_TABLE}
          />
        </Section>
      )}
    </XjPage>
  );
}
