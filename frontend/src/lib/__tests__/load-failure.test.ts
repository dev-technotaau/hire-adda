import { isLoadFailure, loadFailureKind, reloadAfterLoadFailure } from '../load-failure';

describe('loadFailureKind', () => {
  it.each([
    'Load failed',
    'Failed to fetch',
    'NetworkError when attempting to fetch resource.',
    'The network connection was lost.',
    'The Internet connection appears to be offline.',
  ])('knows the browsers’ words for a request that never finished: %s', (message) => {
    expect(loadFailureKind(new TypeError(message))).toBe('network');
  });

  it('knows a part of the site that didn’t arrive', () => {
    const webpack = Object.assign(
      new Error(
        'Loading chunk 123 failed.\n(error: https://hireadda.in/_next/static/chunks/123.js)',
      ),
      { name: 'ChunkLoadError' },
    );
    expect(loadFailureKind(webpack)).toBe('chunk');
    expect(loadFailureKind(new Error('Loading CSS chunk 7 failed.'))).toBe('chunk');
    expect(
      loadFailureKind(new Error('Failed to load chunk /_next/static/chunks/abc.js from module 42')),
    ).toBe('chunk');
  });

  it('leaves every other error alone', () => {
    // Our own words, and the browsers' words outside their TypeError
    expect(loadFailureKind(new Error('Failed to fetch jobs'))).toBeNull();
    expect(loadFailureKind(new Error('Load failed'))).toBeNull();
    expect(
      loadFailureKind(new TypeError("Cannot read properties of null (reading 'tagName')")),
    ).toBeNull();
    expect(loadFailureKind('Load failed')).toBeNull();
    expect(loadFailureKind(null)).toBeNull();
    expect(isLoadFailure(undefined)).toBe(false);
  });
});

describe('reloadAfterLoadFailure', () => {
  /** Lets the promise steps run under fake timers */
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  beforeEach(() => {
    sessionStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reloads once what comes first (Sentry sending its report) is done', async () => {
    const reloadPage = jest.fn();
    let sent: () => void = () => {};
    reloadAfterLoadFailure(
      () =>
        new Promise<void>((resolve) => {
          sent = resolve;
        }),
      reloadPage,
    );
    await settle();
    expect(reloadPage).not.toHaveBeenCalled();

    sent();
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('waits 2.5 s at most for it', async () => {
    const reloadPage = jest.fn();
    reloadAfterLoadFailure(() => new Promise<void>(() => {}), reloadPage);
    jest.advanceTimersByTime(2_499);
    await settle();
    expect(reloadPage).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('doesn’t reload the same address again moments later: no loop', async () => {
    const reloadPage = jest.fn();
    reloadAfterLoadFailure(undefined, reloadPage);
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(1);

    // The page fails again right after reloading
    reloadAfterLoadFailure(undefined, reloadPage);
    jest.advanceTimersByTime(3_000);
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('reloads again for a failure later on', async () => {
    const reloadPage = jest.fn();
    reloadAfterLoadFailure(undefined, reloadPage);
    await settle();
    jest.setSystemTime(Date.now() + 31_000);

    reloadAfterLoadFailure(undefined, reloadPage);
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(2);
  });

  it('waits until the device is back online', async () => {
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const reloadPage = jest.fn();
    reloadAfterLoadFailure(undefined, reloadPage);
    jest.advanceTimersByTime(10_000);
    await settle();
    expect(reloadPage).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('online'));
    await settle();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('is called off when the screen goes', async () => {
    const reloadPage = jest.fn();
    const stop = reloadAfterLoadFailure(
      () => new Promise<void>((resolve) => setTimeout(resolve, 1_000)),
      reloadPage,
    );
    stop();
    jest.advanceTimersByTime(3_000);
    await settle();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('doesn’t reload when it can’t remember doing so (it couldn’t tell a loop)', async () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('The quota has been exceeded.');
    });
    const reloadPage = jest.fn();
    reloadAfterLoadFailure(undefined, reloadPage);
    jest.advanceTimersByTime(3_000);
    await settle();
    expect(reloadPage).not.toHaveBeenCalled();
  });
});
