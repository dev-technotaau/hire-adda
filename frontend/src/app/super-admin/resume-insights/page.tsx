'use client';

/**
 * Resume insights (9 Nov 2026): what candidates do with the resume builder
 * (template previews, resumes generated, which template, refusals and
 * failures) and the AI resume parser (parses, outcomes, confidence, time,
 * why they failed), with who did what.
 *
 * Permission `resume_insights.view` (`.export` for the downloads); super
 * admins always. Backend: backend/src/services/resume-insights.service.ts.
 * The lists are staff reads in the audit trail; downloads have an audit entry
 * of their own.
 */

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileBarChart, Loader2 } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import Overview from '@/components/super-admin/resume-insights/Overview';
import {
  ActivityList,
  CandidatesList,
  ParsesList,
} from '@/components/super-admin/resume-insights/Lists';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { resumeInsightsService } from '@/services/resume-insights.service';
import type { ExportKind, InsightsRangeQuery } from '@/types/resume-insights';
import type { ApiError } from '@/types/api';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'candidates', label: 'Who used which' },
  { key: 'activity', label: 'Builder activity' },
  { key: 'parsing', label: 'AI parsing' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const PERIODS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '365', label: 'Last 12 months' },
  { value: 'custom', label: 'Choose dates' },
];

const EXPORTS: Array<{ value: string; label: string }> = [
  { value: 'candidates:xlsx', label: 'Who used which (Excel)' },
  { value: 'candidates:csv', label: 'Who used which (CSV)' },
  { value: 'events:xlsx', label: 'Builder activity (Excel)' },
  { value: 'events:csv', label: 'Builder activity (CSV)' },
  { value: 'parses:xlsx', label: 'AI parses (Excel)' },
  { value: 'parses:csv', label: 'AI parses (CSV)' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last so many days, up to now (to the minute). */
function lastDays(days: string): InsightsRangeQuery {
  const to = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  return {
    from: new Date(to.getTime() - Number(days) * DAY_MS).toISOString(),
    to: to.toISOString(),
  };
}

export default function ResumeInsightsPage() {
  const { can } = usePermissions();
  const canExport = can(PERM.RESUME_INSIGHTS_EXPORT);
  const [tab, setTab] = useUrlParam<TabKey>(
    'tab',
    'overview',
    TABS.map((t) => t.key),
  );
  const [period, setPeriod] = useState('30');
  // The period as instants, set when it is chosen (in the viewer's time zone)
  const [presetRange, setPresetRange] = useState<InsightsRangeQuery>(() => lastDays('30'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [exportChoice, setExportChoice] = useState('');
  const [exporting, setExporting] = useState(false);

  const range: InsightsRangeQuery =
    period === 'custom'
      ? {
          from: customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : undefined,
          to: customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : undefined,
        }
      : presetRange;

  const choosePeriod = (value: string) => {
    setPeriod(value);
    if (value !== 'custom') setPresetRange(lastDays(value));
  };

  // The overview's numbers; its template list also names the activity filter's choices
  const summary = useQuery({
    queryKey: ['resume-insights', 'summary', range],
    queryFn: () => resumeInsightsService.summary(range),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const templateOptions =
    summary.data?.builder.byTemplate.map((t) => ({ value: t.templateId, label: t.name })) ?? [];

  const runExport = async (choice: string) => {
    const [kind, format] = choice.split(':') as [ExportKind, 'csv' | 'xlsx'];
    setExporting(true);
    try {
      await resumeInsightsService.exportFile(kind, format, range);
      showToast.success('Downloaded.');
    } catch (err) {
      const e = err as Partial<ApiError> | undefined;
      showToast.error(
        e?.statusCode === 429
          ? 'Too many downloads in an hour. Please wait a little.'
          : e?.statusCode === 403
            ? 'You don’t have permission to download this.'
            : 'The download failed. Please try again.',
      );
    } finally {
      setExporting(false);
      setExportChoice('');
    }
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.RESUME_INSIGHTS_VIEW}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
              <FileBarChart className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
              Resume insights
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
              How candidates use the resume builder (template previews, resumes generated and which
              template) and the AI resume parser, with who did what.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              options={PERIODS}
              value={period}
              onChange={choosePeriod}
              clearable={false}
              className="w-44"
            />
            {period === 'custom' && (
              <>
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="From"
                />
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="Until"
                />
              </>
            )}
            {canExport && (
              <div className="flex items-center gap-2">
                <Select
                  options={EXPORTS}
                  value={exportChoice}
                  onChange={setExportChoice}
                  placeholder="Download…"
                  className="w-full sm:w-56"
                />
                <Button
                  variant="secondary"
                  onClick={() => exportChoice && void runExport(exportChoice)}
                  disabled={!exportChoice || exporting}
                  isLoading={exporting}
                  leftIcon={<Download className="h-4 w-4" />}
                >
                  Download
                </Button>
              </div>
            )}
          </div>
        </div>

        <Tabs tabs={[...TABS]} activeTab={tab} onChange={(k) => setTab(k as TabKey)} />

        {tab === 'overview' &&
          (summary.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin" /> Counting…
            </div>
          ) : summary.isError || !summary.data ? (
            <div className="rounded-xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--error)]">
              The insights couldn’t be loaded. Refresh the page to try again.
            </div>
          ) : (
            <Overview data={summary.data} />
          ))}
        {tab === 'candidates' && <CandidatesList range={range} />}
        {tab === 'activity' && <ActivityList range={range} templates={templateOptions} />}
        {tab === 'parsing' && <ParsesList range={range} />}
      </div>
    </DashboardLayout>
  );
}
