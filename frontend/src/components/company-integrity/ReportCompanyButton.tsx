'use client';

import { useState } from 'react';
import { Flag } from 'lucide-react';
import Turnstile from '@/components/auth/Turnstile';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/use-auth';
import { companyIdentityService } from '@/services/company-integrity.service';
import type { ApiError } from '@/types/api';
import { REPORT_REASONS, type ReportReason } from '@/types/company-integrity';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

/**
 * "Report this company" on a company's page (company integrity): a fake
 * company, an impostor, a scam, a duplicate. Anyone can report; a signed-out
 * reporter leaves an email for the receipt. Reports become cases for the
 * integrity team.
 */

export default function ReportCompanyButton({
  companyId,
  companyName,
  className,
}: {
  companyId: string;
  companyName: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          'inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)] hover:text-[var(--error)]'
        }
      >
        <Flag className="h-4 w-4" /> Report this company
      </button>
      {open && (
        <ReportModal
          companyId={companyId}
          companyName={companyName}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ReportModal({
  companyId,
  companyName,
  onClose,
}: {
  companyId: string;
  companyName: string;
  onClose: () => void;
}) {
  const { isAuthenticated } = useAuth();
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const submit = async () => {
    if (!reason) {
      formFailed('report', 'VALIDATION', { about: 'company' });
      showToast.error('Choose what is wrong');
      return;
    }
    if (!isAuthenticated && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      formFailed('report', 'VALIDATION', { about: 'company' });
      showToast.error('Enter your email so we can tell you we received the report');
      return;
    }
    setBusy(true);
    try {
      const res = await companyIdentityService.report(
        {
          companyId,
          reason,
          message: message.trim() || undefined,
          ...(isAuthenticated ? {} : { email: email.trim(), name: name.trim() || undefined }),
        },
        token || undefined,
      );
      setSent(res.reference);
      formSucceeded('report', { about: 'company', reason });
    } catch (err) {
      formFailed('report', errorCodeOf(err), { about: 'company' });
      showToast.error((err as ApiError).message || 'The report could not be sent');
      // A Turnstile token works once
      setToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={sent ? 'Thank you' : `Report ${companyName}`}
      trackForm="report"
      footer={
        sent ? (
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="destructive" isLoading={busy} onClick={submit}>
              Send report
            </Button>
          </div>
        )
      }
    >
      {sent ? (
        <div className="space-y-2 text-sm text-[var(--text-secondary)]">
          <p>
            Our team will look into it. Your reference is{' '}
            <span className="font-mono font-medium text-[var(--text)]">{sent}</span>.
          </p>
          <p>If a company asked you for money for a job, don&apos;t pay.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-[var(--text)]">
              What is wrong with this company?
            </legend>
            {REPORT_REASONS.map((r) => (
              <label key={r.value} className="mb-1.5 flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="report-reason"
                  className="accent-primary"
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                />
                {r.label}
              </label>
            ))}
          </fieldset>
          <Textarea
            label="Details (optional)"
            placeholder="What happened? Links, names or messages help us act faster."
            value={message}
            maxLength={2000}
            showCount
            rows={4}
            onChange={(e) => setMessage(e.target.value)}
          />
          {!isAuthenticated && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Your email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                label="Your name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
          <Turnstile key={turnstileKey} onSuccess={setToken} onExpire={() => setToken('')} />
        </div>
      )}
    </Modal>
  );
}
