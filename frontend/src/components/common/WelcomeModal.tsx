'use client';

/**
 * First-login welcome popup for Candidate / Employer / Vendor dashboards.
 *
 * Mount this once at the top of each role's dashboard page. The component
 * is self-contained — it pulls the current user from the auth store,
 * picks the role-specific copy, and shows itself exactly once per
 * (user, role) tuple based on a localStorage flag.
 *
 * Trigger rules:
 *   - Modal opens automatically on first dashboard mount where
 *     `localStorage[ha_welcomed_<role>_<userId>] !== '1'`.
 *   - On dismiss (close button, Escape, backdrop click, or any CTA),
 *     the localStorage flag is set so the modal never reappears for
 *     the same user.
 *   - SSR-safe: localStorage is only touched inside useEffect.
 *
 * The per-user keying means:
 *   - The same browser can show the popup to multiple users (e.g.,
 *     shared device, one candidate logs out, a different one logs in).
 *   - A user who later switches roles (rare — usually requires a new
 *     account) gets a fresh welcome for the new role.
 *
 * No backend changes needed: the flag is client-only. If we later want
 * to track this server-side (e.g., for analytics or to suppress across
 * devices), we can move the gate to a CandidateProfile/EmployerProfile
 * column without touching the modal contract.
 */

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Briefcase, Building2, FileText, Search, Sparkles, Users, Wrench } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { ROUTES } from '@/constants/routes';
import type { Role } from '@/types/auth';

const STORAGE_KEY_PREFIX = 'ha_welcomed';

interface WelcomeBullet {
  icon: ReactNode;
  label: string;
  description: string;
}

interface WelcomeContent {
  heading: string;
  intro: string;
  bullets: WelcomeBullet[];
  primary: { href: string; label: string };
}

function getDisplayName(firstName: string | null, lastName: string | null, email: string): string {
  const full = [firstName, lastName].filter(Boolean).join(' ').trim();
  if (full) return full;
  // Fall back to the local part of the email — better than showing the
  // full address in a welcome heading.
  const local = email.split('@')[0];
  return local || 'there';
}

function getContent(role: Role, name: string, companyName: string | null): WelcomeContent {
  switch (role) {
    case 'CANDIDATE':
      return {
        heading: `Welcome to Hire Adda, ${name}!`,
        intro:
          'Your profile is set up. Here’s a quick tour of what you can do from your dashboard.',
        bullets: [
          {
            icon: <Search className="text-primary h-5 w-5" />,
            label: 'Find jobs that match you',
            description:
              'Browse, filter, and save jobs across companies. Set search alerts so the right opportunities come to you.',
          },
          {
            icon: <FileText className="text-primary h-5 w-5" />,
            label: 'Apply and track applications',
            description:
              'One-click apply with your saved profile, then track every application’s status in one place.',
          },
          {
            icon: <Sparkles className="text-primary h-5 w-5" />,
            label: 'Keep your profile sharp',
            description:
              'A complete profile gets more recruiter views. Add projects, certifications, and your latest resume any time.',
          },
        ],
        primary: { href: ROUTES.CANDIDATE.JOBS, label: 'Browse jobs' },
      };
    case 'EMPLOYER':
      return {
        heading: companyName
          ? `Welcome to Hire Adda, ${companyName}!`
          : `Welcome to Hire Adda, ${name}!`,
        intro: 'Your company profile is ready. Here’s how to start hiring with Hire Adda.',
        bullets: [
          {
            icon: <Briefcase className="text-primary h-5 w-5" />,
            label: 'Post your first job',
            description:
              'Create a job listing in minutes. Skill tags and salary insights help you reach the right candidates faster.',
          },
          {
            icon: <Users className="text-primary h-5 w-5" />,
            label: 'Discover & shortlist candidates',
            description:
              'Search our candidate database, save shortlists, and message candidates directly. Unlocks scale with your plan.',
          },
          {
            icon: <Sparkles className="text-primary h-5 w-5" />,
            label: 'Upgrade when you’re ready',
            description:
              'You’re on the free plan. Upgrade any time for more job posts, candidate unlocks, and analytics.',
          },
        ],
        primary: { href: ROUTES.EMPLOYER.POST_JOB, label: 'Post a job' },
      };
    case 'VENDOR':
      return {
        heading: `Welcome to Hire Adda, ${name}!`,
        intro:
          'Vendor accounts get discovered by employers looking for staffing partners. Let’s get you set up.',
        bullets: [
          {
            icon: <Building2 className="text-primary h-5 w-5" />,
            label: 'Complete your business profile',
            description:
              'Add your business name, services, and locations so employers can find and shortlist you.',
          },
          {
            icon: <Wrench className="text-primary h-5 w-5" />,
            label: 'Receive hiring leads',
            description:
              'Employers send you direct leads based on your services. Respond fast to win more business.',
          },
          {
            icon: <Sparkles className="text-primary h-5 w-5" />,
            label: 'Upgrade to Vendor Connect',
            description:
              'Unlock priority listing, lead alerts, and WhatsApp support with the Vendor Connect plan.',
          },
        ],
        primary: { href: ROUTES.VENDOR.PROFILE, label: 'Complete profile' },
      };
    default:
      // ADMIN / SUPER_ADMIN don't see this modal — they don't hit the
      // role dashboards where it's mounted. Returning a safe default so
      // the type signature stays exhaustive.
      return {
        heading: `Welcome, ${name}!`,
        intro: 'Welcome to Hire Adda.',
        bullets: [],
        primary: { href: '/', label: 'Continue' },
      };
  }
}

export default function WelcomeModal() {
  const user = useAuthStore((s) => s.user);
  // `dismissed` flips on user action (close button / Maybe later / CTA)
  // — a normal setState in an event handler. Initial open-vs-closed is
  // computed during render from (user, dismissed, localStorage), NOT in
  // a useEffect, to satisfy `react-hooks/set-state-in-effect` and avoid
  // the cascading-renders problem that rule guards against. localStorage
  // reads during render are safe: synchronous, deterministic, no writes.
  const [dismissed, setDismissed] = useState(false);

  const isOpen = useMemo(() => {
    if (dismissed) return false;
    if (!user) return false;
    // ADMIN / SUPER_ADMIN dashboards don't mount this component, but
    // guard defensively anyway in case it gets added to those routes
    // later.
    if (user.role !== 'CANDIDATE' && user.role !== 'EMPLOYER' && user.role !== 'VENDOR')
      return false;
    if (typeof window === 'undefined') return false;
    try {
      const key = `${STORAGE_KEY_PREFIX}_${user.role}_${user.id}`;
      return window.localStorage.getItem(key) !== '1';
    } catch {
      // localStorage can throw in private-mode Safari or with a full
      // quota — fall through silently and just don't show the modal.
      return false;
    }
  }, [user, dismissed]);

  const handleClose = () => {
    if (user && typeof window !== 'undefined') {
      try {
        const key = `${STORAGE_KEY_PREFIX}_${user.role}_${user.id}`;
        window.localStorage.setItem(key, '1');
      } catch {
        // Same private-mode / quota guard.
      }
    }
    setDismissed(true);
  };

  if (!user || !isOpen) return null;

  const name = getDisplayName(user.firstName, user.lastName, user.email);
  const content = getContent(user.role, name, user.companyProfile?.companyName ?? null);

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="lg">
      <div className="-mx-6 -mt-4 bg-gradient-to-br from-[var(--primary)] to-[var(--primary-dark)] px-6 py-8 text-white">
        <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
          <Sparkles className="h-6 w-6 text-white" />
        </div>
        <h2 className="text-2xl font-bold text-white">{content.heading}</h2>
        <p className="mt-2 max-w-prose text-sm text-white/90">{content.intro}</p>
      </div>

      <div className="mt-6 space-y-4">
        {content.bullets.map((b, i) => (
          <div key={i} className="flex items-start gap-3">
            <div className="bg-primary-light flex h-10 w-10 flex-none items-center justify-center rounded-lg">
              {b.icon}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--text)]">{b.label}</p>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">{b.description}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={handleClose}>
          Maybe later
        </Button>
        <Link href={content.primary.href} onClick={handleClose}>
          <Button variant="primary" className="w-full sm:w-auto">
            {content.primary.label}
          </Button>
        </Link>
      </div>
    </Modal>
  );
}
