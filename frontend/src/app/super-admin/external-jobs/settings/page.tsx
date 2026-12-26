'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Save, ShieldCheck, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { promptDialog } from '@/components/ui/dialog-service';
import { FUNCTIONAL_AREA_LABELS } from '@/constants/enums';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  ChangeKind,
  GlobalSettings,
  NotifyPrefs,
  PublishMode,
  SettingsPatch,
} from '@/types/external-jobs';
import {
  ErrorBox,
  Field,
  KV,
  Loading,
  Notice,
  Section,
  XJ,
  XjPage,
  fmtDateTime,
  fmtNum,
  inputCls,
  textareaCls,
  useAct,
  useCan,
} from '@/components/super-admin/external-jobs/ui';
import {
  CHANGE_KIND_LABEL,
  PUBLISH_MODE_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import TimePicker from '@/components/ui/TimePicker';

/** Global caps, ranking, search engines, quiet hours, defaults, the counsel gate and notification choices (master §9.1). */
export default function SettingsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [XJ, 'settings'],
    queryFn: () => xjService.settings(),
  });
  const { can, isSuperAdmin } = useCan();
  const canEdit = isSuperAdmin && can(PERM.EXTERNAL_JOBS_SETTINGS_EDIT);
  return (
    <XjPage
      title="Settings"
      description="Settings for the whole engine. Lowering a cap or the go-live share takes the excess off the site at once; those records return when there is room again."
      permission={PERM.EXTERNAL_JOBS_SETTINGS_VIEW}
    >
      {isLoading && <Loading />}
      {error && <ErrorBox error={error} onRetry={() => refetch()} />}
      {data && (
        <>
          <CounselSection s={data.settings} canEdit={canEdit} />
          <GlobalForm s={data.settings} live={data.live} canEdit={canEdit} />
          <NotifySection prefs={data.notify} />
        </>
      )}
    </XjPage>
  );
}

function CounselSection({ s, canEdit }: { s: GlobalSettings; canEdit: boolean }) {
  const { act, busy } = useAct();
  async function set(cleared: boolean) {
    const ref = await promptDialog({
      title: cleared ? 'Record counsel’s opinion' : 'Close the counsel gate',
      message: cleared
        ? 'Record where counsel’s written opinion on description copyright and the public ATS API terms is filed. Publishing starts once the engine runs.'
        : 'No external job is published until it is opened again. Live jobs stay.',
      label: 'Reference',
      defaultValue: s.counselRef ?? '',
      required: true,
      confirmLabel: cleared ? 'Record' : 'Close the gate',
    });
    if (ref === null) return;
    await act('counsel', () => xjService.setCounsel(cleared, ref.trim()), {
      success: cleared ? 'Counsel gate open' : 'Counsel gate closed',
    });
  }
  return (
    <Section
      title="Counsel gate (D13)"
      description="No external job is published until counsel's written opinion is recorded here."
      actions={
        canEdit ? (
          s.counselCleared ? (
            <Button
              size="sm"
              variant="outline"
              isLoading={busy === 'counsel'}
              onClick={() => set(false)}
            >
              Close the gate
            </Button>
          ) : (
            <Button
              size="sm"
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              isLoading={busy === 'counsel'}
              onClick={() => set(true)}
            >
              Record counsel&apos;s opinion
            </Button>
          )
        ) : null
      }
    >
      <KV
        cols={4}
        items={[
          [
            'Status',
            s.counselCleared ? 'Open: publishing allowed' : 'Closed: nothing is published',
          ],
          ['Reference', s.counselRef ?? '—'],
          ['Recorded', fmtDateTime(s.counselClearedAt)],
          ['Engine', `${s.state.toLowerCase()} since ${fmtDateTime(s.stateChangedAt)}`],
        ]}
      />
    </Section>
  );
}

/** The crawler's daily limits as agreed on 23 and 24 Nov 2026 (PLAN.md §6) */
const AGREED = {
  newWebsitesPerDay: 300,
  missingPagesPerDay: 3_000,
  noticesPerDay: 20,
  discoveryWebsitesPerDay: 300,
  discoveryNameProbesPerDay: 100,
} as const;

/** Each one's field: what it is, what it does, and the most the API takes */
const CRAWL_LIMITS: Array<{
  key: keyof typeof AGREED;
  label: string;
  hint: string;
  max: number;
}> = [
  {
    key: 'newWebsitesPerDay',
    label: 'New websites a day, at most',
    hint: 'Websites never contacted before, whatever asks: discovery, a new board, a logo or a person. Website checks may use three quarters of it.',
    max: 1_000,
  },
  {
    key: 'missingPagesPerDay',
    label: 'Missing pages a day, at most',
    hint: 'Pages that answer "not found" to discovery. At the limit it goes on the next day; boards are read as usual. An alert comes at 1,500.',
    max: 10_000,
  },
  {
    key: 'noticesPerDay',
    label: 'Employer notices a day, at most',
    hint: 'Emails telling an employer it is listed, the oldest first. The rest go another day.',
    max: 200,
  },
  {
    key: 'discoveryWebsitesPerDay',
    label: 'Website checks a day',
    hint: "Discovery reads employers' websites for ATS links and careers sites, spread evenly over the day: 300 is one about every five minutes. 0 stops it.",
    max: 1_000,
  },
  {
    key: 'discoveryNameProbesPerDay',
    label: 'Name probes a day for each ATS',
    hint: "Discovery tries employers' names on Lever, Ashby, Greenhouse, Personio, Breezy and Workable, India's employers first, spread evenly. 0 stops it.",
    max: 1_000,
  },
];

type Draft = Omit<
  GlobalSettings,
  | 'state'
  | 'stateChangedAt'
  | 'stateChangedBy'
  | 'stateReason'
  | 'counselCleared'
  | 'counselRef'
  | 'counselClearedAt'
  | 'counselClearedBy'
  | 'hideAll'
>;

function draftOf(s: GlobalSettings): Draft {
  return {
    publicApiFullText: s.publicApiFullText,
    globalMaxActive: s.globalMaxActive,
    publishSharePct: s.publishSharePct,
    ranking: { ...s.ranking },
    guestExternalApplyRequiresLogin: s.guestExternalApplyRequiresLogin,
    cityCaps: { ...s.cityCaps },
    categoryCaps: { ...s.categoryCaps },
    seo: { ...s.seo },
    livenessBudgetPerDay: s.livenessBudgetPerDay,
    // An older backend has no such settings: the defaults
    newWebsitesPerDay: s.newWebsitesPerDay ?? AGREED.newWebsitesPerDay,
    missingPagesPerDay: s.missingPagesPerDay ?? AGREED.missingPagesPerDay,
    noticesPerDay: s.noticesPerDay ?? AGREED.noticesPerDay,
    discoveryWebsitesPerDay: s.discoveryWebsitesPerDay,
    discoveryNameProbesPerDay: s.discoveryNameProbesPerDay ?? 0,
    quietHours: { ...s.quietHours },
    unclaimedReviews: s.unclaimedReviews,
    dailyDigestHourIst: s.dailyDigestHourIst,
    newRouteDefaults: { ...s.newRouteDefaults },
    newSourceDefaults: { ...s.newSourceDefaults },
  };
}

const mapText = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
function parseMap(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([^=:]+?)\s*[=:]\s*(\d+)\s*$/);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

function GlobalForm({ s, live, canEdit }: { s: GlobalSettings; live: number; canEdit: boolean }) {
  const { act, busy } = useAct();
  const initial = useMemo(() => draftOf(s), [s]);
  const [d, setD] = useState<Draft>(initial);
  const [cityText, setCityText] = useState(mapText(s.cityCaps));
  const [catText, setCatText] = useState(mapText(s.categoryCaps));
  // Saved settings come back as a new object: start the form from them.
  const [base, setBase] = useState(s);
  if (base !== s) {
    setBase(s);
    setD(initial);
    setCityText(mapText(s.cityCaps));
    setCatText(mapText(s.categoryCaps));
  }

  const current: Draft = { ...d, cityCaps: parseMap(cityText), categoryCaps: parseMap(catText) };
  const patch: SettingsPatch = {};
  for (const key of Object.keys(current) as Array<keyof Draft>) {
    if (JSON.stringify(current[key]) !== JSON.stringify(initial[key]))
      (patch as Record<string, unknown>)[key] = current[key];
  }
  const dirty = Object.keys(patch).length > 0;
  const lowersCap =
    current.globalMaxActive < initial.globalMaxActive && current.globalMaxActive < live;
  const lowersShare = current.publishSharePct < initial.publishSharePct;
  // A new or lower city or category cap takes the live jobs over it off the site.
  const lowersMapCap = (before: Record<string, number>, after: Record<string, number>) =>
    Object.entries(after).some(([k, cap]) => before[k] === undefined || cap < before[k]);
  const lowersAreaCap =
    lowersMapCap(initial.cityCaps, current.cityCaps) ||
    lowersMapCap(initial.categoryCaps, current.categoryCaps);

  async function save() {
    await act('save', () => xjService.updateSettings(patch), {
      confirm:
        lowersCap || lowersShare || lowersAreaCap
          ? {
              title: 'Take jobs off the site?',
              message: lowersCap
                ? `${fmtNum(live - current.globalMaxActive)} live job(s) over the new cap go back to the warehouse (the weakest first), and return when there is room.`
                : lowersShare
                  ? 'Jobs outside the new go-live share go back to the warehouse at once.'
                  : 'Live jobs over a new or lower city or category cap go back to the warehouse (the weakest first), and return when there is room.',
              confirmLabel: 'Save',
              variant: 'warning',
            }
          : undefined,
      success: (r) => {
        const off = r.trimmed.global + r.trimmed.rollout + r.trimmed.city + r.trimmed.category;
        return off ? `Saved; ${fmtNum(off)} job(s) went back to the warehouse` : 'Saved';
      },
    });
  }

  const num = (v: string, fallback: number) =>
    v.trim() === '' || !Number.isFinite(Number(v)) ? fallback : Number(v);
  const overAgreed = CRAWL_LIMITS.filter(({ key }) => d[key] > AGREED[key]);
  const disabled = !canEdit;

  return (
    <>
      {!canEdit && (
        <Notice tone="info">
          Only a super-admin with the settings permission changes these. Your own notification
          choices are below.
        </Notice>
      )}
      <Section title="Publishing and caps">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Go-live share (%)"
            hint="The share of eligible records published automatically, by a stable hash. Raise 10 → 100 at launch."
          >
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              disabled={disabled}
              value={d.publishSharePct}
              onChange={(e) =>
                setD({
                  ...d,
                  publishSharePct: Math.max(
                    0,
                    Math.min(100, num(e.target.value, d.publishSharePct)),
                  ),
                })
              }
            />
          </Field>
          <Field label="Live external jobs, at most" hint={`${fmtNum(live)} live now.`}>
            <input
              type="number"
              min={0}
              className={inputCls}
              disabled={disabled}
              value={d.globalMaxActive}
              onChange={(e) =>
                setD({
                  ...d,
                  globalMaxActive: Math.max(0, Math.round(num(e.target.value, d.globalMaxActive))),
                })
              }
            />
          </Field>
          <Field
            label="Public careers APIs show full text"
            hint="Counsel's opinion; otherwise a snippet and the link."
          >
            <BoolSelect
              value={d.publicApiFullText}
              disabled={disabled}
              onChange={(v) => setD({ ...d, publicApiFullText: v })}
            />
          </Field>
          <Field label="Guests must sign in to apply on external jobs">
            <BoolSelect
              value={d.guestExternalApplyRequiresLogin}
              disabled={disabled}
              onChange={(v) => setD({ ...d, guestExternalApplyRequiresLogin: v })}
            />
          </Field>
          <Field
            label="Live jobs per city"
            hint="One per line: Bengaluru = 2000"
            className="md:col-span-2"
          >
            <textarea
              rows={4}
              className={`${textareaCls} font-mono text-xs`}
              disabled={disabled}
              value={cityText}
              onChange={(e) => setCityText(e.target.value)}
            />
          </Field>
          <Field
            label="Live jobs per category"
            hint={`One per line, e.g. IT_SOFTWARE = 5000 (${Object.keys(FUNCTIONAL_AREA_LABELS).slice(0, 4).join(', ')}…)`}
            className="md:col-span-2"
          >
            <textarea
              rows={4}
              className={`${textareaCls} font-mono text-xs`}
              disabled={disabled}
              value={catText}
              onChange={(e) => setCatText(e.target.value)}
            />
          </Field>
        </div>
      </Section>

      <Section title="Ranking" description="How external jobs rank against native ones in search.">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Field label="Native boost" hint="Added to native jobs' score.">
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              disabled={disabled}
              value={d.ranking.nativeBoost}
              onChange={(e) =>
                setD({
                  ...d,
                  ranking: {
                    ...d.ranking,
                    nativeBoost: num(e.target.value, d.ranking.nativeBoost),
                  },
                })
              }
            />
          </Field>
          <Field
            label="Default external weight (0.1–1)"
            hint="Public careers APIs and careers sites, unless a route or source sets its own. Saving re-ranks their live jobs."
          >
            <input
              type="number"
              min={0.1}
              max={1}
              step={0.05}
              className={inputCls}
              disabled={disabled}
              value={d.ranking.defaultExternalWeight}
              onChange={(e) =>
                setD({
                  ...d,
                  ranking: {
                    ...d.ranking,
                    defaultExternalWeight: num(e.target.value, d.ranking.defaultExternalWeight),
                  },
                })
              }
            />
          </Field>
          <Field label="External share of the first page, at most (%)" hint="Empty: no cap.">
            <input
              type="number"
              min={0}
              max={100}
              className={inputCls}
              disabled={disabled}
              value={d.ranking.maxExternalShareTop10 ?? ''}
              onChange={(e) =>
                setD({
                  ...d,
                  ranking: {
                    ...d.ranking,
                    maxExternalShareTop10: e.target.value === '' ? null : num(e.target.value, 0),
                  },
                })
              }
            />
          </Field>
          <Field label="Homepage">
            <Select
              disabled={disabled}
              value={d.ranking.homepageMode}
              onChange={(v) =>
                setD({
                  ...d,
                  ranking: {
                    ...d.ranking,
                    homepageMode: v as GlobalSettings['ranking']['homepageMode'],
                  },
                })
              }
              options={[
                { value: 'native_only', label: 'Native jobs only' },
                { value: 'native_first', label: 'Native first, then external' },
                { value: 'mixed', label: 'Mixed by score' },
              ]}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="Search engines"
        description="Employers are listed until they opt out: an external job that passes the quality gate is indexed when it is published, like an employer's own, within these daily quotas. Jobs over the quota wait for the next day's promotion. Unclaimed company pages are indexed like any company page."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Field
            label="Index external jobs"
            hint="Off: new external jobs are published without being indexed, and none are promoted."
          >
            <BoolSelect
              value={d.seo.rampEnabled}
              disabled={disabled}
              onChange={(v) => setD({ ...d, seo: { ...d.seo, rampEnabled: v } })}
              on="On"
              off="Off"
            />
          </Field>
          <Field
            label="New indexable jobs a day, at most"
            hint="Across every source; each source has its own quota too (Sources → policy → SEO)."
          >
            <input
              type="number"
              min={0}
              className={inputCls}
              disabled={disabled}
              value={d.seo.maxNewIndexablePerDayGlobal}
              onChange={(e) =>
                setD({
                  ...d,
                  seo: {
                    ...d.seo,
                    maxNewIndexablePerDayGlobal: Math.round(
                      num(e.target.value, d.seo.maxNewIndexablePerDayGlobal),
                    ),
                  },
                })
              }
            />
          </Field>
          <Field
            label="Search Console is healthy"
            hint="Set to No after a manual action: no new external job is indexed until it is Yes again."
          >
            <BoolSelect
              value={d.seo.searchConsoleHealthy}
              disabled={disabled}
              onChange={(v) => setD({ ...d, seo: { ...d.seo, searchConsoleHealthy: v } })}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="Crawler limits"
        description="Counted by the day (IST). They keep the crawler at a level no site complained about: on 19 Nov 2026 about 10,000 new websites and 129,830 missing pages in a day got the server suspended. An alert comes at 80% of any but the notices."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {CRAWL_LIMITS.map(({ key, label, hint, max }) => (
            <Field key={key} label={label} hint={hint}>
              <input
                type="number"
                min={0}
                max={max}
                className={inputCls}
                disabled={disabled}
                value={d[key]}
                onChange={(e) =>
                  setD({
                    ...d,
                    [key]: Math.max(0, Math.min(max, Math.round(num(e.target.value, d[key])))),
                  })
                }
              />
            </Field>
          ))}
          <Field
            label="Link checks a day, at most"
            hint="Whether listed jobs are still open, on their own pages."
          >
            <input
              type="number"
              min={0}
              className={inputCls}
              disabled={disabled}
              value={d.livenessBudgetPerDay}
              onChange={(e) =>
                setD({
                  ...d,
                  livenessBudgetPerDay: Math.round(num(e.target.value, d.livenessBudgetPerDay)),
                })
              }
            />
          </Field>
        </div>
        {overAgreed.length > 0 && (
          <div className="mt-4">
            <Notice tone="warning">
              Above what was agreed on 23 and 24 Nov 2026:{' '}
              {overAgreed
                .map(({ key, label }) => `${label.toLowerCase()} (${fmtNum(AGREED[key])})`)
                .join('; ')}
              . Raise a limit a step at a time, and watch the refusals and missing pages for a day
              before the next.
            </Notice>
          </div>
        )}
      </Section>

      <Section title="Operations">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Quiet hours"
            hint="No scheduled run starts in them (IST); manual runs still do."
          >
            <BoolSelect
              value={d.quietHours.enabled}
              disabled={disabled}
              onChange={(v) => setD({ ...d, quietHours: { ...d.quietHours, enabled: v } })}
              on="On"
              off="Off"
            />
          </Field>
          <Field label="Quiet from (IST)">
            <TimePicker
              value={d.quietHours.start}
              onChange={(v) => setD({ ...d, quietHours: { ...d.quietHours, start: v } })}
              disabled={disabled || !d.quietHours.enabled}
              ariaLabel="Quiet from (IST)"
              minuteStep={1}
              inputSize="sm"
              className="h-9"
            />
          </Field>
          <Field label="Quiet until (IST)">
            <TimePicker
              value={d.quietHours.end}
              onChange={(v) => setD({ ...d, quietHours: { ...d.quietHours, end: v } })}
              disabled={disabled || !d.quietHours.enabled}
              ariaLabel="Quiet until (IST)"
              minuteStep={1}
              inputSize="sm"
              className="h-9"
            />
          </Field>
          <Field label="Reviews on unclaimed company pages">
            <Select
              disabled={disabled}
              value={d.unclaimedReviews}
              onChange={(v) =>
                setD({ ...d, unclaimedReviews: v as GlobalSettings['unclaimedReviews'] })
              }
              options={[
                { value: 'on', label: 'On, like any company page' },
                { value: 'premoderated', label: 'Taken, shown after moderation' },
                { value: 'off', label: 'Off (none shown or taken)' },
              ]}
            />
          </Field>
          <Field label="Daily change digest at (IST hour)">
            <Select
              disabled={disabled}
              value={String(d.dailyDigestHourIst)}
              onChange={(v) => setD({ ...d, dailyDigestHourIst: Number(v) })}
              options={Array.from({ length: 24 }, (_, h) => ({
                value: String(h),
                label: `${String(h).padStart(2, '0')}:00`,
              }))}
            />
          </Field>
          <Field label="New routes start in">
            <Select
              disabled={disabled}
              value={d.newRouteDefaults.publishMode}
              onChange={(v) => setD({ ...d, newRouteDefaults: { publishMode: v as PublishMode } })}
              options={optionsOf(PUBLISH_MODE_LABEL)}
            />
          </Field>
          <Field label="New sources start in">
            <Select
              disabled={disabled}
              value={d.newSourceDefaults.publishMode ?? ''}
              onChange={(v) =>
                setD({
                  ...d,
                  newSourceDefaults: { publishMode: (v || null) as PublishMode | null },
                })
              }
              options={[
                { value: '', label: "Their route's mode" },
                ...optionsOf(PUBLISH_MODE_LABEL),
              ]}
            />
          </Field>
        </div>
      </Section>

      {canEdit && (
        <div className="sticky bottom-4 z-10 flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            leftIcon={<Undo2 className="h-4 w-4" />}
            disabled={!dirty}
            onClick={() => {
              setD(initial);
              setCityText(mapText(s.cityCaps));
              setCatText(mapText(s.categoryCaps));
            }}
          >
            Discard
          </Button>
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            disabled={!dirty}
            isLoading={busy === 'save'}
            onClick={save}
          >
            Save settings
          </Button>
        </div>
      )}
    </>
  );
}

function BoolSelect({
  value,
  onChange,
  disabled,
  on = 'Yes',
  off = 'No',
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  on?: string;
  off?: string;
}) {
  return (
    <Select
      disabled={disabled}
      value={value ? 'yes' : 'no'}
      onChange={(v) => onChange(v === 'yes')}
      options={[
        { value: 'yes', label: on },
        { value: 'no', label: off },
      ]}
    />
  );
}

/** Each admin's own choices: which changes notify them in-app, and the emails. */
function NotifySection({ prefs }: { prefs: NotifyPrefs }) {
  const { act, busy } = useAct();
  const [draft, setDraft] = useState<NotifyPrefs>(prefs);
  const [base, setBase] = useState(prefs);
  if (base !== prefs) {
    setBase(prefs);
    setDraft(prefs);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(prefs);
  const kinds = Object.keys(CHANGE_KIND_LABEL) as ChangeKind[];
  const toggle = (k: ChangeKind) =>
    setDraft((p) => ({
      ...p,
      inApp: p.inApp.includes(k) ? p.inApp.filter((x) => x !== k) : [...p.inApp, k],
    }));
  return (
    <Section
      title="My notifications"
      description="Your own choices: which automatic changes and events notify you in the app, and which emails you get."
      actions={
        <Button
          size="sm"
          leftIcon={<Save className="h-4 w-4" />}
          disabled={!dirty}
          isLoading={busy === 'notify'}
          onClick={() => act('notify', () => xjService.setNotifyPrefs(draft), { success: 'Saved' })}
        >
          Save
        </Button>
      }
    >
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {kinds.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.inApp.includes(k)}
              onChange={() => toggle(k)}
              className="accent-primary h-4 w-4"
            />
            {CHANGE_KIND_LABEL[k]}
          </label>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-6 border-t border-[var(--border)] pt-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.dailyDigest}
            onChange={(e) => setDraft({ ...draft, dailyDigest: e.target.checked })}
            className="accent-primary h-4 w-4"
          />
          The daily email of every automatic change
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.weeklyReport}
            onChange={(e) => setDraft({ ...draft, weeklyReport: e.target.checked })}
            className="accent-primary h-4 w-4"
          />
          The weekly analytics report
        </label>
      </div>
    </Section>
  );
}
