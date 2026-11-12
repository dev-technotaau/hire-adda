'use client';

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, Check, FileText, Sparkles, Upload } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import ServerAutoSuggest from '@/components/ui/ServerAutoSuggest';
import { showToast } from '@/components/ui/Toast';
import {
  CountTabs,
  Field,
  Loading,
  Notice,
  SearchBox,
  errMsg,
  inputCls,
  textareaCls,
  useDebounced,
} from '@/components/super-admin/external-jobs/ui';
import { cn } from '@/lib/utils';
import {
  assistedHiringService,
  type AssistedProfileInput,
  type AssistedStaffProfile,
  type AssistedStaffRequest,
} from '@/services/assisted-hiring.service';
import { SA_ASSISTED_KEY } from '@/hooks/use-assisted-hiring';

/**
 * Building the shortlist: Hire Adda candidates (suggested from the brief or
 * searched), the off-platform CV library, or a candidate entered by hand
 * with their CV. Nothing here reaches the company until it is delivered.
 */

const CV_ACCEPT =
  '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CV_MAX_BYTES = 10 * 1024 * 1024;

/** A CV file chosen in the browser, checked before upload (the API checks again). */
function checkCv(file: File | null): string | null {
  if (!file) return null;
  if (file.size > CV_MAX_BYTES) return 'The CV must be 10 MB or smaller';
  if (!/\.(pdf|docx?)$/i.test(file.name)) return 'The CV must be a PDF or Word file';
  return null;
}

interface ProfileForm {
  candidateName: string;
  candidateHeadline: string;
  candidateExperience: string;
  candidateLocation: string;
  candidateSkills: string[];
  currentCompany: string;
  expectedCtc: string;
  noticePeriod: string;
  candidateEmail: string;
  candidatePhone: string;
  resumeUrl: string;
  notes: string;
}

const EMPTY: ProfileForm = {
  candidateName: '',
  candidateHeadline: '',
  candidateExperience: '',
  candidateLocation: '',
  candidateSkills: [],
  currentCompany: '',
  expectedCtc: '',
  noticePeriod: '',
  candidateEmail: '',
  candidatePhone: '',
  resumeUrl: '',
  notes: '',
};

const fromProfile = (p: AssistedStaffProfile): ProfileForm => ({
  candidateName: p.candidateName,
  candidateHeadline: p.candidateHeadline ?? '',
  candidateExperience: p.candidateExperience ?? '',
  candidateLocation: p.candidateLocation ?? '',
  candidateSkills: p.candidateSkills,
  currentCompany: p.currentCompany ?? '',
  expectedCtc: p.expectedCtc ?? '',
  noticePeriod: p.noticePeriod ?? '',
  candidateEmail: p.candidateEmail ?? '',
  candidatePhone: p.candidatePhone ?? '',
  resumeUrl: p.resumeUrl ?? '',
  notes: p.notes ?? '',
});

const toInput = (f: ProfileForm): AssistedProfileInput => ({
  candidateName: f.candidateName.trim(),
  candidateHeadline: f.candidateHeadline.trim() || null,
  candidateExperience: f.candidateExperience.trim() || null,
  candidateLocation: f.candidateLocation.trim() || null,
  candidateSkills: f.candidateSkills,
  currentCompany: f.currentCompany.trim() || null,
  expectedCtc: f.expectedCtc.trim() || null,
  noticePeriod: f.noticePeriod.trim() || null,
  candidateEmail: f.candidateEmail.trim() || null,
  candidatePhone: f.candidatePhone.trim() || null,
  resumeUrl: f.resumeUrl.trim() || null,
  notes: f.notes.trim() || null,
});

function validate(f: ProfileForm, file: File | null): string | null {
  if (!f.candidateName.trim()) return "Enter the candidate's name";
  if (f.candidateEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.candidateEmail.trim())) {
    return 'Enter a valid email';
  }
  if (f.resumeUrl.trim() && !/^https:\/\//i.test(f.resumeUrl.trim())) {
    return 'The CV link must start with https://';
  }
  return checkCv(file);
}

/** The editable details of a profile (by hand, or editing before delivery). */
function ProfileFields({
  form,
  set,
  lockedIdentity,
}: {
  form: ProfileForm;
  set: <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => void;
  /** A Hire Adda candidate: their contact details come from their account */
  lockedIdentity?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input
            className={inputCls}
            maxLength={120}
            value={form.candidateName}
            onChange={(e) => set('candidateName', e.target.value)}
          />
        </Field>
        <Field label="Headline">
          <input
            className={inputCls}
            maxLength={200}
            value={form.candidateHeadline}
            onChange={(e) => set('candidateHeadline', e.target.value)}
            placeholder="e.g. Backend engineer, fintech"
          />
        </Field>
        <Field label="Experience">
          <input
            className={inputCls}
            maxLength={80}
            value={form.candidateExperience}
            onChange={(e) => set('candidateExperience', e.target.value)}
            placeholder="e.g. 6 years"
          />
        </Field>
        <Field label="Location">
          <input
            className={inputCls}
            maxLength={120}
            value={form.candidateLocation}
            onChange={(e) => set('candidateLocation', e.target.value)}
          />
        </Field>
        <Field label="Current company">
          <input
            className={inputCls}
            maxLength={120}
            value={form.currentCompany}
            onChange={(e) => set('currentCompany', e.target.value)}
          />
        </Field>
        <Field label="Expected CTC">
          <input
            className={inputCls}
            maxLength={80}
            value={form.expectedCtc}
            onChange={(e) => set('expectedCtc', e.target.value)}
            placeholder="e.g. ₹18 LPA"
          />
        </Field>
        <Field label="Notice period">
          <input
            className={inputCls}
            maxLength={60}
            value={form.noticePeriod}
            onChange={(e) => set('noticePeriod', e.target.value)}
          />
        </Field>
        {!lockedIdentity && (
          <Field label="CV link (optional)" hint="Only if the CV is not uploaded.">
            <input
              className={inputCls}
              maxLength={500}
              value={form.resumeUrl}
              onChange={(e) => set('resumeUrl', e.target.value)}
              placeholder="https://…"
            />
          </Field>
        )}
        <Field
          label="Email"
          hint={
            lockedIdentity ? 'Their account email is unlocked for the company anyway.' : undefined
          }
        >
          <input
            className={inputCls}
            type="email"
            maxLength={254}
            value={form.candidateEmail}
            onChange={(e) => set('candidateEmail', e.target.value)}
          />
        </Field>
        <Field label="Phone">
          <input
            className={inputCls}
            maxLength={20}
            value={form.candidatePhone}
            onChange={(e) => set('candidatePhone', e.target.value)}
          />
        </Field>
      </div>
      <ServerAutoSuggest
        label="Skills"
        multiple
        allowCreate
        maxSelections={30}
        category="skill"
        inputSize="sm"
        value={form.candidateSkills}
        onChange={(v) => set('candidateSkills', v as string[])}
      />
      <Field label="Why they fit" hint="The company reads this with the profile.">
        <textarea
          className={textareaCls}
          rows={3}
          maxLength={2000}
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          placeholder="Strengths against the brief, availability, what they are looking for…"
        />
      </Field>
    </div>
  );
}

function CvPicker({
  file,
  onFile,
  current,
}: {
  file: File | null;
  onFile: (f: File | null) => void;
  current?: string | null;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="rounded-lg border border-dashed border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center gap-3">
        <FileText className="h-5 w-5 text-[var(--text-muted)]" />
        <div className="min-w-0 flex-1 text-sm">
          {file ? (
            <span className="text-[var(--text)]">{file.name}</span>
          ) : current ? (
            <span className="text-[var(--text)]">{current}</span>
          ) : (
            <span className="text-[var(--text-muted)]">No CV file</span>
          )}
          <span className="block text-xs text-[var(--text-muted)]">
            PDF or Word, up to 10 MB. Kept private; the company downloads it stamped with Hire
            Adda&apos;s mark.
          </span>
        </div>
        <input
          ref={ref}
          type="file"
          accept={CV_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            const problem = checkCv(f);
            if (problem) showToast.error(problem);
            else onFile(f);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Upload className="h-4 w-4" />}
          onClick={() => ref.current?.click()}
        >
          {file || current ? 'Replace' : 'Choose file'}
        </Button>
        {file && (
          <Button size="sm" variant="ghost" onClick={() => onFile(null)}>
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}

// ── Add ───────────────────────────────────────────────────────────────

type AddTab = 'platform' | 'library' | 'manual';

export function AddProfileModal({
  req,
  onClose,
  onAdded,
  canLibrary,
}: {
  req: AssistedStaffRequest;
  onClose: () => void;
  /** Something was added (refresh the request) */
  onAdded: () => void;
  canLibrary: boolean;
}) {
  const [tab, setTab] = useState<AddTab>('platform');
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const room = req.limits.maxProfiles - req.counts.total;

  const add = async (key: string, input: AssistedProfileInput, name: string) => {
    setBusy(key);
    try {
      await assistedHiringService.superAdmin.addProfile(req.id, input);
      setAdded((a) => [...a, key]);
      onAdded();
      showToast.success(`${name} added to the shortlist`);
    } catch (e) {
      showToast.error(errMsg(e, 'Not added'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Add to the shortlist" size="xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CountTabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'platform', label: 'Hire Adda candidates' },
              ...(canLibrary ? [{ key: 'library' as const, label: 'CV library' }] : []),
              { key: 'manual', label: 'Enter by hand' },
            ]}
          />
          <span className={cn('text-xs', room <= 0 ? 'text-red-600' : 'text-[var(--text-muted)]')}>
            {req.counts.total} of {req.limits.maxProfiles} on the shortlist
          </span>
        </div>
        {room <= 0 ? (
          <Notice tone="warning">
            The shortlist is full. Remove a profile that hasn&apos;t been delivered to add another.
          </Notice>
        ) : tab === 'platform' ? (
          <PlatformTab req={req} added={added} busy={busy} onAdd={add} />
        ) : tab === 'library' ? (
          <LibraryTab added={added} busy={busy} onAdd={add} />
        ) : (
          <ManualTab req={req} onClose={onClose} onAdded={onAdded} />
        )}
      </div>
    </Modal>
  );
}

type OnAdd = (key: string, input: AssistedProfileInput, name: string) => void;

function PlatformTab({
  req,
  added,
  busy,
  onAdd,
}: {
  req: AssistedStaffRequest;
  added: string[];
  busy: string | null;
  onAdd: OnAdd;
}) {
  const [q, setQ] = useState('');
  const [suggest, setSuggest] = useState(true);
  const search = useDebounced(q.trim());
  const hits = useQuery({
    queryKey: [...SA_ASSISTED_KEY, 'candidates', req.id, search, suggest],
    queryFn: () => assistedHiringService.superAdmin.candidates(req.id, search, suggest),
  });
  const list = hits.data ?? [];
  const company = req.company?.name ?? 'this company';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder="Name, email, role, company or a skill"
          className="w-full sm:w-96"
        />
        <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <input
            type="checkbox"
            className="accent-primary h-4 w-4"
            checked={suggest}
            onChange={(e) => setSuggest(e.target.checked)}
          />
          Match the brief&apos;s skills
        </label>
      </div>
      {!search && suggest && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <Sparkles className="h-3.5 w-3.5" /> Suggested from the brief
          {req.brief.preferredSkills.length
            ? `: ${req.brief.preferredSkills.slice(0, 6).join(', ')}`
            : ' (its role, as no skills are listed)'}
        </p>
      )}
      {hits.isLoading && <Loading />}
      {hits.error && <Notice tone="error">{errMsg(hits.error)}</Notice>}
      {!hits.isLoading && list.length === 0 && (
        <p className="py-6 text-center text-sm text-[var(--text-muted)]">No candidates found.</p>
      )}
      <ul className="max-h-[28rem] space-y-2 overflow-auto pr-1" data-lenis-prevent>
        {list.map((c) => {
          const isAdded = c.alreadyAdded || added.includes(c.userId);
          return (
            <li
              key={c.userId}
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--text)]">
                  {c.name}
                  {c.headline && (
                    <span className="font-normal text-[var(--text-secondary)]">
                      {' '}
                      · {c.headline}
                    </span>
                  )}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {[
                    c.experience,
                    c.location,
                    c.currentCompany,
                    c.noticePeriod && `Notice: ${c.noticePeriod}`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || c.email}
                </p>
                {c.skills.length > 0 && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {c.skills.join(', ')}
                    {c.matchingSkills > 0 && (
                      <span className="ml-1 font-medium text-emerald-700">
                        ({c.matchingSkills} from the brief)
                      </span>
                    )}
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {c.hasCv ? (
                    <Badge variant="success" size="sm">
                      CV on file
                    </Badge>
                  ) : (
                    <Badge variant="warning" size="sm">
                      No CV
                    </Badge>
                  )}
                  {c.blocksCompany && (
                    <Badge variant="error" size="sm">
                      <Ban className="mr-1 h-3 w-3" /> Asked not to be shown to {company}
                    </Badge>
                  )}
                  {c.hiddenFromEmployers && !c.blocksCompany && (
                    <Badge variant="error" size="sm">
                      <Ban className="mr-1 h-3 w-3" /> Hidden from employers (private, or resume
                      search off)
                    </Badge>
                  )}
                </div>
              </div>
              <Button
                size="sm"
                variant={isAdded ? 'ghost' : 'outline'}
                disabled={isAdded || c.blocksCompany || c.hiddenFromEmployers || busy !== null}
                isLoading={busy === c.userId}
                leftIcon={isAdded ? <Check className="h-4 w-4" /> : undefined}
                onClick={() => onAdd(c.userId, { candidateUserId: c.userId }, c.name)}
              >
                {isAdded ? 'On the shortlist' : 'Add'}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LibraryTab({
  added,
  busy,
  onAdd,
}: {
  added: string[];
  busy: string | null;
  onAdd: OnAdd;
}) {
  const [q, setQ] = useState('');
  const [resumeFor, setResumeFor] = useState<Record<string, string>>({});
  const search = useDebounced(q.trim());
  const hits = useQuery({
    queryKey: [...SA_ASSISTED_KEY, 'library', search],
    queryFn: () => assistedHiringService.superAdmin.library(search),
  });
  const list = hits.data ?? [];
  return (
    <div className="space-y-3">
      <SearchBox
        value={q}
        onChange={setQ}
        placeholder="Name, email, headline or tag"
        className="w-full sm:w-96"
      />
      <p className="text-xs text-[var(--text-muted)]">
        CVs collected outside the platform (Resume watermark → off-platform). The chosen CV is
        delivered stamped, like every other.
      </p>
      {hits.isLoading && <Loading />}
      {hits.error && <Notice tone="error">{errMsg(hits.error)}</Notice>}
      {!hits.isLoading && list.length === 0 && (
        <p className="py-6 text-center text-sm text-[var(--text-muted)]">
          Nothing in the library matches.
        </p>
      )}
      <ul className="max-h-[28rem] space-y-2 overflow-auto pr-1" data-lenis-prevent>
        {list.map((c) => {
          const isAdded = added.includes(c.id);
          const chosen = resumeFor[c.id] ?? c.resumes[0]?.id ?? '';
          return (
            <li
              key={c.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--text)]">
                  {c.name}
                  {c.headline && (
                    <span className="font-normal text-[var(--text-secondary)]">
                      {' '}
                      · {c.headline}
                    </span>
                  )}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {[c.email, c.phone, c.source].filter(Boolean).join(' · ') || '—'}
                </p>
                {c.tags.length > 0 && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">{c.tags.join(', ')}</p>
                )}
                {c.resumes.length > 1 && (
                  <select
                    className={cn(inputCls, 'mt-2 h-8 max-w-sm text-xs')}
                    value={chosen}
                    onChange={(e) => setResumeFor((m) => ({ ...m, [c.id]: e.target.value }))}
                    aria-label={`CV to deliver for ${c.name}`}
                  >
                    {c.resumes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.originalName}
                        {r.isPrimary ? ' (primary)' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {c.resumes.length === 0 && (
                  <Badge variant="warning" size="sm" className="mt-1">
                    No CV
                  </Badge>
                )}
              </div>
              <Button
                size="sm"
                variant={isAdded ? 'ghost' : 'outline'}
                disabled={isAdded || busy !== null}
                isLoading={busy === c.id}
                leftIcon={isAdded ? <Check className="h-4 w-4" /> : undefined}
                onClick={() =>
                  onAdd(
                    c.id,
                    { offPlatformCandidateId: c.id, offPlatformResumeId: chosen || null },
                    c.name,
                  )
                }
              >
                {isAdded ? 'On the shortlist' : 'Add'}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ManualTab({
  req,
  onClose,
  onAdded,
}: {
  req: AssistedStaffRequest;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [form, setForm] = useState<ProfileForm>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    const problem = validate(form, file);
    if (problem) return showToast.error(problem);
    setSaving(true);
    try {
      const created = await assistedHiringService.superAdmin.addProfile(req.id, toInput(form));
      if (file) {
        try {
          await assistedHiringService.superAdmin.uploadCv(created.id, file);
        } catch (e) {
          showToast.error(errMsg(e, 'The profile was added, but its CV was not uploaded'));
          onAdded();
          onClose();
          return;
        }
      }
      onAdded();
      showToast.success(`${form.candidateName.trim()} added to the shortlist`);
      onClose();
    } catch (e) {
      showToast.error(errMsg(e, 'Not added'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <ProfileFields form={form} set={set} />
      <CvPicker file={file} onFile={setFile} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} isLoading={saving}>
          Add to the shortlist
        </Button>
      </div>
    </div>
  );
}

// ── Edit ──────────────────────────────────────────────────────────────

const CV_SOURCE_LABEL: Record<NonNullable<AssistedStaffProfile['cvSource']>, string> = {
  UPLOAD: 'Uploaded',
  LIBRARY: 'From the CV library',
  CANDIDATE: "The candidate's CV on Hire Adda",
  LINK: 'A link',
};

export function EditProfileModal({
  profile,
  onClose,
  onSaved,
}: {
  profile: AssistedStaffProfile;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ProfileForm>(() => fromProfile(profile));
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const fromAccount = Boolean(profile.candidateUserId);

  const submit = async () => {
    const problem = validate(form, file);
    if (problem) return showToast.error(problem);
    setSaving(true);
    try {
      const input = toInput(form);
      if (fromAccount) delete input.resumeUrl;
      await assistedHiringService.superAdmin.updateProfile(profile.id, input);
      if (file) await assistedHiringService.superAdmin.uploadCv(profile.id, file);
      onSaved();
      showToast.success('Profile saved');
      onClose();
    } catch (e) {
      showToast.error(errMsg(e, 'Not saved'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Edit ${profile.candidateName}`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={saving}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {profile.blocksCompany && (
          <Notice tone="error">
            <AlertTriangle className="mr-1 inline h-4 w-4" />
            This candidate has asked not to be shown to this company. Remove them from the
            shortlist; they can&apos;t be delivered.
          </Notice>
        )}
        {profile.hiddenFromEmployers && !profile.blocksCompany && (
          <Notice tone="error">
            <AlertTriangle className="mr-1 inline h-4 w-4" />
            This candidate has since hidden their profile from employers (made it private, or turned
            off resume search). Remove them from the shortlist; they can&apos;t be delivered.
          </Notice>
        )}
        <ProfileFields form={form} set={set} lockedIdentity={fromAccount} />
        <div>
          <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
            CV{profile.cvSource ? `: ${CV_SOURCE_LABEL[profile.cvSource]}` : ''}
          </p>
          <CvPicker
            file={file}
            onFile={setFile}
            current={
              profile.cvSource === 'UPLOAD'
                ? profile.resumeFileName
                : profile.cvSource
                  ? CV_SOURCE_LABEL[profile.cvSource]
                  : null
            }
          />
          {profile.cvSource && profile.cvSource !== 'UPLOAD' && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              An uploaded file takes the place of this CV.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
