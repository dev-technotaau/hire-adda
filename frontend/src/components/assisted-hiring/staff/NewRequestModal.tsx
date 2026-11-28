'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import CompanySelector from '@/components/super-admin/CompanySelector';
import { Field, errMsg, inputCls, textareaCls } from '@/components/super-admin/external-jobs/ui';
import { assistedHiringService, type NewRoleInput } from '@/services/assisted-hiring.service';
import type { SuperAdminCompanyOption } from '@/services/super-admin-jobs.service';
import { SA_ASSISTED_KEY } from '@/hooks/use-assisted-hiring';
import { ROUTES } from '@/constants/routes';
import {
  CTC_BANDS,
  LEVELS,
  LEVEL_LABEL,
  MAX_ROLES,
  MAX_VACANCIES,
  UNNAMED_ROLE_TITLE,
  levelForBand,
  suggestedProfiles,
  type AssistedHiringLevel,
  type CtcBandKey,
} from '@/constants/assisted-hiring-roles';

/**
 * Open a request for a company without an order: complimentary, part of an
 * enterprise deal, or a replacement. The reason goes to the audit log. It
 * hires for one or more roles (27 Nov 2026), each with its vacancies, level,
 * band and the candidates promised (suggested by the settings' rule); the
 * company fills in each role's brief, or the team does from the call.
 */

interface RoleDraft {
  key: number;
  title: string;
  vacancies: string;
  level: AssistedHiringLevel | '';
  ctcBand: CtcBandKey | '';
  profiles: string;
  profilesTouched: boolean;
  requirementText: string;
}

const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);

export default function NewRequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  // The settings' default days and candidates rule
  const { data: settings } = useQuery({
    queryKey: [...SA_ASSISTED_KEY, 'settings'],
    queryFn: () => assistedHiringService.superAdmin.settings(),
    enabled: open,
    staleTime: 60_000,
  });
  const rule = settings
    ? {
        perVacancy: settings.delivery.profilesPerVacancy,
        min: settings.delivery.minProfilesPerRole,
        max: settings.delivery.maxProfilesPerRole,
      }
    : { perVacancy: 3, min: 5, max: 60 };
  const [company, setCompany] = useState<SuperAdminCompanyOption | null>(null);
  const [reason, setReason] = useState('');
  const [roles, setRoles] = useState<RoleDraft[]>([
    {
      key: 1,
      title: '',
      vacancies: '1',
      level: '',
      ctcBand: '',
      profiles: '5',
      profilesTouched: false,
      requirementText: '',
    },
  ]);
  const [days, setDays] = useState('');
  const [assignToMe, setAssignToMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [companyError, setCompanyError] = useState('');

  const setRole = (key: number, patch: Partial<RoleDraft>) =>
    setRoles((list) =>
      list.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if (patch.vacancies !== undefined && !r.profilesTouched) {
          const v = whole(patch.vacancies);
          if (v > 0) next.profiles = String(suggestedProfiles(v, rule));
        }
        if (patch.ctcBand !== undefined && !r.level) {
          next.level = levelForBand(patch.ctcBand) ?? '';
        }
        return next;
      }),
    );

  const defaultDays = settings?.defaults.validityDays ?? 5;

  const submit = async () => {
    if (!company) return setCompanyError('Choose the company');
    if (reason.trim().length < 5) return showToast.error('Say why this request is being opened');
    const validityDays = days.trim() ? Number(days) : undefined;
    if (
      validityDays !== undefined &&
      (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 60)
    ) {
      return showToast.error('Validity must be 1 to 60 days');
    }
    // Every role goes, named or not (27 Nov 2026: unnamed ones were dropped,
    // with their vacancies and candidates); the company names them in its brief
    for (const r of roles) {
      const name = r.title.trim();
      if (name && name.length < 2) return showToast.error('A role name needs at least 2 letters');
      const label = name || 'An unnamed role';
      const v = whole(r.vacancies);
      if (!(v >= 1 && v <= MAX_VACANCIES)) {
        return showToast.error(`${label}: vacancies must be 1 to ${MAX_VACANCIES}`);
      }
      const n = whole(r.profiles);
      if (!(n >= 1 && n <= rule.max)) {
        return showToast.error(`${label}: candidates must be 1 to ${rule.max}`);
      }
    }
    const input: NewRoleInput[] = roles.map((r) => ({
      title: r.title.trim() || UNNAMED_ROLE_TITLE,
      vacancies: whole(r.vacancies),
      level: r.level || null,
      ctcBand: r.ctcBand || null,
      profilesCommitted: whole(r.profiles),
      requirementText: r.requirementText.trim() || null,
    }));
    setBusy(true);
    try {
      const created = await assistedHiringService.superAdmin.create({
        companyId: company.id,
        reason: reason.trim(),
        ...(input.length ? { roles: input } : {}),
        ...(validityDays !== undefined ? { validityDays } : {}),
        assignToMe,
      });
      await qc.invalidateQueries({ queryKey: SA_ASSISTED_KEY });
      showToast.success(`${created.reference ?? 'Request'} opened`);
      onClose();
      router.push(ROUTES.SUPER_ADMIN.ASSISTED_HIRING_DETAIL(created.id));
    } catch (e) {
      showToast.error(errMsg(e, 'The request was not opened'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Open a request"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={busy}>
            Open request
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          For a company without an order: complimentary, part of an enterprise deal, or a
          replacement. Nothing is charged and no plan credits are used. The company&apos;s team is
          told by email and in the app.
        </p>
        <CompanySelector
          value={company}
          onChange={(c) => {
            setCompany(c);
            setCompanyError('');
          }}
          error={companyError}
          search={(q) => assistedHiringService.superAdmin.companies(q)}
          scope="assisted-hiring"
        />
        <Field
          label="Why it is being opened"
          hint="Kept in the audit log, not shown to the company."
        >
          <textarea
            className={textareaCls}
            rows={2}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Replacement for AH-000012; enterprise onboarding"
          />
        </Field>

        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--text)]">Roles</p>
            <p className="text-xs text-[var(--text-muted)]">
              Leave a role unnamed and the company names it in its brief
            </p>
          </div>
          {roles.map((r) => (
            <div key={r.key} className="space-y-3 rounded-lg border border-[var(--border)] p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_6rem_7rem]">
                <Field label="Role">
                  <input
                    className={inputCls}
                    maxLength={160}
                    value={r.title}
                    onChange={(e) => setRole(r.key, { title: e.target.value })}
                    placeholder="e.g. Sales Executive"
                  />
                </Field>
                <Field label="Vacancies">
                  <input
                    className={inputCls}
                    type="number"
                    min={1}
                    max={MAX_VACANCIES}
                    value={r.vacancies}
                    onChange={(e) => setRole(r.key, { vacancies: e.target.value })}
                  />
                </Field>
                <Field label="Candidates">
                  <input
                    className={inputCls}
                    type="number"
                    min={1}
                    max={rule.max}
                    value={r.profiles}
                    onChange={(e) =>
                      setRole(r.key, { profiles: e.target.value, profilesTouched: true })
                    }
                  />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <Field label="CTC band">
                  <select
                    className={inputCls}
                    value={r.ctcBand}
                    onChange={(e) => setRole(r.key, { ctcBand: e.target.value as CtcBandKey | '' })}
                  >
                    <option value="">Not set</option>
                    {CTC_BANDS.map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Level">
                  <select
                    className={inputCls}
                    value={r.level}
                    onChange={(e) =>
                      setRole(r.key, { level: e.target.value as AssistedHiringLevel | '' })
                    }
                  >
                    <option value="">Not set</option>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_LABEL[l]}
                      </option>
                    ))}
                  </select>
                </Field>
                {roles.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${r.title || 'this role'}`}
                    onClick={() => setRoles((list) => list.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <Field label="What to look for (optional)">
                <textarea
                  className={textareaCls}
                  rows={2}
                  maxLength={5000}
                  value={r.requirementText}
                  onChange={(e) => setRole(r.key, { requirementText: e.target.value })}
                />
              </Field>
            </div>
          ))}
          {roles.length < MAX_ROLES && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() =>
                setRoles((list) => [
                  ...list,
                  {
                    key: Math.max(0, ...list.map((x) => x.key)) + 1,
                    title: '',
                    vacancies: '1',
                    level: '',
                    ctcBand: '',
                    profiles: String(suggestedProfiles(1, rule)),
                    profilesTouched: false,
                    requirementText: '',
                  },
                ])
              }
            >
              Add a role
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Valid for (days)" hint={`Left empty: ${defaultDays} days (Settings)`}>
            <input
              className={inputCls}
              type="number"
              min={1}
              max={60}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              placeholder={String(defaultDays)}
            />
          </Field>
        </div>
        <Switch
          label="Assign it to me"
          description="You become the specialist the company sees."
          checked={assignToMe}
          onChange={(e) => setAssignToMe(e.target.checked)}
        />
      </div>
    </Modal>
  );
}
