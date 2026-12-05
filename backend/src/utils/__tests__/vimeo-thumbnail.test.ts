/**
 * A Vimeo video's picture (utils/vimeo-thumbnail.ts, 4 Dec 2026): asked of
 * Vimeo once, kept in Redis, never trusted unless it's Vimeo's own picture,
 * and never making a page wait.
 */
const store = new Map<string, string>();
const redis = {
  status: 'ready',
  get: jest.fn(async (key: string) => store.get(key) ?? null),
  set: jest.fn(async (key: string, value: string) => {
    store.set(key, value);
    return 'OK';
  }),
};
jest.mock('../../config/redis', () => ({ __esModule: true, redis, default: redis }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { vimeoThumbnail } from '../vimeo-thumbnail';

const PICTURE = 'https://i.vimeocdn.com/video/452001751-8216e8cb1b3d_1280';
const fetchMock = jest.fn();

const answer = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

beforeEach(() => {
  store.clear();
  jest.clearAllMocks();
  redis.status = 'ready';
  global.fetch = fetchMock as unknown as typeof fetch;
});

it('asks Vimeo once, then answers from Redis', async () => {
  fetchMock.mockResolvedValue(answer(200, { thumbnail_url: PICTURE }));
  expect(await vimeoThumbnail('76979871')).toBe(PICTURE);
  expect(await vimeoThumbnail('76979871')).toBe(PICTURE);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url] = fetchMock.mock.calls[0];
  expect(url).toBe(
    'https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871&width=1280'
  );
  expect(redis.set).toHaveBeenCalledWith('vimeo-thumbnail:76979871:', PICTURE, 'EX', 604800);
});

it('names an unlisted video by its hash too', async () => {
  fetchMock.mockResolvedValue(answer(200, { thumbnail_url: PICTURE }));
  await vimeoThumbnail('76979871', 'a1b2c3d4e5');
  expect(fetchMock.mock.calls[0][0]).toContain(
    encodeURIComponent('https://vimeo.com/76979871/a1b2c3d4e5')
  );
});

it('keeps "none" for a video Vimeo won’t show, and takes no other picture', async () => {
  fetchMock.mockResolvedValueOnce(answer(404));
  expect(await vimeoThumbnail('11111111')).toBeNull();
  expect(await vimeoThumbnail('11111111')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);

  fetchMock.mockResolvedValueOnce(answer(200, { thumbnail_url: 'https://evil.example/x.jpg' }));
  expect(await vimeoThumbnail('22222222')).toBeNull();
});

it('answers null on a failure, and asks again an hour later', async () => {
  fetchMock.mockRejectedValueOnce(new Error('timeout'));
  expect(await vimeoThumbnail('33333333')).toBeNull();
  expect(redis.set).toHaveBeenCalledWith('vimeo-thumbnail:33333333:', '', 'EX', 3600);
});

it('never makes a page wait: the first answer is null, the next one has it', async () => {
  let reply: (r: Response) => void = () => undefined;
  fetchMock.mockReturnValue(new Promise<Response>((resolve) => (reply = resolve)));
  expect(await vimeoThumbnail('44444444', null, { wait: false })).toBeNull();
  reply(answer(200, { thumbnail_url: PICTURE }));
  // The same request, still on its way
  expect(await vimeoThumbnail('44444444')).toBe(PICTURE);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('asks nothing for an id that isn’t one', async () => {
  expect(await vimeoThumbnail('abc')).toBeNull();
  expect(await vimeoThumbnail('76979871', 'not a hash!')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('asks Vimeo two at a time at most', async () => {
  let open = 0;
  let most = 0;
  fetchMock.mockImplementation(async () => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    open -= 1;
    return answer(200, { thumbnail_url: PICTURE });
  });
  await Promise.all(
    ['5555555', '6666666', '7777777', '8888888', '9999999'].map((id) => vimeoThumbnail(id))
  );
  expect(fetchMock).toHaveBeenCalledTimes(5);
  expect(most).toBe(2);
});

it('still works without Redis', async () => {
  redis.status = 'end';
  fetchMock.mockResolvedValue(answer(200, { thumbnail_url: PICTURE }));
  expect(await vimeoThumbnail('12121212')).toBe(PICTURE);
  expect(redis.get).not.toHaveBeenCalled();
});
