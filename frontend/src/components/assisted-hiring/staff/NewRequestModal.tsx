'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import CompanySelector from '@/components/super-admin/CompanySelector';
import { Field, errMsg, inputCls, textareaCls } from '@/components/super-admin/external-jobs/ui';
import { assistedHiringService } from '@/services/assisted-hiring.service';
import type { SuperAdminCompanyOption } from '@/services/super-admin-jobs.service';
import { SA_ASSISTED_KEY } from '@/hooks/use-assisted-hiring';
import { ROUTES } from '@/constants/routes';

/**
 * Open a request for a company without an order: complimentary, part of an
 * enterprise deal, or a replacement. The reason goes to the audit log.
 */
export default function NewRequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [company, setCompany] = useState<SuperAdminCompanyOption | null>(null);
  const [reason, setReason] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [requirement, setRequirement] = useState('');
  const [days, setDays] = useState('7');
  const [assignToMe, setAssignToMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [companyError, setCompanyError] = useState('');

  const submit = async () => {
    if (!company) return setCompanyError('Choose the company');
    if (reason.trim().length < 5) return showToast.error('Say why this request is being opened');
    const validityDays = Number(days);
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 60) {
      return showToast.error('Validity must be 1 to 60 days');
    }
    setBusy(true);
    try {
      const created = await assistedHiringService.superAdmin.create({
        companyId: company.id,
        reason: reason.trim(),
        roleTitle: roleTitle.trim() || null,
        requirementText: requirement.trim() || null,
        validityDays,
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role (optional)">
            <input
              className={inputCls}
              maxLength={120}
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="The company can fill it in"
            />
          </Field>
          <Field label="Valid for (days)">
            <input
              className={inputCls}
              type="number"
              min={1}
              max={60}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </Field>
        </div>
        <Field label="What to look for (optional)">
          <textarea
            className={textareaCls}
            rows={4}
            maxLength={5000}
            value={requirement}
            onChange={(e) => setRequirement(e.target.value)}
          />
        </Field>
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
