'use client';

import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import {
  Users,
  Search,
  MoreVertical,
  Eye,
  Ban,
  CheckCircle,
  UserCog,
  Trash2,
  AlertCircle,
  UserPlus,
  Key,
  Power,
  Download,
  Bell,
  X,
  Filter,
  BadgeCheck,
  Mail,
  LogOut,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import CreateUserModal from '@/components/super-admin/CreateUserModal';
import EmployerTypeTags, {
  ACCOUNT_TYPE_STAFF_LABELS,
  HIRING_TYPE_STAFF_LABELS,
  employerTypeText,
} from '@/components/employer/EmployerTypeTags';
import Dropdown from '@/components/ui/Dropdown';
import OtpInput from '@/components/auth/OtpInput';
import Tooltip from '@/components/ui/Tooltip';
import Avatar from '@/components/ui/Avatar';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { useOtpConfig } from '@/hooks/use-otp-config';
import { usePasswordRules } from '@/hooks/use-security-config';
import {
  useUrlList,
  useUrlNumber,
  useUrlOptionalNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { ROUTES } from '@/constants/routes';
import { ROLE_LABELS } from '@/constants/enums';
import { formatDate, userPicture } from '@/lib/utils';
import type { UserListItem } from '@/types/admin';
import type { Role } from '@/types/auth';
import type { ApiError } from '@/types/api';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

/**
 * Subject filter. Only CANDIDATE/EMPLOYER — admin accounts are never listed
 * on this screen (they live in Manage Admins), and since the subject split
 * landed the API returns 403 for any other value rather than an empty list.
 */
const roleOptions = [
  { value: '', label: 'All Roles' },
  ...Object.entries(ROLE_LABELS)
    .filter(([value]) => value === 'CANDIDATE' || value === 'EMPLOYER')
    .map(([value, label]) => ({ value, label })),
];

const statusOptions = [
  { value: '', label: 'All Status' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'inactive', label: 'Inactive' },
];
const ROLE_VALUES = roleOptions.map((o) => o.value);
const STATUS_VALUES = statusOptions.map((o) => o.value);

const roleChangeOptions = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));

/**
 * Roles this screen may create.
 *
 * `ADMIN` is offered ONLY to a super-admin. This screen is reachable by any
 * admin holding `users.create` — a perfectly ordinary help-desk grant whose
 * registry description reads "Provision a new candidate or employer
 * account" — and offering Admin here let such an admin mint a peer,
 * bypassing the super-admin-only lock on Manage Admins. The server refuses
 * it too (`denyAdminRoleBody` + the service guard); this just stops the UI
 * advertising an action that will 403.
 */
function buildCreateRoleOptions(isSuperAdmin: boolean) {
  return [
    { value: 'CANDIDATE', label: 'Candidate' },
    { value: 'EMPLOYER', label: 'Employer' },
    ...(isSuperAdmin ? [{ value: 'ADMIN', label: 'Admin' }] : []),
  ];
}

export default function SuperAdminUsersPage() {
  const queryClient = useQueryClient();
  const otpConfig = useOtpConfig();
  const passwordRules = usePasswordRules();
  const { can, isSuperAdmin } = usePermissions();
  const createRoleOptions = useMemo(() => buildCreateRoleOptions(isSuperAdmin), [isSuperAdmin]);
  // The list's search, filters, sort and page are kept in the address, so a
  // reload or coming back from a user finds it as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.USERS_PER_PAGE);
  const [searchInput, setSearchInput, search] = useUrlSearch('q', { resetKeys: ['page'] });
  const [roleFilter, setRoleFilter] = useUrlParam('role', '', ROLE_VALUES);
  const [statusFilter, setStatusFilter] = useUrlParam('status', '', STATUS_VALUES);
  const [sort, setSort] = useUrlServerSort();

  // Bulk selection
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [showBulkActions, setShowBulkActions] = useState(false);
  // Bulk actions that ask first; delete also wants DELETE typed, works in
  // parts of 25 (the API's limit) and lists the accounts it refused
  const [bulkConfirm, setBulkConfirm] = useState<
    null | 'deactivate' | 'signOut' | 'resetLinks' | 'delete'
  >(null);
  const [bulkDeleteTyped, setBulkDeleteTyped] = useState('');
  const [bulkDeleteProgress, setBulkDeleteProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [bulkDeleteResult, setBulkDeleteResult] = useState<{
    deleted: number;
    refused: Array<{ id: string; email: string; reason: string }>;
  } | null>(null);

  // Enhanced filters
  const [showFilters, setShowFilters] = useState(false);
  const [profileCompletenessMin, setProfileCompletenessMin] = useUrlOptionalNumber('minComplete', {
    min: 0,
    max: 100,
    delay: 400,
  });
  const [profileCompletenessMax, setProfileCompletenessMax] = useUrlOptionalNumber('maxComplete', {
    min: 0,
    max: 100,
    delay: 400,
  });
  const [lastActiveFilter, setLastActiveFilter] = useUrlParam<
    'week' | 'month' | 'quarter' | 'inactive' | ''
  >('active', '', ['week', 'month', 'quarter', 'inactive', '']);
  const [verifiedFilters, setVerifiedFilters] = useUrlList<'email' | 'mobile' | 'whatsapp'>(
    'verified',
    ['email', 'mobile', 'whatsapp'],
  );
  // Employers by what they said in onboarding (or later in Settings)
  const [accountTypeFilter, setAccountTypeFilter] = useUrlParam<'COMPANY' | 'INDIVIDUAL' | ''>(
    'account',
    '',
    ['COMPANY', 'INDIVIDUAL', ''],
  );
  const [hiringTypeFilter, setHiringTypeFilter] = useUrlParam<'DIRECT' | 'CONSULTANCY' | ''>(
    'hiring',
    '',
    ['DIRECT', 'CONSULTANCY', ''],
  );

  // Bulk operation modals
  const [showBulkNotifyModal, setShowBulkNotifyModal] = useState(false);
  const [bulkNotificationTitle, setBulkNotificationTitle] = useState('');
  const [bulkNotificationMessage, setBulkNotificationMessage] = useState('');
  const [bulkNotificationType, setBulkNotificationType] = useState<
    'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR'
  >('INFO');
  const [showBulkSuspendModal, setShowBulkSuspendModal] = useState(false);
  const [bulkSuspendReason, setBulkSuspendReason] = useState('');

  // Create User modal — the form itself lives in <CreateUserModal>.
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Suspend modal
  const [suspendTarget, setSuspendTarget] = useState<UserListItem | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendDuration, setSuspendDuration] = useState('');

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<UserListItem | null>(null);

  // Role change modal
  const [roleChangeTarget, setRoleChangeTarget] = useState<UserListItem | null>(null);
  const [newRole, setNewRole] = useState('');

  // Reset password modal (2-step OTP)
  const [resetPwTarget, setResetPwTarget] = useState<UserListItem | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'send' | 'verify'>('send');
  const [resetOtp, setResetOtp] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [isSendingResetLink, setIsSendingResetLink] = useState(false);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const interval = setInterval(() => setResendTimer((p) => p - 1), 1000);
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleSendResetOtp = async () => {
    if (!resetPwTarget) return;
    setIsSendingOtp(true);
    try {
      await adminService.sendPasswordResetOtp(resetPwTarget.id);
      showToast.success(`Verification code sent to ${resetPwTarget.email}`);
      setResetStep('verify');
      setResendTimer(otpConfig.RESEND_COOLDOWN);
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to send verification code');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleResendResetOtp = async () => {
    if (!resetPwTarget) return;
    setIsResending(true);
    try {
      await adminService.sendPasswordResetOtp(resetPwTarget.id);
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

  const closeResetPwModal = () => {
    setResetPwTarget(null);
    setNewPassword('');
    setResetStep('send');
    setResetOtp('');
    setResendTimer(0);
  };

  // The account chooses its own new password from a one-hour emailed link
  const handleSendResetLink = async () => {
    if (!resetPwTarget) return;
    setIsSendingResetLink(true);
    try {
      await adminService.sendPasswordResetLink(resetPwTarget.id);
      showToast.success(`Password reset link sent to ${resetPwTarget.email}`);
      closeResetPwModal();
    } catch (err) {
      const error = err as unknown as ApiError;
      showToast.error(error.message || "The reset link couldn't be sent");
    } finally {
      setIsSendingResetLink(false);
    }
  };

  const filters: Record<string, string | number | string[] | undefined> = {
    page,
    limit: pageSize,
    ...(search && { search }),
    ...(roleFilter && { role: roleFilter }),
    ...(statusFilter && { status: statusFilter }),
    ...(profileCompletenessMin !== undefined && { profileCompletenessMin }),
    ...(profileCompletenessMax !== undefined && { profileCompletenessMax }),
    ...(lastActiveFilter && { lastActive: lastActiveFilter }),
    ...(verifiedFilters.length > 0 && { verified: verifiedFilters }),
    ...(accountTypeFilter && { accountType: accountTypeFilter }),
    ...(hiringTypeFilter && { hiringType: hiringTypeFilter }),
    ...sortParams(sort),
  };

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.ADMIN.USERS(filters),
    queryFn: () => adminService.getUsers(filters),
  });

  const users = data?.data?.items || [];
  const pagination = data?.data;

  const invalidateUsers = () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });

  const suspendMutation = useMutation({
    mutationFn: ({ id, reason, duration }: { id: string; reason: string; duration?: number }) =>
      adminService.suspendUser(id, { reason, duration }),
    onSuccess: () => {
      showToast.success('User suspended successfully');
      invalidateUsers();
      setSuspendTarget(null);
      setSuspendReason('');
      setSuspendDuration('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to suspend user');
    },
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => adminService.activateUser(id),
    onSuccess: () => {
      showToast.success('User activated successfully');
      invalidateUsers();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to activate user');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => adminService.deleteUser(id),
    onSuccess: () => {
      showToast.success('User deleted successfully');
      invalidateUsers();
      setDeleteTarget(null);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to delete user');
    },
  });

  const roleChangeMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) =>
      adminService.updateUserRole(id, { role }),
    onSuccess: () => {
      showToast.success('User role updated successfully');
      invalidateUsers();
      setRoleChangeTarget(null);
      setNewRole('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update role');
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, newPassword, otp }: { id: string; newPassword: string; otp: string }) =>
      adminService.resetUserPassword(id, { newPassword, otp }),
    onSuccess: () => {
      showToast.success('Password reset successfully');
      closeResetPwModal();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to reset password');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => adminService.deactivateUser(id),
    onSuccess: () => {
      showToast.success('User deactivated successfully');
      invalidateUsers();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to deactivate user');
    },
  });

  // Bulk operations mutations
  // The file downloads straight away (it used to say an email was coming and
  // send nothing). The selection stays, so the other format is one click.
  const bulkExportMutation = useMutation({
    mutationFn: ({ format }: { format: 'csv' | 'xlsx' }) =>
      adminService.bulkExportUsers(Array.from(selectedUserIds), format),
    onSuccess: (count, { format }) => {
      showToast.success(
        `Downloaded ${count} user${count === 1 ? '' : 's'} as ${format === 'csv' ? 'CSV' : 'Excel'}`,
      );
    },
    onError: (err) => {
      // A file request's error body is a blob the API client can't read: the status says why
      const error = err as unknown as ApiError;
      showToast.error(
        error.statusCode === 403
          ? "You don't have permission to export users."
          : error.statusCode === 404
            ? 'None of the selected users can be exported.'
            : error.message && error.message !== 'An unexpected error occurred'
              ? error.message
              : 'The export failed. Please try again.',
      );
    },
  });

  const bulkNotifyMutation = useMutation({
    mutationFn: () =>
      adminService.bulkNotifyUsers(Array.from(selectedUserIds), {
        title: bulkNotificationTitle,
        message: bulkNotificationMessage,
        type: bulkNotificationType,
      }),
    onSuccess: (data) => {
      showToast.success(`Notifications sent to ${data.data.count} users`);
      setSelectedUserIds(new Set());
      setShowBulkActions(false);
      setShowBulkNotifyModal(false);
      setBulkNotificationTitle('');
      setBulkNotificationMessage('');
      setBulkNotificationType('INFO');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to send notifications');
    },
  });

  const bulkSuspendMutation = useMutation({
    mutationFn: () => adminService.bulkSuspendUsers(Array.from(selectedUserIds), bulkSuspendReason),
    onSuccess: (data) => {
      showToast.success(`${data.data.count} users suspended`);
      invalidateUsers();
      setSelectedUserIds(new Set());
      setShowBulkActions(false);
      setShowBulkSuspendModal(false);
      setBulkSuspendReason('');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to suspend users');
    },
  });

  const bulkActivateMutation = useMutation({
    mutationFn: () => adminService.bulkActivateUsers(Array.from(selectedUserIds)),
    onSuccess: (data) => {
      showToast.success(`${data.data.count} users activated`);
      invalidateUsers();
      setSelectedUserIds(new Set());
      setShowBulkActions(false);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to activate users');
    },
  });

  const closeBulkConfirm = () => {
    setBulkConfirm(null);
    setBulkDeleteTyped('');
    setBulkDeleteResult(null);
  };

  const bulkDoneWith = (message: string) => {
    showToast.success(message);
    invalidateUsers();
    setSelectedUserIds(new Set());
    closeBulkConfirm();
  };

  const bulkFailed = (fallback: string) => (err: unknown) => {
    showToast.error((err as ApiError)?.message || fallback);
  };

  const bulkDeactivateMutation = useMutation({
    mutationFn: () => adminService.bulkDeactivateUsers(Array.from(selectedUserIds)),
    onSuccess: (data) => bulkDoneWith(`${data.data.count} users deactivated and signed out`),
    onError: bulkFailed('Failed to deactivate users'),
  });

  const bulkSignOutMutation = useMutation({
    mutationFn: () => adminService.bulkSignOutUsers(Array.from(selectedUserIds)),
    onSuccess: (data) => bulkDoneWith(`${data.data.count} users signed out of every device`),
    onError: bulkFailed('Failed to sign users out'),
  });

  const bulkResetLinksMutation = useMutation({
    mutationFn: () => adminService.bulkSendPasswordResetLinks(Array.from(selectedUserIds)),
    onSuccess: (data) =>
      bulkDoneWith(
        `Reset links sent to ${data.data.count} users${
          data.data.skipped > 0
            ? `; ${data.data.skipped} skipped (admins, suspended or deactivated)`
            : ''
        }`,
      ),
    onError: bulkFailed('Failed to send reset links'),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selectedUserIds);
      const emailOf = (id: string) => users.find((u) => u.id === id)?.email ?? id;
      let deleted = 0;
      const refused: Array<{ id: string; email: string; reason: string }> = [];
      setBulkDeleteProgress({ done: 0, total: ids.length });
      for (let i = 0; i < ids.length; i += 25) {
        const part = ids.slice(i, i + 25);
        try {
          const res = await adminService.bulkDeleteUsers(part);
          deleted += res.data.count;
          refused.push(...res.data.refused);
        } catch (err) {
          // The whole part refused (none of it could be deleted, or the request failed)
          const reason = (err as ApiError)?.message || "Couldn't be deleted";
          refused.push(...part.map((id) => ({ id, email: emailOf(id), reason })));
        }
        setBulkDeleteProgress({ done: Math.min(i + 25, ids.length), total: ids.length });
      }
      return { deleted, refused };
    },
    onSuccess: (result) => {
      setBulkDeleteProgress(null);
      setBulkDeleteTyped('');
      invalidateUsers();
      setSelectedUserIds(new Set());
      if (result.refused.length === 0) {
        showToast.success(`${result.deleted} users deleted`);
        closeBulkConfirm();
      } else {
        // Stays open with the accounts it couldn't delete, and why
        setBulkDeleteResult(result);
      }
    },
    onError: (err) => {
      setBulkDeleteProgress(null);
      bulkFailed('Failed to delete users')(err);
    },
  });

  const bulkConfirmPending =
    bulkDeactivateMutation.isPending ||
    bulkSignOutMutation.isPending ||
    bulkResetLinksMutation.isPending ||
    bulkDeleteMutation.isPending;

  const getUserActions = (user: UserListItem) => [
    {
      label: 'View Details',
      icon: Eye,
      onClick: () => {
        window.location.href = ROUTES.SUPER_ADMIN.USER_DETAIL(user.id);
      },
    },
    ...(user.isSuspended
      ? [{ label: 'Unsuspend', icon: CheckCircle, onClick: () => activateMutation.mutate(user.id) }]
      : user.isActive
        ? [{ label: 'Suspend', icon: Ban, onClick: () => setSuspendTarget(user) }]
        : []),
    ...(!user.isActive
      ? [{ label: 'Reactivate', icon: Power, onClick: () => activateMutation.mutate(user.id) }]
      : !user.isSuspended
        ? [{ label: 'Deactivate', icon: Power, onClick: () => deactivateMutation.mutate(user.id) }]
        : []),
    {
      label: 'Change Role',
      icon: UserCog,
      onClick: () => {
        setRoleChangeTarget(user);
        setNewRole(user.role);
      },
    },
    {
      label: 'Reset Password',
      icon: Key,
      onClick: () => setResetPwTarget(user),
    },
    { label: '', onClick: () => {}, separator: true },
    {
      label: 'Delete',
      icon: Trash2,
      onClick: () => setDeleteTarget(user),
      destructive: true,
    },
  ];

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

  const th = 'px-4 py-3 text-left font-medium text-[var(--text-secondary)]';
  const userColumns: DataTableColumn<UserListItem>[] = [
    {
      id: 'name',
      header: 'Name',
      sortKey: 'name',
      value: (user) =>
        user.firstName && user.lastName
          ? `${user.firstName} ${user.lastName}`
          : user.firstName || 'N/A',
      exportValue: (user) =>
        [
          user.firstName && user.lastName
            ? `${user.firstName} ${user.lastName}`
            : user.firstName || 'N/A',
          user.role === 'EMPLOYER' ? user.companyProfile?.companyName : null,
        ]
          .filter(Boolean)
          .join(' · '),
      headerClassName: th,
      cellClassName: 'px-4 py-3 font-medium text-[var(--text)]',
      cell: (user) => (
        <div className="flex items-center gap-3">
          <Avatar
            src={userPicture(user)}
            firstName={user.firstName}
            lastName={user.lastName}
            size="sm"
          />
          <div className="min-w-0">
            <Tooltip content="View user details">
              <Link
                href={ROUTES.SUPER_ADMIN.USER_DETAIL(user.id)}
                className="hover:text-primary cursor-pointer transition-colors"
              >
                {user.firstName && user.lastName
                  ? `${user.firstName} ${user.lastName}`
                  : user.firstName || 'N/A'}
              </Link>
            </Tooltip>
            {user.role === 'EMPLOYER' && user.companyProfile?.companyName && (
              <p className="flex items-center gap-1 text-xs font-normal text-[var(--text-muted)]">
                {user.companyProfile.companyName}
                {user.companyProfile.isVerified && (
                  <Tooltip content="Verified company">
                    <span aria-label="Verified company">
                      <BadgeCheck className="h-3.5 w-3.5 text-[var(--primary)]" />
                    </span>
                  </Tooltip>
                )}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      id: 'email',
      header: 'Email',
      sortKey: 'email',
      value: (user) => user.email,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-secondary)]',
      cell: (user) => user.email,
    },
    {
      id: 'role',
      header: 'Role',
      type: 'enum',
      sortKey: 'role',
      value: (user) => ROLE_LABELS[user.role] || user.role,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (user) => (
        <Badge variant={getRoleBadgeVariant(user.role)} size="sm">
          {ROLE_LABELS[user.role] || user.role}
        </Badge>
      ),
    },
    {
      // A company or an individual, hiring for itself or for clients: what the
      // employer said in onboarding, read live (a change in Settings shows)
      id: 'employerType',
      header: 'Employer type',
      // Someone on another company's team owns no company: the team's
      // company's type, marked as theirs (13 Nov 2026)
      value: (user) => {
        if (user.role !== 'EMPLOYER') return null;
        if (user.companyProfile) {
          return employerTypeText(user.companyProfile.accountType, user.companyProfile.hiringType);
        }
        return user.teamCompany
          ? `${employerTypeText(user.teamCompany.accountType, user.teamCompany.hiringType)} (on ${user.teamCompany.companyName}'s team)`
          : null;
      },
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (user) => {
        if (user.role === 'EMPLOYER' && user.companyProfile) {
          return (
            <EmployerTypeTags
              accountType={user.companyProfile.accountType}
              hiringType={user.companyProfile.hiringType}
            />
          );
        }
        if (user.role === 'EMPLOYER' && user.teamCompany) {
          return (
            <div className="space-y-1">
              <EmployerTypeTags
                accountType={user.teamCompany.accountType}
                hiringType={user.teamCompany.hiringType}
              />
              <p className="text-xs text-[var(--text-muted)]">
                On {user.teamCompany.companyName}&apos;s team
              </p>
            </div>
          );
        }
        return <span className="text-[var(--text-muted)]">—</span>;
      },
    },
    {
      id: 'status',
      header: 'Status',
      type: 'enum',
      sortKey: 'status',
      value: (user) => (user.isSuspended ? 'Suspended' : user.isActive ? 'Active' : 'Inactive'),
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (user) =>
        user.isSuspended ? (
          <Badge variant="error" size="sm">
            Suspended
          </Badge>
        ) : user.isActive ? (
          <Badge variant="success" size="sm">
            Active
          </Badge>
        ) : (
          <Badge variant="neutral" size="sm">
            Inactive
          </Badge>
        ),
    },
    {
      id: 'verified',
      header: 'Verified',
      type: 'boolean',
      sortKey: 'verified',
      value: (user) => user.isEmailVerified,
      headerClassName: th,
      cellClassName: 'px-4 py-3',
      cell: (user) =>
        user.isEmailVerified ? (
          <Badge variant="success" size="sm">
            Yes
          </Badge>
        ) : (
          <Badge variant="neutral" size="sm">
            No
          </Badge>
        ),
    },
    {
      id: 'lastLogin',
      header: 'Last Login',
      type: 'date',
      sortKey: 'lastLoginAt',
      value: (user) => user.lastLoginAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (user) => (user.lastLoginAt ? formatDate(user.lastLoginAt) : 'Never'),
    },
    {
      id: 'lastActive',
      header: 'Last Active',
      type: 'date',
      sortKey: 'lastActiveAt',
      defaultHidden: true,
      value: (user) => user.lastActiveAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (user) => (user.lastActiveAt ? formatDate(user.lastActiveAt) : 'Never'),
    },
    {
      id: 'joined',
      header: 'Joined',
      type: 'date',
      sortKey: 'createdAt',
      defaultHidden: true,
      value: (user) => user.createdAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (user) => (user.createdAt ? formatDate(user.createdAt) : '—'),
    },
    {
      id: 'actions',
      header: 'Actions',
      pin: 'end',
      headerClassName: 'px-4 py-3 text-right font-medium text-[var(--text-secondary)]',
      cellClassName: 'px-4 py-3 text-right',
      cell: (user) => (
        <Dropdown
          align="right"
          trigger={
            <Tooltip content="User actions">
              <button
                type="button"
                className="cursor-pointer rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </Tooltip>
          }
          items={getUserActions(user)}
        />
      ),
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.USERS_CANDIDATES_VIEW, PERM.USERS_EMPLOYERS_VIEW]}
    >
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">User Management</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Full control over all platform users — create, edit, suspend, deactivate.
            </p>
          </div>
          {can(PERM.USERS_CREATE) && (
            <Button
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => setShowCreateModal(true)}
              tooltip="Create a new user account"
            >
              Create User
            </Button>
          )}
        </div>

        {/* Filters */}
        <Card>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                type="search"
                placeholder="Search by name or email..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="Role"
                options={roleOptions}
                value={roleFilter}
                onChange={(val) => {
                  setRoleFilter(val);
                  setPage(1);
                }}
              />
            </div>
            <div className="w-full sm:w-48">
              <Select
                label="Status"
                options={statusOptions}
                value={statusFilter}
                onChange={(val) => {
                  setStatusFilter(val);
                  setPage(1);
                }}
              />
            </div>
            <div className="flex items-end">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowFilters(!showFilters)}
                leftIcon={<Filter className="h-4 w-4" />}
                tooltip="Toggle advanced filters"
              >
                Filters
                {(profileCompletenessMin !== undefined ||
                  profileCompletenessMax !== undefined ||
                  lastActiveFilter ||
                  verifiedFilters.length > 0 ||
                  accountTypeFilter ||
                  hiringTypeFilter) && (
                  <Badge variant="info" size="sm" className="ml-2">
                    {
                      [
                        profileCompletenessMin !== undefined ||
                          profileCompletenessMax !== undefined,
                        lastActiveFilter,
                        verifiedFilters.length > 0,
                        accountTypeFilter,
                        hiringTypeFilter,
                      ].filter(Boolean).length
                    }
                  </Badge>
                )}
              </Button>
            </div>
          </div>
        </Card>

        {/* Advanced Filters Panel */}
        {showFilters && (
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-semibold text-[var(--text)]">Advanced Filters</h3>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setProfileCompletenessMin(undefined);
                  setProfileCompletenessMax(undefined);
                  setLastActiveFilter('');
                  setVerifiedFilters([]);
                  setAccountTypeFilter('');
                  setHiringTypeFilter('');
                  setPage(1);
                }}
                tooltip="Reset all advanced filters"
              >
                Clear All
              </Button>
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {/* Profile Completeness */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--text)]">
                  Profile Completeness (%)
                </label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    placeholder="Min"
                    value={profileCompletenessMin ?? ''}
                    onChange={(e) => {
                      setProfileCompletenessMin(
                        e.target.value ? Number(e.target.value) : undefined,
                      );
                      setPage(1);
                    }}
                    min={0}
                    max={100}
                  />
                  <Input
                    type="number"
                    placeholder="Max"
                    value={profileCompletenessMax ?? ''}
                    onChange={(e) => {
                      setProfileCompletenessMax(
                        e.target.value ? Number(e.target.value) : undefined,
                      );
                      setPage(1);
                    }}
                    min={0}
                    max={100}
                  />
                </div>
              </div>

              {/* Last Active */}
              <Select
                label="Last Active"
                value={lastActiveFilter}
                onChange={(val) => {
                  setLastActiveFilter(val as typeof lastActiveFilter);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Any' },
                  { value: 'week', label: 'Last 7 days' },
                  { value: 'month', label: 'Last 30 days' },
                  { value: 'quarter', label: 'Last 90 days' },
                  { value: 'inactive', label: 'Inactive (>90 days)' },
                ]}
              />

              {/* Verification Status */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--text)]">
                  Verified
                </label>
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={verifiedFilters.includes('email')}
                      onChange={(e) => {
                        const newFilters = e.target.checked
                          ? [...verifiedFilters, 'email' as const]
                          : verifiedFilters.filter((v) => v !== 'email');
                        setVerifiedFilters(newFilters);
                        setPage(1);
                      }}
                      className="h-4 w-4 rounded border-[var(--border)]"
                    />
                    Email
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={verifiedFilters.includes('mobile')}
                      onChange={(e) => {
                        const newFilters = e.target.checked
                          ? [...verifiedFilters, 'mobile' as const]
                          : verifiedFilters.filter((v) => v !== 'mobile');
                        setVerifiedFilters(newFilters);
                        setPage(1);
                      }}
                      className="h-4 w-4 rounded border-[var(--border)]"
                    />
                    Mobile
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={verifiedFilters.includes('whatsapp')}
                      onChange={(e) => {
                        const newFilters = e.target.checked
                          ? [...verifiedFilters, 'whatsapp' as const]
                          : verifiedFilters.filter((v) => v !== 'whatsapp');
                        setVerifiedFilters(newFilters);
                        setPage(1);
                      }}
                      className="h-4 w-4 rounded border-[var(--border)]"
                    />
                    WhatsApp
                  </label>
                </div>
              </div>

              {/* Employers: what they said in onboarding (or later in
                  Settings). Either one lists employers only. */}
              <Select
                label="Account type"
                value={accountTypeFilter}
                onChange={(val) => {
                  setAccountTypeFilter(val as typeof accountTypeFilter);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Any' },
                  { value: 'COMPANY', label: ACCOUNT_TYPE_STAFF_LABELS.COMPANY },
                  { value: 'INDIVIDUAL', label: ACCOUNT_TYPE_STAFF_LABELS.INDIVIDUAL },
                ]}
              />
              <Select
                label="Hiring for"
                value={hiringTypeFilter}
                onChange={(val) => {
                  setHiringTypeFilter(val as typeof hiringTypeFilter);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'Any' },
                  { value: 'DIRECT', label: HIRING_TYPE_STAFF_LABELS.DIRECT },
                  { value: 'CONSULTANCY', label: HIRING_TYPE_STAFF_LABELS.CONSULTANCY },
                ]}
              />
            </div>
          </Card>
        )}

        {/* Bulk Actions Bar */}
        {selectedUserIds.size > 0 && (
          <Card className="border-primary bg-primary/5 sticky top-18 z-10">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="font-medium text-[var(--text)]">
                  {selectedUserIds.size} user{selectedUserIds.size !== 1 ? 's' : ''} selected
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedUserIds(new Set())}
                  leftIcon={<X className="h-4 w-4" />}
                  tooltip="Deselect all users"
                >
                  Clear
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkExportMutation.mutate({ format: 'csv' })}
                  disabled={bulkExportMutation.isPending}
                  isLoading={
                    bulkExportMutation.isPending && bulkExportMutation.variables?.format === 'csv'
                  }
                  leftIcon={<Download className="h-4 w-4" />}
                  tooltip="Download the selected users as a CSV file"
                >
                  Export CSV
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => bulkExportMutation.mutate({ format: 'xlsx' })}
                  disabled={bulkExportMutation.isPending}
                  isLoading={
                    bulkExportMutation.isPending && bulkExportMutation.variables?.format === 'xlsx'
                  }
                  leftIcon={<Download className="h-4 w-4" />}
                  tooltip="Download the selected users as an Excel file"
                >
                  Export XLSX
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowBulkNotifyModal(true)}
                  leftIcon={<Bell className="h-4 w-4" />}
                  tooltip="Send notification to selected users"
                >
                  Notify
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowBulkSuspendModal(true)}
                  leftIcon={<Ban className="h-4 w-4" />}
                  tooltip="Suspend selected users"
                >
                  Suspend
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => bulkActivateMutation.mutate()}
                  disabled={bulkActivateMutation.isPending}
                  leftIcon={<CheckCircle className="h-4 w-4" />}
                  tooltip="Lift the suspension or deactivation of the selected users"
                >
                  Activate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkConfirm('deactivate')}
                  leftIcon={<Power className="h-4 w-4" />}
                  tooltip="Deactivate the selected users: each is signed out and told"
                >
                  Deactivate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkConfirm('signOut')}
                  leftIcon={<LogOut className="h-4 w-4" />}
                  tooltip="Sign the selected users out of every device"
                >
                  Sign out
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkConfirm('resetLinks')}
                  leftIcon={<Key className="h-4 w-4" />}
                  tooltip="Email the selected candidates and employers a one-hour password reset link"
                >
                  Reset links
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setBulkConfirm('delete')}
                  leftIcon={<Trash2 className="h-4 w-4" />}
                  tooltip="Permanently delete the selected users"
                >
                  Delete
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Users Table */}
        <Card padding="sm">
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={48} />
              ))}
            </div>
          ) : users.length > 0 ? (
            <div>
              <DataTable
                id="sa-users"
                mode="server"
                data={users}
                columns={[
                  {
                    id: 'select',
                    header: (
                      <input
                        type="checkbox"
                        aria-label="Select every user on this page"
                        checked={users.length > 0 && selectedUserIds.size === users.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedUserIds(new Set(users.map((u) => u.id)));
                          } else {
                            setSelectedUserIds(new Set());
                          }
                        }}
                        className="h-4 w-4 rounded border-[var(--border)]"
                      />
                    ),
                    label: 'Select',
                    pin: 'start',
                    headerClassName: 'w-12 px-4 py-3',
                    cellClassName: 'px-4 py-3',
                    cell: (user) => (
                      <input
                        type="checkbox"
                        aria-label={`Select ${user.email}`}
                        checked={selectedUserIds.has(user.id)}
                        onChange={(e) => {
                          const newSelected = new Set(selectedUserIds);
                          if (e.target.checked) {
                            newSelected.add(user.id);
                          } else {
                            newSelected.delete(user.id);
                          }
                          setSelectedUserIds(newSelected);
                        }}
                        className="h-4 w-4 rounded border-[var(--border)]"
                      />
                    ),
                  },
                  ...userColumns,
                ]}
                rowKey={(user) => user.id}
                exportCsv="users"
                serverSort={{
                  value: sort,
                  onChange: (next) => {
                    setSort(next);
                    setPage(1);
                  },
                }}
                headRowClassName="border-b border-[var(--border)]"
                bodyClassName="divide-y divide-[var(--border)]"
                rowClassName="transition-colors hover:bg-[var(--bg-secondary)]"
              />
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title="No users found"
              description="Try adjusting your search or filters."
            />
          )}
        </Card>

        {/* Pagination */}
        {pagination && pagination.totalPages > 0 && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}

        {/* Account creation lives in a shared component so this page and
            /super-admin/admins offer identical validation, the sitewide
            PhoneInput and the same password UX as self-registration. */}
        <CreateUserModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onCreated={invalidateUsers}
          mode="user"
          roleOptions={createRoleOptions}
        />

        {/* Suspend Modal */}
        <Modal
          isOpen={!!suspendTarget}
          onClose={() => {
            setSuspendTarget(null);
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
                  setSuspendTarget(null);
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
                  if (!suspendTarget || !suspendReason.trim()) return;
                  suspendMutation.mutate({
                    id: suspendTarget.id,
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
              <AlertCircle className="h-5 w-5 shrink-0 text-[var(--warning)]" />
              <p className="text-sm text-[var(--text-secondary)]">
                You are about to suspend{' '}
                <span className="font-medium text-[var(--text)]">{suspendTarget?.email}</span>. They
                will not be able to access the platform.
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
          isOpen={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          title="Delete User"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                tooltip="Cancel deletion"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
                }}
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
              Are you sure you want to permanently delete{' '}
              <span className="font-medium text-[var(--text)]">{deleteTarget?.email}</span>? This
              action cannot be undone.
            </p>
          </div>
        </Modal>

        {/* Change Role Modal */}
        <Modal
          isOpen={!!roleChangeTarget}
          onClose={() => {
            setRoleChangeTarget(null);
            setNewRole('');
          }}
          title="Change User Role"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setRoleChangeTarget(null);
                  setNewRole('');
                }}
                tooltip="Cancel role change"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!roleChangeTarget || !newRole) return;
                  roleChangeMutation.mutate({ id: roleChangeTarget.id, role: newRole as Role });
                }}
                isLoading={roleChangeMutation.isPending}
                disabled={!newRole || newRole === roleChangeTarget?.role}
                tooltip="Confirm role update"
              >
                Update Role
              </Button>
            </div>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Change the role for{' '}
              <span className="font-medium text-[var(--text)]">{roleChangeTarget?.email}</span>.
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
          isOpen={!!resetPwTarget}
          onClose={closeResetPwModal}
          title="Reset Password"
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
                  tooltip="Send verification code to user email"
                >
                  Send Verification Code
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (!resetPwTarget || !newPassword || resetOtp.length !== otpConfig.LENGTH)
                      return;
                    resetPasswordMutation.mutate({
                      id: resetPwTarget.id,
                      newPassword,
                      otp: resetOtp,
                    });
                  }}
                  isLoading={resetPasswordMutation.isPending}
                  disabled={
                    newPassword.length < passwordRules.MIN_LENGTH ||
                    resetOtp.length !== otpConfig.LENGTH
                  }
                  tooltip="Confirm password reset"
                >
                  Reset Password
                </Button>
              )}
            </div>
          }
        >
          {resetStep === 'send' ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-[var(--warning)]" />
                <p className="text-sm text-[var(--text-secondary)]">
                  A 6-digit verification code will be sent to{' '}
                  <strong>{resetPwTarget?.email}</strong> to confirm the password reset. This will
                  revoke all their active sessions.
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border)] px-4 py-3">
                <p className="text-sm font-medium text-[var(--text)]">
                  Or let them choose it themselves
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Email them a link, valid for one hour, to set a new password. Nobody at Hire Adda
                  sees it, and it signs them out everywhere once used.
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
          ) : (
            <div className="space-y-5">
              <div className="rounded-lg bg-[var(--bg-secondary)] px-4 py-3">
                <p className="text-sm text-[var(--text-secondary)]">
                  Enter the 6-digit code sent to{' '}
                  <span className="font-medium text-[var(--text)]">{resetPwTarget?.email}</span> and
                  the new password.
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
                    <Tooltip content="Resend verification code">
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

              <Input
                label="New Password"
                type="password"
                placeholder="Min 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
          )}
        </Modal>

        {/* Bulk Notify Modal */}
        <Modal
          isOpen={showBulkNotifyModal}
          onClose={() => {
            setShowBulkNotifyModal(false);
            setBulkNotificationTitle('');
            setBulkNotificationMessage('');
            setBulkNotificationType('INFO');
          }}
          title={`Send Notification to ${selectedUserIds.size} User${selectedUserIds.size !== 1 ? 's' : ''}`}
        >
          <div className="space-y-4">
            <Input
              label="Title"
              value={bulkNotificationTitle}
              onChange={(e) => setBulkNotificationTitle(e.target.value)}
              placeholder="Notification title"
              required
            />
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Message <span className="text-error">*</span>
              </label>
              <textarea
                value={bulkNotificationMessage}
                onChange={(e) => setBulkNotificationMessage(e.target.value)}
                className="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[var(--text)] focus:ring-2 focus:outline-none"
                rows={4}
                placeholder="Enter your message..."
                required
              />
            </div>
            <Select
              label="Type"
              value={bulkNotificationType}
              onChange={(val) => setBulkNotificationType(val as typeof bulkNotificationType)}
              options={[
                { value: 'INFO', label: 'Info' },
                { value: 'SUCCESS', label: 'Success' },
                { value: 'WARNING', label: 'Warning' },
                { value: 'ERROR', label: 'Error' },
              ]}
            />
            <div className="flex justify-end gap-2 pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setShowBulkNotifyModal(false);
                  setBulkNotificationTitle('');
                  setBulkNotificationMessage('');
                  setBulkNotificationType('INFO');
                }}
                tooltip="Cancel sending notification"
              >
                Cancel
              </Button>
              <Button
                onClick={() => bulkNotifyMutation.mutate()}
                disabled={
                  !bulkNotificationTitle || !bulkNotificationMessage || bulkNotifyMutation.isPending
                }
                tooltip="Send notification to selected users"
              >
                {bulkNotifyMutation.isPending ? 'Sending...' : 'Send Notification'}
              </Button>
            </div>
          </div>
        </Modal>

        {/* Bulk Suspend Modal */}
        <Modal
          isOpen={showBulkSuspendModal}
          onClose={() => {
            setShowBulkSuspendModal(false);
            setBulkSuspendReason('');
          }}
          title={`Suspend ${selectedUserIds.size} User${selectedUserIds.size !== 1 ? 's' : ''}`}
        >
          <div className="space-y-4">
            <div className="rounded-lg bg-[var(--bg-secondary)] p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="text-warning mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-medium text-[var(--text)]">Warning</p>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                    This will suspend all selected users. They will not be able to log in until
                    reactivated.
                  </p>
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Reason (optional)
              </label>
              <textarea
                value={bulkSuspendReason}
                onChange={(e) => setBulkSuspendReason(e.target.value)}
                className="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[var(--text)] focus:ring-2 focus:outline-none"
                rows={3}
                placeholder="Optional suspension reason..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setShowBulkSuspendModal(false);
                  setBulkSuspendReason('');
                }}
                tooltip="Cancel bulk suspension"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => bulkSuspendMutation.mutate()}
                disabled={bulkSuspendMutation.isPending}
                tooltip="Confirm suspending selected users"
              >
                {bulkSuspendMutation.isPending ? 'Suspending...' : 'Suspend Users'}
              </Button>
            </div>
          </div>
        </Modal>

        {/* Bulk deactivate, sign out, reset links and delete: they ask first */}
        <Modal
          isOpen={bulkConfirm !== null}
          onClose={() => {
            if (!bulkDeleteMutation.isPending) closeBulkConfirm();
          }}
          title={
            bulkDeleteResult
              ? 'Some users were not deleted'
              : bulkConfirm === 'deactivate'
                ? `Deactivate ${selectedUserIds.size} user${selectedUserIds.size !== 1 ? 's' : ''}`
                : bulkConfirm === 'signOut'
                  ? `Sign out ${selectedUserIds.size} user${selectedUserIds.size !== 1 ? 's' : ''}`
                  : bulkConfirm === 'resetLinks'
                    ? 'Send password reset links'
                    : `Delete ${selectedUserIds.size} user${selectedUserIds.size !== 1 ? 's' : ''}`
          }
        >
          {bulkDeleteResult ? (
            <div className="space-y-4">
              <p className="text-sm text-[var(--text-secondary)]">
                {bulkDeleteResult.deleted} deleted. These weren&apos;t, so nothing of theirs
                changed:
              </p>
              <ul className="max-h-64 space-y-2 overflow-y-auto" data-lenis-prevent>
                {bulkDeleteResult.refused.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-lg border border-[var(--border)] p-2.5 text-sm break-words"
                  >
                    <span className="font-medium text-[var(--text)]">{r.email}</span>
                    <span className="block text-[var(--text-secondary)]">{r.reason}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end pt-2">
                <Button onClick={closeBulkConfirm}>Close</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg bg-[var(--bg-secondary)] p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="text-warning mt-0.5 h-5 w-5 shrink-0" />
                  <p className="text-sm text-[var(--text-secondary)]">
                    {bulkConfirm === 'deactivate'
                      ? 'Each one is deactivated, signed out of every device and told. They can’t sign in until activated again. Your own account is skipped.'
                      : bulkConfirm === 'signOut'
                        ? 'Every session of each one ends, on every device. They can sign in again straight away. Your own account is skipped.'
                        : bulkConfirm === 'resetLinks'
                          ? 'Each active candidate and employer gets an email with a one-hour link to set a new password. Admin accounts, and suspended or deactivated ones, are skipped.'
                          : 'This can’t be undone. Each account gets the same checks and clean-up as deleting one: its sessions end and its verification files are deleted. An employer who still owns a team is refused (move the company to a member first), and is listed afterwards with the reason.'}
                  </p>
                </div>
              </div>
              {bulkConfirm === 'delete' && (
                <Input
                  label="Type DELETE to confirm"
                  value={bulkDeleteTyped}
                  onChange={(e) => setBulkDeleteTyped(e.target.value)}
                  autoComplete="off"
                  disabled={bulkDeleteMutation.isPending}
                />
              )}
              {bulkDeleteProgress && (
                <p className="text-sm text-[var(--text-secondary)]" aria-live="polite">
                  Deleting… {bulkDeleteProgress.done} of {bulkDeleteProgress.total}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={closeBulkConfirm}
                  disabled={bulkDeleteMutation.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant={
                    bulkConfirm === 'resetLinks' || bulkConfirm === 'signOut'
                      ? 'primary'
                      : 'destructive'
                  }
                  isLoading={bulkConfirmPending}
                  disabled={bulkConfirm === 'delete' && bulkDeleteTyped.trim() !== 'DELETE'}
                  onClick={() => {
                    if (bulkConfirm === 'deactivate') bulkDeactivateMutation.mutate();
                    else if (bulkConfirm === 'signOut') bulkSignOutMutation.mutate();
                    else if (bulkConfirm === 'resetLinks') bulkResetLinksMutation.mutate();
                    else if (bulkConfirm === 'delete') bulkDeleteMutation.mutate();
                  }}
                >
                  {bulkConfirm === 'deactivate'
                    ? 'Deactivate'
                    : bulkConfirm === 'signOut'
                      ? 'Sign out'
                      : bulkConfirm === 'resetLinks'
                        ? 'Send links'
                        : 'Delete permanently'}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </DashboardLayout>
  );
}
