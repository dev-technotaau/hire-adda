/**
 * The resume checkup (ResumeCheckup.tsx): the next steps first (everything
 * the PDF needs, else the three most useful), checks waiting on another kept
 * back, every check grouped behind "See all", and each open check opening
 * its section.
 */
import { render, screen, fireEvent } from '@/test/utils';
import type { ResumeCheck, ResumeCheckup } from '@/types/resume-checkup';
import Checkup, { checkupSummary, nextSteps, visibleChecks } from '../ResumeCheckup';

const check = (over: Partial<ResumeCheck> & { id: string }): ResumeCheck => ({
  level: 'recommended',
  done: false,
  label: over.id,
  action: `Do ${over.id}`,
  why: `Because of ${over.id}`,
  section: 'personal',
  ...over,
});

const checkup = (checks: ResumeCheck[], over: Partial<ResumeCheckup> = {}): ResumeCheckup => ({
  canGenerate: checks.every((c) => c.level !== 'required' || c.done),
  score: 70,
  strength: 'good',
  next: null,
  fresher: false,
  needs: null,
  checks,
  errors: [],
  warnings: [],
  suggestions: [],
  ...over,
});

const ready = checkup(
  [
    check({ id: 'phone', level: 'required', done: true, label: 'Phone number' }),
    check({ id: 'experience', action: 'Add your work experience', section: 'experience' }),
    check({ id: 'roleDates', after: 'experience', section: 'experience' }),
    check({ id: 'summary', action: 'Write a short summary', focus: 'bio' }),
    check({ id: 'headline' }),
    check({ id: 'location', done: true, label: 'City' }),
    check({ id: 'linkedin', level: 'optional', section: 'social' }),
  ],
  { next: { strength: 'strong', steps: 2 } },
);

describe('ResumeCheckup helpers', () => {
  it('keeps back a check until the one it waits on is done', () => {
    expect(visibleChecks(ready).map((c) => c.id)).not.toContain('roleDates');
    const withJob = checkup(
      ready.checks.map((c) => (c.id === 'experience' ? { ...c, done: true } : c)),
    );
    expect(visibleChecks(withJob).map((c) => c.id)).toContain('roleDates');
  });

  it('puts what the PDF needs first, and only that', () => {
    expect(nextSteps(ready).map((c) => c.id)).toEqual(['experience', 'summary', 'headline']);
    const blocked = checkup([
      check({ id: 'phone', level: 'required' }),
      check({ id: 'skills', level: 'required' }),
      check({ id: 'summary' }),
    ]);
    expect(nextSteps(blocked).map((c) => c.id)).toEqual(['phone', 'skills']);
  });

  it('says how far along it is and what the next steps reach', () => {
    expect(checkupSummary(ready)).toBe('2 of 6 checks done · 2 more steps to Strong');
    const blocked = checkup([check({ id: 'phone', level: 'required' })], {
      strength: 'not-ready',
    });
    expect(checkupSummary(blocked)).toBe('Your PDF needs one more thing from your profile.');
    const optionalLeft = checkup(
      [check({ id: 'phone', done: true }), check({ id: 'awards', level: 'optional' })],
      { strength: 'excellent' },
    );
    expect(checkupSummary(optionalLeft)).toBe('1 of 2 checks done. What’s left is optional.');
    expect(checkupSummary(checkup([check({ id: 'phone', done: true })]))).toBe(
      'All 1 checks done. Nothing left to add.',
    );
  });
});

describe('ResumeCheckup', () => {
  it('shows the strength and the next steps, and opens a check’s section', () => {
    const onGo = jest.fn();
    render(<Checkup checkup={ready} onGo={onGo} />);
    expect(screen.getByRole('meter', { name: 'Resume strength' })).toHaveAttribute(
      'aria-valuetext',
      'Good',
    );
    const summary = screen.getByRole('button', { name: /Write a short summary/ });
    expect(summary).toHaveAccessibleDescription('Because of summary');
    fireEvent.click(summary);
    expect(onGo).toHaveBeenCalledWith(expect.objectContaining({ id: 'summary', focus: 'bio' }));
    // Optional extras wait behind "See all"
    expect(screen.queryByRole('button', { name: /Do linkedin/ })).not.toBeInTheDocument();
  });

  it('groups every check behind "See all", the done ones ticked', () => {
    render(<Checkup checkup={ready} onGo={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'See all 6 checks' }));
    expect(screen.getByRole('heading', { name: 'Needed for your PDF' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Optional extras' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Do linkedin/ })).toBeInTheDocument();
    expect(screen.getByText('Phone number')).toBeInTheDocument();
    expect(screen.getByText('1 of 1 done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show the next steps only' }));
    expect(screen.queryByRole('heading', { name: 'Optional extras' })).not.toBeInTheDocument();
  });
});
