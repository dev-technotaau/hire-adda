'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { Briefcase, Download, FileSpreadsheet, Pencil, Plus } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import PhoneInput from '@/components/ui/PhoneInput';
import DatePicker from '@/components/ui/DatePicker';
import Badge from '@/components/ui/Badge';
import ProgressBar from '@/components/ui/ProgressBar';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import { showToast } from '@/components/ui/Toast';
import { Field, dayInIndia, fmtDate } from '@/components/assisted-hiring/shared';
import {
  assistedHiringService,
  openBlob,
  type AssistedEmployerRequest,
  type AssistedRole,
  type RoleBriefInput,
} from '@/services/assisted-hiring.service';
import {
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  HIRING_TIMELINE_LABEL,
  MAX_ZIP_CVS,
  WORK_MODES,
  WORK_MODE_LABEL,
  plural,
  salaryOutsideBand,
  type EmploymentType,
  type WorkMode,
} from '@/constants/assisted-hiring-roles';
import { ROUTES } from '@/constants/routes';
import { saveErrorMessage } from '@/lib/form-fields';

/**
 * An Assisted Hiring request's roles, as the company sees them (27 Nov 2026;
 * docs/assisted-hiring-quotes/PLAN.md): what each role was bought for
 * (vacancies, level, salary band, the candidates promised), how far it is,
 * and its brief, which the team fills in for each role until its candidates
 * are delivered. Asking for more and exporting are per role too.
 *
 * A brief starts with what the company gave on its quote, the same for one
 * sent as a guest, and the salary from the band (30 Nov 2026). What else it
 * said there, when it needs people and its note, shows above the roles. A
 * salary outside the band can be sent: the form says so, and the specialist
 * is told.
 */

type Apply = (next: AssistedEmployerRequest) => void;

/** "12–18 lakh" from a role's range in lakh a year */
const lakhRange = (min: number | null, max: number | null) =>
  min !== null && max !== null
    ? `₹${min}–${max} lakh`
    : min !== null
      ? `From ₹${min} lakh`
      : max !== null
        ? `Up to ₹${max} lakh`
        : null;

const years = (min: number | null, max: number | null) =>
  min !== null && max !== null
    ? `${min}–${max} years`
    : min !== null
      ? `${min}+ years`
      : max !== null
        ? `Up to ${max} years`
        : null;

/** Save a file the API sent */
async function download(get: () => Promise<Blob>, name: string, failed: string) {
  try {
    openBlob(await get(), name);
  } catch (err) {
    showToast.error(saveErrorMessage(err, failed));
  }
}

/** The CSV of delivered candidates and their CVs' ZIP: the request's, or one role's */
export function ExportButtons({
  req,
  role,
  size = 'sm',
}: {
  req: AssistedEmployerRequest;
  role?: AssistedRole;
  size?: 'sm' | 'md';
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!req.can.export) return null;
  const stem = `${req.reference ?? 'assisted-hiring'}${role ? ` - ${role.title || 'role'}` : ''}`;
  // Past 100 CVs the ZIP comes in parts (27 Nov 2026: one role could hold more)
  const cvs = req.profiles.filter((p) => p.cvAvailable && (!role || p.roleId === role.id)).length;
  const parts = Math.max(1, Math.ceil(cvs / MAX_ZIP_CVS));
  const run = async (kind: 'csv' | 'zip', part?: number) => {
    setBusy(part ? `zip-${part}` : kind);
    await download(
      () =>
        kind === 'csv'
          ? assistedHiringService.exportCandidates(req.id, role?.id)
          : assistedHiringService.exportCvs(req.id, role?.id, part),
      kind === 'csv'
        ? `${stem} - candidates.csv`
        : `${stem} - CVs${part ? ` (part ${part} of ${parts})` : ''}.zip`,
      kind === 'csv' ? 'The spreadsheet could not be made' : 'The CVs could not be downloaded',
    );
    setBusy(null);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size={size}
        variant="outline"
        leftIcon={<FileSpreadsheet className="h-4 w-4" />}
        onClick={() => void run('csv')}
        isLoading={busy === 'csv'}
        tooltip="Every delivered candidate, with their details and your notes, as a spreadsheet"
      >
        Export
      </Button>
      {parts > 1 ? (
        Array.from({ length: parts }, (_, i) => i + 1).map((part) => (
          <Button
            key={part}
            size={size}
            variant="outline"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => void run('zip', part)}
            isLoading={busy === `zip-${part}`}
            tooltip={`CVs ${(part - 1) * MAX_ZIP_CVS + 1} to ${Math.min(cvs, part * MAX_ZIP_CVS)} in one ZIP`}
          >
            CVs {(part - 1) * MAX_ZIP_CVS + 1}–{Math.min(cvs, part * MAX_ZIP_CVS)}
          </Button>
        ))
      ) : (
        <Button
          size={size}
          variant="outline"
          leftIcon={<Download className="h-4 w-4" />}
          onClick={() => void run('zip')}
          isLoading={busy === 'zip'}
          tooltip="All their CVs in one ZIP"
        >
          All CVs
        </Button>
      )}
    </div>
  );
}

export function RolesCard({
  req,
  onSaved,
  onMore,
}: {
  req: AssistedEmployerRequest;
  onSaved: Apply;
  /** Ask for more candidates for a role */
  onMore: (roleId: string) => void;
}) {
  const several = req.roles.length > 1;
  return (
    <Card padding="lg" id="roles" className="scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">
            {several ? 'Your roles' : 'The role'}
          </h2>
          <p className="mt-0.5 text-sm text-[var(--text-muted)]">
            {plural(req.totals.roles, 'role')} ·{' '}
            {plural(req.totals.vacancies, 'vacancy', 'vacancies')} ·{' '}
            {plural(req.totals.profilesCommitted, 'candidate')} promised · {req.totals.delivered}{' '}
            delivered
          </p>
        </div>
      </div>
      <FromQuote req={req} />
      <div className="mt-4 space-y-4">
        {req.roles.map((role) => (
          <RoleItem
            key={role.id}
            req={req}
            role={role}
            onSaved={onSaved}
            onMore={() => onMore(role.id)}
          />
        ))}
      </div>
      <ContactPhone req={req} onSaved={onSaved} />
    </Card>
  );
}

/** What they said on the quote besides the roles: the specialist sees it too */
function FromQuote({ req }: { req: AssistedEmployerRequest }) {
  const said = req.fromQuote;
  if (!said || (!said.hiringTimeline && !said.note)) return null;
  return (
    <div className="mt-4 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm">
      <p className="text-xs text-[var(--text-muted)]">
        From your quote. Your specialist sees this too, so there&apos;s no need to write it again.
      </p>
      {said.hiringTimeline && (
        <p className="mt-1 text-[var(--text)]">
          When you need people: <strong>{HIRING_TIMELINE_LABEL[said.hiringTimeline]}</strong>
        </p>
      )}
      {said.note && (
        <p className="mt-1 break-words whitespace-pre-wrap text-[var(--text)]">{said.note}</p>
      )}
    </div>
  );
}

function RoleItem({
  req,
  role,
  onSaved,
  onMore,
}: {
  req: AssistedEmployerRequest;
  role: AssistedRole;
  onSaved: Apply;
  onMore: () => void;
}) {
  const can = req.can.roles[role.id] ?? { editBrief: false, requestMore: false, rename: false };
  const [editing, setEditing] = useState(false);
  const p = role.progress;
  const briefed = Boolean(role.brief.submittedAt);
  const pct = role.profilesCommitted
    ? Math.min(100, Math.round((p.delivered / role.profilesCommitted) * 100))
    : 0;
  const formKey = JSON.stringify(role.brief);

  return (
    <section className="rounded-xl border border-[var(--border)] p-4" id={`role-${role.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-[var(--text)]">
            {role.title || 'Role to be named'}
          </p>
          <p className="mt-0.5 text-sm text-[var(--text-muted)]">
            {[plural(role.vacancies, 'vacancy', 'vacancies'), role.levelLabel, role.ctcBandLabel]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!briefed && can.editBrief ? (
            <Badge variant="warning" size="sm">
              Brief needed
            </Badge>
          ) : p.fulfilled ? (
            <Badge variant="success" size="sm">
              Delivered
            </Badge>
          ) : p.delivered > 0 ? (
            <Badge variant="info" size="sm">
              In progress
            </Badge>
          ) : null}
          {p.moreOpen && (
            <Badge variant="info" size="sm">
              More on the way
            </Badge>
          )}
        </div>
      </div>

      <div className="mt-3">
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-[var(--text-muted)]">
          <span>
            {p.delivered} of {role.profilesCommitted} candidates delivered
            {p.hired > 0 && (
              <span className="ml-2 font-medium text-emerald-700">
                · hired {p.hired} of {plural(role.vacancies, 'vacancy', 'vacancies')}
              </span>
            )}
          </span>
          {p.delivered > role.profilesCommitted && (
            <span>+{p.delivered - role.profilesCommitted} more</span>
          )}
        </div>
        <ProgressBar value={pct} className="mt-1" />
      </div>

      {editing && can.editBrief ? (
        <RoleBriefForm
          key={formKey}
          req={req}
          role={role}
          canRename={can.rename ?? true}
          onSaved={(next) => {
            onSaved(next);
            setEditing(false);
          }}
          onCancel={briefed ? () => setEditing(false) : undefined}
        />
      ) : !briefed && can.editBrief ? (
        <RoleBriefForm
          key={formKey}
          req={req}
          role={role}
          canRename={can.rename ?? true}
          onSaved={onSaved}
        />
      ) : (
        <RoleBriefView role={role} />
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {briefed && can.editBrief && !editing && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Pencil className="h-4 w-4" />}
            onClick={() => setEditing(true)}
          >
            Edit the brief
          </Button>
        )}
        {can.requestMore && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={onMore}
          >
            Ask for more
          </Button>
        )}
        {p.delivered > 0 && req.roles.length > 1 && <ExportButtons req={req} role={role} />}
        {role.jobPost && (
          <Link
            href={ROUTES.EMPLOYER.JOB_DETAIL(role.jobPost.id)}
            className="text-primary inline-flex items-center gap-1 text-sm hover:underline"
          >
            <Briefcase className="h-4 w-4" /> {role.jobPost.title}
          </Link>
        )}
      </div>
      {role.more.requestedAt && (
        <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          You asked for more candidates on {fmtDate(role.more.requestedAt)}
          {role.more.fulfilledAt
            ? ` and they were delivered on ${fmtDate(role.more.fulfilledAt)}.`
            : '. Your specialist is on it.'}
          {role.more.note ? ` "${role.more.note}"` : ''}
        </p>
      )}
    </section>
  );
}

function RoleBriefView({ role }: { role: AssistedRole }) {
  const b = role.brief;
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      <Field label="What to look for" multiline className="md:col-span-2">
        {b.requirementText || '—'}
      </Field>
      <Field label="Must-have skills">
        {b.mustHaveSkills.length ? b.mustHaveSkills.join(', ') : '—'}
      </Field>
      <Field label="Good to have">
        {b.niceToHaveSkills.length ? b.niceToHaveSkills.join(', ') : '—'}
      </Field>
      <Field label="Education">{b.education || '—'}</Field>
      <Field label="Experience">{years(b.experienceMin, b.experienceMax) ?? '—'}</Field>
      <Field label="Locations">{b.locations.length ? b.locations.join(', ') : '—'}</Field>
      <Field label="Work">
        {[
          b.workMode ? WORK_MODE_LABEL[b.workMode] : null,
          b.employmentType ? EMPLOYMENT_TYPE_LABEL[b.employmentType] : null,
        ]
          .filter(Boolean)
          .join(' · ') || '—'}
      </Field>
      <Field label="Salary (CTC a year)">{lakhRange(b.ctcMin, b.ctcMax) ?? '—'}</Field>
      <Field label="Notice period">{b.noticePeriod || '—'}</Field>
      <Field label="Join by">{b.joinBy ? fmtDate(b.joinBy) : '—'}</Field>
      {b.notes && (
        <Field label="Notes" multiline className="md:col-span-2">
          {b.notes}
        </Field>
      )}
    </div>
  );
}

/** A number field's value: a number, or null when empty */
const num = (v: string): number | null => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function RoleBriefForm({
  req,
  role,
  canRename,
  onSaved,
  onCancel,
}: {
  req: AssistedEmployerRequest;
  role: AssistedRole;
  /** Its name was sold with it (an offer's role): the specialist renames it */
  canRename: boolean;
  onSaved: Apply;
  onCancel?: () => void;
}) {
  const b = role.brief;
  const [form, setForm] = useState({
    title: role.title,
    requirementText: b.requirementText,
    mustHaveSkills: b.mustHaveSkills,
    niceToHaveSkills: b.niceToHaveSkills,
    education: b.education ?? '',
    experienceMin: b.experienceMin === null ? '' : String(b.experienceMin),
    experienceMax: b.experienceMax === null ? '' : String(b.experienceMax),
    locations: b.locations,
    workMode: (b.workMode ?? '') as WorkMode | '',
    employmentType: (b.employmentType ?? '') as EmploymentType | '',
    noticePeriod: b.noticePeriod ?? '',
    ctcMin: b.ctcMin === null ? '' : String(b.ctcMin),
    ctcMax: b.ctcMax === null ? '' : String(b.ctcMax),
    joinBy: dayInIndia(b.joinBy),
    notes: b.notes ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Filled in from their quote, and not sent yet (a blank brief has only the
  // salary, from the band)
  const prefilled =
    Boolean(req.quoteRequestId) &&
    !b.submittedAt &&
    Boolean(
      b.mustHaveSkills.length ||
      b.locations.length ||
      b.workMode ||
      b.employmentType ||
      b.experienceMin !== null ||
      b.experienceMax !== null ||
      b.notes,
    );
  const salaryOutside = salaryOutsideBand({
    ctcBand: role.ctcBand,
    ctcMin: num(form.ctcMin),
    ctcMax: num(form.ctcMax),
  });
  const timeline = req.fromQuote?.hiringTimeline;

  const save = useMutation({
    mutationFn: () => {
      const input: RoleBriefInput = {
        title: form.title.trim() || null,
        requirementText: form.requirementText.trim() || null,
        mustHaveSkills: form.mustHaveSkills,
        niceToHaveSkills: form.niceToHaveSkills,
        education: form.education.trim() || null,
        experienceMin: num(form.experienceMin),
        experienceMax: num(form.experienceMax),
        locations: form.locations,
        workMode: form.workMode || null,
        employmentType: form.employmentType || null,
        noticePeriod: form.noticePeriod.trim() || null,
        ctcMin: num(form.ctcMin),
        ctcMax: num(form.ctcMax),
        joinBy: form.joinBy || null,
        notes: form.notes.trim() || null,
      };
      return assistedHiringService.updateRoleBrief(req.id, role.id, input);
    },
    onSuccess: (next) => {
      onSaved(next);
      showToast.success(
        b.submittedAt ? 'Brief updated' : 'Brief sent',
        'Your specialist works from the latest version.',
      );
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'The brief was not saved')),
  });

  const submit = () => {
    if (form.title.trim().length < 2) return showToast.error('Name the role');
    if (form.requirementText.trim().length < 20) {
      return showToast.error('Describe the role in a few sentences (at least 20 characters)');
    }
    const eMin = num(form.experienceMin);
    const eMax = num(form.experienceMax);
    if (eMin !== null && eMax !== null && eMin > eMax) {
      return showToast.error('The least experience must not be more than the most');
    }
    const cMin = num(form.ctcMin);
    const cMax = num(form.ctcMax);
    if (cMin !== null && cMax !== null && cMin > cMax) {
      return showToast.error('The lower salary must not be more than the higher one');
    }
    save.mutate();
  };

  return (
    <div className="mt-4 grid gap-4">
      {prefilled && (
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          We filled in what you told us on your quote. Check it, change anything that&apos;s
          different, and describe the role before you send it.
        </p>
      )}
      {canRename ? (
        <ServerSuggestionInput
          category="job_title"
          label="Role"
          required
          value={form.title}
          onChange={(v) => set('title', v)}
          placeholder="e.g. Senior React Developer"
        />
      ) : (
        <div>
          <p className="text-sm font-medium text-[var(--text)]">Role</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{role.title}</p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Part of what you bought. Message your specialist to rename it.
          </p>
        </div>
      )}
      <Textarea
        label="What the person will do, and what we should look for"
        required
        rows={5}
        maxLength={5000}
        showCount
        value={form.requirementText}
        onChange={(e) => set('requirementText', e.target.value)}
        placeholder="Responsibilities, the experience you need, industry, working hours, anything that rules a candidate out…"
      />
      <div className="grid gap-4 md:grid-cols-2">
        <ServerAutoSuggest
          label="Must-have skills"
          multiple
          allowCreate
          maxSelections={30}
          category="skill"
          value={form.mustHaveSkills}
          onChange={(v) => set('mustHaveSkills', v as string[])}
        />
        <ServerAutoSuggest
          label="Good-to-have skills"
          multiple
          allowCreate
          maxSelections={30}
          category="skill"
          value={form.niceToHaveSkills}
          onChange={(v) => set('niceToHaveSkills', v as string[])}
        />
        <Input
          label="Education"
          maxLength={300}
          value={form.education}
          onChange={(e) => set('education', e.target.value)}
          placeholder="e.g. B.Com or MBA (Finance)"
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Experience from (years)"
            type="number"
            min={0}
            max={50}
            value={form.experienceMin}
            onChange={(e) => set('experienceMin', e.target.value)}
          />
          <Input
            label="…to (years)"
            type="number"
            min={0}
            max={60}
            value={form.experienceMax}
            onChange={(e) => set('experienceMax', e.target.value)}
          />
        </div>
        <ServerAutoSuggest
          label="Locations"
          category="location"
          multiple
          allowCreate
          maxSelections={10}
          value={form.locations}
          onChange={(v) => set('locations', v as string[])}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Work mode"
            placeholder="Any"
            options={WORK_MODES.map((m) => ({ value: m, label: WORK_MODE_LABEL[m] }))}
            value={form.workMode}
            onChange={(v) => set('workMode', v as WorkMode | '')}
          />
          <Select
            label="Employment"
            placeholder="Any"
            options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_TYPE_LABEL[t] }))}
            value={form.employmentType}
            onChange={(v) => set('employmentType', v as EmploymentType | '')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Salary from (₹ lakh a year)"
            type="number"
            min={0}
            step="0.5"
            value={form.ctcMin}
            onChange={(e) => set('ctcMin', e.target.value)}
          />
          <Input
            label="…to (₹ lakh a year)"
            type="number"
            min={0}
            step="0.5"
            value={form.ctcMax}
            onChange={(e) => set('ctcMax', e.target.value)}
          />
          {salaryOutside && (
            <p role="status" className="col-span-2 text-sm text-amber-700">
              This is outside the range{' '}
              {req.quoteRequestId ? 'your offer was priced on' : 'set for this role'} (
              {role.ctcBandLabel} a year). You can still send it, and your specialist will be told.
            </p>
          )}
        </div>
        <Input
          label="Notice period"
          maxLength={60}
          value={form.noticePeriod}
          onChange={(e) => set('noticePeriod', e.target.value)}
          placeholder="e.g. Immediate to 30 days"
        />
        <DatePicker
          label="Join by"
          mode="date"
          value={form.joinBy}
          onChange={(v) => set('joinBy', v)}
          minDate={new Date()}
          helperText={
            timeline ? `On your quote you said: ${HIRING_TIMELINE_LABEL[timeline]}` : undefined
          }
        />
      </div>
      <Textarea
        label="Anything else about this role? (optional)"
        rows={2}
        maxLength={2000}
        value={form.notes}
        onChange={(e) => set('notes', e.target.value)}
      />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button onClick={submit} isLoading={save.isPending}>
          {b.submittedAt ? 'Save changes' : 'Send the brief'}
        </Button>
      </div>
    </div>
  );
}

/** The number the specialist calls on (the request's own) */
function ContactPhone({ req, onSaved }: { req: AssistedEmployerRequest; onSaved: Apply }) {
  const [phone, setPhone] = useState(req.contactPhone ?? '');
  const editable = req.can.editBrief;
  const save = useMutation({
    mutationFn: () =>
      assistedHiringService.updateRequirement(req.id, { contactPhone: phone.trim() || null }),
    onSuccess: (next) => {
      onSaved(next);
      showToast.success('Phone saved');
    },
    onError: (err) => showToast.error(saveErrorMessage(err, 'The phone was not saved')),
  });
  if (!editable) {
    return req.contactPhone ? (
      <p className="mt-4 text-sm text-[var(--text-muted)]">
        Phone for the call: <span className="text-[var(--text)]">{req.contactPhone}</span>
      </p>
    ) : null;
  }
  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-end">
      <div className="sm:w-72">
        <PhoneInput
          label="Phone for the call"
          value={phone}
          onValueChange={setPhone}
          placeholder="98765 43210"
        />
      </div>
      <Button
        variant="outline"
        onClick={() => save.mutate()}
        isLoading={save.isPending}
        disabled={(phone.trim() || null) === (req.contactPhone || null)}
      >
        Save
      </Button>
    </div>
  );
}
