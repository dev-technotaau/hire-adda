/**
 * Apply and Save on the public job pages and cards
 * (hooks/use-public-job-actions, 22 Dec 2026): after signing in they came
 * back to the public page, where nothing carried on, and Save on a card did
 * nothing for someone signed in.
 */
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockPush = jest.fn();
let mockParams = new URLSearchParams();
let mockPath = '/jobs/plant-head-ab12cd34';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => mockPath,
  useSearchParams: () => mockParams,
}));
const mockSetJobSaved = jest.fn();
const mockSavedIds = jest.fn();
jest.mock('@/services/job.service', () => ({
  jobService: {
    setJobSaved: (...args: unknown[]) => mockSetJobSaved(...args),
    getSavedJobIds: () => mockSavedIds(),
  },
}));
const mockToast = { success: jest.fn(), error: jest.fn(), info: jest.fn() };
jest.mock('@/components/ui/Toast', () => ({
  showToast: {
    success: (m: string) => mockToast.success(m),
    error: (m: string) => mockToast.error(m),
    info: (m: string) => mockToast.info(m),
  },
}));

import { usePublicJobActions } from '@/hooks/use-public-job-actions';
import { useAuthStore } from '@/store/auth.store';
import type { User } from '@/types/auth';

const signIn = (role: string | null) =>
  useAuthStore.setState({
    isAuthenticated: role !== null,
    user: role ? ({ id: 'u1', role } as unknown as User) : null,
  });

function actions() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => usePublicJobActions(), { wrapper }).result;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = new URLSearchParams('utm_source=x');
  mockPath = '/jobs/plant-head-ab12cd34';
  mockSavedIds.mockResolvedValue([]);
  mockSetJobSaved.mockResolvedValue({ data: { saved: true } });
});

/** The page the sign-in comes back to */
const comesBackTo = () => {
  const to = new URL(mockPush.mock.calls[0][0], 'https://hireadda.test');
  return { signIn: to.pathname, page: to.searchParams.get('redirect') };
};

it('sends a visitor to sign in, then to the candidate job page that finishes it', () => {
  signIn(null);
  const result = actions();
  act(() => result.current.apply('j1'));
  expect(comesBackTo()).toEqual({
    signIn: '/auth/login/candidate',
    page: '/candidate/jobs/j1?action=apply',
  });
  mockPush.mockClear();
  act(() => result.current.toggleSave('j1'));
  expect(comesBackTo().page).toBe('/candidate/jobs/j1?action=save');
  expect(mockSetJobSaved).not.toHaveBeenCalled();
  // Nobody signed in: nothing to read
  expect(mockSavedIds).not.toHaveBeenCalled();
});

it('saves right there for a signed-in candidate, and takes it off again', async () => {
  signIn('CANDIDATE');
  const result = actions();
  await act(async () => result.current.toggleSave('j1'));
  expect(mockSetJobSaved).toHaveBeenLastCalledWith('j1', true);
  await waitFor(() => expect(mockToast.success).toHaveBeenCalledWith('Job saved'));
  expect(mockPush).not.toHaveBeenCalled();
});

it('unsaves a job that is saved, by asking for exactly that', async () => {
  signIn('CANDIDATE');
  mockSavedIds.mockResolvedValue(['j1']);
  const result = actions();
  await waitFor(() => expect(result.current.isSaved('j1')).toBe(true));
  mockSavedIds.mockResolvedValue([]);
  await act(async () => result.current.toggleSave('j1'));
  expect(mockSetJobSaved).toHaveBeenLastCalledWith('j1', false);
  await waitFor(() => expect(result.current.isSaved('j1')).toBe(false));
});

it('shows it as it was when saving fails, and says so', async () => {
  signIn('CANDIDATE');
  mockSavedIds.mockResolvedValue(['other']);
  mockSetJobSaved.mockRejectedValue({ message: 'Job not found' });
  const result = actions();
  await waitFor(() => expect(result.current.isSaved('other')).toBe(true));
  await act(async () => result.current.toggleSave('j1'));
  await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('Job not found'));
  expect(result.current.isSaved('j1')).toBe(false);
});

it('takes the bookmark back when the first save fails before the list was read', async () => {
  signIn('CANDIDATE');
  mockSavedIds.mockRejectedValue({ message: 'offline' });
  mockSetJobSaved.mockRejectedValue({ message: 'Network error' });
  const result = actions();
  await act(async () => result.current.toggleSave('j1'));
  await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('Network error'));
  expect(result.current.isSaved('j1')).toBe(false);
});

it('asks them to sign in when the session had ended, then saves the job', async () => {
  signIn('CANDIDATE');
  mockSetJobSaved.mockRejectedValue({ message: 'Invalid or expired token.', statusCode: 401 });
  const result = actions();
  await act(async () => result.current.toggleSave('j1'));
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  expect(comesBackTo()).toEqual({
    signIn: '/auth/login/candidate',
    page: '/candidate/jobs/j1?action=save',
  });
  // They read about signing in, not about a token
  expect(mockToast.error).not.toHaveBeenCalled();
});

it('tells an employer it is for candidates, and does nothing else', () => {
  signIn('EMPLOYER');
  const result = actions();
  act(() => result.current.toggleSave('j1'));
  act(() => result.current.apply('j1'));
  expect(mockToast.info).toHaveBeenCalledTimes(2);
  expect(mockSetJobSaved).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
});
