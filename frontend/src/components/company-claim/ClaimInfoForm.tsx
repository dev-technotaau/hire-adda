'use client';

/**
 * The claimant's answer to a reviewer's request for more (the link in the
 * "We need a little more" email): a file for each document asked for, text
 * for each question. The link works once, until it expires.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Building2, CheckCircle2, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import FileUpload from '@/components/ui/FileUpload';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import Turnstile from '@/components/auth/Turnstile';
import { firstInvalidField, saveErrorMessage } from '@/lib/form-fields';
import { companyClaimService } from '@/services/company-claim.service';
import type { ApiError } from '@/types/api';
import type { ClaimInfoRequest } from '@/types/company-claim';
import { CLAIM_ACCEPT, PLAIN, fileProblem, formatMb } from './claim-utils';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

export default function ClaimInfoForm({ token }: { token: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['company-claim', 'info', token],
    queryFn: () => companyClaimService.infoRequest(token),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  if (error || !data) {
    return <LinkProblem error={error as ApiError | null} />;
  }
  return <InfoForm token={token} request={data} />;
}

export function LinkProblem({ error }: { error: ApiError | null }) {
  const expired = error?.statusCode === 410;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-6">
      <h1 className="text-xl font-semibold text-[var(--text)]">
        {expired ? 'This link has expired' : "This link can't be used"}
      </h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">
        {error?.message ??
          'This link is no longer valid. If you need help, write to support@hireadda.in.'}
      </p>
      <p className="mt-4 text-sm text-[var(--text-secondary)]">
        Questions? Write to{' '}
        <a href="mailto:support@hireadda.in" className="text-primary font-medium hover:underline">
          support@hireadda.in
        </a>{' '}
        with your claim reference.
      </p>
    </div>
  );
}

function InfoForm({ token, request }: { token: string; request: ClaimInfoRequest }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const limits = request.limits;
  const totalBytes = Object.values(files).reduce((sum, f) => sum + f.size, 0);

  const check = (): boolean => {
    const next: Record<string, string> = {};
    for (const item of request.items) {
      if (item.type === 'TEXT') {
        const v = (answers[item.id] ?? '').trim();
        if (v.length < 2) next[item.id] = 'Please answer this';
        else if (v.length > 2000) next[item.id] = 'At most 2000 characters';
        else if (!PLAIN.test(v)) next[item.id] = "Your answer can't contain < or >";
      } else if (!files[item.id]) {
        next[item.id] = 'Upload a file for this';
      }
    }
    if (totalBytes > limits.maxTotalBytes) {
      next._total = `Your files add up to ${formatMb(totalBytes)}; the limit is ${formatMb(limits.maxTotalBytes)} in all`;
    }
    setProblems(next);
    return Object.keys(next).length === 0;
  };

  const send = async () => {
    if (!check()) return;
    const form = new window.FormData();
    const text: Record<string, string> = {};
    for (const item of request.items) {
      if (item.type === 'TEXT') text[item.id] = (answers[item.id] ?? '').trim();
      else form.append(`item_${item.id}`, files[item.id]);
    }
    form.append('responses', JSON.stringify(text));
    setBusy(true);
    try {
      await companyClaimService.submitInfo(token, form, turnstileToken || undefined);
      setDone(true);
      formSucceeded('claim_info');
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      formFailed('claim_info', errorCodeOf(err));
      const invalid = firstInvalidField(err);
      if (invalid?.field) {
        const id = invalid.field.replace(/^responses\./, '').replace(/^item_/, '');
        setProblems((p) => ({ ...p, [id]: invalid.message }));
      }
      showToast.error(saveErrorMessage(err, "Your answer couldn't be sent. Please try again."));
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-white p-5 text-center sm:p-8">
        <div className="bg-success-light mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
          <CheckCircle2 className="text-success h-8 w-8" />
        </div>
        <h1 className="text-xl font-bold text-[var(--text)]">Thank you</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          We received your information for claim{' '}
          <span className="font-mono font-semibold text-[var(--text)]">{request.reference}</span>.
          We&apos;ll email you once we&apos;ve checked it.
        </p>
        {request.company.slug && (
          <Link
            href={`/companies/${request.company.slug}`}
            className="text-primary mt-6 inline-block text-sm font-medium hover:underline"
          >
            Back to {request.company.companyName}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white">
          {request.company.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={request.company.logo} alt="" className="h-full w-full object-contain" />
          ) : (
            <Building2 className="h-6 w-6 text-[var(--text-muted)]" />
          )}
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">More information for your claim</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {request.company.companyName} · claim{' '}
            <span className="font-mono">{request.reference}</span> · please reply by{' '}
            {longDate(request.expiresAt)}
          </p>
        </div>
      </div>

      {request.message && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-5 py-4 text-sm whitespace-pre-line text-blue-900">
          {request.message}
        </div>
      )}

      <form
        noValidate
        data-track-form="claim_info"
        className="space-y-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {request.items.map((item) =>
          item.type === 'TEXT' ? (
            <Textarea
              key={item.id}
              label={item.label}
              helperText={item.hint ?? undefined}
              required
              rows={3}
              maxLength={2000}
              showCount
              value={answers[item.id] ?? ''}
              onChange={(e) => setAnswers((a) => ({ ...a, [item.id]: e.target.value }))}
              error={problems[item.id]}
            />
          ) : (
            <div key={item.id}>
              <p className="text-sm font-medium text-[var(--text)]">
                {item.label} <span className="text-[var(--error)]">*</span>
              </p>
              {item.hint && <p className="mb-2 text-xs text-[var(--text-muted)]">{item.hint}</p>}
              <FileUpload
                accept={CLAIM_ACCEPT}
                files={files[item.id] ? [files[item.id]] : []}
                onDrop={(picked) => {
                  const file = picked[0];
                  if (!file) return;
                  const problem = fileProblem(file, limits.maxFileBytes);
                  setProblems((p) => ({ ...p, [item.id]: problem ?? '', _total: '' }));
                  if (!problem) setFiles((f) => ({ ...f, [item.id]: file }));
                }}
                onRemove={() =>
                  setFiles((f) => {
                    const next = { ...f };
                    delete next[item.id];
                    return next;
                  })
                }
                error={problems[item.id] || undefined}
              />
              {problems[item.id] && <p className="text-error mt-1 text-sm">{problems[item.id]}</p>}
            </div>
          ),
        )}
        <p className="text-xs text-[var(--text-muted)]">
          PDF, JPG, PNG or WebP, up to {formatMb(limits.maxFileBytes)} each and{' '}
          {formatMb(limits.maxTotalBytes)} in all. Stored privately; only our verification team sees
          them.
        </p>
        {problems._total && <p className="text-error text-sm">{problems._total}</p>}
        <Turnstile
          key={turnstileKey}
          onSuccess={setTurnstileToken}
          onExpire={() => setTurnstileToken('')}
        />
        <Button type="submit" fullWidth isLoading={busy} leftIcon={<Send className="h-4 w-4" />}>
          Send the information
        </Button>
      </form>
    </div>
  );
}
