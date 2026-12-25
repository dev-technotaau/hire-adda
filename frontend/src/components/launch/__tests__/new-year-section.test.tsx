/** "New year, new job" on the homepage: this week's jobs, or the newest, and two ways on */
import { render, screen, within } from '@testing-library/react';
import { useAuthStore } from '@/store/auth.store';
import NewYearSection from '../NewYearSection';

jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: jest.fn() }) }));

const DAY = 24 * 3_600_000;
const job = (id: string, daysAgo: number, over = {}) => ({
  id,
  slug: `job-${id}`,
  title: `Job ${id}`,
  location: 'Pune',
  company: { companyName: `Company ${id}`, logo: null },
  createdAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
  ...over,
});
const answer = (items: unknown[] | null) => {
  global.fetch = jest.fn(async () => ({
    ok: items !== null,
    json: async () => ({ data: { items } }),
  })) as never;
};
const show = async (shownBelow: string[] = []) => render(await NewYearSection({ shownBelow }));
const jobs = () => screen.queryAllByRole('listitem');

afterEach(() => useAuthStore.setState({ user: null } as never));

it('lists the jobs of this week, each a link to its page', async () => {
  answer([job('1', 0), job('2', 3), job('3', 6)]);
  await show();
  expect(screen.getByRole('heading', { name: 'New jobs this week' })).toBeInTheDocument();
  expect(jobs()).toHaveLength(3);
  const first = within(jobs()[0]);
  expect(first.getByRole('link', { name: 'Job 1' })).toHaveAttribute('href', '/jobs/job-1');
  expect(jobs()[0]).toHaveTextContent('Company 1');
});

it('doesn’t call older jobs this week’s', async () => {
  answer([job('1', 1), job('2', 33)]);
  await show();
  expect(screen.getByRole('heading', { name: 'The newest jobs' })).toBeInTheDocument();
});

it('asks for jobs the homepage may show, and leaves out those shown further down', async () => {
  answer([job('1', 0), job('2', 0), ...['3', '4', '5', '6', '7', '8'].map((id) => job(id, 1))]);
  await show(['1', '2']);
  const asked = new URL((global.fetch as jest.Mock).mock.calls[0][0]).searchParams;
  expect(Object.fromEntries(asked)).toMatchObject({ surface: 'homepage', sortBy: 'date' });
  expect(jobs().map((row) => within(row).getByRole('link').textContent)).toEqual(
    ['3', '4', '5', '6', '7'].map((id) => `Job ${id}`),
  );
});

it('never names a confidential company', async () => {
  answer([job('1', 0, { isConfidential: true })]);
  await show();
  expect(jobs()[0]).toHaveTextContent('Confidential Company');
  expect(jobs()[0]).not.toHaveTextContent('Company 1');
});

it('is whole when the jobs can’t be read', async () => {
  answer(null);
  await show();
  expect(jobs()).toHaveLength(0);
  expect(screen.getByRole('heading', { name: 'New year, new job' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Build your resume' })).toBeInTheDocument();
});

it('takes a visitor by way of signing up, and a candidate straight there', async () => {
  answer([]);
  const { unmount } = await show();
  const link = () => screen.getByRole('link', { name: 'Set a job alert' });
  expect(link()).toHaveAttribute(
    'href',
    '/auth/register/candidate?redirect=%2Fcandidate%2Fjob-alerts',
  );
  unmount();
  useAuthStore.setState({ user: { id: 'u1', role: 'CANDIDATE' } } as never);
  await show();
  expect(link()).toHaveAttribute('href', '/candidate/job-alerts');
});
