'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Briefcase,
  Building,
  Inbox,
  ExternalLink,
  Building2,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  Send,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import Badge from '@/components/ui/Badge';
import { vendorService } from '@/services/vendor.service';
import VendorVerifyCompanyCard from '@/components/vendor/VendorVerifyCompanyCard';
import VendorConnectsBadge from '@/components/vendor/VendorConnectsBadge';
import { useEntitlements } from '@/hooks/use-entitlements';
import { ROUTES } from '@/constants/routes';
import { VENDOR_CONNECT_PRICE_LABEL, VENDOR_CONNECTS_PER_CYCLE } from '@/constants/billing';
import WhatsappSupportCard from '@/components/support/WhatsappSupportCard';

/**
 * Vendor Connect hub — an EMPLOYER capability page, not a separate role.
 * Employers land here to manage their recruitment-partner presence:
 * business profile, lead inbox, and the hiring job board (other
 * employers' postings with direct contact details).
 */
export default function VendorHubPage() {
  const { hasFeature } = useEntitlements();
  const hasLeadsAccess = hasFeature('feature.vendor_leads');

  const { data: profile, isLoading: profileLoading } = useQuery({
    queryKey: ['vendor', 'me'],
    queryFn: () => vendorService.getMyProfile(),
  });
  // Only a verified company may have a vendor profile listed (22 Nov 2026)
  const { data: eligibility, isLoading: eligibilityLoading } = useQuery({
    queryKey: ['vendor', 'eligibility'],
    queryFn: () => vendorService.getEligibility(),
  });
  const companyUnverified = Boolean(eligibility?.verificationRequired);

  const { data: leads } = useQuery({
    queryKey: ['vendor', 'leads', 'recent'],
    queryFn: () => vendorService.listMyLeads({ limit: 5 }),
    enabled: Boolean(profile && hasLeadsAccess),
  });

  if (profileLoading || eligibilityLoading) {
    return (
      <DashboardLayout requiredRole={['EMPLOYER']}>
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Vendor Connect</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Grow your recruitment business — manage your vendor profile, respond to hiring leads,
            and browse hiring requirements from other companies.
          </p>
        </div>

        {/* WhatsApp support — Vendor Connect plan includes WhatsApp Support;
            auto-hides for employers who haven't subscribed yet. */}
        <WhatsappSupportCard />

        {/* Company not verified: no profile can be created, and one that
            exists isn't listed until it is */}
        {companyUnverified && (
          <VendorVerifyCompanyCard
            hasCompany={Boolean(eligibility?.hasCompany)}
            hasProfile={Boolean(profile)}
          />
        )}

        {!profile && !companyUnverified && (
          <Card padding="lg" className="border-amber-200 bg-amber-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-amber-500 text-white">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-amber-900">Set up your vendor profile</h2>
                  <p className="mt-1 text-sm text-amber-800">
                    Add your business name, services, and locations so other employers can discover
                    you as a recruitment partner.
                  </p>
                </div>
              </div>
              <Link href={ROUTES.EMPLOYER.VENDOR_PROFILE}>
                <Button variant="primary">
                  Get started <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {!hasLeadsAccess && (
          <Card padding="lg" className="border-blue-200 bg-blue-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-blue-600 text-white">
                  <Inbox className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-blue-900">Subscribe to unlock vendor powers</h2>
                  <p className="mt-1 text-sm text-blue-800">
                    Hire Adda Vendor Connect ({VENDOR_CONNECT_PRICE_LABEL}) lists every employer on
                    Hire Adda for you to reach, with {VENDOR_CONNECTS_PER_CYCLE} employer connects
                    each cycle to unlock their contact details. It also sends you hiring
                    requirements from other employers and lists your business in our public vendor
                    directory.
                    {companyUnverified &&
                      ' Connecting and your listing need a verified company, so verify yours first.'}
                  </p>
                </div>
              </div>
              <Link href="/billing/checkout/VENDOR_CONNECT">
                <Button variant="primary">Subscribe</Button>
              </Link>
            </div>
          </Card>
        )}

        {/* The employer marketplace (22 Nov 2026): every employer on Hire Adda */}
        {hasLeadsAccess && (
          <Card padding="lg" className="border-indigo-200 bg-indigo-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Building className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-indigo-900">Find employers</h2>
                    <VendorConnectsBadge />
                  </div>
                  <p className="mt-1 text-sm text-indigo-800">
                    Every employer on Hire Adda, hiring now or not. Use an employer connect to
                    unlock one&apos;s contact person, email and phone: it stays unlocked for your
                    team.
                  </p>
                </div>
              </div>
              <Link href={ROUTES.EMPLOYER.VENDOR_EMPLOYERS} className="flex-none">
                <Button variant="primary">
                  Find employers <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {profile && hasLeadsAccess && (
          <Card padding="lg" className="border-emerald-200 bg-emerald-50/50">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <Briefcase className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-emerald-900">Hiring job board</h2>
                  <p className="mt-1 text-sm text-emerald-800">
                    Browse open hiring requirements from other companies — with employer contact
                    details so you can reach out directly.
                  </p>
                </div>
              </div>
              <Link href={ROUTES.EMPLOYER.VENDOR_JOBS}>
                <Button variant="primary">
                  Open job board <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
            </div>
          </Card>
        )}

        {/* Requests this employer sent OUT to recruitment partners — the
            return leg of the round-trip. No plan gate: any employer can
            send hiring requirements to vendors, so any employer can track
            the responses here. */}
        <Card padding="lg">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
                <Send className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-semibold text-[var(--text)]">Requests you&apos;ve sent</h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  Track responses from recruitment partners to the hiring requirements you sent
                  them.
                </p>
              </div>
            </div>
            <Link href={ROUTES.EMPLOYER.VENDOR_REQUESTS}>
              <Button variant="outline">
                View requests <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </Link>
          </div>
        </Card>

        {profile && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card padding="lg">
              <h3 className="text-sm font-semibold text-[var(--text-muted)]">Profile status</h3>
              <p className="mt-2 flex items-center gap-2 text-lg font-semibold text-[var(--text)]">
                {profile.hiddenByAdminAt ? (
                  <>
                    <AlertTriangle className="h-5 w-5 text-red-600" /> Hidden by Hire Adda
                  </>
                ) : companyUnverified ? (
                  <>
                    <AlertTriangle className="h-5 w-5 text-amber-600" /> Not listed
                  </>
                ) : profile.isPublic ? (
                  <>
                    <CheckCircle className="h-5 w-5 text-emerald-600" /> Live in directory
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-5 w-5 text-amber-600" /> Hidden
                  </>
                )}
              </p>
              {profile.hiddenByAdminAt ? (
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {profile.hiddenByAdminReason ? `Reason: ${profile.hiddenByAdminReason}. ` : ''}
                  Contact support to have it listed again.
                </p>
              ) : (
                companyUnverified && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Listed once your company is verified.
                  </p>
                )
              )}
              <Link
                href={ROUTES.VENDORS_PUBLIC.DETAIL(profile.slug)}
                className="text-primary mt-2 inline-flex items-center gap-1 text-sm hover:underline"
                target="_blank"
              >
                View public page <ExternalLink className="h-3 w-3" />
              </Link>
            </Card>

            <Card padding="lg">
              <h3 className="text-sm font-semibold text-[var(--text-muted)]">Verification</h3>
              <p className="mt-2 text-lg font-semibold text-[var(--text)]">
                {profile.isVerified ? (
                  <Badge variant="success">Verified vendor</Badge>
                ) : (
                  <Badge variant="neutral">Pending</Badge>
                )}
              </p>
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                Verified vendors appear at the top of search results.
              </p>
            </Card>

            <Card padding="lg">
              <h3 className="text-sm font-semibold text-[var(--text-muted)]">Recent leads</h3>
              <p className="mt-2 text-lg font-semibold text-[var(--text)]">
                {leads?.pagination.total ?? 0}
              </p>
              {(leads?.placements ?? 0) > 0 && (
                <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {leads!.placements} {leads!.placements === 1 ? 'hire' : 'hires'} recorded through
                  you
                </p>
              )}
              <Link
                href={ROUTES.EMPLOYER.VENDOR_LEADS}
                className="text-primary mt-2 inline-flex items-center gap-1 text-sm hover:underline"
              >
                Open inbox <ArrowRight className="h-3 w-3" />
              </Link>
            </Card>
          </div>
        )}

        {profile && hasLeadsAccess && (
          <Card padding="lg">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--text)]">Latest leads</h2>
              <Link
                href={ROUTES.EMPLOYER.VENDOR_LEADS}
                className="text-primary text-sm hover:underline"
              >
                See all
              </Link>
            </div>
            {leads?.items.length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">
                No leads yet — make sure your profile is public so employers can find you.
              </p>
            )}
            <ul className="space-y-2">
              {leads?.items.map((lead) => (
                <li
                  key={lead.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm text-[var(--text)]">
                      {lead.requirementText}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      {new Date(lead.createdAt).toLocaleString('en-IN')} ·{' '}
                      {lead.jobPost?.title ?? 'Direct request'}
                    </p>
                  </div>
                  <Badge
                    variant={
                      lead.status === 'PENDING'
                        ? 'warning'
                        : lead.status === 'ACCEPTED'
                          ? 'success'
                          : lead.status === 'DECLINED'
                            ? 'error'
                            : 'neutral'
                    }
                  >
                    {lead.status.toLowerCase()}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}

export const dynamic = 'force-dynamic';
