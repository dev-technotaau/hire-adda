'use client';

import { use, useId, useState, type ReactNode } from 'react';
import {
  Briefcase,
  Building2,
  CalendarClock,
  ChevronDown,
  Clock3,
  ExternalLink,
  GraduationCap,
  IndianRupee,
  Laptop,
  MapPin,
  MoonStar,
  Users,
  type LucideIcon,
} from 'lucide-react';
import BenefitChips from '@/components/benefits/BenefitChips';
import { countEvent } from '@/lib/community/api';
import {
  ageLabel,
  genderLabel,
  licenceLabel,
  postFacts,
  roleFacts,
  type Fact,
  type FactKey,
} from '@/lib/community/format';
import { hasText } from '@/lib/community/post-html';
import { PostIdContext } from '@/lib/community/reach';
import type { CommunityPost, PostRequirement, PostRole } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import PostText from './PostText';
import { isOwnSiteLink, postLinkProps } from '@/lib/community/own-links';

/**
 * A requirement's parts (docs/community-feed/PLAN.md 5.4): the company, the
 * main facts, each role, and everything else under "Show details".
 */

const ICONS: Record<FactKey, LucideIcon> = {
  pay: IndianRupee,
  experience: Briefcase,
  place: MapPin,
  openings: Users,
  jobType: Clock3,
  workMode: Laptop,
  shift: MoonStar,
  education: GraduationCap,
};

export function Facts({ facts, className }: { facts: Fact[]; className?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl className={cn('grid grid-cols-1 gap-x-4 gap-y-2 @[26rem]:grid-cols-2', className)}>
      {facts.map((fact) => {
        const Icon = ICONS[fact.key];
        return (
          <div key={fact.key} className="flex min-w-0 items-start gap-2.5">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
            <div className="min-w-0 text-sm">
              <dt className="sr-only">{fact.name}</dt>
              <dd
                dir="auto"
                className={cn(
                  '[overflow-wrap:anywhere] text-[var(--text)]',
                  fact.key === 'pay' && 'font-semibold',
                )}
              >
                {fact.value}
              </dd>
            </div>
          </div>
        );
      })}
    </dl>
  );
}

/** "ABC Consultants · IT services", or that its name is hidden */
export function CompanyLine({ requirement }: { requirement: PostRequirement }) {
  const { company, companyHidden, industry, agency } = requirement;
  if (!company && !companyHidden && !industry && !agency) return null;
  return (
    <div className="flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
      <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
      <p className="min-w-0 [overflow-wrap:anywhere]" dir="auto">
        {company ? (
          <span className="font-semibold text-[var(--text)]">{company}</span>
        ) : (
          companyHidden && (
            <span className="font-semibold text-[var(--text)]">Company name hidden</span>
          )
        )}
        {industry && (company || companyHidden ? ' · ' : '') + industry}
        {agency && (
          <span className="block">
            Hiring through <span className="text-[var(--text)]">{agency}</span>
          </span>
        )}
      </p>
    </div>
  );
}

export function Chips({
  items,
  label,
  most = 12,
}: {
  items: string[];
  label: string;
  most?: number;
}) {
  if (items.length === 0) return null;
  const rest = items.length - most;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {items.slice(0, most).map((item) => (
        <li
          key={item}
          dir="auto"
          className="max-w-full rounded-full bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs font-medium [overflow-wrap:anywhere] text-slate-700"
        >
          {item}
        </li>
      ))}
      {rest > 0 && (
        <li className="px-1 py-1 text-xs font-medium text-[var(--text-secondary)]">+{rest} more</li>
      )}
    </ul>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold text-[var(--text)]">{title}</p>
      {children}
    </div>
  );
}

function Rows({ rows }: { rows: Array<[string, string]> }) {
  const shown = rows.filter(([, value]) => value);
  if (shown.length === 0) return null;
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm @[26rem]:grid-cols-2">
      {shown.map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-xs text-[var(--text-secondary)]">{name}</dt>
          <dd dir="auto" className="[overflow-wrap:anywhere] text-[var(--text)]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface TextProps {
  inert: boolean;
  onShowContact?: () => void;
}

/** What a role has besides its facts and its must-have skills */
const extraRows = (role: PostRole): Array<[string, string]> => [
  ['Department', role.department ?? ''],
  ['Subjects', role.subjects.join(', ')],
  ['Passing years', role.batches.join(', ')],
  ['Languages', role.languages.join(', ')],
  ['Certificates', role.certificates.join(', ')],
  ['Driving licence', licenceLabel(role.licence)],
  ['Joining', role.joining],
  ['Age', ageLabel(role)],
  ['Gender', genderLabel(role.gender)],
  ['Incentives', role.incentives],
  ['Travel', role.travel ? 'Required' : ''],
  ['Accommodation', role.accommodation ? 'Provided' : ''],
  ['Bond', role.bond],
];

const hasRoleDetails = (role: PostRole): boolean =>
  hasText(role.responsibilities) ||
  hasText(role.requirements) ||
  hasText(role.benefits) ||
  role.benefitItems.length > 0 ||
  role.goodSkills.length > 0 ||
  extraRows(role).some(([, value]) => value);

/** Everything about a role that isn't in its facts */
function RoleDetails({ role, inert, onShowContact }: { role: PostRole } & TextProps) {
  const rich = (html: string) => (
    <PostText html={html} inert={inert} onShowContact={onShowContact} className="text-sm" />
  );
  return (
    <div className="space-y-4">
      {hasText(role.responsibilities) && (
        <Block title="Responsibilities">{rich(role.responsibilities)}</Block>
      )}
      {hasText(role.requirements) && <Block title="Requirements">{rich(role.requirements)}</Block>}
      {role.goodSkills.length > 0 && (
        <Block title="Good to have">
          <Chips items={role.goodSkills} label="Good-to-have skills" most={30} />
        </Block>
      )}
      {(hasText(role.benefits) || role.benefitItems.length > 0) && (
        <Block title="Benefits">
          <BenefitChips items={role.benefitItems} max={40} />
          {hasText(role.benefits) && rich(role.benefits)}
        </Block>
      )}
      <Rows rows={extraRows(role)} />
    </div>
  );
}

/** What's behind "Show details" that isn't about one role */
function MoreDetails({ requirement, inert }: { requirement: PostRequirement; inert: boolean }) {
  const { about, website, interviewMode, interviewRounds, reference, company } = requirement;
  const postId = use(PostIdContext);
  return (
    <>
      {(about || website) && (
        <Block title={company ? `About ${company}` : 'About the company'}>
          {about && (
            <p
              dir="auto"
              className="text-sm [overflow-wrap:anywhere] whitespace-pre-line text-[var(--text)]"
            >
              {about}
            </p>
          )}
          {website?.url &&
            (inert ? (
              <span className="text-primary text-sm font-medium">{website.site}</span>
            ) : (
              <a
                href={website.url}
                // Our own pages open here and pass their weight; others: a new tab, nofollow ugc
                {...postLinkProps(website.url)}
                onClick={() => {
                  if (postId) countEvent(postId, 'link');
                }}
                className="text-primary inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm font-medium underline underline-offset-2 sm:pointer-fine:min-h-8"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{website.site}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {!isOwnSiteLink(website.url) && (
                  <span className="sr-only">(opens in a new tab)</span>
                )}
              </a>
            ))}
        </Block>
      )}
      <Rows
        rows={[
          ['Interview', interviewMode],
          ['Interview rounds', interviewRounds],
          ['Reference', reference],
        ]}
      />
    </>
  );
}

const hasMore = (r: PostRequirement): boolean =>
  Boolean(r.about || r.website?.url || r.interviewMode || r.interviewRounds || r.reference);

/** Opens and closes in place; its own page shows it all from the start */
function Opens({
  label,
  openLabel,
  start,
  children,
}: {
  label: string;
  openLabel: string;
  start: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(start);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="text-primary focus-visible:ring-primary/50 inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none sm:pointer-fine:min-h-8"
      >
        {open ? openLabel : label}
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <div id={id} hidden={!open} className="mt-2 space-y-4">
        {open && children}
      </div>
    </div>
  );
}

/** One of several roles: its main facts always show, and the rest opens */
function RoleRow({
  role,
  start,
  inert,
  onShowContact,
}: { role: PostRole; start: boolean } & TextProps) {
  const id = useId();
  const [open, setOpen] = useState(start);
  const facts = roleFacts(role);
  const line = ['openings', 'pay', 'place', 'experience']
    .map((key) => facts.find((f) => f.key === key)?.value)
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="rounded-xl border border-[var(--border)]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="focus-visible:ring-primary/50 flex min-h-11 w-full items-start gap-3 rounded-xl p-3 text-left transition-colors hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span
            dir="auto"
            className="block text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
          >
            {role.title || 'Role'}
          </span>
          {line && (
            <span
              dir="auto"
              className="mt-0.5 block text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
            >
              {line}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'mt-0.5 h-5 w-5 shrink-0 text-[var(--text-secondary)] transition-transform motion-reduce:transition-none',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>
      <div id={id} hidden={!open} className="space-y-4 px-3 pb-4">
        {open && (
          <>
            <Facts facts={facts} />
            <Chips items={role.skills} label="Skills" most={30} />
            <RoleDetails role={role} inert={inert} onShowContact={onShowContact} />
          </>
        )}
      </div>
    </li>
  );
}

/** Its roles, and everything else it says */
export function RequirementDetails({
  post,
  requirement,
  page,
  inert,
  onShowContact,
}: {
  post: CommunityPost;
  requirement: PostRequirement;
  /** On its own page, everything is open from the start */
  page: boolean;
} & TextProps) {
  const { roles } = requirement;
  const text = { inert, onShowContact };
  const [only] = roles;
  const single = roles.length === 1;
  const more = hasMore(requirement);
  const details = single ? hasRoleDetails(only) || more : more;

  return (
    <div className="space-y-3">
      {single ? (
        <Chips items={only.skills} label="Skills" most={page ? 30 : 12} />
      ) : (
        roles.length > 1 && (
          <ul className="space-y-2" aria-label={`${roles.length} roles in ${post.title}`}>
            {roles.map((role, i) => (
              <RoleRow key={i} role={role} start={page} {...text} />
            ))}
          </ul>
        )
      )}
      {details && (
        <Opens
          label={single ? 'Show details' : 'Show more details'}
          openLabel="Hide details"
          start={page}
        >
          {single && <RoleDetails role={only} {...text} />}
          <MoreDetails requirement={requirement} inert={inert} />
        </Opens>
      )}
    </div>
  );
}

/** A requirement's main facts: its one role's, or all of them together */
export const PostFacts = ({ post }: { post: CommunityPost }) => <Facts facts={postFacts(post)} />;

export function ApplyBy({ day }: { day: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-[var(--text)]">
      <CalendarClock className="h-4 w-4 shrink-0 text-blue-800" aria-hidden="true" />
      <span>
        Last date to apply: <span className="font-semibold">{day}</span>
      </span>
    </p>
  );
}
