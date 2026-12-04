/**
 * The Insights page (docs/community-feed/PLAN.md 6.9): which days it asks
 * for, its tables, its exports, and what someone without other permissions
 * sees. The sums are in lib/community/__tests__/insights.test.ts.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { addDays, indiaDay } from '@/lib/community/india-time';
import type { InsightsCounts, InsightsTotals } from '@/types/community-insights';
import InsightsPage from '../InsightsPage';

const service = {
  overview: jest.fn(),
  posts: jest.fn(),
  split: jest.fn(),
  exportCsv: jest.fn(),
};
jest.mock('@/services/community-insights.service', () => ({
  communityInsights: new Proxy(
    {},
    { get: (_t, name: string) => (service as Record<string, unknown>)[name] },
  ),
}));
jest.mock('@/services/community-admin.service', () => ({
  communityAdmin: { storage: async () => ({ files: 0, bytes: 0, byKind: [], cleanUp: null }) },
}));
const granted = new Set<string>();
jest.mock('@/hooks/use-permissions', () => ({
  usePermissions: () => ({ can: (key: string) => granted.has(key) }),
}));
const saveFile = jest.fn();
jest.mock('@/lib/save-file', () => ({ saveFile: (...args: unknown[]) => saveFile(...args) }));
// It measures itself, which only a real page can
jest.mock('../../../visits/viz', () => ({
  ...jest.requireActual<object>('../../../visits/viz'),
  TrendChart: ({ data }: { data: unknown[] }) => <p>{data.length} days drawn</p>,
}));

const counts = (over: Partial<InsightsCounts> = {}): InsightsCounts => ({
  views: 0,
  visitors: 0,
  contacts: 0,
  calls: 0,
  whatsapps: 0,
  emails: 0,
  applies: 0,
  links: 0,
  shares: 0,
  shareOpens: 0,
  votes: 0,
  useful: 0,
  notUseful: 0,
  reports: 0,
  ...over,
});
const totals = (over: Partial<InsightsTotals> = {}): InsightsTotals => ({
  ...counts(),
  posts: 0,
  feedback: [0, 0, 0],
  ...over,
});

const today = indiaDay();
const last28 = { from: addDays(today, -27), to: today };

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <InsightsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/');
  granted.clear();
  granted.add('community.insights.view');
  service.overview.mockImplementation(async (period) => ({
    period,
    before: { from: addDays(period.from, -28), to: addDays(period.from, -1) },
    totals: totals({ views: 1500, useful: 3, notUseful: 1, contacts: 5, calls: 2, posts: 4 }),
    totalsBefore: totals({ views: 1000 }),
    days: [{ day: period.from, posts: 1, ...counts() }],
    daysBefore: [],
    times: [{ weekday: 1, hour: 10, posts: 2, views: 60, contacts: 4 }],
  }));
  service.posts.mockResolvedValue({
    rows: [
      {
        id: 'p1',
        number: 1042,
        headline: 'Sales Executive in Noida',
        type: 'REQUIREMENT',
        status: 'PUBLISHED',
        publishedAt: null,
        ...counts({ views: 900 }),
      },
    ],
    total: 1,
    page: 1,
    pageSize: 10,
  });
  service.split.mockResolvedValue({
    rows: Array.from({ length: 12 }, (_, i) => ({
      key: `k${i}`,
      label: `Group ${i + 1}`,
      posts: 1,
      ...counts({ views: 100 - i }),
    })),
  });
  service.exportCsv.mockResolvedValue(new Blob(['x']));
});

describe('what it shows', () => {
  it('is the last 28 days, compared with the ones before', async () => {
    open();
    expect(await screen.findByText('1,500')).toBeVisible();
    expect(service.overview).toHaveBeenCalledWith(last28);
    expect(screen.getByText('up 50%')).toBeVisible();
    expect(screen.getByText('75%')).toBeVisible();
    expect(screen.getByText('3 of 4 said Useful')).toBeVisible();
    expect(screen.getByText('2 calls')).toBeVisible();
    expect(screen.getByRole('button', { name: '28 days' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() =>
      expect(service.overview).toHaveBeenLastCalledWith({ from: addDays(today, -6), to: today }),
    );
  });

  it('says how many posts each best time is from', async () => {
    open();
    const cell = await screen.findByRole('gridcell', { name: /^Monday → 9 am to 12 pm/ });
    fireEvent.focus(cell);
    expect(screen.getByText('Monday, 9 am to 12 pm: 30 views a post, from 2 posts')).toBeVisible();
    // Only the times something was posted
    expect(screen.queryByRole('gridcell', { name: /12 am to 3 am/ })).not.toBeInTheDocument();
  });

  it('shows ten groups, then the rest', async () => {
    open();
    expect(await screen.findByText('Group 10')).toBeVisible();
    expect(screen.queryByText('Group 11')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getByText('Group 12')).toBeVisible();
  });

  it('can be tried again when it fails', async () => {
    service.overview.mockRejectedValueOnce({ message: 'Not now', statusCode: 503 });
    open();
    expect(await screen.findByText('Not now')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1,500')).toBeVisible();
  });
});

describe('permissions', () => {
  it('only link to what this person can open', async () => {
    const { unmount } = open();
    const name = 'CF-1042: Sales Executive in Noida';
    expect(await screen.findByText(name)).toBeVisible();
    expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Conversions' })).not.toBeInTheDocument();
    unmount();

    granted.add('community.posts.view');
    granted.add('analytics.conversions');
    open();
    expect(await screen.findByRole('link', { name })).toHaveAttribute(
      'href',
      '/super-admin/community/posts/p1',
    );
    expect(screen.getByRole('link', { name: 'Conversions' })).toBeVisible();
  });
});

it('exports each part as a file of its own', async () => {
  open();
  await screen.findByText('1,500');
  fireEvent.click(screen.getByRole('button', { name: 'Export as CSV' }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'By place' }));
  await waitFor(() => expect(service.exportCsv).toHaveBeenCalledWith(last28, 'place'));
  await waitFor(() =>
    expect(saveFile).toHaveBeenCalledWith(
      expect.any(Blob),
      `community-place-${last28.from}-to-${last28.to}.csv`,
    ),
  );
});
