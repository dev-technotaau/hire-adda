import net from 'net';

/**
 * Links in posts: which are allowed, which to warn staff about, and the
 * videos that can play on the page (PLAN.md 5.5, 8).
 */

/** A web address people can open: http(s), a real host name, no sign-in details. */
export function webUrl(raw: string): URL | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  let url: URL;
  try {
    // "example.com/jobs" typed without its https://
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(host)) return null;
  return url;
}

/** The site a link goes to, as people know it ("careers.example.com"). */
export const siteOf = (url: URL): string => url.hostname.toLowerCase().replace(/^www\./, '');

/** Short links hide where they go */
const SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  'goo.gl',
  't.co',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'rebrand.ly',
  'rb.gy',
  'shorturl.at',
  'tiny.cc',
  'lnkd.in',
  'bl.ink',
  'v.gd',
  'soo.gd',
  's.id',
]);

/** Why staff should look at a link before posting it, or null. */
export function linkWarning(url: URL): string | null {
  const site = siteOf(url);
  if (SHORTENERS.has(site)) {
    return `${site} is a short link, so people can't see where it goes. Use the full link if you can.`;
  }
  if (site.split('.').some((part) => part.startsWith('xn--'))) {
    return `${site} uses letters that can look like another site's. Check it's the right one.`;
  }
  if (url.protocol === 'http:') {
    return `${site} isn't a secure (https) link. Use its https link if it has one.`;
  }
  return null;
}

// ── Videos ────────────────────────────────────────────────────────────

export interface VideoLink {
  kind: 'youtube' | 'vimeo';
  id: string;
  /** Vimeo's key for an unlisted video */
  hash: string | null;
  /** Seconds in */
  start: number | null;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
]);

function startSeconds(url: URL): number | null {
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start');
  if (!raw) return null;
  if (/^\d{1,6}s?$/.test(raw)) return parseInt(raw, 10) || null;
  const m = /^(?:(\d{1,2})h)?(?:(\d{1,3})m)?(?:(\d{1,5})s)?$/.exec(raw);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) || null;
}

/**
 * A YouTube or Vimeo link's video, or null. The same links as the website's
 * player takes (frontend/src/lib/video-embed.ts).
 */
export function videoLink(raw: string): VideoLink | null {
  const url = webUrl(raw);
  if (!url) return null;
  const host = siteOf(url);
  const path = url.pathname.split('/').filter(Boolean);

  let id: string | null = null;
  if (host === 'youtu.be') id = path[0] ?? null;
  else if (YOUTUBE_HOSTS.has(host)) {
    if (path[0] === 'watch') id = url.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(path[0] ?? '')) id = path[1] ?? null;
  }
  if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) {
    return { kind: 'youtube', id, hash: null, start: startSeconds(url) };
  }

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = path.findIndex((p) => /^\d{5,12}$/.test(p));
    if (at !== -1) {
      const next = path[at + 1];
      const hash =
        url.searchParams.get('h') ?? (next && /^[a-f0-9]{6,20}$/i.test(next) ? next : null);
      return { kind: 'vimeo', id: path[at], hash, start: null };
    }
  }
  return null;
}
