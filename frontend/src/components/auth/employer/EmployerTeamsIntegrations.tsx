'use client';

import { useId, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Cable,
  Check,
  UsersRound,
  Webhook,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants/routes';

/**
 * EmployerTeamsIntegrations — "Teams & integrations" on the employer sign-in
 * and registration pages (11 Nov 2026): Connect your ATS, Webhooks & API and
 * team accounts, the employer features the page didn't mention.
 *
 * Each card is a "visual card" in the same language as the pricing and home
 * page cards (billing/plan-visuals.tsx, home/HireSolutionsSection.tsx): a
 * hand-authored, accent-matched SVG on a gradient wash with a blurred glow,
 * lifting on hover with a top accent bar. The cards stack on phones, sit as
 * wide rows (illustration beside the text) while a card has 36rem of room,
 * and go three across from `lg`. The illustrations move a little (a sync
 * pulse, a message on its way, an invitation ringing) only for people who
 * haven't asked their device for less motion.
 *
 * What each card says is what the product does: ATS connect is free for any
 * employer (backend ingest/employer-connect.ts, 16 ATS plus XML feeds and
 * careers sites), webhooks and API keys come with the paid job posting and
 * CV database plans
 * (services/webhooks), team seats come with CV Enterprise
 * (`feature.multi_seat`). Light mode only, like the rest of these pages.
 */

/* ------------------------------------------------------------------ */
/* Motion: on only when the person's device doesn't ask for less        */
/* ------------------------------------------------------------------ */

const MOTION_QUERY = '(prefers-reduced-motion: no-preference)';

function subscribeMotion(onChange: () => void) {
  const mq = window.matchMedia(MOTION_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** False on the server and for anyone who asked for reduced motion. */
function useMotionOk(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(MOTION_QUERY).matches,
    () => false,
  );
}

type ArtProps = { animate: boolean };

/* ------------------------------------------------------------------ */
/* Illustrations — 280×160, transparent, one per card accent.           */
/* ------------------------------------------------------------------ */

/** Your ATS on the left, Hire Adda's board on the right, kept in sync. */
function AtsConnectArt({ animate }: ArtProps) {
  const id = useId();
  const hub = `${id}-hub`;
  const gear = `${id}-gear`;
  const rows = [68, 88, 108];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={hub} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
        <linearGradient id={gear} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#0d9488" />
        </linearGradient>
      </defs>

      {/* Your ATS: its open jobs */}
      <rect
        x="12"
        y="36"
        width="80"
        height="96"
        rx="12"
        fill="#ccfbf1"
        transform="rotate(-6 52 84)"
      />
      <rect
        x="16"
        y="28"
        width="80"
        height="104"
        rx="12"
        fill="#fff"
        stroke="#99f6e4"
        strokeWidth="1.5"
      />
      <circle cx="31" cy="44" r="8.5" fill={`url(#${gear})`} />
      <circle
        cx="31"
        cy="44"
        r="4.6"
        stroke="#fff"
        strokeWidth="2.6"
        strokeDasharray="2.3 1.6"
        fill="none"
      />
      <circle cx="31" cy="44" r="1.6" fill="#fff" />
      <rect x="44" y="40" width="42" height="5" rx="2.5" fill="#134e4a" opacity="0.6" />
      <rect x="44" y="49" width="26" height="4" rx="2" fill="#99f6e4" />
      {rows.map((y, i) => (
        <g key={`ats-${y}`}>
          <rect x="25" y={y - 7} width="62" height="14" rx="5" fill="#f0fdfa" stroke="#ccfbf1" />
          <circle cx="32" cy={y} r="3" fill="#2dd4bf" />
          <rect x="39" y={y - 2} width={i === 2 ? 28 : 38} height="4" rx="2" fill="#99f6e4" />
        </g>
      ))}

      {/* The line both ways, through the sync hub */}
      <g stroke="#6ee7b7" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2 5">
        <line x1="96" y1="80" x2="115" y2="80" />
        <line x1="165" y1="80" x2="184" y2="80" />
      </g>
      {animate &&
        ['M96 80 H115', 'M165 80 H184'].map((path, i) => (
          // Hidden until its animation starts (it sits at 0,0 till then)
          <circle key={path} r="3" fill="#10b981" opacity="0">
            <animateMotion dur="1.4s" begin={`${i * 0.7}s`} repeatCount="indefinite" path={path} />
            <animate
              attributeName="opacity"
              values="0;1;1;0"
              dur="1.4s"
              begin={`${i * 0.7}s`}
              repeatCount="indefinite"
            />
          </circle>
        ))}
      <circle cx="140" cy="80" r="25" fill="#fff" stroke="#a7f3d0" strokeWidth="1.5" />
      {animate && (
        <circle cx="140" cy="80" r="25" stroke="#6ee7b7" strokeWidth="2" fill="none">
          <animate attributeName="r" values="25;34" dur="2.4s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0" dur="2.4s" repeatCount="indefinite" />
        </circle>
      )}
      <circle cx="140" cy="80" r="19" fill={`url(#${hub})`} />
      {/* Sync arrows (lucide RefreshCw) */}
      <g
        transform="translate(129.2 69.2) scale(0.9)"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
        <path d="M8 16H3v5" />
      </g>

      {/* Hire Adda: the same jobs, live */}
      <rect
        x="188"
        y="36"
        width="80"
        height="96"
        rx="12"
        fill="#d1fae5"
        transform="rotate(6 228 84)"
      />
      <rect
        x="184"
        y="28"
        width="80"
        height="104"
        rx="12"
        fill="#fff"
        stroke="#a7f3d0"
        strokeWidth="1.5"
      />
      <circle cx="199" cy="44" r="8.5" fill={`url(#${hub})`} />
      <rect x="194.5" y="41.5" width="9" height="6.5" rx="1.6" fill="#fff" />
      <path
        d="M197 41.5v-1.4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.4"
        stroke="#fff"
        strokeWidth="1.3"
        fill="none"
      />
      <rect x="212" y="40" width="42" height="5" rx="2.5" fill="#065f46" opacity="0.6" />
      <rect x="212" y="49" width="26" height="4" rx="2" fill="#a7f3d0" />
      {rows.map((y) => (
        <g key={`board-${y}`}>
          <rect x="193" y={y - 7} width="62" height="14" rx="5" fill="#ecfdf5" stroke="#d1fae5" />
          <rect x="200" y={y - 2} width="30" height="4" rx="2" fill="#a7f3d0" />
          <circle cx="246" cy={y} r="4.5" fill="#10b981" />
          <path
            d={`M243.8 ${y}l1.6 1.6 3-3.4`}
            stroke="#fff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}

      {/* Sparkles */}
      <circle cx="140" cy="36" r="2.4" fill="#a7f3d0" />
      <circle cx="126" cy="44" r="1.6" fill="#6ee7b7" />
      <circle cx="140" cy="128" r="2" fill="#99f6e4" />
      <circle cx="156" cy="120" r="1.5" fill="#a7f3d0" />
    </svg>
  );
}

/** An event leaving Hire Adda, signed, on its way to your system; an API key between them. */
function WebhooksApiArt({ animate }: ArtProps) {
  const id = useId();
  const core = `${id}-core`;
  const route = 'M76 52 C 104 18, 160 16, 186 46';
  const envelope = (
    <>
      <rect
        x="-14"
        y="-10"
        width="28"
        height="20"
        rx="4"
        fill="#fff"
        stroke="#a78bfa"
        strokeWidth="1.5"
      />
      <path
        d="M-11 -6.5 L0 2 L11 -6.5"
        stroke="#a78bfa"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* The signature seal */}
      <circle cx="11" cy="8" r="5.5" fill="#7c3aed" stroke="#fff" strokeWidth="1.5" />
      <path
        d="M8.6 8l1.7 1.7 3-3.2"
        stroke="#fff"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  );
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={core} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
      </defs>

      {/* Links to the API key */}
      <g stroke="#ddd6fe" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5">
        <path d="M58 86 C 62 106, 72 128, 88 132" />
        <path d="M212 132 C 236 132, 248 124, 248 112" />
      </g>

      {/* The event, from Hire Adda */}
      <circle cx="52" cy="62" r="27" fill="#f5f3ff" />
      {animate && (
        <circle cx="52" cy="62" r="21" stroke="#a78bfa" strokeWidth="2" fill="none">
          <animate attributeName="r" values="21;33" dur="2.2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.65;0" dur="2.2s" repeatCount="indefinite" />
        </circle>
      )}
      <circle cx="52" cy="62" r="21" fill={`url(#${core})`} />
      <path d="M55.5 48 L45 64.5 H52.5 L49.5 76 L60 59.5 H52.5 Z" fill="#fff" />

      {/* On its way, signed */}
      <path
        d={route}
        stroke="#c4b5fd"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="4 6"
        fill="none"
      />
      {animate ? (
        <g>
          <animateMotion dur="3.2s" repeatCount="indefinite" path={route} />
          <animate
            attributeName="opacity"
            values="0;1;1;0"
            keyTimes="0;0.15;0.85;1"
            dur="3.2s"
            repeatCount="indefinite"
          />
          {envelope}
        </g>
      ) : (
        <g transform="translate(132 25)">{envelope}</g>
      )}

      {/* Your system: the message arrives, 200 OK */}
      <rect
        x="184"
        y="34"
        width="84"
        height="78"
        rx="12"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <line x1="184" y1="50" x2="268" y2="50" stroke="#f1edfd" strokeWidth="1.5" />
      <circle cx="195" cy="42" r="2.6" fill="#fca5a5" />
      <circle cx="203" cy="42" r="2.6" fill="#fcd34d" />
      <circle cx="211" cy="42" r="2.6" fill="#86efac" />
      <rect x="194" y="58" width="6" height="4" rx="2" fill="#8b5cf6" />
      <rect x="204" y="58" width="40" height="4" rx="2" fill="#ddd6fe" />
      <rect x="202" y="67" width="46" height="4" rx="2" fill="#ede9fe" />
      <rect x="202" y="76" width="30" height="4" rx="2" fill="#c4b5fd" />
      <rect x="194" y="85" width="6" height="4" rx="2" fill="#8b5cf6" />
      <rect x="222" y="92" width="38" height="13" rx="6.5" fill="#dcfce7" stroke="#bbf7d0" />
      <circle cx="229.5" cy="98.5" r="3.8" fill="#22c55e" />
      <path
        d="M227.6 98.5l1.4 1.4 2.6-2.8"
        stroke="#fff"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <rect x="236" y="97" width="18" height="3" rx="1.5" fill="#16a34a" opacity="0.55" />

      {/* An API key with its scope */}
      <rect
        x="88"
        y="118"
        width="124"
        height="28"
        rx="14"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <circle cx="104" cy="132" r="5.5" stroke="#7c3aed" strokeWidth="2.6" fill="none" />
      <g stroke="#7c3aed" strokeWidth="2.6" strokeLinecap="round">
        <line x1="109.5" y1="132" x2="122" y2="132" />
        <line x1="117" y1="132" x2="117" y2="136.5" />
        <line x1="121" y1="132" x2="121" y2="135.5" />
      </g>
      {[132, 140, 148, 156, 164, 172, 180].map((cx) => (
        <circle key={cx} cx={cx} cy="132" r="2.4" fill="#c4b5fd" />
      ))}
      <rect x="188" y="126" width="18" height="12" rx="6" fill="#ede9fe" />
      <rect x="192" y="130.75" width="10" height="2.5" rx="1.25" fill="#8b5cf6" />

      {/* Sparkles */}
      <circle cx="24" cy="30" r="2" fill="#ddd6fe" />
      <circle cx="110" cy="72" r="1.6" fill="#c4b5fd" />
      <circle cx="268" cy="22" r="2" fill="#ddd6fe" />
      <circle cx="160" cy="98" r="1.8" fill="#ddd6fe" />
    </svg>
  );
}

/** One company workspace: its owner, members with their roles and access, someone invited. */
function TeamsArt({ animate }: ArtProps) {
  const id = useId();
  const brand = `${id}-brand`;
  const panel = `${id}-panel`;
  const invite = `${id}-invite`;
  const members = [
    { y: 74, avatar: '#3b82f6', pillBg: '#dbeafe', pillFg: '#3b82f6', joined: true },
    { y: 94, avatar: '#6366f1', pillBg: '#e0e7ff', pillFg: '#6366f1', joined: true },
    { y: 114, avatar: '#a5b4fc', pillBg: '#eef2ff', pillFg: '#a5b4fc', joined: false },
  ];
  const links = [
    'M67 74 C 75 74, 80 78, 88 78',
    'M225 52 C 220 54, 216 58, 212 60',
    'M227 108 C 222 107, 217 105, 212 104',
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={brand} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
        <linearGradient id={panel} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f5f7ff" />
        </linearGradient>
        <linearGradient id={invite} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>

      {/* Everyone joined to the one workspace */}
      <g stroke="#a5b4fc" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5" fill="none">
        {links.map((d) => (
          <path key={d} d={d}>
            {animate && (
              <animate
                attributeName="stroke-dashoffset"
                from="16"
                to="0"
                dur="1.4s"
                repeatCount="indefinite"
              />
            )}
          </path>
        ))}
      </g>

      {/* The company's workspace */}
      <rect
        x="82"
        y="30"
        width="124"
        height="108"
        rx="14"
        fill="#e0e7ff"
        transform="rotate(-5 144 84)"
      />
      <rect
        x="88"
        y="22"
        width="124"
        height="112"
        rx="14"
        fill={`url(#${panel})`}
        stroke="#c7d2fe"
        strokeWidth="1.5"
      />
      <rect x="100" y="34" width="16" height="16" rx="5" fill={`url(#${brand})`} />
      <rect x="104.5" y="39" width="3" height="3" rx="0.8" fill="#fff" />
      <rect x="108.5" y="39" width="3" height="3" rx="0.8" fill="#fff" />
      <rect x="104.5" y="43.5" width="3" height="3" rx="0.8" fill="#fff" />
      <rect x="108.5" y="43.5" width="3" height="3" rx="0.8" fill="#fff" />
      <rect x="122" y="36" width="50" height="6" rx="3" fill="#1e3a8a" opacity="0.7" />
      <rect x="122" y="45.5" width="30" height="4" rx="2" fill="#c7d2fe" />
      <line x1="100" y1="60" x2="200" y2="60" stroke="#eef2ff" strokeWidth="1.5" />

      {/* Members: each with a role and their access (the last one invited) */}
      {members.map((m) => (
        <g key={m.y}>
          <circle cx="106" cy={m.y} r="7.5" fill={m.avatar} />
          <circle cx="106" cy={m.y - 2} r="2.8" fill="#fff" />
          <path d={`M101 ${m.y + 5}a5 5 0 0 1 10 0z`} fill="#fff" />
          <rect x="119" y={m.y - 5} width="38" height="4" rx="2" fill="#334155" opacity="0.32" />
          <rect x="119" y={m.y + 1.5} width="24" height="3" rx="1.5" fill="#e2e8f0" />
          <rect x="164" y={m.y - 5.5} width="26" height="11" rx="5.5" fill={m.pillBg} />
          <rect x="169" y={m.y - 1.25} width="16" height="2.5" rx="1.25" fill={m.pillFg} />
          {m.joined ? (
            <>
              <circle cx="200" cy={m.y} r="5.5" fill="#4f46e5" />
              <path
                d={`M197.4 ${m.y}l1.8 1.8 3.4-3.6`}
                stroke="#fff"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </>
          ) : (
            <circle
              cx="200"
              cy={m.y}
              r="5"
              fill="#fff"
              stroke="#a5b4fc"
              strokeWidth="1.5"
              strokeDasharray="2 2"
            />
          )}
        </g>
      ))}

      {/* The owner */}
      <circle cx="46" cy="72" r="21" fill="#fff" stroke="#c7d2fe" strokeWidth="1.5" />
      <circle cx="46" cy="72" r="16" fill={`url(#${brand})`} />
      <circle cx="46" cy="67" r="5.6" fill="#fff" />
      <path d="M36.5 82a9.5 9.5 0 0 1 19 0z" fill="#fff" />
      <path
        d="M37 46 L40.5 37 L46 43 L51.5 37 L55 46 Z"
        fill="#fbbf24"
        stroke="#f59e0b"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <rect x="37" y="45.5" width="18" height="3.5" rx="1.5" fill="#f59e0b" />

      {/* An invitation on its way */}
      <circle cx="252" cy="36" r="11" fill="#e0e7ff" />
      {animate && (
        <circle cx="240" cy="46" r="15" stroke="#818cf8" strokeWidth="2" fill="none">
          <animate attributeName="r" values="15;24" dur="2.4s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0" dur="2.4s" repeatCount="indefinite" />
        </circle>
      )}
      <circle cx="240" cy="46" r="15" fill={`url(#${invite})`} />
      <path d="M240 39.5v13M233.5 46h13" stroke="#fff" strokeWidth="2.75" strokeLinecap="round" />

      {/* Access kept to each person's role */}
      <path
        d="M240 96l13 5v9c0 8-5.5 12.5-13 14.5-7.5-2-13-6.5-13-14.5v-9z"
        fill="#fff"
        stroke="#c7d2fe"
        strokeWidth="1.5"
      />
      <path
        d="M234.5 110.5l4 4 7-7.5"
        stroke="#4f46e5"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* Sparkles */}
      <circle cx="30" cy="112" r="2.5" fill="#c7d2fe" />
      <circle cx="64" cy="124" r="1.8" fill="#a5b4fc" />
      <circle cx="264" cy="80" r="2" fill="#c7d2fe" />
      <circle cx="74" cy="34" r="1.6" fill="#c7d2fe" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* The cards                                                           */
/* ------------------------------------------------------------------ */

type Accent = 'emerald' | 'violet' | 'blue';

const ACCENTS: Record<
  Accent,
  {
    wash: string;
    glow: string;
    bar: string;
    tile: string;
    text: string;
    check: string;
    chip: string;
    dot: string;
    hoverBorder: string;
  }
> = {
  emerald: {
    wash: 'from-emerald-50 via-teal-50/60 to-white',
    glow: 'bg-emerald-400/35',
    bar: 'from-emerald-500 to-teal-600',
    tile: 'from-emerald-500 to-teal-600',
    text: 'text-emerald-700',
    check: 'text-emerald-600',
    chip: 'border-emerald-100 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-500',
    hoverBorder: 'hover:border-emerald-300',
  },
  violet: {
    wash: 'from-violet-50 via-purple-50/60 to-white',
    glow: 'bg-violet-400/35',
    bar: 'from-violet-500 to-purple-600',
    tile: 'from-violet-500 to-purple-600',
    text: 'text-violet-700',
    check: 'text-violet-600',
    chip: 'border-violet-100 bg-violet-50 text-violet-800',
    dot: 'bg-violet-500',
    hoverBorder: 'hover:border-violet-300',
  },
  blue: {
    wash: 'from-blue-50 via-indigo-50/60 to-white',
    glow: 'bg-indigo-400/35',
    bar: 'from-blue-500 to-indigo-600',
    tile: 'from-blue-500 to-indigo-600',
    text: 'text-indigo-700',
    check: 'text-indigo-600',
    chip: 'border-indigo-100 bg-indigo-50 text-indigo-800',
    dot: 'bg-indigo-500',
    hoverBorder: 'hover:border-indigo-300',
  },
};

interface Feature {
  title: string;
  /** Who gets it: shown on the illustration */
  availability: string;
  description: string;
  points: string[];
  chips: string[];
  /** Chips are code (event names) */
  codeChips?: boolean;
  cta: string;
  href: string;
  icon: LucideIcon;
  accent: Accent;
  Art: (props: ArtProps) => React.JSX.Element;
}

const FEATURES: Feature[] = [
  {
    title: 'Connect your ATS',
    availability: 'Free',
    description:
      'Your open jobs flow in from your applicant tracking system and stay in step with it, so you never post a job twice.',
    points: [
      '16 ATS, plus any XML job feed or careers site',
      'Edits and closures in your ATS sync here automatically',
      'Disconnect any time; its jobs close with it',
    ],
    chips: ['Greenhouse', 'Lever', 'Workday', 'Zoho Recruit', '+12 more'],
    cta: 'How it works',
    href: '/employers/feeds#connect',
    icon: Cable,
    accent: 'emerald',
    Art: AtsConnectArt,
  },
  {
    title: 'Webhooks & API',
    availability: 'With job & CV plans',
    description:
      'Send hiring events to your own systems the moment they happen, and read your jobs and applications through a secure API.',
    points: [
      'Real-time events for applications, jobs and more',
      'Signed messages, retried for up to a day',
      'Read-only API keys with scoped access',
    ],
    chips: ['application.submitted', 'job.posted', 'cv.unlocked'],
    codeChips: true,
    cta: 'Developer docs',
    href: '/developers',
    icon: Webhook,
    accent: 'violet',
    Art: WebhooksApiArt,
  },
  {
    title: 'Hiring teams',
    availability: 'With CV Enterprise',
    description:
      'Work as one team on one company account, sharing jobs, applicants, credits and the plan, with the right access for each person.',
    points: [
      'Invite recruiters, hiring managers and admins',
      'Set each person’s role and permissions',
      'See team activity and credit use per member',
    ],
    chips: ['Admin', 'Recruiter', 'Hiring Manager', 'Viewer'],
    cta: 'See CV Enterprise',
    href: `${ROUTES.BILLING.PRICING_EMPLOYER}#employer_cv_enterprise_custom`,
    icon: UsersRound,
    accent: 'blue',
    Art: TeamsArt,
  },
];

function FeatureCard({ feature, animate }: { feature: Feature; animate: boolean }) {
  const a = ACCENTS[feature.accent];
  const { Art, icon: Icon } = feature;
  return (
    <Link
      href={feature.href}
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl @xl:flex-row',
        a.hoverBorder,
      )}
    >
      {/* Top accent bar — wipes in on hover */}
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-x-0 top-0 z-20 h-1 origin-left scale-x-0 bg-gradient-to-r transition-transform duration-300 group-hover:scale-x-100',
          a.bar,
        )}
      />

      {/* Visual band: above the text, or beside it when the card is wide */}
      <div
        className={cn(
          'relative h-44 shrink-0 overflow-hidden bg-gradient-to-br @xl:h-auto @xl:w-[46%]',
          a.wash,
        )}
      >
        {/* A faint dot grid */}
        <div
          aria-hidden="true"
          className="absolute inset-0 [background-image:radial-gradient(rgb(148_163_184/0.28)_1px,transparent_1px)] [background-size:16px_16px] opacity-70"
        />
        {/* Blurred accent glow — brightens and grows on hover */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute top-1/2 left-1/2 h-36 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-2xl transition-all duration-500 group-hover:scale-125 group-hover:opacity-90',
            a.glow,
          )}
        />
        {/* Who gets it */}
        <span className="absolute top-3 left-3 z-10 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[var(--text)] shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
          <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', a.dot)} />
          <span className="truncate">{feature.availability}</span>
        </span>
        {/* Illustration — scales up on hover */}
        <div className="absolute inset-0 flex items-center justify-center px-4 pt-9 pb-3 transition-transform duration-500 ease-out group-hover:scale-105 @xl:px-6 @xl:pt-10 @xl:pb-6">
          <Art animate={animate} />
        </div>
        {/* Fade into the text: below on a stacked card, to the right on a wide one */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-b from-transparent to-white @xl:hidden"
        />
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 hidden w-10 bg-gradient-to-r from-transparent to-white @xl:block"
        />
      </div>

      {/* Content */}
      <div className="relative flex min-w-0 flex-1 flex-col p-5 pt-3 sm:p-6 sm:pt-4 @xl:p-7">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6',
              a.tile,
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="min-w-0 text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl">
            {feature.title}
          </h3>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          {feature.description}
        </p>
        <ul className="mt-4 space-y-2">
          {feature.points.map((point) => (
            <li key={point} className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
              <Check className={cn('mt-0.5 h-4 w-4 shrink-0', a.check)} aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {feature.chips.map((chip) => (
            <span
              key={chip}
              className={cn(
                'inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 font-medium',
                feature.codeChips ? 'font-mono text-[11px]' : 'text-xs',
                a.chip,
              )}
            >
              <span className="truncate">{chip}</span>
            </span>
          ))}
        </div>
        {/* CTA — pinned to the bottom so the cards line up */}
        <div className="mt-auto pt-5">
          <span
            className={cn(
              'flex items-center gap-1.5 border-t border-[var(--border)] pt-4 text-sm font-semibold transition-all duration-300 group-hover:gap-2.5',
              a.text,
            )}
          >
            {feature.cta}
            <ArrowRight
              className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function EmployerTeamsIntegrations() {
  const animate = useMotionOk();
  return (
    <section
      id="teams-integrations"
      aria-labelledby="teams-integrations-title"
      // From the offerings' background above to the next section's below, so
      // neither edge shows a seam
      className="relative scroll-mt-24 overflow-hidden bg-gradient-to-b from-[var(--bg)] to-[var(--bg-secondary)] px-4 py-16 sm:py-20"
    >
      {/* Backdrop: a dot grid fading out towards the edges, and a brand glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [background-image:radial-gradient(rgb(148_163_184/0.22)_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_40%,#000_30%,transparent_80%)] [background-size:22px_22px]"
      />
      <div
        aria-hidden="true"
        className="bg-primary/10 pointer-events-none absolute -top-32 left-1/2 h-80 w-[min(56rem,100%)] -translate-x-1/2 rounded-full blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl">
        {/* ── Header ── */}
        <motion.div
          className="mx-auto max-w-2xl text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          <span className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
            <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
            Teams &amp; integrations
          </span>
          <h2
            id="teams-integrations-title"
            className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl"
          >
            Built for how your team hires
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
            Sync jobs from your applicant tracking system, send hiring events to your own tools, and
            bring your whole hiring team onto one company account.
          </p>
        </motion.div>

        {/* ── Feature cards: stacked on phones, wide rows on tablets, three across from lg ── */}
        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {FEATURES.map((feature, i) => (
            <motion.div
              key={feature.title}
              className="@container h-full"
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.45, delay: Math.min(i * 0.1, 0.4) }}
            >
              <FeatureCard feature={feature} animate={animate} />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
