import { createHash } from 'node:crypto';
import { COMMUNITY_FEEDS, type CommunityFeedKind } from './feed-files';
import { postPath } from './format';
import { fetchEntries, type FeedEntry } from './server';

/**
 * The community feed as RSS, Atom and JSON (docs/community-feed/PLAN.md 9).
 * Only for server code. The API's answer never has a contact detail
 * (backend community/listed.ts), and neither do these.
 *
 * Readers and Cloudflare have to check each time, so a post that's gone
 * doesn't stay in their copy. A copy that's still right costs nothing to
 * check (its ETag). While the feed is off there's nothing here, and if the
 * API can't be read, readers are told to keep what they have.
 */

const SITE = process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in';
const PAGE = `${SITE}/community`;
const TITLE = 'Hire Adda Community Feed';
const ABOUT =
  'New hiring requirements, walk-ins and other hiring news, shared by the Hire Adda team.';
const LOGO = `${SITE}/icons/logo.png`;

const urlOf = (entry: FeedEntry): string => `${SITE}${postPath(entry.slug)}`;

/** When the newest change was, so a feed only changes when its posts do */
const changedAt = (entries: FeedEntry[]): Date =>
  new Date(Math.max(0, ...entries.map((entry) => Date.parse(entry.updatedAt))));

/**
 * Text for an XML file. One character that XML doesn't allow, such as one
 * pasted from a PDF, would make the whole file unreadable.
 */
export function xml(text: string): string {
  const allowed = Array.from(text).filter((c) => {
    const n = c.codePointAt(0) ?? 0;
    if (n < 0x20) return n === 0x9 || n === 0xa || n === 0xd;
    // Half of a pair on its own, and the two that are never characters
    return !(n >= 0xd800 && n <= 0xdfff) && n !== 0xfffe && n !== 0xffff;
  });
  return allowed
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rss(entries: FeedEntry[]): string {
  const items = entries.map(
    (entry) => `    <item>
      <title>${xml(entry.title)}</title>
      <link>${xml(urlOf(entry))}</link>
      <guid isPermaLink="true">${xml(urlOf(entry))}</guid>
      <description>${xml(entry.text || entry.title)}</description>
      <pubDate>${new Date(entry.publishedAt).toUTCString()}</pubDate>
      <dc:creator>${xml(entry.publisher)}</dc:creator>${entry.hashtags
        .map((tag) => `\n      <category>${xml(tag)}</category>`)
        .join('')}${
        entry.picture ? `\n      <media:content url="${xml(entry.picture)}" medium="image" />` : ''
      }
    </item>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${xml(TITLE)}</title>
    <link>${xml(PAGE)}</link>
    <atom:link href="${xml(SITE + COMMUNITY_FEEDS.rss.path)}" rel="self" type="application/rss+xml" />
    <description>${xml(ABOUT)}</description>
    <language>en-IN</language>
    <lastBuildDate>${changedAt(entries).toUTCString()}</lastBuildDate>
    <ttl>30</ttl>
    <image>
      <url>${xml(LOGO)}</url>
      <title>${xml(TITLE)}</title>
      <link>${xml(PAGE)}</link>
    </image>
${items.join('\n')}
  </channel>
</rss>
`;
}

function atom(entries: FeedEntry[]): string {
  const items = entries.map(
    (entry) => `  <entry>
    <title>${xml(entry.title)}</title>
    <id>${xml(urlOf(entry))}</id>
    <link href="${xml(urlOf(entry))}" rel="alternate" type="text/html" />
    <published>${entry.publishedAt}</published>
    <updated>${entry.updatedAt}</updated>
    <author><name>${xml(entry.publisher)}</name></author>${entry.hashtags
      .map((tag) => `\n    <category term="${xml(tag)}" />`)
      .join(
        '',
      )}${entry.picture ? `\n    <link href="${xml(entry.picture)}" rel="enclosure" />` : ''}
    <summary type="text">${xml(entry.text || entry.title)}</summary>
  </entry>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-IN">
  <title>${xml(TITLE)}</title>
  <subtitle>${xml(ABOUT)}</subtitle>
  <id>${xml(SITE + COMMUNITY_FEEDS.atom.path)}</id>
  <link href="${xml(SITE + COMMUNITY_FEEDS.atom.path)}" rel="self" type="application/atom+xml" />
  <link href="${xml(PAGE)}" rel="alternate" type="text/html" />
  <updated>${changedAt(entries).toISOString()}</updated>
  <logo>${xml(LOGO)}</logo>
${items.join('\n')}
</feed>
`;
}

function json(entries: FeedEntry[]): string {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title: TITLE,
    home_page_url: PAGE,
    feed_url: SITE + COMMUNITY_FEEDS.json.path,
    description: ABOUT,
    language: 'en-IN',
    icon: LOGO,
    items: entries.map((entry) => ({
      id: urlOf(entry),
      url: urlOf(entry),
      title: entry.title,
      content_text: entry.text || entry.title,
      date_published: entry.publishedAt,
      date_modified: entry.updatedAt,
      authors: [{ name: entry.publisher }],
      ...(entry.hashtags.length > 0 ? { tags: entry.hashtags } : {}),
      ...(entry.picture ? { image: entry.picture } : {}),
    })),
  });
}

/** One of the feeds, as its file */
export const writeFeed = (kind: CommunityFeedKind, entries: FeedEntry[]): string =>
  ({ rss, atom, json })[kind](entries);

const plain = (status: number, text: string, headers: Record<string, string> = {}) =>
  new Response(text, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      ...headers,
    },
  });

/** The answer to a reader asking for one of the feeds */
export async function feedResponse(kind: CommunityFeedKind, request: Request): Promise<Response> {
  let entries: FeedEntry[] | null;
  try {
    entries = await fetchEntries();
  } catch {
    return plain(503, 'This feed can’t be read at the moment. Please try again later.', {
      'Retry-After': '300',
    });
  }
  if (!entries) return plain(404, 'The Community Feed isn’t open at the moment.');

  const body = writeFeed(kind, entries);
  const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
  const headers = { ETag: etag, 'Cache-Control': 'no-cache' };
  if (request.headers.get('if-none-match')?.includes(etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, {
    headers: { ...headers, 'Content-Type': `${COMMUNITY_FEEDS[kind].type}; charset=utf-8` },
  });
}
