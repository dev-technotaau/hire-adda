'use client';

import Link from 'next/link';
import { ArrowRight, Headphones } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useAssistedHiringSummary } from '@/hooks/use-assisted-hiring';
import { ROUTES } from '@/constants/routes';
import { AssistedStatusBadge, employerNextStep } from './shared';

/**
 * The employer dashboard's Assisted Hiring card: the request in progress
 * and what happens next. Shows only while one is open or delivered, and
 * only to people who work the company's hiring services.
 */
export default function AssistedHiringDashboardCard() {
  const { data } = useAssistedHiringSummary();
  const active = data?.active;
  if (!active) return null;
  const needsYou =
    (active.status === 'PENDING' && !active.briefSubmitted) || active.status === 'DELIVERED';

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
        needsYou ? 'border-primary/40 bg-[var(--info-light)]' : 'border-[var(--border)] bg-white'
      }`}
    >
      <div className="flex items-start gap-3">
        <span className="text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm">
          <Headphones className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--text)]">
            Assisted Hiring{active.roleTitle ? `: ${active.roleTitle}` : ''}
            <AssistedStatusBadge status={active.status} audience="employer" size="sm" />
          </p>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{employerNextStep(active)}</p>
          {active.specialist && (
            <p className="text-xs text-[var(--text-muted)]">
              Your specialist: {active.specialist.name}
            </p>
          )}
        </div>
      </div>
      <Link href={ROUTES.EMPLOYER.ASSISTED_HIRING_DETAIL(active.id)} className="shrink-0">
        <Button
          size="sm"
          variant={needsYou ? 'primary' : 'outline'}
          rightIcon={<ArrowRight className="h-4 w-4" />}
        >
          {active.status === 'DELIVERED'
            ? 'Review profiles'
            : active.status === 'PENDING' && !active.briefSubmitted
              ? 'Tell us about the role'
              : 'Open'}
        </Button>
      </Link>
    </div>
  );
}
