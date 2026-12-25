/** The Analytics page itself: its tab and dates in the address, the downloads, and where staff may be led. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AnalyticsAsk, AnalyticsTab } from '@/types/analytics-page';

let mockAddress = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/employer/analytics',
  useSearchParams: () => new URLSearchParams(mockAddress),
  useParams: () => ({}),
}));
// The menu's smooth scrolling is a module Jest can't load
jest.mock('@/hooks/use-box-smooth-scroll', () => ({ useBoxSmoothScroll: () => undefined }));
const mockTab = jest.fn();
const mockFile = jest.fn();
jest.mock('@/services/analytics-page.service', () => ({
  analyticsPageService: {
    tab: (...a: unknown[]) => mockTab(...a),
    file: (...a: unknown[]) => mockFile(...a),
  },
}));
const mockSave = jest.fn();
jest.mock('@/lib/save-file', () => ({ saveFile: (...a: unknown[]) => mockSave(...a) }));
const mockError = jest.fn();
jest.mock('@/components/ui/Toast', () => ({ showToast: { error: (m: string) => mockError(m) } }));

import { getNavStructure } from '@/components/layout/Sidebar';
import { opener } from '@/components/staff-dashboard/menu';
import AnalyticsPage from '../AnalyticsPage';
import { staffWay } from '../StaffAnalyticsPage';

const answer = (ask: AnalyticsAsk): AnalyticsTab => ({
  tab: ask.tab === 'jobs' ? 'jobs' : 'overview',
  tabs: [
    { key: 'overview', label: 'Overview' },
    { key: 'jobs', label: 'Jobs' },
  ],
  period: {
    range: '30d',
    firstDay: '2026-11-25',
    lastDay: '2026-12-24',
    days: 30,
    by: 'day',
    compare: 'previous',
    before: { firstDay: '2026-10-26', lastDay: '2026-11-24' },
    buckets: [],
  },
  blocks: [
    {
      kind: 'tiles',
      key: 'a',
      title: 'At a glance',
      tiles: [{ key: 'x', label: `Of ${ask.tab ?? 'overview'}`, value: 7 }],
    },
  ],
  at: '2026-12-24T06:00:00.000Z',
});

function open(address = '', more: { canDownload?: boolean } = {}) {
  mockAddress = address;
  window.history.replaceState(null, '', `/employer/analytics${address ? `?${address}` : ''}`);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AnalyticsPage
        audience="employer"
        title="Analytics"
        description="How your hiring is going."
        {...more}
      />
    </QueryClientProvider>,
  );
}
const lastAsk = () => mockTab.mock.calls.at(-1)![1] as AnalyticsAsk;

beforeEach(() => {
  jest.clearAllMocks();
  mockTab.mockImplementation(async (_who: string, ask: AnalyticsAsk) => answer(ask));
  Element.prototype.scrollIntoView = jest.fn();
});

describe('the address', () => {
  it('holds the tab and the period, so a reload or a shared link opens the same', async () => {
    open();
    await screen.findByText('Of overview');
    expect(mockTab).toHaveBeenCalledWith('employer', { range: '30d', compare: 'previous' });
    expect(
      screen.getByText(/25 Nov – 24 Dec 2026, against 26 Oct – 24 Nov 2026/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Jobs' }));
    await screen.findByText('Of jobs');
    fireEvent.click(screen.getByRole('tab', { name: '7 days' }));
    await waitFor(() =>
      expect(lastAsk()).toEqual({ tab: 'jobs', range: '7d', compare: 'previous' }),
    );
    expect(window.location.search).toBe('?tab=jobs&range=7d');
  });

  it('is followed on arrival, dates before anything else it says', async () => {
    open('tab=jobs&range=90d&from=2026-12-01&to=2026-12-10&compare=none&by=week');
    await screen.findByText('Of jobs');
    expect(lastAsk()).toEqual({
      tab: 'jobs',
      range: 'custom',
      from: '2026-12-01',
      to: '2026-12-10',
      compare: 'none',
      by: 'week',
    });
  });

  it('begins one’s own dates from the days on show', async () => {
    open();
    await screen.findByText('Of overview');
    fireEvent.click(screen.getByRole('tab', { name: 'Own dates' }));
    await waitFor(() =>
      expect(lastAsk()).toMatchObject({ range: 'custom', from: '2026-11-25', to: '2026-12-24' }),
    );
  });

  it('may name a tab this person doesn’t have: the one that opened is lit', async () => {
    open('tab=money');
    await screen.findByText('Of money');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('when it fails', () => {
  it('says so, and tries again', async () => {
    mockTab.mockRejectedValueOnce(new Error('down'));
    open();
    await screen.findByText('Couldn’t load the numbers');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Of overview');
  });
});

describe('the downloads', () => {
  const pick = async (item: string) => {
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    fireEvent.click(await screen.findByText(item));
  };
  it('are the open tab as CSV, or every tab as Excel, for the same days', async () => {
    const blob = new Blob(['x']);
    mockFile.mockResolvedValue({ blob, name: 'hire-adda-analytics-overview.csv' });
    open('range=7d');
    await pick('This tab (CSV)');
    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(blob, 'hire-adda-analytics-overview.csv'),
    );
    expect(mockFile).toHaveBeenCalledWith(
      'employer',
      { tab: 'overview', range: '7d', compare: 'previous' },
      'csv',
    );
    await pick('Every tab (Excel)');
    await waitFor(() =>
      expect(mockFile).toHaveBeenLastCalledWith('employer', expect.anything(), 'xlsx'),
    );
  });

  it('say why when there is no file', async () => {
    mockFile.mockRejectedValue(new Error('x'));
    open();
    await pick('This tab (CSV)');
    await waitFor(() => expect(mockError).toHaveBeenCalled());
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('are only for those who may', async () => {
    open('', { canDownload: false });
    await screen.findByText('Of overview');
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
  });
});

describe('where staff are led', () => {
  const REPORT = join(process.cwd(), '../backend/src/analytics/staff');
  const links = readdirSync(REPORT)
    .filter((f) => f.endsWith('.ts'))
    .flatMap((f) => [
      ...readFileSync(join(REPORT, f), 'utf8').matchAll(/href: *['`](\/[^'`]+)['`]/g),
    ])
    .map((m) => m[1].replace(/\$\{[^}]+\}/g, 'x1'));

  it('has every link of the report open for a super admin', () => {
    const way = staffWay(opener(getNavStructure('SUPER_ADMIN')));
    expect(links.length).toBeGreaterThan(60);
    expect([...new Set(links)].filter((href) => way(href) === undefined)).toEqual([]);
  });

  it('gives an admin their own address of a page, or none', () => {
    const way = staffWay((href) => (href.startsWith('/admin/users') ? href : undefined));
    expect(way('/super-admin/users?role=CANDIDATE')).toBe('/admin/users?role=CANDIDATE');
    expect(way('/super-admin/billing')).toBeUndefined();
    // Public pages are everyone's
    expect(way('/jobs/driver-x1')).toBe('/jobs/driver-x1');
    // A page that isn't in the menu goes by the one it is under
    expect(way('/super-admin/community/posts/x1')).toBeUndefined();
  });
});
