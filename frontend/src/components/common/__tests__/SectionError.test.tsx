import { fireEvent, render, screen } from '@testing-library/react';
import * as Sentry from '@sentry/nextjs';
import { reloadAfterLoadFailure } from '@/lib/load-failure';
import SectionError from '../SectionError';

jest.mock('@sentry/nextjs', () => ({
  captureException: jest.fn(),
  flush: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('@/lib/load-failure', () => ({
  ...jest.requireActual<typeof import('@/lib/load-failure')>('@/lib/load-failure'),
  reloadAfterLoadFailure: jest.fn(() => jest.fn()),
}));

const reload = jest.mocked(reloadAfterLoadFailure);

describe('SectionError, with useErrorScreen', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    // The screen logs what it caught
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('tells Sentry, and reloads a page that didn’t finish loading once Sentry has it', () => {
    render(
      <SectionError error={new TypeError('Load failed')} reset={jest.fn()} screen="candidate" />,
    );

    expect(
      screen.getByRole('heading', { name: 'This page didn’t finish loading' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(TypeError), {
      tags: { error_screen: 'candidate' },
    });
    expect(reload).toHaveBeenCalledTimes(1);
    void reload.mock.calls[0][0]?.();
    expect(Sentry.flush).toHaveBeenCalledWith(2_000);
  });

  it('calls the reload off when the screen goes', () => {
    const { unmount } = render(
      <SectionError error={new TypeError('Failed to fetch')} reset={jest.fn()} screen="employer" />,
    );
    const stop = reload.mock.results[0].value as jest.Mock;
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('offers Try again for any other error, which asks the server again (retry)', () => {
    const reset = jest.fn();
    const retry = jest.fn();
    render(<SectionError error={new Error('Boom')} reset={reset} retry={retry} screen="admin" />);

    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it('resets when Next gives no retry', () => {
    const reset = jest.fn();
    render(<SectionError error={new Error('Boom')} reset={reset} screen="super-admin" />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('leaves a server error to the server, which reports it itself', () => {
    const fromServer = Object.assign(
      new Error('An error occurred in the Server Components render.'),
      {
        digest: '1234567890',
      },
    );
    render(<SectionError error={fromServer} reset={jest.fn()} screen="candidate" />);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
