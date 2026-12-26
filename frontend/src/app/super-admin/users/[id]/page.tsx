'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import {
  Mail,
  Phone,
  Calendar,
  Clock,
  Shield,
  ShieldCheck,
  ShieldAlert,
  UserCog,
  Ban,
  CheckCircle,
  Trash2,
  AlertCircle,
  Key,
  Smartphone,
  Camera,
  X,
  Power,
  Monitor,
  Globe,
  LogOut,
  MessageCircle,
  User,
  Briefcase,
  Building2,
  Activity,
  MapPin,
  DollarSign,
  Code,
  Award,
  BookOpen,
  Linkedin,
  ExternalLink,
  Image as ImageIcon,
  Users,
  Target,
  TrendingUp,
  GraduationCap,
  Languages,
  Star,
  FolderOpen,
  FileCode,
  Heart,
  Lightbulb,
  Edit,
  Save,
  Lock,
  Palette,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import LockBanner from '@/components/admin/LockBanner';
import UserIdLine from '@/components/admin/UserIdLine';
import { useResourceLock } from '@/hooks/use-resource-lock';
import { PERM } from '@/constants/permissions';
import BrandIcon from '@/components/common/BrandIcon';
import { SiWhatsapp } from 'react-icons/si';
import Card from '@/components/ui/Card';
import { confirmDialog, promptDialog } from '@/components/ui/dialog-service';
import VerificationDetailModal from '@/components/verification/VerificationDetailModal';
import CandidateTrustChips from '@/components/verification/CandidateTrustChips';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Breadcrumb from '@/components/ui/Breadcrumb';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import Skeleton from '@/components/ui/Skeleton';
import Modal from '@/components/ui/Modal';
import Tabs from '@/components/ui/Tabs';
import Pagination from '@/components/ui/Pagination';
import OtpInput from '@/components/auth/OtpInput';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import { DataTable, sortParams } from '@/components/ui/data-table';
import { verificationService } from '@/services/verification.service';
import { usePermissions } from '@/hooks/use-permissions';
import {
  ID_DOCUMENT_OPTIONS,
  STATUS_META,
  VERIFICATION_TYPE_LABELS,
  displayStatus,
} from '@/lib/verification';
import type { VerificationType } from '@/types/verification';
import {
  ManagedEmailSection,
  ManagedMobileSection,
  ManagedWhatsappSection,
} from '@/components/super-admin/ManagedContactSections';
import { QUERY_KEYS } from '@/constants/config';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { usePasswordRules } from '@/hooks/use-security-config';
import { useListHref, useUrlNumber, useUrlServerSort } from '@/hooks/use-url-state';
import { ROUTES } from '@/constants/routes';
import { NOTICE_PERIOD_LABELS, ROLE_LABELS } from '@/constants/enums';
import { formatDate, jobPostedAt, userPicture } from '@/lib/utils';
import { policyTitle, workplacePolicyList } from '@/lib/company-profile';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '@/types/auth';
import type { ApiError } from '@/types/api';
import type { CandidateProfile } from '@/types/candidate';
import { educationTitle } from '@/utils/education';
import type { CompanyProfile } from '@/types/employer';
import RoleBadge from '@/components/team/RoleBadge';
import type { AuditLog, JobApplication, JobPost, VerificationRequest } from '@/types/admin';
import {
  UserFollowingPanel,
  CompanyFollowersPanel,
} from '@/components/super-admin/FollowDrillPanels';
import AuditHistoryLink from '@/components/audit/AuditHistoryLink';
import CandidateResumesCard from '@/components/super-admin/CandidateResumesCard';
import CandidateDetailsCard from '@/components/super-admin/details/CandidateDetailsCard';
import CompanyDetailsCard from '@/components/super-admin/details/CompanyDetailsCard';
import EmployerTypeTags from '@/components/employer/EmployerTypeTags';
import ApplicationResumeButtons from '@/components/super-admin/ApplicationResumeButtons';
import EmployerVendorActivity from '@/components/super-admin/vendor-activity/EmployerVendorActivity';
import BenefitSections from '@/components/benefits/BenefitSections';
import { companyBenefitItems } from '@/lib/benefits-catalog';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const roleChangeOptions = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));

/** The days each notice period choice stands for (edited in days, saved as a choice). */
const NOTICE_PERIOD_DAYS: Record<string, number> = {
  IMMEDIATE: 0,
  FIFTEEN_DAYS: 15,
  THIRTY_DAYS: 30,
  SIXTY_DAYS: 60,
  NINETY_DAYS: 90,
  MORE_THAN_NINETY_DAYS: 120,
};

// Editable field component
interface EditableFieldProps {
  value: string | number | boolean | null | undefined;
  /** What it reads when not being edited, when that differs from the value edited */
  display?: string | null;
  onSave: (newValue: string | number | boolean) => Promise<void>;
  type?: 'text' | 'number' | 'textarea' | 'boolean';
  maxLength?: number;
  placeholder?: string;
  className?: string;
}

function EditableField({
  value,
  display,
  onSave,
  type = 'text',
  maxLength,
  placeholder,
  className = '',
}: EditableFieldProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState<string | number>(value != null ? String(value) : '');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (editValue === value) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    try {
      await onSave(
        type === 'number'
          ? Number(editValue)
          : type === 'boolean'
            ? editValue === 'true'
            : editValue,
      );
      setIsEditing(false);
      showToast.success('Field updated successfully');
    } catch (error) {
      showToast.error('Failed to update field');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setEditValue(value != null ? String(value) : '');
    setIsEditing(false);
  };

  if (type === 'boolean') {
    return (
      <div className={`flex items-center gap-2 ${className}`}>
        <span>{value ? 'Yes' : 'No'}</span>
        {!isEditing ? (
          <Tooltip content="Edit this field">
            <button
              onClick={() => setIsEditing(true)}
              className="text-primary hover:text-primary/80 cursor-pointer p-1"
              aria-label="Edit"
            >
              <Edit className="h-4 w-4" />
            </button>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-2">
            <Select
              options={[
                { value: 'true', label: 'Yes' },
                { value: 'false', label: 'No' },
              ]}
              value={String(editValue)}
              onChange={(v) => setEditValue(v)}
            />
            <Tooltip content="Save changes">
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="text-success hover:text-success/80 cursor-pointer p-1"
                aria-label="Save"
              >
                <Save className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip content="Discard changes">
              <button
                onClick={handleCancel}
                disabled={isSaving}
                className="text-error hover:text-error/80 cursor-pointer p-1"
                aria-label="Cancel"
              >
                <X className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    );
  }

  if (!isEditing) {
    return (
      <div className={`group flex items-center gap-2 ${className}`}>
        <span>{display || value || placeholder || '—'}</span>
        <Tooltip content="Edit this field">
          <button
            onClick={() => {
              setEditValue(value != null ? String(value) : '');
              setIsEditing(true);
            }}
            className="text-primary hover:text-primary/80 cursor-pointer p-1 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100"
            aria-label="Edit"
          >
            <Edit className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {type === 'textarea' ? (
        <textarea
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          maxLength={maxLength}
          placeholder={placeholder}
          className="flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[var(--text)]"
          rows={3}
          autoFocus
        />
      ) : (
        <Input
          type={type}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          maxLength={maxLength}
          placeholder={placeholder}
          className="flex-1"
          autoFocus
        />
      )}
      <Tooltip content="Save changes">
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="text-success hover:text-success/80 cursor-pointer p-1"
          aria-label="Save"
        >
          <Save className="h-4 w-4" />
        </button>
      </Tooltip>
      <Tooltip content="Discard changes">
        <button
          onClick={handleCancel}
          disabled={isSaving}
          className="text-error hover:text-error/80 cursor-pointer p-1"
          aria-label="Cancel"
        >
          <X className="h-4 w-4" />
        </button>
      </Tooltip>
    </div>
  );
}

export default function SuperAdminUserDetailPage() {
  const params = useParams();
  // "Back to Users" returns to the list as it was left
  const usersHref = useListHref(ROUTES.SUPER_ADMIN.USERS);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const searchParams = useSearchParams();
  const otpConfig = useOtpConfig();
  const passwordRules = usePasswordRules();
  const userId = params.id as string;
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Presence + edit lock. Same `resourceType` as `/admin/users/[id]`, so the
   * two screens see each other — an admin on one and a super-admin on the
   * other are editing the same record and now know it.
   *
   * This page became editable by any admin holding
   * `users.candidates.profile.edit` when the super-admin router was widened,
   * while its lower-privilege twin already had presence. That inversion is
   * what this closes.
   */
  const lock = useResourceLock('User', userId);

  // Tab state
  type TabKey =
    | 'account'
    | 'profile'
    | 'applications'
    | 'jobs'
    | 'vendors'
    | 'activity'
    | 'verification';
  const validTabs: TabKey[] = [
    'account',
    'profile',
    'applications',
    'jobs',
    'vendors',
    'activity',
    'verification',
  ];
  const [activeTab, setActiveTab] = useState<TabKey>('account');

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && validTabs.includes(tab as TabKey)) {
      setActiveTab(tab as TabKey);
    }
  }, [searchParams]);

  const handleTabChange = (key: string) => {
    setActiveTab(key as TabKey);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState({}, '', url.toString());
  };

  // Modals
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendDuration, setSuspendDuration] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [newRole, setNewRole] = useState('');
  const [showResetPwModal, setShowResetPwModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'send' | 'verify'>('send');
  const [resetOtp, setResetOtp] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [resetSuperAdminPassword, setResetSuperAdminPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetErrors, setResetErrors] = useState<Record<string, string>>({});
  const [isSendingResetLink, setIsSendingResetLink] = useState(false);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer((p) => p - 1), 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  const closeResetPwModal = () => {
    setShowResetPwModal(false);
    setNewPassword('');
    setResetStep('send');
    setResetOtp('');
    setResendTimer(0);
    setResetSuperAdminPassword('');
    setResetConfirmPassword('');
    setResetErrors({});
  };

  // Edit profile
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editMobileNumber, setEditMobileNumber] = useState('');
  const [editWhatsappNumber, setEditWhatsappNumber] = useState('');
  const [editIsMobileVerified, setEditIsMobileVerified] = useState(false);
  const [editIsWhatsappVerified, setEditIsWhatsappVerified] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId),
    queryFn: () => adminService.getUserDetails(userId),
    enabled: !!userId,
  });

  const user = data?.data;
  const isAdminPasswordFlow = user?.role === 'ADMIN';

  const validateAdminPasswordForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!resetSuperAdminPassword) errs.password = 'Your password is required';
    if (!newPassword) errs.newPassword = 'New password is required';
    else if (newPassword.length < passwordRules.MIN_LENGTH)
      errs.newPassword = `Password must be at least ${passwordRules.MIN_LENGTH} characters`;
    if (!resetConfirmPassword) errs.confirmPassword = 'Please confirm the new password';
    else if (newPassword !== resetConfirmPassword) errs.confirmPassword = 'Passwords do not match';
    setResetErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSendResetOtp = async () => {
    if (isAdminPasswordFlow) {
      if (!validateAdminPasswordForm()) return;
    }
    setIsSendingOtp(true);
    try {
      if (isAdminPasswordFlow) {
        await adminService.initiateAdminPasswordChange(userId, {
          password: resetSuperAdminPassword,
          newPassword,
        });
      } else {
        await adminService.sendPasswordResetOtp(userId);
      }
      showToast.success('Verification code sent to user email');
      setResetStep('verify');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setResetErrors({});
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to send verification code');
    } finally {
      setIsSendingOtp(false);
    }
  };

  // The account chooses its own new password from a one-hour emailed link
  const handleSendResetLink = async () => {
    setIsSendingResetLink(true);
    try {
      const res = await adminService.sendPasswordResetLink(userId);
      showToast.success(res.message || 'Password reset link sent');
      closeResetPwModal();
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || "The reset link couldn't be sent");
    } finally {
      setIsSendingResetLink(false);
    }
  };

  const handleResendResetOtp = async () => {
    setIsResending(true);
    try {
      if (isAdminPasswordFlow) {
        await adminService.resendAdminPasswordOtp(userId);
      } else {
        await adminService.sendPasswordResetOtp(userId);
      }
      showToast.success('New verification code sent!');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
      setResetOtp('');
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to resend code');
    } finally {
      setIsResending(false);
    }
  };

  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({
    queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId),
    queryFn: () => adminService.getUserSessions(userId),
    enabled: !!userId,
  });

  const sessions = sessionsData?.data || [];

  // Pagination state for new tabs — kept in the address per list, so a reload
  // or coming back keeps each tab's page and sort
  const [applicationsPage, setApplicationsPage] = useUrlNumber('applications.page', 1);
  const [jobsPage, setJobsPage] = useUrlNumber('jobs.page', 1);
  const [applicationsSort, setApplicationsSort] = useUrlServerSort('applications.sort');
  const [jobsSort, setJobsSort] = useUrlServerSort('jobs.sort');
  const [activityPage, setActivityPage] = useUrlNumber('activity.page', 1);
  const [verificationsPage, setVerificationsPage] = useUrlNumber('verifications.page', 1);

  // Applications query
  const { data: applicationsData, isLoading: applicationsLoading } = useQuery({
    queryKey: ['admin', 'user-applications', userId, applicationsPage, applicationsSort],
    queryFn: () =>
      adminService.getUserApplications(userId, applicationsPage, 20, sortParams(applicationsSort)),
    enabled: !!userId && activeTab === 'applications',
  });

  // Jobs query
  const { data: jobsData, isLoading: jobsLoading } = useQuery({
    queryKey: ['admin', 'user-jobs', userId, jobsPage, jobsSort],
    queryFn: () => adminService.getUserJobs(userId, jobsPage, 20, sortParams(jobsSort)),
    enabled: !!userId && activeTab === 'jobs',
  });

  // Activity query
  const { data: activityData, isLoading: activityLoading } = useQuery({
    queryKey: ['admin', 'audit-logs', { performedBy: userId, page: activityPage }],
    queryFn: () =>
      adminService.getAuditLogs({ performedBy: userId, page: activityPage, limit: 20 }),
    enabled: !!userId && activeTab === 'activity',
  });

  // Verifications query
  const { data: verificationsData, isLoading: verificationsLoading } = useQuery({
    queryKey: ['admin', 'user-verifications', userId, verificationsPage],
    queryFn: () => adminService.getUserVerifications(userId, verificationsPage, 20),
    enabled: !!userId && activeTab === 'verification',
  });

  const invalidateUser = () =>
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });

  const suspendMutation = useMutation({
    mutationFn: ({ reason, duration }: { reason: string; duration?: number }) =>
      adminService.suspendUser(userId, { reason, duration }),
    onSuccess: () => {
      showToast.success('User suspended successfully');
      invalidateUser();
      setShowSuspendModal(false);
      setSuspendReason('');
      setSuspendDuration('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to suspend user');
    },
  });

  const activateMutation = useMutation({
    mutationFn: () => adminService.activateUser(userId),
    onSuccess: () => {
      showToast.success('User activated successfully');
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to activate user');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => adminService.deleteUser(userId),
    onSuccess: () => {
      showToast.success('User deleted successfully');
      router.push(ROUTES.SUPER_ADMIN.USERS);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to delete user');
    },
  });

  const roleChangeMutation = useMutation({
    mutationFn: (role: Role) => adminService.updateUserRole(userId, { role }),
    onSuccess: () => {
      showToast.success('User role updated successfully');
      invalidateUser();
      setShowRoleModal(false);
      setNewRole('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update role');
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ pw, otp }: { pw: string; otp: string }) => {
      if (isAdminPasswordFlow) {
        return adminService.confirmAdminPasswordChange(userId, { otp });
      }
      return adminService.resetUserPassword(userId, { newPassword: pw, otp });
    },
    onSuccess: () => {
      showToast.success('Password reset successfully — all sessions revoked');
      closeResetPwModal();
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId) });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to reset password');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: () => adminService.deactivateUser(userId),
    onSuccess: () => {
      showToast.success('User deactivated');
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to deactivate user');
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: (data: Parameters<typeof adminService.updateUserProfile>[1]) =>
      adminService.updateUserProfile(userId, data),
    onSuccess: () => {
      showToast.success('Profile updated');
      invalidateUser();
      setIsEditing(false);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update profile');
    },
  });

  const uploadAvatarMutation = useMutation({
    mutationFn: (file: File) => adminService.uploadUserAvatar(userId, file),
    onSuccess: () => {
      showToast.success('Avatar uploaded');
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to upload avatar');
    },
  });

  const removeAvatarMutation = useMutation({
    mutationFn: () => adminService.removeUserAvatar(userId),
    onSuccess: () => {
      showToast.success('Avatar removed');
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to remove avatar');
    },
  });

  const updateCandidateProfileMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      adminService.updateCandidateProfile(userId, data),
    onSuccess: () => {
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update candidate profile');
    },
  });

  const updateCompanyProfileMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => adminService.updateCompanyProfile(userId, data),
    onSuccess: () => {
      invalidateUser();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update company profile');
    },
  });

  const revokeSessionsMutation = useMutation({
    mutationFn: () => adminService.revokeUserSessions(userId),
    onSuccess: () => {
      showToast.success('All sessions revoked');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId) });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to revoke sessions');
    },
  });

  const updateVerificationMutation = useMutation({
    mutationFn: ({
      verificationId,
      status,
      reason,
    }: {
      verificationId: string;
      status: 'APPROVED' | 'REJECTED' | 'REQUESTED_CHANGES';
      reason?: string;
    }) => adminService.updateVerificationStatus(verificationId, status, reason),
    onSuccess: () => {
      showToast.success('Verification status updated');
      queryClient.invalidateQueries({ queryKey: ['admin', 'user-verifications', userId] });
      // An employer's approval turns the company badge on
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });
      queryClient.invalidateQueries({ queryKey: ['verifications'] });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update verification');
    },
  });

  // Take the company's Verified badge off, however it was granted
  const revokeCompanyMutation = useMutation({
    mutationFn: (reason: string) => verificationService.revokeCompanyVerification(userId, reason),
    onSuccess: () => {
      showToast.success('Verified badge removed');
      queryClient.invalidateQueries({ queryKey: ['admin', 'user-verifications', userId] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });
      queryClient.invalidateQueries({ queryKey: ['verifications'] });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to remove the verified badge');
    },
  });
  const canRevokeCompany = can(PERM.VERIFICATIONS_EMPLOYER_REVOKE);

  // One request's checks and documents (the verification queue's modal):
  // a request is approved from there, after looking, never in one click
  const [verificationDetailId, setVerificationDetailId] = useState<string | null>(null);
  const canDecideVerifications =
    can(PERM.VERIFICATIONS_CANDIDATE_APPROVE) || can(PERM.VERIFICATIONS_EMPLOYER_APPROVE);
  const canRevokeVerification = (role: string | undefined) =>
    role === 'EMPLOYER'
      ? can(PERM.VERIFICATIONS_EMPLOYER_REVOKE)
      : can(PERM.VERIFICATIONS_CANDIDATE_REVOKE);

  // Withdraw one approval (a candidate's ID or job check, say)
  const revokeVerificationMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      verificationService.revokeVerification(id, reason),
    onSuccess: () => {
      showToast.success('Verification revoked');
      setVerificationDetailId(null);
      queryClient.invalidateQueries({ queryKey: ['admin', 'user-verifications', userId] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });
      queryClient.invalidateQueries({ queryKey: ['verifications'] });
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to revoke the verification');
    },
  });
  const askRevokeVerification = async (id: string) => {
    const reason = await promptDialog({
      title: 'Revoke this verification',
      label: 'Reason (sent to the user):',
      required: true,
    });
    if (reason && reason.trim().length >= 5) {
      revokeVerificationMutation.mutate({ id, reason: reason.trim() });
    } else if (reason) {
      showToast.error('Give a reason of at least 5 characters');
    }
  };

  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingSessionId(sessionId);
    try {
      await adminService.revokeUserSession(userId, sessionId);
      showToast.success('Session revoked');
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId) });
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to revoke session');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast.error('Image must be under 5 MB');
      return;
    }
    uploadAvatarMutation.mutate(file);
  };

  const isAdminTarget = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  // Check if there are any unsaved changes in edit mode
  const hasUnsavedChanges = useMemo(() => {
    if (!isEditing || !user) return false;

    // Check name changes
    if (editFirstName !== (user.firstName || '')) return true;
    if (editLastName !== (user.lastName || '')) return true;

    // Check other fields only for non-admin targets
    if (!isAdminTarget) {
      if (editEmail !== user.email) return true;
      const effectiveMobile = editMobileNumber.trim() || null;
      if (effectiveMobile !== (user.mobileNumber || null)) return true;
      if (editIsMobileVerified !== user.isMobileVerified) return true;
      const effectiveWhatsapp = editWhatsappNumber.trim() || null;
      if (effectiveWhatsapp !== (user.whatsappNumber || null)) return true;
      if (editIsWhatsappVerified !== user.isWhatsappVerified) return true;
    }

    return false;
  }, [
    isEditing,
    user,
    editFirstName,
    editLastName,
    editEmail,
    editMobileNumber,
    editWhatsappNumber,
    editIsMobileVerified,
    editIsWhatsappVerified,
    isAdminTarget,
  ]);

  const startEditing = () => {
    if (!user) return;
    setEditFirstName(user.firstName || '');
    setEditLastName(user.lastName || '');
    if (!isAdminTarget) {
      setEditEmail(user.email);
      setEditMobileNumber(user.mobileNumber || '');
      setEditWhatsappNumber(user.whatsappNumber || '');
      setEditIsMobileVerified(user.isMobileVerified);
      setEditIsWhatsappVerified(user.isWhatsappVerified);
    }
    setIsEditing(true);
  };

  const handleSaveProfile = () => {
    if (!user) return;
    const updates: Record<string, unknown> = {};
    if (editFirstName && editFirstName !== user.firstName) updates.firstName = editFirstName;
    if (editLastName && editLastName !== user.lastName) updates.lastName = editLastName;

    // Only include email/mobile/whatsapp for non-admin targets (admin uses OTP routes)
    if (!isAdminTarget) {
      if (editEmail && editEmail !== user.email) updates.email = editEmail;

      const effectiveMobile = editMobileNumber.trim() || null;
      if (effectiveMobile !== (user.mobileNumber || null)) updates.mobileNumber = effectiveMobile;
      if (editIsMobileVerified !== user.isMobileVerified)
        updates.isMobileVerified = editIsMobileVerified;

      const effectiveWhatsapp = editWhatsappNumber.trim() || null;
      if (effectiveWhatsapp !== (user.whatsappNumber || null))
        updates.whatsappNumber = effectiveWhatsapp;
      if (editIsWhatsappVerified !== user.isWhatsappVerified)
        updates.isWhatsappVerified = editIsWhatsappVerified;
    }

    if (Object.keys(updates).length === 0) {
      setIsEditing(false);
      return;
    }
    updateProfileMutation.mutate(updates as Parameters<typeof adminService.updateUserProfile>[1]);
  };

  const getRoleBadgeVariant = (role: string): BadgeVariant => {
    switch (role) {
      case 'SUPER_ADMIN':
        return 'error';
      case 'ADMIN':
        return 'warning';
      case 'EMPLOYER':
        return 'info';
      case 'CANDIDATE':
        return 'success';
      default:
        return 'neutral';
    }
  };

  const parseUserAgent = (ua: string | null) => {
    if (!ua) return 'Unknown Device';
    if (ua.includes('Chrome')) return 'Chrome';
    if (ua.includes('Firefox')) return 'Firefox';
    if (ua.includes('Safari')) return 'Safari';
    if (ua.includes('Edge')) return 'Edge';
    return ua.slice(0, 40);
  };

  // Helper component for info items. `icon` is widened from
  // `LucideIcon` to any component accepting a `className` — covers
  // both lucide icons and `react-icons/si` brand SVGs (e.g. SiWhatsapp)
  // which share the same call shape.
  const InfoItem = ({
    icon: Icon,
    label,
    value,
  }: {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    value: string;
  }) => (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Icon className="h-3.5 w-3.5" />
        <span>{label}</span>
      </div>
      <p className="mt-1 text-sm font-medium text-[var(--text)]">{value}</p>
    </div>
  );

  // An employer's vendor activity names the vendors and what was sent: the
  // vendors view and leads permissions, as its API needs (22 Nov 2026)
  const canSeeVendorActivity =
    user?.role === 'EMPLOYER' && can(PERM.VENDORS_VIEW) && can(PERM.VENDORS_LEADS);

  // Tab items definition
  const tabItems = [
    { key: 'account' as const, label: 'Account' },
    { key: 'profile' as const, label: 'Profile' },
    ...(user?.role === 'CANDIDATE'
      ? [{ key: 'applications' as const, label: 'Applications' }]
      : []),
    ...(user?.role === 'EMPLOYER' ? [{ key: 'jobs' as const, label: 'Jobs' }] : []),
    // Its requests to vendors and the vendors that connected with it (22 Nov
    // 2026): they name the other side, so the vendor leads permission too
    ...(canSeeVendorActivity ? [{ key: 'vendors' as const, label: 'Vendors' }] : []),
    { key: 'activity' as const, label: 'Activity' },
    { key: 'verification' as const, label: 'Verification' },
  ];

  // Candidate Profile Viewer Component
  const CandidateProfileViewer = ({ profile }: { profile: CandidateProfile }) => {
    const completeness = profile.profileCompleteness || 0;
    return (
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Sidebar */}
        <div className="space-y-6">
          {/* Profile Completeness */}
          <Card>
            <h3 className="mb-4 text-lg font-semibold text-[var(--text)]">Profile Completeness</h3>
            <div className="relative pt-1">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-2xl font-semibold text-[var(--text)]">{completeness}%</span>
                <span
                  className={`text-xs ${
                    completeness < 50
                      ? 'text-error'
                      : completeness < 80
                        ? 'text-warning'
                        : 'text-success'
                  }`}
                >
                  {completeness < 50 ? 'Low' : completeness < 80 ? 'Good' : 'Excellent'}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-[var(--bg-secondary)]">
                <div
                  style={{ width: `${completeness}%` }}
                  className={`h-full ${
                    completeness < 50
                      ? 'bg-[var(--error)]'
                      : completeness < 80
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--success)]'
                  }`}
                />
              </div>
            </div>
          </Card>

          {/* Quick Info */}
          <Card>
            <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">Quick Info</h3>
            <div className="space-y-2 text-sm">
              <div>
                <p className="text-xs text-[var(--text-muted)]">Headline</p>
                <EditableField
                  value={profile.headline}
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ headline: val });
                  }}
                  type="text"
                  maxLength={200}
                  placeholder="No headline set"
                  className="font-medium"
                />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Company</p>
                <EditableField
                  value={profile.currentCompany}
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ currentCompany: val });
                  }}
                  type="text"
                  maxLength={200}
                  placeholder="No company set"
                />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Role</p>
                <EditableField
                  value={profile.currentRole}
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ currentRole: val });
                  }}
                  type="text"
                  maxLength={200}
                  placeholder="No role set"
                />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Experience</p>
                <EditableField
                  value={profile.experienceYears}
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ experienceYears: val });
                  }}
                  type="number"
                  placeholder="0"
                />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Expected Salary (minimum)</p>
                {/* The column is expectedSalaryMin; the API's expectedSalary saves to it */}
                <EditableField
                  value={profile.expectedSalaryMin ?? profile.expectedSalary}
                  display={
                    profile.expectedSalaryMin != null
                      ? `${(profile.salaryCurrency || 'INR').toUpperCase()} ${Number(
                          profile.expectedSalaryMin,
                        ).toLocaleString('en-IN')}`
                      : null
                  }
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ expectedSalary: val });
                  }}
                  type="number"
                  placeholder="Not specified"
                />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">Notice Period (days)</p>
                {/* The profile holds a choice (30 days, 60 days...); it is edited in
                    days and saved as the nearest choice at or above them */}
                <EditableField
                  value={profile.noticePeriod ? NOTICE_PERIOD_DAYS[profile.noticePeriod] : null}
                  display={
                    profile.noticePeriod
                      ? NOTICE_PERIOD_LABELS[profile.noticePeriod] || profile.noticePeriod
                      : null
                  }
                  onSave={async (val) => {
                    await updateCandidateProfileMutation.mutateAsync({ noticePeriod: val });
                  }}
                  type="number"
                  placeholder="Not specified"
                />
              </div>
            </div>
          </Card>

          {/* Contact, work preferences and additional info: in Profile details */}
        </div>

        {/* Main Content */}
        <div className="space-y-6 lg:col-span-2">
          {/* Resumes: uploaded, kept and generated, each viewable and downloadable */}
          <CandidateResumesCard userId={userId} />

          {/* Every profile field, grouped; empty ones say Not provided */}
          <CandidateDetailsCard profile={profile} />

          {/* Skills */}
          {profile.skills?.length > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Code className="h-5 w-5" />
                Skills
              </h3>
              <div className="flex flex-wrap gap-2">
                {profile.skills.map((skill: string, i: number) => (
                  <Tag key={i} label={skill} variant="primary" size="sm" />
                ))}
              </div>
            </Card>
          )}

          {/* Languages */}
          {profile.languages?.length > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Languages className="h-5 w-5" />
                Languages
              </h3>
              <div className="flex flex-wrap gap-2">
                {profile.languages.map((lang: string, i: number) => (
                  <Badge key={i} variant="info" size="sm">
                    {lang}
                  </Badge>
                ))}
              </div>
            </Card>
          )}

          {/* Education */}
          {(profile.education?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <GraduationCap className="h-5 w-5" />
                Education
              </h3>
              <div className="space-y-4 border-l-2 border-[var(--border)] pl-4">
                {profile.education!.map((edu, i) => (
                  <div key={i} className="relative">
                    <div className="border-primary absolute top-1.5 -left-[1.3rem] h-2.5 w-2.5 rounded-full border-2 bg-white" />
                    <p className="font-semibold text-[var(--text)]">{edu.institution}</p>
                    <p className="text-sm text-[var(--text)]">{educationTitle(edu)}</p>
                    {(edu.startDate || edu.endDate) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {edu.startDate} - {edu.endDate || 'Present'}
                      </p>
                    )}
                    {edu.grade && (
                      <p className="text-sm text-[var(--text-muted)]">Grade: {edu.grade}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Experience */}
          {(profile.experience?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Briefcase className="h-5 w-5" />
                Experience
              </h3>
              <div className="space-y-4 border-l-2 border-[var(--border)] pl-4">
                {profile.experience!.map((exp, i) => (
                  <div key={i} className="relative">
                    <div className="border-primary absolute top-1.5 -left-[1.3rem] h-2.5 w-2.5 rounded-full border-2 bg-white" />
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-[var(--text)]">{exp.company}</p>
                        <p className="text-sm text-[var(--text)]">{exp.role}</p>
                      </div>
                      {exp.isCurrent && (
                        <Badge variant="success" size="sm">
                          Current
                        </Badge>
                      )}
                    </div>
                    {(exp.startDate || exp.endDate) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {exp.startDate} - {exp.endDate || 'Present'}
                      </p>
                    )}
                    {exp.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{exp.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Certifications */}
          {(profile.certifications?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Award className="h-5 w-5" />
                Certifications
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.certifications!.map((cert, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{cert.name}</p>
                    {cert.issuer && (
                      <p className="text-sm text-[var(--text-muted)]">{cert.issuer}</p>
                    )}
                    {cert.issueDate && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Issued: {cert.issueDate}
                        {cert.expiryDate && ` | Expires: ${cert.expiryDate}`}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Projects */}
          {(profile.projects?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <FolderOpen className="h-5 w-5" />
                Projects
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.projects!.map((project, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{project.name}</p>
                    {project.description && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{project.description}</p>
                    )}
                    {project.url && (
                      <Tooltip content="Open project link">
                        <a
                          href={project.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          View Project <ExternalLink className="h-3 w-3" />
                        </a>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* IT Skills */}
          {(profile.itSkills?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <FileCode className="h-5 w-5" />
                IT Skills
              </h3>
              <DataTable
                id="sa-user-it-skills"
                data={profile.itSkills!}
                rowKey={(_skill, i) => String(i)}
                exportCsv="it-skills"
                searchPlaceholder="Search skills…"
                headRowClassName="border-b border-[var(--border)]"
                rowClassName="border-b border-[var(--border)] last:border-0"
                columns={[
                  {
                    id: 'technology',
                    header: 'Technology',
                    value: (skill) => skill.technology,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-[var(--text)]',
                    cell: (skill) => skill.technology,
                  },
                  {
                    id: 'version',
                    header: 'Version',
                    value: (skill) => skill.version,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-[var(--text-muted)]',
                    cell: (skill) => skill.version || '—',
                  },
                  {
                    id: 'proficiency',
                    header: 'Proficiency',
                    type: 'enum',
                    filter: true,
                    value: (skill) => skill.proficiency,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2',
                    cell: (skill) => (
                      <Badge variant="info" size="sm">
                        {skill.proficiency}
                      </Badge>
                    ),
                  },
                  {
                    id: 'years',
                    header: 'Years',
                    type: 'number',
                    value: (skill) => skill.experienceYears,
                    headerClassName: 'pb-2 text-right font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-right text-[var(--text)]',
                    cell: (skill) => skill.experienceYears || '—',
                  },
                  {
                    id: 'lastUsed',
                    header: 'Last Used',
                    value: (skill) => skill.lastUsed,
                    headerClassName: 'pb-2 text-right font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-right text-[var(--text-muted)]',
                    cell: (skill) => skill.lastUsed || '—',
                  },
                ]}
              />
            </Card>
          )}

          {/* Skills with Proficiency */}
          {(profile.skillsWithProficiency?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Star className="h-5 w-5" />
                Skills with Proficiency
              </h3>
              <DataTable
                id="sa-user-skills"
                data={profile.skillsWithProficiency!}
                rowKey={(_skill, i) => String(i)}
                exportCsv="skills"
                searchPlaceholder="Search skills…"
                headRowClassName="border-b border-[var(--border)]"
                rowClassName="border-b border-[var(--border)] last:border-0"
                columns={[
                  {
                    id: 'skill',
                    header: 'Skill',
                    value: (skill) => skill.skill,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-[var(--text)]',
                    cell: (skill) => skill.skill,
                  },
                  {
                    id: 'proficiency',
                    header: 'Proficiency',
                    type: 'enum',
                    filter: true,
                    value: (skill) => skill.proficiency,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2',
                    cell: (skill) => (
                      <Badge
                        variant={
                          skill.proficiency === 'EXPERT'
                            ? 'success'
                            : skill.proficiency === 'ADVANCED'
                              ? 'info'
                              : 'neutral'
                        }
                        size="sm"
                      >
                        {skill.proficiency}
                      </Badge>
                    ),
                  },
                  {
                    id: 'years',
                    header: 'Years',
                    type: 'number',
                    value: (skill) => skill.years,
                    headerClassName: 'pb-2 text-right font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-right text-[var(--text)]',
                    cell: (skill) => skill.years || '—',
                  },
                ]}
              />
            </Card>
          )}

          {/* Language Proficiency */}
          {(profile.languageProficiency?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Languages className="h-5 w-5" />
                Language Proficiency
              </h3>
              <DataTable
                id="sa-user-languages"
                data={profile.languageProficiency!}
                rowKey={(_lang, i) => String(i)}
                exportCsv="languages"
                search={false}
                headRowClassName="border-b border-[var(--border)]"
                rowClassName="border-b border-[var(--border)] last:border-0"
                columns={[
                  {
                    id: 'language',
                    header: 'Language',
                    value: (lang) => lang.language,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-[var(--text)]',
                    cell: (lang) => lang.language,
                  },
                  {
                    id: 'proficiency',
                    header: 'Proficiency',
                    type: 'enum',
                    value: (lang) => lang.proficiency,
                    headerClassName: 'pb-2 text-left font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2',
                    cell: (lang) => (
                      <Badge variant="info" size="sm">
                        {lang.proficiency}
                      </Badge>
                    ),
                  },
                  ...(['read', 'write', 'speak'] as const).map((skill) => ({
                    id: skill,
                    header: skill[0].toUpperCase() + skill.slice(1),
                    type: 'boolean' as const,
                    value: (lang: NonNullable<typeof profile.languageProficiency>[number]) =>
                      Boolean(lang[skill]),
                    headerClassName: 'pb-2 text-center font-medium text-[var(--text-muted)]',
                    cellClassName: 'py-2 text-center',
                    cell: (lang: NonNullable<typeof profile.languageProficiency>[number]) =>
                      lang[skill] ? '✓' : '—',
                  })),
                ]}
              />
            </Card>
          )}

          {/* Publications */}
          {(profile.publications?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <BookOpen className="h-5 w-5" />
                Publications
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.publications!.map((pub, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{pub.title}</p>
                    {pub.publisher && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{pub.publisher}</p>
                    )}
                    {pub.publicationDate && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Published: {pub.publicationDate}
                      </p>
                    )}
                    {pub.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{pub.description}</p>
                    )}
                    {pub.authors && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Authors: {pub.authors}
                      </p>
                    )}
                    {pub.url && (
                      <Tooltip content="Open publication link">
                        <a
                          href={pub.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          View Publication <ExternalLink className="h-3 w-3" />
                        </a>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Patents */}
          {(profile.patents?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Award className="h-5 w-5" />
                Patents
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.patents!.map((patent, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <div className="flex items-start justify-between">
                      <p className="font-medium text-[var(--text)]">{patent.title}</p>
                      {patent.status && (
                        <Badge
                          variant={patent.status === 'GRANTED' ? 'success' : 'warning'}
                          size="sm"
                        >
                          {patent.status}
                        </Badge>
                      )}
                    </div>
                    {patent.patentOffice && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{patent.patentOffice}</p>
                    )}
                    {patent.patentNumber && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Patent #: {patent.patentNumber}
                      </p>
                    )}
                    {(patent.filingDate || patent.issueDate) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {patent.filingDate && `Filed: ${patent.filingDate}`}
                        {patent.issueDate && ` | Issued: ${patent.issueDate}`}
                      </p>
                    )}
                    {patent.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{patent.description}</p>
                    )}
                    {patent.inventors && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Inventors: {patent.inventors}
                      </p>
                    )}
                    {patent.url && (
                      <Tooltip content="Open patent link">
                        <a
                          href={patent.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          View Patent <ExternalLink className="h-3 w-3" />
                        </a>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Awards */}
          {(profile.awards?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Award className="h-5 w-5" />
                Awards & Honors
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.awards!.map((award, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{award.title}</p>
                    {award.issuer && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{award.issuer}</p>
                    )}
                    {award.date && (
                      <p className="text-xs text-[var(--text-muted)]">Awarded: {award.date}</p>
                    )}
                    {award.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{award.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Courses */}
          {(profile.courses?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <BookOpen className="h-5 w-5" />
                Courses & Training
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.courses!.map((course, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{course.name}</p>
                    {course.provider && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{course.provider}</p>
                    )}
                    {course.completionDate && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Completed: {course.completionDate}
                      </p>
                    )}
                    {course.associatedWith && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Associated: {course.associatedWith}
                      </p>
                    )}
                    {course.url && (
                      <Tooltip content="Open certificate link">
                        <a
                          href={course.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
                        >
                          View Certificate <ExternalLink className="h-3 w-3" />
                        </a>
                      </Tooltip>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Test Scores */}
          {(profile.testScores?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Star className="h-5 w-5" />
                Test Scores
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.testScores!.map((test, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <div className="flex items-start justify-between">
                      <p className="font-medium text-[var(--text)]">{test.testName}</p>
                      {test.score && (
                        <Badge variant="success" size="sm">
                          {test.score}
                        </Badge>
                      )}
                    </div>
                    {test.dateOfExam && (
                      <p className="text-xs text-[var(--text-muted)]">Taken: {test.dateOfExam}</p>
                    )}
                    {test.associatedWith && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Associated: {test.associatedWith}
                      </p>
                    )}
                    {test.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{test.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Volunteer Experience */}
          {(profile.volunteerExperience?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Heart className="h-5 w-5" />
                Volunteer Experience
              </h3>
              <div className="space-y-4 border-l-2 border-[var(--border)] pl-4">
                {profile.volunteerExperience!.map((vol, i) => (
                  <div key={i} className="relative">
                    <div className="border-primary absolute top-1.5 -left-[1.3rem] h-2.5 w-2.5 rounded-full border-2 bg-white" />
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-[var(--text)]">{vol.organization}</p>
                        <p className="text-sm text-[var(--text)]">{vol.role}</p>
                      </div>
                      {vol.isCurrent && (
                        <Badge variant="success" size="sm">
                          Current
                        </Badge>
                      )}
                    </div>
                    {vol.cause && (
                      <p className="text-sm text-[var(--text-muted)]">Cause: {vol.cause}</p>
                    )}
                    {(vol.startDate || vol.endDate) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {vol.startDate} - {vol.endDate || 'Present'}
                      </p>
                    )}
                    {vol.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">{vol.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Professional Memberships */}
          {(profile.professionalMemberships?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Users className="h-5 w-5" />
                Professional Memberships
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.professionalMemberships!.map((membership, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{membership.organization}</p>
                    {membership.role && (
                      <p className="mt-1 text-sm text-[var(--text-muted)]">{membership.role}</p>
                    )}
                    {(membership.startDate || membership.endDate) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {membership.startDate} - {membership.endDate || 'Present'}
                      </p>
                    )}
                    {membership.membershipId && (
                      <p className="text-xs text-[var(--text-muted)]">
                        ID: {membership.membershipId}
                      </p>
                    )}
                    {membership.description && (
                      <p className="mt-2 text-sm text-[var(--text-muted)]">
                        {membership.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* References */}
          {(profile.references?.length ?? 0) > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Users className="h-5 w-5" />
                References
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {profile.references!.map((refEntry, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                    <p className="font-medium text-[var(--text)]">{refEntry.name}</p>
                    {refEntry.designation && (
                      <p className="text-sm text-[var(--text-muted)]">{refEntry.designation}</p>
                    )}
                    {refEntry.organization && (
                      <p className="text-sm text-[var(--text-muted)]">{refEntry.organization}</p>
                    )}
                    {refEntry.email && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Email: {refEntry.email.substring(0, 3)}***
                        {refEntry.email.substring(refEntry.email.indexOf('@'))}
                      </p>
                    )}
                    {refEntry.phone && (
                      <p className="text-xs text-[var(--text-muted)]">
                        Phone: {refEntry.phone.substring(0, 4)}****
                        {refEntry.phone.substring(refEntry.phone.length - 3)}
                      </p>
                    )}
                    {refEntry.relationship && (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        Relationship: {refEntry.relationship}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Interests */}
          {profile.interests?.length > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Heart className="h-5 w-5" />
                Interests
              </h3>
              <div className="flex flex-wrap gap-2">
                {profile.interests.map((interest: string, i: number) => (
                  <Badge key={i} variant="neutral" size="sm">
                    {interest}
                  </Badge>
                ))}
              </div>
            </Card>
          )}

          {/* Hobbies */}
          {profile.hobbies?.length > 0 && (
            <Card>
              <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                <Palette className="h-5 w-5" />
                Hobbies
              </h3>
              <div className="flex flex-wrap gap-2">
                {profile.hobbies.map((hobby: string, i: number) => (
                  <Badge key={i} variant="neutral" size="sm">
                    {hobby}
                  </Badge>
                ))}
              </div>
            </Card>
          )}

          {/* Career break and social profiles: in Profile details */}
        </div>
      </div>
    );
  };

  // Employer Profile Viewer Component
  const EmployerProfileViewer = ({ profile }: { profile: CompanyProfile }) => {
    // Real columns first; the alias fields are kept only as fallbacks.
    const otherLocations = profile.locations?.length
      ? profile.locations
      : (profile.additionalLocations ?? []);
    const verificationStatus =
      profile.verificationStatus ?? (profile.isVerified ? 'VERIFIED' : null);
    const policies = workplacePolicyList(profile.workplacePolicies);
    // The columns are awardsRecognitions / imageUrl / name…; the old names
    // are kept only as fallbacks (they were never returned, so these
    // sections always looked empty or nameless).
    const awards: Array<{
      title: string;
      year?: number;
      issuer?: string;
      issuingOrg?: string;
      description?: string;
    }> = profile.awardsRecognitions ?? profile.awards ?? [];
    return (
      <div className="space-y-6">
        {/* Company Overview */}
        <Card>
          {/* Cover Image Banner */}
          {profile.coverImage && (
            <div className="-mx-4 -mt-4 mb-4 h-48 w-[calc(100%+2rem)] overflow-hidden rounded-t-lg sm:-mx-6 sm:-mt-6 sm:mb-6 sm:w-[calc(100%+3rem)]">
              <img
                src={profile.coverImage}
                alt={`${profile.companyName} cover`}
                className="h-full w-full object-cover"
              />
            </div>
          )}
          <div className="flex gap-6">
            {profile.logo && (
              <div className="h-32 w-32 shrink-0 overflow-hidden rounded-lg border border-[var(--border)]">
                <img
                  src={profile.logo}
                  alt={profile.companyName}
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex-1">
              <div className="flex items-start justify-between">
                <div className="w-full">
                  <EditableField
                    value={profile.companyName}
                    onSave={async (val) => {
                      await updateCompanyProfileMutation.mutateAsync({ companyName: val });
                    }}
                    type="text"
                    maxLength={200}
                    placeholder="Company name"
                    className="text-2xl font-bold"
                  />
                  <div className="mt-1">
                    <EditableField
                      value={profile.tagline}
                      onSave={async (val) => {
                        await updateCompanyProfileMutation.mutateAsync({ tagline: val });
                      }}
                      type="text"
                      maxLength={200}
                      placeholder="No tagline"
                      className="text-[var(--text-muted)]"
                    />
                  </div>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {/* What the employer said in onboarding (or later in
                    Settings): a company or an individual, hiring for itself
                    or for clients */}
                <EmployerTypeTags
                  accountType={profile.accountType}
                  hiringType={profile.hiringType}
                />
                {profile.companyType && (
                  <Badge variant="info" size="sm">
                    {profile.companyType}
                  </Badge>
                )}
                {profile.industry && (
                  <Badge variant="neutral" size="sm">
                    {profile.industry}
                  </Badge>
                )}
                {profile.companySize && (
                  <Badge variant="neutral" size="sm">
                    {profile.companySize}
                  </Badge>
                )}
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {profile.website && (
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-[var(--text-muted)]" />
                    <Tooltip content="Open company website">
                      <a
                        href={profile.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary text-sm hover:underline"
                      >
                        Website
                      </a>
                    </Tooltip>
                  </div>
                )}
                {profile.foundedYear && (
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[var(--text-muted)]" />
                    <span className="text-sm text-[var(--text)]">
                      Founded {profile.foundedYear}
                    </span>
                  </div>
                )}
                {profile.employeeCount && (
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[var(--text-muted)]" />
                    <span className="text-sm text-[var(--text)]">
                      {profile.employeeCount} employees
                    </span>
                  </div>
                )}
                {profile.headquarters && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[var(--text-muted)]" />
                    <span className="text-sm text-[var(--text)]">{profile.headquarters}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Description */}
        <Card>
          <h3 className="mb-4 text-lg font-semibold text-[var(--text)]">About</h3>
          <EditableField
            value={profile.description}
            onSave={async (val) => {
              await updateCompanyProfileMutation.mutateAsync({ description: val });
            }}
            type="textarea"
            maxLength={5000}
            placeholder="No description"
            className="text-[var(--text-muted)]"
          />
        </Card>

        {/* Mission & Vision */}
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Target className="h-5 w-5" />
              Mission
            </h3>
            {/* The column is missionStatement; `mission` was never returned,
                so the field always looked empty and the save failed. */}
            <EditableField
              value={profile.missionStatement ?? profile.mission}
              onSave={async (val) => {
                await updateCompanyProfileMutation.mutateAsync({ missionStatement: val });
              }}
              type="textarea"
              maxLength={2000}
              placeholder="No mission statement"
              className="text-[var(--text-muted)]"
            />
          </Card>
          <Card>
            <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Lightbulb className="h-5 w-5" />
              Vision
            </h3>
            <EditableField
              value={profile.visionStatement ?? profile.vision}
              onSave={async (val) => {
                await updateCompanyProfileMutation.mutateAsync({ visionStatement: val });
              }}
              type="textarea"
              maxLength={2000}
              placeholder="No vision statement"
              className="text-[var(--text-muted)]"
            />
          </Card>
        </div>

        {/* Every company field, grouped; empty ones say Not provided */}
        <CompanyDetailsCard profile={profile} />

        {/* Culture & Values */}
        {(profile.companyCulture || profile.coreValues?.length > 0) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Heart className="h-5 w-5" />
              Culture & Values
            </h3>
            {profile.companyCulture && (
              <p className="mb-4 whitespace-pre-line text-[var(--text-muted)]">
                {profile.companyCulture}
              </p>
            )}
            {profile.coreValues?.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-[var(--text)]">Core Values</p>
                <div className="flex flex-wrap gap-2">
                  {profile.coreValues.map((value: string, i: number) => (
                    <Badge key={i} variant="success" size="sm">
                      {value}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}

        {/* Benefits & Perks: by group with their icons (28 Nov 2026) */}
        {companyBenefitItems(profile).length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Star className="h-5 w-5" />
              Benefits & Perks
            </h3>
            <BenefitSections items={companyBenefitItems(profile)} />
          </Card>
        )}

        {/* Tech Stack */}
        {profile.techStack?.length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <FileCode className="h-5 w-5" />
              Tech Stack
            </h3>
            <div className="flex flex-wrap gap-2">
              {profile.techStack.map((tech: string, i: number) => (
                <Badge key={i} variant="neutral" size="sm">
                  {tech}
                </Badge>
              ))}
            </div>
          </Card>
        )}

        {/* Funding */}
        {(profile.fundingStage || profile.totalFundingRaised) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <TrendingUp className="h-5 w-5" />
              Funding & Growth
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {profile.fundingStage && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Funding Stage</p>
                  <Badge variant="info">{profile.fundingStage}</Badge>
                </div>
              )}
              {profile.totalFundingRaised && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Total Funding</p>
                  <p className="font-medium text-[var(--text)]">{profile.totalFundingRaised}</p>
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Products & Services */}
        {profile.productsServices?.length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Target className="h-5 w-5" />
              Products & Services
            </h3>
            <div className="flex flex-wrap gap-2">
              {profile.productsServices.map((product: string, i: number) => (
                <Badge key={i} variant="info" size="sm">
                  {product}
                </Badge>
              ))}
            </div>
          </Card>
        )}

        {/* Interview Process */}
        {profile.interviewProcess && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Users className="h-5 w-5" />
              Interview Process
            </h3>
            <p className="whitespace-pre-line text-[var(--text-muted)]">
              {profile.interviewProcess}
            </p>
          </Card>
        )}

        {/* Leadership Team */}
        {(profile.leadershipTeam?.length ?? 0) > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Users className="h-5 w-5" />
              Leadership Team
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {profile.leadershipTeam!.map((leader, i) => (
                <div key={i} className="text-center">
                  {(leader.imageUrl || leader.photo) && (
                    <div className="mx-auto mb-3 h-20 w-20 overflow-hidden rounded-full">
                      <img
                        src={leader.imageUrl || leader.photo}
                        alt={leader.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <p className="font-medium text-[var(--text)]">{leader.name}</p>
                  {leader.designation && (
                    <p className="text-sm text-[var(--text-muted)]">{leader.designation}</p>
                  )}
                  {leader.linkedinUrl && (
                    <Tooltip content="Open LinkedIn profile">
                      <a
                        href={leader.linkedinUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary mt-1 inline-flex items-center gap-1 text-xs hover:underline"
                      >
                        LinkedIn <ExternalLink className="h-3 w-3" />
                      </a>
                    </Tooltip>
                  )}
                  {leader.bio && (
                    <details className="mt-2 text-left">
                      <summary className="cursor-pointer text-xs text-[var(--text-muted)]">
                        View Bio
                      </summary>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{leader.bio}</p>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Employee Testimonials */}
        {(profile.employeeTestimonials?.length ?? 0) > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <MessageCircle className="h-5 w-5" />
              Employee Testimonials
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {profile.employeeTestimonials!.map((testimonial, i) => (
                <div key={i} className="rounded-lg border border-[var(--border)] p-4">
                  {(testimonial.imageUrl || testimonial.photo) && (
                    <div className="mb-3 h-15 w-15 overflow-hidden rounded-full">
                      <img
                        src={testimonial.imageUrl || testimonial.photo}
                        alt={testimonial.name || testimonial.authorName}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  <p className="text-[var(--text-muted)] italic">&quot;{testimonial.quote}&quot;</p>
                  <div className="mt-2">
                    <p className="text-sm font-medium text-[var(--text)]">
                      {testimonial.name || testimonial.authorName}
                    </p>
                    {(testimonial.designation || testimonial.authorDesignation) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {testimonial.designation || testimonial.authorDesignation}
                      </p>
                    )}
                    {(testimonial.department || testimonial.authorDepartment) && (
                      <p className="text-xs text-[var(--text-muted)]">
                        {testimonial.department || testimonial.authorDepartment}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Awards & Recognitions */}
        {awards.length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Award className="h-5 w-5" />
              Awards & Recognitions
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {awards.map((award, i) => (
                <div key={i} className="rounded-lg border border-[var(--border)] p-3">
                  <p className="font-medium text-[var(--text)]">{award.title}</p>
                  {award.year && (
                    <p className="text-sm text-[var(--text-muted)]">Year: {award.year}</p>
                  )}
                  {(award.issuingOrg || award.issuer) && (
                    <p className="text-xs text-[var(--text-muted)]">
                      Issuing Org: {award.issuingOrg || award.issuer}
                    </p>
                  )}
                  {award.description && (
                    <p className="mt-2 text-sm text-[var(--text-muted)]">{award.description}</p>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Workplace Policies — saved as a list of { title, description }.
            Walking it as an object rendered each item as a React child and
            crashed the Profile tab (React error #31). */}
        {policies.length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Shield className="h-5 w-5" />
              Workplace Policies
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {policies.map((policy, i) => (
                <div key={i}>
                  <p className="font-medium text-[var(--text)]">{policyTitle(policy.title)}</p>
                  <p className="text-sm whitespace-pre-line text-[var(--text-muted)]">
                    {policy.description}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Office Photos */}
        {(profile.officePhotos?.length ?? 0) > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <ImageIcon className="h-5 w-5" />
              Office Photos
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {profile.officePhotos!.map((photo, i) => (
                <div key={i} className="aspect-video overflow-hidden rounded-lg">
                  <img
                    src={photo.url}
                    alt={photo.caption || `Office ${i + 1}`}
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Locations — the column is `locations`; `additionalLocations` is
            only an alias, so reading it alone never showed any. */}
        {(profile.headquarters || otherLocations.length > 0) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <MapPin className="h-5 w-5" />
              Locations
            </h3>
            {profile.headquarters && (
              <div className="mb-4 rounded-lg border border-[var(--border)] p-3">
                <p className="mb-1 text-xs font-medium text-[var(--text-muted)]">Headquarters</p>
                <p className="text-sm text-[var(--text)]">{profile.headquarters}</p>
                {profile.latitude && profile.longitude && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Coordinates: {profile.latitude}, {profile.longitude}
                  </p>
                )}
              </div>
            )}
            {otherLocations.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-[var(--text)]">Additional Locations</p>
                <div className="flex flex-wrap gap-2">
                  {otherLocations.map((location, i) => (
                    <Badge key={i} variant="neutral" size="sm">
                      {location}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}

        {/* Contact Information */}
        {profile.contactRedacted && (
          <Card>
            <h3 className="mb-2 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Lock className="h-5 w-5" />
              Contact Information
            </h3>
            <p className="text-sm text-[var(--text-muted)]">
              The employer&apos;s private contact email and phone are hidden. Revealing them needs
              the company contact-fields permission.
            </p>
          </Card>
        )}
        {(profile.contactEmail || profile.contactPhone || profile.contactPersonName) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Phone className="h-5 w-5" />
              Contact Information
            </h3>
            <div className="space-y-2 text-sm">
              {profile.contactEmail && (
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[var(--text-muted)]" />
                  <span className="text-[var(--text)]">{profile.contactEmail}</span>
                </div>
              )}
              {profile.contactPhone && (
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-[var(--text-muted)]" />
                  <span className="text-[var(--text)]">{profile.contactPhone}</span>
                </div>
              )}
              {profile.contactPersonName && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Contact Person</p>
                  <p className="text-[var(--text)]">{profile.contactPersonName}</p>
                  {profile.contactPersonDesignation && (
                    <p className="text-xs text-[var(--text-muted)]">
                      {profile.contactPersonDesignation}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Candidate contact sharing — the two switches from the employer's
            own Contact section. Not contact data, so shown even when the
            contact itself is redacted. */}
        <Card>
          <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
            <Users className="h-5 w-5" />
            Candidate Contact Sharing
          </h3>
          <div className="space-y-3">
            <Switch
              id="admin-show-hiring-team"
              label="Hiring team on job pages"
              description="Contact person's name and designation on the company's job pages. Never on confidential jobs."
              checked={profile.showHiringTeam ?? true}
              disabled={updateCompanyProfileMutation.isPending}
              onChange={() =>
                updateCompanyProfileMutation.mutate(
                  { showHiringTeam: !(profile.showHiringTeam ?? true) },
                  { onSuccess: () => showToast.success('Hiring team setting updated') },
                )
              }
            />
            <Switch
              id="admin-share-contact-with-shortlisted"
              label="Contact for shortlisted candidates"
              description="Name, designation, email and phone inside the application of Candidate Premium candidates moved to Shortlisted or further. Never in notifications."
              checked={profile.shareContactWithShortlisted ?? true}
              disabled={updateCompanyProfileMutation.isPending}
              onChange={() =>
                updateCompanyProfileMutation.mutate(
                  { shareContactWithShortlisted: !(profile.shareContactWithShortlisted ?? true) },
                  { onSuccess: () => showToast.success('Contact sharing setting updated') },
                )
              }
            />
          </div>
        </Card>

        {/* Verification Documents */}
        {(profile.gstNumber ||
          profile.cinNumber ||
          profile.panNumber ||
          profile.llpinNumber ||
          profile.tanNumber) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <ShieldCheck className="h-5 w-5" />
              Verification Documents
            </h3>
            <div className="space-y-2 text-sm">
              {profile.gstNumber && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">GST Number</p>
                  <p className="text-[var(--text)]">GST-XXXX-XXXX-{profile.gstNumber.slice(-4)}</p>
                </div>
              )}
              {profile.cinNumber && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">CIN Number</p>
                  <p className="text-[var(--text)]">CIN-XXXX-XXXX-{profile.cinNumber.slice(-4)}</p>
                </div>
              )}
              {profile.panNumber && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">PAN Number</p>
                  <p className="text-[var(--text)]">PAN-XXXX-{profile.panNumber.slice(-4)}</p>
                </div>
              )}
              {profile.llpinNumber && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">LLPIN</p>
                  <p className="text-[var(--text)]">LLPIN-XXX-{profile.llpinNumber.slice(-4)}</p>
                </div>
              )}
              {profile.tanNumber && (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">TAN Number</p>
                  <p className="text-[var(--text)]">TAN-XXXX-{profile.tanNumber.slice(-4)}</p>
                </div>
              )}
              {verificationStatus && (
                <div className="mt-3">
                  <Badge
                    variant={
                      verificationStatus === 'VERIFIED'
                        ? 'success'
                        : verificationStatus === 'PENDING'
                          ? 'warning'
                          : 'error'
                    }
                  >
                    {verificationStatus}
                  </Badge>
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Specialties */}
        {profile.specialties?.length > 0 && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Award className="h-5 w-5" />
              Specialties
            </h3>
            <div className="flex flex-wrap gap-2">
              {profile.specialties.map((specialty: string, i: number) => (
                <Badge key={i} variant="info" size="sm">
                  {specialty}
                </Badge>
              ))}
            </div>
          </Card>
        )}

        {/* Social Links */}
        {(profile.socialLinks?.linkedin ||
          profile.socialLinks?.twitter ||
          profile.socialLinks?.facebook) && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
              <Globe className="h-5 w-5" />
              Social Links
            </h3>
            <div className="flex flex-wrap gap-2">
              {profile.socialLinks?.linkedin && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Linkedin className="h-4 w-4" />}
                  onClick={() => window.open(profile.socialLinks!.linkedin!, '_blank')}
                  tooltip="Open company LinkedIn page"
                >
                  LinkedIn
                </Button>
              )}
              {profile.socialLinks?.twitter && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Globe className="h-4 w-4" />}
                  onClick={() => window.open(profile.socialLinks!.twitter!, '_blank')}
                  tooltip="Open company Twitter page"
                >
                  Twitter
                </Button>
              )}
              {profile.socialLinks?.facebook && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Globe className="h-4 w-4" />}
                  onClick={() => window.open(profile.socialLinks!.facebook!, '_blank')}
                  tooltip="Open company Facebook page"
                >
                  Facebook
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>
    );
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.USERS_CANDIDATES_VIEW, PERM.USERS_EMPLOYERS_VIEW]}
    >
      <div className="space-y-6">
        {/* Presence for a record two admins can now reach at once. Field
            edits here are discrete per-field saves rather than one big form,
            so collisions are same-field only — a banner is the proportionate
            signal, and the destructive actions below it are the real reason
            to know a colleague is present. */}
        <LockBanner lock={lock} entityLabel="user" />

        {/* Breadcrumb */}
        <Breadcrumb
          items={[
            { label: 'Dashboard', href: ROUTES.SUPER_ADMIN.DASHBOARD },
            { label: 'Users', href: ROUTES.SUPER_ADMIN.USERS },
            { label: user?.firstName ? `${user.firstName} ${user.lastName}` : 'User Detail' },
          ]}
        />

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton variant="rect" height={200} />
            <Skeleton variant="rect" height={200} />
          </div>
        ) : user ? (
          <>
            {/* Profile Header. The buttons stand beside the details only where
                there is room for both: narrower, they squeezed the text */}
            <Card>
              <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex items-start gap-4">
                  {/* Avatar with upload */}
                  <div className="group relative">
                    {/* The account's own picture, else a candidate's profile
                        photo or an employer's company logo */}
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-tertiary)] text-2xl font-bold text-[var(--text-muted)]">
                      {userPicture(user) ? (
                        <img
                          src={userPicture(user)!}
                          alt={user.firstName ? `${user.firstName}'s avatar` : 'User avatar'}
                          className={
                            user.avatar
                              ? 'h-20 w-20 rounded-full object-cover'
                              : 'h-20 w-20 rounded-full bg-white object-contain p-1'
                          }
                        />
                      ) : (
                        (user.firstName?.[0] || user.email[0]).toUpperCase()
                      )}
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center gap-1 rounded-full bg-black/50 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                      <Tooltip content="Upload new avatar">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="cursor-pointer rounded-full p-1.5 text-white hover:bg-white/20"
                          aria-label="Upload avatar"
                        >
                          <Camera className="h-4 w-4" />
                        </button>
                      </Tooltip>
                      {user.avatar && (
                        <Tooltip content="Remove avatar">
                          <button
                            type="button"
                            onClick={() => removeAvatarMutation.mutate()}
                            className="cursor-pointer rounded-full p-1.5 text-white hover:bg-white/20"
                            aria-label="Remove avatar"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </Tooltip>
                      )}
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleAvatarChange}
                    />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-xl font-bold text-[var(--text)]">
                      {user.firstName && user.lastName
                        ? `${user.firstName} ${user.lastName}`
                        : user.firstName || 'N/A'}
                    </h1>
                    <p className="mt-0.5 text-sm wrap-anywhere text-[var(--text-muted)]">
                      {user.email}
                    </p>
                    <UserIdLine id={user.id} />
                    <AuditHistoryLink
                      kind="person"
                      id={userId}
                      className="text-primary mt-1 inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge variant={getRoleBadgeVariant(user.role)}>
                        {ROLE_LABELS[user.role] || user.role}
                      </Badge>
                      {user.isSuspended ? (
                        <Badge variant="error">Suspended</Badge>
                      ) : user.isActive ? (
                        <Badge variant="success">Active</Badge>
                      ) : (
                        <Badge variant="neutral">Inactive</Badge>
                      )}
                      {/* They asked for it to be deleted, and can keep it by
                          signing in until then */}
                      {user.deletesAt && (
                        <Badge variant="error">
                          Will be deleted {formatDate(user.deletesAt, 'd MMM yyyy')}
                        </Badge>
                      )}
                      {user.isEmailVerified && (
                        <Badge variant="info" size="sm">
                          Email Verified
                        </Badge>
                      )}
                      {user.isMobileVerified && (
                        <Badge variant="info" size="sm">
                          Mobile Verified
                        </Badge>
                      )}
                      {user.isWhatsappVerified && (
                        <Badge variant="info" size="sm">
                          WhatsApp Verified
                        </Badge>
                      )}
                      {user.role === 'EMPLOYER' && user.companyProfile && (
                        <Badge
                          variant={user.companyProfile.isVerified ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {user.companyProfile.isVerified
                            ? 'Verified company'
                            : 'Company not verified'}
                        </Badge>
                      )}
                      {/* A company or an individual, hiring for itself or for
                          clients: read live, so a change in Settings shows */}
                      {user.role === 'EMPLOYER' && user.companyProfile && (
                        <EmployerTypeTags
                          accountType={user.companyProfile.accountType}
                          hiringType={user.companyProfile.hiringType}
                        />
                      )}
                      {/* On another company's team, owning none: that
                          company's type (13 Nov 2026) */}
                      {user.role === 'EMPLOYER' &&
                        !user.companyProfile &&
                        !user.companyProfileRedacted &&
                        (() => {
                          const seat = user.teamSeats?.find((s) => s.status === 'ACTIVE');
                          if (!seat) return null;
                          return (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <EmployerTypeTags
                                accountType={seat.company.accountType}
                                hiringType={seat.company.hiringType}
                              />
                              <span className="text-xs text-[var(--text-muted)]">
                                on {seat.company.companyName}&apos;s team
                              </span>
                            </span>
                          );
                        })()}
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2">
                  {/* Everything the person edits on their own profile page, for them */}
                  {user.role === 'CANDIDATE' && can(PERM.USERS_CANDIDATES_PROFILE_EDIT) && (
                    <Link href={ROUTES.SUPER_ADMIN.USER_CANDIDATE_PROFILE(userId)}>
                      <Button
                        size="sm"
                        leftIcon={<Edit className="h-4 w-4" />}
                        tooltip="Edit every section of this candidate's profile, as they can"
                      >
                        Edit Profile
                      </Button>
                    </Link>
                  )}
                  {user.role === 'EMPLOYER' &&
                    user.companyProfile &&
                    can(PERM.USERS_EMPLOYERS_COMPANY_EDIT) && (
                      <Link href={ROUTES.SUPER_ADMIN.USER_COMPANY_PROFILE(userId)}>
                        <Button
                          size="sm"
                          leftIcon={<Building2 className="h-4 w-4" />}
                          tooltip="Edit every section of this company's profile, as the employer can"
                        >
                          Edit Company Profile
                        </Button>
                      </Link>
                    )}
                  {user.isSuspended && (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<CheckCircle className="h-4 w-4" />}
                      onClick={() => activateMutation.mutate()}
                      isLoading={activateMutation.isPending}
                      tooltip="Remove suspension from this user"
                    >
                      Unsuspend
                    </Button>
                  )}
                  {!user.isActive && (
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<Power className="h-4 w-4" />}
                      onClick={() => activateMutation.mutate()}
                      isLoading={activateMutation.isPending}
                      tooltip="Reactivate this user account"
                    >
                      Reactivate
                    </Button>
                  )}
                  {user.isActive && !user.isSuspended && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Ban className="h-4 w-4" />}
                        onClick={() => setShowSuspendModal(true)}
                        tooltip="Suspend this user"
                      >
                        Suspend
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Power className="h-4 w-4" />}
                        onClick={() => deactivateMutation.mutate()}
                        isLoading={deactivateMutation.isPending}
                        tooltip="Deactivate this user account"
                      >
                        Deactivate
                      </Button>
                    </>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<UserCog className="h-4 w-4" />}
                    onClick={() => {
                      setShowRoleModal(true);
                      setNewRole(user.role);
                    }}
                    tooltip="Change user role"
                  >
                    Change Role
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Key className="h-4 w-4" />}
                    onClick={() => setShowResetPwModal(true)}
                    tooltip="Reset user password"
                  >
                    Reset Password
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<LogOut className="h-4 w-4" />}
                    onClick={() => revokeSessionsMutation.mutate()}
                    isLoading={revokeSessionsMutation.isPending}
                    tooltip="Revoke all active sessions"
                  >
                    Revoke Sessions
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    leftIcon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setShowDeleteModal(true)}
                    tooltip="Permanently delete this user"
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </Card>

            {/* Tabs */}
            <Tabs
              tabs={tabItems}
              activeTab={activeTab}
              onChange={handleTabChange}
              variant="underline"
            />

            {/* Tab Content */}
            <div className="space-y-6">
              {/* Account Tab */}
              {activeTab === 'account' && (
                <>
                  {/* Edit Profile */}
                  <Card
                    header={
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-[var(--text)]">Edit Profile</h2>
                        {!isEditing && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={startEditing}
                            tooltip="Edit user profile"
                          >
                            Edit
                          </Button>
                        )}
                      </div>
                    }
                  >
                    {isEditing ? (
                      <div className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <Input
                            label="First Name"
                            value={editFirstName}
                            onChange={(e) => setEditFirstName(e.target.value)}
                          />
                          <Input
                            label="Last Name"
                            value={editLastName}
                            onChange={(e) => setEditLastName(e.target.value)}
                          />
                        </div>
                        {/* Email/Mobile/WhatsApp fields only for non-admin targets */}
                        {!isAdminTarget && (
                          <>
                            <Input
                              label="Email"
                              type="email"
                              value={editEmail}
                              onChange={(e) => setEditEmail(e.target.value)}
                            />
                            <div className="grid gap-4 sm:grid-cols-2">
                              <PhoneInput
                                label="Mobile Number"
                                placeholder="9876xxxxxx"
                                value={editMobileNumber}
                                onValueChange={setEditMobileNumber}
                              />
                              <PhoneInput
                                label="WhatsApp Number"
                                placeholder="9876xxxxxx"
                                value={editWhatsappNumber}
                                onValueChange={setEditWhatsappNumber}
                              />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                              <Switch
                                label="Mobile Verified"
                                description="Mark mobile number as verified (trusted bypass)"
                                checked={editIsMobileVerified}
                                onChange={(e) => setEditIsMobileVerified(e.target.checked)}
                                disabled={!editMobileNumber.trim()}
                              />
                              <Switch
                                label="WhatsApp Verified"
                                description="Mark WhatsApp number as verified (trusted bypass)"
                                checked={editIsWhatsappVerified}
                                onChange={(e) => setEditIsWhatsappVerified(e.target.checked)}
                                disabled={!editWhatsappNumber.trim()}
                              />
                            </div>
                          </>
                        )}
                        {isAdminTarget && (
                          <p className="text-xs text-[var(--text-muted)]">
                            Email, mobile, and WhatsApp are managed separately below with OTP
                            verification.
                          </p>
                        )}
                        <div className="flex gap-3">
                          <Button
                            onClick={handleSaveProfile}
                            isLoading={updateProfileMutation.isPending}
                            disabled={!hasUnsavedChanges}
                            tooltip="Save profile changes"
                          >
                            Save Changes
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setIsEditing(false)}
                            tooltip="Discard changes"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-3">
                        <div>
                          <p className="text-xs text-[var(--text-muted)]">First Name</p>
                          <p className="text-sm font-medium text-[var(--text)]">
                            {user.firstName || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--text-muted)]">Last Name</p>
                          <p className="text-sm font-medium text-[var(--text)]">
                            {user.lastName || '—'}
                          </p>
                        </div>
                        {!isAdminTarget && (
                          <>
                            <div>
                              <p className="text-xs text-[var(--text-muted)]">Email</p>
                              <p className="text-sm font-medium text-[var(--text)]">{user.email}</p>
                            </div>
                            <div>
                              <p className="text-xs text-[var(--text-muted)]">Mobile Number</p>
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-medium text-[var(--text)]">
                                  {user.mobileNumber || '—'}
                                </p>
                                {user.mobileNumber && (
                                  <Badge
                                    variant={user.isMobileVerified ? 'success' : 'warning'}
                                    size="sm"
                                  >
                                    {user.isMobileVerified ? 'Verified' : 'Unverified'}
                                  </Badge>
                                )}
                              </div>
                            </div>
                            <div>
                              <p className="text-xs text-[var(--text-muted)]">WhatsApp Number</p>
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-medium text-[var(--text)]">
                                  {user.whatsappNumber || '—'}
                                </p>
                                {user.whatsappNumber && (
                                  <Badge
                                    variant={user.isWhatsappVerified ? 'success' : 'warning'}
                                    size="sm"
                                  >
                                    {user.isWhatsappVerified ? 'Verified' : 'Unverified'}
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </Card>

                  {/* Managed contact details (OTP-verified).
                      Available for EVERY role: the backend gates these on
                      users.{candidates,employers}.credentials.*, so restricting
                      them to ADMIN left candidates and employers with no way to
                      have a number verified except the no-OTP override checkbox. */}
                  {user.role !== 'SUPER_ADMIN' && (
                    <>
                      <ManagedEmailSection
                        userId={userId}
                        user={user}
                        invalidateUser={invalidateUser}
                      />
                      <ManagedMobileSection
                        userId={userId}
                        user={user}
                        invalidateUser={invalidateUser}
                      />
                      <ManagedWhatsappSection
                        userId={userId}
                        user={user}
                        invalidateUser={invalidateUser}
                      />
                    </>
                  )}

                  {user.role === 'SUPER_ADMIN' && (
                    <Card>
                      <div className="flex items-center gap-3 py-4">
                        <Shield className="h-5 w-5 text-[var(--text-muted)]" />
                        <p className="text-sm text-[var(--text-secondary)]">
                          Email, mobile, and WhatsApp for super admin accounts can only be managed
                          directly in the database.
                        </p>
                      </div>
                    </Card>
                  )}

                  {/* Account Info */}
                  <Card
                    header={
                      <h2 className="text-lg font-semibold text-[var(--text)]">
                        Account Information
                      </h2>
                    }
                  >
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <InfoItem icon={Mail} label="Email" value={user.email} />
                      <InfoItem
                        icon={Phone}
                        label="Mobile"
                        value={user.mobileNumber || 'Not provided'}
                      />
                      <InfoItem
                        icon={Calendar}
                        label="Account Created"
                        value={formatDate(user.createdAt)}
                      />
                      <InfoItem
                        icon={Clock}
                        label="Last Login"
                        value={user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Never'}
                      />
                      <InfoItem
                        icon={Activity}
                        label="Last Active"
                        value={user.lastActiveAt ? formatDate(user.lastActiveAt) : 'Never'}
                      />
                      <InfoItem
                        icon={ShieldAlert}
                        label="Login Attempts"
                        value={String(user.loginAttempts)}
                      />
                      <InfoItem
                        icon={Key}
                        label="MFA Enabled"
                        value={user.mfaEnabled ? 'Yes' : 'No'}
                      />
                      <InfoItem
                        icon={ShieldCheck}
                        label="Email Verified"
                        value={user.isEmailVerified ? 'Yes' : 'No'}
                      />
                      <InfoItem
                        icon={Smartphone}
                        label="Mobile Verified"
                        value={user.isMobileVerified ? 'Yes' : 'No'}
                      />
                      <InfoItem
                        icon={SiWhatsapp}
                        label="WhatsApp"
                        value={user.whatsappNumber || 'Not provided'}
                      />
                      <InfoItem
                        icon={SiWhatsapp}
                        label="WhatsApp Verified"
                        value={user.isWhatsappVerified ? 'Yes' : 'No'}
                      />
                      <InfoItem
                        icon={Shield}
                        label="Role"
                        value={ROLE_LABELS[user.role] || user.role}
                      />
                    </div>
                  </Card>

                  {/* Active Sessions */}
                  <Card
                    header={
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-[var(--text)]">
                          Active Sessions
                        </h2>
                        {sessions.length > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<LogOut className="h-4 w-4" />}
                            onClick={() => revokeSessionsMutation.mutate()}
                            isLoading={revokeSessionsMutation.isPending}
                            tooltip="Revoke all active sessions for this user"
                          >
                            Revoke All
                          </Button>
                        )}
                      </div>
                    }
                  >
                    {sessionsLoading ? (
                      <div className="space-y-3">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <Skeleton key={i} variant="rect" height={48} />
                        ))}
                      </div>
                    ) : sessions.length > 0 ? (
                      <div className="space-y-3">
                        {sessions.map((session) => (
                          <div
                            key={session.id}
                            className="flex items-center justify-between rounded-lg border border-[var(--border)] p-3"
                          >
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                                <Monitor className="h-4 w-4 text-[var(--text-muted)]" />
                              </div>
                              <div>
                                <p className="text-sm font-medium text-[var(--text)]">
                                  {parseUserAgent(session.userAgent)}
                                </p>
                                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                                  <Globe className="h-3 w-3" />
                                  <span>{session.ipAddress || 'Unknown IP'}</span>
                                  <span className="text-[var(--border)]">|</span>
                                  <span>Created {formatDate(session.createdAt)}</span>
                                  {session.lastSeenAt && (
                                    <>
                                      <span className="text-[var(--border)]">|</span>
                                      <span>Last seen {formatDate(session.lastSeenAt)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant={session.isActive ? 'success' : 'neutral'} size="sm">
                                {session.isActive ? 'Active' : 'Expired'}
                              </Badge>
                              {session.isActive && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  isLoading={revokingSessionId === session.id}
                                  onClick={() => handleRevokeSession(session.id)}
                                  className="text-error hover:text-error hover:bg-[var(--error-light)]"
                                  tooltip="Revoke this session"
                                >
                                  Revoke
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="py-4 text-center text-sm text-[var(--text-muted)]">
                        No active sessions found.
                      </p>
                    )}
                  </Card>
                </>
              )}

              {/* Profile Tab */}
              {activeTab === 'profile' && (
                <>
                  {user.role === 'CANDIDATE' && user.candidateProfile && (
                    <CandidateProfileViewer profile={user.candidateProfile} />
                  )}
                  {user.role === 'EMPLOYER' && user.companyProfile && (
                    <EmployerProfileViewer profile={user.companyProfile} />
                  )}
                  {/* Employer teams: owner of a company, or a seat on others' teams */}
                  {user.role === 'EMPLOYER' &&
                    (user.companyProfile?.id || (user.teamSeats?.length ?? 0) > 0) && (
                      <Card>
                        <h3 className="text-base font-semibold text-[var(--text)]">Team</h3>
                        <ul className="mt-3 space-y-2 text-sm">
                          {user.companyProfile?.id && (
                            <li className="flex flex-wrap items-center gap-2">
                              <RoleBadge role="OWNER" size="xs" />
                              <span className="text-[var(--text)]">
                                Owns {user.companyProfile.companyName}
                              </span>
                              <Link
                                href={`/super-admin/teams/${user.companyProfile.id}`}
                                className="text-primary hover:underline"
                              >
                                See the team
                              </Link>
                            </li>
                          )}
                          {(user.teamSeats ?? []).map((seat) => (
                            <li key={seat.id} className="flex flex-wrap items-center gap-2">
                              <RoleBadge
                                role={seat.role === 'OWNER' ? 'ADMIN' : seat.role}
                                size="xs"
                              />
                              <span className="text-[var(--text)]">
                                {seat.status === 'REVOKED' ? 'Was on' : 'On'}{' '}
                                {seat.company.companyName}&apos;s team
                                {seat.title ? ` as ${seat.title}` : ''}
                              </span>
                              {seat.status === 'SUSPENDED' && (
                                <Badge variant="warning" size="sm">
                                  Suspended
                                </Badge>
                              )}
                              <span className="text-xs text-[var(--text-muted)]">
                                {seat.status === 'REVOKED'
                                  ? seat.revokedAt
                                    ? `left ${formatDate(seat.revokedAt)}`
                                    : ''
                                  : seat.joinedAt
                                    ? `since ${formatDate(seat.joinedAt)}`
                                    : ''}
                              </span>
                              <Link
                                href={`/super-admin/teams/${seat.company.id}`}
                                className="text-primary hover:underline"
                              >
                                See the team
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </Card>
                    )}
                  {(user.candidateProfileRedacted || user.companyProfileRedacted) && (
                    <Card>
                      <div className="py-12 text-center">
                        <Lock className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 font-medium text-[var(--text)]">Profile restricted</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">
                          This account has a profile, but reading it needs the{' '}
                          {user.candidateProfileRedacted ? 'candidate profile' : 'company profile'}{' '}
                          permission. Ask a super-admin to grant it.
                        </p>
                      </div>
                    </Card>
                  )}
                  {(user.role === 'ADMIN' ||
                    user.role === 'SUPER_ADMIN' ||
                    (!user.candidateProfile &&
                      !user.companyProfile &&
                      !user.candidateProfileRedacted &&
                      !user.companyProfileRedacted)) && (
                    <Card>
                      <div className="py-12 text-center">
                        <User className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 text-[var(--text-muted)]">
                          No profile data available for this role.
                        </p>
                      </div>
                    </Card>
                  )}

                  {/* Follow-graph drill-downs — only meaningful for
                      candidates (companies they follow) and employers
                      (followers of their company). */}
                  {user.role === 'CANDIDATE' && <UserFollowingPanel userId={user.id} />}
                  {user.role === 'EMPLOYER' && user.companyProfile?.id && (
                    <CompanyFollowersPanel companyId={user.companyProfile.id} />
                  )}
                </>
              )}

              {/* Applications Tab */}
              {activeTab === 'applications' && (
                <>
                  {applicationsLoading ? (
                    <Card>
                      <div className="space-y-3">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Skeleton key={i} variant="rect" height={48} />
                        ))}
                      </div>
                    </Card>
                  ) : applicationsData?.data?.items && applicationsData.data.items.length > 0 ? (
                    <Card>
                      <div className="mb-4 flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-[var(--text)]">
                          Applications ({applicationsData.data.total})
                        </h3>
                      </div>
                      <DataTable
                        id="sa-user-applications"
                        mode="server"
                        data={applicationsData.data.items}
                        rowKey={(app) => app.id}
                        serverSort={{
                          value: applicationsSort,
                          onChange: (next) => {
                            setApplicationsSort(next);
                            setApplicationsPage(1);
                          },
                        }}
                        exportCsv="user-applications"
                        tableClassName="w-full"
                        headRowClassName="border-b border-[var(--border)]"
                        rowClassName="border-b border-[var(--border)] last:border-0"
                        columns={[
                          {
                            id: 'applied',
                            header: 'Applied',
                            type: 'date',
                            sortKey: 'appliedAt',
                            value: (app) => app.appliedAt,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm text-[var(--text)]',
                            cell: (app) => formatDate(app.appliedAt),
                          },
                          {
                            id: 'jobTitle',
                            header: 'Job Title',
                            sortKey: 'jobTitle',
                            value: (app) => app.job.title,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm font-medium text-[var(--text)]',
                            cell: (app) => app.job.title,
                          },
                          {
                            id: 'company',
                            header: 'Company',
                            sortKey: 'company',
                            value: (app) => app.job.company.companyName,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm text-[var(--text)]',
                            cell: (app) => app.job.company.companyName,
                          },
                          {
                            id: 'status',
                            header: 'Status',
                            type: 'enum',
                            sortKey: 'status',
                            value: (app) => app.status,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3',
                            cell: (app) => (
                              <Badge
                                variant={
                                  app.status === 'SHORTLISTED'
                                    ? 'success'
                                    : app.status === 'REJECTED'
                                      ? 'error'
                                      : 'info'
                                }
                                size="sm"
                              >
                                {app.status}
                              </Badge>
                            ),
                          },
                          {
                            id: 'match',
                            header: 'Match',
                            type: 'number',
                            sortKey: 'matchScore',
                            value: (app) => app.matchScore,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm text-[var(--text)]',
                            cell: (app) => (app.matchScore ? `${app.matchScore}%` : '—'),
                          },
                          // The resume sent with each application, for staff who may read resumes
                          ...(can(PERM.USERS_CANDIDATES_RESUME)
                            ? [
                                {
                                  id: 'resume',
                                  header: 'Resume',
                                  sortable: false,
                                  value: (app: JobApplication) =>
                                    app.resumeSnapshot ? 'Sent' : 'None sent',
                                  headerClassName:
                                    'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                                  cellClassName: 'py-3',
                                  cell: (app: JobApplication) => (
                                    <ApplicationResumeButtons
                                      applicationId={app.id}
                                      hasResume={Boolean(app.resumeSnapshot)}
                                      fileName={`${
                                        [user.firstName, user.lastName].filter(Boolean).join(' ') ||
                                        'Candidate'
                                      } - ${app.job.title}`}
                                    />
                                  ),
                                },
                              ]
                            : []),
                        ]}
                      />
                      <Pagination
                        className="mt-4"
                        currentPage={applicationsPage}
                        totalPages={applicationsData.data.totalPages}
                        onPageChange={setApplicationsPage}
                        totalItems={applicationsData.data.total}
                        pageSize={20}
                      />
                    </Card>
                  ) : (
                    <Card>
                      <div className="py-12 text-center">
                        <Briefcase className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 text-[var(--text-muted)]">
                          This candidate hasn&apos;t applied to any jobs yet.
                        </p>
                      </div>
                    </Card>
                  )}
                </>
              )}

              {/* Jobs Tab */}
              {activeTab === 'jobs' && (
                <>
                  {jobsLoading ? (
                    <Card>
                      <div className="space-y-3">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Skeleton key={i} variant="rect" height={48} />
                        ))}
                      </div>
                    </Card>
                  ) : jobsData?.data?.items && jobsData.data.items.length > 0 ? (
                    <Card>
                      <div className="mb-4 flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-[var(--text)]">
                          Job Posts ({jobsData.data.total})
                        </h3>
                      </div>
                      <DataTable
                        id="sa-user-jobs"
                        mode="server"
                        data={jobsData.data.items}
                        rowKey={(job) => job.id}
                        serverSort={{
                          value: jobsSort,
                          onChange: (next) => {
                            setJobsSort(next);
                            setJobsPage(1);
                          },
                        }}
                        exportCsv="user-jobs"
                        tableClassName="w-full"
                        headRowClassName="border-b border-[var(--border)]"
                        rowClassName="border-b border-[var(--border)] last:border-0"
                        columns={[
                          {
                            id: 'posted',
                            header: 'Posted',
                            type: 'date',
                            sortKey: 'createdAt',
                            value: (job) => jobPostedAt(job),
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm text-[var(--text)]',
                            cell: (job) => formatDate(jobPostedAt(job)),
                          },
                          {
                            id: 'title',
                            header: 'Job Title',
                            sortKey: 'title',
                            value: (job) => job.title,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-sm font-medium text-[var(--text)]',
                            // The job's page (its moderation and edit live there)
                            cell: (job) => (
                              <Link
                                href={ROUTES.SUPER_ADMIN.JOB_DETAIL(job.id)}
                                className="hover:text-primary hover:underline"
                              >
                                {job.title}
                              </Link>
                            ),
                          },
                          {
                            id: 'status',
                            header: 'Status',
                            type: 'enum',
                            sortKey: 'status',
                            value: (job) => job.status,
                            headerClassName:
                              'pb-3 text-left text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3',
                            cell: (job) => (
                              <Badge
                                variant={
                                  job.status === 'ACTIVE'
                                    ? 'success'
                                    : job.status === 'CLOSED'
                                      ? 'error'
                                      : 'neutral'
                                }
                                size="sm"
                              >
                                {job.status}
                              </Badge>
                            ),
                          },
                          {
                            id: 'applications',
                            header: 'Applications',
                            type: 'number',
                            sortKey: 'applications',
                            value: (job) => job._applicationCount,
                            headerClassName:
                              'pb-3 text-right text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-right text-sm text-[var(--text)]',
                            cell: (job) => job._applicationCount,
                          },
                          {
                            id: 'saved',
                            header: 'Saved',
                            type: 'number',
                            sortKey: 'saved',
                            value: (job) => job._savedCount,
                            headerClassName:
                              'pb-3 text-right text-sm font-medium text-[var(--text-muted)]',
                            cellClassName: 'py-3 text-right text-sm text-[var(--text)]',
                            cell: (job) => job._savedCount,
                          },
                          // Every field the employer's own job form has (super-admin job editor)
                          ...(can(PERM.JOBS_AUTHOR_EDIT)
                            ? [
                                {
                                  id: 'edit',
                                  header: '',
                                  sortable: false,
                                  value: () => '',
                                  headerClassName: 'pb-3',
                                  cellClassName: 'py-3 text-right',
                                  cell: (job: { id: string; title: string }) => (
                                    <Tooltip content={`Edit "${job.title}"`}>
                                      <Link
                                        href={ROUTES.SUPER_ADMIN.JOB_EDIT(job.id)}
                                        className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
                                      >
                                        <Edit className="h-3.5 w-3.5" /> Edit
                                      </Link>
                                    </Tooltip>
                                  ),
                                },
                              ]
                            : []),
                        ]}
                      />
                      <Pagination
                        className="mt-4"
                        currentPage={jobsPage}
                        totalPages={jobsData.data.totalPages}
                        onPageChange={setJobsPage}
                        totalItems={jobsData.data.total}
                        pageSize={20}
                      />
                    </Card>
                  ) : (
                    <Card>
                      <div className="py-12 text-center">
                        <Building2 className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 text-[var(--text-muted)]">
                          This employer hasn&apos;t posted any jobs yet.
                        </p>
                      </div>
                    </Card>
                  )}
                </>
              )}

              {/* Vendors Tab: the employer's requests to vendors and vendor connects */}
              {activeTab === 'vendors' && canSeeVendorActivity && (
                <EmployerVendorActivity userId={userId} />
              )}

              {/* Activity Tab */}
              {activeTab === 'activity' && (
                <>
                  {activityLoading ? (
                    <Card>
                      <div className="space-y-3">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Skeleton key={i} variant="rect" height={48} />
                        ))}
                      </div>
                    </Card>
                  ) : !activityData?.data?.items || activityData.data.items.length === 0 ? (
                    <Card>
                      <div className="py-12 text-center">
                        <Activity className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 text-[var(--text-muted)]">
                          No activity found for this user.
                        </p>
                      </div>
                    </Card>
                  ) : (
                    <Card>
                      <div className="mb-4">
                        <h3 className="text-lg font-semibold text-[var(--text)]">
                          Activity Log ({activityData.data.total} actions)
                        </h3>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">
                          Recent actions performed by this user
                        </p>
                      </div>
                      <div className="space-y-3">
                        {activityData.data.items.map((log) => (
                          <div
                            key={log.id}
                            className="border-l-primary rounded-r-lg border border-l-2 border-[var(--border)] py-2 pr-4 pl-4"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <span className="min-w-0 font-medium break-words text-[var(--text)]">
                                {log.action}
                              </span>
                              <span className="shrink-0 text-xs text-[var(--text-muted)]">
                                {formatDate(log.createdAt)}
                              </span>
                            </div>
                            <p className="text-sm text-[var(--text-muted)]">
                              {log.entity} {log.entityId && `(${log.entityId.substring(0, 8)}...)`}
                            </p>
                            {log.ipAddress && (
                              <p className="text-xs text-[var(--text-muted)]">
                                IP: {log.ipAddress}
                              </p>
                            )}
                            {log.details && (
                              <details className="mt-1">
                                <summary className="text-primary cursor-pointer text-xs">
                                  View Details
                                </summary>
                                <pre className="mt-1 overflow-x-auto rounded bg-[var(--bg-secondary)] p-2 text-xs">
                                  {JSON.stringify(log.details, null, 2)}
                                </pre>
                              </details>
                            )}
                          </div>
                        ))}
                      </div>
                      <Pagination
                        className="mt-4"
                        currentPage={activityPage}
                        totalPages={activityData.data.totalPages}
                        onPageChange={setActivityPage}
                        totalItems={activityData.data.total}
                        pageSize={20}
                      />
                    </Card>
                  )}
                </>
              )}

              {/* Verification Tab */}
              {activeTab === 'verification' && (
                <>
                  {/* The company badge itself: it can come from a request or
                      a company claim, and is removed here either way */}
                  {user.role === 'EMPLOYER' && user.companyProfile && (
                    <Card>
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <ShieldCheck
                            className={`mt-0.5 h-5 w-5 ${
                              user.companyProfile.isVerified
                                ? 'text-success'
                                : 'text-[var(--text-muted)]'
                            }`}
                          />
                          <div>
                            <p className="font-semibold text-[var(--text)]">
                              {user.companyProfile.isVerified
                                ? 'The company is verified'
                                : 'The company is not verified'}
                            </p>
                            <p className="text-sm text-[var(--text-muted)]">
                              {user.companyProfile.isVerified
                                ? 'Its page and jobs show the Verified badge. Removing it revokes every approval that granted it; the employer is told why.'
                                : 'An approved GST or identity verification (or a completed company claim) gives it the Verified badge.'}
                            </p>
                            <div className="mt-2">
                              <EmployerTypeTags
                                accountType={user.companyProfile.accountType}
                                hiringType={user.companyProfile.hiringType}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Link href="/admin/verifications">
                            <Button size="sm" variant="outline" tooltip="Open the review queue">
                              Verification queue
                            </Button>
                          </Link>
                          {user.companyProfile.isVerified && canRevokeCompany && (
                            <Button
                              size="sm"
                              variant="destructive"
                              isLoading={revokeCompanyMutation.isPending}
                              tooltip="Take the Verified badge off this company"
                              onClick={async () => {
                                const reason = await promptDialog({
                                  title: 'Remove the verified badge',
                                  label: 'Reason (sent to the employer):',
                                  required: true,
                                });
                                if (reason && reason.trim().length >= 5) {
                                  revokeCompanyMutation.mutate(reason.trim());
                                } else if (reason) {
                                  showToast.error('Give a reason of at least 5 characters');
                                }
                              }}
                            >
                              Remove verified badge
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  )}
                  {/* A candidate's: what employers see from their verifications */}
                  {user.role === 'CANDIDATE' && verificationsData?.data?.candidate && (
                    <Card>
                      <div className="flex items-start gap-3">
                        <ShieldCheck
                          className={`mt-0.5 h-5 w-5 ${
                            verificationsData.data.candidate.idVerified
                              ? 'text-success'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[var(--text)]">What employers see</p>
                          <p className="text-sm text-[var(--text-muted)]">
                            {verificationsData.data.candidate.hasVerifiedBadge
                              ? 'The Verified badge (Candidate Premium on a verified ID), and each verified job.'
                              : verificationsData.data.candidate.idVerified
                                ? `"ID verified" and each verified job. ${
                                    verificationsData.data.candidate.premium
                                      ? ''
                                      : 'With Candidate Premium they would also see the Verified badge.'
                                  }`
                                : verificationsData.data.candidate.premium
                                  ? 'On Candidate Premium, but the ID is not verified, so no Verified badge yet.'
                                  : 'No verified ID: no "ID verified" and no Verified badge.'}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {verificationsData.data.candidate.hasVerifiedBadge && (
                              <Badge variant="info" size="sm">
                                Verified badge
                              </Badge>
                            )}
                            <CandidateTrustChips
                              idVerified={verificationsData.data.candidate.idVerified}
                              verifiedEmployments={
                                verificationsData.data.candidate.verifiedEmployments
                              }
                              max={5}
                            />
                          </div>
                          <p className="mt-2 text-xs text-[var(--text-muted)]">
                            Revoke an approval below to take it off; a name change withdraws a
                            verified ID by itself.
                          </p>
                        </div>
                      </div>
                    </Card>
                  )}
                  {verificationsLoading ? (
                    <Card>
                      <div className="space-y-3">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <Skeleton key={i} variant="rect" height={80} />
                        ))}
                      </div>
                    </Card>
                  ) : verificationsData?.data?.items && verificationsData.data.items.length > 0 ? (
                    <Card>
                      <div className="mb-4">
                        <h3 className="text-lg font-semibold text-[var(--text)]">
                          Verification Requests ({verificationsData.data.total})
                        </h3>
                      </div>
                      <div className="space-y-4">
                        {verificationsData.data.items.map((verification) => {
                          const status = displayStatus(verification);
                          const open =
                            verification.status === 'PENDING' ||
                            verification.status === 'REQUESTED_CHANGES';
                          return (
                            <div
                              key={verification.id}
                              className="rounded-lg border border-[var(--border)] p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex-1">
                                  <div className="flex items-center gap-2">
                                    <ShieldCheck className="h-4 w-4 text-[var(--text-muted)]" />
                                    <p className="font-medium text-[var(--text)]">
                                      {VERIFICATION_TYPE_LABELS[
                                        verification.type as VerificationType
                                      ] ?? verification.type}
                                    </p>
                                    <Badge variant={STATUS_META[status].variant} size="sm">
                                      {STATUS_META[status].label}
                                    </Badge>
                                  </div>
                                  {typeof verification.data?.gstNumber === 'string' && (
                                    <p className="mt-1 text-sm text-[var(--text-muted)]">
                                      GSTIN: {verification.data.gstNumber}
                                    </p>
                                  )}
                                  {/* What the request is about: the ID, or the job */}
                                  {verification.type === 'IDENTITY' &&
                                    typeof verification.data?.documentType === 'string' && (
                                      <p className="mt-1 text-sm text-[var(--text-muted)]">
                                        {ID_DOCUMENT_OPTIONS.find(
                                          (o) => o.value === verification.data?.documentType,
                                        )?.label ?? verification.data.documentType}
                                      </p>
                                    )}
                                  {verification.type === 'EMPLOYMENT' && (
                                    <p className="mt-1 text-sm break-words text-[var(--text-muted)]">
                                      {[
                                        verification.data?.companyName,
                                        verification.data?.designation,
                                        [verification.data?.startDate, verification.data?.endDate]
                                          .filter((d) => typeof d === 'string' && d)
                                          .join(' – '),
                                      ]
                                        .filter((p) => typeof p === 'string' && p)
                                        .join(' · ') || 'No company given'}
                                    </p>
                                  )}
                                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                                    Submitted: {formatDate(verification.createdAt)}
                                  </p>
                                  {verification.reviewedAt && (
                                    <p className="text-sm text-[var(--text-muted)]">
                                      Reviewed: {formatDate(verification.reviewedAt)}
                                    </p>
                                  )}
                                  {verification.adminComments && (
                                    <p className="mt-2 text-sm text-[var(--text-secondary)]">
                                      Admin Comments: {verification.adminComments}
                                    </p>
                                  )}
                                  {verification.revocationReason && (
                                    <p className="text-error mt-2 text-sm">
                                      Revoked: {verification.revocationReason}
                                    </p>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setVerificationDetailId(verification.id)}
                                    tooltip="The checks, documents and history"
                                  >
                                    Details
                                  </Button>
                                  {status === 'APPROVED' && canRevokeVerification(user.role) && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => void askRevokeVerification(verification.id)}
                                      isLoading={revokeVerificationMutation.isPending}
                                      tooltip="Withdraw this approval; the user is told why"
                                    >
                                      Revoke
                                    </Button>
                                  )}
                                  {open && (
                                    <>
                                      {/* Approved only after looking: the checks and
                                          documents first, then Review there */}
                                      {canDecideVerifications && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => setVerificationDetailId(verification.id)}
                                          tooltip="Open the checks and documents, then approve"
                                        >
                                          Review to approve
                                        </Button>
                                      )}
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={async () => {
                                          const reason = await promptDialog({
                                            title: 'Request changes',
                                            label: 'What should the user change or send?',
                                            required: true,
                                          });
                                          if (reason) {
                                            updateVerificationMutation.mutate({
                                              verificationId: verification.id,
                                              status: 'REQUESTED_CHANGES',
                                              reason,
                                            });
                                          }
                                        }}
                                        isLoading={updateVerificationMutation.isPending}
                                        tooltip="Ask the user to fix something and resubmit"
                                      >
                                        Request changes
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="destructive"
                                        onClick={async () => {
                                          const reason = await promptDialog({
                                            title: 'Reject verification',
                                            label: 'Reason for rejection:',
                                            required: true,
                                          });
                                          if (reason) {
                                            updateVerificationMutation.mutate({
                                              verificationId: verification.id,
                                              status: 'REJECTED',
                                              reason,
                                            });
                                          }
                                        }}
                                        isLoading={updateVerificationMutation.isPending}
                                        tooltip="Reject this verification request"
                                      >
                                        Reject
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <Pagination
                        className="mt-4"
                        currentPage={verificationsPage}
                        totalPages={verificationsData.data.totalPages}
                        onPageChange={setVerificationsPage}
                        totalItems={verificationsData.data.total}
                        pageSize={20}
                      />
                    </Card>
                  ) : (
                    <Card>
                      <div className="py-12 text-center">
                        <ShieldCheck className="mx-auto h-12 w-12 text-[var(--text-muted)]" />
                        <p className="mt-4 text-[var(--text-muted)]">
                          No verification requests found.
                        </p>
                      </div>
                    </Card>
                  )}

                  {/* One request's checks and documents (the queue's modal).
                      Review there approves, after a confirmation; to ask for
                      changes or reject, use the request's own buttons. */}
                  <VerificationDetailModal
                    requestId={verificationDetailId}
                    onClose={() => setVerificationDetailId(null)}
                    onSelect={setVerificationDetailId}
                    canDecide={canDecideVerifications}
                    canRevoke={canRevokeVerification}
                    onReview={async (request) => {
                      const ok = await confirmDialog({
                        title: 'Approve this request?',
                        message:
                          'Approve it only if the documents and the checks hold up. To ask for changes or reject it, close this and use the buttons on the request.',
                        confirmLabel: 'Approve',
                        variant: 'warning',
                      });
                      if (!ok) return;
                      setVerificationDetailId(null);
                      updateVerificationMutation.mutate({
                        verificationId: request.id,
                        status: 'APPROVED',
                      });
                    }}
                    onRevoke={(request) => void askRevokeVerification(request.id)}
                  />
                </>
              )}
            </div>
          </>
        ) : (
          <Card>
            <div className="py-12 text-center">
              <p className="text-[var(--text-muted)]">User not found.</p>
              <Link href={usersHref}>
                <Button variant="outline" size="sm" className="mt-4" tooltip="Return to user list">
                  Back to Users
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {/* Suspend Modal */}
        <Modal
          isOpen={showSuspendModal}
          onClose={() => {
            setShowSuspendModal(false);
            setSuspendReason('');
            setSuspendDuration('');
          }}
          title="Suspend User"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setShowSuspendModal(false);
                  setSuspendReason('');
                  setSuspendDuration('');
                }}
                tooltip="Cancel suspension"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (!suspendReason.trim()) return;
                  suspendMutation.mutate({
                    reason: suspendReason,
                    duration: suspendDuration ? parseInt(suspendDuration, 10) : undefined,
                  });
                }}
                isLoading={suspendMutation.isPending}
                disabled={!suspendReason.trim()}
                tooltip="Confirm user suspension"
              >
                Suspend
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="text-warning h-5 w-5 shrink-0" />
              <p className="text-sm text-[var(--text-secondary)]">
                This will prevent the user from accessing the platform.
              </p>
            </div>
            <Input
              label="Reason"
              placeholder="Enter reason for suspension..."
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              required
            />
            <Input
              label="Duration (days, optional)"
              placeholder="Leave blank for indefinite"
              type="number"
              value={suspendDuration}
              onChange={(e) => setSuspendDuration(e.target.value)}
            />
          </div>
        </Modal>

        {/* Delete Modal */}
        <Modal
          isOpen={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          title="Delete User"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setShowDeleteModal(false)}
                tooltip="Cancel deletion"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => deleteMutation.mutate()}
                isLoading={deleteMutation.isPending}
                tooltip="Permanently delete this user"
              >
                Delete
              </Button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="text-error h-5 w-5 shrink-0" />
            <p className="text-sm text-[var(--text-secondary)]">
              Are you sure you want to permanently delete this user? This action cannot be undone
              and all associated data will be removed.
            </p>
          </div>
        </Modal>

        {/* Change Role Modal */}
        <Modal
          isOpen={showRoleModal}
          onClose={() => {
            setShowRoleModal(false);
            setNewRole('');
          }}
          title="Change User Role"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setShowRoleModal(false);
                  setNewRole('');
                }}
                tooltip="Cancel role change"
              >
                Cancel
              </Button>
              <Button
                onClick={() => roleChangeMutation.mutate(newRole as Role)}
                isLoading={roleChangeMutation.isPending}
                disabled={!newRole || newRole === user?.role}
                tooltip="Confirm role update"
              >
                Update Role
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Current role:{' '}
              <span className="font-medium text-[var(--text)]">
                {user ? ROLE_LABELS[user.role] || user.role : ''}
              </span>
            </p>
            <Select
              label="New Role"
              options={roleChangeOptions}
              value={newRole}
              onChange={setNewRole}
            />
          </div>
        </Modal>

        {/* Reset Password Modal (2-step OTP) */}
        <Modal
          isOpen={showResetPwModal}
          onClose={closeResetPwModal}
          title={isAdminPasswordFlow ? 'Change Admin Password' : 'Reset Password'}
          size="md"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={closeResetPwModal} tooltip="Cancel password reset">
                Cancel
              </Button>
              {resetStep === 'send' ? (
                <Button
                  onClick={handleSendResetOtp}
                  isLoading={isSendingOtp}
                  disabled={
                    isAdminPasswordFlow &&
                    (!resetSuperAdminPassword || !newPassword || !resetConfirmPassword)
                  }
                  tooltip="Send verification code to user email"
                >
                  Send Verification Code
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  onClick={() => resetPasswordMutation.mutate({ pw: newPassword, otp: resetOtp })}
                  isLoading={resetPasswordMutation.isPending}
                  disabled={
                    isAdminPasswordFlow
                      ? resetOtp.length !== otpConfig.LENGTH
                      : newPassword.length < passwordRules.MIN_LENGTH ||
                        resetOtp.length !== otpConfig.LENGTH
                  }
                  tooltip="Confirm password reset"
                >
                  {isAdminPasswordFlow ? 'Confirm Password Change' : 'Reset Password'}
                </Button>
              )}
            </div>
          }
        >
          {resetStep === 'send' ? (
            isAdminPasswordFlow ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2">
                  <AlertCircle className="text-warning h-4 w-4 shrink-0" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    A verification code will be sent to the admin&apos;s email. All their active
                    sessions will be revoked.
                  </p>
                </div>
                <Input
                  label="Your Password (Super Admin)"
                  type="password"
                  value={resetSuperAdminPassword}
                  onChange={(e) => setResetSuperAdminPassword(e.target.value)}
                  placeholder="Enter your password to authorize"
                  error={resetErrors.password}
                  required
                />
                <Input
                  label="New Password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={`Min ${passwordRules.MIN_LENGTH} characters`}
                  error={resetErrors.newPassword}
                  required
                />
                <Input
                  label="Confirm New Password"
                  type="password"
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  placeholder="Re-enter the new password"
                  error={resetErrors.confirmPassword}
                  required
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="text-warning h-5 w-5 shrink-0" />
                  <p className="text-sm text-[var(--text-secondary)]">
                    A 6-digit verification code will be sent to this user&apos;s email to confirm
                    the password reset. This will revoke all their active sessions.
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border)] px-4 py-3">
                  <p className="text-sm font-medium text-[var(--text)]">
                    Or let them choose it themselves
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Email {user?.email ?? 'them'} a link, valid for one hour, to set a new password.
                    Nobody at Hire Adda sees it, and it signs them out everywhere once used.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    leftIcon={<Mail className="h-4 w-4" />}
                    onClick={handleSendResetLink}
                    isLoading={isSendingResetLink}
                    tooltip="Email a one-hour password reset link"
                  >
                    Email a Reset Link
                  </Button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-5">
              <div className="rounded-lg bg-[var(--bg-secondary)] px-4 py-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  {isAdminPasswordFlow
                    ? 'Enter the 6-digit code sent to the admin\u2019s email to confirm the password change.'
                    : 'Enter the 6-digit code sent to the user\u2019s email and the new password.'}
                </p>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--text)]">
                  Verification Code
                </label>
                <OtpInput value={resetOtp} onChange={setResetOtp} length={otpConfig.LENGTH} />
              </div>

              <div className="text-center">
                <p className="text-sm text-[var(--text-muted)]">
                  Didn&apos;t receive the code?{' '}
                  {resendTimer > 0 ? (
                    <span className="text-[var(--text-secondary)]">Resend in {resendTimer}s</span>
                  ) : (
                    <Tooltip inline content="Resend verification code">
                      <button
                        type="button"
                        onClick={handleResendResetOtp}
                        disabled={isResending}
                        className="text-primary cursor-pointer font-medium hover:underline disabled:opacity-50"
                      >
                        {isResending ? 'Sending...' : 'Resend Code'}
                      </button>
                    </Tooltip>
                  )}
                </p>
              </div>

              {!isAdminPasswordFlow && (
                <Input
                  label="New Password"
                  type="password"
                  placeholder="Min 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              )}
            </div>
          )}
        </Modal>
      </div>
    </DashboardLayout>
  );
}

function InfoItem({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
        <Icon className="h-4 w-4 text-[var(--text-muted)]" />
      </div>
      <div>
        <p className="text-xs text-[var(--text-muted)]">{label}</p>
        <p className="text-sm font-medium text-[var(--text)]">{value}</p>
      </div>
    </div>
  );
}
