/** Crawler Log: a complaint gives a site and a time, usually in UTC; the search asks for exactly that. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const mockFind = jest.fn();
jest.mock('@/services/super-admin-external-jobs.service', () => ({
  xjService: { crawlRequests: (...args: unknown[]) => mockFind(...args) },
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/super-admin/external-jobs/requests',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
// The console's frame: menus, permissions, live counters
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

import CrawlerLogPage from '../page';

const line = (over: Record<string, unknown> = {}) => ({
  at: '2026-12-26T20:15:00.000Z',
  method: 'GET',
  url: 'https://www.acme.in/careers',
  status: 200,
  bytes: 2_048,
  ms: 350,
  for: 'discovery',
  ...over,
});

const open = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CrawlerLogPage />
    </QueryClientProvider>,
  );
const find = () => fireEvent.click(screen.getByRole('button', { name: /^find$/i }));

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-26T21:00:00Z'),
    doNotFake: ['setTimeout', 'queueMicrotask'],
  });
  mockFind.mockReset().mockResolvedValue({
    lines: [
      line(),
      line({
        status: 0,
        error: 'ETIMEDOUT',
        url: 'https://jobs.acme.in/1',
        for: 'board',
        run: 'r1',
      }),
    ],
    more: false,
    total: 2,
    byStatus: { '200': 1, ETIMEDOUT: 1 },
    keptDays: 180,
  });
});
afterEach(() => jest.useRealTimers());

it('asks for nothing until a search, then for that site and that whole UTC day', async () => {
  open();
  expect(mockFind).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText('acme.in'), { target: { value: ' acme.in ' } });
  find();
  await waitFor(() => expect(mockFind).toHaveBeenCalledTimes(1));
  expect(mockFind).toHaveBeenCalledWith({
    site: 'acme.in',
    from: '2026-12-26T00:00:00.000Z',
    to: '2026-12-26T23:59:59.000Z',
    limit: 1_000,
  });
});

it('shows what was asked, when, and what came back', async () => {
  open();
  find();
  expect(await screen.findByText('2 requests')).toBeInTheDocument();
  expect(screen.getByText('200: 1 · ETIMEDOUT: 1')).toBeInTheDocument();
  expect(screen.getByText('https://www.acme.in/careers')).toBeInTheDocument();
  expect(screen.getByText('Discovery')).toBeInTheDocument();
  // A run's request leads to its run
  expect(screen.getByRole('link', { name: "A board's run" })).toHaveAttribute(
    'href',
    '/super-admin/external-jobs/runs/r1',
  );
  expect(screen.getAllByText(/20:15:00/).length).toBeGreaterThan(0);
});
