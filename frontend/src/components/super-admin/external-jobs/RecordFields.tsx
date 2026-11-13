'use client';

import Select from '@/components/ui/Select';
import {
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  JOB_TYPE_LABELS,
  SALARY_TYPE_LABELS,
  WORK_MODE_LABELS,
} from '@/constants/enums';
import type { EditableField } from '@/types/external-jobs';
import { inputCls, textareaCls } from './ui';
import DatePicker from '@/components/ui/DatePicker';

/**
 * The fields a person may edit on an external record (backend
 * EDITABLE_FIELDS), each with the control and value type its JobPost column
 * takes. An edited field is locked: syncs never overwrite it.
 */

type FieldKind = 'text' | 'longtext' | 'list' | 'bool' | 'int' | 'money' | 'date' | 'enum';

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
};

/** The text an input shows for a stored value. */
export function fieldText(field: EditableField, value: unknown): string {
  if (value === null || value === undefined) return '';
  const kind = FIELD_SPECS[field].kind;
  if (kind === 'list') return Array.isArray(value) ? value.join(', ') : String(value);
  if (kind === 'bool') return value ? 'yes' : 'no';
  if (kind === 'date') return String(value).slice(0, 10);
  return String(value);
}

/** The value to send for the text a person typed (undefined: nothing to send). */
export function fieldValue(field: EditableField, text: string): unknown {
  const kind = FIELD_SPECS[field].kind;
  const t = text.trim();
  if (t === '') return undefined;
  switch (kind) {
    case 'list':
      return t
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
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
      return new Date(`${t}T23:59:59+05:30`).toISOString();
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
      return (
        <input
          className={inputCls}
          disabled={disabled}
          placeholder="Comma-separated"
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      );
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
