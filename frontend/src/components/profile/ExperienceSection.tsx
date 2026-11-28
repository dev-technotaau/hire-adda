'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRightLeft, Plus, Trash2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import Select, { type SelectOption } from '@/components/ui/Select';
import CurrencySelect from '@/components/ui/CurrencySelect';
import DatePicker from '@/components/ui/DatePicker';
import {
  WORK_STATUS_LABELS,
  NOTICE_PERIOD_LABELS,
  CAREER_BREAK_TYPE_LABELS,
  OPEN_TO_WORK_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVEL_YEARS,
  JOB_TYPE_LABELS,
  SALARY_CURRENCY_LABELS,
  experienceLevelForYears,
  getFunctionalAreaOptions,
} from '@/constants/enums';
import type { ProfileSectionProps } from './types';
import type { ExperienceEntry, UpdateCandidateRequest } from '@/types/candidate';
import {
  FRESHER_WORK_STATUSES,
  FRESHER_WORK_STATUS_LABEL,
  isInternshipEntry,
} from '@/lib/career-stage';

function toSelectOptions(labels: Record<string, string>): SelectOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

export default function ExperienceSection({
  form,
  updateField,
  fresher = false,
  onSwitchStage,
  payHint,
}: ProfileSectionProps & {
  /**
   * A fresher's view (27 Nov 2026): their internships, part-time work and
   * work status; total experience and the level are the career stage's
   * (the card at the top of the profile) while they're a fresher
   */
  fresher?: boolean;
  /** Brings the career-stage card into view */
  onSwitchStage?: () => void;
  /** Under the salary fields: what jobs at their stage pay (the candidate's own profile only) */
  payHint?: ReactNode;
}) {
  // Mirrors the onboarding wizard rule: current-employment fields apply only
  // when the candidate's Work Status is EMPLOYED. For Unemployed / Student /
  // Freelancer (and missing values), we hide currentCompany/currentRole/
  // currentIndustry/currentDepartment/functionalArea/currSalary/noticePeriod/
  // servingNoticePeriod — there's no current job to describe.
  //
  // Past employment (the Experience[] array), Work Status itself, Open to
  // Work, Career Break, Experience Level, Total Experience, expected
  // salaries, and currency remain editable for everyone — those are not
  // tied to a current job.
  //
  // Hidden values are NOT cleared from the form (the user may later flip
  // back to EMPLOYED, and we don't want to silently nuke their data).
  const showCurrentEmployment = form.workStatus === 'EMPLOYED';

  // The level a candidate's years usually mean, until they pick one themselves
  const [suggestedLevel, setSuggestedLevel] = useState<string | null>(null);
  const years = form.experienceYears ?? 0;
  const level = form.experienceLevel ?? '';
  const usual = level ? EXPERIENCE_LEVEL_YEARS[level] : undefined;
  const levelHint =
    level && level === suggestedLevel && years > 0
      ? `Suggested for ${years} years: change it if another fits better`
      : usual && years > 0 && (years < usual.min || years > usual.max)
        ? `${EXPERIENCE_LEVEL_LABELS[level] ?? level} usually means ${usual.min}–${usual.max} years`
        : undefined;

  const addExperience = () => {
    // A fresher's next entry is usually an internship
    const newExp: ExperienceEntry = {
      company: '',
      role: '',
      startDate: '',
      ...(fresher ? { employmentType: 'INTERNSHIP' } : {}),
    };
    updateField('experience', [...(form.experience || []), newExp]);
  };

  const updateExperience = (index: number, updates: Partial<ExperienceEntry>) => {
    const updated = [...(form.experience || [])];
    updated[index] = { ...updated[index], ...updates };
    updateField('experience', updated);
  };

  const removeExperience = (index: number) => {
    updateField(
      'experience',
      (form.experience || []).filter((_, i) => i !== index),
    );
  };

  return (
    <Card
      header={
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[var(--text)]">
            {fresher ? 'Internships & experience' : 'Work Experience'}
          </h2>
          <Button
            size="sm"
            variant="outline"
            onClick={addExperience}
            tooltip={
              fresher ? 'Add an internship or part-time work' : 'Add a new work experience entry'
            }
          >
            <Plus className="mr-1 h-4 w-4" /> {fresher ? 'Add internship' : 'Add'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {fresher && (
          <div className="flex flex-col gap-2 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)] sm:flex-row sm:items-center sm:justify-between">
            <p>
              Add your internships, apprenticeships and part-time work: they count as much as a
              project. Have a full-time job now? Switch your career stage to experienced.
            </p>
            {onSwitchStage && (
              <Button size="sm" variant="outline" onClick={onSwitchStage}>
                <ArrowRightLeft className="mr-1 h-4 w-4" /> Career stage
              </Button>
            )}
          </div>
        )}
        {!fresher && (
          <div
            className={`grid gap-4 ${
              showCurrentEmployment ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2'
            }`}
          >
            <Input
              label="Total Experience (years)"
              type="number"
              value={form.experienceYears?.toString() || '0'}
              onChange={(e) => {
                const years = parseInt(e.target.value) || 0;
                updateField('experienceYears', years);
                // The level these years usually mean, until one is picked
                if (!form.experienceLevel || form.experienceLevel === suggestedLevel) {
                  const level = experienceLevelForYears(years);
                  setSuggestedLevel(level);
                  updateField(
                    'experienceLevel',
                    level as UpdateCandidateRequest['experienceLevel'],
                  );
                }
              }}
            />
            {/* Fresher too: choosing it moves the candidate to that stage on save
              (27 Nov 2026: left out, so nobody could become a fresher here) */}
            <Select
              label="Experience Level"
              options={toSelectOptions(EXPERIENCE_LEVEL_LABELS)}
              value={form.experienceLevel || ''}
              onChange={(v) =>
                updateField('experienceLevel', v as UpdateCandidateRequest['experienceLevel'])
              }
              placeholder="Select level"
              helperText={levelHint}
            />
            {showCurrentEmployment && (
              <>
                <ServerSuggestionInput
                  category="company"
                  label="Current Company"
                  value={form.currentCompany || ''}
                  onChange={(val) => updateField('currentCompany', val)}
                />
                <ServerSuggestionInput
                  category="role_category"
                  label="Current Role"
                  value={form.currentRole || ''}
                  onChange={(val) => updateField('currentRole', val)}
                />
              </>
            )}
          </div>
        )}
        {showCurrentEmployment && (
          <div className="grid gap-4 sm:grid-cols-3">
            <ServerSuggestionInput
              category="industry"
              label="Current Industry"
              value={form.currentIndustry || ''}
              onChange={(val) => updateField('currentIndustry', val)}
            />
            <ServerSuggestionInput
              category="department"
              label="Current Department"
              value={form.currentDepartment || ''}
              onChange={(val) => updateField('currentDepartment', val)}
            />
            {/* The jobs' own list, so a candidate's area matches jobs in it */}
            <Select
              label="Functional Area"
              options={getFunctionalAreaOptions(form.functionalArea)}
              value={form.functionalArea || ''}
              onChange={(v) => updateField('functionalArea', v)}
              placeholder="Select functional area"
              searchable
            />
          </div>
        )}
        <div
          className={`grid gap-4 ${showCurrentEmployment ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
        >
          <Select
            label="Work Status"
            options={
              fresher
                ? FRESHER_WORK_STATUSES.map(
                    (v): SelectOption => ({
                      value: v,
                      label: FRESHER_WORK_STATUS_LABEL[v],
                    }),
                  ).concat(
                    form.workStatus &&
                      !(FRESHER_WORK_STATUSES as readonly string[]).includes(form.workStatus)
                      ? [
                          {
                            value: form.workStatus,
                            label:
                              WORK_STATUS_LABELS[form.workStatus] ??
                              (form.workStatus === 'ACTIVELY_LOOKING'
                                ? 'Actively looking'
                                : form.workStatus),
                          },
                        ]
                      : [],
                  )
                : toSelectOptions(WORK_STATUS_LABELS)
            }
            value={form.workStatus || ''}
            onChange={(v) => updateField('workStatus', v as UpdateCandidateRequest['workStatus'])}
            placeholder="Select status"
          />
          {showCurrentEmployment && (
            <Select
              label="Notice Period"
              options={toSelectOptions(NOTICE_PERIOD_LABELS)}
              value={form.noticePeriod || ''}
              onChange={(v) =>
                updateField('noticePeriod', v as UpdateCandidateRequest['noticePeriod'])
              }
              placeholder="Select period"
            />
          )}
          <Select
            label="Open to Work"
            options={toSelectOptions(OPEN_TO_WORK_LABELS)}
            value={form.openToWork || ''}
            onChange={(v) => updateField('openToWork', v as UpdateCandidateRequest['openToWork'])}
            placeholder="Select status"
          />
        </div>
        <div
          className={`grid gap-4 ${
            showCurrentEmployment ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
          }`}
        >
          <CurrencySelect
            label="Currency"
            value={form.salaryCurrency || ''}
            onChange={(v) => updateField('salaryCurrency', v)}
            placeholder="Select currency"
          />
          {showCurrentEmployment && (
            <Input
              label="Current Salary (Annual)"
              type="number"
              placeholder="e.g. 1200000"
              value={form.currSalary?.toString() || ''}
              onChange={(e) => updateField('currSalary', parseInt(e.target.value) || undefined)}
            />
          )}
          <Input
            label="Expected Min Salary"
            type="number"
            placeholder="e.g. 1500000"
            value={form.expectedSalaryMin?.toString() || ''}
            onChange={(e) =>
              updateField('expectedSalaryMin', parseInt(e.target.value) || undefined)
            }
          />
          <Input
            label="Expected Max Salary"
            type="number"
            placeholder="e.g. 2500000"
            value={form.expectedSalaryMax?.toString() || ''}
            onChange={(e) =>
              updateField('expectedSalaryMax', parseInt(e.target.value) || undefined)
            }
          />
        </div>
        {payHint}
        {showCurrentEmployment && (
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={form.servingNoticePeriod || false}
              onChange={(e) => updateField('servingNoticePeriod', e.target.checked)}
              className="text-primary h-4 w-4 rounded border-[var(--border)]"
            />
            <span className="text-sm text-[var(--text)]">Currently Serving Notice Period</span>
          </label>
        )}
        {/* Serving notice: the last working day (STAGE-FEATURES E4). Employers
            see it, and jobs that accept a notice period count the days left */}
        {showCurrentEmployment && form.servingNoticePeriod && (
          <div className="max-w-xs">
            <DatePicker
              label="Last Working Day"
              value={form.lastWorkingDay || ''}
              onChange={(val) => updateField('lastWorkingDay', val)}
              clearable
              helperText="Your last day at your current job"
            />
          </div>
        )}
        {/* Back after a break (STAGE-FEATURES E5, §9.3): said plainly, as normal */}
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={form.hasCareerBreak || false}
            onChange={(e) => updateField('hasCareerBreak', e.target.checked)}
            className="text-primary mt-0.5 h-4 w-4 rounded border-[var(--border)]"
          />
          <span className="text-sm text-[var(--text)]">
            I’m back after a career break
            <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
              Breaks are common. Say so, and we show you jobs that welcome a career break. Employers
              see the kind of break, and your reason only if you give one.
            </span>
          </span>
        </label>
        {form.hasCareerBreak && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Kind of Break"
              options={toSelectOptions(CAREER_BREAK_TYPE_LABELS)}
              value={form.careerBreakType || ''}
              onChange={(v) =>
                updateField('careerBreakType', v as UpdateCandidateRequest['careerBreakType'])
              }
              placeholder="Select the kind"
            />
            <Input
              label="Reason (optional)"
              value={form.careerBreakReason || ''}
              onChange={(e) => updateField('careerBreakReason', e.target.value)}
              placeholder="In a few words, if you'd like to"
            />
          </div>
        )}

        {/* Experience Entries */}
        {(form.experience || []).map((exp, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-[var(--border)] p-4">
            {fresher && exp.employmentType && !isInternshipEntry(exp) && (
              <div className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                <span>A job, not an internship? Switch to experienced so employers see it.</span>
                {onSwitchStage && (
                  <button
                    type="button"
                    onClick={onSwitchStage}
                    className="cursor-pointer font-medium underline"
                  >
                    Career stage
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-medium text-[var(--text)]">
                {fresher && isInternshipEntry(exp) ? 'Internship' : 'Experience'} {i + 1}
              </h4>
              <Tooltip content="Remove this experience entry">
                <button
                  onClick={() => removeExperience(i)}
                  className="cursor-pointer text-[var(--error)] hover:text-[var(--error-dark)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Tooltip>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <ServerSuggestionInput
                category="company"
                label="Company"
                value={exp.company}
                onChange={(val) => updateExperience(i, { company: val })}
                required
              />
              <ServerSuggestionInput
                category="role_category"
                label="Job Title"
                value={exp.role}
                onChange={(val) => updateExperience(i, { role: val })}
                required
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <ServerSuggestionInput
                category="location"
                label="Location"
                value={exp.location || ''}
                onChange={(val) => updateExperience(i, { location: val })}
              />
              <ServerSuggestionInput
                category="industry"
                label="Industry"
                value={exp.industry || ''}
                onChange={(val) => updateExperience(i, { industry: val })}
              />
              <ServerSuggestionInput
                category="department"
                label="Department"
                value={exp.department || ''}
                onChange={(val) => updateExperience(i, { department: val })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Employment Type"
                options={toSelectOptions(JOB_TYPE_LABELS)}
                value={exp.employmentType || ''}
                onChange={(v) => updateExperience(i, { employmentType: v })}
                placeholder="Select type"
              />
              <DatePicker
                label="Start Date"
                mode="month"
                value={exp.startDate}
                onChange={(val) => updateExperience(i, { startDate: val })}
                required
              />
              <DatePicker
                label="End Date"
                mode="month"
                value={exp.endDate || ''}
                onChange={(val) => updateExperience(i, { endDate: val })}
                disabled={exp.isCurrent}
                helperText={exp.isCurrent ? 'Present' : ''}
              />
            </div>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={exp.isCurrent || false}
                onChange={(e) =>
                  updateExperience(i, {
                    isCurrent: e.target.checked,
                    endDate: e.target.checked ? undefined : exp.endDate,
                  })
                }
                className="text-primary h-4 w-4 rounded border-[var(--border)]"
              />
              <span className="text-sm text-[var(--text)]">I currently work here</span>
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Team Size"
                type="number"
                value={exp.teamSize?.toString() || ''}
                onChange={(e) =>
                  updateExperience(i, { teamSize: parseInt(e.target.value) || undefined })
                }
              />
              <ServerSuggestionInput
                category="role_category"
                label="Reporting To"
                value={exp.reportingTo || ''}
                onChange={(val) => updateExperience(i, { reportingTo: val })}
              />
              <Input
                label="Annual CTC"
                type="number"
                placeholder="e.g. 1200000"
                value={exp.annualCtc?.toString() || ''}
                onChange={(e) =>
                  updateExperience(i, { annualCtc: parseInt(e.target.value) || undefined })
                }
              />
            </div>
            <Textarea
              label="Description"
              value={exp.description || ''}
              onChange={(e) => updateExperience(i, { description: e.target.value })}
              rows={2}
            />
            <Textarea
              label="Key Achievements"
              value={(exp.keyAchievements || []).join('\n')}
              onChange={(e) =>
                updateExperience(i, { keyAchievements: e.target.value.split('\n').filter(Boolean) })
              }
              rows={2}
              helperText="One achievement per line"
            />
          </div>
        ))}
      </div>
    </Card>
  );
}
