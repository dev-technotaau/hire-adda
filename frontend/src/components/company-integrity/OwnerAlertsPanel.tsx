'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { companyIdentityService } from '@/services/company-integrity.service';
import type { ApiError } from '@/types/api';
import type { OwnerAlert } from '@/types/company-integrity';

/**
 * Company protection (company integrity): a verified company hears when a new
 * account registers under its name or domain, and answers "that's not us"
 * (we act on it straight away) or "we know them".
 */

const fmt = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export default function OwnerAlertsPanel() {
  const qc = useQueryClient();
  const params = useSearchParams();
  const highlighted = params.get('alert');
  const { data } = useQuery({
    queryKey: ['company-identity', 'alerts'],
    queryFn: () => companyIdentityService.alerts(),
    retry: false,
  });
  const [answering, setAnswering] = useState<{
    alert: OwnerAlert;
    response: 'NOT_US' | 'KNOWN';
  } | null>(null);

  useEffect(() => {
    if (highlighted && data?.length) {
      document.getElementById('company-protection')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [highlighted, data?.length]);

  if (!data || data.length === 0) return null;

  return (
    <section
      id="company-protection"
      className="rounded-xl border border-[var(--border)] bg-white p-5"
      aria-labelledby="company-protection-heading"
    >
      <div className="mb-2 flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-emerald-600" />
        <h2 id="company-protection-heading" className="text-base font-semibold text-[var(--text)]">
          Company protection
        </h2>
      </div>
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        Your company is verified, so we tell you when a new account looks like it. Their jobs
        can&apos;t go live while we check them.
      </p>
      <ul className="space-y-3">
        {data.map((a) => (
          <li
            key={a.id}
            className={`rounded-lg border p-3 ${a.id === highlighted ? 'border-primary bg-primary/5' : 'border-[var(--border)]'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium text-[var(--text)]">
                  {a.company.companyName}
                  {a.company.restricted && (
                    <Badge variant="error" size="sm" className="ml-2">
                      Restricted
                    </Badge>
                  )}
                </div>
                <div className="text-sm text-[var(--text-secondary)]">
                  Registered {fmt(a.company.createdAt)} with {a.matchedOn} · case {a.reference}
                </div>
                {a.company.slug && (
                  <Link
                    href={ROUTES.PUBLIC.COMPANY_PUBLIC(a.company.slug)}
                    target="_blank"
                    className="text-primary text-sm hover:underline"
                  >
                    View their page
                  </Link>
                )}
              </div>
              {a.response ? (
                <Badge variant={a.response === 'NOT_US' ? 'error' : 'success'} size="sm">
                  {a.response === 'NOT_US' ? 'You said: not us' : 'You said: we know them'}
                </Badge>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setAnswering({ alert: a, response: 'NOT_US' })}
                  >
                    That&apos;s not us
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAnswering({ alert: a, response: 'KNOWN' })}
                  >
                    We know them
                  </Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {answering && (
        <AnswerModal
          alert={answering.alert}
          response={answering.response}
          onClose={() => setAnswering(null)}
          onDone={async () => {
            setAnswering(null);
            await qc.invalidateQueries({ queryKey: ['company-identity'] });
          }}
        />
      )}
    </section>
  );
}

function AnswerModal({
  alert,
  response,
  onClose,
  onDone,
}: {
  alert: OwnerAlert;
  response: 'NOT_US' | 'KNOWN';
  onClose: () => void;
  onDone: () => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const notUs = response === 'NOT_US';
  const submit = async () => {
    setBusy(true);
    try {
      const res = await companyIdentityService.respondToAlert(alert.id, response, message);
      showToast.success(
        notUs
          ? res.restricted
            ? 'Thank you. We restricted that company while our team checks it.'
            : 'Thank you. Our team is looking into it.'
          : 'Thanks for letting us know.',
      );
      onDone();
    } catch (err) {
      showToast.error((err as ApiError).message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={
        notUs
          ? `"${alert.company.companyName}" isn't you`
          : `You know "${alert.company.companyName}"`
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={notUs ? 'destructive' : 'primary'} isLoading={busy} onClick={submit}>
            Send
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-[var(--text-secondary)]">
        <p>
          {notUs
            ? "We'll treat it as someone using your company's name: it is hidden from job seekers while our team checks it."
            : "We'll tell our team. If they're a colleague, they can ask to join your team instead of running a separate profile."}
        </p>
        <Textarea
          label="Anything we should know? (optional)"
          value={message}
          maxLength={1000}
          showCount
          rows={3}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
    </Modal>
  );
}
