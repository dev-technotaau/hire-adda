/**
 * A received email's HTML, made ready for its sandboxed frame.
 *
 * The site's Content-Security-Policy keeps images to a short list of hosts, and a
 * message's frame inherits it, so a sender's own images are blocked in the browser.
 * They load through our API instead (services/email-image.service.ts on the
 * backend), the way Gmail loads them through its own servers.
 */

/** The API address that loads an outside image, by the area the reader has access to. */
export const EMAIL_IMAGE_PATH = {
  inbox: '/api/proxy/super-admin/email/image',
  mailbox: '/api/proxy/super-admin/email/mailbox/image',
} as const;

type ImagePath = (typeof EMAIL_IMAGE_PATH)[keyof typeof EMAIL_IMAGE_PATH];

const OUTSIDE_URL = /^(?:https?:)?\/\//i;
const CSS_URL = /url\(\s*(['"]?)((?:https?:)?\/\/[^'")\s]+)\1\s*\)/gi;

const CACHE_SIZE = 30;
const cache = new Map<string, string>();

function rewrite(html: string, imagePath: ImagePath): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const proxied = (url: string) =>
    OUTSIDE_URL.test(url)
      ? `${imagePath}?url=${encodeURIComponent(url.startsWith('//') ? `https:${url}` : url)}`
      : url;
  const inCss = (css: string) =>
    css.replace(CSS_URL, (_, __, url: string) => `url("${proxied(url)}")`);

  doc.querySelectorAll('img[src]').forEach((el) => {
    el.setAttribute('src', proxied((el.getAttribute('src') ?? '').trim()));
  });
  doc.querySelectorAll('[background]').forEach((el) => {
    el.setAttribute('background', proxied((el.getAttribute('background') ?? '').trim()));
  });
  // Responsive alternatives would go straight to the sender: each img keeps its src.
  doc.querySelectorAll('[srcset]').forEach((el) => el.removeAttribute('srcset'));
  doc.querySelectorAll('[style]').forEach((el) => {
    el.setAttribute('style', inCss(el.getAttribute('style') ?? ''));
  });
  doc.querySelectorAll('style').forEach((el) => {
    el.textContent = inCss(el.textContent ?? '');
  });
  // A sender can't send the frame elsewhere, or change where its links point.
  doc.querySelectorAll('meta[http-equiv], base').forEach((el) => el.remove());
  return doc.documentElement.outerHTML;
}

/** The email's HTML with its outside images loading through our API. */
export function proxyEmailImages(html: string, imagePath: ImagePath): string {
  if (typeof DOMParser === 'undefined' || !html) return html;
  const key = `${imagePath}:${html}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const out = rewrite(html, imagePath);
  cache.set(key, out);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return out;
}
