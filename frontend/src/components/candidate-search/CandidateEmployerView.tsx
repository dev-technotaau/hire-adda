'use client';

import { fresherLine } from '@/lib/career-stage';
import {
  MapPin,
  Briefcase,
  GraduationCap,
  Mail,
  Phone,
  Code,
  Award,
  BookOpen,
  Building2,
  CheckCircle,
  ExternalLink,
  Languages,
  Trophy,
  Heart,
  FolderKanban,
  Palette,
  FileText,
  Users,
  Download,
  Video,
  Car,
  Shield,
  Accessibility,
  Activity,
  Pencil,
  Lock,
  EyeOff,
} from 'lucide-react';
import AnonymousBadge from '@/components/candidate-search/AnonymousBadge';
import BrandIcon from '@/components/common/BrandIcon';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import VerifiedBadge from '@/components/billing/VerifiedBadge';
import CandidateTrustChips from '@/components/verification/CandidateTrustChips';
import CandidateVerificationsCard from '@/components/verification/CandidateVerificationsCard';
import CandidateDetailTabs, {
  type CandidateTabKey,
} from '@/components/candidate-search/CandidateDetailTabs';
import SocialLinksBento, { candidateSocialLinks } from '@/components/common/SocialLinksBento';
import Tooltip from '@/components/ui/Tooltip';
import PresenceIndicator from '@/components/ui/PresenceIndicator';
import { APPLICATION_STATUS_LABELS, APPLICATION_STATUS_COLORS } from '@/constants/enums';
import {
  WORK_STATUS_LABELS,
  NOTICE_PERIOD_LABELS,
  WORK_MODE_LABELS,
  JOB_TYPE_LABELS,
  SHIFT_TYPE_LABELS,
  OPEN_TO_WORK_LABELS,
  CAREER_BREAK_TYPE_LABELS,
  DISABILITY_TYPE_LABELS,
  COURSE_TYPE_LABELS,
  GRADE_TYPE_LABELS,
  PATENT_STATUS_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  EDUCATION_LEVEL_LABELS,
  SPECIFIC_DEGREE_LABELS,
  CANDIDATE_DRIVING_LICENSE_LABELS,
  GENDER_LABELS,
  VEHICLE_TYPE_LABELS,
  SKILL_PROFICIENCY_LABELS,
  LANGUAGE_PROFICIENCY_LABELS,
  LANGUAGE_ABILITY_LABELS,
  codeLabel,
  functionalAreaLabel,
} from '@/constants/enums';
import Link from 'next/link';
import ApplicationResumeButton from '@/components/candidate-search/ApplicationResumeButton';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { RESUME_FOOTER_NOTE } from '@/lib/open-candidate-resume';
import { formatRelativeDate } from '@/lib/utils';
import type { ResumeChoice } from '@/services/candidate.service';
import { formatSalaryAsLPA } from '@/utils/format';
import type { CandidateProfile } from '@/types/candidate';
import { educationTitle } from '@/utils/education';
import type { JobApplication } from '@/types/job';

/**
 * CandidateEmployerView — a candidate's profile as an employer's page shows
 * it (/employer/candidates/{id}): the header (photo, name, badges, contact
 * when unlocked), the tabs and their panels, the sidebar (verifications,
 * skills, languages, links, resume and video) and the candidate's
 * applications to this employer's jobs. 11 Nov 2026: moved out of the page
 * so the candidate's own "Preview as employer" (/candidate/profile/preview)
 * renders this very component with the very shaping the employer gets
 * (backend candidate.service shapeProfileForViewer), instead of a copy that
 * had drifted. The employer page keeps its toolbar (shortlist, select,
 * unlock, contact, save, download) and its job picker.
 *
 * 12 Nov 2026, everything the profile form holds that an employer may see:
 * current CTC, the career break's reason, gender, age (never the date of
 * birth), nationality, hometown, the alternate email and phone once
 * unlocked, vehicle types, an IT skill's last use, what a course or test
 * score belongs to, and the highest education without entries. Codes are in
 * words ("Full time", "Expert"). Nothing shows twice: the desktop
 * at-a-glance box's facts leave the cards below on desktop, and the sidebar
 * hides on the Skills tab (and the More tab, for interests) what the tab
 * already lists. Referees' email and phone come only with the unlock.
 */

export interface CandidateEmployerViewProps {
  profile: CandidateProfile;
  activeTab: CandidateTabKey;
  availableTabs: Set<CandidateTabKey>;
  /**
   * The resume download: the one sent with an application, their profile's as
   * it is now, or (nothing asked) the server's choice of the two
   */
  onResumeDownload: (which?: ResumeChoice) => void;
  /** The candidate's applications to this employer's jobs */
  applications?: JobApplication[];
}

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function formatFullDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** A salary in the candidate's currency: lakhs a year for INR ("8.5 LPA"), else the amount */
function salaryText(
  value: number | string | null | undefined,
  currency?: string | null,
): string | null {
  const amount = value == null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const code = (currency || 'INR').toUpperCase();
  if (code !== 'INR') return `${amount.toLocaleString()} ${code}`;
  const lakhs = amount / 100000;
  return `${lakhs % 1 === 0 ? lakhs.toFixed(0) : lakhs.toFixed(1)} LPA`;
}

/** When an IT skill was last used: a year as it is, a date as month and year */
function lastUsedText(value?: string | null): string {
  const raw = value?.trim();
  if (!raw) return '';
  if (/^\d{4}$/.test(raw)) return raw;
  return Number.isNaN(new Date(raw).getTime()) ? raw : formatDate(raw);
}

/** The candidate's languages once each: those with a level, then the ones listed without */
function languageRows(profile: CandidateProfile) {
  const rows = (profile.languageProficiency ?? [])
    .filter((l) => l?.language?.trim())
    .map((l) => ({
      language: l.language.trim(),
      level: codeLabel(LANGUAGE_PROFICIENCY_LABELS, l.proficiency),
      ability: l.readWrite ? codeLabel(LANGUAGE_ABILITY_LABELS, l.readWrite) : '',
    }));
  const named = new Set(rows.map((r) => r.language.toLowerCase()));
  const plain = [
    ...new Set((profile.languages ?? []).map((l) => l?.trim()).filter((l): l is string => !!l)),
  ].filter((l) => !named.has(l.toLowerCase()));
  return { rows, plain };
}

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';
const statusColorMap: Record<string, BadgeVariant> = {
  success: 'success',
  warning: 'warning',
  error: 'error',
  info: 'info',
  neutral: 'neutral',
};

export default function CandidateEmployerView({
  profile,
  activeTab,
  availableTabs,
  onResumeDownload,
  applications = [],
}: CandidateEmployerViewProps) {
  const name = profile.user
    ? `${profile.user.firstName || ''} ${profile.user.lastName || ''}`.trim()
    : 'Candidate';
  const candidateApplications = applications;
  const handleResumeDownload = onResumeDownload;

  const expectedCtc =
    profile.expectedSalaryMin || profile.expectedSalaryMax
      ? (profile.salaryCurrency || 'INR').toUpperCase() === 'INR'
        ? formatSalaryAsLPA(profile.expectedSalaryMin, profile.expectedSalaryMax)
        : `${profile.expectedSalaryMin?.toLocaleString() || ''} - ${profile.expectedSalaryMax?.toLocaleString() || ''} ${profile.salaryCurrency}`
      : null;
  const currentCtc = salaryText(profile.currSalary, profile.salaryCurrency);
  const noticeLabel = profile.noticePeriod ? NOTICE_PERIOD_LABELS[profile.noticePeriod] : undefined;
  const workModes = profile.preferredWorkMode.map((wm) => WORK_MODE_LABELS[wm] || wm).join(', ');
  // The at-a-glance box (desktop only): what a recruiter checks first. On
  // desktop the cards below leave out what it already says.
  const hasGlance = Boolean(
    currentCtc || expectedCtc || noticeLabel || workModes || profile.willingToRelocate,
  );
  // Contact, once unlocked: the profile's phone, else the account's mobile
  const mainPhone = profile.phone || profile.user?.mobileNumber || null;
  const gender =
    profile.gender && profile.gender !== 'PREFER_NOT_TO_SAY'
      ? codeLabel(GENDER_LABELS, profile.gender)
      : null;
  const age = typeof profile.age === 'number' && profile.age > 0 ? profile.age : null;
  const nationality = profile.nationality?.trim() || null;
  const hometown = profile.hometown?.trim() || null;
  const careerBreakReason = profile.hasCareerBreak
    ? profile.careerBreakReason?.trim() || null
    : null;
  const vehicles = (profile.vehicleTypes ?? []).map((v) => codeLabel(VEHICLE_TYPE_LABELS, v));
  const languages = languageRows(profile);
  // What the Work Details and Preferences cards still hold on desktop, where
  // the at-a-glance box has the pay, work modes and relocation
  const workDetailsOnDesktop = Boolean(
    profile.currentIndustry ||
    profile.currentDepartment ||
    profile.functionalArea ||
    profile.dateOfAvailability ||
    careerBreakReason,
  );
  const preferencesOnDesktop = Boolean(
    profile.preferredJobType.length > 0 ||
    profile.preferredShift ||
    profile.preferredLocations.length > 0 ||
    profile.preferredIndustries.length > 0 ||
    profile.preferredRoleCategories.length > 0 ||
    (profile.travelWillingnessPercent != null && profile.travelWillingnessPercent > 0),
  );

  return (
    <>
      {/* Profile Header */}
      <Card>
        <div className="flex flex-col gap-6 sm:flex-row">
          <div className="flex shrink-0 flex-col items-center gap-3">
            {profile.anonymous ? (
              // Anonymous to this employer (STAGE-FEATURES EP4): no photo, no initials
              <div className="flex h-28 w-28 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <EyeOff className="h-10 w-10" aria-hidden="true" />
              </div>
            ) : profile.profileImage ? (
              <img
                src={profile.profileImage}
                alt={`${name}'s photo`}
                className="h-28 w-28 rounded-full border-4 border-[var(--bg-secondary)] object-cover"
              />
            ) : (
              <div className="bg-primary-light text-primary flex h-28 w-28 items-center justify-center rounded-full text-3xl font-bold">
                {profile.user?.firstName?.[0] || 'C'}
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <PresenceIndicator userId={profile.userId} />
              {/* A badge, not a raw percentage (27 Nov 2026, decision D4) */}
              {profile.profileCompleteness >= 100 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                  Profile complete
                </span>
              )}
            </div>
          </div>

          <div className="flex-1 space-y-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-[var(--text)]">{name}</h1>
                {profile.anonymous && <AnonymousBadge />}
                <VerifiedBadge isVerified={Boolean(profile.hasVerifiedBadge)} size="md" />
                {/* "ID verified" when the badge (which says it) isn't shown */}
                <CandidateTrustChips
                  idVerified={profile.idVerified}
                  hasVerifiedBadge={profile.hasVerifiedBadge}
                />
              </div>
              {profile.pronouns && (
                <span className="text-sm text-[var(--text-muted)]">({profile.pronouns})</span>
              )}
              {profile.anonymous && (
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Anonymous: their name, photo, current company, contact details and CV stay private
                  until they accept a request to connect. Asking is free.
                </p>
              )}
              {profile.headline && (
                <p className="mt-0.5 text-base text-[var(--text-secondary)]">{profile.headline}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-3 text-sm text-[var(--text-secondary)]">
              {profile.currentLocation && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-4 w-4" /> {profile.currentLocation}
                </span>
              )}
              {/* A fresher at a glance: graduating, internships, projects (27 Nov 2026) */}
              {fresherLine(profile) && (
                <span className="flex items-center gap-1">
                  <GraduationCap className="h-4 w-4" /> {fresherLine(profile)}
                </span>
              )}
              {profile.experienceYears > 0 && (
                <span className="flex items-center gap-1">
                  <Briefcase className="h-4 w-4" /> {profile.experienceYears} yrs experience
                  {profile.totalExperienceMonths != null &&
                    profile.totalExperienceMonths % 12 !== 0 && (
                      <span className="text-xs text-[var(--text-muted)]">
                        ({profile.totalExperienceMonths} months)
                      </span>
                    )}
                </span>
              )}
              {profile.currentCompany && (
                <span className="flex items-center gap-1">
                  <Building2 className="h-4 w-4" /> {profile.currentCompany}
                </span>
              )}
              {profile.currentRole && (
                <span className="text-[var(--text)]">{profile.currentRole}</span>
              )}
            </div>

            {/* Status Badges */}
            <div className="flex flex-wrap gap-2">
              {profile.openToWork && (
                <Badge
                  variant={
                    profile.openToWork === 'ACTIVELY_LOOKING'
                      ? 'success'
                      : profile.openToWork === 'OPEN_TO_OFFERS'
                        ? 'info'
                        : 'neutral'
                  }
                  size="sm"
                >
                  {OPEN_TO_WORK_LABELS[profile.openToWork]}
                </Badge>
              )}
              {profile.workStatus && WORK_STATUS_LABELS[profile.workStatus] && (
                <Badge
                  variant={profile.workStatus === 'ACTIVELY_LOOKING' ? 'success' : 'neutral'}
                  size="sm"
                >
                  {WORK_STATUS_LABELS[profile.workStatus]}
                </Badge>
              )}
              {profile.experienceLevel && (
                <Badge variant="neutral" size="sm">
                  {EXPERIENCE_LEVEL_LABELS[profile.experienceLevel]}
                </Badge>
              )}
              {profile.noticePeriod && (
                <Badge variant="info" size="sm" className={hasGlance ? 'lg:hidden' : undefined}>
                  {NOTICE_PERIOD_LABELS[profile.noticePeriod]}
                  {profile.servingNoticePeriod &&
                    (profile.lastWorkingDay
                      ? ` (Serving, last day ${formatFullDate(profile.lastWorkingDay)})`
                      : ' (Serving)')}
                </Badge>
              )}
              {profile.user?.isEmailVerified && (
                <Badge variant="success" size="sm">
                  <CheckCircle className="mr-0.5 h-3 w-3" /> Email Verified
                </Badge>
              )}
              {profile.user?.isMobileVerified && (
                <Badge variant="success" size="sm">
                  <CheckCircle className="mr-0.5 h-3 w-3" /> Mobile Verified
                </Badge>
              )}
              {profile.user?.isWhatsappVerified && (
                <Badge variant="success" size="sm">
                  <BrandIcon name="whatsapp" className="mr-0.5 h-3 w-3" /> WhatsApp Verified
                </Badge>
              )}
              {profile.isVeteran && (
                <Badge variant="info" size="sm">
                  <Shield className="mr-0.5 h-3 w-3" /> Veteran
                </Badge>
              )}
              {profile.isPhysicallyChallenged && (
                <Badge variant="info" size="sm">
                  <Accessibility className="mr-0.5 h-3 w-3" /> PwD
                  {profile.disabilityType &&
                    profile.disabilityType !== 'NONE' &&
                    ` — ${DISABILITY_TYPE_LABELS[profile.disabilityType]}`}
                </Badge>
              )}
              {profile.hasCareerBreak && (
                <Badge variant="warning" size="sm">
                  Career Break
                  {profile.careerBreakType &&
                    ` — ${CAREER_BREAK_TYPE_LABELS[profile.careerBreakType]}`}
                </Badge>
              )}
            </div>

            {/* Contact Info */}
            <div className="flex flex-wrap gap-4 text-sm text-[var(--text-muted)]">
              {profile.user?.email && (
                <a
                  href={`mailto:${profile.user.email}`}
                  className="hover:text-primary flex items-center gap-1"
                >
                  <Mail className="h-3.5 w-3.5" /> {profile.user.email}
                </a>
              )}
              {mainPhone && (
                <a href={`tel:${mainPhone}`} className="hover:text-primary flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" /> {mainPhone}
                </a>
              )}
              {profile.alternateEmail && (
                <a
                  href={`mailto:${profile.alternateEmail}`}
                  className="hover:text-primary flex items-center gap-1"
                >
                  <Mail className="h-3.5 w-3.5" /> {profile.alternateEmail}
                  <span className="text-xs">(alternate)</span>
                </a>
              )}
              {profile.alternatePhone && (
                <a
                  href={`tel:${profile.alternatePhone}`}
                  className="hover:text-primary flex items-center gap-1"
                >
                  <Phone className="h-3.5 w-3.5" /> {profile.alternatePhone}
                  <span className="text-xs">(alternate)</span>
                </a>
              )}
            </div>

            {/* Activity & Modification timestamps */}
            <div className="flex flex-wrap gap-4 text-xs text-[var(--text-muted)]">
              {profile.user?.lastActiveAt && (
                <span className="flex items-center gap-1">
                  <Activity className="h-3.5 w-3.5" /> Active{' '}
                  {formatRelativeDate(profile.user.lastActiveAt)}
                </span>
              )}
              {profile.updatedAt && (
                <span className="flex items-center gap-1">
                  <Pencil className="h-3.5 w-3.5" /> Profile modified{' '}
                  {formatRelativeDate(profile.updatedAt)}
                </span>
              )}
            </div>
          </div>

          {/* At-a-glance hiring facts — fills the header's right side
              on desktop with what a recruiter checks first. Hidden on
              small screens (the same facts live in Work Details /
              Preferences cards below). */}
          {hasGlance && (
            <div className="hidden w-60 shrink-0 flex-col justify-center gap-2.5 border-l border-[var(--border)] pl-6 lg:flex">
              {currentCtc && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--text-muted)]">Current CTC</span>
                  <span className="font-semibold text-[var(--text)]">{currentCtc}</span>
                </div>
              )}
              {expectedCtc && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--text-muted)]">Expected CTC</span>
                  <span className="font-semibold text-[var(--text)]">{expectedCtc}</span>
                </div>
              )}
              {noticeLabel && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--text-muted)]">Notice Period</span>
                  <span className="text-right font-medium text-[var(--text)]">
                    {noticeLabel}
                    {profile.servingNoticePeriod &&
                      (profile.lastWorkingDay
                        ? ` (Serving, last day ${formatFullDate(profile.lastWorkingDay)})`
                        : ' (Serving)')}
                  </span>
                </div>
              )}
              {workModes && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--text-muted)]">Work Mode</span>
                  <span className="text-right font-medium text-[var(--text)]">{workModes}</span>
                </div>
              )}
              {profile.willingToRelocate && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--text-muted)]">Relocation</span>
                  <span className="text-success flex items-center gap-1 font-medium">
                    <CheckCircle className="h-3.5 w-3.5" /> Open
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Tab nav — same 7 tabs candidates see in their own
          preview. Auto-hides empty tabs. */}
      <CandidateDetailTabs available={availableTabs} />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content (left 2/3) */}
        <div className="space-y-6 lg:col-span-2">
          {/* About / Bio — Overview tab */}
          {activeTab === 'overview' && profile.bio && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">About</h2>
              <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--text-secondary)]">
                {profile.bio}
              </p>
            </Card>
          )}

          {/* Experience — Experience tab */}
          {activeTab === 'experience' && profile.experience && profile.experience.length > 0 && (
            <Card>
              <div className="mb-4 flex items-center gap-2">
                <Briefcase className="text-info h-5 w-5" />
                <h2 className="text-lg font-semibold text-[var(--text)]">Experience</h2>
              </div>
              <div className="space-y-6">
                {profile.experience.map((exp, i) => (
                  <div key={i} className="relative border-l-2 border-[var(--border)] pl-6">
                    <div className="absolute top-1 -left-[7px] h-3 w-3 rounded-full border-2 border-[var(--border)] bg-white" />
                    <h3 className="font-semibold text-[var(--text)]">{exp.role}</h3>
                    <p className="text-sm text-[var(--text-secondary)]">
                      {exp.company}
                      {exp.location && ` · ${exp.location}`}
                      {exp.employmentType && ` · ${codeLabel(JOB_TYPE_LABELS, exp.employmentType)}`}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {formatDate(exp.startDate)} —{' '}
                      {exp.isCurrent ? 'Present' : formatDate(exp.endDate)}
                    </p>
                    {(exp.industry || exp.department) && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {exp.industry && `Industry: ${exp.industry}`}
                        {exp.industry && exp.department && ' · '}
                        {exp.department && `Dept: ${exp.department}`}
                      </p>
                    )}
                    {(exp.teamSize || exp.reportingTo) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {exp.teamSize && `Team size: ${exp.teamSize}`}
                        {exp.teamSize && exp.reportingTo && ' · '}
                        {exp.reportingTo && `Reporting to: ${exp.reportingTo}`}
                      </p>
                    )}
                    {exp.description && (
                      <p className="mt-2 text-sm text-[var(--text-secondary)]">{exp.description}</p>
                    )}
                    {exp.keyAchievements && exp.keyAchievements.length > 0 && (
                      <ul className="mt-2 list-inside list-disc text-sm text-[var(--text-secondary)]">
                        {exp.keyAchievements.map((a, j) => (
                          <li key={j}>{a}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Education */}
          {activeTab === 'education' &&
            ((profile.education && profile.education.length > 0) ||
            profile.highestEducationLevel ||
            profile.highestDegree ? (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <GraduationCap className="text-warning h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">Education</h2>
                </div>
                {(profile.highestEducationLevel || profile.highestDegree) && (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {profile.highestEducationLevel && (
                      <Badge variant="info" size="sm">
                        {EDUCATION_LEVEL_LABELS[profile.highestEducationLevel]}
                      </Badge>
                    )}
                    {profile.highestDegree && (
                      <Badge variant="neutral" size="sm">
                        {SPECIFIC_DEGREE_LABELS[profile.highestDegree]}
                      </Badge>
                    )}
                  </div>
                )}
                <div className="space-y-4">
                  {(profile.education || []).map((edu, i) => (
                    <div key={i} className="flex gap-4">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-light)]">
                        <GraduationCap className="text-warning h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-[var(--text)]">{educationTitle(edu)}</h3>
                        <p className="text-sm text-[var(--text-secondary)]">{edu.institution}</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {formatDate(edu.startDate)} — {formatDate(edu.endDate)}
                          {edu.grade &&
                            ` · ${edu.gradeType ? GRADE_TYPE_LABELS[edu.gradeType] || edu.gradeType : 'Grade'}: ${edu.grade}`}
                          {edu.courseType && ` · ${COURSE_TYPE_LABELS[edu.courseType]}`}
                        </p>
                        {edu.specialization && (
                          <p className="text-xs text-[var(--text-muted)]">
                            Specialization: {edu.specialization}
                          </p>
                        )}
                        {edu.activities && (
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {edu.activities}
                          </p>
                        )}
                        {edu.description && (
                          <p className="mt-1 text-sm text-[var(--text-secondary)]">
                            {edu.description}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null)}

          {/* Projects */}
          {activeTab === 'projects' && profile.projects && profile.projects.length > 0 && (
            <Card>
              <div className="mb-4 flex items-center gap-2">
                <FolderKanban className="text-primary h-5 w-5" />
                <h2 className="text-lg font-semibold text-[var(--text)]">Projects</h2>
              </div>
              <div className="space-y-4">
                {profile.projects.map((proj, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="font-semibold text-[var(--text)]">{proj.name}</h3>
                        {proj.role && (
                          <p className="text-sm text-[var(--text-secondary)]">Role: {proj.role}</p>
                        )}
                      </div>
                      {proj.url && (
                        <a
                          href={proj.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {proj.startDate && formatDate(proj.startDate)}
                      {proj.startDate &&
                        (proj.isCurrent
                          ? ' — Present'
                          : proj.endDate
                            ? ` — ${formatDate(proj.endDate)}`
                            : '')}
                      {proj.client && ` · Client: ${proj.client}`}
                      {proj.teamSize && ` · Team: ${proj.teamSize}`}
                    </p>
                    {proj.description && (
                      <p className="mt-2 text-sm text-[var(--text-secondary)]">
                        {proj.description}
                      </p>
                    )}
                    {proj.technologies && proj.technologies.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {proj.technologies.map((tech) => (
                          <Tag key={tech} label={tech} size="sm" />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Certifications */}
          {activeTab === 'achievements' &&
            profile.certifications &&
            profile.certifications.length > 0 && (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <Award className="text-success h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">Certifications</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {profile.certifications.map((cert, i) => (
                    <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                      <h3 className="font-medium text-[var(--text)]">{cert.name}</h3>
                      <p className="text-sm text-[var(--text-secondary)]">{cert.issuer}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {cert.issueDate && formatDate(cert.issueDate)}
                        {cert.expiryDate && !cert.doesNotExpire
                          ? ` — ${formatDate(cert.expiryDate)}`
                          : ''}
                        {cert.doesNotExpire ? ' · No expiry' : ''}
                      </p>
                      {cert.credentialId && (
                        <p className="text-xs text-[var(--text-muted)]">ID: {cert.credentialId}</p>
                      )}
                      {cert.url && (
                        <a
                          href={cert.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-1 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> Verify
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* Publications & Patents */}
          {activeTab === 'projects' &&
            ((profile.publications && profile.publications.length > 0) ||
              (profile.patents && profile.patents.length > 0)) && (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <BookOpen className="h-5 w-5 text-[#8B5CF6]" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">
                    Publications & Patents
                  </h2>
                </div>
                <div className="space-y-3">
                  {profile.publications?.map((pub, i) => (
                    <div key={`pub-${i}`} className="rounded-lg border border-[var(--border)] p-3">
                      <h3 className="font-medium text-[var(--text)]">{pub.title}</h3>
                      {pub.publisher && (
                        <p className="text-sm text-[var(--text-secondary)]">{pub.publisher}</p>
                      )}
                      {pub.authors && (
                        <p className="text-xs text-[var(--text-muted)]">Authors: {pub.authors}</p>
                      )}
                      {pub.publicationDate && (
                        <p className="text-xs text-[var(--text-muted)]">
                          {formatDate(pub.publicationDate)}
                        </p>
                      )}
                      {pub.description && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                          {pub.description}
                        </p>
                      )}
                      {pub.url && (
                        <a
                          href={pub.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-1 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> View
                        </a>
                      )}
                    </div>
                  ))}
                  {profile.patents?.map((pat, i) => (
                    <div key={`pat-${i}`} className="rounded-lg border border-[var(--border)] p-3">
                      <div className="flex items-center gap-2">
                        <h3 className="font-medium text-[var(--text)]">{pat.title}</h3>
                        {pat.status && (
                          <Badge variant="info" size="sm">
                            {PATENT_STATUS_LABELS[pat.status] || pat.status}
                          </Badge>
                        )}
                      </div>
                      {pat.patentOffice && (
                        <p className="text-sm text-[var(--text-secondary)]">{pat.patentOffice}</p>
                      )}
                      {pat.patentNumber && (
                        <p className="text-xs text-[var(--text-muted)]">
                          Patent #{pat.patentNumber}
                        </p>
                      )}
                      {pat.inventors && (
                        <p className="text-xs text-[var(--text-muted)]">
                          Inventors: {pat.inventors}
                        </p>
                      )}
                      <p className="text-xs text-[var(--text-muted)]">
                        {pat.filingDate && `Filed: ${formatFullDate(pat.filingDate)}`}
                        {pat.issueDate && ` · Issued: ${formatFullDate(pat.issueDate)}`}
                      </p>
                      {pat.description && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                          {pat.description}
                        </p>
                      )}
                      {pat.url && (
                        <a
                          href={pat.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-1 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" /> View
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* Awards */}
          {activeTab === 'achievements' && profile.awards && profile.awards.length > 0 && (
            <Card>
              <div className="mb-4 flex items-center gap-2">
                <Trophy className="text-warning h-5 w-5" />
                <h2 className="text-lg font-semibold text-[var(--text)]">Awards</h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {profile.awards.map((award, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <h3 className="font-medium text-[var(--text)]">{award.title}</h3>
                    {award.issuer && (
                      <p className="text-sm text-[var(--text-secondary)]">{award.issuer}</p>
                    )}
                    {award.date && (
                      <p className="text-xs text-[var(--text-muted)]">{formatDate(award.date)}</p>
                    )}
                    {award.description && (
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        {award.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Courses & Test Scores */}
          {activeTab === 'achievements' &&
            ((profile.courses && profile.courses.length > 0) ||
              (profile.testScores && profile.testScores.length > 0)) && (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <GraduationCap className="text-primary h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">
                    Courses & Test Scores
                  </h2>
                </div>
                {profile.courses && profile.courses.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-medium text-[var(--text)]">Courses Completed</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {profile.courses.map((course, i) => (
                        <div key={i} className="rounded border border-[var(--border)] p-2.5">
                          <p className="text-sm font-medium text-[var(--text)]">{course.name}</p>
                          {course.provider && (
                            <p className="text-xs text-[var(--text-secondary)]">
                              {course.provider}
                            </p>
                          )}
                          {course.completionDate && (
                            <p className="text-xs text-[var(--text-muted)]">
                              {formatDate(course.completionDate)}
                            </p>
                          )}
                          {course.associatedWith && (
                            <p className="text-xs text-[var(--text-muted)]">
                              With {course.associatedWith}
                            </p>
                          )}
                          {course.url && (
                            <a
                              href={course.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary text-xs hover:underline"
                            >
                              View
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {profile.testScores && profile.testScores.length > 0 && (
                  <div
                    className={`space-y-2 ${profile.courses && profile.courses.length > 0 ? 'mt-4' : ''}`}
                  >
                    <h3 className="text-sm font-medium text-[var(--text)]">Test Scores</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {profile.testScores.map((test, i) => (
                        <div key={i} className="rounded border border-[var(--border)] p-2.5">
                          <p className="text-sm font-medium text-[var(--text)]">{test.testName}</p>
                          <p className="text-primary text-sm font-semibold">Score: {test.score}</p>
                          {test.dateOfExam && (
                            <p className="text-xs text-[var(--text-muted)]">
                              {formatFullDate(test.dateOfExam)}
                            </p>
                          )}
                          {test.associatedWith && (
                            <p className="text-xs text-[var(--text-muted)]">
                              With {test.associatedWith}
                            </p>
                          )}
                          {test.description && (
                            <p className="text-xs text-[var(--text-secondary)]">
                              {test.description}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            )}

          {/* Volunteering */}
          {activeTab === 'more' &&
            profile.volunteerExperience &&
            profile.volunteerExperience.length > 0 && (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <Heart className="text-error h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">Volunteering</h2>
                </div>
                <div className="space-y-3">
                  {profile.volunteerExperience.map((vol, i) => (
                    <div key={i} className="border-l-2 border-[var(--border)] pl-4">
                      <h3 className="font-medium text-[var(--text)]">{vol.role}</h3>
                      <p className="text-sm text-[var(--text-secondary)]">{vol.organization}</p>
                      {vol.cause && (
                        <p className="text-xs text-[var(--text-muted)]">Cause: {vol.cause}</p>
                      )}
                      <p className="text-xs text-[var(--text-muted)]">
                        {vol.startDate && formatDate(vol.startDate)}
                        {vol.startDate &&
                          (vol.isCurrent
                            ? ' — Present'
                            : vol.endDate
                              ? ` — ${formatDate(vol.endDate)}`
                              : '')}
                      </p>
                      {vol.description && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                          {vol.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* Professional Memberships */}
          {activeTab === 'more' &&
            profile.professionalMemberships &&
            profile.professionalMemberships.length > 0 && (
              <Card>
                <div className="mb-4 flex items-center gap-2">
                  <Users className="text-info h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">
                    Professional Memberships
                  </h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {profile.professionalMemberships.map((mem, i) => (
                    <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                      <h3 className="font-medium text-[var(--text)]">{mem.organization}</h3>
                      {mem.role && (
                        <p className="text-sm text-[var(--text-secondary)]">{mem.role}</p>
                      )}
                      <p className="text-xs text-[var(--text-muted)]">
                        {mem.startDate && formatDate(mem.startDate)}
                        {mem.endDate && ` — ${formatDate(mem.endDate)}`}
                      </p>
                      {mem.membershipId && (
                        <p className="text-xs text-[var(--text-muted)]">ID: {mem.membershipId}</p>
                      )}
                      {mem.description && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">
                          {mem.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* References — More tab */}
          {activeTab === 'more' && profile.references && profile.references.length > 0 && (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Users className="text-primary h-5 w-5" />
                <h2 className="text-lg font-semibold text-[var(--text)]">References</h2>
              </div>
              <ul className="space-y-3">
                {profile.references.map((r, i) => (
                  <li
                    key={`ref-${i}`}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm"
                  >
                    <p className="font-semibold text-[var(--text)]">{r.name}</p>
                    {(r.designation || r.organization) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {r.designation}
                        {r.designation && r.organization ? ' · ' : ''}
                        {r.organization}
                      </p>
                    )}
                    {r.relationship && (
                      <p className="text-xs text-[var(--text-secondary)]">{r.relationship}</p>
                    )}
                    {(r.email || r.phone) && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {r.email}
                        {r.email && r.phone ? ' · ' : ''}
                        {r.phone}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {/* Referees' email and phone come with the candidate's own contact */}
              {profile.contactUnlocked === false && (
                <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Referees&apos; contact details show once this candidate&apos;s contact is
                  unlocked.
                </p>
              )}
            </Card>
          )}

          {/* Skills — Skills tab (full main-column view) */}
          {activeTab === 'skills' && (
            <>
              {profile.skills.length > 0 && (
                <Card>
                  <div className="mb-3 flex items-center gap-2">
                    <Code className="text-primary h-5 w-5" />
                    <h2 className="text-lg font-semibold text-[var(--text)]">Skills</h2>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.map((skill) => (
                      <Tag key={skill} label={skill} variant="primary" />
                    ))}
                  </div>
                </Card>
              )}
              {profile.skillsWithProficiency && profile.skillsWithProficiency.length > 0 && (
                <Card>
                  <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">
                    Skill proficiency
                  </h2>
                  <ul className="space-y-2">
                    {profile.skillsWithProficiency.map((s, i) => (
                      <li
                        key={`prof-${i}`}
                        className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-[var(--text)]">{s.skill}</span>
                        <span className="flex items-center gap-2">
                          {typeof s.yearsOfExperience === 'number' && (
                            <span className="text-xs text-[var(--text-muted)]">
                              {s.yearsOfExperience} yrs
                            </span>
                          )}
                          <Badge variant="info" size="sm">
                            {codeLabel(SKILL_PROFICIENCY_LABELS, s.proficiency)}
                          </Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {profile.itSkills && profile.itSkills.length > 0 && (
                <Card>
                  <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">IT skills</h2>
                  <ul className="space-y-2">
                    {profile.itSkills.map((it, i) => (
                      <li
                        key={`it-${i}`}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm"
                      >
                        <p className="font-medium text-[var(--text)]">
                          {it.technology}
                          {it.version ? ` (${it.version})` : ''}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {[
                            typeof it.experienceYears === 'number'
                              ? `${it.experienceYears} years`
                              : '',
                            it.proficiency
                              ? codeLabel(SKILL_PROFICIENCY_LABELS, it.proficiency)
                              : '',
                            it.lastUsed ? `Last used ${lastUsedText(it.lastUsed)}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {(languages.rows.length > 0 || languages.plain.length > 0) && (
                <Card>
                  <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Languages</h2>
                  {languages.rows.length > 0 && (
                    <ul className="space-y-2">
                      {languages.rows.map((l, i) => (
                        <li
                          key={`lang-${i}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm"
                        >
                          <span className="min-w-0 font-medium text-[var(--text)]">
                            {l.language}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {l.ability && (
                              <span className="text-xs text-[var(--text-muted)]">{l.ability}</span>
                            )}
                            {l.level && (
                              <Badge variant="info" size="sm">
                                {l.level}
                              </Badge>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {languages.plain.length > 0 && (
                    <div
                      className={`flex flex-wrap gap-1.5 ${languages.rows.length > 0 ? 'mt-3' : ''}`}
                    >
                      {languages.plain.map((lang) => (
                        <Tag key={lang} label={lang} variant="default" />
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </>
          )}

          {/* Hobbies & Interests — More tab */}
          {activeTab === 'more' &&
            ((profile.interests?.length ?? 0) > 0 || (profile.hobbies?.length ?? 0) > 0) && (
              <Card>
                <div className="mb-3 flex items-center gap-2">
                  <Heart className="text-primary h-5 w-5" />
                  <h2 className="text-lg font-semibold text-[var(--text)]">Interests & hobbies</h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.interests.map((it) => (
                    <Tag key={`i-${it}`} label={it} variant="default" />
                  ))}
                  {profile.hobbies.map((h) => (
                    <Tag key={`h-${h}`} label={h} variant="default" />
                  ))}
                </div>
              </Card>
            )}

          {/* Work facts — wide row-style cards live in the main
              column (they looked cramped and unbalanced squeezed
              into the sidebar; chip-style cards stay there). */}
          {(workDetailsOnDesktop || currentCtc || expectedCtc) && (
            <Card className={workDetailsOnDesktop ? undefined : 'lg:hidden'}>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Work Details</h2>
              <div className="space-y-2.5 text-sm">
                {profile.currentIndustry && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Industry</span>
                    <span className="text-[var(--text)]">{profile.currentIndustry}</span>
                  </div>
                )}
                {profile.currentDepartment && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Department</span>
                    <span className="text-[var(--text)]">{profile.currentDepartment}</span>
                  </div>
                )}
                {profile.functionalArea && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Functional Area</span>
                    <span className="text-[var(--text)]">
                      {functionalAreaLabel(profile.functionalArea)}
                    </span>
                  </div>
                )}
                {/* Pay: in the at-a-glance box on desktop */}
                {currentCtc && (
                  <div className="flex justify-between lg:hidden">
                    <span className="text-[var(--text-muted)]">Current CTC</span>
                    <span className="font-medium text-[var(--text)]">{currentCtc}</span>
                  </div>
                )}
                {expectedCtc && (
                  <div className="flex justify-between lg:hidden">
                    <span className="text-[var(--text-muted)]">Expected CTC</span>
                    <span className="font-medium text-[var(--text)]">{expectedCtc}</span>
                  </div>
                )}
                {profile.dateOfAvailability && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Available From</span>
                    <span className="text-[var(--text)]">
                      {formatFullDate(profile.dateOfAvailability)}
                    </span>
                  </div>
                )}
                {careerBreakReason && (
                  <div className="flex justify-between gap-4">
                    <span className="shrink-0 text-[var(--text-muted)]">Career Break</span>
                    <span className="min-w-0 text-right break-words whitespace-pre-line text-[var(--text)]">
                      {careerBreakReason}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Preferences — hidden entirely when the candidate set none */}
          {(profile.preferredJobType.length > 0 ||
            profile.preferredWorkMode.length > 0 ||
            !!profile.preferredShift ||
            profile.preferredLocations.length > 0 ||
            profile.preferredIndustries.length > 0 ||
            profile.preferredRoleCategories.length > 0 ||
            !!profile.willingToRelocate ||
            (profile.travelWillingnessPercent != null && profile.travelWillingnessPercent > 0)) && (
            <Card className={preferencesOnDesktop ? undefined : 'lg:hidden'}>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Preferences</h2>
              <div className="space-y-3">
                {profile.preferredJobType.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Job Types</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.preferredJobType.map((jt) => (
                        <Badge key={jt} variant="info" size="sm">
                          {JOB_TYPE_LABELS[jt] || jt}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {profile.preferredWorkMode.length > 0 && (
                  <div className="lg:hidden">
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Work Modes</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.preferredWorkMode.map((wm) => (
                        <Badge key={wm} variant="neutral" size="sm">
                          {WORK_MODE_LABELS[wm] || wm}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {profile.preferredShift && (
                  <div className="flex justify-between text-sm">
                    <span className="text-[var(--text-muted)]">Shift</span>
                    <span className="text-[var(--text)]">
                      {SHIFT_TYPE_LABELS[profile.preferredShift]}
                    </span>
                  </div>
                )}
                {profile.preferredLocations.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Preferred Locations</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.preferredLocations.map((loc) => (
                        <Tag key={loc} label={loc} size="sm" />
                      ))}
                    </div>
                  </div>
                )}
                {profile.preferredIndustries.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Preferred Industries</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.preferredIndustries.map((ind) => (
                        <Tag key={ind} label={ind} size="sm" />
                      ))}
                    </div>
                  </div>
                )}
                {profile.preferredRoleCategories.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs text-[var(--text-muted)]">Preferred Roles</p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.preferredRoleCategories.map((rc) => (
                        <Tag key={rc} label={rc} size="sm" />
                      ))}
                    </div>
                  </div>
                )}
                <div className="space-y-1.5 text-sm">
                  {profile.willingToRelocate && (
                    <p className="text-success flex items-center gap-1 lg:hidden">
                      <CheckCircle className="h-3.5 w-3.5" /> Willing to relocate
                    </p>
                  )}
                  {profile.travelWillingnessPercent != null &&
                    profile.travelWillingnessPercent > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Travel</span>
                        <span className="text-[var(--text)]">
                          {profile.travelWillingnessPercent}%
                        </span>
                      </div>
                    )}
                </div>
              </div>
            </Card>
          )}

          {/* Personal details an employer may see: never the date of birth
              (the API sends the age instead), marital status or category */}
          {(gender || age || nationality || hometown) && (
            <Card>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Personal Details</h2>
              <div className="space-y-2 text-sm">
                {gender && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Gender</span>
                    <span className="text-[var(--text)]">{gender}</span>
                  </div>
                )}
                {age && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Age</span>
                    <span className="text-[var(--text)]">{age} years</span>
                  </div>
                )}
                {nationality && (
                  <div className="flex justify-between gap-4">
                    <span className="shrink-0 text-[var(--text-muted)]">Nationality</span>
                    <span className="min-w-0 text-right break-words text-[var(--text)]">
                      {nationality}
                    </span>
                  </div>
                )}
                {hometown && (
                  <div className="flex justify-between gap-4">
                    <span className="shrink-0 text-[var(--text-muted)]">Hometown</span>
                    <span className="min-w-0 text-right break-words text-[var(--text)]">
                      {hometown}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Additional Info */}
          {(profile.visaStatus ||
            profile.workPermitStatus ||
            profile.hasDrivingLicense ||
            (profile.drivingLicenseType && profile.drivingLicenseType !== 'NONE') ||
            profile.ownVehicle ||
            vehicles.length > 0 ||
            profile.isPhysicallyChallenged) && (
            <Card>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Additional Info</h2>
              <div className="space-y-2 text-sm">
                {profile.visaStatus && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Visa Status</span>
                    <span className="text-[var(--text)]">{profile.visaStatus}</span>
                  </div>
                )}
                {profile.workPermitStatus && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Work Permit</span>
                    <span className="text-[var(--text)]">{profile.workPermitStatus}</span>
                  </div>
                )}
                {profile.drivingLicenseType && profile.drivingLicenseType !== 'NONE' ? (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Driving License</span>
                    <span className="text-[var(--text)]">
                      {CANDIDATE_DRIVING_LICENSE_LABELS[profile.drivingLicenseType]}
                    </span>
                  </div>
                ) : profile.hasDrivingLicense ? (
                  <p className="text-success flex items-center gap-1">
                    <Car className="h-3.5 w-3.5" /> Has driving license
                  </p>
                ) : null}
                {(profile.ownVehicle || vehicles.length > 0) && (
                  <p className="flex items-start gap-1 text-[var(--text)]">
                    <Car className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0">
                      Owns vehicle
                      {vehicles.length > 0 && (
                        <span className="text-[var(--text-secondary)]">
                          : {vehicles.join(', ')}
                        </span>
                      )}
                    </span>
                  </p>
                )}
                {profile.isPhysicallyChallenged && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Disability</span>
                    <span className="text-[var(--text)]">
                      {profile.disabilityType
                        ? DISABILITY_TYPE_LABELS[profile.disabilityType] || profile.disabilityType
                        : 'Yes'}
                      {profile.disabilityPercentage ? ` (${profile.disabilityPercentage}%)` : ''}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Sidebar (right 1/3) */}
        <div className="space-y-6">
          {/* What their verifications prove: ID, verified jobs */}
          <CandidateVerificationsCard
            idVerified={profile.idVerified}
            verifiedEmployments={profile.verifiedEmployments}
          />

          {/* Skills (the Skills tab lists these itself) */}
          {activeTab !== 'skills' && profile.skills.length > 0 && (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Code className="text-primary h-5 w-5" />
                <h2 className="text-base font-semibold text-[var(--text)]">Skills</h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profile.skills.map((skill) => (
                  <Tag key={skill} label={skill} variant="primary" />
                ))}
              </div>
            </Card>
          )}

          {/* Skills with Proficiency */}
          {activeTab !== 'skills' &&
            profile.skillsWithProficiency &&
            profile.skillsWithProficiency.length > 0 && (
              <Card>
                <h2 className="mb-3 text-base font-semibold text-[var(--text)]">
                  Skill Proficiency
                </h2>
                <div className="space-y-2">
                  {profile.skillsWithProficiency.map((s, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span className="text-[var(--text)]">{s.skill}</span>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            s.proficiency === 'EXPERT'
                              ? 'success'
                              : s.proficiency === 'ADVANCED'
                                ? 'info'
                                : 'neutral'
                          }
                          size="sm"
                        >
                          {codeLabel(SKILL_PROFICIENCY_LABELS, s.proficiency)}
                        </Badge>
                        {s.yearsOfExperience != null && (
                          <span className="text-xs text-[var(--text-muted)]">
                            {s.yearsOfExperience}yr
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* Languages: each once, with its level when it has one */}
          {activeTab !== 'skills' && (languages.rows.length > 0 || languages.plain.length > 0) && (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Languages className="text-info h-5 w-5" />
                <h2 className="text-base font-semibold text-[var(--text)]">Languages</h2>
              </div>
              {languages.rows.length > 0 && (
                <div className="space-y-2">
                  {languages.rows.map((lang, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 text-[var(--text)]">{lang.language}</span>
                      <div className="flex shrink-0 items-center gap-2">
                        {lang.level && (
                          <Badge variant="neutral" size="sm">
                            {lang.level}
                          </Badge>
                        )}
                        {lang.ability && (
                          <span className="text-xs text-[var(--text-muted)]">{lang.ability}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {languages.plain.length > 0 && (
                <div
                  className={`flex flex-wrap gap-1.5 ${languages.rows.length > 0 ? 'mt-3' : ''}`}
                >
                  {languages.plain.map((lang) => (
                    <Tag key={lang} label={lang} variant="default" />
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* IT Skills */}
          {activeTab !== 'skills' && profile.itSkills && profile.itSkills.length > 0 && (
            <Card>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">IT Skills</h2>
              <div className="space-y-2">
                {profile.itSkills.map((it, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-[var(--text)]">
                      {it.technology}
                      {it.version && (
                        <span className="text-[var(--text-muted)]"> v{it.version}</span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      {it.proficiency && (
                        <Badge variant="neutral" size="sm">
                          {codeLabel(SKILL_PROFICIENCY_LABELS, it.proficiency)}
                        </Badge>
                      )}
                      {it.experienceYears != null && (
                        <span className="text-xs text-[var(--text-muted)]">
                          {it.experienceYears}yr
                        </span>
                      )}
                      {it.lastUsed && (
                        <span className="text-xs text-[var(--text-muted)]">
                          used {lastUsedText(it.lastUsed)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Interests & Hobbies (the More tab lists these itself) */}
          {activeTab !== 'more' && (profile.interests.length > 0 || profile.hobbies.length > 0) && (
            <Card>
              <div className="mb-3 flex items-center gap-2">
                <Palette className="text-warning h-5 w-5" />
                <h2 className="text-base font-semibold text-[var(--text)]">Interests & Hobbies</h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profile.interests.map((i) => (
                  <Tag key={i} label={i} size="sm" variant="primary" />
                ))}
                {profile.hobbies.map((h) => (
                  <Tag key={h} label={h} size="sm" />
                ))}
              </div>
            </Card>
          )}

          {/* Social Links — bento-grid via shared component. */}
          <SocialLinksBento heading="Social links" links={candidateSocialLinks(profile)} />

          {/* Resume & Video */}
          {(profile.resume || profile.videoResumeUrl) && (
            <Card>
              <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Documents</h2>
              <div className="space-y-2">
                {/* The resumes they sent this company, each as it was sent */}
                {profile.sentResumes?.map((sent) => (
                  <Tooltip
                    key={sent.applicationId}
                    content={`Download the resume they sent with this application. ${RESUME_FOOTER_NOTE}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleResumeDownload({ applicationId: sent.applicationId })}
                      className="hover:border-primary flex w-full cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] p-3 text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      <FileText className="text-primary h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block text-[var(--text)]">Resume they sent you</span>
                        <span className="block truncate text-xs text-[var(--text-muted)]">
                          {formatFullDate(sent.sentAt)} · {sent.jobTitle}
                        </span>
                      </span>
                      <Download className="h-4 w-4 shrink-0" />
                    </button>
                  </Tooltip>
                ))}
                {profile.sentResumes?.length && profile.currentResume === 'OPEN' ? (
                  <Tooltip
                    content={`Download the resume on their profile now. ${RESUME_FOOTER_NOTE}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleResumeDownload({ version: 'current' })}
                      className="hover:border-primary flex w-full cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] p-3 text-sm text-[var(--text-secondary)] transition-colors"
                    >
                      <FileText className="text-primary h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block text-[var(--text)]">Their current resume</span>
                        <span className="block text-xs text-[var(--text-muted)]">
                          Changed since they applied
                        </span>
                      </span>
                      <Download className="h-4 w-4 shrink-0" />
                    </button>
                  </Tooltip>
                ) : null}
                {profile.sentResumes?.length && profile.currentResume === 'NOT_SHARED' ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    They have a different resume on their profile now. Applying shared the one
                    above.
                  </p>
                ) : null}
                {profile.resume && !profile.sentResumes?.length && (
                  <Tooltip content={`Download resume. ${RESUME_FOOTER_NOTE}`}>
                    <button
                      type="button"
                      onClick={() => handleResumeDownload()}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] p-3 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                    >
                      <FileText className="text-primary h-4 w-4" />
                      <span className="flex-1 text-left">
                        {profile.resumeOriginalName || 'Resume'}
                      </span>
                      <Download className="h-4 w-4" />
                    </button>
                  </Tooltip>
                )}
                {profile.videoResumeUrl && (
                  <a
                    href={profile.videoResumeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-3 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                  >
                    <Video className="text-error h-4 w-4" />
                    <span className="flex-1">Video Resume</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Application History */}
      {candidateApplications.length > 0 && (
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <FileText className="text-primary h-5 w-5" />
            <h2 className="text-lg font-semibold text-[var(--text)]">Application History</h2>
          </div>
          <div className="space-y-3">
            {candidateApplications.map((app) => {
              const badgeColor =
                statusColorMap[APPLICATION_STATUS_COLORS[app.status] || 'neutral'] || 'neutral';
              return (
                <div
                  key={app.id}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--border)] p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text)]">
                      {app.job?.title || 'Unknown Job'}
                    </p>
                    <div className="mt-0.5 flex items-center gap-3 text-xs text-[var(--text-muted)]">
                      {app.job?.location && <span>{app.job.location}</span>}
                      <span>Applied {formatRelativeDate(app.appliedAt)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {app.matchScore !== null && (
                      <span className="text-primary text-xs font-medium">
                        {Math.round(app.matchScore)}% match
                      </span>
                    )}
                    <Badge variant={badgeColor} size="sm">
                      {APPLICATION_STATUS_LABELS[app.status] || app.status}
                    </Badge>
                    <ApplicationResumeButton application={app} />
                    <Link href={ROUTES.EMPLOYER.APPLICATION_DETAIL(app.id)}>
                      <Button
                        variant="ghost"
                        size="sm"
                        tooltip="Their answers, cover letter and the resume they sent"
                      >
                        View application
                      </Button>
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </>
  );
}
