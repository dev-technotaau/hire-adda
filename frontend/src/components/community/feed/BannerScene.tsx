'use client';

import { useId, type ReactNode } from 'react';
import {
  ArrowUp,
  BarChart3,
  Briefcase,
  CalendarPlus,
  Check,
  ChevronDown,
  Eye,
  GraduationCap,
  IndianRupee,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Play,
  ThumbsUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import { gradientOf } from '@/lib/community/palette';
import { cn } from '@/lib/utils';
import PublisherAvatar from '../PublisherAvatar';

/**
 * The banner's picture (docs/community-feed/PLAN.md 5.2): a wall of posts
 * like the ones in the feed, drifting slowly past, with the two things people
 * come for in front: what's new, and how to contact the recruiter.
 *
 * It's only decoration, and its posts are made up. FeedBanner adds it in the
 * browser, only where there's room, so phones never load it and it isn't in
 * the page search engines read. Its movement (globals.css, "community-") only
 * ever slides, and stops for people who ask for less motion.
 */

const OUR_LOGO = '/icons/community-logo.webp';

// ── What a post is made of ──

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-2xl bg-white p-3.5 text-[var(--text)] shadow-[0_14px_34px_-10px_rgb(3_12_40/0.6)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Who posted it: Hire Adda, or someone's letter on one of the gradients */
function By({ name, when, gradient }: { name?: string; when: string; gradient?: number }) {
  return (
    <div className="flex items-center gap-2">
      <PublisherAvatar
        size="sm"
        publisher={{
          logo: name ? null : OUR_LOGO,
          letter: (name ?? 'H').charAt(0),
          gradient: gradient ?? 0,
        }}
      />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-xs font-semibold">{name ?? 'Hire Adda'}</p>
        <p className="text-[10px] text-[var(--text-muted)]">{when}</p>
      </div>
    </div>
  );
}

const LABELS = {
  Urgent: 'bg-red-50 text-red-800 ring-red-200',
  'Walk-in': 'bg-blue-50 text-blue-900 ring-blue-200',
  Freshers: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  'Work from home': 'bg-violet-50 text-violet-900 ring-violet-200',
} as const;

function Requirement({
  labels,
  title,
  facts,
  by,
}: {
  labels: Array<keyof typeof LABELS>;
  title: string;
  facts: Array<[icon: LucideIcon, text: string]>;
  by: ReactNode;
}) {
  return (
    <Card>
      {by}
      <div className="mt-2.5 flex gap-1.5">
        {labels.map((label) => (
          <span
            key={label}
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
              LABELS[label],
            )}
          >
            {label}
          </span>
        ))}
      </div>
      <p className="mt-2 text-sm leading-snug font-bold">{title}</p>
      <div className="mt-2 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
        {facts.map(([Icon, text]) => (
          <p key={text} className="flex items-center gap-1.5">
            <Icon className="text-primary h-3.5 w-3.5 shrink-0" />
            {text}
          </p>
        ))}
      </div>
      <div className="bg-primary mt-3 flex h-8 items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold text-white">
        <Eye className="h-3.5 w-3.5" /> Show contact
        <Phone className="h-3 w-3" />
        <BrandIcon name="whatsapp" className="h-3 w-3" />
        <Mail className="h-3 w-3" />
      </div>
    </Card>
  );
}

// ── The posts ──

function FieldSales() {
  return (
    <Requirement
      by={<By when="Just now" />}
      labels={['Urgent', 'Walk-in']}
      title="Field Sales Executive"
      facts={[
        [IndianRupee, '₹18,000 to 28,000 a month'],
        [MapPin, 'Noida, Ghaziabad'],
        [Users, '12 openings'],
      ]}
    />
  );
}

function Support() {
  return (
    <Requirement
      by={<By name="Priya" gradient={2} when="8 min ago" />}
      labels={['Work from home']}
      title="Customer Support Associate"
      facts={[
        [IndianRupee, '₹22,000 a month'],
        [GraduationCap, 'Freshers can apply'],
        [Users, '25 openings'],
      ]}
    />
  );
}

function Accountant() {
  return (
    <Requirement
      by={<By name="Rahul" gradient={1} when="1 hour ago" />}
      labels={['Freshers']}
      title="Junior Accountant"
      facts={[
        [IndianRupee, '₹3.2 LPA'],
        [MapPin, 'Pune'],
        [Briefcase, '0 to 2 years'],
      ]}
    />
  );
}

/** A walk-in's poster: a calendar page with its day ticked */
function WalkIn() {
  const id = useId();
  return (
    <Card className="overflow-hidden p-0">
      <div className="p-3.5 pb-2.5">
        <By when="20 min ago" />
      </div>
      <svg viewBox="0 0 224 124" className="block h-auto w-full" focusable="false">
        <defs>
          <linearGradient id={`${id}-warm`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f59a1b" />
            <stop offset="0.55" stopColor="#e8620f" />
            <stop offset="1" stopColor="#b8350f" />
          </linearGradient>
          <linearGradient id={`${id}-page`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#ffe9d1" />
          </linearGradient>
        </defs>
        <rect width="224" height="124" fill={`url(#${id}-warm)`} />
        <circle cx="196" cy="18" r="62" fill="#ffffff" opacity="0.12" />
        <circle cx="214" cy="112" r="46" fill="#ffffff" opacity="0.1" />
        <g fill="#ffffff" fontFamily="inherit">
          <text x="16" y="34" fontSize="9" fontWeight="700" letterSpacing="1.6">
            WALK-IN
          </text>
          <text x="16" y="62" fontSize="20" fontWeight="800">
            This
          </text>
          <text x="16" y="84" fontSize="20" fontWeight="800">
            Saturday
          </text>
          <text x="16" y="105" fontSize="10.5" fontWeight="600">
            10 AM to 4 PM
          </text>
        </g>
        <g transform="translate(136 34) rotate(7)">
          <rect x="3" y="5" width="60" height="58" rx="10" fill="#6b1d05" opacity="0.35" />
          <rect width="60" height="58" rx="10" fill={`url(#${id}-page)`} />
          <path d="M0 17 V10 A10 10 0 0 1 10 0 H50 A10 10 0 0 1 60 10 V17 Z" fill="#1e5caf" />
          <path
            d="M17 -5 V6 M43 -5 V6"
            stroke="#ffffff"
            strokeWidth="3.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M19 37 L27 45 L42 28"
            stroke="#16a34a"
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </g>
      </svg>
      <div className="flex gap-4 px-3.5 py-2.5 text-[10px] font-semibold text-[var(--text-secondary)]">
        <span className="flex items-center gap-1">
          <Navigation className="h-3 w-3" /> Directions
        </span>
        <span className="flex items-center gap-1">
          <CalendarPlus className="h-3 w-3" /> Add to calendar
        </span>
      </div>
    </Card>
  );
}

function Poll() {
  return (
    <Card>
      <p className="flex items-center gap-1.5 text-xs font-bold">
        <BarChart3 className="text-primary h-3.5 w-3.5" /> Which job suits you?
      </p>
      <div className="mt-2.5 space-y-1.5">
        {(
          [
            ['Full-time', 58],
            ['Work from home', 27],
            ['Part-time', 15],
          ] as const
        ).map(([label, part]) => (
          <div
            key={label}
            className="relative flex items-center justify-between overflow-hidden rounded-lg border border-[var(--border)] px-2 py-1.5 text-[10px] font-semibold"
          >
            <span
              className="bg-primary-light absolute inset-y-0 left-0"
              style={{ width: `${part}%` }}
            />
            <span className="relative">{label}</span>
            <span className="relative tabular-nums">{part}%</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** A short text post on one of the feed's backgrounds */
function TextPost({
  text,
  when,
  colours,
}: {
  text: string;
  when: string;
  colours: readonly [string, string];
}) {
  return (
    <Card className="overflow-hidden p-0">
      <div className="p-3.5 pb-2.5">
        <By when={when} />
      </div>
      <p
        className="flex h-28 items-center justify-center px-5 text-center text-[13px] leading-snug font-bold text-white"
        style={{ backgroundImage: gradientOf(colours) }}
      >
        {text}
      </p>
      <div className="flex gap-4 px-3.5 py-2.5 text-[10px] font-semibold text-[var(--text-secondary)]">
        <span className="text-primary flex items-center gap-1">
          <ThumbsUp className="h-3 w-3" /> Useful
        </span>
      </div>
    </Card>
  );
}

/** How tall each bar of the voice note is */
const VOICE = [5, 9, 14, 8, 17, 22, 13, 7, 16, 24, 18, 10, 6, 12, 20, 15, 9, 5, 11, 7];

function VoiceNote() {
  return (
    <Card>
      <p className="text-xs font-bold">A message from the recruiter</p>
      <div className="mt-2.5 flex items-center gap-2.5">
        <span className="bg-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white">
          <Play className="h-3.5 w-3.5 translate-x-px fill-current" />
        </span>
        <svg viewBox="0 0 120 26" className="h-6 min-w-0 flex-1" focusable="false">
          {VOICE.map((height, i) => (
            <rect
              key={i}
              x={i * 6}
              y={13 - height / 2}
              width="3"
              height={height}
              rx="1.5"
              fill={i < 8 ? '#1e5caf' : '#b6c8e0'}
            />
          ))}
        </svg>
        <span className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
          0:42
        </span>
      </div>
    </Card>
  );
}

function Video() {
  return (
    <Card className="overflow-hidden p-0">
      <div
        className="relative flex h-28 items-center justify-center"
        style={{ backgroundImage: gradientOf(['#0f766e', '#134e9b']) }}
      >
        <span className="absolute -top-8 -right-6 h-24 w-24 rounded-full bg-white/10" />
        <span className="absolute -bottom-10 -left-4 h-24 w-24 rounded-full bg-white/10" />
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#134e9b] shadow-lg">
          <Play className="h-4.5 w-4.5 translate-x-0.5 fill-current" />
        </span>
        <span className="absolute right-2 bottom-2 rounded bg-black/55 px-1.5 py-0.5 text-[9px] font-semibold text-white tabular-nums">
          0:58
        </span>
      </div>
      <p className="px-3.5 py-2.5 text-xs font-bold">Walk-in tips in one minute</p>
    </Card>
  );
}

function Roles() {
  return (
    <Card>
      <p className="text-sm leading-snug font-bold">3 roles at one store</p>
      <div className="mt-2.5 space-y-1.5">
        {(
          [
            ['Store Manager', '2 openings'],
            ['Cashier', '6 openings'],
            ['Delivery Partner', '10 openings'],
          ] as const
        ).map(([role, openings]) => (
          <div
            key={role}
            className="flex items-center justify-between rounded-lg border border-[var(--border)] px-2 py-1.5"
          >
            <span className="leading-tight">
              <span className="block text-[11px] font-semibold">{role}</span>
              <span className="block text-[10px] text-[var(--text-muted)]">{openings}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Popular() {
  return (
    <Card>
      <p className="text-xs font-bold">Popular now</p>
      <div className="text-primary mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
        {['#PuneJobs', '#Freshers', '#WalkInToday', '#SalesJobs'].map((tag) => (
          <span key={tag} className="bg-primary-50 rounded-full px-2 py-1">
            {tag}
          </span>
        ))}
      </div>
    </Card>
  );
}

function Checklist() {
  return (
    <Card>
      <p className="text-xs font-bold">Going to a walk-in? Take:</p>
      <div className="mt-2 space-y-1.5 text-[11px] text-[var(--text-secondary)]">
        {['2 printed resumes', 'An ID card', '2 passport photos'].map((item) => (
          <p key={item} className="flex items-center gap-1.5">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
            </span>
            {item}
          </p>
        ))}
      </div>
    </Card>
  );
}

// ── The wall ──

/**
 * Posts sliding past, up or down. They're there twice, so moving back to the
 * start can't be seen.
 */
function Column({
  seconds,
  down = false,
  className,
  children,
}: {
  seconds: number;
  down?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('w-56 shrink-0', className)}>
      <div
        className="community-drift"
        style={{
          animationDuration: `${seconds}s`,
          animationDirection: down ? 'reverse' : 'normal',
        }}
      >
        {[0, 1].map((copy) => (
          <div key={copy} className="space-y-4 pb-4">
            {children}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function BannerScene() {
  return (
    <div
      aria-hidden="true"
      data-nosnippet
      translate="no"
      className="community-appear pointer-events-none absolute inset-y-0 right-0 w-[46%] select-none lg:w-[54%]"
    >
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(60%_90%_at_62%_35%,rgb(56_189_248/0.6),transparent)]" />
        <div className="absolute -top-20 left-4 flex origin-top-left rotate-[-8deg] gap-4 lg:left-10">
          <Column seconds={70} className="-mt-6">
            <Checklist />
            <FieldSales />
            <Video />
            <Poll />
          </Column>
          <Column seconds={85} down className="mt-4">
            <WalkIn />
            <Support />
            <VoiceNote />
            <TextPost
              text="First interview this week? Save these five answers."
              when="2 hours ago"
              colours={['#6d28d9', '#be185d']}
            />
          </Column>
          <Column seconds={75} className="-mt-4">
            <Roles />
            <TextPost
              text="Which city should we share more jobs from?"
              when="1 hour ago"
              colours={['#0f766e', '#15803d']}
            />
            <Accountant />
            <Popular />
          </Column>
        </div>
      </div>

      {/* In front of the wall: what's new, and the ways to reach a recruiter */}
      <div className="community-bob absolute top-6 -left-10 hidden items-center gap-2 rounded-full bg-white py-1.5 pr-4 pl-1.5 text-xs font-bold text-[var(--text)] shadow-[0_12px_30px_-6px_rgb(3_12_40/0.65)] lg:flex">
        <span className="bg-primary flex h-7 w-7 items-center justify-center rounded-full text-white">
          <ArrowUp className="h-4 w-4" />
        </span>
        3 new posts
      </div>
      <div
        className="community-bob absolute bottom-6 left-2 hidden items-center gap-2 rounded-full bg-white p-1.5 shadow-[0_12px_30px_-6px_rgb(3_12_40/0.65)] lg:flex"
        style={{ animationDelay: '-3.5s' }}
      >
        <span className="bg-primary flex h-9 w-9 items-center justify-center rounded-full text-white">
          <Phone className="h-4 w-4" />
        </span>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#25d366] text-white">
          <BrandIcon name="whatsapp" className="h-5 w-5" />
        </span>
        <span className="bg-secondary flex h-9 w-9 items-center justify-center rounded-full text-white">
          <Mail className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}
