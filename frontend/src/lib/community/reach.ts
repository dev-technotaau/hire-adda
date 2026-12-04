import { createContext } from 'react';
import type { PostEventType } from './api';

/**
 * Calling, messaging or emailing the recruiter (docs/community-feed/PLAN.md
 * 5.7, 7.1). These are opened by buttons, never links: an analytics tag can
 * read the address of a link someone clicks, and here it would be the
 * recruiter's number or email.
 */

const HOSTS = new Set([
  'wa.me',
  'wa.link',
  'api.whatsapp.com',
  'web.whatsapp.com',
  't.me',
  'telegram.me',
  'm.me',
  'signal.me',
  'join.skype.com',
]);

/** Whether a link's address reaches a person, instead of opening a page */
export function reachesSomeone(href: string): boolean {
  if (/^(?:tel|sms|mailto|callto|whatsapp|tg|skype|viber):/i.test(href)) return true;
  try {
    return HOSTS.has(new URL(href).hostname.replace(/^www\./, '').toLowerCase());
  } catch {
    return false;
  }
}

/** What opening it counts as on its post */
export function reachType(href: string): PostEventType {
  if (/^mailto:/i.test(href)) return 'email';
  if (/^(?:tel|sms|callto):/i.test(href)) return 'call';
  return /^whatsapp:|\/\/(?:www\.)?(?:wa\.(?:me|link)|(?:api|web)\.whatsapp\.com)\//i.test(href)
    ? 'whatsapp'
    : 'link';
}

/** The post some text is in, to count what's opened from it; null: nothing is counted */
export const PostIdContext = createContext<string | null>(null);

/** Open a call, chat or email. It has to be called from the tap itself. */
export function reach(href: string): void {
  if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
  else window.location.href = href;
}
