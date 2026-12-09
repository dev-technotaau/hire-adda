import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  paragraph,
  greeting,
  signature,
  button,
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * The onboarding drip: days 1, 3 and 7 after a candidate or employer signs
 * up, and after an employer starts Vendor Connect (role 'VENDOR_CONNECT').
 * Each step returns the email plus the in-app / push wording and link, so
 * every channel says the same thing.
 */

export type OnboardingDripStep = 'day1' | 'day3' | 'day7';

type DripRole = 'CANDIDATE' | 'EMPLOYER' | 'VENDOR_CONNECT';

interface DripCopy {
  subject: string;
  /** Follows "Hi {name}, " in the in-app message */
  body: string;
  path: string;
  cta: string;
  icon: string;
}

const COPY: Record<DripRole, Record<OnboardingDripStep, DripCopy>> = {
  CANDIDATE: {
    day1: {
      subject: 'Complete your profile to stand out!',
      body: 'complete your profile to increase your visibility to employers. Add your skills, experience, and upload a resume.',
      path: '/candidate/profile',
      cta: 'Complete your profile',
      icon: '&#128100;',
    },
    day3: {
      subject: 'Browse jobs matching your skills',
      body: 'check out job openings tailored to your profile. Set up job alerts to never miss a perfect opportunity.',
      path: '/candidate/jobs',
      cta: 'Browse jobs',
      icon: '&#128188;',
    },
    day7: {
      subject: 'Pro tips: Get noticed by top employers',
      body: 'employers are searching for candidates like you. Make sure your profile is 100% complete and upload a polished resume.',
      path: '/candidate/recommendations',
      cta: 'See jobs for you',
      icon: '&#11088;',
    },
  },
  EMPLOYER: {
    day1: {
      subject: 'Post your first job to start hiring',
      body: 'welcome to Hire Adda! Post your first job to start reaching qualified candidates.',
      path: '/employer/jobs/new',
      cta: 'Post a job',
      icon: '&#128640;',
    },
    day3: {
      subject: 'Complete your company profile',
      body: 'a complete company profile attracts more candidates. Add your company description, culture, and benefits.',
      path: '/employer/profile',
      cta: 'Complete your company profile',
      icon: '&#127970;',
    },
    day7: {
      subject: 'Discover our candidate matching features',
      body: 'use our candidate search, ranked by how well each person fits your job, to find the right match. Filter by skills, experience, and location.',
      path: '/employer/candidates',
      cta: 'Search candidates',
      icon: '&#128269;',
    },
  },
  VENDOR_CONNECT: {
    day1: {
      subject: 'Set up your Vendor Connect profile',
      body: "you're now a Hire Adda recruitment partner! Complete your vendor business profile so other companies can discover you. You'll need it, and a verified company, to connect with employers.",
      path: '/employer/vendor/profile',
      cta: 'Set up your vendor profile',
      icon: '&#129309;',
    },
    // 22 Nov 2026: the employer marketplace and its 30 employer connects a cycle
    day3: {
      subject: 'Connect with employers on Hire Adda',
      body: 'browse every employer on Hire Adda in the employer marketplace, hiring now or not, and use your 30 employer connects to unlock their contact details. Each one stays unlocked, and your connects renew every 15 days.',
      path: '/employer/vendor/employers',
      cta: 'Find employers',
      icon: '&#128203;',
    },
    day7: {
      subject: 'Win more clients with Vendor Connect',
      body: 'respond fast to incoming leads and keep an eye on the job board — quick recruitment partners close the most placements.',
      path: '/employer/vendor',
      cta: 'Open Vendor Connect',
      icon: '&#127942;',
    },
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A drip step's email, in-app message and link; null for a step with no copy. Unknown roles get the candidate copy. */
export const onboardingDripEmail = (args: {
  role: string;
  step: OnboardingDripStep;
  name: string;
}): (EmailTemplate & { message: string; link: string }) | null => {
  const copy = (COPY[args.role as DripRole] ?? COPY.CANDIDATE)[args.step];
  if (!copy) return null;
  const link = `${BRAND.url}${copy.path}`;
  const settings = `${BRAND.url}/${args.role === 'CANDIDATE' || !(args.role in COPY) ? 'candidate' : 'employer'}/settings?tab=notifications`;
  return {
    subject: copy.subject,
    message: `Hi ${args.name}, ${copy.body}`,
    link,
    html: emailLayout(
      `
      ${iconCircle(copy.icon, '#eef2ff')}
      ${heading(esc(copy.subject))}
      ${greeting(esc(args.name))}
      ${paragraph(esc(sentence(copy.body)))}
      ${button(copy.cta, link)}
      ${divider()}
      ${smallText(`You're receiving this because you recently joined Hire Adda. <a href="${settings}" style="color:${BRAND.textSecondary};text-decoration:underline;">Manage email preferences</a>`)}
      ${signature()}
    `,
      esc(sentence(copy.body))
    ),
    text: `Hi ${args.name}, ${copy.body}\n\n${copy.cta}: ${link}`,
  };
};
