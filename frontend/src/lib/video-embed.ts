/**
 * A video link as something a page can play (12 Nov 2026): YouTube links
 * play in YouTube's no-cookie player and Vimeo links in Vimeo's (with its
 * "do not track"). YouTube links may be watch, share (youtu.be), Shorts,
 * live or embed links. Any other http(s) link isn't embeddable, so the page
 * links to it instead.
 *
 * Until now a company page put the link itself in a frame. YouTube refuses
 * to be framed from a watch link, and the site's CSP allowed neither player,
 * so the video never played. Both players' hosts are now in the CSP
 * `frame-src` (proxy.ts) and may go full screen (next.config.ts
 * Permissions-Policy).
 *
 * No 'use client': the company page renders on the server.
 */

export type VideoEmbed =
  /** `id`: YouTube's or Vimeo's (YouTube's picture of it is at an address it gives) */
  | { kind: 'youtube' | 'vimeo'; id: string; embedUrl: string; watchUrl: string }
  | { kind: 'link'; watchUrl: string };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'youtube-nocookie.com', 'music.youtube.com']);
const VIMEO_HOSTS = new Set(['vimeo.com', 'player.vimeo.com']);

/** Where the video starts, in seconds: `t=90`, `t=90s`, `t=1m30s` or `start=90`. */
function startSeconds(url: URL): number | null {
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start');
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw) || null;
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return null;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return seconds || null;
}

function youtubeId(url: URL, host: string): string | null {
  if (host === 'youtu.be') return url.pathname.split('/')[1] || null;
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (url.pathname === '/watch') return url.searchParams.get('v');
  const [, first, second] = url.pathname.split('/');
  return ['embed', 'shorts', 'live', 'v'].includes(first ?? '') ? second || null : null;
}

/** The player for a video link; null for no link, or one that isn't http(s). */
export function videoEmbedOf(raw: string | null | undefined): VideoEmbed | null {
  if (!raw?.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const watchUrl = url.toString();

  const ytId = youtubeId(url, host);
  if (ytId && YOUTUBE_ID.test(ytId)) {
    const start = startSeconds(url);
    return {
      kind: 'youtube',
      id: ytId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}${start ? `?start=${start}` : ''}`,
      watchUrl,
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/123456789, vimeo.com/123456789/abc123 (an unlisted video's
    // hash), vimeo.com/channels/x/123456789, player.vimeo.com/video/123456789
    const parts = url.pathname.split('/').filter(Boolean);
    const at = parts.findIndex((p) => /^\d{5,12}$/.test(p));
    if (at !== -1) {
      const next = parts[at + 1];
      const hash =
        url.searchParams.get('h') ?? (next && /^[a-f0-9]{6,20}$/i.test(next) ? next : null);
      const query = new URLSearchParams({ dnt: '1', ...(hash ? { h: hash } : {}) });
      return {
        kind: 'vimeo',
        id: parts[at],
        embedUrl: `https://player.vimeo.com/video/${parts[at]}?${query.toString()}`,
        watchUrl,
      };
    }
  }

  return { kind: 'link', watchUrl };
}
