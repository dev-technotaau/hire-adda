/**
 * Carrying on after signing in (hooks/use-action-trigger): once, for someone
 * signed in, and on a page with several of the same button only for the one
 * they pressed (22 Dec 2026).
 */
import { act, renderHook } from '@testing-library/react';

const mockReplace = jest.fn();
let mockParams = new URLSearchParams();
jest.mock('next/navigation', () => {
  const router = { replace: (...args: unknown[]) => mockReplace(...args) };
  return {
    useRouter: () => router,
    usePathname: () => '/companies',
    useSearchParams: () => mockParams,
  };
});

import { useActionTrigger } from '@/hooks/use-action-trigger';
import { useAuthStore } from '@/store/auth.store';

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: true, isLoading: false });
});

const button = async (target: string) => {
  const follow = jest.fn();
  await act(async () => {
    renderHook(() => useActionTrigger('follow', follow, { target }));
  });
  return follow;
};

it('follows only the company that was pressed, and tidies the address', async () => {
  mockParams = new URLSearchParams('industry=IT&action=follow&for=acme');
  expect(await button('globex')).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(await button('acme')).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/companies?industry=IT');
});

it('carries on with the page’s one button when the address names none', async () => {
  mockParams = new URLSearchParams('action=follow');
  expect(await button('acme')).toHaveBeenCalledTimes(1);
});

it('waits until the session is checked: one that has ended looks signed in until then', async () => {
  useAuthStore.setState({ isAuthenticated: true, isLoading: true });
  mockParams = new URLSearchParams('action=follow&for=acme');
  const follow = jest.fn();
  await act(async () => {
    renderHook(() => useActionTrigger('follow', follow, { target: 'acme' }));
  });
  expect(follow).not.toHaveBeenCalled();
  // Still in the address, for after they sign in again
  expect(mockReplace).not.toHaveBeenCalled();
  await act(async () => useAuthStore.setState({ isLoading: false }));
  expect(follow).toHaveBeenCalledTimes(1);
});

it('waits for someone signed in', async () => {
  useAuthStore.setState({ isAuthenticated: false });
  mockParams = new URLSearchParams('action=follow&for=acme');
  expect(await button('acme')).not.toHaveBeenCalled();
});
