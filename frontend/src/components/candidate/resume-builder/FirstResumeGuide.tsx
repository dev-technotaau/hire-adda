'use client';

/**
 * "Your first resume" in the resume builder, for freshers (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md F4): what a fresher's resume
 * leads with, and an example line for each project and internship, by kind of
 * work. Most freshers don't know how to describe college work; a line with
 * what they did, with what, for whom and the result in numbers is the one
 * recruiters read. Written once, the same for everyone: no AI.
 */

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, GraduationCap } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { PanelSection } from './controls';

/** What a fresher's resume leads with, in order */
const LEADS_WITH = [
  {
    title: 'Education',
    text: 'Your degree, college, year of passing and score. It is your strongest fact.',
  },
  {
    title: 'Projects',
    text: 'Two or three, each with what you built, with what, and what came of it.',
  },
  {
    title: 'Internships',
    text: 'Even short ones. Say what you did each day and one result.',
  },
  { title: 'Skills', text: 'Only the ones you could be asked about in an interview.' },
  {
    title: 'Certifications and achievements',
    text: 'Courses you finished, competitions, positions you held in college.',
  },
];

/** Example lines: what you did + with what + for whom or how big + the result in numbers */
export const EXAMPLE_LINES: Array<{
  kind: string;
  section: 'projects' | 'experience';
  line: string;
}> = [
  {
    kind: 'Software project',
    section: 'projects',
    line: 'Built a library-management web app in React and Node.js, used by 300 students; cut book-issue time from 10 minutes to 2.',
  },
  {
    kind: 'Commerce or finance project',
    section: 'projects',
    line: 'Built a GST invoice tracker in Excel for 40 clients of a local CA firm, cutting monthly billing from 2 days to 3 hours.',
  },
  {
    kind: 'Marketing project',
    section: 'projects',
    line: 'Ran the Instagram campaign for our college fest: 4,000 new followers in 3 weeks and 1,200 registrations.',
  },
  {
    kind: 'Design project',
    section: 'projects',
    line: 'Redesigned a canteen-ordering app’s checkout in Figma; 8 of 10 test users finished faster than before.',
  },
  {
    kind: 'Data internship',
    section: 'experience',
    line: 'Cleaned and analysed 12,000 sales records in Python; found the 3 products behind 40% of returns.',
  },
  {
    kind: 'Sales or operations internship',
    section: 'experience',
    line: 'Called 60 leads a day for an ed-tech start-up over a 2-month internship; 18 of them enrolled.',
  },
  {
    kind: 'HR internship',
    section: 'experience',
    line: 'Screened 200 applications and scheduled 45 interviews during a 6-week HR internship.',
  },
];

export default function FirstResumeGuide() {
  const [open, setOpen] = useState(true);
  const profile = (section: string) => `${ROUTES.CANDIDATE.PROFILE}?section=${section}`;
  return (
    <PanelSection
      title="Your first resume"
      description="What a fresher’s resume leads with, and how to write each line."
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="mb-2 flex w-full cursor-pointer items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--text)]"
      >
        <span className="flex items-center gap-1.5">
          <GraduationCap className="text-primary h-3.5 w-3.5" aria-hidden="true" />
          {open ? 'Hide the guide' : 'Show the guide'}
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className="space-y-4 text-xs">
          <div>
            <p className="font-semibold text-[var(--text)]">It leads with, in this order</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
              {LEADS_WITH.map((l) => (
                <li key={l.title}>
                  <span className="font-medium text-[var(--text)]">{l.title}:</span> {l.text}
                </li>
              ))}
            </ol>
            <p className="mt-1.5 text-[var(--text-muted)]">
              The templates already put these first for a fresher.
            </p>
          </div>
          <div>
            <p className="font-semibold text-[var(--text)]">
              A line for each project and internship
            </p>
            <p className="mt-1 text-[var(--text-secondary)]">
              What you did, with what, for whom or how big, and the result in numbers. For example:
            </p>
            <ul className="mt-2 space-y-2">
              {EXAMPLE_LINES.map((e) => (
                <li
                  key={e.kind}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5"
                >
                  <p className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                    {e.kind}
                  </p>
                  <p className="mt-0.5 text-[var(--text)]">{e.line}</p>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[var(--text-secondary)]">
              Write yours on your profile:{' '}
              <Link
                href={profile('projects')}
                className="text-primary font-semibold hover:underline"
              >
                projects
              </Link>{' '}
              and{' '}
              <Link
                href={profile('experience')}
                className="text-primary font-semibold hover:underline"
              >
                internships
              </Link>
              . Use your own numbers; a made-up one comes out in the interview.
            </p>
          </div>
        </div>
      )}
    </PanelSection>
  );
}
