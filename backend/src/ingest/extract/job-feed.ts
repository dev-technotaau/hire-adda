import * as cheerio from 'cheerio';
import type { RawJob } from '../types';
import { streamXmlItems, xmlChunks, xmlGetter } from '../mediums/xml';
import { ATOM_MAP, INDEED_XML_MAP, RSS_MAP, mapItem, type FieldMap } from '../mediums/field-map';
import { ROLE_WORDS, roleLike } from './job-page-text';

/**
 * Job feeds a careers site publishes (19 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Some careers sites publish their openings as a feed: an RSS or Atom feed of
 * their job post type (WordPress's `/job-openings/feed/`), or the Indeed-style
 * XML of `<job>` elements an ATS writes for job boards. A feed is the site's
 * whole list, read in one request. It counts as a job feed when it is one by
 * its format (`<job>` items), or when most of its items' titles name a role
 * (a blog's feed doesn't), or when its address says jobs and its titles read
 * as roles.
 */

const JOBISH = /job|career|vacanc|opening|position|recruit|hiring/i;
/** Addresses that are feeds: /feed/, /rss, .rss, .xml, ?feed=… */
const FEED_ADDRESS = /(\/feed\/?$|\/rss\/?$|\.rss$|\.atom$|\.xml$|[?&]feed=)/i;
const MAX_ITEMS = 2_000;

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

/**
 * The job feeds a page names: its RSS and Atom alternates, and links to feed
 * addresses, whose address or title is about jobs (never its comments feed).
 */
export function jobFeedLinks(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  const out = new Set<string>();
  const add = (href: string | undefined, label: string) => {
    if (!href) return;
    if (/comments|oembed|sitemap/i.test(`${href} ${label}`)) return;
    if (!JOBISH.test(href) && !JOBISH.test(label)) return;
    try {
      const u = new URL(href, pageUrl);
      if (/^https?:$/.test(u.protocol)) out.add(u.toString());
    } catch {
      // not a URL
    }
  };
  $('link[rel~="alternate"][href]').each((_, el) => {
    if (!/rss|atom|xml/i.test($(el).attr('type') ?? '')) return;
    add($(el).attr('href'), $(el).attr('title') ?? '');
  });
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    if (FEED_ADDRESS.test(href.split('#')[0]!)) add(href, $(el).text());
  });
  return [...out].slice(0, 5);
}

/** A feed's format, the element its items are, and the field map that reads them */
export function feedFormat(
  xml: string
): { format: 'rss' | 'atom' | 'jobs'; itemTag: string; map: FieldMap } | null {
  const head = xml.slice(0, 4_000);
  if (/<rss[\s>]|<rdf:RDF[\s>]/i.test(head)) {
    return { format: 'rss', itemTag: 'item', map: RSS_MAP };
  }
  if (/<feed[\s>]/i.test(head)) return { format: 'atom', itemTag: 'entry', map: ATOM_MAP };
  if (/<job[\s>]/i.test(xml.slice(0, 50_000))) {
    return { format: 'jobs', itemTag: 'job', map: INDEED_XML_MAP };
  }
  return null;
}

/**
 * A feed's jobs as raw items, and whether it is a job feed at all (see the
 * top). `feed`: the document is a feed (an empty one lists no job). An item
 * with no id of its own takes its link, else the feed's address and its title.
 */
export async function jobsFromFeed(
  xml: string,
  feedUrl: string
): Promise<{ items: RawJob[]; jobFeed: boolean; feed: boolean }> {
  const format = feedFormat(xml);
  if (!format) return { items: [], jobFeed: false, feed: false };
  const items: RawJob[] = [];
  await streamXmlItems(
    xmlChunks({ text: xml }),
    format.itemTag,
    (node) => {
      const item = mapItem(node, format.map, xmlGetter);
      if (!item.fields.title) return;
      item.externalId =
        item.externalId ?? item.fields.sourceUrl ?? `${feedUrl}#${slug(item.fields.title)}`;
      if (!item.fields.applyUrl && item.fields.sourceUrl) {
        item.fields.applyUrl = item.fields.sourceUrl;
      }
      items.push(item);
    },
    { maxItems: MAX_ITEMS }
  );
  if (items.length === 0) return { items, jobFeed: format.format === 'jobs', feed: true };
  const titles = items.map((i) => i.fields.title ?? '');
  const roles = titles.filter((t) => roleLike(t)).length;
  const named = titles.filter((t) => roleLike(t) && ROLE_WORDS.test(t)).length;
  const jobFeed =
    format.format === 'jobs' ||
    named >= titles.length * 0.6 ||
    (JOBISH.test(new URL(feedUrl).pathname + new URL(feedUrl).search) &&
      roles >= titles.length * 0.8);
  return { items: jobFeed ? items : [], jobFeed, feed: true };
}
