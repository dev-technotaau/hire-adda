'use client';

import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';

/**
 * Vendor profiles need a verified company (22 Nov 2026): they are listed
 * publicly for other companies to hire from, so the backend refuses to create
 * one, or switch one on, for a company Hire Adda hasn't verified
 * (vendor.service, 403 COMPANY_NOT_VERIFIED). This card says so and links to
 * verification, or to company setup when there's no company yet.
 */
export default function VendorVerifyCompanyCard({
  hasCompany,
  hasProfile = false,
  className,
}: {
  hasCompany: boolean;
  /** A profile already exists: it's saved, only not listed until the company is verified */
  hasProfile?: boolean;
  className?: string;
}) {
  const href = hasCompany ? ROUTES.EMPLOYER.VERIFICATION : ROUTES.EMPLOYER.ONBOARDING;
  return (
    <Card padding="lg" className={cn('border-amber-200 bg-amber-50/50', className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-amber-500 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-semibold text-amber-900">
              {hasProfile ? 'Not listed: your company isn’t verified' : 'Verify your company first'}
            </h2>
            <p className="mt-1 text-sm text-amber-800">
              {hasProfile
                ? 'Your vendor profile is saved, but it isn’t shown in the vendor directory, matched with companies or sent hiring requests until your company is verified.'
                : 'Vendor profiles are listed publicly for other companies to hire you, so only verified companies can create one.'}{' '}
              {hasCompany
                ? 'Verification is usually decided within 2 days.'
                : 'Set up your company profile first, then verify it.'}
            </p>
          </div>
        </div>
        <Link href={href} className="flex-none">
          <Button variant="primary">
            {hasCompany ? 'Verify your company' : 'Set up your company'}{' '}
            <ArrowRight className="ml-1.5 h-4 w-4" />
          </Button>
        </Link>
      </div>
    </Card>
  );
}
