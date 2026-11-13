'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Cookie } from 'lucide-react';
import Button from '@/components/ui/Button';
import Switch from '@/components/ui/Switch';
import Tooltip from '@/components/ui/Tooltip';
import { useBottomBar } from '@/hooks/use-bottom-bar';
import { analytics } from '@/lib/analytics/track';
import {
  browserPrivacySignal,
  consentAskedAgain,
  currentChoice,
  needsConsentPrompt,
  readStoredConsent,
  saveConsent,
} from '@/lib/analytics/consent';
import { clearWithdrawnTrackers } from '@/lib/analytics/cookie-cleanup';

export { CONSENT_COOKIE } from '@/lib/analytics/consent-choice';
const OPEN_EVENT = 'ha:open-cookie-settings';

/**
 * Fired whenever this banner shows or hides, with `detail.visible`. Consumed
 * by other bottom-anchored widgets so they can yield the bottom edge.
 */
export const CONSENT_VISIBILITY_EVENT = 'ha:cookie-consent-visibility';

interface CookiePreferences {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
}

/** Dispatch this to re-open the cookie preferences panel from anywhere. */
export function openCookieSettings() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

/**
 * The cookie banner, and the preferences panel "Manage cookies" opens.
 *
 * It asks whoever has no standing choice (lib/analytics/consent.ts): not
 * chosen yet, or allowed something under an older Cookie Policy (asked again,
 * with what they allowed shown). A browser sending Do Not Track or Global
 * Privacy Control isn't asked: that counts as declining, and the panel says
 * so when they open it.
 */
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);
  // The floating buttons in the corner move up above the banner while it's up
  const barRef = useBottomBar();
  const [dismissing, setDismissing] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  /** Asked again after a policy change */
  const [askedAgain, setAskedAgain] = useState(false);
  /** The browser asks sites not to track it */
  const [signal, setSignal] = useState(false);
  const [prefs, setPrefs] = useState<CookiePreferences>({
    necessary: true,
    analytics: false,
    marketing: false,
  });

  useEffect(() => {
    if (!needsConsentPrompt()) return;
    const timer = setTimeout(() => {
      // Asked again: what they allowed before is shown, ready to confirm
      const stored = readStoredConsent();
      if (stored) {
        setPrefs({ necessary: true, analytics: stored.analytics, marketing: stored.marketing });
      }
      setAskedAgain(consentAskedAgain());
      setVisible(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  /* Broadcast open/closed state. This banner is `fixed inset-x-0 bottom-0` at
     z-100, so it covers the full width of the bottom edge — anything else
     anchored there (the WhatsApp channel CTA) has to stand down while it is
     up. Emitting the state keeps that coordination in one place instead of
     having other widgets re-derive it from the cookie. */
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(CONSENT_VISIBILITY_EVENT, { detail: { visible } }));
  }, [visible]);

  // Listen for re-open requests (e.g. from Footer "Manage Cookies" button)
  useEffect(() => {
    const handleOpen = () => {
      // What stands, else what they chose under an older policy
      const shown = currentChoice() ?? readStoredConsent();
      if (shown) {
        setPrefs({ necessary: true, analytics: shown.analytics, marketing: shown.marketing });
      }
      setAskedAgain(consentAskedAgain());
      setSignal(browserPrivacySignal());
      setShowDetails(true);
      setDismissing(false);
      setVisible(true);
    };
    window.addEventListener(OPEN_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_EVENT, handleOpen);
  }, []);

  const dismiss = useCallback((preferences: CookiePreferences) => {
    // What was saved before (under any policy), and what was in effect on this page
    const stored = readStoredConsent();
    const standing = currentChoice();
    const choice = { analytics: preferences.analytics, marketing: preferences.marketing };
    saveConsent(choice);
    // Withdrawn: the cookies those tags left on this site go too
    clearWithdrawnTrackers({
      analytics: Boolean(stored?.analytics) && !choice.analytics,
      marketing: Boolean(stored?.marketing) && !choice.marketing,
    });
    // Google's tags hear the choice (Consent Mode), Hire Adda counts it, and
    // the trackers that wait on consent load now, on this page: the campaign
    // a visitor arrived from is in this page's address, not the next one's
    analytics.consentChanged(choice);
    window.dispatchEvent(new CustomEvent('ha:consent-changed'));
    setDismissing(true);
    // A tag that already ran can't be unloaded: the page reloads when
    // something that was in effect is withdrawn. Allowing more needs none.
    const withdrawn =
      (standing?.analytics && !choice.analytics) || (standing?.marketing && !choice.marketing);
    setTimeout(() => {
      setVisible(false);
      if (withdrawn) window.location.reload();
    }, 300);
  }, []);

  const acceptAll = () => {
    dismiss({ necessary: true, analytics: true, marketing: true });
  };

  const acceptSelected = () => {
    dismiss(prefs);
  };

  const rejectAll = () => {
    dismiss({ necessary: true, analytics: false, marketing: false });
  };

  if (!visible) return null;

  return (
    // The bottom padding clears an iPhone's home indicator
    <div
      ref={barRef}
      className={`fixed inset-x-0 bottom-0 z-[100] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-all duration-300 sm:p-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] ${
        dismissing ? 'translate-y-full opacity-0' : 'translate-y-0 opacity-100'
      }`}
    >
      {/* Never taller than the screen (a phone on its side with the
          preferences open): it scrolls inside instead of losing its top */}
      <div
        data-lenis-prevent
        className="mx-auto max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-white p-4 shadow-2xl sm:max-h-[calc(100dvh-3rem)] sm:p-6"
      >
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-full">
            <Cookie className="text-primary h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold text-[var(--text)]">We value your privacy</h3>
            {askedAgain && (
              <p className="mt-1 text-sm font-medium text-[var(--text)]">
                Our Cookie Policy has changed since you last chose, so we&apos;re asking again.
              </p>
            )}
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Analytics cookies show us how people use Hire Adda, and marketing cookies measure our
              ads. Both stay off unless you allow them; without them we only count visits without
              cookies and without identifying you. You can change your choice any time from Manage
              cookies at the bottom of every page.
            </p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Read our{' '}
              <Link href="/cookie-policy" className="text-primary font-medium hover:underline">
                Cookie Policy
              </Link>{' '}
              and{' '}
              <Link href="/privacy" className="text-primary font-medium hover:underline">
                Privacy Policy
              </Link>
              .
            </p>

            {showDetails && (
              <div className="mt-4 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                {signal && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Your browser asks websites not to track you (Do Not Track or Global Privacy
                    Control), so optional cookies are off. Turn them on here only if you want to.
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--text)]">Essential Cookies</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Sign-in, security and remembering this choice. Always on.
                    </p>
                  </div>
                  <Switch checked disabled onChange={() => {}} />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--text)]">Analytics Cookies</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      How people use the site, so we can improve it (Google Analytics, Microsoft
                      Clarity, PostHog and similar tools)
                    </p>
                  </div>
                  <Switch
                    checked={prefs.analytics}
                    onChange={() => setPrefs((p) => ({ ...p, analytics: !p.analytics }))}
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-[var(--text)]">Marketing Cookies</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Measure our ads on Google, Meta, LinkedIn and other advertising platforms
                    </p>
                  </div>
                  <Switch
                    checked={prefs.marketing}
                    onChange={() => setPrefs((p) => ({ ...p, marketing: !p.marketing }))}
                  />
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button size="sm" onClick={acceptAll} tooltip="Accept all cookie categories">
                Accept All
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={rejectAll}
                tooltip="Reject all optional cookies"
              >
                Reject All
              </Button>
              {showDetails ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={acceptSelected}
                  tooltip="Save your cookie preferences"
                >
                  Save Preferences
                </Button>
              ) : (
                <Tooltip content="Customize cookie preferences">
                  <button
                    onClick={() => setShowDetails(true)}
                    className="text-primary text-sm hover:underline"
                  >
                    Customize
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
