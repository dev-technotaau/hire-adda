'use client';

import { useMemo, useState } from 'react';
import { Save, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { FUNCTIONAL_AREA_LABELS, JOB_TYPE_LABELS } from '@/constants/enums';
import { useUrlParam } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';
import type {
  FieldPolicy,
  FieldPolicyPatch,
  SourcePolicy,
  SourcePolicyPatch,
} from '@/types/external-jobs';
import { CountTabs, Notice, inputCls, textareaCls } from './ui';
import Tooltip from '@/components/ui/Tooltip';

/**
 * The policy tabs of master §9.1 (free-routes §3.13): a route's defaults or
 * a source's overrides, section by section. Every field is either inherited
 * (left empty) or set; the value in force now is shown beside it. A source
 * can tighten what its route and category allow but never loosen what its
 * licence permits, so the value in force may be lower than the one set.
 */

type SectionKey = keyof SourcePolicy;

type Spec =
  | { key: string; label: string; type: 'bool'; hint?: string }
  | {
      key: string;
      label: string;
      type: 'int' | 'num';
      min?: number;
      max?: number;
      step?: number;
      hint?: string;
    }
  | { key: string; label: string; type: 'text'; hint?: string; placeholder?: string }
  | {
      key: string;
      label: string;
      type: 'enum';
      options: Array<{ value: string; label: string }>;
      numeric?: boolean;
      hint?: string;
    }
  | {
      key: string;
      label: string;
      type: 'list';
      options?: Array<{ value: string; label: string }>;
      hint?: string;
    }
  | { key: string; label: string; type: 'map'; numeric: boolean; hint?: string }
  | { key: string; label: string; type: 'fuse'; hint?: string }
  | { key: string; label: string; type: 'px'; hint?: string };

const AREAS = Object.entries(FUNCTIONAL_AREA_LABELS).map(([value, label]) => ({ value, label }));
const JOB_TYPES = Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }));

export const POLICY_SECTIONS: Array<{
  key: SectionKey;
  label: string;
  description: string;
  fields: Spec[];
}> = [
  {
    key: 'permissions',
    label: 'Licence permissions',
    description: 'What the licence lets this source do. Anything off here stays off downstream.',
    fields: [
      {
        key: 'displayFullText',
        label: 'Show the full description',
        type: 'bool',
        hint: 'Off shows a snippet and the link.',
      },
      { key: 'allowIndexing', label: 'Allow search-engine indexing', type: 'bool' },
      { key: 'allowJobPostingMarkup', label: 'Allow JobPosting markup', type: 'bool' },
      { key: 'allowAlerts', label: 'Allow job alerts', type: 'bool' },
      { key: 'allowRecommendations', label: 'Allow recommendations', type: 'bool' },
      // Cloud Talent never receives external jobs (D10), so it has no switch here.
      { key: 'allowSyndicationFeeds', label: 'Allow RSS and syndication feeds', type: 'bool' },
      { key: 'allowLogo', label: 'Allow re-hosting the logo', type: 'bool' },
      { key: 'clickUrlImmutable', label: 'Never alter the apply URL', type: 'bool' },
      {
        key: 'retentionDays',
        label: 'Keep raw items for (days)',
        type: 'int',
        min: 1,
        max: 3650,
        hint: 'After a record closes or is rejected: its raw item and description go (D16).',
      },
    ],
  },
  {
    key: 'caps',
    label: 'Caps',
    description: 'How much of this source can be live at once.',
    fields: [
      { key: 'maxActive', label: 'Live jobs, at most', type: 'int', min: 0 },
      { key: 'maxNewPerDay', label: 'New jobs per day, at most', type: 'int', min: 0 },
      {
        key: 'perBoardMaxActive',
        label: 'Live jobs per board or company, at most',
        type: 'int',
        min: 0,
      },
      {
        key: 'perCity',
        label: 'Per city',
        type: 'map',
        numeric: true,
        hint: 'One per line: Bengaluru = 500',
      },
      {
        key: 'perCategory',
        label: 'Per category',
        type: 'map',
        numeric: true,
        hint: 'One per line: IT_SOFTWARE = 800',
      },
    ],
  },
  {
    key: 'filters',
    label: 'Filters',
    description: 'Which jobs are admitted at all.',
    fields: [
      // India only in this scope: the place stage admits Indian cities, states and remote-India.
      { key: 'includeCities', label: 'Only these cities', type: 'list' },
      { key: 'excludeCities', label: 'Never these cities', type: 'list' },
      { key: 'includeCategories', label: 'Only these categories', type: 'list', options: AREAS },
      { key: 'excludeCategories', label: 'Never these categories', type: 'list', options: AREAS },
      { key: 'titleInclude', label: 'Title must match (regular expression)', type: 'text' },
      { key: 'titleExclude', label: 'Title must not match (regular expression)', type: 'text' },
      { key: 'companyAllow', label: 'Only these companies', type: 'list' },
      { key: 'companyDeny', label: 'Never these companies', type: 'list' },
      { key: 'jobTypes', label: 'Job types', type: 'list', options: JOB_TYPES },
      {
        key: 'minDescriptionChars',
        label: 'Minimum description length (characters)',
        type: 'int',
        min: 0,
      },
      { key: 'requireSalary', label: 'Require a salary', type: 'bool' },
      {
        key: 'remote',
        label: 'Remote jobs',
        type: 'enum',
        options: [
          { value: 'include', label: 'Include' },
          { value: 'exclude', label: 'Exclude' },
          { value: 'only', label: 'Only remote' },
        ],
      },
      { key: 'experienceMin', label: 'Experience from (years)', type: 'int', min: 0, max: 60 },
      { key: 'experienceMax', label: 'Experience up to (years)', type: 'int', min: 0, max: 60 },
    ],
  },
  {
    key: 'expiry',
    label: 'Expiry',
    description: 'When jobs close, and the guards against a broken feed.',
    fields: [
      {
        key: 'maxAgeDays',
        label: 'Admit jobs posted within (days)',
        type: 'int',
        min: 1,
        max: 3650,
      },
      { key: 'ttlDays', label: 'Rolling time-to-live (days)', type: 'int', min: 1, max: 3650 },
      {
        key: 'hardMaxAgeDays',
        label: 'Close at the latest after (days)',
        type: 'int',
        min: 1,
        max: 3650,
      },
      {
        key: 'missingRunsToClose',
        label: 'Close after missing from complete runs',
        type: 'enum',
        numeric: true,
        options: [
          { value: '1', label: '1 run' },
          { value: '2', label: '2 runs' },
          { value: '3', label: '3 runs' },
        ],
      },
      {
        key: 'massDropGuardPct',
        label: 'Suspect when the job count moves by more than (%)',
        type: 'num',
        min: 1,
        max: 100,
      },
      {
        key: 'massChangeSharePct',
        label: 'Hold a run that changes or closes more than (%)',
        type: 'num',
        min: 1,
        max: 100,
      },
      {
        key: 'staleFuseHours',
        label: 'Silent after (hours)',
        type: 'fuse',
        hint: 'No run succeeded for this long: the source shows red and its jobs stop counting down to closing as unseen. They stay up.',
      },
      {
        key: 'reportsToHide',
        label: 'Verified reports that hide a job',
        type: 'int',
        min: 1,
        max: 50,
      },
      { key: 'liveness.enabled', label: 'Check apply links are still live', type: 'bool' },
      { key: 'liveness.everyHours', label: 'Liveness check every (hours)', type: 'int', min: 1 },
    ],
  },
  {
    key: 'ranking',
    label: 'Ranking',
    description: 'How these jobs rank against native ones (native jobs weigh 1.0).',
    fields: [
      { key: 'weight', label: 'Search weight', type: 'num', min: 0.1, max: 1, step: 0.05 },
      {
        key: 'maxShareTop10',
        label: 'Share of the first page, at most (%)',
        type: 'num',
        min: 0,
        max: 100,
      },
    ],
  },
  {
    key: 'surfaces',
    label: 'Surfaces',
    description: 'Where these jobs may appear besides search.',
    fields: [
      { key: 'homepage', label: 'Homepage', type: 'bool' },
      { key: 'trending', label: 'Trending', type: 'bool' },
      { key: 'related', label: 'Related jobs', type: 'bool' },
      { key: 'landingCounts', label: 'Landing-page counts', type: 'bool' },
      { key: 'companyPages', label: 'Company pages', type: 'bool' },
      { key: 'rssFeeds', label: 'RSS feeds', type: 'bool' },
      { key: 'recommendations', label: 'Recommendations', type: 'bool' },
      { key: 'alerts', label: 'Job alerts', type: 'bool' },
    ],
  },
  {
    key: 'seo',
    label: 'SEO',
    description:
      'Indexing and markup. External jobs are indexed until the employer opts out; a page that shows a snippet carries no JobPosting markup.',
    fields: [
      {
        key: 'mode',
        label: 'SEO mode',
        type: 'enum',
        options: [
          { value: 'INDEX_MARKUP', label: 'Index with JobPosting markup' },
          { value: 'INDEX_NO_MARKUP', label: 'Index without markup' },
          { value: 'CANONICAL_SOURCE', label: 'Canonical to the source' },
          { value: 'NOINDEX', label: 'No index' },
        ],
      },
      {
        key: 'maxNewIndexablePerDay',
        label: 'New indexable jobs per day, at most',
        type: 'int',
        min: 0,
      },
      {
        key: 'minDescriptionCharsForIndex',
        label: 'Minimum description length to index',
        type: 'int',
        min: 0,
      },
      {
        key: 'minQualityScoreForIndex',
        label: 'Minimum quality score to index',
        type: 'int',
        min: 0,
        max: 100,
      },
    ],
  },
  {
    key: 'fanout',
    label: 'Fan-out',
    description: 'Alerts, digests, followers and events.',
    fields: [
      {
        key: 'alerts',
        label: 'Job alerts',
        type: 'enum',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'digest', label: 'In the digest' },
        ],
      },
      {
        key: 'matchDigest',
        label: 'Match digest',
        type: 'enum',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' },
        ],
      },
      {
        key: 'followers',
        label: 'Company followers',
        type: 'enum',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'daily', label: 'Daily batch' },
        ],
      },
      {
        key: 'indexNow',
        label: 'Ping IndexNow',
        type: 'bool',
        hint: 'When a page becomes indexable. Removals are always pinged.',
      },
      { key: 'kafkaPublic', label: 'Per-job events for partner webhooks', type: 'bool' },
    ],
  },
  {
    key: 'attribution',
    label: 'Attribution',
    description:
      'How the job credits where it came from. {company}, {source} and {destinationHost} fill in.',
    fields: [
      { key: 'cardLabel', label: 'Label on job cards', type: 'text', placeholder: 'Company site' },
      {
        key: 'detailLine',
        label: 'Line on the job page',
        type: 'text',
        placeholder: 'Listed on {source}',
      },
      {
        key: 'ctaLabel',
        label: 'Apply button',
        type: 'text',
        placeholder: 'Apply on {destinationHost}',
      },
      { key: 'linkUrl', label: 'Attribution link', type: 'text' },
      { key: 'logoUrl', label: 'Attribution logo URL', type: 'text' },
      { key: 'minLogoPx', label: 'Logo at least (px)', type: 'px' },
      {
        key: 'rel',
        label: 'Link rel',
        type: 'enum',
        options: [
          { value: 'nofollow', label: 'nofollow' },
          { value: 'sponsored', label: 'sponsored' },
          { value: 'nofollow sponsored', label: 'nofollow sponsored' },
        ],
      },
    ],
  },
  {
    key: 'apply',
    label: 'Apply',
    description: 'What happens when a candidate clicks apply.',
    fields: [
      { key: 'requireLogin', label: 'Require sign-in to apply', type: 'bool' },
      {
        key: 'appendParams',
        label: 'Parameters added to the apply URL',
        type: 'map',
        numeric: false,
        hint: 'One per line: utm_source = hireadda. Never when the URL must not be altered.',
      },
    ],
  },
  {
    key: 'boards',
    label: 'Boards',
    description: 'Discovered boards on multi-board providers.',
    fields: [
      {
        key: 'autoApproveDiscovered',
        label: 'Approve discovered boards automatically',
        type: 'bool',
        hint: "As discovery finds them (hourly) and at the weekly Discover run: boards with the India jobs below that don't post for other employers. Workday, Oracle, SmartRecruiters and BambooHR boards aren't counted when found, so they wait for a person.",
      },
      { key: 'minIndiaJobs', label: 'India jobs a board needs', type: 'int', min: 0 },
      {
        key: 'noticePeriodDays',
        label: 'Notice period (days)',
        type: 'int',
        min: 0,
        max: 60,
        hint: '0: an approved board is listed at once and its employer is sent the notice.',
      },
    ],
  },
  {
    key: 'quality',
    label: 'Quality',
    description:
      'Scores below the minimum are staged for review instead of published. Indexing has its own minimum, under SEO.',
    fields: [
      {
        key: 'minQualityScore',
        label: 'Minimum quality score to publish',
        type: 'int',
        min: 0,
        max: 100,
      },
      {
        key: 'scamWeight',
        label: 'Scam-rule weight (0–1)',
        type: 'num',
        min: 0,
        max: 1,
        step: 0.05,
      },
    ],
  },
];
const SECTION_KEYS = POLICY_SECTIONS.map((s) => s.key);

// ── Path helpers ─────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;

function getPath(obj: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Obj)[k] : undefined), obj);
}

function setPath(obj: Obj, path: string, value: unknown): Obj {
  const [head, ...rest] = path.split('.');
  const next: Obj = { ...obj };
  if (rest.length === 0) {
    if (value === undefined) delete next[head];
    else next[head] = value;
    return next;
  }
  const child = setPath((next[head] as Obj | undefined) ?? {}, rest.join('.'), value);
  if (Object.keys(child).length === 0) delete next[head];
  else next[head] = child;
  return next;
}

function show(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return 'automatic';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'none';
  if (typeof v === 'object') {
    const entries = Object.entries(v as Obj);
    return entries.length ? entries.map(([k, x]) => `${k}=${x}`).join(', ') : 'none';
  }
  return String(v);
}

function parseList(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseMap(text: string, numeric: boolean): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([^=:]+?)\s*[=:]\s*(.+?)\s*$/);
    if (!m) continue;
    if (numeric) {
      const n = Number(m[2]);
      if (Number.isFinite(n)) out[m[1]] = Math.max(0, Math.round(n));
    } else out[m[1]] = m[2];
  }
  return out;
}

function mapText(v: unknown): string {
  return v && typeof v === 'object'
    ? Object.entries(v as Obj)
        .map(([k, x]) => `${k} = ${x}`)
        .join('\n')
    : '';
}

// ── The editor ───────────────────────────────────────────────────────────

export function PolicyEditor({
  value,
  effective,
  onSave,
  disabled,
  saving,
  scopeLabel = 'source',
}: {
  value: SourcePolicyPatch | null | undefined;
  /** The policy in force now (a source's resolved policy). */
  effective?: SourcePolicy | null;
  onSave: (patch: SourcePolicyPatch) => void | Promise<unknown>;
  disabled?: boolean;
  saving?: boolean;
  scopeLabel?: string;
}) {
  const initial = useMemo(() => (value ?? {}) as Obj, [value]);
  const [draft, setDraft] = useState<Obj>(initial);
  // The open section is the page's second tab level, kept in the address (?sub=)
  const [section, setSection] = useUrlParam<SectionKey>('sub', 'permissions', SECTION_KEYS);
  // A saved policy comes back as a new value: start the draft from it.
  const [base, setBase] = useState(initial);
  if (base !== initial) {
    setBase(initial);
    setDraft(initial);
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const spec = POLICY_SECTIONS.find((s) => s.key === section)!;
  const sectionDraft = (draft[section] as Obj | undefined) ?? {};
  const setField = (key: string, v: unknown) => {
    setDraft((d) => {
      const nextSection = setPath((d[section] as Obj | undefined) ?? {}, key, v);
      const next = { ...d };
      if (Object.keys(nextSection).length === 0) delete next[section];
      else next[section] = nextSection;
      return next;
    });
  };
  const overrides = (k: SectionKey) =>
    Object.keys(((draft[k] as Obj | undefined) ?? {}) as Obj).length;
  // "Close at the latest after" under "Admit jobs posted within": a job older
  // than the first would be published and closed again at once (17 Nov 2026:
  // 1,630 jobs). The server refuses it too; a route's inherited value is known
  // only there, so this checks what the editor can see.
  const ageConflict = useMemo(() => {
    const own = (draft.expiry as Obj | undefined) ?? {};
    const saved = (initial.expiry as Obj | undefined) ?? {};
    const valueOf = (key: 'maxAgeDays' | 'hardMaxAgeDays'): number | undefined => {
      const set = own[key];
      if (typeof set === 'number') return set;
      // Inherited: the value in force, unless the draft just cleared this scope's own
      if (saved[key] !== undefined) return undefined;
      return effective?.expiry?.[key];
    };
    const admit = valueOf('maxAgeDays');
    const close = valueOf('hardMaxAgeDays');
    return admit !== undefined && close !== undefined && close < admit ? { admit, close } : null;
  }, [draft, initial, effective]);

  return (
    <div className="space-y-4">
      <CountTabs
        tabs={POLICY_SECTIONS.map((s) => ({
          key: s.key,
          label: s.label,
          count: overrides(s.key) || undefined,
        }))}
        value={section}
        onChange={setSection}
      />
      <p className="text-sm text-[var(--text-secondary)]">
        {spec.description} Leave a field empty to inherit it; the number beside each section tab
        counts what this {scopeLabel} sets.
      </p>
      {ageConflict && (
        <Notice tone="error">
          Expiry: “Close at the latest after” ({ageConflict.close} days) is shorter than “Admit jobs
          posted within” ({ageConflict.admit} days), so a job older than {ageConflict.close} days
          would be published and closed again at once. Set it to at least {ageConflict.admit} days
          before saving.
        </Notice>
      )}
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
        {spec.fields.map((f) => (
          <PolicyField
            key={f.key}
            spec={f}
            value={getPath(sectionDraft, f.key)}
            effective={effective ? getPath(effective[section], f.key) : undefined}
            disabled={disabled}
            onChange={(v) => setField(f.key, v)}
          />
        ))}
      </div>
      {effective && (
        <Notice tone="info">
          “Now” is the value in force after the category default, the route default, this{' '}
          {scopeLabel}&apos;s setting and the licence cap.
        </Notice>
      )}
      {!disabled && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Undo2 className="h-4 w-4" />}
            disabled={!dirty || saving}
            onClick={() => setDraft(initial)}
          >
            Discard
          </Button>
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={!dirty || ageConflict !== null}
            isLoading={saving}
            onClick={() => onSave(draft as SourcePolicyPatch)}
          >
            Save policy
          </Button>
        </div>
      )}
    </div>
  );
}

function PolicyField({
  spec,
  value,
  effective,
  onChange,
  disabled,
}: {
  spec: Spec;
  value: unknown;
  effective: unknown;
  onChange: (v: unknown) => void;
  disabled?: boolean;
}) {
  const set = value !== undefined;
  return (
    <div
      className={cn(
        'rounded-lg border p-3',
        set ? 'border-primary/40 bg-primary/5' : 'border-[var(--border)]',
      )}
    >
      <div className="mb-1.5 flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-[var(--text)]">{spec.label}</span>
        {effective !== undefined && (
          <Tooltip content="In force now" inline className="shrink-0">
            <span className="text-xs text-[var(--text-muted)]">Now: {show(effective)}</span>
          </Tooltip>
        )}
      </div>
      <Control spec={spec} value={value} onChange={onChange} disabled={disabled} />
      {spec.hint && <p className="mt-1 text-xs text-[var(--text-muted)]">{spec.hint}</p>}
    </div>
  );
}

function Control({
  spec,
  value,
  onChange,
  disabled,
}: {
  spec: Spec;
  value: unknown;
  onChange: (v: unknown) => void;
  disabled?: boolean;
}) {
  switch (spec.type) {
    case 'bool':
      return (
        <Select
          size="sm"
          disabled={disabled}
          value={value === undefined ? '' : value ? 'yes' : 'no'}
          onChange={(v) => onChange(v === '' ? undefined : v === 'yes')}
          options={[
            { value: '', label: 'Inherit' },
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
        />
      );
    case 'int':
    case 'num':
      return (
        <NumberInput
          value={typeof value === 'number' ? value : undefined}
          onChange={onChange}
          disabled={disabled}
          min={spec.min}
          max={spec.max}
          step={spec.step ?? (spec.type === 'int' ? 1 : 0.1)}
          integer={spec.type === 'int'}
        />
      );
    case 'text':
      return (
        <input
          className={inputCls}
          disabled={disabled}
          placeholder={spec.placeholder ?? 'Inherit'}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        />
      );
    case 'enum':
      return (
        <Select
          size="sm"
          disabled={disabled}
          value={value === undefined ? '' : String(value)}
          onChange={(v) => onChange(v === '' ? undefined : spec.numeric ? Number(v) : v)}
          options={[{ value: '', label: 'Inherit' }, ...spec.options]}
        />
      );
    case 'list':
      return spec.options ? (
        <Select
          multiple
          size="sm"
          disabled={disabled}
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={(v) => onChange(v.length ? v : undefined)}
          options={spec.options}
          placeholder="Inherit"
          searchable
        />
      ) : (
        <ListInput
          value={Array.isArray(value) ? (value as string[]) : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'map':
      return (
        <MapInput value={value} numeric={spec.numeric} onChange={onChange} disabled={disabled} />
      );
    case 'fuse':
      return <FuseInput value={value} onChange={onChange} disabled={disabled} />;
    case 'px': {
      const pair = Array.isArray(value) ? (value as number[]) : undefined;
      return (
        <div className="flex items-center gap-2">
          <NumberInput
            value={pair?.[0]}
            integer
            min={1}
            disabled={disabled}
            placeholder="Width"
            onChange={(w) =>
              onChange(
                w === undefined && pair?.[1] === undefined ? undefined : [w ?? 1, pair?.[1] ?? 1],
              )
            }
          />
          <span className="text-[var(--text-muted)]">×</span>
          <NumberInput
            value={pair?.[1]}
            integer
            min={1}
            disabled={disabled}
            placeholder="Height"
            onChange={(h) =>
              onChange(
                h === undefined && pair?.[0] === undefined ? undefined : [pair?.[0] ?? 1, h ?? 1],
              )
            }
          />
        </div>
      );
    }
  }
}

function NumberInput({
  value,
  onChange,
  disabled,
  min,
  max,
  step,
  integer,
  placeholder = 'Inherit',
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    // A new value from outside (discard, save): show it, unless what is typed
    // already means it ("0." on the way to 0.5).
    const typed = text.trim() === '' ? undefined : Number(text);
    if (typed !== value) setText(value === undefined ? '' : String(value));
  }
  return (
    <input
      type="number"
      className={inputCls}
      disabled={disabled}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value === '') return onChange(undefined);
        let n = Number(e.target.value);
        if (!Number.isFinite(n)) return;
        if (integer) n = Math.round(n);
        if (min !== undefined) n = Math.max(min, n);
        if (max !== undefined) n = Math.min(max, n);
        onChange(n);
      }}
    />
  );
}

function ListInput({
  value,
  onChange,
  disabled,
}: {
  value: string[] | undefined;
  onChange: (v: string[] | undefined) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState((value ?? []).join(', '));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText((value ?? []).join(', '));
  }
  return (
    <input
      className={inputCls}
      disabled={disabled}
      placeholder="Inherit — comma-separated"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const list = parseList(text);
        onChange(list.length ? list : undefined);
      }}
    />
  );
}

function MapInput({
  value,
  numeric,
  onChange,
  disabled,
}: {
  value: unknown;
  numeric: boolean;
  onChange: (v: Record<string, string | number> | undefined) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState(mapText(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(mapText(value));
  }
  return (
    <textarea
      rows={3}
      className={textareaCls}
      disabled={disabled}
      placeholder="Inherit"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const map = parseMap(text, numeric);
        onChange(Object.keys(map).length ? map : undefined);
      }}
    />
  );
}

function FuseInput({
  value,
  onChange,
  disabled,
}: {
  value: unknown;
  onChange: (v: number | null | undefined) => void;
  disabled?: boolean;
}) {
  const mode = value === undefined ? '' : value === null ? 'auto' : 'custom';
  return (
    <div className="flex items-center gap-2">
      <div className="w-44">
        <Select
          size="sm"
          disabled={disabled}
          value={mode}
          onChange={(v) =>
            onChange(
              v === '' ? undefined : v === 'auto' ? null : typeof value === 'number' ? value : 24,
            )
          }
          options={[
            { value: '', label: 'Inherit' },
            { value: 'auto', label: 'Automatic (3 × cadence, at least 12 h)' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
      </div>
      {mode === 'custom' && (
        <NumberInput
          value={typeof value === 'number' ? value : undefined}
          integer
          min={1}
          max={24 * 60}
          disabled={disabled}
          onChange={(n) => onChange(n ?? 24)}
        />
      )}
    </div>
  );
}

// ── Field publish policy ─────────────────────────────────────────────────

const FIELD_ROWS: Array<{ key: keyof FieldPolicy; label: string }> = [
  { key: 'salary', label: 'Salary' },
  { key: 'logo', label: 'Logo' },
  { key: 'skills', label: 'Skills' },
  { key: 'experience', label: 'Experience' },
  { key: 'education', label: 'Education' },
  { key: 'requirements', label: 'Requirements' },
  { key: 'benefits', label: 'Benefits' },
];

/**
 * What goes into the public job (free-routes §3.14): the full description or
 * a snippet with the link, and which fields show. Set per route and source,
 * overridable per record, always within the licence.
 */
export function FieldPolicyEditor({
  value,
  effective,
  onSave,
  disabled,
  saving,
  saveLabel = 'Save field policy',
}: {
  value: FieldPolicyPatch | null | undefined;
  effective?: FieldPolicy | null;
  onSave: (fields: FieldPolicyPatch) => void | Promise<unknown>;
  disabled?: boolean;
  saving?: boolean;
  saveLabel?: string;
}) {
  const initial = useMemo(() => value ?? {}, [value]);
  const [draft, setDraft] = useState<FieldPolicyPatch>(initial);
  const [base, setBase] = useState(initial);
  if (base !== initial) {
    setBase(initial);
    setDraft(initial);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const setKey = <K extends keyof FieldPolicy>(k: K, v: FieldPolicy[K] | undefined) =>
    setDraft((d) => {
      const next = { ...d };
      if (v === undefined) delete next[k];
      else next[k] = v;
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <div
          className={cn(
            'rounded-lg border p-3',
            draft.description !== undefined
              ? 'border-primary/40 bg-primary/5'
              : 'border-[var(--border)]',
          )}
        >
          <div className="mb-1.5 flex justify-between gap-2 text-sm font-medium">
            Description
            {effective && (
              <span className="text-xs font-normal text-[var(--text-muted)]">
                Now: {effective.description === 'FULL' ? 'Full' : 'Snippet'}
              </span>
            )}
          </div>
          <Select
            size="sm"
            disabled={disabled}
            value={draft.description ?? ''}
            onChange={(v) =>
              setKey('description', v === '' ? undefined : (v as FieldPolicy['description']))
            }
            options={[
              { value: '', label: 'Inherit' },
              { value: 'FULL', label: 'Full text' },
              { value: 'SNIPPET', label: 'Snippet and link' },
            ]}
          />
        </div>
        {FIELD_ROWS.map((r) => (
          <div
            key={r.key}
            className={cn(
              'rounded-lg border p-3',
              draft[r.key] !== undefined
                ? 'border-primary/40 bg-primary/5'
                : 'border-[var(--border)]',
            )}
          >
            <div className="mb-1.5 flex justify-between gap-2 text-sm font-medium">
              {r.label}
              {effective && (
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  Now: {effective[r.key] ? 'Shown' : 'Hidden'}
                </span>
              )}
            </div>
            <Select
              size="sm"
              disabled={disabled}
              value={draft[r.key] === undefined ? '' : draft[r.key] ? 'yes' : 'no'}
              onChange={(v) => setKey(r.key, v === '' ? undefined : v === 'yes')}
              options={[
                { value: '', label: 'Inherit' },
                { value: 'yes', label: 'Show' },
                { value: 'no', label: 'Hide' },
              ]}
            />
          </div>
        ))}
      </div>
      {!disabled && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Undo2 className="h-4 w-4" />}
            disabled={!dirty || saving}
            onClick={() => setDraft(initial)}
          >
            Discard
          </Button>
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={!dirty}
            isLoading={saving}
            onClick={() => onSave(draft)}
          >
            {saveLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
