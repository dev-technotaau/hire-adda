'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Smartphone } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import Button from '@/components/ui/Button';
import { useAuth } from '@/hooks/use-auth';
import { authService } from '@/services/auth.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { contactSettingsHref, type ContactSection } from '@/lib/contact-verification';

/** "Not now" hides it this long, on this device; then it comes back until it's done */
const HIDE_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const HIDDEN_EVENT = 'ha:contact-banner-hidden';

const hiddenKey = (userId: string, section: ContactSection) =>
  `ha:contact-banner:${section}:${userId}`;

/** When this banner was put off on this device (null: never, or storage blocked) */
function useHiddenAt(key: string | null): [number | null, () => void] {
  const subscribe = useCallback((onChange: () => void) => {
    window.addEventListener('storage', onChange);
    window.addEventListener(HIDDEN_EVENT, onChange);
    return () => {
      window.removeEventListener('storage', onChange);
      window.removeEventListener(HIDDEN_EVENT, onChange);
    };
  }, []);
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return null;
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const hide = useCallback(() => {
    if (!key) return;
    try {
      window.localStorage.setItem(key, String(Date.now()));
    } catch {
      // Storage blocked: it stays hidden until the page is left (below)
    }
    window.dispatchEvent(new Event(HIDDEN_EVENT));
  }, [key]);
  const at = raw ? Number(raw) : NaN;
  return [Number.isFinite(at) ? at : null, hide];
}

/**
 * The dashboard's nudge to add or verify the mobile number, then to switch on
 * WhatsApp (2 Dec 2026), for candidates and employers. One step at a time,
 * and it links to that section of Settings, where both are verified: no form
 * here, by the owner's choice.
 *
 * The backend decides what's due (GET /auth/me/contact-reminders, also what
 * the day-after-sign-up notice uses): never staff, and no WhatsApp step after
 * an opt-out. It isn't shown on Settings itself.
 */
export default function ContactVerificationBanner() {
  const { user } = useAuth();
  const pathname = usePathname();
  const eligible = user?.role === 'CANDIDATE' || user?.role === 'EMPLOYER';
  const { data } = useQuery({
    queryKey: QUERY_KEYS.AUTH.CONTACT_REMINDERS,
    queryFn: () => authService.getContactReminders(),
    enabled: eligible,
    staleTime: 5 * 60_000,
  });
  const steps = data?.data;
  const section: ContactSection | null = steps?.mobile
    ? 'mobile'
    : steps?.whatsapp
      ? 'whatsapp'
      : null;
  const [hiddenAt, hide] = useHiddenAt(user && section ? hiddenKey(user.id, section) : null);
  // Closed on this page even if storage refuses to remember it
  const [closed, setClosed] = useState<ContactSection | null>(null);
  // One clock for the render: "Not now" set now is after it, so still hidden
  const [now] = useState(() => Date.now());

  if (!eligible || !user || !section || closed === section) return null;
  if (hiddenAt !== null && now - hiddenAt < HIDE_FOR_MS) return null;
  const settings = user.role === 'EMPLOYER' ? ROUTES.EMPLOYER.SETTINGS : ROUTES.CANDIDATE.SETTINGS;
  if (pathname?.startsWith(settings)) return null;

  const whatsappUpdates =
    user.role === 'EMPLOYER'
      ? 'new applications, updates on your job postings and billing'
      : 'job alerts, interview invitations and updates on your applications';
  const copy =
    steps?.mobile === 'add'
      ? {
          title: 'Add your mobile number',
          body: 'Add a number and verify it with a code we text you. You can then reset your password by text, and get updates on WhatsApp.',
          cta: 'Add number',
        }
      : steps?.mobile === 'verify'
        ? {
            title: 'Verify your mobile number',
            body: 'Your mobile number isn’t verified yet. Verify it with a code we text you: you can then reset your password by text, and get updates on WhatsApp.',
            cta: 'Verify number',
          }
        : {
            title: 'Get your updates on WhatsApp',
            body: `Verify your WhatsApp number, and ${whatsappUpdates} can reach you on WhatsApp too.`,
            cta: 'Set up WhatsApp',
          };

  return (
    <div
      role="region"
      aria-label={copy.title}
      className="mb-6 flex flex-col gap-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        {section === 'whatsapp' ? (
          <BrandIcon name="whatsapp" className="mt-0.5 h-5 w-5 shrink-0 text-green-600" />
        ) : (
          <Smartphone
            className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]"
            aria-hidden="true"
          />
        )}
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text)]">{copy.title}</p>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{copy.body}</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 pl-8 sm:pl-0">
        <Link href={contactSettingsHref(user.role, section)}>
          <Button size="sm">{copy.cta}</Button>
        </Link>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setClosed(section);
            hide();
          }}
          tooltip="Hide this for 7 days"
        >
          Not now
        </Button>
      </div>
    </div>
  );
}
