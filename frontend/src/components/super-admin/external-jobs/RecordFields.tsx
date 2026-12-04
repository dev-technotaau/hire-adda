'use client';

import Select from '@/components/ui/Select';
import {
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  JOB_TYPE_LABELS,
  NOTICE_PERIOD_PREFERENCE_LABELS,
  SALARY_TYPE_LABELS,
  SPECIFIC_DEGREE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import type { EditableField } from '@/types/external-jobs';
import { inputCls, textareaCls } from './ui';
import DatePicker from '@/components/ui/DatePicker';
import { benefitName, cleanBenefitItems, foldLegacyBenefits } from '@/lib/benefits-catalog';

/**
 * The fields a person may edit on an external record (backend
 * EDITABLE_FIELDS), each with the control and value type its JobPost column
 * takes. An edited field is locked: syncs never overwrite it.
 */

type FieldKind =
  | 'text'
  | 'longtext'
  | 'list'
  | 'bool'
  | 'int'
  | 'money'
  | 'date'
  | 'enum'
  /** Several of a fixed set (chips) */
  | 'enumlist'
  /** Years, comma-separated */
  | 'years'
  /** What the job offers: names, comma-separated (catalogue items by their spelling) */
  | 'benefits';

export const FIELD_SPECS: Record<
  EditableField,
  { label: string; kind: FieldKind; options?: Record<string, string> }
> = {
  title: { label: 'Title', kind: 'text' },
  description: { label: 'Description (HTML)', kind: 'longtext' },
  requirements: { label: 'Requirements', kind: 'longtext' },
  benefits: { label: 'Benefits', kind: 'longtext' },
  location: { label: 'Location', kind: 'text' },
  additionalLocations: { label: 'Other locations', kind: 'list' },
  isRemote: { label: 'Remote', kind: 'bool' },
  workMode: { label: 'Work mode', kind: 'enum', options: WORK_MODE_LABELS },
  type: { label: 'Job type', kind: 'enum', options: JOB_TYPE_LABELS },
  salaryMin: { label: 'Salary from', kind: 'money' },
  salaryMax: { label: 'Salary up to', kind: 'money' },
  salaryType: { label: 'Salary per', kind: 'enum', options: SALARY_TYPE_LABELS },
  currency: { label: 'Currency', kind: 'text' },
  experienceMin: { label: 'Experience from (years)', kind: 'int' },
  experienceMax: { label: 'Experience up to (years)', kind: 'int' },
  experienceLevel: { label: 'Experience level', kind: 'enum', options: EXPERIENCE_LEVEL_LABELS },
  educationRequired: { label: 'Education', kind: 'enum', options: EDUCATION_LEVEL_LABELS },
  functionalArea: { label: 'Functional area', kind: 'enum', options: FUNCTIONAL_AREA_LABELS },
  department: { label: 'Department', kind: 'text' },
  roleCategory: { label: 'Role category', kind: 'text' },
  industry: { label: 'Industry', kind: 'text' },
  skillsRequired: { label: 'Skills', kind: 'list' },
  expiresAt: { label: 'Expires on', kind: 'date' },
  numberOfOpenings: { label: 'Openings', kind: 'int' },
  specificDegrees: { label: 'Degrees', kind: 'enumlist', options: SPECIFIC_DEGREE_LABELS },
  degreeSpecializations: { label: 'Fields of study', kind: 'list' },
  eligibleBatches: { label: 'Batches (years of passing)', kind: 'years' },
  noticePeriodPreference: {
    label: 'Notice periods accepted',
    kind: 'enumlist',
    options: NOTICE_PERIOD_PREFERENCE_LABELS,
  },
  isWalkIn: { label: 'Walk-in drive', kind: 'bool' },
  walkInStartDate: { label: 'Walk-in from', kind: 'date' },
  walkInEndDate: { label: 'Walk-in until', kind: 'date' },
  walkInTime: { label: 'Walk-in time', kind: 'text' },
  walkInVenue: { label: 'Walk-in venue', kind: 'text' },
  role: { label: 'Role', kind: 'text' },
  summary: { label: 'Job summary', kind: 'longtext' },
  keyTechnicalSkills: { label: 'Key technical skills (HTML)', kind: 'longtext' },
  preferredSkillsText: { label: 'Preferred skills, in words (HTML)', kind: 'longtext' },
  benefitItems: { label: 'What it offers', kind: 'benefits' },
};

/** Walk-in days are dates, not deadlines: midnight UTC, as the description's reading stores them. */
const DAY_FIELDS = new Set<EditableField>(['walkInStartDate', 'walkInEndDate']);

/** The text an input shows for a stored value. */
export function fieldText(field: EditableField, value: unknown): string {
  if (value === null || value === undefined) return '';
  const kind = FIELD_SPECS[field].kind;
  if (kind === 'benefits') {
    return Array.isArray(value) ? cleanBenefitItems(value).map(benefitName).join(', ') : '';
  }
  if (kind === 'list' || kind === 'enumlist' || kind === 'years') {
    return Array.isArray(value) ? value.join(', ') : String(value);
  }
  if (kind === 'bool') return value ? 'yes' : 'no';
  if (kind === 'date') return String(value).slice(0, 10);
  return String(value);
}

/** The value to send for the text a person typed (undefined: nothing to send). */
export function fieldValue(field: EditableField, text: string): unknown {
  const kind = FIELD_SPECS[field].kind;
  const t = text.trim();
  // A list or date a person emptied is cleared (only changed fields are sent).
  if (t === '') {
    if (kind === 'list' || kind === 'enumlist' || kind === 'years' || kind === 'benefits') {
      return [];
    }
    if (kind === 'date') return null;
    return undefined;
  }
  switch (kind) {
    case 'list':
    case 'enumlist':
      return t
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    case 'years':
      return t
        .split(/[\n,\s]+/)
        .map((s) => Number(s.trim()))
        .filter((y) => Number.isInteger(y) && y >= 1990 && y <= 2100);
    case 'benefits':
      // Each name a catalogue item by its spelling, else the company's own
      return foldLegacyBenefits(
        t.split(/[\n,]+/).map((s) => s.trim()),
        null,
        { forJob: true },
      );
    case 'bool':
      return t === 'yes';
    case 'int': {
      const n = Number(t);
      return Number.isFinite(n) ? Math.round(n) : undefined;
    }
    case 'money': {
      const n = Number(t);
      return Number.isFinite(n) ? n : undefined;
    }
    case 'date':
      return DAY_FIELDS.has(field)
        ? new Date(`${t}T00:00:00.000Z`).toISOString()
        : new Date(`${t}T23:59:59+05:30`).toISOString();
    case 'text':
      return field === 'currency' ? t.toUpperCase().slice(0, 3) : t;
    default:
      return text;
  }
}

export function FieldInput({
  field,
  text,
  onChange,
  disabled,
}: {
  field: EditableField;
  text: string;
  onChange: (text: string) => void;
  disabled?: boolean;
}) {
  const spec = FIELD_SPECS[field];
  switch (spec.kind) {
    case 'longtext':
      return (
        <textarea
          rows={8}
          className={textareaCls}
          disabled={disabled}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'bool':
      return (
        <Select
          size="sm"
          disabled={disabled}
          value={text}
          onChange={onChange}
          options={[
            { value: '', label: 'Unchanged' },
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
        />
      );
    case 'enum':
      return (
        <Select
          size="sm"
          disabled={disabled}
          value={text}
          onChange={onChange}
          options={[
            { value: '', label: 'Unchanged' },
            ...Object.entries(spec.options ?? {}).map(([value, label]) => ({ value, label })),
          ]}
        />
      );
    case 'int':
    case 'money':
      return (
        <input
          type="number"
          min={0}
          step={spec.kind === 'int' ? 1 : 'any'}
          className={inputCls}
          disabled={disabled}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'date':
      return (
        <DatePicker
          value={text}
          onChange={onChange}
          clearable
          disabled={disabled}
          inputSize="sm"
          className="h-9"
        />
      );
    case 'list':
    case 'years':
    case 'benefits':
      return (
        <input
          className={inputCls}
          disabled={disabled}
          placeholder={
            spec.kind === 'years'
              ? 'e.g. 2025, 2026'
              : spec.kind === 'benefits'
                ? 'e.g. Health insurance, PF, Cab pick-up and drop'
                : 'Comma-separated'
          }
          inputMode={spec.kind === 'years' ? 'numeric' : undefined}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'enumlist': {
      const chosen = text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(spec.options ?? {}).map(([value, label]) => {
            const on = chosen.includes(value);
            return (
              <button
                key={value}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() =>
                  onChange((on ? chosen.filter((c) => c !== value) : [...chosen, value]).join(', '))
                }
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-60 ${
                  on
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'hover:border-primary/50 border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      );
    }
    default:
      return (
        <input
          className={inputCls}
          disabled={disabled}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
