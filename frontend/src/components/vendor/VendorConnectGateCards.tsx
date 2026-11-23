'use client';

import Link from 'next/link';
import { Building2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import VendorVerifyCompanyCard from '@/components/vendor/VendorVerifyCompanyCard';
import { ROUTES } from '@/constants/routes';

/**
 * What a vendor must do before connecting with employers (22 Nov 2026), from
 * useVendorConnectGate: verify its company, or set up its vendor profile.
 * Browsing stays open meanwhile. Nothing shows when connecting is open.
 */
export default function VendorConnectGateCards({
  companyUnverified,
  needsProfile,
  hasCompany,
  hasProfile,
}: {
  companyUnverified: boolean;
  needsProfile: boolean;
  hasCompany: boolean;
  hasProfile: boolean;
}) {
  if (companyUnverified) {
    return <VendorVerifyCompanyCard hasCompany={hasCompany} hasProfile={hasProfile} />;
  }
  if (!needsProfile) return null;
  return (
    <Card padding="lg" className="border-amber-200 bg-amber-50/50">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-amber-500 text-white">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-semibold text-amber-900">Set up your vendor profile to connect</h2>
            <p className="mt-1 text-sm text-amber-800">
              Employers are told which recruitment partner connected with them, so you need a vendor
              profile first. You can browse in the meantime.
            </p>
          </div>
        </div>
        <Link href={ROUTES.EMPLOYER.VENDOR_PROFILE} className="flex-none">
          <Button variant="primary">Set up profile</Button>
        </Link>
      </div>
    </Card>
  );
}
