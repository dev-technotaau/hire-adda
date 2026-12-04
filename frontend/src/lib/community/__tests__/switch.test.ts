/**
 * Whether the feed is on, for the menu and footer of every page
 * (docs/community-feed/PLAN.md D17). It never makes a page wait, except a
 * server's first.
 */

const answer = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

const settle = () => new Promise<void>((done) => setTimeout(done));

describe('communityOn', () => {
  const was = global.fetch;
  let now = 1_000_000;
  let ask: jest.Mock;
  let communityOn: () => Promise<boolean>;

  beforeEach(async () => {
    jest.resetModules();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    ask = jest.fn();
    global.fetch = ask;
    ({ communityOn } = await import('../switch'));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = was;
  });

  it('waits for the first answer, then remembers it for 15 seconds', async () => {
    ask.mockReturnValue(answer({ data: { on: true } }));
    expect(await communityOn()).toBe(true);
    now += 14_000;
    expect(await communityOn()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('answers with what it knows while it checks again', async () => {
    ask.mockReturnValue(answer({ data: { on: false } }));
    expect(await communityOn()).toBe(false);

    now += 16_000;
    let reply: (res: Response) => void = () => undefined;
    ask.mockReturnValue(new Promise<Response>((done) => (reply = done)));
    expect(await communityOn()).toBe(false);
    expect(await communityOn()).toBe(false);
    expect(ask).toHaveBeenCalledTimes(2);

    reply(await answer({ data: { on: true } }));
    await settle();
    expect(await communityOn()).toBe(true);
  });

  it('keeps what it knew when the API can’t be read', async () => {
    ask.mockReturnValue(answer({ data: { on: true } }));
    await communityOn();
    for (const failure of [
      () => Promise.reject(new Error('timeout')),
      () => answer({ status: 'fail' }, false),
    ]) {
      now += 16_000;
      ask.mockImplementationOnce(failure);
      await communityOn();
      await settle();
      expect(await communityOn()).toBe(true);
    }
  });

  it('is off if it could never be read, and doesn’t ask for every page', async () => {
    ask.mockImplementation(() => Promise.reject(new Error('no connection')));
    expect(await communityOn()).toBe(false);
    expect(await communityOn()).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
