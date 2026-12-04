/**
 * @jest-environment node
 */
import { feedResponse, writeFeed, xml } from '../feeds';
import { fetchEntries, type FeedEntry } from '../server';

/** The community feed as RSS, Atom and JSON (docs/community-feed/PLAN.md 9). */

jest.mock('../server', () => ({ fetchEntries: jest.fn() }));
const fetched = fetchEntries as jest.Mock;

const entry = (over: Partial<FeedEntry> = {}): FeedEntry => ({
  slug: 'sales-executive-in-noida-ab12cd34',
  title: 'Sales & Marketing <Executive>',
  text: '₹25,000 a month · Noida. Interviews all week',
  publisher: 'Ravi "RK" Kumar',
  hashtags: ['walkin'],
  picture: 'https://assets.hireadda.in/community/a.jpg?x=1&y=2',
  publishedAt: '2026-11-30T10:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  ...over,
});

const ask = (etag?: string) =>
  new Request('https://hireadda.in/community/feed.xml', {
    headers: etag ? { 'if-none-match': etag } : {},
  });

describe('text for XML', () => {
  it('escapes markup, and leaves every language and emoji as they are', () => {
    expect(xml('A & B <c> "d" \'e\'')).toBe('A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos;');
    expect(xml('नोएडा में भर्ती 🎉')).toBe('नोएडा में भर्ती 🎉');
  });

  it('drops the characters that would make the whole file unreadable', () => {
    const bad = [0x0, 0x1, 0xb, 0x1f, 0xfffe, 0xffff].map((n) => String.fromCharCode(n));
    expect(xml(`a${bad.join('')}b`)).toBe('ab');
    // Half of an emoji, cut off by something that counts in halves
    expect(xml(`a${'🎉'.charAt(0)}b`)).toBe('ab');
    expect(xml('one\n\ttwo\r')).toBe('one\n\ttwo\r');
  });
});

describe.each(['rss', 'atom'] as const)('the %s file', (kind) => {
  const read = (entries: FeedEntry[]) => {
    const body = writeFeed(kind, entries);
    // Every & starts an escape, and every tag that opens is closed
    expect(body).not.toMatch(/&(?!(amp|lt|gt|quot|apos);)/);
    const tags = [...body.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)].filter((t) => !t[3]);
    const open: string[] = [];
    for (const [, close, name] of tags) {
      if (close) expect(open.pop()).toBe(name);
      else open.push(name);
    }
    expect(open).toEqual([]);
    return body;
  };

  it('lists a post with its link, dates, publisher, hashtags and picture', () => {
    const body = read([entry()]);
    expect(body).toContain('Sales &amp; Marketing &lt;Executive&gt;');
    expect(body).toContain('/community/sales-executive-in-noida-ab12cd34');
    expect(body).toContain('Ravi &quot;RK&quot; Kumar');
    expect(body).toContain('walkin');
    expect(body).toContain('a.jpg?x=1&amp;y=2');
    expect(body).toContain(
      kind === 'rss'
        ? '<pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate>'
        : '<updated>2026-12-01T08:00:00.000Z</updated>',
    );
  });

  it('is still a whole file with no posts, or a post without extras', () => {
    read([]);
    expect(read([entry({ hashtags: [], picture: null, text: '' })])).not.toContain('a.jpg');
  });
});

it('writes the JSON file as JSON Feed 1.1', () => {
  const body = JSON.parse(writeFeed('json', [entry(), entry({ hashtags: [], picture: null })]));
  expect(body.version).toBe('https://jsonfeed.org/version/1.1');
  expect(body.items[0]).toMatchObject({
    title: 'Sales & Marketing <Executive>',
    date_published: '2026-11-30T10:00:00.000Z',
    date_modified: '2026-12-01T08:00:00.000Z',
    authors: [{ name: 'Ravi "RK" Kumar' }],
    tags: ['walkin'],
  });
  expect(body.items[1]).not.toHaveProperty('image');
  expect(body.items[1]).not.toHaveProperty('tags');
});

describe('what a reader gets', () => {
  it('is the file, which it checks each time, and nothing more while it’s still right', async () => {
    fetched.mockResolvedValue([entry()]);
    const first = await feedResponse('rss', ask());
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8');
    expect(first.headers.get('cache-control')).toBe('no-cache');
    const etag = first.headers.get('etag') ?? '';
    expect(await first.text()).toContain('<rss');

    const again = await feedResponse('rss', ask(`W/${etag}`));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');

    fetched.mockResolvedValue([]);
    expect((await feedResponse('rss', ask(etag))).status).toBe(200);
  });

  it('isn’t there while the feed is off', async () => {
    fetched.mockResolvedValue(null);
    const res = await feedResponse('json', ask());
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('asks readers to come back, not an empty file, when it can’t be read', async () => {
    fetched.mockRejectedValue(new Error('down'));
    const res = await feedResponse('atom', ask());
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('300');
  });
});
