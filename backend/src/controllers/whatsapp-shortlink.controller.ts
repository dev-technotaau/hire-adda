import type { Request, Response } from 'express';
import * as shortlink from '../services/whatsapp-shortlink.service';
import { BRAND_COLOR, BRAND_SHORT, escape, isBrowserRequest } from '../utils/pretty-page';
import { waShortLinkHits } from '../utils/whatsapp-metrics';

/**
 * GET (and HEAD) /l/:code — the public tracked-link redirect. No auth: these
 * are the links inside customer messages.
 *
 * The customer is sent on first and the click written after, so the redirect
 * never waits on the database. Only a person counts: WhatsApp's link-preview
 * fetcher, other previewers and scanners, scripts and HEAD probes are sent on
 * like anyone else and counted as nothing — the preview fetcher reads the link
 * with the recipient's token on it, so counting it credited the recipient with a
 * click they never made. A burst from one address, and a double tap, are not
 * written either (shouldRecordClick); the customer always reaches the page.
 *
 * `?r=` is the signed per-recipient token (see recipientToken); a tampered one
 * degrades to an anonymous click.
 */
export async function followShortLink(req: Request, res: Response): Promise<void> {
  let link: shortlink.ResolvedShortLink | null = null;
  try {
    link = await shortlink.lookupShortLink(String(req.params.code ?? ''));
  } catch {
    link = null;
  }
  // The scheme is re-checked here rather than trusted from storage: rows
  // written before the create schema pinned http(s) — or by any future writer —
  // must not be able to turn this public endpoint into a `javascript:` / `data:`
  // Location. A stored value that does not parse is a link we cannot honour.
  let target: string | null = null;
  if (link && !link.disabled) {
    try {
      if (/^https?:$/.test(new URL(link.targetUrl).protocol)) target = link.targetUrl;
    } catch {
      target = null;
    }
  }
  if (!link || !target) {
    const switchedOff = !!link?.disabled;
    waShortLinkHits.inc({ outcome: switchedOff ? 'disabled' : 'missing' });
    sendUnavailable(req, res, switchedOff);
    return;
  }

  // Every visit reaches us: a cached redirect would skip the count, and keep a
  // corrected or switched-off link going to the old address
  res.set('Cache-Control', 'no-store');
  res.redirect(302, target);

  const userAgent = req.get('user-agent') ?? null;
  if (!shortlink.isHumanClick(req.method, userAgent)) {
    waShortLinkHits.inc({ outcome: 'preview' });
    return;
  }
  const token = shortlink.readRecipientToken(req.query.r);
  const followed = link;
  void (async () => {
    const verdict = await shortlink.shouldRecordClick(req.ip, followed.code, token);
    waShortLinkHits.inc({ outcome: verdict === 'record' ? 'click' : verdict });
    if (verdict === 'record') {
      await shortlink.writeClick(followed, {
        recipientToken: token,
        ip: req.ip ?? null,
        userAgent,
      });
    }
  })().catch(() => {});
}

/** 404 for a code we never made, 410 for a link switched off: a page for a person, a line for a script. */
function sendUnavailable(req: Request, res: Response, switchedOff: boolean): void {
  const status = switchedOff ? 410 : 404;
  const title = switchedOff ? 'This link is no longer active' : 'This link does not exist';
  const detail = switchedOff
    ? 'The business has switched this link off. Reply to them on WhatsApp if you still need it.'
    : 'Check that the whole address was copied, or reply to the business on WhatsApp and ask for the link again.';
  res.set('Cache-Control', 'no-store');
  if (!isBrowserRequest(req)) {
    res.status(status).type('text/plain').send(title);
    return;
  }
  res
    .status(status)
    .type('html')
    .send(
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)} · ${escape(BRAND_SHORT)}</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #f6f7f9; color: #1f2933; padding: 16px; box-sizing: border-box; }
  main { max-width: 420px; background: #fff; border-radius: 16px; padding: 28px 24px;
    box-shadow: 0 1px 3px rgba(0,0,0,.08); text-align: center; }
  .brand { font-weight: 700; color: ${BRAND_COLOR}; letter-spacing: .02em; margin: 0 0 16px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { margin: 0; line-height: 1.5; color: #52606d; }
</style>
</head>
<body>
<main>
  <p class="brand">${escape(BRAND_SHORT)}</p>
  <h1>${escape(title)}</h1>
  <p>${escape(detail)}</p>
</main>
</body>
</html>`
    );
}
