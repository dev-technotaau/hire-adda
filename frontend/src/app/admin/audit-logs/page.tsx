'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Shield, Search, CalendarDays, ChevronDown, ChevronUp } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import DatePicker from '@/components/ui/DatePicker';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { adminService } from '@/services/admin.service';
import { DataTable, sortParams, type DataTableColumn } from '@/components/ui/data-table';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import {
  useUrlDate,
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlSearch,
  useUrlServerSort,
} from '@/hooks/use-url-state';
import { formatDate } from '@/lib/utils';
import type { AuditLog, AuditLogFilters } from '@/types/admin';

const actionOptions = [
  { value: '', label: 'All Actions' },
  { value: 'CREATE_USER', label: 'Create User' },
  { value: 'DELETE_USER', label: 'Delete User' },
  { value: 'SUSPEND_USER', label: 'Suspend User' },
  { value: 'ACTIVATE_USER', label: 'Activate User' },
  { value: 'DEACTIVATE_USER', label: 'Deactivate User' },
  { value: 'UPDATE_USER_ROLE', label: 'Update User Role' },
  { value: 'UPDATE_USER_PROFILE', label: 'Update User Profile' },
  { value: 'ADMIN_RESET_PASSWORD', label: 'Admin Reset Password' },
  { value: 'ADMIN_ROLE_CREATE', label: 'Admin Role Created' },
  { value: 'ADMIN_ROLE_UPDATE', label: 'Admin Role Changed' },
  { value: 'SEND_PASSWORD_RESET_LINK', label: 'Password Reset Link Sent' },
  { value: 'PASSWORD_CHANGE', label: 'Password Change' },
  { value: 'UPLOAD_USER_AVATAR', label: 'Upload Avatar' },
  { value: 'REMOVE_USER_AVATAR', label: 'Remove Avatar' },
  { value: 'REVOKE_USER_SESSIONS', label: 'Revoke Sessions' },
  { value: 'PROFILE_UPDATE', label: 'Profile Update' },
  { value: 'RESUME_UPLOAD', label: 'Resume Upload' },
  { value: 'JOB_CREATE', label: 'Job Create' },
  { value: 'JOB_UPDATE', label: 'Job Update' },
  { value: 'JOB_CLOSE', label: 'Job Close' },
  { value: 'DELETE_JOB', label: 'Delete Job' },
  { value: 'MODERATE_JOB', label: 'Moderate Job' },
  { value: 'FLAG_JOB', label: 'Flag Job' },
  { value: 'APPLICATION_SHORTLIST', label: 'Application Shortlist' },
  { value: 'APPLICATION_SELECT', label: 'Application Select' },
  { value: 'VERIFICATION_APPROVE', label: 'Verification Approve' },
  { value: 'VERIFICATION_REJECT', label: 'Verification Reject' },
  { value: 'VERIFICATION_REQUEST_CHANGES', label: 'Verification Request Changes' },
  { value: 'VERIFICATION_ESCALATE', label: 'Verification Escalate' },
  { value: 'VERIFICATION_LEVEL_APPROVE', label: 'Verification Level Approve' },
  { value: 'VERIFICATION_REVOKE', label: 'Verification Revoke' },
  { value: 'VERIFICATION_SLA_SET', label: 'Verification Deadline Set' },
  { value: 'VERIFICATION_CHAIN_SET', label: 'Verification Approval Chain Set' },
  { value: 'VERIFICATION_CHAIN_CLEAR', label: 'Verification Approval Chain Removed' },
  { value: 'VERIFICATION_DOCUMENT_VIEW', label: 'Verification Document Opened' },
  { value: 'TICKET_ASSIGN', label: 'Ticket Assign' },
  { value: 'TICKET_STATUS_CHANGE', label: 'Ticket Status Change' },
  { value: 'TICKET_TRIAGE', label: 'Ticket Triage (priority, topic, tags, subject)' },
  { value: 'TICKET_MERGE', label: 'Ticket Merge' },
  { value: 'TICKET_SPAM', label: 'Ticket Marked Spam / Restored' },
  { value: 'TICKET_CONVERT_ENQUIRY', label: 'Ticket Turned Into Hiring Enquiry' },
  { value: 'TICKET_BULK_UPDATE', label: 'Ticket Bulk Update' },
  { value: 'TICKET_CREATE_FOR_REQUESTER', label: 'Ticket Opened For Someone' },
  { value: 'SUPPORT_MACRO_CREATE', label: 'Canned Reply Create' },
  { value: 'SUPPORT_MACRO_UPDATE', label: 'Canned Reply Update' },
  { value: 'SUPPORT_MACRO_DELETE', label: 'Canned Reply Delete' },
  { value: 'SUPPORT_RULE_CREATE', label: 'Auto-reply Rule Create' },
  { value: 'SUPPORT_RULE_UPDATE', label: 'Auto-reply Rule Update' },
  { value: 'SUPPORT_RULE_DELETE', label: 'Auto-reply Rule Delete' },
  { value: 'SUPPORT_SETTINGS_UPDATE', label: 'Help Desk Settings Update' },
  { value: 'CONTACT_MESSAGE_DELETE', label: 'Contact Message Delete' },
  { value: 'HIRING_ENQUIRY_STATUS', label: 'Hiring Enquiry Status Change' },
  { value: 'HIRING_ENQUIRY_ASSIGN', label: 'Hiring Enquiry Assign' },
  { value: 'HIRING_ENQUIRY_FOLLOW_UP', label: 'Hiring Enquiry Follow-up Set' },
  { value: 'HIRING_ENQUIRY_NOTE', label: 'Hiring Enquiry Note / Call Logged' },
  { value: 'HIRING_ENQUIRY_EMAIL', label: 'Hiring Enquiry Email Sent' },
  { value: 'HIRING_ENQUIRY_UPDATE', label: 'Hiring Enquiry Details Update' },
  { value: 'HIRING_ENQUIRY_LINK', label: 'Hiring Enquiry Linked To Account' },
  { value: 'UPDATE_COMPANY_PROFILE', label: 'Update Company Profile' },
  { value: 'JOB_HR_CONTACT_REVEALED', label: 'HR Number Revealed' },
  { value: 'COMPANY_CLAIM_DECISION', label: 'Company Claim Decision' },
  { value: 'COMPANY_CLAIM_NOTE', label: 'Company Claim Note' },
  { value: 'COMPANY_CLAIM_LINK_RESENT', label: 'Company Claim Link Resent' },
  { value: 'COMPANY_CLAIM_COMPLETED', label: 'Company Claim Completed' },
  { value: 'COMPANY_CLAIM_ACCOUNT_TAKEN_OVER', label: 'Company Claim: Account Taken Over' },
  { value: 'COMPANY_REGISTRATION_MATCH_DECISION', label: 'Unclaimed Page Merge / Dismiss' },
  { value: 'COMPANY_INTEGRITY_CASE_CREATE', label: 'Integrity Case Opened' },
  { value: 'COMPANY_INTEGRITY_CASE_DECISION', label: 'Integrity Case Decision' },
  { value: 'COMPANY_INTEGRITY_NOTE', label: 'Integrity Case Note' },
  { value: 'COMPANY_INTEGRITY_SEVERITY', label: 'Integrity Case Severity' },
  { value: 'COMPANY_INTEGRITY_HOLD', label: 'Company Held For Review' },
  { value: 'COMPANY_INTEGRITY_HOLD_CLEARED', label: 'Company Review Hold Cleared' },
  { value: 'COMPANY_INTEGRITY_RESTRICT', label: 'Company Restricted' },
  { value: 'COMPANY_INTEGRITY_LIFT', label: 'Company Restriction Lifted' },
  { value: 'COMPANY_INTEGRITY_SUSPEND_OWNER', label: 'Company Owner Suspended' },
  { value: 'COMPANY_INTEGRITY_MERGE', label: 'Integrity Merge' },
  { value: 'COMPANY_INTEGRITY_SETTINGS_UPDATE', label: 'Integrity Settings Update' },
  { value: 'COMPANY_INTEGRITY_SWEEP_RUN', label: 'Integrity Sweep Run' },
  { value: 'COMPANY_IDENTITY_BLOCK_ADD', label: 'Identity Blocklist Add' },
  { value: 'COMPANY_IDENTITY_BLOCK_REMOVE', label: 'Identity Blocklist Remove' },
  { value: 'COMPANY_IDENTITY_ALERT_RESPONSE', label: 'Verified Owner Answered an Alert' },
  { value: 'COMPANY_REPORT_SUBMITTED', label: 'Company Reported' },
  { value: 'COMPANY_JOIN_REQUEST_APPROVED', label: 'Join Request Approved' },
  { value: 'COMPANY_JOIN_REQUEST_DECLINED', label: 'Join Request Declined' },
  { value: 'TEAM_INVITE_SENT', label: 'Team Invitation Sent' },
  { value: 'TEAM_INVITE_RESENT', label: 'Team Invitation Resent' },
  { value: 'TEAM_INVITE_UPDATED', label: 'Team Invitation Changed' },
  { value: 'TEAM_INVITE_REVOKED', label: 'Team Invitation Withdrawn' },
  { value: 'TEAM_INVITE_ACCEPTED', label: 'Team Invitation Accepted' },
  { value: 'TEAM_INVITE_DECLINED', label: 'Team Invitation Declined' },
  { value: 'TEAM_REQUESTER_BLOCKED', label: 'Join Requester Blocked' },
  { value: 'TEAM_REQUESTER_UNBLOCKED', label: 'Join Requester Unblocked' },
  { value: 'TEAM_ROLE_CHANGED', label: 'Team Member Access Changed' },
  { value: 'TEAM_MEMBER_SUSPENDED', label: 'Team Member Suspended' },
  { value: 'TEAM_MEMBER_REACTIVATED', label: 'Team Member Reactivated' },
  { value: 'TEAM_MEMBER_REMOVED', label: 'Team Member Removed' },
  { value: 'TEAM_MEMBER_LEFT', label: 'Team Member Left' },
  { value: 'TEAM_OWNERSHIP_TRANSFERRED', label: 'Company Handed Over' },
  { value: 'SUPER_ADMIN_TEAM_ROLE_CHANGED', label: 'Support: Member Access Changed' },
  { value: 'SUPER_ADMIN_TEAM_INVITE_UPDATED', label: 'Support: Invitation Changed' },
  { value: 'SUPER_ADMIN_TEAM_INVITE_REVOKED', label: 'Support: Invitation Withdrawn' },
  { value: 'SUPER_ADMIN_TEAM_MEMBER_SUSPENDED', label: 'Support: Member Suspended' },
  { value: 'SUPER_ADMIN_TEAM_MEMBER_REACTIVATED', label: 'Support: Member Reactivated' },
  { value: 'SUPER_ADMIN_TEAM_FORCE_REVOKE', label: 'Support: Member Removed' },
  { value: 'SUPER_ADMIN_TEAM_OWNERSHIP_TRANSFERRED', label: 'Support: Company Owner Changed' },
  { value: 'SUPER_ADMIN_TEAM_REQUESTER_UNBLOCKED', label: 'Support: Join Requester Unblocked' },
  { value: 'SUPER_ADMIN_TEAM_PLATFORM_BLOCK_LIFTED', label: 'Support: Team Block Lifted' },
  { value: 'TEAM_MEMBER_FORCE_REVOKE', label: 'Team Member Force-Removed (older entries)' },
  { value: 'ASSISTED_HIRING_CREATED', label: 'Assisted Hiring: Opened by Hand' },
  { value: 'ASSISTED_HIRING_CLAIMED', label: 'Assisted Hiring: Taken' },
  { value: 'ASSISTED_HIRING_ASSIGNED', label: 'Assisted Hiring: Assigned' },
  { value: 'ASSISTED_HIRING_UNASSIGNED', label: 'Assisted Hiring: Unassigned' },
  { value: 'ASSISTED_HIRING_BRIEF_UPDATED', label: 'Assisted Hiring: Brief Edited' },
  { value: 'ASSISTED_HIRING_CALL_SCHEDULED', label: 'Assisted Hiring: Call Booked' },
  { value: 'ASSISTED_HIRING_CALL_RESCHEDULED', label: 'Assisted Hiring: Call Moved' },
  { value: 'ASSISTED_HIRING_CALL_HELD', label: 'Assisted Hiring: Call Held' },
  { value: 'ASSISTED_HIRING_CALL_NO_SHOW', label: 'Assisted Hiring: Call Missed' },
  { value: 'ASSISTED_HIRING_SOURCING_STARTED', label: 'Assisted Hiring: Sourcing Started' },
  { value: 'ASSISTED_HIRING_PROFILE_ADDED', label: 'Assisted Hiring: Profile Shortlisted' },
  { value: 'ASSISTED_HIRING_PROFILE_UPDATED', label: 'Assisted Hiring: Profile Edited' },
  { value: 'ASSISTED_HIRING_PROFILES_REORDERED', label: 'Assisted Hiring: Shortlist Reordered' },
  { value: 'ASSISTED_HIRING_CV_UPLOADED', label: 'Assisted Hiring: CV Uploaded' },
  { value: 'ASSISTED_HIRING_PROFILE_REMOVED', label: 'Assisted Hiring: Profile Removed' },
  { value: 'ASSISTED_HIRING_DELIVERED', label: 'Assisted Hiring: Profiles Delivered' },
  { value: 'ASSISTED_HIRING_COMPLETED', label: 'Assisted Hiring: Completed' },
  { value: 'ASSISTED_HIRING_CANCELLED', label: 'Assisted Hiring: Cancelled' },
  { value: 'ASSISTED_HIRING_EXTENDED', label: 'Assisted Hiring: Validity Extended' },
  { value: 'ASSISTED_HIRING_NOTE', label: 'Assisted Hiring: Internal Note' },
  { value: 'ASSISTED_HIRING_MESSAGE', label: 'Assisted Hiring: Message to Company' },
  { value: 'ASSISTED_HIRING_JOB_LINKED', label: 'Assisted Hiring: Job Linked' },
  { value: 'ASSISTED_HIRING_JOB_UNLINKED', label: 'Assisted Hiring: Job Unlinked' },
  { value: 'ASSISTED_HIRING_SETTINGS_UPDATED', label: 'Assisted Hiring: Settings Changed' },
  // Vendor Connect: an employer said whether it hired through a vendor (4 Nov 2026)
  { value: 'VENDOR_HIRE_OUTCOME', label: 'Vendor: Hire Recorded / Answered' },
  { value: 'VENDOR_HIRE_VOID', label: 'Vendor: Recorded Hire Removed' },
  { value: 'VENDOR_HIRE_RESTORE', label: 'Vendor: Recorded Hire Restored' },
  // Connect your ATS: a reviewer decided a connection request, or Hire Adda
  // disconnected an employer's connection (4 Nov 2026)
  { value: 'ATS_CONNECT_REQUEST_APPROVE', label: 'ATS Connection: Request Approved' },
  { value: 'ATS_CONNECT_REQUEST_DECLINE', label: 'ATS Connection: Request Declined' },
  { value: 'ATS_CONNECTION_DISCONNECT', label: 'ATS Connection: Disconnected by Hire Adda' },
];

const entityOptions = [
  { value: '', label: 'All Entity Types' },
  { value: 'User', label: 'User' },
  { value: 'AdminRole', label: 'Admin Role' },
  { value: 'CandidateProfile', label: 'Candidate Profile' },
  { value: 'CompanyProfile', label: 'Company Profile' },
  { value: 'JobPost', label: 'Job Post' },
  { value: 'JobApplication', label: 'Job Application' },
  { value: 'Verification', label: 'Verification' },
  { value: 'SupportTicket', label: 'Support Ticket' },
  { value: 'TicketMacro', label: 'Canned Reply' },
  { value: 'TicketAutomationRule', label: 'Auto-reply Rule' },
  { value: 'HiringEnquiry', label: 'Hiring Enquiry' },
  { value: 'ContactMessage', label: 'Contact Message' },
  { value: 'SystemConfig', label: 'Settings' },
  { value: 'CompanyClaim', label: 'Company Claim' },
  { value: 'CompanyRegistrationMatch', label: 'Unclaimed Page Match' },
  { value: 'CompanyIdentityCase', label: 'Integrity Case' },
  { value: 'CompanyIdentityBlock', label: 'Identity Blocklist Entry' },
  { value: 'CompanyJoinRequest', label: 'Join Request' },
  { value: 'EmployerTeamMember', label: 'Team Seat' },
  { value: 'AssistedHiringRequest', label: 'Assisted Hiring Request' },
  { value: 'VendorLead', label: 'Vendor Request' },
  { value: 'AtsConnectRequest', label: 'ATS Connection Request' },
  { value: 'JobSourceBoard', label: 'External Jobs Board' },
  { value: 'JobSource', label: 'External Jobs Source' },
];
const ACTION_VALUES = actionOptions.map((o) => o.value);
const ENTITY_VALUES = entityOptions.map((o) => o.value);

export default function AuditLogsPage() {
  // The log's filters, sort and page are kept in the address, so a reload or
  // coming back finds it as it was left
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.AUDIT_LOGS_PER_PAGE);
  const [action, setAction] = useUrlParam('action', '', ACTION_VALUES);
  const [entity, setEntity] = useUrlParam('entity', '', ENTITY_VALUES);
  const [performedBy, setPerformedBy] = useUrlSearch('by');
  const [startDate, setStartDate] = useUrlDate('from');
  const [endDate, setEndDate] = useUrlDate('to');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [detailsModal, setDetailsModal] = useState<AuditLog | null>(null);
  const [sort, setSort] = useUrlServerSort();

  const filters: AuditLogFilters = {
    page,
    limit: pageSize,
    ...(action && { action }),
    ...(entity && { entity }),
    ...(performedBy && { performedBy }),
    ...(startDate && { startDate }),
    ...(endDate && { endDate }),
    ...sortParams(sort),
  };

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.ADMIN.AUDIT_LOGS(filters as unknown as Record<string, unknown>),
    queryFn: () => adminService.getAuditLogs(filters),
  });

  const logs = data?.data?.items || [];
  const pagination = data?.data;

  const toggleRow = (id: string) => {
    setExpandedRow(expandedRow === id ? null : id);
  };

  const th = 'px-4 py-3 text-left font-medium text-[var(--text-secondary)]';
  const columns: DataTableColumn<AuditLog>[] = [
    {
      id: 'timestamp',
      header: 'Timestamp',
      type: 'date',
      sortKey: 'createdAt',
      value: (log) => log.createdAt,
      headerClassName: th,
      cellClassName: 'px-4 py-3 whitespace-nowrap text-[var(--text-muted)]',
      cell: (log) => formatDate(log.createdAt, 'MMM dd, yyyy HH:mm'),
    },
    {
      id: 'action',
      header: 'Action',
      type: 'enum',
      sortKey: 'action',
      value: (log) => log.action,
      headerClassName: th,
      cellClassName: 'px-4 py-3 font-medium text-[var(--text)]',
      cell: (log) => log.action,
    },
    {
      id: 'entity',
      header: 'Entity Type',
      type: 'enum',
      sortKey: 'entity',
      value: (log) => log.entity,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-secondary)]',
      cell: (log) => log.entity,
    },
    {
      id: 'entityId',
      header: 'Entity ID',
      sortKey: 'entityId',
      value: (log) => log.entityId,
      headerClassName: th,
      cellClassName: 'px-4 py-3 font-mono text-xs text-[var(--text-muted)]',
      cell: (log) =>
        log.entityId ? (
          <Tooltip content={log.entityId}>
            <span>
              {log.entityId.length > 12 ? `${log.entityId.substring(0, 12)}...` : log.entityId}
            </span>
          </Tooltip>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      id: 'user',
      header: 'User',
      sortKey: 'user',
      value: (log) => log.user?.email || (log.performedBy ? null : 'System'),
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-secondary)]',
      cell: (log) => log.user?.email || (log.performedBy ? '-' : 'System'),
    },
    {
      id: 'ipAddress',
      header: 'IP Address',
      sortKey: 'ipAddress',
      value: (log) => log.ipAddress,
      headerClassName: th,
      cellClassName: 'px-4 py-3 text-[var(--text-muted)]',
      cell: (log) => log.ipAddress || '-',
    },
    {
      id: 'details',
      header: 'Details',
      pin: 'end',
      exportValue: (log) => (log.details ? JSON.stringify(log.details) : null),
      headerClassName: 'px-4 py-3 text-center font-medium text-[var(--text-secondary)]',
      cellClassName: 'px-4 py-3 text-center',
      cell: (log) =>
        log.details ? (
          <Tooltip content={expandedRow === log.id ? 'Hide log details' : 'View log details'}>
            <button
              type="button"
              onClick={() => toggleRow(log.id)}
              className="text-primary inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-secondary)]"
            >
              {expandedRow === log.id ? (
                <>
                  Hide <ChevronUp className="h-3 w-3" />
                </>
              ) : (
                <>
                  View <ChevronDown className="h-3 w-3" />
                </>
              )}
            </button>
          </Tooltip>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
  ];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="platform.audit_logs.view"
    >
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Audit Logs</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Track all admin actions and platform events.
          </p>
        </div>

        {/* Filters */}
        <Card>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              options={actionOptions}
              value={action}
              onChange={(val) => {
                setAction(val);
                setPage(1);
              }}
              placeholder="All Actions"
              searchable
            />
            <Select
              options={entityOptions}
              value={entity}
              onChange={(val) => {
                setEntity(val);
                setPage(1);
              }}
              placeholder="All Entity Types"
            />
            <Input
              placeholder="Filter by user ID..."
              value={performedBy}
              onChange={(e) => {
                setPerformedBy(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search className="h-4 w-4" />}
            />
            <DatePicker
              label="Start Date"
              value={startDate}
              onChange={(val) => {
                setStartDate(val);
                setPage(1);
              }}
              leftIcon={<CalendarDays className="h-4 w-4" />}
            />
            <DatePicker
              label="End Date"
              value={endDate}
              onChange={(val) => {
                setEndDate(val);
                setPage(1);
              }}
              leftIcon={<CalendarDays className="h-4 w-4" />}
            />
          </div>
        </Card>

        {/* Logs Table */}
        <Card padding="sm">
          {isLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} variant="rect" height={40} />
              ))}
            </div>
          ) : logs.length > 0 ? (
            <DataTable
              id="admin-audit-logs"
              mode="server"
              data={logs}
              columns={columns}
              rowKey={(log) => log.id}
              serverSort={{
                value: sort,
                onChange: (next) => {
                  setSort(next);
                  setPage(1);
                },
              }}
              exportCsv="audit-logs"
              headRowClassName="border-b border-[var(--border)]"
              bodyClassName="divide-y divide-[var(--border)]"
              rowClassName="transition-colors hover:bg-[var(--bg-secondary)]"
              renderAfterRow={(log, _index, colSpan) =>
                expandedRow === log.id && log.details ? (
                  <tr>
                    <td colSpan={colSpan} className="bg-[var(--bg-secondary)] px-4 py-3">
                      <div className="flex items-start justify-between gap-4">
                        <pre className="flex-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-white p-3 font-mono text-xs text-[var(--text-secondary)]">
                          {JSON.stringify(log.details, null, 2)}
                        </pre>
                        <Button
                          variant="ghost"
                          size="sm"
                          tooltip="View full log details in modal"
                          onClick={() => setDetailsModal(log)}
                        >
                          Full View
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : null
              }
            />
          ) : (
            <EmptyState
              icon={Shield}
              title="No audit logs found"
              description="Try adjusting your filters or check back later."
            />
          )}
        </Card>

        {/* Pagination */}
        {pagination && (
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

        {/* Details Modal */}
        <Modal
          isOpen={!!detailsModal}
          onClose={() => setDetailsModal(null)}
          title="Audit Log Details"
          size="lg"
        >
          {detailsModal && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailField label="Action" value={detailsModal.action} />
                <DetailField label="Entity Type" value={detailsModal.entity} />
                <DetailField label="Entity ID" value={detailsModal.entityId || '-'} />
                <DetailField label="User Email" value={detailsModal.user?.email || '-'} />
                <DetailField label="Performed By" value={detailsModal.performedBy || 'System'} />
                <DetailField label="IP Address" value={detailsModal.ipAddress || '-'} />
                <DetailField
                  label="Timestamp"
                  value={formatDate(detailsModal.createdAt, 'MMM dd, yyyy HH:mm:ss')}
                />
                <DetailField label="User Agent" value={detailsModal.userAgent || '-'} />
              </div>
              {detailsModal.details && (
                <div>
                  <p className="mb-2 text-sm font-medium text-[var(--text)]">Details</p>
                  <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4 font-mono text-xs text-[var(--text-secondary)]">
                    {JSON.stringify(detailsModal.details, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </Modal>
      </div>
    </DashboardLayout>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className="text-sm font-medium break-all text-[var(--text)]">{value}</p>
    </div>
  );
}
