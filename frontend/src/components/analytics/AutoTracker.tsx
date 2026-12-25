'use client';

/**
 * Site-wide tracking that needs no code on each page (conversion tracking,
 * 12 Nov 2026):
 *
 * - Every form: started (the first thing typed or picked: being put in a box
 *   by the page isn't it), sent, and left unfinished (the page changed or
 *   closed after it was started and before it went through), with the name of
 *   the last field they were in, never what was typed.
 *   A form is named by `data-track-form="<id>"` (then the page reports its
 *   result: lib/analytics/funnel.ts `formSucceeded` / `formFailed`), else by
 *   its id or name and the page. `data-track="off"` and search boxes are left out.
 * - Every call (`tel:`), WhatsApp (wa.me, api.whatsapp.com) and email
 *   (`mailto:`) link, with where on the site it was, never the number or
 *   address. Calling, WhatsApping or emailing Hire Adda (its own numbers and
 *   @hireadda.in), or a recruiter from a job, is a conversion; the WhatsApp
 *   channel is one of its own; a share link (no number or address) is a
 *   share; contacting someone else in the product (an employer calling a
 *   candidate, a vendor) is counted but never sent to an ad platform. A link
 *   or its section can say who it reaches with `data-track-target`.
 * - Buttons and links marked `data-track-cta="<name>"`, and links to other sites.
 * - Nothing clicked inside `data-track-off`: community posts count their own
 *   taps, which are never kept against an account (30 Nov 2026).
 *
 * Renders nothing. Off on the staff consoles and the staff sign-in.
 */

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { analytics } from '@/lib/analytics/track';
import { labelOf } from '@/lib/analytics/element-label';
import { allFormStates, clearFormStates, formState } from '@/lib/analytics/form-state';
import { flushFirstParty } from '@/lib/analytics/first-party';
import { stableIdOf } from '@/lib/analytics/stable-id';
import { EMPLOYER_HELPLINE, GENERIC_HELPLINE, WHATSAPP_SUPPORT } from '@/constants/support';

const STAFF_PREFIXES = ['/super-admin', '/admin', '/portal'];
const FIELD = 'input, select, textarea, [contenteditable="true"]';
/** A field that is picked from, not typed in: a dropdown's button (ui/Select), a choice, a switch */
const PICKER =
  '[data-field], [aria-pressed], [role="combobox"], [role="option"], [role="radio"], [role="checkbox"], [role="switch"]';
const WHATSAPP =
  /^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|web\.whatsapp\.com)\/|^whatsapp:/i;

/** A number's last ten digits: the same number however it's written */
const digitsOf = (value: string) => value.replace(/\D/g, '').slice(-10);
/** Hire Adda's own numbers: reaching them is a conversion */
const OWN_NUMBERS = new Set(
  [GENERIC_HELPLINE.href, EMPLOYER_HELPLINE.href, WHATSAPP_SUPPORT.href, WHATSAPP_SUPPORT.telHref]
    .map(digitsOf)
    .filter(Boolean),
);

type Channel = 'call' | 'whatsapp' | 'email';
interface LinkKind {
  channel: Channel;
  kind: 'contact' | 'channel' | 'share';
  /** hireadda, hr, channel, candidate, vendor, company, share or other */
  target: string;
}

/** Who a link reaches, when there is no `data-track-target` */
function targetByPath(path: string): string {
  if (/^\/(jobs|candidate\/jobs)(\/|$)/.test(path)) return 'hr';
  if (/^\/vendors(\/|$)/.test(path)) return 'vendor';
  if (/^\/(company|companies)(\/|$)/.test(path)) return 'company';
  if (/^\/employer(\/|$)/.test(path)) return 'candidate';
  return 'other';
}

/** What a call, WhatsApp or email link is; null for any other link */
function classifyLink(link: Element, href: string, path: string): LinkKind | null {
  let channel: Channel;
  let digits = '';
  let address = '';
  if (/^tel:/i.test(href)) {
    channel = 'call';
    digits = digitsOf(href.slice(4));
  } else if (/^mailto:/i.test(href)) {
    channel = 'email';
    try {
      address = decodeURIComponent(href.slice(7).split('?')[0]).trim().toLowerCase();
    } catch {
      address = href.slice(7).split('?')[0].trim().toLowerCase();
    }
  } else {
    let url: URL;
    try {
      url = new URL(href, window.location.href);
    } catch {
      return null;
    }
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'whatsapp.com' && url.pathname.startsWith('/channel/')) {
      return { channel: 'whatsapp', kind: 'channel', target: 'channel' };
    }
    if (host === 'chat.whatsapp.com')
      return { channel: 'whatsapp', kind: 'channel', target: 'group' };
    if (host === 'wa.me') digits = digitsOf(url.pathname);
    else if (
      host === 'api.whatsapp.com' ||
      host === 'web.whatsapp.com' ||
      url.protocol === 'whatsapp:'
    ) {
      digits = digitsOf(url.searchParams.get('phone') ?? '');
    } else return null;
    channel = 'whatsapp';
  }
  // No one's number or address: a share link
  if (channel === 'email' ? !address : !digits) return { channel, kind: 'share', target: 'share' };
  const own = channel === 'email' ? address.endsWith('@hireadda.in') : OWN_NUMBERS.has(digits);
  const explicit = link.closest('[data-track-target]')?.getAttribute('data-track-target');
  return { channel, kind: 'contact', target: explicit || (own ? 'hireadda' : targetByPath(path)) };
}

/** Reaching Hire Adda, or a recruiter from a job, is a conversion */
const CONVERSION_TARGETS = new Set(['hireadda', 'hr']);
const CONTACT_EVENT = {
  call: 'call_click',
  whatsapp: 'whatsapp_click',
  email: 'email_click',
} as const;

const isStaffPath = (path: string) =>
  STAFF_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/** Where on the page: the closest landmark */
function placeOf(el: Element): string {
  const region = el.closest('header, footer, nav, aside, main, [data-track-area]');
  return region?.getAttribute('data-track-area') ?? region?.tagName.toLowerCase() ?? 'page';
}

/** A form's id for the reports, or null for one that isn't counted */
function formIdOf(
  form: HTMLFormElement | Element,
  path: string,
): { id: string; managed: boolean } | null {
  if (form.getAttribute('data-track') === 'off') return null;
  const named = form.getAttribute('data-track-form');
  if (named) return { id: named.slice(0, 64), managed: true };
  if (form.getAttribute('role') === 'search' || form.querySelector('input[type="search"]'))
    return null;
  const own = (form.getAttribute('id') || form.getAttribute('name') || '')
    .replace(/[^\w-]/g, '')
    .slice(0, 30);
  const page = path.split('/').filter(Boolean).slice(0, 2).join('/') || 'home';
  const id = `${page.replace(/[^\w/-]/g, '')}${own ? `#${own}` : ''}`
    .replace(/\//g, '.')
    .slice(0, 64);
  return { id: id.replace(/^[^A-Za-z0-9]+/, '') || 'form', managed: false };
}

function fieldName(el: Element): string | null {
  const name =
    el.getAttribute('name') ||
    el.getAttribute('data-field') ||
    stableIdOf(el) ||
    el.getAttribute('type') ||
    el.tagName;
  return name ? name.replace(/[^\w.-]/g, '').slice(0, 40) || null : null;
}

/** Forms started on this page and not finished: report them as left */
function reportAbandons(): void {
  for (const [id, state] of allFormStates()) {
    if (!state.startedAt || state.abandoned || state.succeeded) continue;
    // A form the page doesn't name is done once it's sent
    if (!state.managed && state.submits > 0) continue;
    state.abandoned = true;
    analytics.track(
      {
        name: 'form_abandon',
        props: {
          ...(state.lastField ? { lastField: state.lastField } : {}),
          submits: state.submits,
          errors: state.errors,
          ms: Math.round(performance.now() - state.startedAt),
        },
      },
      { subject: id },
    );
  }
}

export default function AutoTracker() {
  const pathname = usePathname();
  const pathRef = useRef(pathname);

  // A new page: forms left on the last one are counted as left
  useEffect(() => {
    if (pathRef.current !== pathname) {
      reportAbandons();
      clearFormStates();
      pathRef.current = pathname;
    }
  }, [pathname]);

  useEffect(() => {
    const path = () => window.location.pathname;

    /** The form a field is in, with this field noted as the last one they were in */
    const formOf = (field: Element) => {
      if (isStaffPath(path())) return null;
      // A named form (a wizard) wins over a <form> nested inside it
      const form = field.closest('[data-track-form]') ?? field.closest('form');
      const ident = form && formIdOf(form, path());
      if (!ident) return null;
      const state = formState(ident.id);
      state.managed = state.managed || ident.managed;
      // A nameless choice (a card, a chip) says nothing about where they were
      const name = fieldName(field);
      if (name && !/^button$/i.test(name)) state.lastField = name;
      return { id: ident.id, state };
    };

    const onFocus = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.matches?.(FIELD)) formOf(target);
    };

    // Not on focus: a page that puts the cursor in its first box started a form
    // for everyone who opened it, and then counted them as leaving it (24 Dec 2026)
    const started = (field: Element, how: 'typed' | 'picked') => {
      // A browser filling in a saved password before the visitor did anything
      if (navigator.userActivation?.hasBeenActive === false) return;
      const form = formOf(field);
      if (!form || form.state.startedAt) return;
      form.state.startedAt = performance.now();
      const { lastField } = form.state;
      analytics.track(
        { name: 'form_start', props: { how, ...(lastField ? { firstField: lastField } : {}) } },
        { subject: form.id },
      );
    };

    const onInput = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.matches?.(FIELD)) started(target, 'typed');
    };

    const onSubmit = (e: Event) => {
      const submitted = e.target as HTMLFormElement | null;
      if (!submitted || isStaffPath(path())) return;
      const form = submitted.closest('[data-track-form]') ?? submitted;
      const ident = formIdOf(form, path());
      if (!ident) return;
      const state = formState(ident.id);
      state.managed = state.managed || ident.managed;
      state.submits += 1;
      if (!state.startedAt) state.startedAt = performance.now();
      analytics.track(
        {
          name: 'form_submit',
          props: {
            ms: Math.round(performance.now() - state.startedAt),
            attempt: state.submits,
          },
        },
        { subject: ident.id },
      );
    };

    const onClick = (e: MouseEvent) => {
      if (isStaffPath(path())) return;
      const target = e.target as Element | null;
      if (!target?.closest || target.closest('[data-track-off]')) return;

      const picker = target.closest(PICKER);
      if (picker) started(picker, 'picked');

      const cta = target.closest('[data-track-cta]');
      if (cta) {
        analytics.track({
          name: 'cta_click',
          props: {
            cta: (cta.getAttribute('data-track-cta') || 'cta').slice(0, 60),
            place: placeOf(cta),
          },
        });
      }

      const link = target.closest('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const href = link.getAttribute('href') || '';
      const place = placeOf(link);
      const label = labelOf(link);
      const common = { place, ...(label ? { label } : {}) };
      const kind =
        /^tel:|^mailto:/i.test(href) ||
        WHATSAPP.test(href) ||
        /whatsapp\.com\/channel\//i.test(href)
          ? classifyLink(link, href, path())
          : null;
      if (kind?.kind === 'channel') {
        analytics.track({
          name: 'whatsapp_channel_click',
          props: { ...common, target: kind.target },
        });
      } else if (kind?.kind === 'share') {
        analytics.track({ name: 'share_click', props: { channel: kind.channel, place } });
      } else if (kind && CONVERSION_TARGETS.has(kind.target)) {
        analytics.track({
          name: CONTACT_EVENT[kind.channel],
          props: { ...common, target: kind.target },
        });
      } else if (kind) {
        // Someone else in the product: counted, never an ad conversion
        analytics.track({
          name: 'contact_click',
          props: { channel: kind.channel, target: kind.target, place },
        });
      } else if (/^https?:\/\//i.test(href)) {
        try {
          const url = new URL(href);
          if (url.hostname !== window.location.hostname && !url.hostname.endsWith('.hireadda.in')) {
            analytics.track({
              name: 'outbound_click',
              props: { host: url.hostname.replace(/^www\./, ''), place },
            });
          }
        } catch {
          // not a link we can read
        }
      }
    };

    const onLeave = () => {
      reportAbandons();
      flushFirstParty();
    };

    document.addEventListener('focusin', onFocus, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onInput, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('focusin', onFocus, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('change', onInput, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('pagehide', onLeave);
    };
  }, []);

  return null;
}
