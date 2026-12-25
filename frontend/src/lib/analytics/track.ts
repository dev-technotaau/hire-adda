/**
 * Unified analytics facade.
 *
 *   import { analytics } from '@/lib/analytics/track';
 *
 *   analytics.pageView('/jobs/12345');
 *   analytics.track({ name: 'job_apply', props: { jobId: '12345', value: 0 } });
 *   analytics.track(
 *     { name: 'sign_up', props: { method: 'email', role: 'CANDIDATE' } },
 *     { dedupeKey: `sign_up:${user.id}`, userData: { email } },
 *   );
 *   analytics.identify({ userId: 'u_42', role: 'CANDIDATE' });
 *
 * Each call fans the event out to Hire Adda's own record
 * (lib/analytics/first-party.ts → /super-admin/conversions) and to every
 * loaded provider, in that provider's idiomatic shape (gtag('event', …),
 * fbq('track', …), clarity('event', …), posthog.capture(…), etc.).
 *
 * Conversion tracking (12 Nov 2026):
 * - Conversions go to the ad platforms as conversions: Google Ads (the
 *   labels staff set), Meta with an event id the API's Conversions API copy
 *   shares (`dedupeKey`), LinkedIn and X by the ids staff set, and the
 *   standard events of TikTok, Reddit, Pinterest, Quora, Microsoft and Snap
 *   (lib/analytics/catalog.ts).
 * - A conversion the API records itself (sign-up, payment, job posted…) goes
 *   to GA4 from the API when staff leave that on, so the browser leaves it
 *   out of GA4 and it counts once.
 * - Funnel steps and form events are Hire Adda's and the analytics tools'
 *   only: no ad platform gets them.
 * - Third-party tags see a page's address without tokens, emails or phone
 *   numbers (`safeLocation`), and nothing on the staff consoles or pages
 *   whose address carries an access token.
 *
 * **Hard rule: this module never throws.** Analytics failures must not
 * surface as user-facing errors. Every provider call is wrapped in
 * `safe(() => …)` so a missing global or a TypeError inside a third-party
 * SDK can never bubble out.
 *
 * **Consent-aware**: providers whose buckets are denied are skipped at
 * the facade level too — even if the global somehow exists (e.g. injected
 * by GTM rules outside our control). This is belt-and-braces alongside
 * the script-level gates in each `<XPixel>` component.
 */
import type { AnalyticsEvent, EventPropValue, IdentifyTraits } from './types';
import {
  CONSENT_VERSION,
  hasAnalyticsConsent,
  hasMarketingConsent,
  readConsent,
  type ConsentPrefs,
} from './consent';
import { clearTrackingStorage, newId, safeLocation, touchVisit } from './attribution';
import {
  ANALYTICS_ONLY,
  CONVERSION_EVENTS,
  FIRST_PARTY_ONLY,
  INTERNAL_EVENTS,
  META_EVENTS,
  META_STANDARD,
  PINTEREST_EVENTS,
  QUORA_EVENTS,
  REDDIT_EVENTS,
  SERVER_CONVERSIONS,
  SNAP_EVENTS,
  TIKTOK_EVENTS,
  conversionEventId,
} from './catalog';
import { firstPartyPageView, flushFirstParty, sendFirstParty } from './first-party';
import { isHeatmapPreview, isNoTrackPath } from './no-track-path';
import { keepVisit, pageShown } from './page-tracker';
import {
  loadTrackingConfig,
  tagEnabled,
  trackingConfig,
  type TrackingConfig,
} from './tracking-config';

const isBrowser = typeof window !== 'undefined';

function safe(fn: () => void): void {
  if (!isBrowser) return;
  try {
    fn();
  } catch {
    // Analytics failures are never user-facing.
  }
}

/**
 * Third-party tags stay off the staff consoles, pages whose address carries a
 * token, and the visitor analytics' heatmap preview (the console framing a page)
 */
const thirdPartyAllowed = () =>
  isBrowser && !isNoTrackPath(window.location.pathname) && !isHeatmapPreview();

/**
 * Debug mode, for checking a tag setup: `?ha_debug=1` on any page logs every
 * event and page view this tab sends, and to which tags; `?ha_debug=0` stops it.
 */
function debugOn(): boolean {
  if (!isBrowser) return false;
  try {
    const q = new URLSearchParams(window.location.search).get('ha_debug');
    if (q === '1') window.sessionStorage.setItem('ha_track_debug', '1');
    if (q === '0') window.sessionStorage.removeItem('ha_track_debug');
    return window.sessionStorage.getItem('ha_track_debug') === '1';
  } catch {
    return false;
  }
}

function debugLog(what: string, detail: Record<string, unknown>): void {
  if (debugOn()) console.info(`[ha-track] ${what}`, detail);
}

export interface TrackOptions {
  /**
   * `<event>:<record id>`, the key the API records the same conversion
   * under (e.g. `sign_up:<user id>`): the ad platforms get the same event
   * id from both, and count it once.
   */
  dedupeKey?: string;
  /** The funnel or form it belongs to, or what it is about (a lead's kind) */
  subject?: string;
  step?: string;
  stepIndex?: number;
  value?: number;
  currency?: string;
  /**
   * The person's contact details, for Google Ads enhanced conversions only
   * (marketing consent and staff's switch; Google's tag hashes them). Never
   * kept or sent anywhere else.
   */
  userData?: { email?: string | null; phone?: string | null };
  /** What is being bought (checkout, purchase): GA4 and GTM ecommerce items, Meta and TikTok contents */
  items?: { id: string; name: string; price: number; quantity: number }[];
}

type Params = Record<string, string | number | boolean | string[]>;

function cleanParams(props: Record<string, unknown> | undefined): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === 'string') as string[];
  }
  return out;
}

/** The subject and step under the names each event's readers expect */
function subjectParams(name: string, opts: TrackOptions): Params {
  const out: Params = {};
  if (name === 'funnel_step') {
    if (opts.subject) out.funnel = opts.subject;
    if (opts.step) out.step = opts.step;
    if (opts.stepIndex !== undefined) out.step_index = opts.stepIndex;
  } else if (name.startsWith('form_')) {
    if (opts.subject) out.form_id = opts.subject;
  } else if (name === 'generate_lead') {
    if (opts.subject) out.lead_type = opts.subject;
  } else if (opts.subject) {
    out.subject = opts.subject;
  }
  return out;
}

// =====================================================================
// Page-view fan-out
// =====================================================================

let previousLocation: string | undefined;

function pageView(path: string, title?: string): void {
  if (!isBrowser) return;
  debugLog(`page ${path}`, {
    analytics: hasAnalyticsConsent(),
    marketing: hasMarketingConsent(),
    thirdParty: thirdPartyAllowed(),
  });
  // Hire Adda's own record: the visit goes on (or starts), and its source is
  // kept; then the page view itself (visitor analytics: lib/analytics/page-tracker.ts)
  safe(() => firstPartyPageView(path));
  safe(() => pageShown(path));
  if (!thirdPartyAllowed()) return;

  const location = safeLocation();
  const referrer =
    previousLocation ?? (document.referrer ? safeLocation(document.referrer) : undefined);
  previousLocation = location;

  // ─── Analytics-bucket providers ───────────────────────────────────
  if (hasAnalyticsConsent()) {
    // GA4 — a page_view for each page shown after the first (the tag's own
    // config sends the first). The address is the safe one.
    safe(() => {
      const gaId = process.env.NEXT_PUBLIC_GA_ID;
      if (!gaId || !window.gtag || !tagEnabled('ga4')) return;
      const counted = (window as unknown as { __haGaFirstPath?: string }).__haGaFirstPath;
      if (counted === path) {
        (window as unknown as { __haGaFirstPath?: string }).__haGaFirstPath = undefined;
        return;
      }
      window.gtag('event', 'page_view', {
        send_to: gaId,
        // Debug mode: GA4's DebugView shows this tab's hits
        ...(debugOn() ? { debug_mode: true } : {}),
        page_location: location,
        page_path: path,
        page_title: title,
        ...(referrer ? { page_referrer: referrer } : {}),
      });
    });
    // GTM — push a `page_view` event for tags listening via dataLayer.
    safe(() => {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: 'page_view',
        page_path: path,
        page_location: location,
        page_title: title,
        page_referrer: referrer,
      });
    });
    // Microsoft Clarity — `set` for current-page metadata, `event` for SPA hop.
    safe(() => {
      if (window.clarity && tagEnabled('clarity')) {
        window.clarity('set', 'page_path', path);
        window.clarity('event', 'spa_page_view');
      }
    });
    // Contentsquare UXA (Hotjar's successor) — pushes the SPA hop
    // onto the command queue. The SDK auto-captures hashchange but
    // pushState/replaceState navigations need an explicit beacon.
    safe(() => {
      if (!tagEnabled('contentsquare')) return;
      window._uxa = window._uxa || [];
      window._uxa.push(['trackPageview', path]);
    });
    // PostHog — auto-page-views are usually on by default, but capturing
    // the SPA hop explicitly keeps recordings + funnels accurate.
    safe(() => {
      if (tagEnabled('posthog')) window.posthog?.capture?.('$pageview', { $current_url: location });
    });
    // Adobe Launch — call _satellite.track on SPA hops.
    safe(() => {
      if (tagEnabled('adobe')) window._satellite?.track?.('page_view', { path });
    });
  } else if (window.__haPosthogCookieless) {
    // No analytics consent: PostHog without cookies counts the page (13 Nov 2026)
    safe(() => {
      if (tagEnabled('posthog')) window.posthog?.capture?.('$pageview', { $current_url: location });
    });
  }

  // ─── Marketing-bucket providers ───────────────────────────────────
  if (hasMarketingConsent()) {
    // Meta's own history tracking is off (FacebookPixel sets
    // fbq.disablePushState), so this is the one PageView per page
    safe(() => {
      if (!window.fbq || !tagEnabled('meta')) return;
      // The pixel's loader counted this page already
      const w = window as unknown as { __haFbFirstPath?: string };
      if (w.__haFbFirstPath === path) {
        w.__haFbFirstPath = undefined;
        return;
      }
      window.fbq('track', 'PageView');
    });
    safe(() => {
      if (tagEnabled('linkedin')) window.lintrk?.('track');
    });
    safe(() => {
      if (tagEnabled('pinterest')) window.pintrk?.('page');
    });
    safe(() => {
      if (tagEnabled('reddit')) window.rdt?.('track', 'PageVisit');
    });
    // X: its base tag counts the page on load (`twq('config')`); the old
    // `tw-page_view` call named no real event and is gone.
    // TikTok has both function-style and object-style exposures depending on
    // loader version; cover both.
    safe(() => {
      const tt = window.ttq;
      if (!tt || !tagEnabled('tiktok')) return;
      if (typeof tt === 'function') (tt as (...a: unknown[]) => void)('page');
      else if (typeof tt === 'object' && tt.page) tt.page();
    });
    safe(() => {
      if (tagEnabled('quora')) window.qp?.('track', 'ViewContent');
    });
    // Microsoft UET counts page changes itself (enableAutoSpaTracking in
    // BingUET); the old custom "page / view" event doubled them and is gone.
    safe(() => {
      if (tagEnabled('snap')) window.snaptr?.('track', 'PAGE_VIEW');
    });
  }
}

// =====================================================================
// Event fan-out
// =====================================================================

/**
 * Send one event: to Hire Adda's own record, then to every provider the
 * consent allows, under the name each understands (lib/analytics/catalog.ts).
 */
function track(event: AnalyticsEvent, opts: TrackOptions = {}): void {
  if (!isBrowser) return;
  const { name, props } = event as { name: string; props?: Record<string, EventPropValue> };
  const params = cleanParams(props);
  const value =
    opts.value ??
    (typeof params.value === 'number'
      ? params.value
      : typeof params.valueInr === 'number'
        ? params.valueInr
        : undefined);

  // ─── Hire Adda's own record ───────────────────────────────────────
  safe(() =>
    sendFirstParty({
      name,
      subject: opts.subject,
      step: opts.step,
      stepIndex: opts.stepIndex,
      value,
      currency: value !== undefined ? (opts.currency ?? 'INR') : undefined,
      props: params,
      id: newId(),
    }),
  );
  if (FIRST_PARTY_ONLY.has(name) || !thirdPartyAllowed()) return;

  // A conversion waits for the tag settings (labels, which copy GA4 counts)
  // and its event id; anything else goes now
  if (CONVERSION_EVENTS.has(name) || opts.dedupeKey) {
    void (async () => {
      const [config, eventId] = await Promise.all([
        loadTrackingConfig(),
        opts.dedupeKey ? conversionEventId(opts.dedupeKey) : Promise.resolve(null),
      ]);
      fanOut(name, params, value, opts, config, eventId ?? newId());
    })().catch(() => undefined);
  } else {
    fanOut(name, params, value, opts, trackingConfig(), null);
  }
}

function fanOut(
  name: string,
  props: Params,
  value: number | undefined,
  opts: TrackOptions,
  config: TrackingConfig | null,
  eventId: string | null,
): void {
  const server = SERVER_CONVERSIONS.has(name);
  const conversion = CONVERSION_EVENTS.has(name);
  const internal = INTERNAL_EVENTS.has(name);
  // What it is worth to GA4 and the ad platforms: what was paid, else the
  // value staff gave this conversion (never kept as money in Hire Adda's record)
  const adValue = value ?? (conversion ? config?.values?.[name] : undefined);
  const currency = adValue !== undefined ? (opts.currency ?? 'INR') : undefined;
  const params: Params = {
    ...props,
    ...subjectParams(name, opts),
    ...(adValue !== undefined ? { value: adValue } : {}),
    ...(currency ? { currency } : {}),
  };
  const gaCountedByServer = server && Boolean(config?.ga4ServerEvents);
  const transactionId =
    name === 'purchase' && opts.dedupeKey ? opts.dedupeKey.replace(/^purchase:/, '') : undefined;
  const items = opts.items?.map((i) => ({
    item_id: i.id,
    item_name: i.name,
    price: i.price,
    quantity: i.quantity,
  }));
  debugLog(`event ${name}`, {
    params,
    eventId,
    items,
    analytics: hasAnalyticsConsent(),
    marketing: hasMarketingConsent(),
    gaFromApi: gaCountedByServer,
    googleAdsLabel: config?.googleAds?.labels[name] ?? null,
    metaEvent: META_EVENTS[name] ?? name,
    adPlatforms: !internal && !ANALYTICS_ONLY.has(name),
  });

  // ─── Analytics-bucket providers ───────────────────────────────────
  if (hasAnalyticsConsent()) {
    safe(() => {
      const gaId = process.env.NEXT_PUBLIC_GA_ID;
      if (!gaId || !window.gtag || !tagEnabled('ga4') || gaCountedByServer) return;
      window.gtag('event', name, {
        ...params,
        send_to: gaId,
        ...(debugOn() ? { debug_mode: true } : {}),
        ...(transactionId ? { transaction_id: transactionId } : {}),
        ...(items ? { items } : {}),
      });
    });
    safe(() => {
      window.dataLayer = window.dataLayer || [];
      // GA4 ecommerce in GTM: clear the last one, then this one's object
      if (items) window.dataLayer.push({ ecommerce: null });
      window.dataLayer.push({
        event: name,
        ...params,
        ...(eventId ? { event_id: eventId } : {}),
        ...(conversion ? { ha_conversion: true } : {}),
        // GA4 tags in GTM should skip these: the API sends them to GA4
        ...(gaCountedByServer ? { ha_counted_by_server: true } : {}),
        ...(items
          ? {
              ecommerce: {
                ...(transactionId ? { transaction_id: transactionId } : {}),
                ...(adValue !== undefined ? { value: adValue, currency } : {}),
                items,
              },
            }
          : {}),
      });
    });
    safe(() => {
      if (!window.clarity || !tagEnabled('clarity')) return;
      window.clarity('event', name);
      // Keep the recordings of sessions that converted, and label funnels
      if (conversion) {
        window.clarity('upgrade', name);
        window.clarity('set', 'conversion', name);
      }
      if (name === 'funnel_step' && opts.subject && opts.step) {
        window.clarity('set', `funnel_${opts.subject}`, opts.step);
      }
      if (name === 'form_error' && opts.subject) window.clarity('set', 'form_error', opts.subject);
    });
    safe(() => {
      if (!tagEnabled('contentsquare')) return;
      // Contentsquare custom event — the `trackPageEvent` command
      // surfaces in the workspace's "Behaviour" reports.
      window._uxa = window._uxa || [];
      window._uxa.push(['trackPageEvent', name]);
    });
    safe(() => {
      if (tagEnabled('posthog')) window.posthog?.capture?.(name, params);
    });
    safe(() => {
      if (tagEnabled('adobe')) window._satellite?.track?.(name, params);
    });
  } else if (window.__haPosthogCookieless) {
    // No analytics consent: PostHog without cookies counts the event, nobody identified
    safe(() => {
      if (tagEnabled('posthog')) window.posthog?.capture?.(name, params);
    });
  }

  // ─── Marketing-bucket providers ───────────────────────────────────
  // Funnel steps, form events and the analytics-only events never reach an ad platform
  if (!hasMarketingConsent() || internal || ANALYTICS_ONLY.has(name)) return;

  // Google Ads: a conversion with a label staff set
  safe(() => {
    const ads = config?.googleAds;
    const label = ads?.labels[name];
    if (!ads || !label || !window.gtag || !tagEnabled('google_ads')) return;
    if (ads.enhanced && opts.userData && (opts.userData.email || opts.userData.phone)) {
      window.gtag('set', 'user_data', {
        ...(opts.userData.email ? { email: opts.userData.email.trim().toLowerCase() } : {}),
        ...(opts.userData.phone ? { phone_number: normalisePhone(opts.userData.phone) } : {}),
      });
    }
    window.gtag('event', 'conversion', {
      send_to: `${ads.id}/${label}`,
      ...(adValue !== undefined ? { value: adValue, currency } : {}),
      transaction_id: transactionId ?? eventId ?? undefined,
    });
  });

  // Meta: the same event id as the API's Conversions API copy
  safe(() => {
    if (!window.fbq || !tagEnabled('meta')) return;
    // The API sends it and the page can't make the same id: leave it to the API
    if (server && config?.metaServerEvents && !opts.dedupeKey) return;
    const metaName = META_EVENTS[name] ?? name;
    const metaParams: Record<string, unknown> = {
      ...props,
      ...(adValue !== undefined && currency ? { value: adValue, currency } : {}),
      ...(opts.items?.length
        ? {
            content_type: 'product',
            content_ids: opts.items.map((i) => i.id),
            contents: opts.items.map((i) => ({
              id: i.id,
              quantity: i.quantity,
              item_price: i.price,
            })),
            num_items: opts.items.reduce((s, i) => s + i.quantity, 0),
          }
        : {}),
    };
    const options = eventId ? { eventID: eventId } : undefined;
    if (META_STANDARD.has(metaName)) window.fbq('track', metaName, metaParams, options);
    else window.fbq('trackCustom', metaName, metaParams, options);
  });

  // LinkedIn: a conversion id staff set
  safe(() => {
    const id = config?.linkedin[name];
    if (id && window.lintrk && tagEnabled('linkedin')) {
      window.lintrk('track', { conversion_id: Number(id) });
    }
  });

  safe(() => {
    if (!window.pintrk || !tagEnabled('pinterest')) return;
    const pin = PINTEREST_EVENTS[name];
    const pinParams = { ...params, ...(eventId ? { event_id: eventId } : {}) };
    if (pin) window.pintrk('track', pin, pinParams);
    else window.pintrk('track', 'custom', { event_name: name, ...pinParams });
  });

  safe(() => {
    if (!window.rdt || !tagEnabled('reddit')) return;
    const r = REDDIT_EVENTS[name];
    const rParams = { ...params, ...(eventId ? { conversionId: eventId } : {}) };
    if (r) window.rdt('track', r, rParams);
    else window.rdt('track', 'Custom', { customEventName: name, ...rParams });
  });

  // X: an event id staff set (tw-xxxxx-yyyyy)
  safe(() => {
    const id = config?.x[name];
    if (!id || !window.twq || !tagEnabled('x')) return;
    window.twq('event', id, {
      ...(value !== undefined ? { value, currency } : {}),
      ...(eventId ? { conversion_id: eventId } : {}),
    });
  });

  safe(() => {
    const tt = window.ttq;
    if (!tt || !tagEnabled('tiktok')) return;
    const ttName = TIKTOK_EVENTS[name] ?? name;
    const ttOptions = eventId ? { event_id: eventId } : undefined;
    const ttParams: Record<string, unknown> = {
      ...params,
      ...(opts.items?.length
        ? {
            content_type: 'product',
            contents: opts.items.map((i) => ({
              content_id: i.id,
              content_name: i.name,
              quantity: i.quantity,
              price: i.price,
            })),
          }
        : {}),
    };
    if (typeof tt === 'function') {
      (tt as (...a: unknown[]) => void)('track', ttName, ttParams, ttOptions);
    } else if (typeof tt === 'object' && tt.track) {
      (tt.track as (e: string, p?: Record<string, unknown>, o?: Record<string, unknown>) => void)(
        ttName,
        ttParams,
        ttOptions,
      );
    }
  });

  safe(() => {
    if (!window.qp || !tagEnabled('quora')) return;
    const q = QUORA_EVENTS[name];
    if (q) window.qp('track', q);
    else window.qp('track', 'Generic', { event_name: name });
  });

  // Microsoft Advertising (UET): a custom event, the conversion goals match the action
  safe(() => {
    const uet = window.uetq;
    if (!uet || !tagEnabled('bing')) return;
    (uet as { push: (...a: unknown[]) => void }).push('event', name, {
      event_category: conversion ? 'conversion' : 'engagement',
      ...(opts.subject ? { event_label: opts.subject } : {}),
      ...(value !== undefined ? { revenue_value: value, currency } : {}),
    });
  });

  safe(() => {
    if (!window.snaptr || !tagEnabled('snap')) return;
    const s = SNAP_EVENTS[name];
    const sParams = { ...params, ...(eventId ? { client_dedup_id: eventId } : {}) };
    if (s) window.snaptr('track', s, sParams);
    else window.snaptr('track', 'CUSTOM_EVENT_1', { event_name: name, ...sParams });
  });
}

/** E.164 for an Indian number given without its country code */
function normalisePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}

// =====================================================================
// Identify fan-out
// =====================================================================

function identify(traits: IdentifyTraits): void {
  if (!isBrowser || !thirdPartyAllowed()) return;

  // ─── Analytics-bucket providers ───────────────────────────────────
  if (hasAnalyticsConsent()) {
    safe(() => {
      // GA4 user_id — links sessions across devices once the user logs in.
      const gaId = process.env.NEXT_PUBLIC_GA_ID;
      if (gaId && window.gtag && tagEnabled('ga4')) {
        window.gtag('config', gaId, { user_id: traits.userId, send_page_view: false });
        if (traits.role) window.gtag('set', 'user_properties', { role: traits.role });
      }
    });
    safe(() => {
      // GTM — push to dataLayer so tag rules can react.
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: 'identify',
        user_id: traits.userId,
        user_role: traits.role,
      });
    });
    safe(() => {
      if (window.clarity && tagEnabled('clarity')) {
        window.clarity('identify', traits.userId);
        if (traits.role) window.clarity('set', 'role', traits.role);
      }
    });
    safe(() => {
      if (!tagEnabled('contentsquare')) return;
      // Contentsquare identify — slot 1 is reserved for the visitor's
      // application user-id in our workspace conventions; subsequent
      // slots carry the high-cardinality traits. `setCustomVariable`
      // takes (slot, name, value, scope) where scope='visitor' makes
      // the value persist across sessions (required for cohort
      // segmentation in Contentsquare reports).
      window._uxa = window._uxa || [];
      window._uxa.push(['setCustomVariable', 1, 'user_id', traits.userId, 'visitor']);
      if (traits.role) window._uxa.push(['setCustomVariable', 2, 'role', traits.role, 'visitor']);
      if (traits.city) window._uxa.push(['setCustomVariable', 3, 'city', traits.city, 'visitor']);
      if (traits.state)
        window._uxa.push(['setCustomVariable', 4, 'state', traits.state, 'visitor']);
    });
    safe(() => {
      if (!tagEnabled('posthog')) return;
      window.posthog?.identify?.(traits.userId, {
        role: traits.role,
        city: traits.city,
        state: traits.state,
        ...(traits.custom ?? {}),
      });
    });
  }

  // ─── Marketing-bucket providers ───────────────────────────────────
  if (hasMarketingConsent()) {
    safe(() => {
      // Facebook Advanced Matching — hashed email / phone improves match
      // rate but is only used when caller already hashed them.
      if (!tagEnabled('meta')) return;
      const am: Record<string, unknown> = {};
      if (traits.emailSha256) am.em = traits.emailSha256;
      if (traits.phoneSha256) am.ph = traits.phoneSha256;
      if (traits.firstName) am.fn = traits.firstName.toLowerCase();
      // The same hashed id the API's Conversions API copy sends
      if (traits.externalIdSha256) am.external_id = traits.externalIdSha256;
      if (Object.keys(am).length > 0) window.fbq?.('init', process.env.NEXT_PUBLIC_FB_PIXEL_ID, am);
    });
    safe(() => {
      // Microsoft Advertising enhanced conversions: hashed email and phone
      const uet = window.uetq;
      if (!uet || !tagEnabled('bing') || (!traits.emailSha256 && !traits.phoneSha256)) return;
      (uet as { push: (...a: unknown[]) => void }).push('set', {
        pid: {
          ...(traits.emailSha256 ? { em: traits.emailSha256 } : {}),
          ...(traits.phoneSha256 ? { ph: traits.phoneSha256 } : {}),
        },
      });
    });
    safe(() => {
      // TikTok identify
      const tt = window.ttq;
      if (!tt || typeof tt !== 'object' || !tt.identify || !tagEnabled('tiktok')) return;
      tt.identify({
        email: traits.emailSha256,
        phone_number: traits.phoneSha256,
        external_id: traits.userId,
      });
    });
  }
}

/**
 * Reset all provider session state — call on logout so the next visitor
 * on the same device isn't attributed to the previous user.
 */
function reset(): void {
  safe(() => window.posthog?.reset?.());
  safe(() => {
    const gaId = process.env.NEXT_PUBLIC_GA_ID;
    if (gaId) window.gtag?.('config', gaId, { user_id: null, send_page_view: false });
  });
  safe(() => flushFirstParty());
  // Most pixel providers don't expose a reset; we just stop calling identify().
}

// =====================================================================
// Consent
// =====================================================================

/** Consent Mode v2 signals for Google's tags */
export function googleConsentState(prefs: Pick<ConsentPrefs, 'analytics' | 'marketing'>) {
  const a = prefs.analytics ? 'granted' : 'denied';
  const m = prefs.marketing ? 'granted' : 'denied';
  return {
    analytics_storage: a,
    ad_storage: m,
    ad_user_data: m,
    ad_personalization: m,
  } as const;
}

/**
 * The cookie banner saved a choice: Google's tags hear it (Consent Mode),
 * Hire Adda keeps the choice (how many agree to what), and what the visit
 * stores follows it.
 */
function consentChanged(prefs?: Pick<ConsentPrefs, 'analytics' | 'marketing'>): void {
  if (!isBrowser) return;
  const choice = prefs ?? readConsent();
  safe(() => window.gtag?.('consent', 'update', googleConsentState(choice)));
  safe(() => {
    if (!choice.analytics && !choice.marketing) clearTrackingStorage();
    else touchVisit(window.location.pathname);
    keepVisit();
  });
  safe(() =>
    sendFirstParty({
      name: 'consent_update',
      id: newId(),
      // The Cookie Policy the choice was made under: the record of what was agreed to
      props: { analytics: choice.analytics, marketing: choice.marketing, version: CONSENT_VERSION },
    }),
  );
  safe(() => flushFirstParty());
}

export const analytics = {
  pageView,
  track,
  identify,
  reset,
  consentChanged,
};

export type Analytics = typeof analytics;
