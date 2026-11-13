'use client';

/**
 * When someone withdraws consent for analytics or marketing, the cookies and
 * browser storage that kind of tag left on this site go too (13 Nov 2026).
 * Before, the tags stopped loading but their cookies stayed until they
 * expired. Cookies another site set (on google.com, clarity.ms…) can't be
 * reached from here. The banner then reloads the page, so tags that already
 * ran stop (components/common/CookieConsent.tsx).
 *
 * Only the tags' own names, so nothing of Hire Adda's (sign-in, the consent
 * choice itself) is touched. Hire Adda's own tracking storage (`ha_trk`,
 * `ha_vid`) is cleared by lib/analytics/track.ts consentChanged.
 */

import Cookies from 'js-cookie';

/** What the analytics tags keep on this site */
const ANALYTICS: RegExp[] = [
  /^_ga($|_)/, // Google Analytics 4 (_ga, _ga_<id>)
  /^_gid$/, // Google Analytics (older)
  /^_gat/, // Google Analytics throttling
  /^_clck$/, // Microsoft Clarity
  /^_clsk$/,
  /^ph_/, // PostHog
  /^__ph_/,
  /^_cs_/, // Contentsquare
  /^AMCVS?_/, // Adobe Experience Cloud
  /^s_(cc|sq|fid|ppv|nr|ecid)$/, // Adobe Analytics
];

/** What the advertising tags keep on this site */
const MARKETING: RegExp[] = [
  /^_fbp$/, // Meta
  /^_fbc$/,
  /^_gcl_/, // Google Ads (_gcl_au, _gcl_aw, _gcl_ls…)
  /^_uetsid/, // Microsoft Advertising
  /^_uetvid/,
  /^_uetmsclkid/,
  /^li_fat_id$/, // LinkedIn
  /^li_giant$/,
  /^_rdt_/, // Reddit
  /^_twclid$/, // X
  /^_ttp$/, // TikTok
  /^_tt_enable_cookie$/,
  /^ttcsid/,
  /^_pin_unauth$/, // Pinterest
  /^_pinterest_ct/,
  /^_derived_epik$/,
  /^_epik$/,
  /^_scid/, // Snapchat
  /^_sctr$/,
  /^_schn$/,
];

/** The domains a cookie may have been set on: this host, and each parent above the top level */
function cookieDomains(): (string | undefined)[] {
  const parts = window.location.hostname.split('.');
  const out: (string | undefined)[] = [undefined];
  for (let i = 0; i < parts.length - 1; i++) out.push(`.${parts.slice(i).join('.')}`);
  return out;
}

/** Remove what the tags of the withdrawn kinds keep on this site */
export function clearWithdrawnTrackers(withdrawn: {
  analytics: boolean;
  marketing: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const patterns = [
    ...(withdrawn.analytics ? ANALYTICS : []),
    ...(withdrawn.marketing ? MARKETING : []),
  ];
  if (patterns.length === 0) return;
  const matches = (name: string) => patterns.some((p) => p.test(name));

  try {
    const names = document.cookie
      .split(';')
      .map((c) => c.split('=')[0]?.trim())
      .filter((n): n is string => Boolean(n));
    const domains = cookieDomains();
    for (const name of names) {
      if (!matches(name)) continue;
      for (const domain of domains)
        Cookies.remove(name, { path: '/', ...(domain ? { domain } : {}) });
    }
  } catch {
    // whatever can't be removed expires on its own
  }
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      for (const key of Object.keys(store)) if (matches(key)) store.removeItem(key);
    } catch {
      // storage unavailable
    }
  }
}
