'use client';

import { useId, useState } from 'react';
import { ChevronDown, ChevronRight, CircleCheck, ListChecks } from 'lucide-react';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';
import type {
  CheckLevel,
  CheckupSection,
  ResumeCheck,
  ResumeCheckup as Checkup,
  ResumeStrength,
} from '@/types/resume-checkup';

export const STRENGTH_LABEL: Record<ResumeStrength, string> = {
  'not-ready': 'Not ready yet',
  'getting-there': 'Getting there',
  good: 'Good',
  strong: 'Strong',
  excellent: 'Excellent',
};

/** Segments the meter fills for each strength (of four) */
const STRENGTH_STEPS: Record<ResumeStrength, number> = {
  'not-ready': 0,
  'getting-there': 1,
  good: 2,
  strong: 3,
  excellent: 4,
};

/** The profile page's names for its sections */
export const SECTION_LABEL: Record<CheckupSection, string> = {
  personal: 'Personal info',
  experience: 'Experience',
  education: 'Education',
  skills: 'Skills',
  projects: 'Projects',
  certifications: 'Certifications',
  awards: 'Awards',
  languages: 'Languages',
  social: 'Social links',
};

const GROUPS: Array<{ level: CheckLevel; title: string }> = [
  { level: 'required', title: 'Needed for your PDF' },
  { level: 'recommended', title: 'Recommended' },
  { level: 'optional', title: 'Optional extras' },
];

/** The checks a candidate can see: done ones, and open ones not waiting on another */
export function visibleChecks(checkup: Checkup): ResumeCheck[] {
  const done = new Set(checkup.checks.filter((c) => c.done).map((c) => c.id));
  return checkup.checks.filter((c) => c.done || !c.after || done.has(c.after));
}

/** What to do next: everything the PDF still needs, else the first few open checks */
export function nextSteps(checkup: Checkup, count = 3): ResumeCheck[] {
  const open = visibleChecks(checkup).filter((c) => !c.done);
  const required = open.filter((c) => c.level === 'required');
  return required.length ? required : open.slice(0, count);
}

const things = (n: number) => (n === 1 ? 'one more thing' : `${n} more things`);
const steps = (n: number) => (n === 1 ? 'one more step' : `${n} more steps`);

/** The line under the heading: how far along, and what the next steps reach */
export function checkupSummary(checkup: Checkup): string {
  const visible = visibleChecks(checkup);
  const open = visible.filter((c) => !c.done);
  const required = open.filter((c) => c.level === 'required').length;
  if (!checkup.canGenerate) return `Your PDF needs ${things(required)} from your profile.`;
  if (!open.length) return `All ${visible.length} checks done. Nothing left to add.`;
  const done = `${visible.length - open.length} of ${visible.length} checks done`;
  if (checkup.next) {
    return `${done} · ${steps(checkup.next.steps)} to ${STRENGTH_LABEL[checkup.next.strength]}`;
  }
  return open.every((c) => c.level === 'optional') ? `${done}. What’s left is optional.` : done;
}

/** The four-segment strength meter, with its name */
export function StrengthMeter({ checkup, size = 'md' }: { checkup: Checkup; size?: 'sm' | 'md' }) {
  const filled = STRENGTH_STEPS[checkup.strength];
  const label = STRENGTH_LABEL[checkup.strength];
  return (
    <span className="flex flex-none items-center gap-2">
      <span
        className={cn(
          'font-semibold',
          size === 'sm' ? 'text-xs' : 'text-sm',
          checkup.strength === 'not-ready' ? 'text-amber-800' : 'text-[var(--text)]',
        )}
      >
        {label}
      </span>
      <span
        role="meter"
        aria-label="Resume strength"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={checkup.score}
        aria-valuetext={label}
        className="flex gap-0.5"
      >
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              'rounded-full',
              size === 'sm' ? 'h-1.5 w-3' : 'h-2 w-5',
              i <= filled ? 'bg-primary' : 'bg-[var(--border)]',
            )}
          />
        ))}
      </span>
    </span>
  );
}

/** The builder's header button: the strength at a glance, the checkup on a click */
export function CheckupButton({ checkup, onClick }: { checkup: Checkup; onClick: () => void }) {
  return (
    <Tooltip content="Resume checkup: what your resume has, and what would make it stronger">
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        aria-label={`Resume checkup: ${STRENGTH_LABEL[checkup.strength]}`}
        className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] px-2.5 text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
      >
        <ListChecks className="h-4 w-4 flex-none text-[var(--text-muted)]" aria-hidden="true" />
        <span className="hidden text-xs font-medium 2xl:inline">Checkup</span>
        <StrengthMeter checkup={checkup} size="sm" />
      </button>
    </Tooltip>
  );
}

/** An open check: what to do, why, and where (the whole row goes there) */
function CheckRow({ check, onGo }: { check: ResumeCheck; onGo: (check: ResumeCheck) => void }) {
  const id = useId();
  return (
    <button
      type="button"
      onClick={() => onGo(check)}
      // Named by what to do and where; the detail and the why describe it
      aria-labelledby={`${id}-action ${id}-where`}
      aria-describedby={check.detail ? `${id}-detail ${id}-why` : `${id}-why`}
      className="group flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[var(--bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--border-focus)]"
    >
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 h-4 w-4 flex-none rounded-full border-2',
          check.level === 'required'
            ? 'border-amber-500'
            : check.level === 'recommended'
              ? 'border-[var(--border-hover)]'
              : 'border-dashed border-[var(--border-hover)]',
        )}
      />
      <span className="min-w-0 flex-1">
        <span
          id={`${id}-action`}
          className="block text-sm font-medium break-words text-[var(--text)]"
        >
          {check.action}
        </span>
        {check.detail && (
          <span
            id={`${id}-detail`}
            className="mt-0.5 block text-xs break-words text-[var(--text-secondary)]"
          >
            {check.detail}
          </span>
        )}
        <span id={`${id}-why`} className="mt-0.5 block text-xs text-[var(--text-muted)]">
          {check.why}
        </span>
      </span>
      <span className="text-primary mt-0.5 flex flex-none items-center gap-0.5 text-xs font-medium">
        <span id={`${id}-where`} className="max-sm:sr-only">
          <span className="sr-only">, in </span>
          {SECTION_LABEL[check.section]}
        </span>
        <ChevronRight
          className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </span>
    </button>
  );
}

/** One level's checks: the open ones as rows, the done ones as a short ticked list */
function Group({
  title,
  checks,
  onGo,
}: {
  title: string;
  checks: ResumeCheck[];
  onGo: (check: ResumeCheck) => void;
}) {
  const headingId = useId();
  if (!checks.length) return null;
  const open = checks.filter((c) => !c.done);
  const done = checks.filter((c) => c.done);
  return (
    <section aria-labelledby={headingId} className="py-2">
      <div className="flex items-baseline justify-between gap-3 px-2">
        <h4 id={headingId} className="text-xs font-semibold text-[var(--text-secondary)]">
          {title}
        </h4>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {done.length} of {checks.length} done
        </span>
      </div>
      {open.length > 0 && (
        <ul className="mt-1">
          {open.map((c) => (
            <li key={c.id}>
              <CheckRow check={c} onGo={onGo} />
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <ul
          className={cn('flex flex-wrap gap-x-4 gap-y-1.5 px-2', open.length ? 'mt-2' : 'mt-1.5')}
        >
          {done.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
            >
              <CircleCheck className="h-3.5 w-3.5 flex-none text-emerald-700" aria-hidden="true" />
              <span className="sr-only">Done: </span>
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The resume checkup (25 Nov 2026), in place of the rows of red, amber and
 * blue chips: how strong the resume is, the next steps first (everything the
 * PDF still needs, else the three most useful), and every check grouped
 * behind "See all". Each open check says why it matters and opens the
 * profile section where it's put right (`onGo`).
 */
export default function ResumeCheckup({
  checkup,
  onGo,
  heading = true,
  className,
}: {
  checkup: Checkup;
  onGo: (check: ResumeCheck) => void;
  /** Its own heading and frame (off inside a dialog that has a title) */
  heading?: boolean;
  className?: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const allId = useId();
  const titleId = useId();
  const visible = visibleChecks(checkup);
  const next = nextSteps(checkup);
  const blocked = !checkup.canGenerate;

  return (
    <section
      aria-labelledby={heading ? titleId : undefined}
      aria-label={heading ? undefined : 'Resume checkup'}
      className={cn(
        heading && 'rounded-xl border border-[var(--border)] bg-[var(--bg)]',
        className,
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-start justify-between gap-x-4 gap-y-2',
          heading ? 'p-4 sm:px-5' : 'pb-3',
        )}
      >
        <div className="min-w-0">
          {heading && (
            <h3
              id={titleId}
              className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]"
            >
              <ListChecks
                className="h-4 w-4 flex-none text-[var(--text-muted)]"
                aria-hidden="true"
              />
              Resume checkup
            </h3>
          )}
          <p
            className={cn('text-xs text-[var(--text-secondary)]', heading && 'mt-1')}
            aria-live="polite"
          >
            {checkupSummary(checkup)}
          </p>
        </div>
        <StrengthMeter checkup={checkup} />
      </div>

      {/* Everything done: no list until "See all" */}
      {(showAll || next.length > 0) && (
        <div className={cn('border-t border-[var(--border)]', heading ? 'px-2 sm:px-3' : '-mx-2')}>
          {showAll ? (
            <div id={allId} className="divide-y divide-[var(--border)]">
              {GROUPS.map((g) => (
                <Group
                  key={g.level}
                  title={g.title}
                  checks={visible.filter((c) => c.level === g.level)}
                  onGo={onGo}
                />
              ))}
            </div>
          ) : (
            <div className="py-2">
              <p className="px-2 text-xs font-semibold text-[var(--text-secondary)]">
                {blocked ? 'Needed for your PDF' : 'Next steps'}
              </p>
              <ul className="mt-1">
                {next.map((c) => (
                  <li key={c.id}>
                    <CheckRow check={c} onGo={onGo} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div
        className={cn('border-t border-[var(--border)]', heading ? 'px-2 py-1.5' : '-mx-2 pt-1.5')}
      >
        <Tooltip
          content={showAll ? 'Back to the next steps' : 'Every check, done or not, by level'}
          className="w-full"
        >
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            aria-expanded={showAll}
            aria-controls={showAll ? allId : undefined}
            className="flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            {showAll ? 'Show the next steps only' : `See all ${visible.length} checks`}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', showAll && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        </Tooltip>
      </div>
    </section>
  );
}
