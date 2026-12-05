'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Clock, Copy, ExternalLink, Eye, Loader2, Mail, Phone, ShieldAlert } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import { buttonVariants } from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import { countEvent, type PostEventType } from '@/lib/community/api';
import { callUrl, emailUrl, phoneLabel, whatsappUrl } from '@/lib/community/format';
import { reach, reachesSomeone } from '@/lib/community/reach';
import type { CommunityPost, PostContact, PostLink } from '@/lib/community/types';
import { copyText } from '@/lib/job-share';
import { cn } from '@/lib/utils';
import { useCommunityUi } from './CommunityUi';
import type { Contact } from './use-contact';
import { isOwnSiteLink, postLinkProps } from '@/lib/community/own-links';

/**
 * How to reach the recruiter (docs/community-feed/PLAN.md 5.7): one tap
 * shows the details, and each has its own button. Nobody needs to sign in.
 */

/** The big buttons: at least 44 px high, and long words wrap */
const BIG = 'h-auto min-h-11 max-w-full flex-1 py-2 text-center whitespace-normal';

async function copy(value: string): Promise<void> {
  if (await copyText(value)) showToast.success('Copied');
  else showToast.error('Couldn’t copy it', 'Select it, then copy it yourself.');
}

/**
 * One way to reach them. The buttons say only what they do, and the number
 * or email is ordinary text under them: see reach.ts for why. Screen readers
 * hear them together. They don't fit beside each other on most phones.
 */
function Detail({
  href,
  icon,
  action,
  value,
  shown,
  onOpen,
}: {
  href: string;
  icon: ReactNode;
  /** What the button does: "Call" */
  action: string;
  value: string;
  shown: string;
  onOpen: () => void;
}) {
  const id = useId();
  const { inert } = useCommunityUi();
  return (
    <li className="min-w-0 rounded-lg border border-slate-300 bg-white p-1">
      {/* The two buttons side by side and equally tall, the number under them
          in line with the button's word (4 Dec 2026). The copy button was
          centred on both rows, beside neither the button nor the number */}
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => {
            if (inert) return;
            onOpen();
            reach(href);
          }}
          aria-disabled={inert || undefined}
          aria-describedby={id}
          className="focus-visible:ring-primary/50 flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md bg-blue-50 px-3 text-sm font-semibold text-blue-950 transition-colors hover:bg-blue-100 focus-visible:ring-2 focus-visible:outline-none"
        >
          {icon}
          {action}
        </button>
        <Tooltip content="Copy" className="shrink-0">
          <button
            type="button"
            onClick={() => void copy(value)}
            aria-label="Copy"
            aria-describedby={id}
            className="focus-visible:ring-primary/50 flex h-11 w-11 items-center justify-center rounded-md bg-slate-100 text-[var(--text-secondary)] transition-colors hover:bg-slate-200 hover:text-[var(--text)] focus-visible:ring-2 focus-visible:outline-none"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
      <p
        id={id}
        className="pt-1.5 pr-3 pb-1 pl-10 text-sm leading-tight [overflow-wrap:anywhere] text-[var(--text)]"
      >
        {shown}
      </p>
    </li>
  );
}

function ContactCard({ contact, post }: { contact: PostContact; post: CommunityPost }) {
  const { inert } = useCommunityUi();
  const count = (type: PostEventType) => () => {
    if (!inert) countEvent(post.id, type);
  };
  const who = [contact.name, contact.title].filter(Boolean).join(', ');
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
      {who && (
        <p dir="auto" className="text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]">
          {who}
        </p>
      )}
      {contact.bestTime && (
        <p className="mt-0.5 flex items-start gap-1.5 text-sm text-[var(--text-secondary)]">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Best time: {contact.bestTime}</span>
        </p>
      )}
      <ul
        className={cn(
          'grid grid-cols-1 gap-2 @[30rem]:grid-cols-2',
          (who || contact.bestTime) && 'mt-2',
        )}
      >
        {contact.phone && (
          <Detail
            href={callUrl(contact)}
            icon={<Phone className="h-5 w-5 text-blue-800" aria-hidden="true" />}
            action="Call"
            value={contact.phone}
            shown={phoneLabel(contact.phone)}
            onOpen={count('call')}
          />
        )}
        {contact.whatsapp && (
          <Detail
            href={whatsappUrl(contact, post)}
            icon={<BrandIcon name="whatsapp" brandColor className="h-5 w-5" />}
            action="WhatsApp"
            value={contact.whatsapp}
            shown={phoneLabel(contact.whatsapp)}
            onOpen={count('whatsapp')}
          />
        )}
        {contact.email && (
          <Detail
            href={emailUrl(contact, post)}
            icon={<Mail className="h-5 w-5 text-blue-800" aria-hidden="true" />}
            action="Email"
            value={contact.email}
            shown={contact.email}
            onOpen={count('email')}
          />
        )}
      </ul>
    </div>
  );
}

/** A link staff added, with the website it goes to */
export function SiteButton({
  link,
  text,
  primary,
  onOpen,
  onReveal,
  busy = false,
}: {
  link: PostLink;
  text: string;
  primary?: boolean;
  onOpen: () => void;
  /** Its address is a contact detail, which this shows first */
  onReveal: () => void;
  busy?: boolean;
}) {
  const { inert } = useCommunityUi();
  const look = cn(buttonVariants({ variant: primary ? 'primary' : 'outline' }), BIG);
  const words = (
    <span className="min-w-0">
      <span dir="auto" className="block leading-tight [overflow-wrap:anywhere]">
        {text}
      </span>
      <span className="block text-xs leading-tight font-normal [overflow-wrap:anywhere]">
        {link.site}
      </span>
    </span>
  );
  if (!link.url) {
    return (
      <button
        type="button"
        onClick={onReveal}
        aria-disabled={inert || busy || undefined}
        className={look}
      >
        <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
        {words}
        <span className="sr-only">(shows the link)</span>
      </button>
    );
  }
  if (inert) {
    return (
      <span className={look}>
        {words}
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      </span>
    );
  }
  const { url } = link;
  if (reachesSomeone(url)) {
    return (
      <button
        type="button"
        onClick={() => {
          onOpen();
          reach(url);
        }}
        className={look}
      >
        {words}
      </button>
    );
  }
  // Our own pages open here and pass their weight; others: a new tab, nofollow ugc
  const own = isOwnSiteLink(url);
  return (
    <a href={url} {...postLinkProps(url)} onClick={onOpen} className={look}>
      {words}
      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      {!own && <span className="sr-only">(opens in a new tab)</span>}
    </a>
  );
}

const METHODS = [
  { key: 'call', name: 'call', icon: <Phone className="h-4 w-4" /> },
  {
    key: 'whatsapp',
    name: 'WhatsApp',
    icon: <BrandIcon name="whatsapp" className="h-4 w-4" />,
  },
  { key: 'email', name: 'email', icon: <Mail className="h-4 w-4" /> },
] as const;

export default function ContactBlock({ contact }: { contact: Contact }) {
  const { settings, inert } = useCommunityUi();
  const { post, hidden, revealed, busy, reveal } = contact;
  const details = useRef<HTMLDivElement>(null);
  const apply = post.requirement?.apply ?? null;
  const methods = METHODS.filter((m) => post.contact?.[m.key]);

  // Take people who use a keyboard or screen reader to what they asked for
  useEffect(() => {
    if (revealed) details.current?.focus({ preventScroll: true });
  }, [revealed]);

  if (post.closed || (!post.contact && !apply)) return null;

  const contacts = post.contacts ?? [];
  return (
    <div className="space-y-3">
      {!hidden && (contacts.length > 0 || revealed) && (
        <div
          ref={details}
          tabIndex={-1}
          role="group"
          aria-label="Contact details"
          className="space-y-2 rounded-xl outline-none"
        >
          {contacts.map((c, i) => (
            <ContactCard key={i} contact={c} post={post} />
          ))}
          {contacts.length === 0 && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-950">
              The contact details now show in the post.
            </p>
          )}
        </div>
      )}

      {(hidden || apply) && (
        <div className="flex flex-col gap-2 @[26rem]:flex-row">
          {hidden && (
            <button
              type="button"
              onClick={() => void reveal()}
              aria-disabled={inert || busy || undefined}
              className={cn(buttonVariants({ variant: 'primary' }), BIG)}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              Show contact
              <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1.5">
                {methods.map((m) => (
                  <span key={m.key}>{m.icon}</span>
                ))}
              </span>
              <span className="sr-only">({methods.map((m) => m.name).join(', ')})</span>
            </button>
          )}
          {apply && (
            <SiteButton
              link={apply}
              text={post.requirement?.applyText || 'Apply'}
              primary={!hidden}
              busy={busy}
              onOpen={() => countEvent(post.id, 'apply')}
              onReveal={() => void reveal()}
            />
          )}
        </div>
      )}

      {settings.safetyMessage && (
        <p className="flex items-start gap-1.5 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{settings.safetyMessage}</span>
        </p>
      )}
    </div>
  );
}
