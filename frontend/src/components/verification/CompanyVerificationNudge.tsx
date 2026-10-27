'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Clock, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { verificationService } from '@/services/verification.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { formatDate } from '@/lib/utils';
import { isOpen } from '@/lib/verification';

/**
 * On the employer dashboard: what the company's verification needs next.
 * Nothing once it is verified, for a team member (the owner verifies), or
 * before there is a company profile (the completeness card covers that).
 */
export default function CompanyVerificationNudge() {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.MINE,
    queryFn: () => verificationService.getMyVerifications(),
  });
  const company = data?.summary?.company;
  if (!company || !company.hasProfile || company.isVerified || company.teamSeat) return null;

  const open = (data?.data ?? []).find(
    (v) => (v.type === 'GST' || v.type === 'IDENTITY') && isOpen(v),
  );

  if (open?.status === 'REQUESTED_CHANGES') {
    return (
      <Card className="border-[var(--info)]/30">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--info)]" />
            <div>
              <h3 className="font-semibold text-[var(--text)]">
                Your company verification needs a few changes
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                Update the request and it goes straight back to our team.
              </p>
            </div>
          </div>
          <Link href={ROUTES.EMPLOYER.VERIFICATION} className="shrink-0">
            <Button size="sm" tooltip="Open your verification request">
              Update request
            </Button>
          </Link>
        </div>
      </Card>
    );
  }

  if (open?.status === 'PENDING') {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" />
          <div>
            <h3 className="font-semibold text-[var(--text)]">
              Your company verification is under review
            </h3>
            <p className="text-sm text-[var(--text-muted)]">
              {open.slaDeadline
                ? `We aim to decide by ${formatDate(open.slaDeadline, 'MMM dd, yyyy')}.`
                : 'We will email you as soon as it is decided.'}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="border-primary/20">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <ShieldCheck className="text-primary mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h3 className="font-semibold text-[var(--text)]">Get the Verified badge</h3>
            <p className="text-sm text-[var(--text-muted)]">
              Verify {company.companyName || 'your company'} with its GST registration (or your ID,
              for an individual employer). The badge shows on your company page and every job you
              post.
            </p>
          </div>
        </div>
        <Link href={ROUTES.EMPLOYER.VERIFICATION} className="shrink-0">
          <Button size="sm" tooltip="Start company verification">
            Get verified
          </Button>
        </Link>
      </div>
    </Card>
  );
}
