'use client';

/**
 * Full-screen welcome experience shown once per (user, role) after the
 * candidate / employer / vendor finishes onboarding and lands on their
 * dashboard.
 *
 * Why a screen, not a modal:
 *   The earlier modal version popped over the dashboard chrome, which
 *   meant the user saw their dashboard underneath while a popup card
 *   asked them to "Get started". For a first-touch moment we want the
 *   full attention — a confetti burst, a personalised greeting, and a
 *   clean CTA — without competing with sidebar / header / metric tiles.
 *
 * Trigger gate (same conservative rules as before):
 *   - User present + role ∈ {CANDIDATE, EMPLOYER, VENDOR}
 *   - `wasOnboardingSkipped(<role-key>)` is true (the wizard explicitly
 *     called markOnboardingComplete()). Vendors have no wizard so they
 *     pass this check by default. Defence-in-depth — the dashboard
 *     already redirects to onboarding when needed, so under normal flow
 *     this gate is redundant.
 *   - `localStorage[ha_welcomed_<role>_<userId>] !== '1'` (one-time per
 *     user on this device)
 *
 * Auto-dismiss:
 *   Plays a confetti burst on mount, shows the greeting, and self-
 *   closes after AUTO_DISMISS_MS. The user can short-circuit via the
 *   CTA, Escape, or the backdrop. A linear progress bar at the bottom
 *   visualises the countdown so the dismissal isn't a surprise.
 *
 * A11y / motion:
 *   - role="dialog", aria-modal, aria-labelledby
 *   - Body scroll locked while open
 *   - Escape closes
 *   - canvas-confetti's disableForReducedMotion + a CSS media check
 *     skip the burst when the user prefers reduced motion
 */

import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import { Sparkles, ArrowRight } from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAuthStore } from '@/store/auth.store';
import { wasOnboardingSkipped } from '@/hooks/use-onboarding';
import type { Role } from '@/types/auth';

const STORAGE_KEY_PREFIX = 'ha_welcomed';
/**
 * Auto-dismiss after 6 seconds — long enough to read the greeting and
 * appreciate the confetti, short enough that the user doesn't feel
 * stuck before reaching their dashboard.
 */
const AUTO_DISMISS_MS = 6000;

const ONBOARDING_STORAGE_KEY: Partial<Record<Role, string>> = {
  CANDIDATE: 'ha_candidate_onboarding',
  EMPLOYER: 'ha_employer_onboarding',
};

const ROLE_TAGLINES: Partial<Record<Role, string>> = {
  CANDIDATE: 'Your next opportunity starts here.',
  EMPLOYER: 'Hire smarter. Hire faster.',
  VENDOR: 'Let’s grow your business together.',
};

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  if (h < 21) return 'Good evening';
  return 'Welcome';
}

function getDisplayName(firstName: string | null, lastName: string | null, email: string): string {
  if (firstName && firstName.trim()) return firstName.trim();
  if (lastName && lastName.trim()) return lastName.trim();
  // Fall back to the local part of the email — better than showing
  // the full address in a giant heading.
  return email.split('@')[0] || 'there';
}

/**
 * Multi-wave confetti pattern. Tuned for a "celebration" feel without
 * overdoing it — three short bursts staggered across 1 second so the
 * effect lasts but doesn't keep firing the whole 6s.
 *
 * Colours match the brand palette: primary blue + secondary orange +
 * accent sky + success green + a touch of gold + white.
 */
function fireConfettiCelebration(): void {
  if (typeof window === 'undefined') return;

  const colors = ['#1e5caf', '#f5880a', '#0ea5e9', '#22c55e', '#ffd700', '#ffffff'];
  const baseDefaults = {
    ticks: 200,
    gravity: 0.9,
    decay: 0.94,
    startVelocity: 35,
    colors,
    scalar: 1.05,
    // canvas-confetti respects the OS / browser reduced-motion setting
    // when this is true — no-ops if the user opts out of animation.
    disableForReducedMotion: true,
  };

  // Burst 1 — angled from both bottom corners towards the centre.
  confetti({ ...baseDefaults, angle: 60, spread: 70, particleCount: 80, origin: { x: 0, y: 0.7 } });
  confetti({
    ...baseDefaults,
    angle: 120,
    spread: 70,
    particleCount: 80,
    origin: { x: 1, y: 0.7 },
  });

  // Burst 2 — a single wide spread from the middle, slightly delayed.
  window.setTimeout(() => {
    confetti({
      ...baseDefaults,
      angle: 90,
      spread: 120,
      particleCount: 120,
      startVelocity: 45,
      origin: { x: 0.5, y: 0.5 },
    });
  }, 250);

  // Burst 3 — side bursts again, lower and softer. Gives a tail to the
  // celebration so the screen doesn't go quiet too fast.
  window.setTimeout(() => {
    confetti({
      ...baseDefaults,
      angle: 60,
      spread: 80,
      particleCount: 60,
      origin: { x: 0.1, y: 0.8 },
    });
    confetti({
      ...baseDefaults,
      angle: 120,
      spread: 80,
      particleCount: 60,
      origin: { x: 0.9, y: 0.8 },
    });
  }, 800);
}

export default function WelcomeScreen() {
  const user = useAuthStore((s) => s.user);
  const [dismissed, setDismissed] = useState(false);

  const shouldShow = useMemo(() => {
    if (dismissed) return false;
    if (!user) return false;
    if (user.role !== 'CANDIDATE' && user.role !== 'EMPLOYER' && user.role !== 'VENDOR') {
      return false;
    }
    if (typeof window === 'undefined') return false;
    // Don't show until onboarding is explicitly complete (or skipped).
    // Vendors have no onboarding wizard so this check passes for them.
    // The `_skipped` flag is USER-scoped (`<base>_<userId>_skipped`) —
    // it used to be browser-global, which made this gate pass for brand-
    // new accounts on any browser where a PREVIOUS account had finished
    // onboarding (the welcomed-key below was always user-scoped, so the
    // welcome screen fired while the wizard was silently skipped).
    const onboardingKeyBase = ONBOARDING_STORAGE_KEY[user.role];
    if (onboardingKeyBase && !wasOnboardingSkipped(`${onboardingKeyBase}_${user.id}`)) {
      return false;
    }
    try {
      const key = `${STORAGE_KEY_PREFIX}_${user.role}_${user.id}`;
      return window.localStorage.getItem(key) !== '1';
    } catch {
      // localStorage can throw in private-mode Safari or with a full
      // quota — silently no-op.
      return false;
    }
  }, [user, dismissed]);

  // Side-effects: confetti, body-scroll lock, Escape-to-close,
  // auto-dismiss timer. All scoped to the `shouldShow` lifetime.
  useEffect(() => {
    if (!shouldShow) return;

    fireConfettiCelebration();
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss();
    };
    document.addEventListener('keydown', onKey);

    const timer = window.setTimeout(() => {
      handleDismiss();
    }, AUTO_DISMISS_MS);

    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
    // handleDismiss is stable per render (closure over user+setDismissed);
    // we intentionally re-run this effect only when shouldShow flips so
    // the confetti / timer don't fire on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldShow]);

  const handleDismiss = () => {
    if (user && typeof window !== 'undefined') {
      try {
        const key = `${STORAGE_KEY_PREFIX}_${user.role}_${user.id}`;
        window.localStorage.setItem(key, '1');
      } catch {
        // Same private-mode guard as the read above.
      }
    }
    setDismissed(true);
  };

  if (typeof window === 'undefined') return null;
  if (!user) return null;

  const name = getDisplayName(user.firstName, user.lastName, user.email);
  const greeting = getTimeGreeting();
  const tagline = ROLE_TAGLINES[user.role] || 'Welcome to Hire Adda.';

  return createPortal(
    <AnimatePresence>
      {shouldShow && (
        <motion.div
          key="welcome-screen"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
          className="fixed inset-0 z-[200] overflow-hidden bg-gradient-to-br from-[var(--primary-dark)] via-[var(--primary)] to-[var(--primary-hover)]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-greeting"
          onClick={handleDismiss}
        >
          {/* Soft animated glow blobs — pure CSS, no JS animation cost. */}
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute top-1/4 left-1/4 h-[28rem] w-[28rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/10 blur-3xl" />
            <div className="absolute right-1/4 bottom-1/4 h-[28rem] w-[28rem] translate-x-1/2 translate-y-1/2 rounded-full bg-[var(--secondary)]/25 blur-3xl" />
            <div className="absolute top-1/2 left-1/2 h-[20rem] w-[20rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)]/15 blur-3xl" />
          </div>

          {/*
            Click handler on the inner column stops propagation so a
            click on the content doesn't trigger the backdrop dismiss.
            The CTA button still dismisses via its own handler.
          */}
          <div
            className="relative z-10 flex h-full flex-col items-center justify-center px-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <motion.div
              initial={{ scale: 0, rotate: -45 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ delay: 0.1, type: 'spring', stiffness: 200, damping: 18 }}
              className="mb-8 inline-flex h-24 w-24 items-center justify-center rounded-full bg-white/15 shadow-2xl backdrop-blur-md"
            >
              <Sparkles className="h-12 w-12 text-white" />
            </motion.div>

            <motion.h1
              id="welcome-greeting"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="text-4xl font-bold text-white sm:text-5xl"
            >
              {greeting},
            </motion.h1>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="mt-2 bg-gradient-to-r from-white via-white to-white/70 bg-clip-text text-5xl font-extrabold text-transparent sm:text-7xl"
            >
              {name}!
            </motion.div>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.75, duration: 0.6 }}
              className="mt-6 max-w-md text-lg text-white/85 sm:text-xl"
            >
              {tagline}
            </motion.p>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.0, duration: 0.5 }}
              onClick={handleDismiss}
              className="mt-12 inline-flex items-center gap-2 rounded-full bg-white px-8 py-3.5 text-sm font-semibold text-[var(--primary)] shadow-2xl transition-all hover:scale-105 hover:bg-white focus:ring-4 focus:ring-white/40 focus:outline-none"
            >
              Continue to dashboard
              <ArrowRight className="h-4 w-4" />
            </motion.button>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.3, duration: 0.4 }}
              className="mt-6 text-xs text-white/50"
            >
              Press Esc or tap anywhere to dismiss
            </motion.p>
          </div>

          {/*
            Auto-dismiss progress bar at the bottom. Linear scale-X
            animation matches the AUTO_DISMISS_MS timer above; if either
            changes, both should be updated together.
          */}
          <motion.div
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: AUTO_DISMISS_MS / 1000, ease: 'linear' }}
            style={{ transformOrigin: 'left' }}
            className="absolute bottom-0 left-0 h-1 w-full bg-white/50"
            aria-hidden="true"
          />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
