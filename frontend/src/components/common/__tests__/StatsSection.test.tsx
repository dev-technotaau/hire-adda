/**
 * About's numbers in the browser (components/common/StatsSection.tsx): the
 * server's counts are used as they are, and only a count the server couldn't
 * read is fetched here.
 */
import { render, screen, waitFor } from '@testing-library/react';
import api from '@/lib/api';
import StatsSection from '../StatsSection';

jest.mock('@/lib/api', () => ({ __esModule: true, default: { get: jest.fn() } }));

const get = api.get as jest.Mock;

beforeEach(() => get.mockReset());

it("prints the server's counts and fetches nothing", () => {
  render(
    <StatsSection
      variant="card"
      counts={{ activeJobs: 12_600, companies: 850, cities: 120, roles: 0 }}
    />,
  );
  expect(screen.getByText('12k+')).toBeInTheDocument();
  expect(screen.getByText('850+')).toBeInTheDocument();
  expect(screen.getByText('120+')).toBeInTheDocument();
  expect(screen.getByText('0')).toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
});

it('fetches only what the server could not read, and keeps what it could', async () => {
  get.mockResolvedValue({
    data: {
      status: 'success',
      data: { activeJobs: 99_999, companies: 1, cities: 2_500, roles: 40 },
    },
  });
  render(<StatsSection variant="card" counts={{ activeJobs: 12_600, companies: 850 }} />);
  // Until they arrive: a dash, never 0
  expect(screen.getAllByText('—')).toHaveLength(2);
  await waitFor(() => expect(screen.getByText('2.5k+')).toBeInTheDocument());
  expect(screen.getByText('40+')).toBeInTheDocument();
  expect(screen.getByText('12k+')).toBeInTheDocument();
  expect(screen.getByText('850+')).toBeInTheDocument();
  expect(screen.queryByText('99k+')).toBeNull();
  expect(get).toHaveBeenCalledTimes(1);
});

it('keeps the dashes when the browser cannot read them either', async () => {
  get.mockRejectedValue(new Error('Network Error'));
  render(<StatsSection variant="card" counts={null} />);
  await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  await Promise.resolve();
  expect(screen.getAllByText('—')).toHaveLength(4);
  expect(screen.queryByText(/^0\+?$/)).toBeNull();
});

it('reads a partial answer without turning the rest into 0', async () => {
  get.mockResolvedValue({ data: { status: 'success', data: { activeJobs: 7 } } });
  render(<StatsSection counts={null} />);
  await waitFor(() => expect(screen.getByText('7+')).toBeInTheDocument());
  expect(screen.getAllByText('—')).toHaveLength(3);
});
