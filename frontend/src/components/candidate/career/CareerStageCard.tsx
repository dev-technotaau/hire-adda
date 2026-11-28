'use client';

/**
 * The candidate's career stage, shown and changed (27 Nov 2026;
 * docs/candidate-career-stage/PLAN.md §5.1–5.2).
 *
 * At the top of the profile page, always: before this, the stage could only
 * be set in onboarding, and the one control left (Experience Level, inside
 * the Experience section) was hidden from freshers and left Fresher out, so
 * nobody could change it. A contradiction (a fresher marked employed, a
 * fresher with a job, an "experienced" candidate with only internships) is
 * said here and answered by the candidate, never fixed for them.
 */

import { useState } from 'react';
import { AlertTriangle, Briefcase, GraduationCap } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { cn } from '@/lib/utils';
import { EXPERIENCE_LEVEL_LABELS } from '@/constants/enums';
import {
  CAREER_STAGE_CHOICE,
  FRESHER_WORK_STATUSES,
  FRESHER_WORK_STATUS_LABEL,
  careerStage,
  levelForExperience,
  type CareerStage,
  type CareerStageConflict,
  type CareerStageInput,
} from '@/lib/career-stage';

/** What the card asks the page to save */
export interface CareerStageChange {
  experienceLevel: string;
  experienceYears?: number;
  workStatus?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Still studying, finishing in 2027 · 2 internships" */
function stageLine(view: ReturnType<typeof careerStage>, profile: CareerStageInput): string {
  if (view.stage === 'FRESHER') {
    const parts = [
      view.studying
        ? `Still studying${view.graduationYear ? `, finishing in ${view.graduationYear}` : ''}`
        : view.graduationYear
          ? `Graduated in ${view.graduationYear}, looking for a first job`
          : 'Looking for a first job',
      view.internships ? plural(view.internships, 'internship') : null,
    ];
    return parts.filter(Boolean).join(' · ');
  }
  const years = typeof profile.experienceYears === 'number' ? profile.experienceYears : 0;
  const level = profile.experienceLevel
    ? (EXPERIENCE_LEVEL_LABELS[profile.experienceLevel] ?? null)
    : null;
  return [
    years > 0 ? `${years} ${years === 1 ? 'year' : 'years'} of experience` : null,
    level,
    view.detail === 'RETURNING' ? 'back after a break' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

const CONFLICT_TEXT: Record<CareerStageConflict, { text: string; to: CareerStage }> = {
  FRESHER_EMPLOYED: {
    text: 'Your work status says you’re employed, but your profile says fresher, so employers don’t see the job.',
    to: 'EXPERIENCED',
  },
  FRESHER_WITH_JOB: {
    text: 'You’ve added a job that isn’t an internship, but your profile still says fresher.',
    to: 'EXPERIENCED',
  },
  EXPERIENCED_INTERNSHIPS_ONLY: {
    text: 'Only internships so far? As a fresher, your profile, your resume and the jobs we suggest suit your stage.',
    to: 'FRESHER',
  },
};

export default function CareerStageCard({
  profile,
  onChange,
  saving = false,
}: {
  /** The profile as saved */
  profile: CareerStageInput;
  /** Saves the new stage with the rest of the profile; true once saved */
  onChange: (next: CareerStageChange) => Promise<boolean>;
  saving?: boolean;
}) {
  const view = careerStage(profile);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<CareerStage>(view.stage);
  const [years, setYears] = useState('');
  const [status, setStatus] = useState('');

  const begin = (to: CareerStage) => {
    setChoice(to);
    setYears(
      typeof profile.experienceYears === 'number' && profile.experienceYears > 0
        ? String(profile.experienceYears)
        : '',
    );
    setStatus('');
    setOpen(true);
  };

  // A fresher's work status can't be Employed: asked for when it is
  const needsStatus =
    choice === 'FRESHER' &&
    !(FRESHER_WORK_STATUSES as readonly string[]).includes(String(profile.workStatus ?? ''));
  const yearsNum = years.trim() === '' ? 0 : Number(years);
  const yearsBad =
    choice === 'EXPERIENCED' && (!Number.isFinite(yearsNum) || yearsNum < 0 || yearsNum > 50);
  const unchanged =
    view.set && choice === view.stage && !(choice === 'FRESHER' && needsStatus && status);

  const save = async () => {
    const next: CareerStageChange =
      choice === 'FRESHER'
        ? { experienceLevel: 'FRESHER', ...(needsStatus && status ? { workStatus: status } : {}) }
        : {
            // An experienced candidate keeps the level they chose
            experienceLevel:
              view.stage === 'EXPERIENCED' && profile.experienceLevel
                ? String(profile.experienceLevel)
                : levelForExperience(yearsNum),
            experienceYears: yearsNum,
          };
    if (await onChange(next)) setOpen(false);
  };

  const Icon = view.stage === 'FRESHER' ? GraduationCap : Briefcase;

  return (
    <Card padding="md" id="career-stage" className="scroll-mt-24">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
            <Icon className="text-primary h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
              Career stage
            </p>
            {view.set ? (
              <>
                <p className="font-semibold text-[var(--text)]">
                  {CAREER_STAGE_CHOICE[view.stage].label}
                </p>
                {stageLine(view, profile) && (
                  <p className="text-sm text-[var(--text-secondary)]">{stageLine(view, profile)}</p>
                )}
              </>
            ) : (
              <>
                <p className="font-semibold text-[var(--text)]">Not chosen yet</p>
                <p className="text-sm text-[var(--text-secondary)]">
                  Tell us if you’re a fresher or have work experience: your profile, your resume and
                  the jobs we suggest follow it.
                </p>
              </>
            )}
          </div>
        </div>
        <Button
          size="sm"
          variant={view.set ? 'outline' : 'primary'}
          onClick={() =>
            begin(view.set ? (view.stage === 'FRESHER' ? 'EXPERIENCED' : 'FRESHER') : view.stage)
          }
          tooltip={view.set ? 'Switch between fresher and experienced' : 'Choose your career stage'}
        >
          {view.set ? 'Change' : 'Choose'}
        </Button>
      </div>

      {view.conflicts.length > 0 && (
        <ul className="mt-3 space-y-2">
          {view.conflicts.map((c) => (
            <li
              key={c}
              className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {CONFLICT_TEXT[c].text}
              </span>
              <Button size="sm" variant="outline" onClick={() => begin(CONFLICT_TEXT[c].to)}>
                {CONFLICT_TEXT[c].to === 'EXPERIENCED'
                  ? 'Switch to experienced'
                  : 'Switch to fresher'}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Your career stage"
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void save()}
              isLoading={saving}
              disabled={saving || unchanged || yearsBad || (needsStatus && !status)}
            >
              Save
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div role="radiogroup" aria-label="Career stage" className="grid gap-3 sm:grid-cols-2">
            {(['FRESHER', 'EXPERIENCED'] as const).map((key) => {
              const ChoiceIcon = key === 'FRESHER' ? GraduationCap : Briefcase;
              const on = choice === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setChoice(key)}
                  className={cn(
                    'flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-4 text-left transition-colors',
                    on
                      ? 'border-primary bg-primary-light'
                      : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <ChoiceIcon className="text-primary h-5 w-5" aria-hidden="true" />
                  <span className="font-semibold text-[var(--text)]">
                    {CAREER_STAGE_CHOICE[key].label}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {CAREER_STAGE_CHOICE[key].hint}
                  </span>
                </button>
              );
            })}
          </div>

          {choice === 'EXPERIENCED' && view.stage !== 'EXPERIENCED' && (
            <div className="space-y-1">
              <Input
                label="Total experience (years)"
                type="number"
                min={0}
                max={50}
                step="0.5"
                value={years}
                onChange={(e) => setYears(e.target.value)}
                placeholder="e.g. 1.5"
                error={yearsBad ? 'Enter 0 to 50 years' : undefined}
              />
              <p className="text-xs text-[var(--text-muted)]">
                Level: {EXPERIENCE_LEVEL_LABELS[levelForExperience(yearsBad ? 0 : yearsNum)]}. You
                can change it under Experience. Your internships stay as they are.
              </p>
            </div>
          )}

          {needsStatus && (
            <Select
              label="Your work status"
              options={FRESHER_WORK_STATUSES.map((v) => ({
                value: v,
                label: FRESHER_WORK_STATUS_LABEL[v],
              }))}
              value={status}
              onChange={(v) => setStatus(v)}
              placeholder="Choose one"
              helperText="A fresher isn’t employed yet: choose what fits you now."
            />
          )}

          <p className="text-xs text-[var(--text-muted)]">
            Nothing on your profile is deleted: your jobs, internships and projects stay. You can
            change this any time.
          </p>
        </div>
      </Modal>
    </Card>
  );
}
