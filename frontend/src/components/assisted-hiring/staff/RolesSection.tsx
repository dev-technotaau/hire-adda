'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Tag from '@/components/ui/Tag';
import DatePicker from '@/components/ui/DatePicker';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import {
  Field,
  KV,
  Notice,
  Section,
  errMsg,
  inputCls,
  textareaCls,
} from '@/components/super-admin/external-jobs/ui';
import { dayInIndia, fmtDate, fmtDateTime } from '@/components/assisted-hiring/shared';
import LevelCheck from '@/components/assisted-hiring/LevelCheck';
import {
  NEW_ROLE_TERMS,
  SuggestedCandidates,
  levelAfter,
  shownProfiles,
  type RoleTermsDraft,
} from '@/components/assisted-hiring/staff/role-terms';
import {
  assistedHiringService,
  type AssistedRole,
  type AssistedStaffRequest,
  type NewRoleInput,
  type RoleBriefInput,
  type RoleTermsInput,
} from '@/services/assisted-hiring.service';
import {
  CTC_BANDS,
  DEFAULT_PROFILE_RULE,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  LEVELS,
  LEVEL_LABEL,
  MAX_ROLES,
  MAX_VACANCIES,
  WORK_MODES,
  WORK_MODE_LABEL,
  bandSalary,
  ctcBandLabel,
  levelWasChosen,
  plural,
  salaryOutsideBand,
  type AssistedHiringLevel,
  type CtcBandKey,
  type EmploymentType,
  type WorkMode,
} from '@/constants/assisted-hiring-roles';
import { cn } from '@/lib/utils';

/**
 * A request's roles for Hire Adda's team (27 Nov 2026;
 * docs/assisted-hiring-quotes/PLAN.md): what each was sold for (vacancies,
 * level, band, the candidates promised), how far it is (delivered, on the
 * shortlist, its cap), its brief, an open ask for more, and its job post.
 * The team edits a role (its terms and brief), adds roles and removes one
 * that holds no candidates; candidates are added for a role from here.
 *
 * A brief's salary starts from the role's band, and one outside it is
 * flagged (30 Nov 2026): the role was sold on that band.
 */

const range = (min: number | null, max: number | null, unit: string) =>
  min !== null && max !== null
    ? `${min}–${max} ${unit}`
    : min !== null
      ? `${min}+ ${unit}`
      : max !== null
        ? `Up to ${max} ${unit}`
        : null;

export function RolesSection({
  req,
  canEdit,
  canAdd,
  onAddFor,
  onDone,
}: {
  req: AssistedStaffRequest;
  /** assisted_hiring.edit, on a live request */
  canEdit: boolean;
  /** assisted_hiring.profiles.add */
  canAdd: boolean;
  onAddFor: (roleId: string) => void;
  onDone: (next: AssistedStaffRequest) => void;
}) {
  const [editing, setEditing] = useState<AssistedRole | 'new' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const live = req.status !== 'COMPLETED' && req.status !== 'CANCELLED';

  const remove = async (role: AssistedRole) => {
    const ok = await confirmDialog({
      title: `Remove ${role.title || 'this role'}?`,
      message:
        'It comes off the request. The company is told in its history. A role with candidates on it can’t be removed.',
      confirmLabel: 'Remove role',
      variant: 'danger',
    });
    if (!ok) return;
    setRemoving(role.id);
    try {
      onDone(await assistedHiringService.superAdmin.removeRole(req.id, role.id));
      showToast.success('Role removed');
    } catch (e) {
      showToast.error(errMsg(e, 'The role was not removed'));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Section
      title={`Roles (${req.totals.roles})`}
      description={`${plural(req.totals.vacancies, 'vacancy', 'vacancies')} · ${plural(req.totals.profilesCommitted, 'candidate')} promised${req.legacy ? ' · bought on the old fixed plan' : ''}`}
      actions={
        canEdit &&
        live &&
        req.roles.length < MAX_ROLES && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setEditing('new')}
          >
            Add a role
          </Button>
        )
      }
    >
      <div className="space-y-3">
        {req.roles.map((role) => {
          const p = role.progress;
          const held = p.delivered + p.waiting;
          return (
            <div key={role.id} className="rounded-lg border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {role.title || 'Not named yet'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {[
                      plural(role.vacancies, 'vacancy', 'vacancies'),
                      role.levelLabel,
                      role.ctcBandLabel,
                      `${role.profilesCommitted} promised`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canAdd && live && held < p.cap && (
                    <Button
                      size="sm"
                      variant="ghost"
                      leftIcon={<UserPlus className="h-4 w-4" />}
                      onClick={() => onAddFor(role.id)}
                    >
                      Add candidate
                    </Button>
                  )}
                  {canEdit && live && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Edit ${role.title || 'the role'}`}
                      onClick={() => setEditing(role)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  {canEdit && live && req.roles.length > 1 && held === 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${role.title || 'the role'}`}
                      isLoading={removing === role.id}
                      onClick={() => void remove(role)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span
                  className={cn(
                    p.fulfilled ? 'text-emerald-700' : 'text-[var(--text-secondary)]',
                    'font-medium',
                  )}
                >
                  {p.delivered} of {role.profilesCommitted} delivered
                </span>
                <span className="text-[var(--text-muted)]">{p.waiting} on the shortlist</span>
                {p.hired > 0 && (
                  <span className="font-medium text-emerald-700">
                    {p.hired} of {role.vacancies} hired
                  </span>
                )}
                <span className="text-[var(--text-muted)]">
                  holds up to {p.cap} ({held} now)
                </span>
                {!role.brief.submittedAt && (
                  <span className="font-medium text-amber-700">Brief not in yet</span>
                )}
                {salaryOutsideBand({ ctcBand: role.ctcBand, ...role.brief }) && (
                  <span className="font-medium text-amber-700">
                    Salary in the brief is outside {role.ctcBandLabel}
                  </span>
                )}
              </div>
              {p.moreOpen && (
                <div className="mt-2">
                  <Notice tone="info">
                    Asked for more on {fmtDate(role.more.requestedAt)}
                    {role.more.note ? `: "${role.more.note}"` : ''}. The next batch for this role
                    answers it.
                  </Notice>
                </div>
              )}

              <details className="group mt-2">
                <summary className="cursor-pointer text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)]">
                  The brief
                  {role.brief.submittedAt ? ` · sent ${fmtDateTime(role.brief.submittedAt)}` : ''}
                </summary>
                <BriefSummary role={role} />
              </details>
            </div>
          );
        })}
      </div>

      {editing && (
        <RoleModal
          req={req}
          role={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={(next) => {
            onDone(next);
            setEditing(null);
          }}
        />
      )}
    </Section>
  );
}

function BriefSummary({ role }: { role: AssistedRole }) {
  const b = role.brief;
  return (
    <div className="mt-2 space-y-2">
      <KV
        cols={3}
        items={[
          ['Experience', range(b.experienceMin, b.experienceMax, 'years')],
          ['Salary', range(b.ctcMin, b.ctcMax, 'lakh')],
          ['Education', b.education],
          ['Locations', b.locations.join(', ') || null],
          [
            'Work',
            [
              b.workMode ? WORK_MODE_LABEL[b.workMode] : null,
              b.employmentType ? EMPLOYMENT_TYPE_LABEL[b.employmentType] : null,
            ]
              .filter(Boolean)
              .join(' · ') || null,
          ],
          ['Notice', b.noticePeriod],
          ['Join by', b.joinBy ? fmtDate(b.joinBy) : null],
          ['Job post', role.jobPost?.title ?? null],
        ]}
      />
      {(b.mustHaveSkills.length > 0 || b.niceToHaveSkills.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {b.mustHaveSkills.map((sk) => (
            <Tag key={`m-${sk}`} label={sk} size="sm" />
          ))}
          {b.niceToHaveSkills.map((sk) => (
            <Tag key={`n-${sk}`} label={`${sk} (nice)`} size="sm" />
          ))}
        </div>
      )}
      <p className="text-sm whitespace-pre-wrap text-[var(--text)]">{b.requirementText || '—'}</p>
      {b.notes && (
        <p className="text-xs whitespace-pre-wrap text-[var(--text-secondary)]">{b.notes}</p>
      )}
    </div>
  );
}

// ── A role, added or edited ──────────────────────────────────────────

const num = (v: string): number | null => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** A band's salary as the form's two fields ('' for no end) */
const salaryFields = (ctcBand: CtcBandKey | '') => {
  const { ctcMin, ctcMax } = bandSalary(ctcBand);
  return {
    ctcMin: ctcMin === null ? '' : String(ctcMin),
    ctcMax: ctcMax === null ? '' : String(ctcMax),
  };
};

function RoleModal({
  req,
  role,
  onClose,
  onDone,
}: {
  req: AssistedStaffRequest;
  /** null: a new role */
  role: AssistedRole | null;
  onClose: () => void;
  onDone: (next: AssistedStaffRequest) => void;
}) {
  const rule = req.limits.profileRule ?? DEFAULT_PROFILE_RULE;
  const b = role?.brief;
  // What an existing role was sold for stays until someone changes it: a
  // suggestion never replaces the candidates it promised
  const terms: RoleTermsDraft = role
    ? {
        vacancies: String(role.vacancies),
        level: role.level ?? '',
        levelChosen: levelWasChosen(role.level, role.ctcBand),
        ctcBand: role.ctcBand ?? '',
        profiles: String(role.profilesCommitted),
      }
    : NEW_ROLE_TERMS;
  const [f, setF] = useState({
    title: role?.title ?? '',
    ...terms,
    requirementText: b?.requirementText ?? '',
    mustHaveSkills: b?.mustHaveSkills ?? [],
    niceToHaveSkills: b?.niceToHaveSkills ?? [],
    education: b?.education ?? '',
    experienceMin: b?.experienceMin == null ? '' : String(b.experienceMin),
    experienceMax: b?.experienceMax == null ? '' : String(b.experienceMax),
    locations: b?.locations ?? [],
    workMode: (b?.workMode ?? '') as WorkMode | '',
    employmentType: (b?.employmentType ?? '') as EmploymentType | '',
    noticePeriod: b?.noticePeriod ?? '',
    ctcMin: b?.ctcMin == null ? '' : String(b.ctcMin),
    ctcMax: b?.ctcMax == null ? '' : String(b.ctcMax),
    joinBy: dayInIndia(b?.joinBy),
    notes: b?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) =>
    setF((prev) => {
      const next = { ...prev, [k]: v };
      if (k === 'level') Object.assign(next, levelAfter(prev, { level: next.level }));
      if (k === 'ctcBand') {
        Object.assign(next, levelAfter(prev, { ctcBand: next.ctcBand }));
        // The salary follows the band while it is still the old band's, or
        // empty in a brief nobody has sent yet
        const before = salaryFields(prev.ctcBand);
        const asBefore =
          Boolean(prev.ctcBand) &&
          num(prev.ctcMin) === num(before.ctcMin) &&
          num(prev.ctcMax) === num(before.ctcMax);
        const empty = num(prev.ctcMin) === null && num(prev.ctcMax) === null;
        if (next.ctcBand && (asBefore || (empty && !b?.submittedAt))) {
          Object.assign(next, salaryFields(next.ctcBand));
        }
      }
      return next;
    });
  const delivered = role?.progress.delivered ?? 0;
  const profilesShown = shownProfiles(f, rule);
  const salaryOutside = salaryOutsideBand({
    ctcBand: f.ctcBand,
    ctcMin: num(f.ctcMin),
    ctcMax: num(f.ctcMax),
  });

  const save = async () => {
    const vacancies = Number(f.vacancies);
    const profiles = Number(profilesShown);
    if (f.title.trim().length < 2) return showToast.error('Name the role');
    if (!(Number.isInteger(vacancies) && vacancies >= 1 && vacancies <= MAX_VACANCIES)) {
      return showToast.error(`Vacancies: 1 to ${MAX_VACANCIES}`);
    }
    // A number sold before Settings lowered the cap stays as it is
    const profilesChanged = !role || profiles !== role.profilesCommitted;
    if (profilesChanged && !(Number.isInteger(profiles) && profiles >= 1 && profiles <= rule.max)) {
      return showToast.error(`Candidates: 1 to ${rule.max} (Settings → Assisted Hiring)`);
    }
    if (profiles < delivered) {
      return showToast.error(`It already has ${delivered} delivered: it can't promise fewer`);
    }
    const brief: RoleBriefInput = {
      title: f.title.trim(),
      requirementText: f.requirementText.trim() || null,
      mustHaveSkills: f.mustHaveSkills,
      niceToHaveSkills: f.niceToHaveSkills,
      education: f.education.trim() || null,
      experienceMin: num(f.experienceMin),
      experienceMax: num(f.experienceMax),
      locations: f.locations,
      workMode: f.workMode || null,
      employmentType: f.employmentType || null,
      noticePeriod: f.noticePeriod.trim() || null,
      ctcMin: num(f.ctcMin),
      ctcMax: num(f.ctcMax),
      joinBy: f.joinBy || null,
      notes: f.notes.trim() || null,
    };
    const sold: RoleTermsInput = {
      vacancies,
      level: f.level || null,
      ctcBand: f.ctcBand || null,
      ...(profilesChanged ? { profilesCommitted: profiles } : {}),
    };
    setSaving(true);
    try {
      const next = role
        ? await assistedHiringService.superAdmin.updateRole(req.id, role.id, { ...brief, ...sold })
        : await assistedHiringService.superAdmin.addRole(req.id, {
            ...brief,
            ...sold,
            title: f.title.trim(),
            vacancies,
          } as NewRoleInput);
      onDone(next);
      showToast.success(role ? 'Role saved' : 'Role added');
    } catch (e) {
      showToast.error(errMsg(e, 'The role was not saved'));
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={saving ? () => {} : onClose}
      title={role ? `Edit ${role.title || 'the role'}` : 'Add a role'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} isLoading={saving}>
            {role ? 'Save' : 'Add role'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {role && req.offerId && (
          <Notice tone="info">
            The vacancies, level, band and candidates were sold on the offer: change them only as
            agreed with the company. The company sees the change in its history.
          </Notice>
        )}
        <div className="grid gap-3 sm:grid-cols-[1fr_6rem_7rem]">
          <Field label="Role">
            <input
              className={inputCls}
              maxLength={160}
              value={f.title}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>
          <Field label="Vacancies">
            <input
              className={inputCls}
              type="number"
              min={1}
              max={MAX_VACANCIES}
              value={f.vacancies}
              onChange={(e) => set('vacancies', e.target.value)}
            />
          </Field>
          <Field label="Candidates" hint={`Up to ${rule.max}`}>
            <input
              className={inputCls}
              type="number"
              min={Math.max(1, delivered)}
              max={rule.max}
              value={profilesShown}
              onChange={(e) => set('profiles', e.target.value)}
            />
          </Field>
        </div>
        {/* What an existing role promised was sold: no other number is suggested */}
        {!role && <SuggestedCandidates role={f} rule={rule} onUse={() => set('profiles', null)} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="CTC band">
            <select
              className={inputCls}
              value={f.ctcBand}
              onChange={(e) => set('ctcBand', e.target.value as CtcBandKey | '')}
            >
              <option value="">Not set</option>
              {CTC_BANDS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Level">
            <select
              className={inputCls}
              value={f.level}
              onChange={(e) => set('level', e.target.value as AssistedHiringLevel | '')}
            >
              <option value="">Not set</option>
              {LEVELS.map((l) => (
                <option key={l} value={l}>
                  {LEVEL_LABEL[l]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <LevelCheck level={f.level} ctcBand={f.ctcBand} onUse={(level) => set('level', level)} />
        <Field label="What to look for">
          <textarea
            className={textareaCls}
            rows={4}
            maxLength={5000}
            value={f.requirementText}
            onChange={(e) => set('requirementText', e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <ServerAutoSuggest
            label="Must-have skills"
            multiple
            allowCreate
            maxSelections={30}
            category="skill"
            inputSize="sm"
            value={f.mustHaveSkills}
            onChange={(v) => set('mustHaveSkills', v as string[])}
          />
          <ServerAutoSuggest
            label="Good-to-have skills"
            multiple
            allowCreate
            maxSelections={30}
            category="skill"
            inputSize="sm"
            value={f.niceToHaveSkills}
            onChange={(v) => set('niceToHaveSkills', v as string[])}
          />
          <Field label="Education">
            <input
              className={inputCls}
              maxLength={300}
              value={f.education}
              onChange={(e) => set('education', e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Experience from">
              <input
                className={inputCls}
                type="number"
                min={0}
                max={50}
                value={f.experienceMin}
                onChange={(e) => set('experienceMin', e.target.value)}
              />
            </Field>
            <Field label="…to (years)">
              <input
                className={inputCls}
                type="number"
                min={0}
                max={60}
                value={f.experienceMax}
                onChange={(e) => set('experienceMax', e.target.value)}
              />
            </Field>
          </div>
          <ServerAutoSuggest
            label="Locations"
            category="location"
            multiple
            allowCreate
            maxSelections={10}
            inputSize="sm"
            value={f.locations}
            onChange={(v) => set('locations', v as string[])}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Work mode">
              <select
                className={inputCls}
                value={f.workMode}
                onChange={(e) => set('workMode', e.target.value as WorkMode | '')}
              >
                <option value="">Any</option>
                {WORK_MODES.map((m) => (
                  <option key={m} value={m}>
                    {WORK_MODE_LABEL[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Employment">
              <select
                className={inputCls}
                value={f.employmentType}
                onChange={(e) => set('employmentType', e.target.value as EmploymentType | '')}
              >
                <option value="">Any</option>
                {EMPLOYMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EMPLOYMENT_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Salary from (lakh)">
              <input
                className={inputCls}
                type="number"
                min={0}
                step="0.5"
                value={f.ctcMin}
                onChange={(e) => set('ctcMin', e.target.value)}
              />
            </Field>
            <Field label="…to (lakh)">
              <input
                className={inputCls}
                type="number"
                min={0}
                step="0.5"
                value={f.ctcMax}
                onChange={(e) => set('ctcMax', e.target.value)}
              />
            </Field>
            {salaryOutside && (
              <p className="col-span-2 text-xs font-medium text-amber-700">
                Outside the CTC band above ({ctcBandLabel(f.ctcBand)}).
              </p>
            )}
          </div>
          <Field label="Notice period">
            <input
              className={inputCls}
              maxLength={60}
              value={f.noticePeriod}
              onChange={(e) => set('noticePeriod', e.target.value)}
            />
          </Field>
          <DatePicker
            label="Join by"
            mode="date"
            value={f.joinBy}
            onChange={(v) => set('joinBy', v)}
          />
        </div>
        <Field label="Notes">
          <textarea
            className={textareaCls}
            rows={2}
            maxLength={2000}
            value={f.notes}
            onChange={(e) => set('notes', e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
