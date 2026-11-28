'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowLeft, Headphones, Send } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Input from '@/components/ui/Input';
import Select, { type SelectOption } from '@/components/ui/Select';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import CurrencySelect from '@/components/ui/CurrencySelect';
import RichTextEditor from '@/components/ui/RichTextEditor';
import { showToast } from '@/components/ui/Toast';
import CompanySelector from '@/components/super-admin/CompanySelector';
import {
  superAdminJobService,
  type SuperAdminCompanyOption,
} from '@/services/super-admin-jobs.service';
import {
  assistedHiringService,
  type AssistedStaffRequest,
} from '@/services/assisted-hiring.service';
import { saRequestKey } from '@/hooks/use-assisted-hiring';
import { useSkillsForTitle } from '@/hooks/use-suggestions';
import { usePermissions } from '@/hooks/use-permissions';
import { useListHref } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { JOB_TYPE_LABELS, WORK_MODE_LABELS, EDUCATION_LEVEL_LABELS } from '@/constants/enums';
import { checkNumber, saveErrorMessage } from '@/lib/form-fields';
import type { CreateJobRequest } from '@/types/job';

const toOptions = (labels: Record<string, string>): SelectOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
const jobTypeOptions = toOptions(JOB_TYPE_LABELS);
const workModeOptions = toOptions(WORK_MODE_LABELS);
const educationOptions = toOptions(EDUCATION_LEVEL_LABELS);

/**
 * Super-admin QUICK job poster — a deliberately small ~10-field form for fast
 * posting on behalf of a company. After posting, the admin is taken to the
 * full edit page where every remaining field is available. Uses the exact
 * same custom UI components as the employer post/edit pages (no native
 * selects).
 *
 * `?assistedHiring=<request id>` posts the role of an Assisted Hiring
 * request: its company and brief fill the form, and the new job is linked
 * to the request. With `&role=<role id>` (27 Nov 2026: a request hires for
 * one or more roles) that role's brief fills it and the job links to it.
 */
export default function SuperAdminNewJobPage() {
  const params = useSearchParams();
  const assistedId = params.get('assistedHiring');
  const roleParam = params.get('role');
  const { can } = usePermissions();
  const assisted = useQuery({
    queryKey: saRequestKey(assistedId ?? ''),
    queryFn: () => assistedHiringService.superAdmin.detail(assistedId!),
    enabled: Boolean(assistedId) && can(PERM.ASSISTED_HIRING_VIEW),
    retry: false,
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="jobs.authoring.create"
    >
      {assistedId && assisted.isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <QuickPostForm
          key={`${assisted.data?.id ?? 'blank'}-${roleParam ?? ''}`}
          assisted={assisted.data ?? null}
          roleId={roleParam}
        />
      )}
    </DashboardLayout>
  );
}

/** Plain text as editor HTML: escaped, blank lines between paragraphs. */
const textToHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map(
      (para) =>
        `<p>${para
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/\n/g, '<br>')}</p>`,
    )
    .join('');

/** The job types a role's employment type maps to (the same words) */
const JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE', 'TEMPORARY'];

function QuickPostForm({
  assisted,
  roleId,
}: {
  assisted: AssistedStaffRequest | null;
  /** The request's role the job is for (its only one when left out) */
  roleId?: string | null;
}) {
  const router = useRouter();
  // "Back to Jobs" returns to the list as it was left
  const jobsHref = useListHref(ROUTES.SUPER_ADMIN.JOBS);
  const brief = assisted?.brief;
  const role =
    assisted?.roles.find((r) => r.id === roleId) ??
    (assisted?.roles.length === 1 ? assisted.roles[0] : undefined);
  const [company, setCompany] = useState<SuperAdminCompanyOption | null>(
    assisted?.company
      ? {
          id: assisted.company.id,
          companyName: assisted.company.name,
          logo: assisted.company.logo,
          city: null,
          state: null,
          isVerified: assisted.company.verified,
          ownerEmail: assisted.company.owner?.email ?? null,
        }
      : null,
  );
  const [companyError, setCompanyError] = useState('');
  const [form, setForm] = useState<CreateJobRequest>(
    (role
      ? {
          // The role's own brief (27 Nov 2026)
          title: role.title || brief?.roleTitle || '',
          description: role.brief.requirementText ? textToHtml(role.brief.requirementText) : '',
          location: role.brief.locations[0] ?? '',
          type:
            role.brief.employmentType && JOB_TYPES.includes(role.brief.employmentType)
              ? role.brief.employmentType
              : 'FULL_TIME',
          currency: 'INR',
          experienceMin: role.brief.experienceMin ?? 0,
          ...(role.brief.experienceMax !== null ? { experienceMax: role.brief.experienceMax } : {}),
          numberOfOpenings: Math.max(1, role.vacancies),
          skillsRequired: [
            ...new Set([...role.brief.mustHaveSkills, ...role.brief.niceToHaveSkills]),
          ],
        }
      : {
          title: brief?.roleTitle ?? '',
          description: brief?.requirementText ? textToHtml(brief.requirementText) : '',
          location: brief?.preferredLocation ?? '',
          type: 'FULL_TIME',
          currency: 'INR',
          experienceMin: 0,
          // Required on create since the API started refusing jobs without it;
          // this form never sent it, so every quick post failed validation.
          numberOfOpenings: 1,
          skillsRequired: brief?.preferredSkills ?? [],
        }) as CreateJobRequest,
  );

  const set = <K extends keyof CreateJobRequest>(key: K, value: CreateJobRequest[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // The skills jobs with this title ask for most, first in the skills list
  const titleSkills = useSkillsForTitle(form.title);

  const mutation = useMutation({
    mutationFn: () => superAdminJobService.createJob(company!.id, form),
    onSuccess: async (res) => {
      const id = res.data?.id;
      // Posted for the request's company: link it to the request
      if (id && assisted?.company && company?.id === assisted.company.id) {
        try {
          await assistedHiringService.superAdmin.linkJob(assisted.id, id, role?.id);
          showToast.success(
            `Job posted and linked to ${assisted.reference ?? 'the request'}${role && assisted.roles.length > 1 ? ` (${role.title})` : ''}.`,
          );
        } catch (err) {
          showToast.error(saveErrorMessage(err, 'Job posted, but not linked to the request'));
        }
      } else {
        showToast.success('Job posted — opening it so you can fill in every detail.');
      }
      router.push(id ? ROUTES.SUPER_ADMIN.JOB_EDIT(id) : ROUTES.SUPER_ADMIN.JOBS);
    },
    onError: (err) => {
      // Names the field the API refused instead of a bare "Validation failed".
      showToast.error(saveErrorMessage(err, 'Failed to post job'));
    },
  });

  // Checks the API's rules for a new job (backend createJobSchema) before
  // posting, so a mistake gets a clear message instead of "Validation failed".
  const submit = () => {
    if (!company) {
      setCompanyError('Please select a company to post for');
      return;
    }
    const title = form.title?.trim() ?? '';
    if (!title) return showToast.error('Designation / job title is required');
    if (title.length < 3 || title.length > 200)
      return showToast.error('Designation / job title must be 3 to 200 characters');
    if (!form.description?.trim() || form.description.replace(/<[^>]*>/g, '').trim().length < 10)
      return showToast.error('A job description (min 10 characters) is required');
    if (!form.location?.trim()) return showToast.error('Location is required');
    if (!form.skillsRequired || form.skillsRequired.length === 0)
      return showToast.error('Add at least one required skill');
    if (form.numberOfOpenings === undefined)
      return showToast.error('Number of openings is required');
    const numberError =
      checkNumber('Number of openings', form.numberOfOpenings, { min: 1, int: true }) ??
      checkNumber('Min experience', form.experienceMin, { min: 0, int: true }) ??
      checkNumber('Max experience', form.experienceMax, { min: 0, int: true }) ??
      checkNumber('Min age', form.ageMin, { min: 18, max: 65, int: true }) ??
      checkNumber('Max age', form.ageMax, { min: 18, max: 65, int: true });
    if (numberError) return showToast.error(numberError);
    if (form.ageMin && form.ageMax && form.ageMin > form.ageMax)
      return showToast.error('Min age must not be more than max age');
    if (form.salaryMin !== undefined && form.salaryMin <= 0)
      return showToast.error('Min salary must be more than 0');
    if (form.salaryMax !== undefined && form.salaryMax <= 0)
      return showToast.error('Max salary must be more than 0');
    mutation.mutate();
  };

  return (
    <div className="space-y-6">
      <Link
        href={assisted ? ROUTES.SUPER_ADMIN.ASSISTED_HIRING_DETAIL(assisted.id) : jobsHref}
        className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {assisted ? `Back to ${assisted.reference ?? 'the request'}` : 'Back to Jobs'}
      </Link>

      {assisted && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <Headphones className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Posting for Assisted Hiring {assisted.reference ?? ''}
            {assisted.company ? ` (${assisted.company.name})` : ''}. The brief filled the form; when
            you post, the job is linked to the request and the company is told.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Post a Job</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Quick-post on behalf of a company. After posting you can open the listing to fill in
            every remaining field.
          </p>
        </div>
        <Button
          leftIcon={<Send className="h-4 w-4" />}
          onClick={submit}
          isLoading={mutation.isPending}
        >
          Post Job
        </Button>
      </div>

      {/* Company & Role */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Company &amp; Role</h2>
        <div className="space-y-4">
          <CompanySelector
            value={company}
            onChange={(c) => {
              setCompany(c);
              setCompanyError('');
            }}
            error={companyError}
          />
          <ServerSuggestionInput
            category="job_title"
            label="Designation / Job Title"
            required
            value={form.title || ''}
            onChange={(v) => set('title', v)}
            placeholder="e.g. Senior Software Engineer"
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Select
              label="Job Type"
              options={jobTypeOptions}
              value={form.type || ''}
              onChange={(v) => set('type', v as CreateJobRequest['type'])}
              // A job always has a type; clearing it sent '' and the API
              // refused it.
              clearable={false}
            />
            <Select
              label="Work Mode"
              options={workModeOptions}
              value={form.workMode || ''}
              // A cleared dropdown gives '', which the API refuses; omit it.
              onChange={(v) => set('workMode', (v || undefined) as CreateJobRequest['workMode'])}
              placeholder="Select work mode"
              clearable
            />
            <Input
              label="Number of Openings"
              type="number"
              min={1}
              required
              value={form.numberOfOpenings ?? ''}
              onChange={(e) =>
                set('numberOfOpenings', e.target.value ? Number(e.target.value) : undefined)
              }
            />
          </div>
          <ServerAutoSuggest
            label="Location"
            value={form.location || ''}
            onChange={(v) => set('location', v as string)}
            category="location"
            allowCreate
          />
        </div>
      </Card>

      {/* Experience, qualification & age */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--text)]">
          Experience, Qualification &amp; Age
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Min Experience (years)"
            type="number"
            value={form.experienceMin ?? ''}
            onChange={(e) =>
              set('experienceMin', e.target.value ? Number(e.target.value) : undefined)
            }
          />
          <Input
            label="Max Experience (years)"
            type="number"
            value={form.experienceMax ?? ''}
            onChange={(e) =>
              set('experienceMax', e.target.value ? Number(e.target.value) : undefined)
            }
          />
          <Select
            label="Education Required"
            options={educationOptions}
            value={form.educationRequired || ''}
            // A cleared dropdown gives '', which the API refuses; omit it.
            onChange={(v) =>
              set('educationRequired', (v || undefined) as CreateJobRequest['educationRequired'])
            }
            placeholder="Any"
            clearable
          />
          <Input
            label="Min Age"
            type="number"
            value={form.ageMin ?? ''}
            onChange={(e) => set('ageMin', e.target.value ? Number(e.target.value) : undefined)}
          />
          <Input
            label="Max Age"
            type="number"
            value={form.ageMax ?? ''}
            onChange={(e) => set('ageMax', e.target.value ? Number(e.target.value) : undefined)}
          />
        </div>
      </Card>

      {/* Compensation */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--text)]">Compensation</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Min Salary"
            type="number"
            value={form.salaryMin ?? ''}
            onChange={(e) => set('salaryMin', e.target.value ? Number(e.target.value) : undefined)}
          />
          <Input
            label="Max Salary"
            type="number"
            value={form.salaryMax ?? ''}
            onChange={(e) => set('salaryMax', e.target.value ? Number(e.target.value) : undefined)}
          />
          <CurrencySelect
            label="Currency"
            value={form.currency || 'INR'}
            onChange={(v) => set('currency', v)}
          />
        </div>
      </Card>

      {/* Skills & description */}
      <Card>
        <h2 className="mb-4 text-base font-semibold text-[var(--text)]">
          Skills &amp; Description
        </h2>
        <div className="space-y-4">
          <ServerAutoSuggest
            label="Required Skills"
            contextual={titleSkills.skills}
            contextualLabel={
              form.title?.trim() ? `Often asked for in “${form.title.trim()}” jobs` : 'Suggested'
            }
            contextualLoading={titleSkills.isLoading}
            multiple
            allowCreate
            value={form.skillsRequired || []}
            onChange={(v) => set('skillsRequired', v as string[])}
            category="skill"
          />
          <RichTextEditor
            label="Job Description"
            required
            value={form.description || ''}
            onChange={(v) => set('description', v)}
            placeholder="Describe the role, responsibilities and what you're looking for…"
          />
        </div>
      </Card>

      <div className="flex justify-end">
        <Button
          leftIcon={<Send className="h-4 w-4" />}
          onClick={submit}
          isLoading={mutation.isPending}
        >
          Post Job
        </Button>
      </div>
    </div>
  );
}
