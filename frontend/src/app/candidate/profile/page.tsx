'use client';

import PayHint from '@/components/candidate/career/PayHint';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import {
  User,
  Briefcase,
  GraduationCap,
  Code,
  FileText,
  FileCheck,
  Globe,
  Save,
  Upload,
  Languages,
  Settings,
  Download,
  Eye,
  Calendar,
  Loader2,
  FolderKanban,
  Brain,
  Award,
  BookOpen,
  Trophy,
  Users,
  Heart,
  Palette,
  XCircle,
  AlertTriangle,
  ScanText,
  CircleCheckBig,
  FileUser,
  RefreshCw,
  CircleAlert,
} from 'lucide-react';
import Link from 'next/link';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import { confirmDialog } from '@/components/ui/dialog-service';
import { useCandidateBadge } from '@/hooks/use-candidate-badge';
import Button from '@/components/ui/Button';
import ProgressBar from '@/components/ui/ProgressBar';
import FileUpload from '@/components/ui/FileUpload';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import Tooltip from '@/components/ui/Tooltip';
import { candidateService } from '@/services/candidate.service';
import { authService } from '@/services/auth.service';
import { API } from '@/constants/api';
import { useFilePreview } from '@/hooks/use-file-preview';
import { openDocumentInNewTab, saveFile } from '@/lib/open-document';
import { formatFileSize } from '@/lib/utils';
import { getFileTypeBadge } from '@/utils/format';
import { QUERY_KEYS, FILE_LIMITS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/auth.store';
import type { UpdateCandidateRequest } from '@/types/candidate';
import type { ResumeCheck } from '@/types/resume-checkup';
import { candidateProfilePayload, candidateProfileToForm } from '@/lib/candidate-profile-form';
import type { ApiError } from '@/types/api';
import type { ParsedResumeData, ApplyableResumeFields } from '@/types/resume-parse';
import ResumeParseReview from '@/components/common/ResumeParseReview';
import ResumeDesignCard from '@/components/candidate/resume-builder/ResumeDesignCard';
import ResumeCheckup from '@/components/candidate/resume-builder/ResumeCheckup';
import { confirmBeforeGenerate } from '@/components/candidate/resume-builder/confirm-generate';
import {
  RESUME_PDFS_KEY,
  ResumePdfNotice,
  ResumePdfsCard,
  madeOn,
  useUpdatePdf,
} from '@/components/candidate/resume-builder/ResumePdfs';
import { resumeBuilderService } from '@/services/resume-builder.service';
import ResumeParseQuotaNote from '@/components/candidate/ResumeParseQuotaNote';
import { updateResumeParseQuota, useResumeParseQuota } from '@/hooks/use-resume-parse-quota';
import { isParseResultFresh, isResumeParseRefusal } from '@/lib/resume-parse';
import VerifiedBadge from '@/components/billing/VerifiedBadge';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { PremiumPriceLine } from '@/components/billing/plan-terms/PremiumOffer';
import { useEntitlements } from '@/hooks/use-entitlements';
import { ShieldCheck } from 'lucide-react';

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
import CareerStageCard, {
  type CareerStageChange,
} from '@/components/candidate/career/CareerStageCard';
import ProfileStrength from '@/components/candidate/career/ProfileStrength';
import { careerStage, type CareerStageInput } from '@/lib/career-stage';

type Section =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'projects'
  | 'languages'
  | 'resume'
  | 'preferences'
  | 'social'
  | 'publications'
  | 'awards'
  | 'courses'
  | 'memberships'
  | 'volunteering'
  | 'interests';

const sections: { key: Section; label: string; icon: React.ElementType }[] = [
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
];

/**
 * Scrolls to an element by id: a field is centred and gets the cursor, a card
 * comes to the top. False when it isn't on the page.
 */
/**
 * The sections in the order a candidate's stage needs them (27 Nov 2026): a
 * fresher's education, projects and internships first, their work history
 * named for what it holds; experienced candidates keep the order they had.
 */
const FRESHER_ORDER: Section[] = [
  'personal',
  'education',
  'projects',
  'experience',
  'skills',
  'certifications',
];

function sectionsFor(fresher: boolean): typeof sections {
  if (!fresher) return sections;
  const lead = FRESHER_ORDER.map((key) => sections.find((s) => s.key === key)!).map((s) =>
    s.key === 'experience' ? { ...s, label: 'Internships & experience' } : s,
  );
  return [...lead, ...sections.filter((s) => !FRESHER_ORDER.includes(s.key))];
}

function revealField(id: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  const field = el.matches('input, textarea, select, [contenteditable="true"]');
  el.scrollIntoView({ behavior: 'smooth', block: field ? 'center' : 'start' });
  if (field) el.focus({ preventScroll: true });
  return true;
}

/** What deleting a resume leaves alone (the backend keeps a file an application was sent with). */
const SENT_RESUMES_STAY = 'Applications you’ve already sent keep the resume they were sent with.';

export default function CandidateProfilePage() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  // A verified ID proves the account's name: renaming withdraws it (the API)
  const ownBadge = useCandidateBadge();
  const [activeSection, setActiveSection] = useState<Section>('personal');

  const handleSectionChange = (section: Section) => {
    setActiveSection(section);
    const url = new URL(window.location.href);
    url.searchParams.set('section', section);
    // A field asked for on arrival (?focus=) isn't asked for again on another section
    url.searchParams.delete('focus');
    window.history.replaceState({}, '', url.toString());
  };

  // A resume check: its section, then its field (the cursor in it), or the
  // top of the section when it has no one field
  const goToCheck = (check: ResumeCheck) => {
    handleSectionChange(check.section as Section);
    window.setTimeout(() => {
      if (check.focus && revealField(check.focus)) return;
      document
        .getElementById('profile-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  };

  const [form, setForm] = useState<UpdateCandidateRequest>({});
  const [formDirty, setFormDirty] = useState(false);
  const initialFormRef = useRef<string>('');
  const [resumeFile, setResumeFile] = useState<File[]>([]);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [resumeParsing, setResumeParsing] = useState(false);
  const [resumeParsePolling, setResumeParsePolling] = useState(false);
  // Server time the current parse started; polled data parsed before it is stale.
  const [parseStartedAt, setParseStartedAt] = useState<string | null>(null);
  const [parsedResumeData, setParsedResumeData] = useState<ParsedResumeData | null>(null);
  const [resumeParseApplied, setResumeParseApplied] = useState(false);
  // Applying parsed data saves the profile: how that save is going
  const [parseSaveState, setParseSaveState] = useState<'saving' | 'saved' | 'failed' | null>(null);
  // Monthly AI-parse allowance (1 free, 5 on Candidate Premium).
  const { quota: parseQuota } = useResumeParseQuota();
  const parseLimitReached = parseQuota?.remaining === 0;
  const [showUploadedResumePreview, setShowUploadedResumePreview] = useState(false);
  // The resume PDF shown opened in "Your resume PDFs" (a new one opens)
  const [previewPdf, setPreviewPdf] = useState<string | null>(null);
  const [showActiveResumePreview, setShowActiveResumePreview] = useState(false);

  const { data: profileData, isLoading } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PROFILE,
    queryFn: () => candidateService.getProfile(),
  });

  const { data: completenessData } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.COMPLETENESS,
    queryFn: () => candidateService.getCompleteness(),
  });

  const { data: readinessData } = useQuery({
    queryKey: [...QUERY_KEYS.CANDIDATES.PROFILE, 'resume-readiness'],
    queryFn: () => candidateService.getResumeReadiness(),
    enabled: activeSection === 'resume',
  });

  // Each version's PDF, and which one employers get (and whether it is out of date)
  const { data: pdfsData } = useQuery({
    queryKey: RESUME_PDFS_KEY,
    queryFn: () => resumeBuilderService.listPdfs(),
  });
  const pdfList = pdfsData?.data;
  const profileSource = pdfList?.profileResume ?? null;
  const generatedSource = profileSource?.kind === 'generated' ? profileSource : null;
  const updatePdf = useUpdatePdf();

  const profile = profileData?.data;
  // The profile resume's preview, fetched through the API while it is open:
  // the file is kept private (docs/r2-storage/PLAN.md)
  const activeResumePreview = useFilePreview(
    showActiveResumePreview && profile?.resume ? API.CANDIDATES.MY_RESUME_FILE : null,
    profile?.resume ?? '',
  );
  const completeness = completenessData?.data;
  // The career stage (27 Nov 2026; lib/career-stage.ts). Every section shows
  // for everyone: a fresher's work history holds their internships (it was
  // hidden from them, with the only control that changed the stage)
  const stage = careerStage((profile ?? {}) as CareerStageInput);
  const isFresher = stage.stage === 'FRESHER';
  // The order and names a chosen stage needs (an unchosen one keeps the usual)
  const visibleSections = sectionsFor(isFresher && stage.set);

  useEffect(() => {
    if (profile) {
      queueMicrotask(() => {
        const initial = candidateProfileToForm(profile);
        initialFormRef.current = JSON.stringify(initial);
        setFormDirty(false);
        setForm(initial);
      });
    }
  }, [profile]);

  // Deep-link: read ?section= and ?focus= query params
  useEffect(() => {
    const section = searchParams.get('section');
    if (section && sections.some((s) => s.key === section)) {
      queueMicrotask(() => setActiveSection(section as Section));
    }
  }, [searchParams]);

  useEffect(() => {
    const focus = searchParams.get('focus');
    if (focus) {
      const timer = setTimeout(() => revealField(focus), 150);
      return () => clearTimeout(timer);
    }
  }, [searchParams, activeSection]);

  const updateMutation = useMutation({
    mutationFn: (data: UpdateCandidateRequest) => candidateService.updateProfile(data),
    onSuccess: () => {
      setFormDirty(false);
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.COMPLETENESS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.DASHBOARD });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update profile');
    },
  });

  const resumeMutation = useMutation({
    mutationFn: (file: File) => candidateService.uploadResume(file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.COMPLETENESS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.DASHBOARD });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to upload resume');
    },
  });

  // The PDF in the candidate's default resume design (the Resume Builder's)
  const generateResumeMutation = useMutation({
    mutationFn: () => resumeBuilderService.generate(),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      queryClient.invalidateQueries({ queryKey: ['candidate', 'resume-designs'] });
      setPreviewPdf(res.data?.url ?? null);
      showToast.success('Resume generated and saved!');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(
        error.code === 'PAYMENT_REQUIRED'
          ? 'Your resume design uses Premium options. Open the Resume Builder to switch them to free ones, or upgrade.'
          : error.message || 'Failed to generate resume',
      );
    },
  });

  const deleteResumeMutation = useMutation({
    mutationFn: (type: 'uploaded' | 'generated' | 'both' = 'both') =>
      candidateService.deleteResume(type),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE });
      setShowUploadedResumePreview(false);
      setPreviewPdf(null);
      setShowActiveResumePreview(false);
      showToast.success('Resume deleted successfully!');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to delete resume');
    },
  });

  const parseResumeMutation = useMutation({
    mutationFn: () => candidateService.parseResume(),
    onSuccess: (res) => {
      setParseStartedAt(res.data?.startedAt ?? null);
      setResumeParsePolling(true);
      updateResumeParseQuota(queryClient, res.data?.quota);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      if (isResumeParseRefusal(error.code)) {
        // Monthly limit reached, or a parse already running: say which.
        showToast.error(error.message);
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA });
      } else {
        showToast.error('Resume parsing failed. Please try again.');
      }
      setResumeParsing(false);
    },
  });

  const { data: polledParsedData } = useQuery({
    queryKey: [...QUERY_KEYS.CANDIDATES.PARSED_RESUME, 'upload-polling'],
    queryFn: () => candidateService.getParsedResumeData(),
    refetchInterval: resumeParsePolling ? 3000 : false,
    enabled: resumeParsePolling,
  });

  // Stop polling when this parse's data arrives (not an earlier parse's)
  useEffect(() => {
    if (resumeParsePolling && isParseResultFresh(polledParsedData?.data, parseStartedAt)) {
      queueMicrotask(() => {
        setParsedResumeData(polledParsedData?.data ?? null);
        setResumeParsePolling(false);
        setResumeParsing(false);
      });
    }
  }, [polledParsedData, resumeParsePolling, parseStartedAt]);

  // 60-second polling timeout
  useEffect(() => {
    if (!resumeParsePolling) return;
    const timeout = setTimeout(() => {
      setResumeParsePolling(false);
      setResumeParsing(false);
      // A parse that failed gives its allowance back; refresh the count.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA });
      showToast.error(
        'Resume parsing is taking longer than expected. Try again from the AI Parser section.',
      );
    }, 60000);
    return () => clearTimeout(timeout);
  }, [resumeParsePolling, queryClient]);

  const updateField = <K extends keyof UpdateCandidateRequest>(
    key: K,
    value: UpdateCandidateRequest[K],
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      setFormDirty(JSON.stringify(next) !== initialFormRef.current);
      return next;
    });
  };

  /**
   * Save the profile as given: the form, or the form with parsed resume data
   * just applied (that save can't wait for the state to update). Resolves
   * true once it saved; a failure has already been explained in a toast.
   */
  const saveProfile = async (
    data: UpdateCandidateRequest,
    successMessage = 'Profile updated successfully!',
  ): Promise<boolean> => {
    // Update name on the User model if changed
    const { user } = useAuthStore.getState();
    const nameChanged =
      data.firstName !== (user?.firstName || '') || data.lastName !== (user?.lastName || '');
    if (nameChanged && data.firstName?.trim() && data.lastName?.trim()) {
      // A different name (case, spacing and punctuation aside) withdraws a
      // verified ID: say so before it happens
      const key = (f?: string | null, l?: string | null) =>
        `${f ?? ''} ${l ?? ''}`
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .trim();
      if (
        ownBadge.idCheck === 'verified' &&
        key(data.firstName, data.lastName) !== key(user?.firstName, user?.lastName)
      ) {
        const ok = await confirmDialog({
          title: 'Change the name on your account?',
          message:
            'Your verified ID shows your current name. Changing it removes "ID verified" from your profile (and, with Candidate Premium, the Verified badge) until you verify your ID again.',
          confirmLabel: 'Change name',
          variant: 'warning',
        });
        if (!ok) return false;
      }
      try {
        const res = await authService.updateProfile({
          firstName: data.firstName.trim(),
          lastName: data.lastName.trim(),
        });
        if (res.data?.user) {
          const { user: signedIn, setUser } = useAuthStore.getState();
          setUser({ ...signedIn, ...res.data.user });
        }
        if (res.data?.idVerificationRemoved) {
          showToast.info('Your ID verification was removed because your name changed.');
          queryClient.invalidateQueries({ queryKey: QUERY_KEYS.VERIFICATIONS.MINE });
        }
      } catch (err) {
        const error = err as unknown as ApiError;
        showToast.error(error.message || 'Failed to update name');
        return false;
      }
    }

    // Update candidate profile
    const payload = candidateProfilePayload(data);
    try {
      await updateMutation.mutateAsync(payload);
      showToast.success(successMessage);
      return true;
    } catch {
      // The mutation's onError has said why
      return false;
    }
  };

  const handleSave = async () => {
    await saveProfile(form);
  };

  const handleUploadOnly = useCallback(async () => {
    if (resumeFile.length === 0) return;
    try {
      await resumeMutation.mutateAsync(resumeFile[0]);
      setResumeUploaded(true);
      showToast.success('Resume uploaded successfully!');
    } catch {
      // Error handled by mutation onError
    }
  }, [resumeFile, resumeMutation]);

  const handleUploadAndParse = useCallback(async () => {
    if (resumeFile.length === 0) return;
    setResumeParsing(true);
    setParsedResumeData(null);
    setResumeParseApplied(false);
    try {
      await resumeMutation.mutateAsync(resumeFile[0]);
      setResumeUploaded(true);
      parseResumeMutation.mutate();
    } catch {
      setResumeParsing(false);
    }
  }, [resumeFile, resumeMutation, parseResumeMutation]);

  const handleParseOnly = useCallback(() => {
    setResumeParsing(true);
    setParsedResumeData(null);
    setResumeParseApplied(false);
    parseResumeMutation.mutate();
  }, [parseResumeMutation]);

  /**
   * Parsed resume data onto the profile, and the profile saved straight
   * away (9 Nov 2026: candidates had to press Save after applying, and
   * many left without). The fields go into the form too, so a save that
   * fails leaves them there to correct and save.
   *
   * firstName/lastName are applied like every other field: they live on
   * the User record, and saveProfile sends a changed name there. (Sending
   * the name on its own here, as this once did, let a later Save put the
   * old name back.)
   */
  const applyParsedAndSave = async (fields: Partial<ApplyableResumeFields>): Promise<boolean> => {
    // ApplyableResumeFields keys match UpdateCandidateRequest keys 1:1
    const applied = Object.fromEntries(
      Object.entries(fields).filter(([, v]) => v !== undefined && v !== null),
    ) as Partial<UpdateCandidateRequest>;
    const next: UpdateCandidateRequest = { ...form, ...applied };
    setForm(next);
    setFormDirty(JSON.stringify(next) !== initialFormRef.current);
    setParseSaveState('saving');
    const saved = await saveProfile(next, 'Resume details added to your profile and saved.');
    setParseSaveState(saved ? 'saved' : 'failed');
    return saved;
  };

  const handleApplyParsedFields = (fields: Partial<ApplyableResumeFields>) => {
    setResumeParseApplied(true);
    void applyParsedAndSave(fields);
  };

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['CANDIDATE']}>
        <div className="space-y-6">
          <Skeleton variant="rect" height={60} />
          <div className="grid gap-6 lg:grid-cols-4">
            <Skeleton variant="rect" height={300} />
            <div className="lg:col-span-3">
              <Skeleton variant="text" lines={10} />
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <CandidateProfilePremiumBanner />
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-[var(--text)]">My Profile</h1>
              <VerifiedBadge isOwnProfile size="md" />
            </div>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Keep your profile updated to get better job matches
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={ROUTES.CANDIDATE.PROFILE_PREVIEW}>
              <Button variant="outline" tooltip="Preview your profile as an employer">
                <Eye className="mr-1.5 h-4 w-4" /> Preview as Employer
              </Button>
            </Link>
            <Button
              onClick={handleSave}
              isLoading={updateMutation.isPending}
              disabled={!formDirty}
              tooltip="Save all profile changes"
            >
              <Save className="mr-1.5 h-4 w-4" /> Save Changes
            </Button>
          </div>
        </div>

        {/* Completeness: version 2 (essentials for the career stage, extras apart) */}
        {completeness?.version === 2 &&
          (completeness.score < 100 ||
            (completeness.extras?.done ?? 0) < (completeness.extras?.total ?? 0)) && (
            <Card padding="sm">
              <ProfileStrength
                completeness={completeness}
                onGo={(section, focus) => {
                  handleSectionChange(section as Section);
                  if (focus) window.setTimeout(() => revealField(focus), 150);
                }}
              />
            </Card>
          )}

        {/* Completeness (an older API) */}
        {completeness && completeness.version !== 2 && completeness.score < 100 && (
          <Card padding="sm">
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-[var(--text)]">
                  Profile Completeness: {completeness.score}%
                </p>
                <ProgressBar
                  value={completeness.score}
                  color={
                    completeness.score >= 80
                      ? 'success'
                      : completeness.score >= 50
                        ? 'warning'
                        : 'error'
                  }
                  size="sm"
                  className="mt-2"
                />
                {completeness.sections.filter((s) => !s.completed).length > 0 && (
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    Missing:{' '}
                    {completeness.sections
                      .filter((s) => !s.completed)
                      .slice(0, 3)
                      .map((s) => s.name)
                      .join(', ')}
                    {completeness.sections.filter((s) => !s.completed).length > 3 &&
                      ` +${completeness.sections.filter((s) => !s.completed).length - 3} more`}
                  </p>
                )}
              </div>
            </div>
          </Card>
        )}

        {/* Employers get an out-of-date PDF: said right after a change */}
        {generatedSource?.upToDate === false && activeSection !== 'resume' && (
          <ResumePdfNotice
            source={generatedSource}
            onUpdate={(designId) => updatePdf.mutate(designId)}
            updating={updatePdf.isPending}
          />
        )}

        {/* The career stage: shown and changed here, always (27 Nov 2026) */}
        {profile && (
          <CareerStageCard
            profile={profile as CareerStageInput}
            saving={updateMutation.isPending}
            onChange={(next: CareerStageChange) =>
              saveProfile(
                { ...form, ...next } as UpdateCandidateRequest,
                next.experienceLevel === 'FRESHER'
                  ? 'You’re set up as a student or fresher'
                  : 'You’re set up as experienced',
              )
            }
          />
        )}

        <div className="grid gap-6 lg:grid-cols-4">
          {/* Sidebar Nav */}
          <div className="lg:col-span-1">
            <Card padding="sm">
              <nav className="space-y-1">
                {visibleSections.map(({ key, label, icon: Icon }) => (
                  <Tooltip key={key} content={`Go to ${label} section`} className="w-full">
                    <button
                      type="button"
                      onClick={() => handleSectionChange(key)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                        activeSection === key
                          ? 'bg-primary-light text-primary'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </button>
                  </Tooltip>
                ))}
              </nav>
            </Card>
          </div>

          {/* Content */}
          <div id="profile-section" className="scroll-mt-20 space-y-6 lg:col-span-3">
            {activeSection === 'personal' && (
              <PersonalSection form={form} updateField={updateField} profile={profile} />
            )}

            {activeSection === 'experience' && (
              <ExperienceSection
                form={form}
                updateField={updateField}
                // The fresher view once they chose it; until then the level is offered
                fresher={isFresher && stage.set}
                onSwitchStage={() => revealField('career-stage')}
                payHint={<PayHint />}
              />
            )}

            {activeSection === 'education' && (
              <EducationSection form={form} updateField={updateField} />
            )}

            {activeSection === 'skills' && <SkillsSection form={form} updateField={updateField} />}

            {activeSection === 'certifications' && (
              <CertificationsSection form={form} updateField={updateField} />
            )}

            {activeSection === 'projects' && (
              <ProjectsSection form={form} updateField={updateField} />
            )}

            {activeSection === 'publications' && (
              <PublicationsSection form={form} updateField={updateField} />
            )}

            {activeSection === 'awards' && <AwardsSection form={form} updateField={updateField} />}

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

            {activeSection === 'resume' && (
              <div className="space-y-6">
                {/* Active Profile Resume */}
                <Card
                  header={
                    <h2 className="text-lg font-semibold text-[var(--text)]">
                      Active Profile Resume
                    </h2>
                  }
                >
                  {profile?.resume ? (
                    (() => {
                      const isGenerated = profileSource
                        ? profileSource.kind === 'generated'
                        : profile.resume === profile.generatedResumeUrl;
                      const isPdf =
                        profile.resume.toLowerCase().endsWith('.pdf') ||
                        profile.resumeOriginalName?.toLowerCase().endsWith('.pdf');
                      return (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-start gap-4 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                            <div className="bg-primary/10 flex h-12 w-12 shrink-0 items-center justify-center rounded-lg">
                              {isGenerated ? (
                                <FileUser className="text-primary h-6 w-6" />
                              ) : (
                                <FileText className="text-primary h-6 w-6" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-sm font-semibold text-[var(--text)]">
                                  {profile.resumeOriginalName || 'Resume'}
                                </p>
                                <span
                                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    isGenerated
                                      ? 'border border-purple-200 bg-purple-50 text-purple-700'
                                      : 'border border-green-200 bg-green-50 text-green-700'
                                  }`}
                                >
                                  {isGenerated ? 'Generated' : 'Uploaded'}
                                </span>
                                {(() => {
                                  const badge = getFileTypeBadge(
                                    null,
                                    profile.resumeMimeType,
                                    profile.resumeOriginalName,
                                  );
                                  return (
                                    <span
                                      className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.color}`}
                                    >
                                      {badge.label}
                                    </span>
                                  );
                                })()}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                                {profile.resumeSize != null && (
                                  <>
                                    <span>{formatFileSize(profile.resumeSize)}</span>
                                    <span className="text-[var(--border)]">|</span>
                                  </>
                                )}
                                <div className="flex items-center gap-1">
                                  <Calendar className="h-3.5 w-3.5" />
                                  <span>
                                    {isGenerated ? 'Made' : 'Uploaded'}{' '}
                                    {(() => {
                                      const dateStr = isGenerated
                                        ? (generatedSource?.at ?? profile.generatedResumeAt)
                                        : profile.resumeUploadedAt || profile.updatedAt;
                                      return dateStr
                                        ? new Date(dateStr).toLocaleDateString('en-IN', {
                                            day: 'numeric',
                                            month: 'short',
                                            year: 'numeric',
                                          })
                                        : 'N/A';
                                    })()}
                                  </span>
                                </div>
                                {generatedSource && (
                                  <span>
                                    From your “{generatedSource.name}” resume
                                    {generatedSource.designId ? ' version' : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-2">
                              {isPdf ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setShowActiveResumePreview((prev) => !prev)}
                                  tooltip={
                                    showActiveResumePreview
                                      ? 'Hide resume preview'
                                      : 'Preview your resume'
                                  }
                                >
                                  <Eye className="mr-1.5 h-4 w-4" />{' '}
                                  {showActiveResumePreview ? 'Hide Preview' : 'Preview'}
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    // Through the API (kept private); a file the
                                    // browser can't show, a Word file, is saved
                                    openDocumentInNewTab(() =>
                                      candidateService.getMyResumeFile(),
                                    ).catch((e: unknown) =>
                                      showToast.error(
                                        (e as ApiError)?.message ||
                                          'Your resume couldn’t be opened',
                                      ),
                                    )
                                  }
                                  tooltip="Preview your resume"
                                >
                                  <Eye className="mr-1.5 h-4 w-4" /> Preview
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={async () => {
                                  try {
                                    const file = await candidateService.getMyResumeFile();
                                    saveFile(
                                      file,
                                      (file instanceof File && file.name) ||
                                        profile.resumeOriginalName ||
                                        'resume.pdf',
                                    );
                                  } catch (e) {
                                    showToast.error(
                                      (e as ApiError)?.message ||
                                        'Your resume couldn’t be downloaded',
                                    );
                                  }
                                }}
                                tooltip="Download your resume"
                              >
                                <Download className="mr-1.5 h-4 w-4" /> Download
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={async () => {
                                  // A generated PDF comes off the profile and stays in
                                  // the list; an uploaded file is deleted
                                  const confirmed = await confirmDialog({
                                    title: isGenerated
                                      ? 'Remove from your profile'
                                      : 'Delete resume',
                                    message: isGenerated
                                      ? `Your profile won’t have a resume until you choose one. The PDF stays in “Your resume PDFs” below. ${SENT_RESUMES_STAY}`
                                      : `Are you sure you want to delete your resume? This action cannot be undone. ${SENT_RESUMES_STAY}`,
                                    confirmLabel: isGenerated ? 'Remove' : 'Delete',
                                    variant: 'danger',
                                  });
                                  if (confirmed) deleteResumeMutation.mutate('uploaded');
                                }}
                                disabled={deleteResumeMutation.isPending}
                                className="text-red-700 hover:bg-red-50 hover:text-red-800"
                                tooltip={
                                  isGenerated
                                    ? 'Take this PDF off your profile (it stays in your PDFs)'
                                    : 'Delete this resume'
                                }
                              >
                                <XCircle className="mr-1.5 h-4 w-4" />{' '}
                                {isGenerated ? 'Remove' : 'Delete'}
                              </Button>
                            </div>
                          </div>

                          {/* Employers get it, and it's out of date: made again here */}
                          {generatedSource?.upToDate === false && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                              <span className="flex min-w-0 items-start gap-2">
                                <CircleAlert
                                  className="mt-0.5 h-4 w-4 flex-none text-amber-700"
                                  aria-hidden="true"
                                />
                                <span className="min-w-0">
                                  Out of date: made on {madeOn(generatedSource.at)}, before your
                                  latest changes. Employers get this one until you update it.
                                </span>
                              </span>
                              {generatedSource.designId && (
                                <Button
                                  size="sm"
                                  onClick={() => updatePdf.mutate(generatedSource.designId!)}
                                  isLoading={updatePdf.isPending}
                                  leftIcon={<RefreshCw className="h-4 w-4" />}
                                  tooltip="Make the PDF again from your profile as it is now"
                                >
                                  Update PDF
                                </Button>
                              )}
                            </div>
                          )}

                          {/* Inline PDF Preview (fetched through the API) */}
                          {isPdf && showActiveResumePreview && (
                            <div className="overflow-hidden rounded-lg border border-[var(--border)]">
                              {activeResumePreview.url ? (
                                <iframe
                                  src={activeResumePreview.url}
                                  title="Active Resume Preview"
                                  className="w-full border-0"
                                  style={{ height: '600px' }}
                                />
                              ) : (
                                <p
                                  role="status"
                                  className="flex items-center justify-center px-4 text-center text-sm text-[var(--text-muted)]"
                                  style={{ height: '600px' }}
                                >
                                  {activeResumePreview.failed
                                    ? 'Your resume couldn’t be shown here. Use Download instead.'
                                    : 'Loading the preview…'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] py-10">
                      <FileText className="mb-3 h-10 w-10 text-[var(--text-muted)]" />
                      <p className="text-sm font-medium text-[var(--text)]">
                        No resume uploaded yet
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Upload a resume or generate one from your profile data
                      </p>
                    </div>
                  )}
                </Card>

                {/* AI resume-parsing counter for both parse entry points below
                    (Upload & Parse here, the AI Resume Parser card after it). */}
                <ResumeParseQuotaNote quota={parseQuota} />

                {/* Upload / Replace Resume — 3-state UI */}
                <Card
                  id="upload-resume"
                  header={
                    <div className="flex items-center gap-3">
                      <div className="bg-primary-light flex h-9 w-9 items-center justify-center rounded-lg">
                        <Upload className="text-primary h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold text-[var(--text)]">Upload Resume</h2>
                        <p className="text-sm text-[var(--text-muted)]">
                          Upload your resume and optionally let AI extract your details
                        </p>
                      </div>
                    </div>
                  }
                >
                  <div className="space-y-4">
                    {/* State A: No file selected, not just uploaded */}
                    {!resumeUploaded && resumeFile.length === 0 && (
                      <>
                        <FileUpload
                          label="Resume (PDF, DOC, DOCX)"
                          accept={{
                            'application/pdf': ['.pdf'],
                            'application/msword': ['.doc'],
                            'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
                              ['.docx'],
                          }}
                          maxSize={FILE_LIMITS.RESUME_MAX_SIZE}
                          onDrop={(files) => {
                            setResumeFile(files);
                            setResumeUploaded(false);
                            setParsedResumeData(null);
                            setResumeParseApplied(false);
                            setShowUploadedResumePreview(false);
                          }}
                          files={resumeFile}
                          onRemove={() => {
                            setResumeFile([]);
                            setResumeUploaded(false);
                            setParsedResumeData(null);
                            setResumeParseApplied(false);
                            setShowUploadedResumePreview(false);
                          }}
                          disabled={resumeMutation.isPending}
                        />
                        <p className="text-xs text-[var(--text-muted)]">
                          Max 5MB. Accepted formats: PDF, DOC, DOCX
                        </p>
                      </>
                    )}

                    {/* State B: File selected, not yet uploaded */}
                    {!resumeUploaded &&
                      resumeFile.length > 0 &&
                      (() => {
                        const selectedFile = resumeFile[0];
                        const typeBadge = getFileTypeBadge(selectedFile);
                        return (
                          <>
                            {/* File info card */}
                            <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                              <FileText className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-[var(--text)]">
                                  {selectedFile.name}
                                </p>
                                <div className="mt-0.5 flex items-center gap-2">
                                  <span className="text-xs text-[var(--text-muted)]">
                                    {formatFileSize(selectedFile.size)}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${typeBadge.color}`}
                                  >
                                    {typeBadge.label}
                                  </span>
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setResumeFile([]);
                                  setParsedResumeData(null);
                                  setResumeParseApplied(false);
                                }}
                                tooltip="Remove selected file"
                              >
                                Remove
                              </Button>
                            </div>

                            {/* Action buttons */}
                            <div className="flex flex-wrap items-center gap-3">
                              <Button
                                onClick={handleUploadOnly}
                                isLoading={resumeMutation.isPending && !resumeParsing}
                                disabled={resumeParsing || resumeMutation.isPending}
                                tooltip="Upload resume without AI parsing"
                              >
                                <Upload className="mr-1.5 h-4 w-4" />
                                Upload Resume
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={handleUploadAndParse}
                                isLoading={resumeMutation.isPending && resumeParsing}
                                disabled={
                                  resumeParsing || resumeMutation.isPending || parseLimitReached
                                }
                                tooltip={
                                  parseLimitReached
                                    ? "This month's AI parses are used up"
                                    : 'Upload and extract details using AI'
                                }
                              >
                                <ScanText className="mr-1.5 h-4 w-4" />
                                Upload & Parse with AI
                              </Button>
                            </div>
                          </>
                        );
                      })()}

                    {/* State C: File uploaded */}
                    {resumeUploaded &&
                      (() => {
                        const selectedFile = resumeFile[0] ?? null;
                        const isPdf = selectedFile?.type === 'application/pdf';
                        const typeBadge = selectedFile ? getFileTypeBadge(selectedFile) : null;
                        return (
                          <>
                            {/* Green success card */}
                            <div className="flex flex-wrap items-start gap-4 rounded-lg border border-green-200 bg-green-50/50 p-4">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-green-100">
                                <FileCheck className="h-5 w-5 text-green-600" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="truncate text-sm font-semibold text-[var(--text)]">
                                    {selectedFile?.name || 'Resume'}
                                  </p>
                                  <span className="inline-flex items-center rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-[10px] font-medium text-green-700">
                                    Uploaded
                                  </span>
                                  {typeBadge && (
                                    <span
                                      className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${typeBadge.color}`}
                                    >
                                      {typeBadge.label}
                                    </span>
                                  )}
                                </div>
                                {selectedFile && (
                                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                    {formatFileSize(selectedFile.size)}
                                  </p>
                                )}
                              </div>
                              <div className="flex shrink-0 flex-wrap gap-2">
                                {isPdf && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setShowUploadedResumePreview((prev) => !prev)}
                                    tooltip={
                                      showUploadedResumePreview
                                        ? 'Hide resume preview'
                                        : 'Preview uploaded resume'
                                    }
                                  >
                                    <Eye className="mr-1.5 h-4 w-4" />
                                    {showUploadedResumePreview ? 'Hide' : 'Preview'}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setResumeFile([]);
                                    setResumeUploaded(false);
                                    setParsedResumeData(null);
                                    setResumeParseApplied(false);
                                    setResumeParsing(false);
                                    setShowUploadedResumePreview(false);
                                  }}
                                  tooltip="Replace with a different resume"
                                >
                                  Replace
                                </Button>
                              </div>
                            </div>

                            {/* Inline PDF preview */}
                            {isPdf && showUploadedResumePreview && selectedFile && (
                              <div className="overflow-hidden rounded-lg border border-[var(--border)]">
                                <iframe
                                  src={URL.createObjectURL(selectedFile)}
                                  title="Resume Preview"
                                  className="w-full border-0"
                                  style={{ height: '500px' }}
                                />
                              </div>
                            )}

                            {/* Parse with AI button (only if not yet parsed/applied) */}
                            {!resumeParsing && !parsedResumeData && !resumeParseApplied && (
                              <Button
                                variant="secondary"
                                onClick={handleParseOnly}
                                disabled={parseLimitReached}
                                tooltip={
                                  parseLimitReached
                                    ? "This month's AI parses are used up"
                                    : 'Extract profile details using AI'
                                }
                              >
                                <ScanText className="mr-1.5 h-4 w-4" />
                                Parse with AI
                              </Button>
                            )}

                            {/* Parsing spinner */}
                            {resumeParsing && !parsedResumeData && (
                              <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                                <div className="border-primary h-5 w-5 animate-spin rounded-full border-2 border-t-transparent" />
                                <div>
                                  <p className="text-sm font-medium text-[var(--text)]">
                                    AI is analyzing your resume...
                                  </p>
                                  <p className="text-xs text-[var(--text-muted)]">
                                    This usually takes 10-30 seconds
                                  </p>
                                </div>
                              </div>
                            )}

                            {/* Parsed data review */}
                            {parsedResumeData && !resumeParseApplied && (
                              <ResumeParseReview
                                parsedData={parsedResumeData}
                                onApplyFields={handleApplyParsedFields}
                                onCancel={() => setParsedResumeData(null)}
                                currentLevel={profile?.experienceLevel ?? null}
                              />
                            )}

                            {/* Applied: saved to the profile straight away */}
                            {resumeParseApplied && parseSaveState === 'saving' && (
                              <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                                <Loader2 className="text-primary h-5 w-5 animate-spin" />
                                <p className="text-sm font-medium text-[var(--text)]">
                                  Saving your resume details to your profile…
                                </p>
                              </div>
                            )}
                            {resumeParseApplied && parseSaveState === 'saved' && (
                              <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-4">
                                <CircleCheckBig className="h-5 w-5 text-green-600" />
                                <div>
                                  <p className="text-sm font-medium text-green-800">
                                    Resume details saved to your profile!
                                  </p>
                                  <p className="text-xs text-green-700">
                                    Look through each section: anything you change is saved with
                                    Save Changes.
                                  </p>
                                </div>
                              </div>
                            )}
                            {resumeParseApplied && parseSaveState === 'failed' && (
                              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4">
                                <AlertTriangle className="h-5 w-5 text-amber-600" />
                                <div>
                                  <p className="text-sm font-medium text-amber-800">
                                    Your resume details are in the form but weren&apos;t saved
                                  </p>
                                  <p className="text-xs text-amber-700">
                                    Check the fields the message pointed to, then click Save
                                    Changes.
                                  </p>
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                  </div>
                </Card>

                {/* AI Resume Parser — for parsing existing (already uploaded) resume */}
                {profile?.resume && !resumeUploaded && (
                  <div id="parse-resume">
                    <ResumeParserSection
                      onApplyFields={applyParsedAndSave}
                      currentLevel={profile?.experienceLevel ?? null}
                    />
                  </div>
                )}

                {/* Each resume version's PDF, and which one employers get */}
                {pdfList && (
                  <ResumePdfsCard
                    list={pdfList}
                    hasUploadedResume={
                      Boolean(profile?.resume) && profileSource?.kind === 'uploaded'
                    }
                    previewing={previewPdf}
                    onPreview={setPreviewPdf}
                  />
                )}

                {/* Generate Resume from Profile */}
                <Card
                  id="generate-resume"
                  header={
                    <h2 className="text-lg font-semibold text-[var(--text)]">Generate Resume</h2>
                  }
                >
                  <div className="space-y-4">
                    <p className="text-sm text-[var(--text-secondary)]">
                      Generate a professionally formatted PDF resume from your profile, in your
                      resume design. Choose the template, colours, sections and details in the
                      Resume Builder.
                    </p>

                    {/* What the resume has, and what would make it stronger */}
                    {readinessData?.data && (
                      <ResumeCheckup checkup={readinessData.data} onGo={goToCheck} />
                    )}

                    <ResumeDesignCard />

                    <Button
                      variant="outline"
                      onClick={async () => {
                        // Experienced, and no job on it: asked first, never blocked
                        if (await confirmBeforeGenerate(readinessData?.data?.checks)) {
                          generateResumeMutation.mutate();
                        }
                      }}
                      isLoading={generateResumeMutation.isPending}
                      disabled={readinessData?.data && !readinessData.data.canGenerate}
                      tooltip={
                        readinessData?.data && !readinessData.data.canGenerate
                          ? 'Add what the checkup marks as needed for your PDF first'
                          : 'Generate a PDF resume from your profile in your resume design'
                      }
                      // Button already renders the loading spinner when
                      // isLoading is true (and swaps it for leftIcon when
                      // idle). Don't render a manual Loader2 in children —
                      // that produced two spinners side-by-side.
                      leftIcon={<FileUser className="h-4 w-4" />}
                    >
                      {generateResumeMutation.isPending
                        ? 'Generating...'
                        : 'Generate Resume from Profile'}
                    </Button>
                    {readinessData?.data?.needs && (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {readinessData.data.needs}
                      </p>
                    )}
                  </div>
                </Card>
              </div>
            )}

            {activeSection === 'preferences' && (
              <PreferencesSection form={form} updateField={updateField} fresher={isFresher} />
            )}

            {activeSection === 'social' && <SocialSection form={form} updateField={updateField} />}

            {/* Save Button (bottom) */}
            <div className="flex justify-end">
              <Button
                onClick={handleSave}
                isLoading={updateMutation.isPending}
                disabled={!formDirty}
                tooltip="Save all profile changes"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save Changes
              </Button>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function ResumeParserSection({
  onApplyFields,
  currentLevel,
}: {
  /** Puts parsed resume data on the profile and saves it (the page's applyParsedAndSave) */
  onApplyFields: (fields: Partial<ApplyableResumeFields>) => Promise<boolean>;
  /** The profile's level: the review asks before a parse changes the career stage */
  currentLevel?: string | null;
}) {
  const queryClient = useQueryClient();
  const [polling, setPolling] = useState(false);
  // Server time the current parse started; polled data parsed before it is stale.
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [parsedData, setParsedData] = useState<ParsedResumeData | null>(null);
  const [showReview, setShowReview] = useState(false);
  // Monthly AI-parse allowance (1 free, 5 on Candidate Premium).
  const { quota } = useResumeParseQuota();
  const limitReached = quota?.remaining === 0;

  // Fetch existing parsed data on mount
  const { data: existingParsed } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.PARSED_RESUME,
    queryFn: () => candidateService.getParsedResumeData(),
  });

  // Poll for parsed data after triggering parse
  const { data: polledParsed } = useQuery({
    queryKey: [...QUERY_KEYS.CANDIDATES.PARSED_RESUME, 'polling'],
    queryFn: () => candidateService.getParsedResumeData(),
    refetchInterval: 3000,
    enabled: polling,
  });

  useEffect(() => {
    if (existingParsed?.data) {
      queueMicrotask(() => setParsedData(existingParsed.data));
    }
  }, [existingParsed]);

  // Stop polling when this parse's data arrives (not an earlier parse's)
  useEffect(() => {
    if (polling && isParseResultFresh(polledParsed?.data, startedAt)) {
      queueMicrotask(() => {
        setParsedData(polledParsed?.data ?? null);
        setPolling(false);
        setShowReview(true);
      });
      showToast.success('Resume parsed successfully!');
    }
  }, [polling, polledParsed, startedAt]);

  // 60-second polling timeout
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => {
      setPolling(false);
      // A parse that failed gives its allowance back; refresh the count.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA });
      showToast.error('Resume parsing timed out. Please try again.');
    }, 60000);
    return () => clearTimeout(timer);
  }, [polling, queryClient]);

  const parseMutation = useMutation({
    mutationFn: () => candidateService.parseResume(),
    onSuccess: (res) => {
      showToast.success('Resume parsing started! This may take a moment.');
      setStartedAt(res.data?.startedAt ?? null);
      setPolling(true);
      updateResumeParseQuota(queryClient, res.data?.quota);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to parse resume');
      if (isResumeParseRefusal(error.code)) {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA });
      }
    },
  });

  const handleApplyFields = (fields: Partial<ApplyableResumeFields>) => {
    // The page puts them on the profile and saves it (its toast says how
    // that went); see applyParsedAndSave
    setShowReview(false);
    void onApplyFields(fields);
  };

  return (
    <Card
      header={
        <div className="flex items-center gap-2">
          <Brain className="text-primary h-5 w-5" />
          <h2 className="text-lg font-semibold text-[var(--text)]">AI Resume Parser</h2>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Use AI to extract information from your uploaded resume and auto-fill your profile fields.
        </p>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            onClick={() => parseMutation.mutate()}
            isLoading={parseMutation.isPending || polling}
            disabled={polling || limitReached}
            tooltip={
              limitReached
                ? "This month's AI parses are used up"
                : 'Extract profile details from your resume using AI'
            }
          >
            <Brain className="mr-1.5 h-4 w-4" />
            {polling ? 'Analyzing...' : parsedData ? 'Re-parse Resume' : 'Parse with AI'}
          </Button>

          {parsedData && !showReview && !polling && (
            <Button
              variant="outline"
              onClick={() => setShowReview(true)}
              tooltip="Review extracted resume data"
            >
              <Eye className="mr-1.5 h-4 w-4" /> Review Parsed Data
            </Button>
          )}
        </div>

        {polling && (
          <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
            <Loader2 className="text-primary h-5 w-5 animate-spin" />
            <div>
              <p className="text-sm font-medium text-[var(--text)]">
                AI is analyzing your resume...
              </p>
              <p className="text-xs text-[var(--text-muted)]">This usually takes 10-30 seconds.</p>
            </div>
          </div>
        )}

        {showReview && parsedData && (
          <ResumeParseReview
            parsedData={parsedData}
            onApplyFields={handleApplyFields}
            onCancel={() => setShowReview(false)}
            currentLevel={currentLevel}
          />
        )}
      </div>
    </Card>
  );
}

/**
 * Inline upsell banner shown when the candidate has no Premium entitlement.
 * Surfaces the value of CAND_PREMIUM without blocking profile editing.
 * Click → opens the upgrade modal pre-filled for the verified-badge feature
 * (most concrete benefit for profile-page context).
 */
function CandidateProfilePremiumBanner() {
  const { hasFeature } = useEntitlements();
  const upgrade = useUpgradeModal();
  const isPremium =
    hasFeature('feature.candidate_ai_resume_premium') ||
    hasFeature('feature.candidate_verified_badge') ||
    hasFeature('feature.candidate_top_visibility');
  if (isPremium) return null;
  return (
    <>
      <div className="mb-4 rounded-xl bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600 p-4 shadow-sm dark:from-amber-700 dark:via-amber-800 dark:to-orange-800">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-white/20 text-white shadow-inner ring-1 ring-white/30 backdrop-blur-sm">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h3 className="font-semibold text-white">Stand out with Candidate Premium</h3>
              <p className="mt-0.5 text-xs text-white/90">
                Match Coach on every job · Instant alerts for strong matches · Premium Resume
                Builder · Verified Badge (with a verified ID) · 7-day Profile Boost · Priority
                WhatsApp Support · Top Visibility · Recruiter contact when shortlisted · Call or
                WhatsApp HR.
              </p>
              <PremiumPriceLine tone="onColour" className="mt-2" />
            </div>
          </div>
          <button
            type="button"
            onClick={() => upgrade.open({ feature: 'feature.candidate_verified_badge' })}
            className="flex-shrink-0 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-amber-700 shadow-sm transition-colors hover:bg-amber-50"
          >
            Upgrade →
          </button>
        </div>
      </div>
      {upgrade.modal}
    </>
  );
}
