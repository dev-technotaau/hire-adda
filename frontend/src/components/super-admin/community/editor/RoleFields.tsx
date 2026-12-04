'use client';

import { useId, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Trash2 } from 'lucide-react';
import BenefitPicker from '@/components/benefits/BenefitPicker';
import BatchYearsInput from '@/components/jobs/BatchYearsInput';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import CurrencySelect from '@/components/ui/CurrencySelect';
import Input from '@/components/ui/Input';
import RichTextEditor from '@/components/ui/RichTextEditor';
import Select from '@/components/ui/Select';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import {
  DRIVING_LICENSE_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  GENDER_PREFERENCE_LABELS,
  JOB_TYPE_LABELS,
  SHIFT_TYPE_LABELS,
  SPECIFIC_DEGREE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import { useJobFieldSuggestions } from '@/hooks/use-job-field-suggestions';
import { openingsLabel } from '@/lib/community/format';
import { cn } from '@/lib/utils';
import type { PayPeriod, RoleContent } from '@/types/community-admin';
import { Field, useEditorContext, useIssue, useReveal } from './context';
import NumberInput from './NumberInput';

/**
 * One of a requirement's roles (docs/community-feed/PLAN.md 6.3): the job,
 * who can apply, the pay and the details. Only its title and place are
 * needed. Where the site has suggestions for a field, they're offered, but
 * anything can be typed.
 */

const optionsOf = (labels: Record<string, string>, without: string[] = []) =>
  Object.entries(labels)
    .filter(([value]) => !without.includes(value))
    .map(([value, label]) => ({ value, label }));

const JOB_TYPES = optionsOf(JOB_TYPE_LABELS);
const WORK_MODES = optionsOf(WORK_MODE_LABELS);
const SHIFTS = optionsOf(SHIFT_TYPE_LABELS);
const EDUCATION = optionsOf(EDUCATION_LEVEL_LABELS);
const DEGREES = optionsOf(SPECIFIC_DEGREE_LABELS);
// Leaving these empty says the same as "Not Required" and "Any"
const LICENCES = optionsOf(DRIVING_LICENSE_TYPE_LABELS, ['NONE']);
const GENDERS = optionsOf(GENDER_PREFERENCE_LABELS, ['ANY']);
const PERIODS: Array<{ value: PayPeriod; label: string }> = [
  { value: 'MONTH', label: 'a month' },
  { value: 'YEAR', label: 'a year' },
  { value: 'DAY', label: 'a day' },
  { value: 'HOUR', label: 'an hour' },
];

const asList = (value: string | string[]): string[] =>
  (Array.isArray(value) ? value : [value]).filter(Boolean);

/** A titled group of a role's fields */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="min-w-0 space-y-4 border-t border-[var(--border)] pt-4"
    >
      <h4 id={id} className="text-sm font-semibold text-[var(--text)]">
        {title}
      </h4>
      {children}
    </div>
  );
}

const PAIR = 'grid grid-cols-1 gap-4 sm:grid-cols-2';

interface RoleProps {
  role: RoleContent;
  path: string;
  onChange: (patch: Partial<RoleContent>) => void;
}

/** Several values as chips, with the site's suggestions */
function ChipsField({
  role,
  path,
  onChange,
  field,
  label,
  category,
  most,
  noun,
  placeholder,
  helperText,
  contextual,
  contextualLabel,
  contextualLoading,
}: RoleProps & {
  field: 'places' | 'skills' | 'goodSkills' | 'subjects' | 'languages' | 'certificates';
  label: string;
  category: string;
  most: number;
  noun: string;
  placeholder?: string;
  helperText?: string;
  contextual?: readonly string[];
  contextualLabel?: string;
  contextualLoading?: boolean;
}) {
  const { readOnly } = useEditorContext();
  const issue = useIssue(`${path}.${field}`);
  return (
    <Field path={`${path}.${field}`} quiet>
      <ServerAutoSuggest
        category={category}
        label={label}
        multiple
        allowCreate
        minChars={0}
        maxSelections={most}
        itemNoun={noun}
        placeholder={placeholder}
        helperText={helperText}
        contextual={contextual}
        contextualLabel={contextualLabel}
        contextualLoading={contextualLoading}
        error={issue}
        disabled={readOnly}
        value={role[field]}
        onChange={(value) => onChange({ [field]: asList(value) })}
      />
    </Field>
  );
}

function TheJob(props: RoleProps) {
  const { role, path, onChange } = props;
  const { setup, readOnly } = useEditorContext();
  const titleIssue = useIssue(`${path}.title`);
  return (
    <div className="space-y-4">
      <div className={PAIR}>
        <Field path={`${path}.title`} quiet>
          <ServerSuggestionInput
            category="job_title"
            label="Job title"
            required
            placeholder="Field Sales Executive"
            value={role.title}
            error={titleIssue}
            disabled={readOnly}
            onChange={(title) => onChange({ title: title.slice(0, setup.limits.roleTitle) })}
          />
        </Field>
        <Field path={`${path}.openings`}>
          <NumberInput
            label="Openings"
            placeholder="10"
            maxLength={6}
            value={role.openings}
            disabled={readOnly}
            onValueChange={(openings) => onChange({ openings: openings || null })}
          />
        </Field>
      </div>
      <ChipsField
        {...props}
        field="places"
        label="Places"
        category="location"
        most={setup.limits.places}
        noun="place"
        placeholder="Indore, Madhya Pradesh"
        helperText="Needed, unless the work mode is Remote. Add each place on its own."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field path={`${path}.jobType`}>
          <Select
            label="Job type"
            options={JOB_TYPES}
            placeholder="Any"
            value={role.jobType ?? ''}
            disabled={readOnly}
            onChange={(jobType) => onChange({ jobType: jobType || null })}
          />
        </Field>
        <Field path={`${path}.workMode`}>
          <Select
            label="Work mode"
            options={WORK_MODES}
            placeholder="Any"
            value={role.workMode ?? ''}
            disabled={readOnly}
            onChange={(workMode) => onChange({ workMode: workMode || null })}
          />
        </Field>
        <Field path={`${path}.shift`}>
          <Select
            label="Shift"
            options={SHIFTS}
            placeholder="Any"
            value={role.shift ?? ''}
            disabled={readOnly}
            onChange={(shift) => onChange({ shift: shift || null })}
          />
        </Field>
      </div>
      <Field path={`${path}.department`}>
        <ServerSuggestionInput
          category="department"
          label="Department"
          value={role.department}
          disabled={readOnly}
          onChange={(department) => onChange({ department: department.slice(0, 80) })}
        />
      </Field>
    </div>
  );
}

function ThePay({ role, path, onChange }: RoleProps) {
  const { readOnly } = useEditorContext();
  const maxIssue = useIssue(`${path}.payMax`);
  const periodIssue = useIssue(`${path}.payPeriod`);
  const off = readOnly || role.payHidden;
  return (
    <Group title="Pay">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field path={`${path}.payMin`}>
          <NumberInput
            label="Lowest"
            grouped
            placeholder="15,000"
            maxLength={12}
            value={role.payMin}
            disabled={off}
            onValueChange={(payMin) => onChange({ payMin })}
          />
        </Field>
        <Field path={`${path}.payMax`} quiet>
          <NumberInput
            label="Highest"
            grouped
            placeholder="25,000"
            maxLength={12}
            value={role.payMax}
            error={maxIssue}
            disabled={off}
            onValueChange={(payMax) => onChange({ payMax })}
          />
        </Field>
        <Field path={`${path}.payPeriod`} quiet>
          <Select
            label="For"
            options={PERIODS}
            placeholder="Choose one"
            value={role.payPeriod ?? ''}
            error={periodIssue}
            disabled={off}
            onChange={(period) => onChange({ payPeriod: (period || null) as PayPeriod | null })}
          />
        </Field>
        <Field path={`${path}.currency`}>
          <CurrencySelect
            label="Currency"
            value={role.currency}
            disabled={off}
            onChange={(currency) => onChange({ currency })}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Field path={`${path}.payNegotiable`}>
          <Checkbox
            label="Negotiable"
            checked={role.payNegotiable}
            disabled={off}
            onChange={(e) => onChange({ payNegotiable: e.target.checked })}
          />
        </Field>
        <Field path={`${path}.payHidden`}>
          <Checkbox
            label="Not shared"
            checked={role.payHidden}
            disabled={readOnly}
            onChange={(e) => onChange({ payHidden: e.target.checked })}
          />
        </Field>
      </div>
      <Field path={`${path}.incentives`}>
        <Input
          label="Incentives"
          placeholder="Incentives + PF + petrol allowance"
          value={role.incentives}
          maxLength={200}
          disabled={readOnly}
          onChange={(e) => onChange({ incentives: e.target.value })}
        />
      </Field>
    </Group>
  );
}

function WhoCanApply(props: RoleProps) {
  const { role, path, onChange } = props;
  const { setup, readOnly } = useEditorContext();
  const mostIssue = useIssue(`${path}.experienceMax`);
  const ageIssue = useIssue(`${path}.ageMax`);
  const suggested = useJobFieldSuggestions({
    title: role.title,
    educationRequired: role.education,
    specificDegrees: role.degrees,
    skillsRequired: role.skills,
    niceToHaveSkills: role.goodSkills,
  });
  const chips = setup.limits.chips;

  return (
    <Group title="Who can apply">
      <div className={PAIR}>
        <Field path={`${path}.experienceMin`}>
          <NumberInput
            label="Least experience (years)"
            decimals
            placeholder="0"
            maxLength={4}
            value={role.experienceMin}
            disabled={readOnly}
            onValueChange={(experienceMin) => onChange({ experienceMin })}
          />
        </Field>
        <Field path={`${path}.experienceMax`} quiet>
          <NumberInput
            label="Most experience (years)"
            decimals
            placeholder="3"
            maxLength={4}
            value={role.experienceMax}
            error={mostIssue}
            disabled={readOnly}
            onValueChange={(experienceMax) => onChange({ experienceMax })}
          />
        </Field>
      </div>
      <Field path={`${path}.freshers`}>
        <Checkbox
          label="Freshers can apply"
          checked={role.freshers}
          disabled={readOnly}
          onChange={(e) => onChange({ freshers: e.target.checked })}
        />
      </Field>
      <div className={PAIR}>
        <Field path={`${path}.education`}>
          <Select
            label="Education"
            options={EDUCATION}
            placeholder="Any"
            value={role.education ?? ''}
            disabled={readOnly}
            onChange={(education) => onChange({ education: education || null })}
          />
        </Field>
        <Field path={`${path}.degrees`}>
          <Select
            label="Degrees"
            multiple
            searchable
            options={DEGREES}
            placeholder="Any"
            value={role.degrees}
            disabled={readOnly}
            onChange={(degrees) => onChange({ degrees })}
          />
        </Field>
      </div>
      <ChipsField
        {...props}
        field="subjects"
        label="Subjects"
        category="field_of_study"
        most={chips}
        noun="subject"
        contextual={suggested.educationFields}
      />
      <Field path={`${path}.batches`}>
        <fieldset disabled={readOnly}>
          <BatchYearsInput
            label="Passing years"
            helperText="Leave these empty if any year can apply."
            value={role.batches}
            onChange={(batches) => onChange({ batches })}
          />
        </fieldset>
      </Field>
      <ChipsField
        {...props}
        field="skills"
        label="Must-have skills"
        category="skill"
        most={chips}
        noun="skill"
        contextual={suggested.requiredSkills}
        contextualLabel={suggested.skillsLabel}
        contextualLoading={suggested.skillsLoading}
      />
      <ChipsField
        {...props}
        field="goodSkills"
        label="Good-to-have skills"
        category="skill"
        most={chips}
        noun="skill"
        contextual={suggested.niceToHaveSkills}
        contextualLabel={suggested.skillsLabel}
        contextualLoading={suggested.skillsLoading}
      />
      <div className={PAIR}>
        <ChipsField
          {...props}
          field="languages"
          label="Languages"
          category="language"
          most={15}
          noun="language"
        />
        <ChipsField
          {...props}
          field="certificates"
          label="Certificates"
          category="certification"
          most={15}
          noun="certificate"
        />
        <Field path={`${path}.licence`}>
          <Select
            label="Driving licence"
            options={LICENCES}
            placeholder="Not needed"
            value={role.licence && role.licence !== 'NONE' ? role.licence : ''}
            disabled={readOnly}
            onChange={(licence) => onChange({ licence: licence || null })}
          />
        </Field>
        <Field path={`${path}.joining`}>
          <Input
            label="Joining time"
            placeholder="Immediately, or within 15 days"
            value={role.joining}
            maxLength={200}
            disabled={readOnly}
            onChange={(e) => onChange({ joining: e.target.value })}
          />
        </Field>
      </div>
      <div className="space-y-4 rounded-lg bg-[var(--bg-secondary)] p-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Only ask for an age or gender where the law allows it, such as for a job that needs a
          person of that gender.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field path={`${path}.ageMin`}>
            <NumberInput
              label="Youngest age"
              maxLength={2}
              value={role.ageMin}
              disabled={readOnly}
              onValueChange={(ageMin) => onChange({ ageMin })}
            />
          </Field>
          <Field path={`${path}.ageMax`} quiet>
            <NumberInput
              label="Oldest age"
              maxLength={2}
              value={role.ageMax}
              error={ageIssue}
              disabled={readOnly}
              onValueChange={(ageMax) => onChange({ ageMax })}
            />
          </Field>
          <Field path={`${path}.gender`}>
            <Select
              label="Gender"
              options={GENDERS}
              placeholder="Any"
              value={role.gender && role.gender !== 'ANY' ? role.gender : ''}
              disabled={readOnly}
              onChange={(gender) => onChange({ gender: gender || null })}
            />
          </Field>
        </div>
      </div>
    </Group>
  );
}

function TheDetails({ role, path, onChange }: RoleProps) {
  const { readOnly } = useEditorContext();
  const texts = [
    { field: 'responsibilities', label: 'Responsibilities' },
    { field: 'requirements', label: 'Requirements' },
    { field: 'benefits', label: 'Benefits' },
  ] as const;
  return (
    <Group title="Details">
      {texts.map(({ field, label }) => (
        <Field key={field} path={`${path}.${field}`}>
          <RichTextEditor
            kind="post"
            label={label}
            value={role[field]}
            disabled={readOnly}
            contentClassName="min-h-24"
            onChange={(html) => onChange({ [field]: html })}
          />
        </Field>
      ))}
      <Field path={`${path}.benefitItems`}>
        <p className="mb-1.5 text-sm font-medium text-[var(--text)]">Choose benefits</p>
        <BenefitPicker
          forJob
          value={role.benefitItems}
          disabled={readOnly}
          onChange={(benefitItems) => onChange({ benefitItems })}
        />
      </Field>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Field path={`${path}.travel`}>
          <Checkbox
            label="Travel required"
            checked={role.travel}
            disabled={readOnly}
            onChange={(e) => onChange({ travel: e.target.checked })}
          />
        </Field>
        <Field path={`${path}.accommodation`}>
          <Checkbox
            label="Accommodation provided"
            checked={role.accommodation}
            disabled={readOnly}
            onChange={(e) => onChange({ accommodation: e.target.checked })}
          />
        </Field>
      </div>
      <Field path={`${path}.bond`}>
        <Input
          label="Bond"
          placeholder="1 year"
          helperText="Never a fee or deposit that candidates pay: posts that ask for money are blocked."
          value={role.bond}
          maxLength={200}
          disabled={readOnly}
          onChange={(e) => onChange({ bond: e.target.value })}
        />
      </Field>
    </Group>
  );
}

/** A role, closed to one line unless it's being worked on */
export default function RoleCard({
  role,
  index,
  count,
  open,
  onOpen,
  onChange,
  onMove,
  onCopy,
  onRemove,
}: {
  role: RoleContent;
  index: number;
  count: number;
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (patch: Partial<RoleContent>) => void;
  onMove: (by: -1 | 1) => void;
  /** Left out when there's no room for another role */
  onCopy?: () => void;
  onRemove: () => void;
}) {
  const { readOnly, issues, filled } = useEditorContext();
  const id = useId();
  const path = `requirement.roles.${index}`;
  useReveal(path, () => onOpen(true));

  const name = role.title || `Role ${index + 1}`;
  const inside = (p: string) => p.startsWith(`${path}.`);
  const problems = issues.filter((issue) => inside(issue.field)).length;
  const toCheck = [...filled].some(inside);
  const line = [openingsLabel(role.openings), role.places.slice(0, 3).join(', ')]
    .filter(Boolean)
    .join(' · ');
  const props = { role, path, onChange };

  return (
    <Field path={path} quiet className="rounded-xl border border-[var(--border)] bg-white">
      <div className="flex items-start gap-1 p-2">
        <button
          type="button"
          onClick={() => onOpen(!open)}
          aria-expanded={open}
          aria-controls={id}
          className="focus-visible:ring-primary/50 flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none"
        >
          <ChevronDown
            className={cn(
              'h-5 w-5 shrink-0 text-[var(--text-secondary)] transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 py-1">
            <span className="block text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]">
              {name}
            </span>
            {!open && line && (
              <span className="block text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
                {line}
              </span>
            )}
          </span>
          {problems > 0 ? (
            <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900">
              {problems} to fix
            </span>
          ) : (
            toCheck &&
            !open && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                Check this
              </span>
            )
          )}
        </button>
        {!readOnly && (
          <div className="flex shrink-0 flex-wrap justify-end">
            {count > 1 && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="max-sm:hidden"
                  aria-label={`Move ${name} up`}
                  tooltip="Move up"
                  disabled={index === 0}
                  onClick={() => onMove(-1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="max-sm:hidden"
                  aria-label={`Move ${name} down`}
                  tooltip="Move down"
                  disabled={index === count - 1}
                  onClick={() => onMove(1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </>
            )}
            {onCopy && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Copy ${name} as another role`}
                tooltip="Copy as another role"
                onClick={onCopy}
              >
                <Copy className="h-4 w-4" />
              </Button>
            )}
            {count > 1 && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${name}`}
                tooltip="Remove"
                className="text-error"
                onClick={onRemove}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </div>
      <div id={id} hidden={!open} className="space-y-5 px-3 pb-4 sm:px-4">
        {open && (
          <>
            <TheJob {...props} />
            <ThePay {...props} />
            <WhoCanApply {...props} />
            <TheDetails {...props} />
            {count > 1 && !readOnly && (
              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3 sm:hidden">
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<ArrowUp className="h-4 w-4" />}
                  disabled={index === 0}
                  onClick={() => onMove(-1)}
                >
                  Move up
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<ArrowDown className="h-4 w-4" />}
                  disabled={index === count - 1}
                  onClick={() => onMove(1)}
                >
                  Move down
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Field>
  );
}
