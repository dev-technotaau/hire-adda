import { HIDDEN_TEXT } from './contact-text';
import { PAY_NOT_SHARED } from './derive';
import type { PublicPost } from './public-view';

/**
 * A post in words, to paste into WhatsApp (docs/community-feed/PLAN.md 6.2).
 * It never has contact details: the link shows them in one tap.
 */

const day = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** "Tue, 1 Dec" */
export const dayText = (value: string): string => day.format(new Date(`${value}T00:00:00Z`));

/** "10:00" as "10 AM" */
function clockText(clock: string): string {
  if (!clock) return '';
  const [hours, minutes] = clock.split(':').map(Number);
  const half = hours < 12 ? 'AM' : 'PM';
  const hour = hours % 12 || 12;
  return minutes ? `${hour}:${String(minutes).padStart(2, '0')} ${half}` : `${hour} ${half}`;
}

type WalkIn = NonNullable<NonNullable<PublicPost['requirement']>['walkIn']>;

/** "Tue, 1 Dec to Thu, 3 Dec, 10 AM to 4 PM" */
export function walkInText(walkIn: Pick<WalkIn, 'from' | 'to' | 'timeFrom' | 'timeTo'>): string {
  const { from, to, timeFrom, timeTo } = walkIn;
  const days = from
    ? to && to !== from
      ? `${dayText(from)} to ${dayText(to)}`
      : dayText(from)
    : to
      ? `until ${dayText(to)}`
      : '';
  const start = clockText(timeFrom);
  const end = clockText(timeTo);
  const times =
    start && end ? `${start} to ${end}` : start ? `from ${start}` : end && `until ${end}`;
  return [days, times].filter(Boolean).join(', ');
}

/** Where a contact detail was, in words that also make sense away from the post */
export const shareWords = (text: string): string => text.replaceAll(HIDDEN_TEXT, '(in the post)');

/** WhatsApp would read these as formatting, so they're left out of bold text */
const plain = (text: string): string =>
  shareWords(text)
    .replace(/[*_~`]/g, '')
    .trim();

/** Every fact is on its own line, which is how these messages are read */
export function whatsappText(post: PublicPost, url: string): string {
  const lines: string[] = [`*${plain(post.title)}*`];
  const add = (icon: string, text: string | null | undefined) => {
    if (text) lines.push(`${icon} ${text}`);
  };
  const r = post.requirement;
  if (r) {
    lines.push('');
    add('🏢', r.company);
    const [only] = r.roles;
    if (r.roles.length === 1) {
      add('💰', only.pay === PAY_NOT_SHARED ? '' : only.pay);
      add('💼', only.experience);
      add('📍', only.places.slice(0, 5).join(', '));
      add(
        '👥',
        only.openings ? `${only.openings} ${only.openings === 1 ? 'opening' : 'openings'}` : ''
      );
    } else {
      for (const role of r.roles.slice(0, 10)) {
        const about = [role.openings ? `${role.openings} openings` : '', role.places[0]]
          .filter(Boolean)
          .join(', ');
        add('▪️', `${role.title}${about ? ` (${about})` : ''}`);
      }
      if (r.roles.length > 10) add('▪️', `and ${r.roles.length - 10} more`);
    }
    if (r.walkIn && !r.walkIn.over) {
      add('📅', `Walk-in: ${walkInText(r.walkIn) || 'see the post'}`);
    }
    add('⏳', r.applyBy ? `Last date to apply: ${dayText(r.applyBy)}` : '');
  } else if (post.showTitle && post.excerpt) {
    lines.push('', shareWords(post.excerpt));
  }
  lines.push(
    '',
    r || post.contact ? 'Details and contact (no sign-up needed):' : 'See the post:',
    url
  );
  if (post.hashtags.length > 0) lines.push('', post.hashtags.map((t) => `#${t}`).join(' '));
  return lines.join('\n');
}
