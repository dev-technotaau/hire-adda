'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Download, FileSpreadsheet, FileText, ListFilter } from 'lucide-react';
import Button from '@/components/ui/Button';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import Tabs from '@/components/ui/Tabs';
import { showToast } from '@/components/ui/Toast';
import { useUrlDate, useUrlParam } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/api';
import { saveFile } from '@/lib/save-file';
import { analyticsPageService } from '@/services/analytics-page.service';
import type {
  AnalyticsAsk,
  AnalyticsAudience,
  AnalyticsCompare,
  AnalyticsGroup,
  AnalyticsRange,
} from '@/types/analytics-page';
import { BlockCard, inRows } from './Blocks';
import PeriodBar from './PeriodBar';
import type { Going } from './pieces';
import { COMPARE_KEYS, DEFAULT_RANGE, GROUP_KEYS, RANGE_KEYS } from './words';

const anywhere = (href: string) => href;

/**
 * The Analytics page of candidates, employers and staff (24 Dec 2026): tabs,
 * a period with something to compare it with, and the blocks the server
 * answers with. The three old pages had 4,900 lines between them, ignored
 * their own dates and each knew a corner of what the person can do here.
 *
 * The tab and the period live in the address, so a reload, Back or a link to
 * a colleague opens the same page.
 */
export default function AnalyticsPage({
  audience,
  title,
  description,
  open = anywhere,
  canDownload = true,
  builder,
}: {
  audience: AnalyticsAudience;
  title: string;
  description: string;
  /** An address this person can open, else undefined (staff: by their menu) */
  open?: (href: string) => string | undefined;
  canDownload?: boolean;
  /** Where lists of one's own choosing are made (staff) */
  builder?: string;
}) {
  const [tab, setTab] = useUrlParam('tab', '');
  const [range, setRange] = useUrlParam<AnalyticsRange>('range', DEFAULT_RANGE, RANGE_KEYS);
  const [from, setFrom] = useUrlDate('from');
  const [to, setTo] = useUrlDate('to');
  const [compare, setCompare] = useUrlParam<AnalyticsCompare>('compare', 'previous', COMPARE_KEYS);
  const [by, setBy] = useUrlParam<'' | AnalyticsGroup>('by', '', GROUP_KEYS);
  const top = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Dates in the address are own dates, whatever else it says
  const shown: AnalyticsRange = from || to ? 'custom' : range;
  const ask: AnalyticsAsk = useMemo(
    () => ({
      tab: tab || undefined,
      ...(shown === 'custom'
        ? { range: 'custom', from: from || undefined, to: to || undefined }
        : { range: shown }),
      compare,
      by: by || undefined,
    }),
    [tab, shown, from, to, compare, by],
  );

  const { data, isPending, isError, error, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ['analytics-page', audience, ask],
    queryFn: () => analyticsPageService.tab(audience, ask),
    // The page as it was stays, dimmed, while the next one is worked out
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const toTab = useCallback(
    (key: string) => {
      setTab(key);
      top.current?.scrollIntoView({ block: 'start' });
    },
    [setTab],
  );
  const go: Going = useMemo(() => ({ toTab, open }), [toTab, open]);

  const pickRange = (next: AnalyticsRange) => {
    if (next === 'custom') {
      // Begin from the days on show
      setFrom(data?.period.firstDay ?? '');
      setTo(data?.period.lastDay ?? '');
    } else {
      setFrom('');
      setTo('');
    }
    setRange(next);
  };

  const [saving, setSaving] = useState(false);
  const download = async (load: () => Promise<{ blob: Blob; name: string }>) => {
    setSaving(true);
    try {
      const { blob, name } = await load();
      saveFile(blob, name);
    } catch (err) {
      showToast.error(errorMessage(err, 'The file couldn’t be made. Try again in a moment.'));
    } finally {
      setSaving(false);
    }
  };
  const activeTab = data ? (data.tabs.some((t) => t.key === tab) ? tab : data.tab) : tab;
  const files: DropdownItem[] = [
    {
      label: 'This tab (CSV)',
      icon: FileText,
      onClick: () =>
        void download(() => analyticsPageService.file(audience, { ...ask, tab: activeTab }, 'csv')),
    },
    {
      label: 'Every tab (Excel)',
      icon: FileSpreadsheet,
      onClick: () => void download(() => analyticsPageService.file(audience, ask, 'xlsx')),
    },
    ...(builder
      ? [
          {
            label: 'Choose your own list',
            icon: ListFilter,
            separator: true,
            onClick: () => router.push(builder),
          },
        ]
      : []),
  ];

  return (
    <div ref={top} className="scroll-mt-20 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-[var(--text)]">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">{description}</p>
        </div>
        {canDownload && data && (
          <Dropdown
            align="right"
            trigger={
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                isLoading={saving}
              >
                Download
              </Button>
            }
            items={files}
          />
        )}
      </div>

      <PeriodBar
        asked={{ range: shown, from, to, compare, by }}
        period={data?.period}
        onRange={pickRange}
        onDates={(dates) => {
          if (dates.from !== undefined) setFrom(dates.from);
          if (dates.to !== undefined) setTo(dates.to);
        }}
        onCompare={setCompare}
        onGroup={setBy}
      />

      {data && (
        <Tabs tabs={data.tabs} activeTab={activeTab} onChange={setTab} ariaLabel="Reports" />
      )}

      {isPending ? (
        <Loading />
      ) : isError || !data ? (
        <EmptyState
          icon={AlertTriangle}
          title="Couldn’t load the numbers"
          description={errorMessage(error, 'Try again in a moment.')}
          action={
            <Button onClick={() => void refetch()} isLoading={isFetching}>
              Try again
            </Button>
          }
        />
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className={cn(
            'grid gap-5 transition-opacity lg:grid-cols-2',
            isPlaceholderData && 'pointer-events-none opacity-50',
          )}
        >
          {inRows(data.blocks).map(({ block, wide }) => (
            <BlockCard
              // Another tab's block of the same key is another block
              key={`${data.tab}:${block.key}:${block.kind}`}
              block={block}
              wide={wide}
              period={data.period}
              go={go}
              onRetry={() => void refetch()}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}
