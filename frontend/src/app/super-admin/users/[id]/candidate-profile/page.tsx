'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  Bell,
  BookOpen,
  Briefcase,
  Code,
  EyeOff,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  Heart,
  Info,
  Languages,
  Palette,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import Tooltip from '@/components/ui/Tooltip';
import Skeleton from '@/components/ui/Skeleton';
import Switch from '@/components/ui/Switch';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/ui/Toast';
import PersonalSection from '@/components/profile/PersonalSection';
import ExperienceSection from '@/components/profile/ExperienceSection';
import EducationSection from '@/components/profile/EducationSection';
import SkillsSection from '@/components/profile/SkillsSection';
import CertificationsSection from '@/components/profile/CertificationsSection';
import ProjectsSection from '@/components/profile/ProjectsSection';
import LanguagesSection from '@/components/profile/LanguagesSection';
import PreferencesSection from '@/components/profile/PreferencesSection';
import SocialSection from '@/components/profile/SocialSection';
import PublicationsSection from '@/components/profile/PublicationsSection';
import AwardsSection from '@/components/profile/AwardsSection';
import CoursesSection from '@/components/profile/CoursesSection';
import MembershipsSection from '@/components/profile/MembershipsSection';
import VolunteeringSection from '@/components/profile/VolunteeringSection';
import InterestsSection from '@/components/profile/InterestsSection';
import { adminService } from '@/services/admin.service';
import StaffAnonymousSwitch, {
  staffAnonymousKey,
} from '@/components/super-admin/StaffAnonymousSwitch';
import CareerStageCard, {
  type CareerStageChange,
} from '@/components/candidate/career/CareerStageCard';
import { careerStage, type CareerStageInput } from '@/lib/career-stage';
import { candidateProfilePayload, candidateProfileToForm } from '@/lib/candidate-profile-form';
import { formatFileSize, formatRelativeDate } from '@/lib/utils';
import { FILE_LIMITS, QUERY_KEYS } from '@/constants/config';
import { RESUME_FILE_ACCEPT } from '@/lib/upload-accept';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import type { CandidateProfile, UpdateCandidateRequest } from '@/types/candidate';
import type { ApiError } from '@/types/api';

/**
 * Staff editing a candidate's profile for them (12 Nov 2026): every section
 * of the candidate's own profile page, their resume, and the visibility and
 * notification settings they keep on the same record. Same components, same
 * load and save shapes (lib/candidate-profile-form) and the same API rules
 * (super-admin …/candidate-profile/full calls the candidate's own service).
 */

type Section =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'projects'
  | 'publications'
  | 'awards'
  | 'courses'
  | 'memberships'
  | 'volunteering'
  | 'interests'
  | 'languages'
  | 'resume'
  | 'preferences'
  | 'social'
  | 'visibility';

const SECTIONS: { key: Section; label: string; icon: React.ElementType }[] = [
  { key: 'personal', label: 'Personal Info', icon: User },
  { key: 'experience', label: 'Experience', icon: Briefcase },
  { key: 'education', label: 'Education', icon: GraduationCap },
  { key: 'skills', label: 'Skills', icon: Code },
  { key: 'certifications', label: 'Certifications', icon: Award },
  { key: 'projects', label: 'Projects', icon: FolderKanban },
  { key: 'publications', label: 'Publications & Patents', icon: BookOpen },
  { key: 'awards', label: 'Awards', icon: Trophy },
  { key: 'courses', label: 'Courses & Tests', icon: GraduationCap },
  { key: 'memberships', label: 'Memberships', icon: Users },
  { key: 'volunteering', label: 'Volunteering & Refs', icon: Heart },
  { key: 'interests', label: 'Interests & Hobbies', icon: Palette },
  { key: 'languages', label: 'Languages', icon: Languages },
  { key: 'resume', label: 'Resume', icon: FileText },
  { key: 'preferences', label: 'Preferences', icon: Settings },
  { key: 'social', label: 'Social Links', icon: Globe },
  { key: 'visibility', label: 'Visibility & Notifications', icon: Bell },
];

/** Settings → Privacy and Notifications, on the same profile record */
interface CandidateSettings {
  profileVisibility: 'EMPLOYERS' | 'PRIVATE';
  resumeSearchable: boolean;
  notificationPreferences: Record<string, unknown>;
}

type ProfileWithSettings = CandidateProfile & {
  profileVisibility?: 'EMPLOYERS' | 'PRIVATE' | null;
  resumeSearchable?: boolean | null;
  notificationPreferences?: Record<string, unknown> | null;
};

const NOTIFICATION_CHANNELS: { key: string; label: string; description: string }[] = [
  {
    key: 'emailNotifications',
    label: 'Email',
    description: 'Job alerts, application updates and messages',
  },
  { key: 'smsNotifications', label: 'SMS', description: 'Important alerts as text messages' },
  { key: 'whatsappNotifications', label: 'WhatsApp', description: 'Notifications on WhatsApp' },
  {
    key: 'inAppNotifications',
    label: 'In-app pop-ups',
    description: 'A pop-up while they use Hire Adda (the bell keeps everything)',
  },
  {
    key: 'webPushNotifications',
    label: 'Browser notifications',
    description: 'Alerts from their browser, even when Hire Adda is closed',
  },
];

function settingsOf(profile: ProfileWithSettings): CandidateSettings {
  return {
    profileVisibility: profile.profileVisibility === 'PRIVATE' ? 'PRIVATE' : 'EMPLOYERS',
    resumeSearchable: profile.resumeSearchable ?? true,
    notificationPreferences: { ...(profile.notificationPreferences ?? {}) },
  };
}

export default function SuperAdminCandidateProfileEditorPage() {
  const params = useParams();
  const userId = params.id as string;
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canPhoto = can(PERM.USERS_CANDIDATES_PROFILE_AVATAR);
  const queryKey = ['admin', 'candidate-profile-full', userId];

  const [activeSection, setActiveSection] = useState<Section>('personal');
  const [form, setForm] = useState<UpdateCandidateRequest>({});
  const [settings, setSettings] = useState<CandidateSettings | null>(null);
  const [dirty, setDirtyState] = useState(false);
  // Read by the load effect: a refetch (after a photo or resume upload) must
  // not throw away edits that aren't saved yet
  const dirtyRef = useRef(false);
  const setDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirtyState(value);
  };
  const initialRef = useRef('');
  const [resumeToDelete, setResumeToDelete] = useState<'uploaded' | 'generated' | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => adminService.getCandidateProfileFull(userId),
    enabled: !!userId,
  });
  const profile = data?.data as ProfileWithSettings | undefined;
  const contactHidden = Boolean(data?.meta?.contactHidden);

  useEffect(() => {
    if (!profile || dirtyRef.current) return;
    queueMicrotask(() => {
      const nextForm = candidateProfileToForm(profile);
      const nextSettings = settingsOf(profile);
      initialRef.current = JSON.stringify({ form: nextForm, settings: nextSettings });
      setForm(nextForm);
      setSettings(nextSettings);
      dirtyRef.current = false;
      setDirtyState(false);
    });
  }, [profile]);

  const markDirty = (nextForm: UpdateCandidateRequest, nextSettings: CandidateSettings | null) =>
    setDirty(JSON.stringify({ form: nextForm, settings: nextSettings }) !== initialRef.current);

  const updateField = <K extends keyof UpdateCandidateRequest>(
    key: K,
    value: UpdateCandidateRequest[K],
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      markDirty(next, settings);
      return next;
    });
  };

  const updateSettings = (patch: Partial<CandidateSettings>) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      markDirty(form, next);
      return next;
    });
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });
    // Whether the anonymous profile is for them follows their career stage
    queryClient.invalidateQueries({ queryKey: staffAnonymousKey(userId) });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      // The name lives on the account
      const firstName = form.firstName?.trim() ?? '';
      const lastName = form.lastName?.trim() ?? '';
      if (
        firstName &&
        lastName &&
        (firstName !== (profile?.user?.firstName ?? '') ||
          lastName !== (profile?.user?.lastName ?? ''))
      ) {
        await adminService.updateUserProfile(userId, { firstName, lastName });
      }
      return adminService.updateCandidateProfileFull(userId, {
        ...candidateProfilePayload(form),
        ...(settings
          ? {
              profileVisibility: settings.profileVisibility,
              resumeSearchable: settings.resumeSearchable,
              // The whole object goes back (it holds the digest settings too)
              notificationPreferences:
                settings.notificationPreferences as UpdateCandidateRequest['notificationPreferences'],
            }
          : {}),
      });
    },
    onSuccess: () => {
      showToast.success('Candidate profile saved');
      setDirty(false);
      refresh();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'Failed to save the profile');
    },
  });

  const resumeUpload = useMutation({
    mutationFn: (file: File) => adminService.uploadCandidateResume(userId, file),
    onSuccess: () => {
      showToast.success('Resume uploaded');
      refresh();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'Failed to upload the resume');
    },
  });

  const resumeDelete = useMutation({
    mutationFn: (type: 'uploaded' | 'generated') =>
      adminService.deleteCandidateResume(userId, type),
    onSuccess: () => {
      showToast.success('Resume deleted');
      setResumeToDelete(null);
      refresh();
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'Failed to delete the resume');
    },
  });

  const handleResumeFile = (file: File | undefined) => {
    if (!file) return;
    const allowed = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    if (!allowed.includes(file.type)) {
      showToast.error('Choose a PDF, DOC or DOCX file');
      return;
    }
    if (file.size > FILE_LIMITS.RESUME_MAX_SIZE) {
      showToast.error(`The resume must be under ${formatFileSize(FILE_LIMITS.RESUME_MAX_SIZE)}`);
      return;
    }
    resumeUpload.mutate(file);
  };

  const photo = canPhoto
    ? {
        upload: async (file: File) => {
          await adminService.uploadCandidatePhoto(userId, file);
          refresh();
        },
        remove: async () => {
          await adminService.removeCandidatePhoto(userId);
          refresh();
        },
      }
    : undefined;

  const name =
    [profile?.user?.firstName, profile?.user?.lastName].filter(Boolean).join(' ') || 'Candidate';

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.USERS_CANDIDATES_PROFILE_EDIT}
    >
      <div className="space-y-6">
        <Link
          href={ROUTES.SUPER_ADMIN.USER_DETAIL(userId)}
          className="hover:text-primary inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to the account
        </Link>

        {isLoading ? (
          <div className="space-y-6">
            <Skeleton variant="rect" height={60} />
            <div className="grid gap-6 lg:grid-cols-4">
              <Skeleton variant="rect" height={300} />
              <div className="lg:col-span-3">
                <Skeleton variant="text" lines={10} />
              </div>
            </div>
          </div>
        ) : error || !profile ? (
          <Card>
            <p className="text-sm text-[var(--text-secondary)]">
              {(error as unknown as ApiError | null)?.message ||
                'This account has no candidate profile to edit.'}
            </p>
          </Card>
        ) : (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold text-[var(--text)]">Edit candidate profile</h1>
                <p className="mt-1 text-sm break-words text-[var(--text-muted)]">
                  {name}
                  {profile.user?.email ? ` · ${profile.user.email}` : ''}
                </p>
              </div>
              <Button
                onClick={() => saveMutation.mutate()}
                isLoading={saveMutation.isPending}
                disabled={!dirty}
                tooltip="Save every change to this candidate's profile"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save Changes
              </Button>
            </div>

            <div className="border-primary-100 bg-primary-50 flex gap-3 rounded-xl border p-4 text-sm text-[var(--text-secondary)]">
              <ShieldCheck className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p>
                You&apos;re editing {name}&apos;s profile for them: everything here is what they see
                and edit on their own profile page, and it follows the same rules. Your changes are
                recorded in the audit log under your name.
                {contactHidden &&
                  ' Their phone numbers and email addresses are hidden from you and stay as they are.'}
              </p>
            </div>

            {/* Their anonymous profile (EP4): saves at once, apart from Save Changes */}
            <StaffAnonymousSwitch userId={userId} />

            {/* The career stage, as on the candidate's own page (27 Nov 2026):
                changed here, kept when the profile is saved */}
            {profile && (
              <CareerStageCard
                profile={{ ...(profile as CareerStageInput), ...(form as CareerStageInput) }}
                onChange={async (next: CareerStageChange) => {
                  updateField(
                    'experienceLevel',
                    next.experienceLevel as UpdateCandidateRequest['experienceLevel'],
                  );
                  if (next.experienceYears !== undefined) {
                    updateField('experienceYears', next.experienceYears);
                  }
                  if (next.workStatus) {
                    updateField(
                      'workStatus',
                      next.workStatus as UpdateCandidateRequest['workStatus'],
                    );
                  }
                  showToast.info('Career stage changed: save the profile to keep it.');
                  return true;
                }}
              />
            )}

            <div className="grid gap-6 lg:grid-cols-4">
              <div className="lg:col-span-1">
                <Card padding="sm">
                  <nav className="space-y-1" aria-label="Profile sections">
                    {SECTIONS.map(({ key, label, icon: Icon }) => (
                      <Tooltip key={key} content={`Go to ${label}`} className="w-full">
                        <button
                          type="button"
                          onClick={() => setActiveSection(key)}
                          aria-current={activeSection === key ? 'true' : undefined}
                          className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                            activeSection === key
                              ? 'bg-primary-light text-primary'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {label}
                        </button>
                      </Tooltip>
                    ))}
                  </nav>
                </Card>
              </div>

              <div className="min-w-0 space-y-6 lg:col-span-3">
                {activeSection === 'personal' && (
                  <PersonalSection
                    form={form}
                    updateField={updateField}
                    profile={profile}
                    photo={photo}
                  />
                )}
                {activeSection === 'experience' && (
                  <ExperienceSection
                    form={form}
                    updateField={updateField}
                    fresher={
                      careerStage(form as CareerStageInput).stage === 'FRESHER' &&
                      careerStage(form as CareerStageInput).set
                    }
                    onSwitchStage={() =>
                      document
                        .getElementById('career-stage')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  />
                )}
                {activeSection === 'education' && (
                  <EducationSection form={form} updateField={updateField} />
                )}
                {activeSection === 'skills' && (
                  <SkillsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'certifications' && (
                  <CertificationsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'projects' && (
                  <ProjectsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'publications' && (
                  <PublicationsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'awards' && (
                  <AwardsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'courses' && (
                  <CoursesSection form={form} updateField={updateField} />
                )}
                {activeSection === 'memberships' && (
                  <MembershipsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'volunteering' && (
                  <VolunteeringSection form={form} updateField={updateField} />
                )}
                {activeSection === 'interests' && (
                  <InterestsSection form={form} updateField={updateField} />
                )}
                {activeSection === 'languages' && (
                  <LanguagesSection form={form} updateField={updateField} />
                )}
                {activeSection === 'preferences' && (
                  <PreferencesSection form={form} updateField={updateField} />
                )}
                {activeSection === 'social' && (
                  <SocialSection form={form} updateField={updateField} />
                )}

                {activeSection === 'resume' && (
                  <Card
                    header={<h2 className="text-lg font-semibold text-[var(--text)]">Resume</h2>}
                  >
                    <div className="space-y-4">
                      <ResumeRow
                        title="Uploaded resume"
                        name={profile.resumeOriginalName}
                        detail={[
                          profile.resumeSize ? formatFileSize(profile.resumeSize) : null,
                          profile.resumeUploadedAt
                            ? `uploaded ${formatRelativeDate(profile.resumeUploadedAt)}`
                            : null,
                        ]}
                        present={Boolean(profile.resume)}
                        onDelete={() => setResumeToDelete('uploaded')}
                      />
                      <ResumeRow
                        title="Resume made with the resume builder"
                        name={profile.generatedResumeUrl ? 'Generated resume' : null}
                        detail={[
                          profile.generatedResumeAt
                            ? `made ${formatRelativeDate(profile.generatedResumeAt)}`
                            : null,
                        ]}
                        present={Boolean(profile.generatedResumeUrl)}
                        onDelete={() => setResumeToDelete('generated')}
                      />
                      <div className="space-y-1.5">
                        <FileUpload
                          label={profile.resume ? 'Replace resume' : 'Upload resume'}
                          accept={RESUME_FILE_ACCEPT}
                          maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                          hint={resumeUpload.isPending ? 'Uploading…' : 'PDF, DOC or DOCX'}
                          disabled={resumeUpload.isPending}
                          onDrop={(files) => handleResumeFile(files[0])}
                        />
                        <p className="text-xs text-[var(--text-muted)]">
                          It becomes their profile resume, as if they uploaded it.
                        </p>
                      </div>
                    </div>
                  </Card>
                )}

                {activeSection === 'visibility' && settings && (
                  <>
                    <Card
                      header={
                        <h2 className="text-lg font-semibold text-[var(--text)]">
                          Who can see the profile
                        </h2>
                      }
                    >
                      <div className="space-y-3">
                        {(
                          [
                            {
                              value: 'EMPLOYERS',
                              label: 'Employers on Hire Adda',
                              description:
                                'Employers with the CV database can find and view the profile, except the companies on their blocked list',
                              icon: Users,
                            },
                            {
                              value: 'PRIVATE',
                              label: 'Only employers they apply to',
                              description:
                                "Hidden from employers' searches and suggestions; only the companies they apply to can see it",
                              icon: EyeOff,
                            },
                          ] as const
                        ).map((option) => (
                          <label
                            key={option.value}
                            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors ${
                              settings.profileVisibility === option.value
                                ? 'border-primary bg-primary-50'
                                : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="profile-visibility"
                              className="text-primary mt-1"
                              checked={settings.profileVisibility === option.value}
                              onChange={() => updateSettings({ profileVisibility: option.value })}
                            />
                            <option.icon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-[var(--text)]">
                                {option.label}
                              </span>
                              <span className="block text-xs text-[var(--text-muted)]">
                                {option.description}
                              </span>
                            </span>
                          </label>
                        ))}
                        <div className="rounded-lg border border-[var(--border)] p-4">
                          <Switch
                            id="resume-searchable"
                            label="Employers can search the resume"
                            description="Their resume text counts in employers' CV database searches"
                            checked={settings.resumeSearchable}
                            onChange={() =>
                              updateSettings({ resumeSearchable: !settings.resumeSearchable })
                            }
                          />
                        </div>
                      </div>
                    </Card>

                    <Card
                      header={
                        <h2 className="text-lg font-semibold text-[var(--text)]">
                          Notification channels
                        </h2>
                      }
                    >
                      <div className="space-y-4">
                        {NOTIFICATION_CHANNELS.map((channel) => (
                          <Switch
                            key={channel.key}
                            id={`notify-${channel.key}`}
                            label={channel.label}
                            description={channel.description}
                            checked={settings.notificationPreferences[channel.key] !== false}
                            onChange={() =>
                              updateSettings({
                                notificationPreferences: {
                                  ...settings.notificationPreferences,
                                  [channel.key]:
                                    settings.notificationPreferences[channel.key] === false,
                                },
                              })
                            }
                          />
                        ))}
                        <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                          Security and account notices always go out, whatever these say. Their
                          digest settings are kept as they are.
                        </p>
                      </div>
                    </Card>
                  </>
                )}

                <div className="flex justify-end">
                  <Button
                    onClick={() => saveMutation.mutate()}
                    isLoading={saveMutation.isPending}
                    disabled={!dirty}
                    tooltip="Save every change to this candidate's profile"
                  >
                    <Save className="mr-1.5 h-4 w-4" /> Save Changes
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        <ConfirmDialog
          isOpen={resumeToDelete !== null}
          onClose={() => setResumeToDelete(null)}
          onConfirm={() => resumeToDelete && resumeDelete.mutate(resumeToDelete)}
          title="Delete this resume?"
          message={`This deletes ${name}'s ${
            resumeToDelete === 'generated' ? 'generated' : 'uploaded'
          } resume from their profile. It can't be undone.`}
          confirmLabel="Delete"
          isLoading={resumeDelete.isPending}
        />
      </div>
    </DashboardLayout>
  );
}

/** One of the candidate's resume files: what it is, and Delete */
function ResumeRow({
  title,
  name,
  detail,
  present,
  onDelete,
}: {
  title: string;
  name: string | null | undefined;
  detail: Array<string | null>;
  present: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] p-4">
      <FileText className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden />
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
          {title}
        </p>
        <p className="mt-0.5 text-sm break-words text-[var(--text)]">
          {present ? name || 'Resume' : 'None'}
        </p>
        {present && detail.some(Boolean) && (
          <p className="text-xs text-[var(--text-muted)]">{detail.filter(Boolean).join(' · ')}</p>
        )}
      </div>
      {present && (
        <Button
          variant="outline"
          size="sm"
          onClick={onDelete}
          className="text-error ml-auto"
          tooltip="Delete this resume from their profile"
        >
          <Trash2 className="mr-1.5 h-4 w-4" /> Delete
        </Button>
      )}
    </div>
  );
}
