'use client';

import { ChevronDown, ChevronUp, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import TagField from '@/components/super-admin/candidate-data/TagField';
import PlacePicker from '@/components/search/PlacePicker';
import type { CandidateFilters, CandidateSort, DeskOptions } from '@/types/candidate-data';
import DatePicker from '@/components/ui/DatePicker';

type Flag =
  | 'relocate'
  | 'servingNotice'
  | 'anonymous'
  | 'hasCv'
  | 'emailVerified'
  | 'mobileVerified';
type Many =
  | 'experienceLevels'
  | 'noticePeriods'
  | 'openToWork'
  | 'workStatuses'
  | 'educationLevels'
  | 'jobTypes'
  | 'workModes';

const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

const FLAGS: Array<{ key: Flag; label: string }> = [
  { key: 'hasCv', label: 'Has a CV' },
  { key: 'relocate', label: 'Willing to relocate' },
  { key: 'servingNotice', label: 'Serving notice' },
  { key: 'anonymous', label: 'Anonymous to employers' },
  { key: 'emailVerified', label: 'Email verified' },
  { key: 'mobileVerified', label: 'Mobile verified' },
];

const COMPLETENESS = [25, 50, 75, 90].map((n) => ({ value: String(n), label: `${n}% or more` }));

const ACTIVE_WITHIN = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 3 months' },
  { value: '180', label: 'Last 6 months' },
  { value: '365', label: 'Last year' },
];

const STATUS = [
  { value: 'active', label: 'Active accounts only' },
  { value: 'all', label: 'Also suspended and deactivated' },
];

/** The filters set besides the two search boxes (for the button's count). */
export function countFilters(f: CandidateFilters): number {
  return Object.entries(f).filter(([key, v]) => {
    if (key === 'q' || key === 'keywords' || key === 'skillMatch' || key === 'alsoPreferred') {
      return false;
    }
    if (key === 'status') return v === 'all';
    return v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);
  }).length;
}

const toNumber = (v: string): number | undefined => {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** An instant as the local day the date picker shows (yyyy-MM-dd). */
const localDay = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** A local day as the instant it starts (or ends) here. */
const dayStart = (day: string) => (day ? new Date(`${day}T00:00:00`).toISOString() : undefined);
const dayEnd = (day: string) => (day ? new Date(`${day}T23:59:59.999`).toISOString() : undefined);

interface Props {
  options: DeskOptions;
  value: CandidateFilters;
  onChange: (next: CandidateFilters) => void;
  sort: CandidateSort;
  onSort: (next: CandidateSort) => void;
  open: boolean;
  onToggle: () => void;
}

export default function Filters({ options, value, onChange, sort, onSort, open, onToggle }: Props) {
  const set = <K extends keyof CandidateFilters>(key: K, v: CandidateFilters[K]) =>
    onChange({ ...value, [key]: v });
  const count = countFilters(value);
  const many = (key: Many, label: string) => (
    <Select
      label={label}
      multiple
      options={options.choices[key]}
      value={value[key] ?? []}
      onChange={(v) => set(key, v)}
      placeholder="Any"
      className="w-full"
    />
  );

  return (
    <section className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
        <Input
          type="search"
          value={value.q ?? ''}
          onChange={(e) => set('q', e.target.value)}
          placeholder={options.can.private ? 'Name, email or phone' : 'Name'}
          leftIcon={<Search className="h-4 w-4" />}
          aria-label="Find a candidate"
          maxLength={120}
        />
        <Input
          value={value.keywords ?? ''}
          onChange={(e) => set('keywords', e.target.value)}
          placeholder="Role, company, skill or words in a summary"
          aria-label="Keywords"
          maxLength={200}
        />
        <Select
          options={options.sorts}
          value={sort}
          onChange={(v) => onSort(v as CandidateSort)}
          clearable={false}
          className="min-w-[13rem]"
        />
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={onToggle}
            leftIcon={<SlidersHorizontal className="h-4 w-4" />}
            rightIcon={
              open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />
            }
            aria-expanded={open}
          >
            Filters{count ? ` (${count})` : ''}
          </Button>
          {(count > 0 || value.q || value.keywords) && (
            <Button
              variant="ghost"
              onClick={() => onChange({})}
              leftIcon={<RotateCcw className="h-4 w-4" />}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {open && (
        <div className="grid gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <TagField
              label="Skills"
              category="skill"
              value={value.skills ?? []}
              onChange={(v) => set('skills', v)}
              placeholder="Type a skill and press Enter"
              max={40}
            />
            {(value.skills?.length ?? 0) > 1 && (
              <div className="flex gap-4 text-xs text-[var(--text-secondary)]">
                {(['any', 'all'] as const).map((m) => (
                  <label key={m} className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="skillMatch"
                      checked={(value.skillMatch ?? 'any') === m}
                      onChange={() => set('skillMatch', m)}
                    />
                    {m === 'any' ? 'Any of these skills' : 'Every one of these skills'}
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            {/* The place search's box: a state, district or region finds
                everyone in any of its towns (backend services/places) */}
            <PlacePicker
              scope="candidates"
              namesOnly
              label="Locations"
              placeholder="City, state, district or pincode"
              location={(value.locations ?? []).join('|')}
              onChange={(next) =>
                set('locations', next.location ? next.location.split('|') : undefined)
              }
              maxPlaces={20}
            />
            <Checkbox
              checked={value.alsoPreferred ?? false}
              onChange={(e) => set('alsoPreferred', e.target.checked || undefined)}
              label="Also candidates who would like to work there"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Experience (years)
            </label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Input
                type="number"
                min={0}
                max={60}
                step="0.5"
                value={value.expMin ?? ''}
                onChange={(e) => set('expMin', toNumber(e.target.value))}
                placeholder="From"
                aria-label="Experience from (years)"
              />
              <Input
                type="number"
                min={0}
                max={60}
                step="0.5"
                value={value.expMax ?? ''}
                onChange={(e) => set('expMax', toNumber(e.target.value))}
                placeholder="To"
                aria-label="Experience to (years)"
              />
            </div>
          </div>
          <Select
            label="Career stage"
            options={[
              { value: '', label: 'Anyone' },
              { value: 'FRESHER', label: 'Freshers & students' },
              { value: 'EXPERIENCED', label: 'Experienced (any level)' },
              { value: 'UNSET', label: 'Not chosen yet' },
            ]}
            value={value.careerStage ?? ''}
            onChange={(v) =>
              set('careerStage', (v || undefined) as CandidateFilters['careerStage'])
            }
          />
          {many('experienceLevels', 'Experience level')}
          {many('noticePeriods', 'Notice period')}
          {many('openToWork', 'Open to work')}
          {many('workStatuses', 'Work status')}
          {many('educationLevels', 'Highest education')}
          {many('jobTypes', 'Job types wanted')}
          {many('workModes', 'Work modes wanted')}

          <Input
            label="Industry"
            value={value.industry ?? ''}
            onChange={(e) => set('industry', e.target.value)}
            placeholder="e.g. IT services"
            maxLength={120}
          />
          <Input
            label="Current company"
            value={value.company ?? ''}
            onChange={(e) => set('company', e.target.value)}
            placeholder="e.g. Infosys"
            maxLength={120}
          />
          <Input
            label="Expected salary up to (₹ a year)"
            type="number"
            min={0}
            step="10000"
            value={value.salaryUpTo ?? ''}
            onChange={(e) => set('salaryUpTo', toNumber(e.target.value))}
            helperText="Candidates who haven’t said are kept"
          />
          <Select
            label="Profile complete"
            options={COMPLETENESS}
            value={value.minCompleteness ? String(value.minCompleteness) : ''}
            onChange={(v) => set('minCompleteness', v ? Number(v) : undefined)}
            placeholder="Any"
            className="w-full"
          />

          {FLAGS.map((f) => (
            <Select
              key={f.key}
              label={f.label}
              options={YES_NO}
              value={value[f.key] === undefined ? '' : String(value[f.key])}
              onChange={(v) => set(f.key, v === '' ? undefined : v === 'true')}
              placeholder="Any"
              className="w-full"
            />
          ))}

          <Select
            label="Active on Hire Adda"
            options={ACTIVE_WITHIN}
            value={value.activeWithinDays ? String(value.activeWithinDays) : ''}
            onChange={(v) => set('activeWithinDays', v ? Number(v) : undefined)}
            placeholder="Any time"
            className="w-full"
          />
          <div>
            <label className="text-xs font-medium text-[var(--text-secondary)]">Signed up</label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <DatePicker
                value={localDay(value.registeredFrom)}
                onChange={(v) => set('registeredFrom', dayStart(v))}
                clearable
                ariaLabel="Signed up from"
                placeholder="From"
                containerClassName="min-w-0"
              />
              <DatePicker
                value={localDay(value.registeredTo)}
                onChange={(v) => set('registeredTo', dayEnd(v))}
                clearable
                ariaLabel="Signed up until"
                placeholder="Until"
                containerClassName="min-w-0"
              />
            </div>
          </div>
          <Select
            label="Accounts"
            options={STATUS}
            value={value.status ?? 'active'}
            onChange={(v) => set('status', v === 'all' ? 'all' : undefined)}
            clearable={false}
            className="w-full"
          />
        </div>
      )}
    </section>
  );
}
