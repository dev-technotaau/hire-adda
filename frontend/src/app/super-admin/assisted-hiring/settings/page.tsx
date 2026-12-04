'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import Button from '@/components/ui/Button';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import {
  ErrorBox,
  Field,
  Loading,
  Notice,
  Section,
  XjPage,
  errMsg,
  inputCls,
} from '@/components/super-admin/external-jobs/ui';
import { assistedHiringService, type AssistedSettings } from '@/services/assisted-hiring.service';
import { SA_ASSISTED_KEY } from '@/hooks/use-assisted-hiring';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import {
  DEFAULT_PROFILE_RULE,
  LEVELS,
  LEVEL_LABEL,
  suggestedProfiles,
  type AssistedHiringLevel,
  type ProfileRule,
} from '@/constants/assisted-hiring-roles';

/**
 * Assisted Hiring settings (SystemConfig "assisted_hiring.settings"): the
 * service levels the queue is measured against, what the 15-minute sweep does
 * on its own, how many candidates a role gets by its level (30 Nov 2026), how
 * profiles are delivered, and how far validity stretches. Changes apply
 * within 30 seconds; the quote form shows the new numbers on its next load.
 */

const SETTINGS_KEY = [...SA_ASSISTED_KEY, 'settings'] as const;

export default function AssistedHiringSettingsPage() {
  const { can } = usePermissions();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => assistedHiringService.superAdmin.settings(),
  });
  return (
    <XjPage
      title="Assisted Hiring settings"
      description="Service levels, reminders and automatic closing, delivery, and extensions. Changes apply within 30 seconds."
      permission={PERM.ASSISTED_HIRING_VIEW}
      back={{ href: ROUTES.SUPER_ADMIN.ASSISTED_HIRING, label: 'Assisted Hiring' }}
    >
      {isLoading && <Loading />}
      {error && <ErrorBox error={error} onRetry={() => refetch()} />}
      {data && (
        <SettingsForm
          key={JSON.stringify(data)}
          initial={data}
          canEdit={can(PERM.ASSISTED_HIRING_SETTINGS)}
        />
      )}
    </XjPage>
  );
}

/** A whole number in [min, max], or null. */
const intIn = (v: string, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

function NumberField({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  unit,
  disabled,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  unit: string;
  disabled: boolean;
}) {
  const bad = intIn(value, min, max) === null;
  return (
    <Field label={label} hint={bad ? `A whole number from ${min} to ${max}.` : hint}>
      <div className="flex items-center gap-2">
        <input
          // Merged, not appended: inputCls's own w-full and border colour
          // would otherwise beat the width and the red edge
          className={cn(inputCls, 'w-28', bad && 'border-red-400')}
          type="number"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="text-sm text-[var(--text-secondary)]">{unit}</span>
      </div>
    </Field>
  );
}

type LevelDraft = { perVacancy: string; min: string };
type ByLevel<T> = Record<AssistedHiringLevel, T>;

/** The same for each level */
const byLevel = <T,>(of: (level: AssistedHiringLevel) => T) =>
  Object.fromEntries(LEVELS.map((level) => [level, of(level)])) as ByLevel<T>;

/** One of a level's two numbers: labelled on a phone, under its column's heading otherwise */
function LevelNumber({
  label,
  row,
  value,
  onChange,
  max,
  disabled,
}: {
  label: string;
  /** The level it is for */
  row: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  disabled: boolean;
}) {
  const bad = intIn(value, 1, max) === null;
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-[var(--text-secondary)] sm:sr-only">
        {label}
        <span className="sr-only">, {row}</span>
      </span>
      <input
        className={cn(inputCls, bad && 'border-red-400')}
        type="number"
        min={1}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {bad && <span className="mt-1 block text-xs text-red-600">A whole number, 1 to {max}</span>}
    </label>
  );
}

function SettingsForm({ initial, canEdit }: { initial: AssistedSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const [levels, setLevels] = useState<ByLevel<LevelDraft>>(() =>
    byLevel((level) => {
      const own = (initial.delivery.byLevel ?? DEFAULT_PROFILE_RULE.byLevel)[level];
      return { perVacancy: String(own.perVacancy), min: String(own.min) };
    }),
  );
  const [f, setF] = useState({
    claimWithinHours: String(initial.sla.claimWithinHours),
    callWithinHours: String(initial.sla.callWithinHours),
    dueSoonHours: String(initial.sla.dueSoonHours),
    automationEnabled: initial.automation.enabled,
    callReminderHours: String(initial.automation.callReminderHours),
    briefNudgeHours: String(initial.automation.briefNudgeHours),
    autoCompleteAfterDays: String(initial.automation.autoCompleteAfterDays),
    maxProfiles: String(initial.delivery.maxProfiles),
    // Candidates for a role with no level, and the most for any (27 Nov 2026)
    profilesPerVacancy: String(initial.delivery.profilesPerVacancy ?? 3),
    minProfilesPerRole: String(initial.delivery.minProfilesPerRole ?? 5),
    maxProfilesPerRole: String(initial.delivery.maxProfilesPerRole ?? 60),
    watermarkCvs: initial.delivery.watermarkCvs,
    allowMoreRequest: initial.delivery.allowMoreRequest,
    maxDays: String(initial.extension.maxDays),
    validityDays: String(initial.defaults?.validityDays ?? 5),
  });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) =>
    setF((prev) => ({ ...prev, [k]: v }));

  const save = async () => {
    const next = {
      sla: {
        claimWithinHours: intIn(f.claimWithinHours, 1, 72),
        callWithinHours: intIn(f.callWithinHours, 1, 120),
        dueSoonHours: intIn(f.dueSoonHours, 1, 96),
      },
      automation: {
        enabled: f.automationEnabled,
        callReminderHours: intIn(f.callReminderHours, 1, 48),
        briefNudgeHours: intIn(f.briefNudgeHours, 1, 168),
        autoCompleteAfterDays: intIn(f.autoCompleteAfterDays, 0, 30),
      },
      delivery: {
        maxProfiles: intIn(f.maxProfiles, 1, 20),
        byLevel: byLevel((level) => ({
          perVacancy: intIn(levels[level].perVacancy, 1, 10),
          min: intIn(levels[level].min, 1, 20),
        })),
        profilesPerVacancy: intIn(f.profilesPerVacancy, 1, 10),
        minProfilesPerRole: intIn(f.minProfilesPerRole, 1, 20),
        maxProfilesPerRole: intIn(f.maxProfilesPerRole, 1, 200),
        watermarkCvs: f.watermarkCvs,
        allowMoreRequest: f.allowMoreRequest,
      },
      extension: { maxDays: intIn(f.maxDays, 1, 60) },
      defaults: { validityDays: intIn(f.validityDays, 1, 60) },
    };
    const numbers = [
      ...Object.values(next.sla),
      next.automation.callReminderHours,
      next.automation.briefNudgeHours,
      next.automation.autoCompleteAfterDays,
      next.delivery.maxProfiles,
      ...Object.values(next.delivery.byLevel).flatMap((own) => [own.perVacancy, own.min]),
      next.delivery.profilesPerVacancy,
      next.delivery.minProfilesPerRole,
      next.delivery.maxProfilesPerRole,
      next.extension.maxDays,
      next.defaults.validityDays,
    ];
    if (numbers.some((n) => n === null)) return showToast.error('Fix the highlighted numbers');
    const most = next.delivery.maxProfilesPerRole ?? 0;
    const least = [
      ...Object.values(next.delivery.byLevel).map((own) => own.min),
      next.delivery.minProfilesPerRole,
    ];
    if (least.some((n) => (n ?? 0) > most)) {
      return showToast.error('"At least" must not be more than the most for any role');
    }
    setSaving(true);
    try {
      const saved = await assistedHiringService.superAdmin.saveSettings(next as AssistedSettings);
      qc.setQueryData(SETTINGS_KEY, saved);
      void qc.invalidateQueries({ queryKey: [...SA_ASSISTED_KEY, 'stats'] });
      showToast.success('Settings saved');
    } catch (e) {
      showToast.error(errMsg(e, 'Settings were not saved'));
    } finally {
      setSaving(false);
    }
  };

  const disabled = !canEdit;

  // Each level's pair (and the one for a role without a level), with what it
  // gives as typed; nothing while a number is out of range
  const mostPerRole = intIn(f.maxProfilesPerRole, 1, 200);
  const candidateRows = [
    ...LEVELS.map((level) => ({
      key: level as string,
      label: LEVEL_LABEL[level],
      ...levels[level],
      change: (patch: Partial<LevelDraft>) =>
        setLevels((prev) => ({ ...prev, [level]: { ...prev[level], ...patch } })),
    })),
    {
      key: 'none',
      label: 'No level set',
      perVacancy: f.profilesPerVacancy,
      min: f.minProfilesPerRole,
      change: (patch: Partial<LevelDraft>) => {
        if (patch.perVacancy !== undefined) set('profilesPerVacancy', patch.perVacancy);
        if (patch.min !== undefined) set('minProfilesPerRole', patch.min);
      },
    },
  ].map((row) => {
    const perVacancy = intIn(row.perVacancy, 1, 10);
    const min = intIn(row.min, 1, 20);
    const rule: ProfileRule | null =
      perVacancy && min && mostPerRole ? { perVacancy, min, max: mostPerRole } : null;
    return {
      ...row,
      gives: rule
        ? [1, 2, 5]
            .map(
              (vacancies) =>
                `${vacancies === 1 ? '1 vacancy' : vacancies}: ${suggestedProfiles({ vacancies }, rule)}`,
            )
            .join(' · ')
        : '',
    };
  });

  return (
    <div className="space-y-5">
      {!canEdit && (
        <Notice>You can see these settings; changing them needs the settings permission.</Notice>
      )}

      <Section
        title="Service levels"
        description="What the queue measures each request against, and when the team is alerted."
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField
            label="Take a request within"
            hint="A paid request with nobody on it after this is flagged and alerted."
            value={f.claimWithinHours}
            onChange={(v) => set('claimWithinHours', v)}
            min={1}
            max={72}
            unit="hours"
            disabled={disabled}
          />
          <NumberField
            label="Book the call within"
            hint="Counted from the purchase."
            value={f.callWithinHours}
            onChange={(v) => set('callWithinHours', v)}
            min={1}
            max={120}
            unit="hours"
            disabled={disabled}
          />
          <NumberField
            label="Warn before the validity ends"
            hint="For requests with nothing delivered yet."
            value={f.dueSoonHours}
            onChange={(v) => set('dueSoonHours', v)}
            min={1}
            max={96}
            unit="hours"
            disabled={disabled}
          />
        </div>
      </Section>

      <Section
        title="Reminders and closing"
        description="What the sweep does on its own, every 15 minutes. Requests past their validity are never cancelled automatically; they are flagged overdue."
      >
        <Switch
          label="Run the sweep"
          description="Alerts to the team, reminders to companies, and closing delivered requests."
          checked={f.automationEnabled}
          disabled={disabled}
          onChange={(e) => set('automationEnabled', e.target.checked)}
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <NumberField
            label="Call reminder"
            hint="Email and WhatsApp to the company, a note to the specialist."
            value={f.callReminderHours}
            onChange={(v) => set('callReminderHours', v)}
            min={1}
            max={48}
            unit="hours before"
            disabled={disabled || !f.automationEnabled}
          />
          <NumberField
            label="Brief reminder"
            hint="Once, if the company hasn't filled in the brief."
            value={f.briefNudgeHours}
            onChange={(v) => set('briefNudgeHours', v)}
            min={1}
            max={168}
            unit="hours after opening"
            disabled={disabled || !f.automationEnabled}
          />
          <NumberField
            label="Close delivered requests"
            hint="At the later of the validity end and this long after the last delivery (0: at the validity end)."
            value={f.autoCompleteAfterDays}
            onChange={(v) => set('autoCompleteAfterDays', v)}
            min={0}
            max={30}
            unit="days after delivery"
            disabled={disabled || !f.automationEnabled}
          />
        </div>
      </Section>

      <Section
        title="Candidates per role"
        description="How many an offer suggests for a role, by its level: so many per vacancy, and never fewer than the least. The quote form shows employers the same number. Staff can change it on an offer, up to the most for any role. A role then holds up to twice what it promised, for the company's one ask for more. Offers already sent and requests already open keep their numbers."
      >
        <div className="space-y-4 sm:space-y-2">
          <div
            aria-hidden="true"
            className="hidden gap-3 text-xs font-medium text-[var(--text-secondary)] sm:grid sm:grid-cols-[1fr_7rem_7rem_1.4fr]"
          >
            <span>Level</span>
            <span>Per vacancy</span>
            <span>At least</span>
            <span>Candidates it gives</span>
          </div>
          {candidateRows.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-[1fr_7rem_7rem_1.4fr] sm:items-center"
            >
              <p className="col-span-2 text-sm font-medium text-[var(--text)] sm:col-span-1">
                {row.label}
              </p>
              <LevelNumber
                label="Per vacancy"
                row={row.label}
                value={row.perVacancy}
                onChange={(perVacancy) => row.change({ perVacancy })}
                max={10}
                disabled={disabled}
              />
              <LevelNumber
                label="At least"
                row={row.label}
                value={row.min}
                onChange={(min) => row.change({ min })}
                max={20}
                disabled={disabled}
              />
              <p className="col-span-2 text-xs text-[var(--text-muted)] sm:col-span-1">
                {row.gives}
              </p>
            </div>
          ))}
          <p className="text-xs text-[var(--text-muted)]">
            A role without a level takes the one its CTC band suggests. &quot;No level set&quot; is
            for a role with neither.
          </p>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <NumberField
            label="At most"
            hint="For any role, at any level, on any offer."
            value={f.maxProfilesPerRole}
            onChange={(v) => set('maxProfilesPerRole', v)}
            min={1}
            max={200}
            unit="candidates"
            disabled={disabled}
          />
          <NumberField
            label="Service runs"
            hint="An offer's suggestion, and a request the team opens."
            value={f.validityDays}
            onChange={(v) => set('validityDays', v)}
            min={1}
            max={60}
            unit="days"
            disabled={disabled}
          />
        </div>
      </Section>

      <Section title="Delivery" description="How profiles reach the company.">
        <NumberField
          label="Most profiles on a request from before roles"
          hint="Requests bought on the old fixed plan: delivered and not; adding more is refused."
          value={f.maxProfiles}
          onChange={(v) => set('maxProfiles', v)}
          min={1}
          max={20}
          unit="profiles"
          disabled={disabled}
        />
        <div className="mt-4 space-y-4">
          <Switch
            label="Stamp delivered CVs"
            description="The company downloads each CV marked by Hire Adda with its own name in the footer (Word files are converted to PDF)."
            checked={f.watermarkCvs}
            disabled={disabled}
            onChange={(e) => set('watermarkCvs', e.target.checked)}
          />
          <Switch
            label="Let companies ask for more"
            description="Once per role, once its promised candidates are delivered, while the request is valid and the role below its cap."
            checked={f.allowMoreRequest}
            disabled={disabled}
            onChange={(e) => set('allowMoreRequest', e.target.checked)}
          />
        </div>
      </Section>

      <Section
        title="Extensions"
        description="How far one extension can push a request's validity."
      >
        <NumberField
          label="Longest extension"
          hint="Each extension needs a reason, which the company sees."
          value={f.maxDays}
          onChange={(v) => set('maxDays', v)}
          min={1}
          max={60}
          unit="days"
          disabled={disabled}
        />
      </Section>

      {canEdit && (
        <div className="flex justify-end">
          <Button leftIcon={<Save className="h-4 w-4" />} onClick={save} isLoading={saving}>
            Save settings
          </Button>
        </div>
      )}
    </div>
  );
}
