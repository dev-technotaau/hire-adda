'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  Building2,
  ArrowLeft,
  Globe,
  Mail,
  Phone,
  MapPin,
  Briefcase,
  BadgeCheck,
  Users,
  Send,
  Star,
  CheckCircle,
  Handshake,
} from 'lucide-react';
import VendorReviewModal from '@/components/vendor/VendorReviewModal';
import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/Textarea';
import Input from '@/components/ui/Input';
import Spinner from '@/components/ui/Spinner';
import Skeleton from '@/components/ui/Skeleton';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import { vendorService, type VendorPublicCard } from '@/services/vendor.service';
import type { VendorReviewsResult } from '@/lib/vendor-public';
import { logoAlt } from '@/lib/image-alt';
import { useAuth } from '@/hooks/use-auth';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';
import { useListHref } from '@/hooks/use-url-state';
import { PRIVATE } from '@/lib/analytics/privacy';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

/** A vendor as the page shows it: its contact details once the browser has loaded them */
type VendorView = VendorPublicCard & { contactEmail?: string; contactPhone?: string };

/**
 * A recruitment partner's page (the interactive part; page.tsx reads it on the
 * server). `initialVendor` and `initialReviews`: the profile and its reviews
 * as the server read them (5 Dec 2026), so they're in the page's HTML, where
 * search engines read them. Never the vendor's email or phone: those load in
 * the browser, as before.
 */
export default function VendorProfile({
  slug,
  initialVendor,
  initialReviews,
  placeHrefs = {},
}: {
  slug: string;
  initialVendor?: VendorPublicCard;
  initialReviews?: VendorReviewsResult;
  /** Its places' own pages (/vendors/in/{place}), by the place's name in lower case */
  placeHrefs?: Record<string, string>;
}) {
  // "Back to …" returns to the list as it was left
  const listHref = useListHref(ROUTES.VENDORS_PUBLIC.LIST);
  const { user } = useAuth();

  const [showLeadModal, setShowLeadModal] = useState(false);
  const [leadText, setLeadText] = useState('');
  const [leadEmail, setLeadEmail] = useState(user?.email ?? '');
  const [leadPhone, setLeadPhone] = useState('');

  const [showReviewModal, setShowReviewModal] = useState(false);

  const { data, isLoading, error } = useQuery<VendorView>({
    queryKey: ['vendors', 'public', slug],
    queryFn: () => vendorService.getPublicBySlug(slug),
    enabled: Boolean(slug),
    // In the HTML from the start, then refreshed at once in the background
    // (`initialDataUpdatedAt: 0`), which brings the contact details
    initialData: initialVendor,
    ...(initialVendor ? { initialDataUpdatedAt: 0 } : {}),
  });

  const sendLead = useMutation({
    mutationFn: () =>
      vendorService.sendLead({
        slug,
        requirementText: leadText.trim(),
        contactEmail: leadEmail.trim(),
        contactPhone: leadPhone.trim() || undefined,
      }),
    onSuccess: (lead) => {
      // Conversion: an employer's lead to a vendor (the API records it too, same key)
      formSucceeded('vendor_lead');
      const leadId = (lead as { id?: string } | null | undefined)?.id;
      analytics.track(
        { name: 'vendor_lead', props: { kind: 'direct' } },
        { subject: 'direct', ...(leadId ? { dedupeKey: `vendor_lead:${leadId}` } : {}) },
      );
      showToast.success('Lead sent', 'The vendor has been notified.');
      setShowLeadModal(false);
      setLeadText('');
    },
    onError: (err) => {
      formFailed('vendor_lead', errorCodeOf(err));
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed to send lead');
    },
  });

  const { data: reviews } = useQuery<VendorReviewsResult>({
    queryKey: ['vendors', 'reviews', slug],
    queryFn: () => vendorService.listReviews(slug, 1, 10),
    enabled: Boolean(slug),
    initialData: initialReviews,
    ...(initialReviews ? { initialDataUpdatedAt: 0 } : {}),
  });

  if (isLoading) {
    return (
      <PublicLayout>
        {/* The offset lives on a plain block wrapper, not on the flex row: a
            `::before` spacer inside a flex container becomes a flex ITEM, so it
            would sit beside the spinner instead of pushing it clear of the
            overlaying header. */}
        <div className="under-public-header">
          <div className="flex min-h-[60dvh] items-center justify-center">
            <Spinner size="lg" />
          </div>
        </div>
      </PublicLayout>
    );
  }

  if (!data || error) {
    return (
      <PublicLayout>
        <div className="under-public-header px-4 py-12">
          <div className="mx-auto max-w-3xl">
            <Card padding="lg">
              <p className="text-sm text-[var(--text-muted)]">Vendor not found.</p>
              <Link
                href={listHref}
                className="text-primary mt-3 inline-flex items-center gap-1 text-sm hover:underline"
              >
                <ArrowLeft className="h-4 w-4" /> Back to directory
              </Link>
            </Card>
          </div>
        </div>
      </PublicLayout>
    );
  }

  const isEmployer =
    user?.role === 'EMPLOYER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  // Authenticated candidates/employers get the dashboard chrome here (see
  // PublicLayout); the breadcrumb belongs only to the public marketing shell.
  const inDashboardChrome = user?.role === 'CANDIDATE' || user?.role === 'EMPLOYER';

  return (
    <PublicLayout>
      <div className="under-public-header bg-[var(--bg)] px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <Link
            href={listHref}
            className="text-primary mb-4 inline-flex items-center gap-1 text-sm hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> All vendors
          </Link>

          <Card padding="lg">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-16 w-16 flex-none items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-900/30">
                {data.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.logo}
                    alt={logoAlt(data.businessName, 'Vendor')}
                    className="h-16 w-16 rounded-xl object-contain"
                  />
                ) : (
                  <Building2 className="h-8 w-8" />
                )}
              </div>
              <div className="flex-1">
                <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
                  {data.businessName}
                  {data.isVerified && (
                    <BadgeCheck className="h-5 w-5 text-blue-600" aria-label="Verified" />
                  )}
                </h1>
                {data.description && (
                  <p className="mt-2 text-sm text-[var(--text-secondary)]">{data.description}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-3 text-sm text-[var(--text-muted)]">
                  {reviews && reviews.reviewCount > 0 && reviews.avgRating != null && (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <Star className="h-4 w-4 fill-current" />
                      <strong>{reviews.avgRating.toFixed(1)}</strong>
                      <span className="text-[var(--text-muted)]">
                        ({reviews.reviewCount} review{reviews.reviewCount === 1 ? '' : 's'})
                      </span>
                    </span>
                  )}
                  {data.placements > 0 && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                      <Handshake className="h-4 w-4" /> {data.placements}{' '}
                      {data.placements === 1 ? 'hire' : 'hires'} through Hire Adda
                    </span>
                  )}
                  {data.yearsInBusiness != null && (
                    <span className="inline-flex items-center gap-1">
                      <Briefcase className="h-4 w-4" /> {data.yearsInBusiness} yrs
                    </span>
                  )}
                  {data.teamSize != null && (
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-4 w-4" /> {data.teamSize} on team
                    </span>
                  )}
                  {data.website && (
                    <a
                      href={data.website}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <Globe className="h-4 w-4" /> Website
                    </a>
                  )}
                </div>
              </div>
              {isEmployer && (
                <Button variant="primary" onClick={() => setShowLeadModal(true)}>
                  <Send className="mr-1.5 h-4 w-4" /> Send hiring lead
                </Button>
              )}
            </div>

            {data.services.length > 0 && (
              <Section title="Services">
                <ChipList items={data.services} />
              </Section>
            )}
            {data.industries.length > 0 && (
              <Section title="Industries">
                <ChipList items={data.industries} />
              </Section>
            )}
            {data.locations.length > 0 && (
              <Section title="Locations">
                <ChipList
                  items={data.locations}
                  icon={MapPin}
                  hrefOf={(place) => placeHrefs[place.trim().toLowerCase()]}
                />
              </Section>
            )}

            <Section title="Contact">
              {/* A vendor's email and number: a placeholder in recordings. They
                  load in the browser (never in the page's HTML), the rows keeping
                  their place meanwhile */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" {...PRIVATE}>
                {data.contactEmail === undefined && data.contactPhone === undefined ? (
                  <>
                    <ContactRowLoading icon={Mail} label="Email" />
                    <ContactRowLoading icon={Phone} label="Phone" />
                  </>
                ) : (
                  <>
                    <ContactRow
                      icon={Mail}
                      label="Email"
                      value={data.contactEmail ?? ''}
                      href={`mailto:${data.contactEmail ?? ''}`}
                    />
                    <ContactRow
                      icon={Phone}
                      label="Phone"
                      value={data.contactPhone ?? ''}
                      href={`tel:${data.contactPhone ?? ''}`}
                    />
                  </>
                )}
              </div>
            </Section>

            <Section title="Reviews">
              <div className="flex items-center justify-between">
                <div>
                  {reviews && reviews.reviewCount > 0 ? (
                    <p className="flex items-center gap-1 text-sm text-[var(--text)]">
                      <Star className="h-4 w-4 fill-current text-amber-500" />
                      <strong>{reviews.avgRating?.toFixed(1)}</strong>
                      <span className="text-[var(--text-muted)]">
                        from {reviews.reviewCount} review{reviews.reviewCount === 1 ? '' : 's'}
                      </span>
                    </p>
                  ) : (
                    <p className="text-sm text-[var(--text-muted)]">
                      No reviews yet — be the first to share your experience.
                    </p>
                  )}
                </div>
                {isEmployer && (
                  <Button variant="outline" size="sm" onClick={() => setShowReviewModal(true)}>
                    <Star className="mr-1.5 h-4 w-4" /> Leave a review
                  </Button>
                )}
              </div>
              {reviews && reviews.items.length > 0 && (
                <ul className="mt-4 space-y-3">
                  {reviews.items.map((r) => (
                    <li key={r.id} className="rounded-lg border border-[var(--border)] p-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-[var(--text)]">
                            {[r.reviewer?.firstName, r.reviewer?.lastName]
                              .filter(Boolean)
                              .join(' ') || 'Anonymous'}
                          </p>
                          {r.verified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">
                              <CheckCircle className="h-3 w-3" /> Verified
                            </span>
                          )}
                          {r.hired && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/30 dark:text-blue-200">
                              <Handshake className="h-3 w-3" /> Hired through Hire Adda
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 text-amber-500">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={
                                n <= r.rating
                                  ? 'h-3.5 w-3.5 fill-current'
                                  : 'h-3.5 w-3.5 opacity-30'
                              }
                            />
                          ))}
                        </div>
                      </div>
                      {r.text && (
                        <p className="mt-2 text-sm text-[var(--text-secondary)]">{r.text}</p>
                      )}
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        {/* India's date: the same on the server and in the browser */}
                        {new Date(r.createdAt).toLocaleDateString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </Card>
        </div>
      </div>

      {showLeadModal && (
        <Modal
          isOpen
          onClose={() => setShowLeadModal(false)}
          title={`Send a hiring lead to ${data.businessName}`}
          size="md"
          trackForm="vendor_lead"
        >
          <div className="space-y-3">
            <Textarea
              label="Hiring requirement"
              required
              rows={5}
              value={leadText}
              onChange={(e) => setLeadText(e.target.value)}
              placeholder="Describe the role(s) you're hiring for — title, skills, location, urgency, salary range."
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Reply-to email"
                type="email"
                required
                value={leadEmail}
                onChange={(e) => setLeadEmail(e.target.value)}
              />
              <Input
                label="Phone (optional)"
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
              <Button variant="outline" onClick={() => setShowLeadModal(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => sendLead.mutate()}
                isLoading={sendLead.isPending}
                disabled={leadText.trim().length < 20 || !leadEmail.trim()}
              >
                <Send className="mr-1.5 h-4 w-4" /> Send lead
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {showReviewModal && (
        <VendorReviewModal
          slug={slug}
          businessName={data.businessName}
          onClose={() => setShowReviewModal(false)}
        />
      )}

      {/* Breadcrumbs — public marketing shell only. Their BreadcrumbList
          JSON-LD comes from the server layout ([slug]/layout.tsx). */}
      {!inDashboardChrome && (
        <div className="border-t border-[var(--border)] bg-white">
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
            <Breadcrumbs
              items={[
                { name: 'Vendors', href: '/vendors' },
                { name: data.businessName, href: `/vendors/${slug}` },
              ]}
              withSchema={false}
            />
          </div>
        </div>
      )}
    </PublicLayout>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 border-t border-[var(--border)] pt-4">
      <h2 className="mb-2 text-sm font-semibold tracking-wider text-[var(--text-muted)] uppercase">
        {title}
      </h2>
      {children}
    </div>
  );
}

function ChipList({
  items,
  icon: Icon,
  hrefOf,
}: {
  items: string[];
  icon?: React.ComponentType<{ className?: string }>;
  /** A chip's page, when it has one: the chip is a link to it */
  hrefOf?: (item: string) => string | undefined;
}) {
  const chip =
    'inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs text-blue-700 dark:bg-blue-900/20 dark:text-blue-200';
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => {
        const href = hrefOf?.(item);
        const inside = (
          <>
            {Icon && <Icon className="h-3 w-3" />}
            {item}
          </>
        );
        return href ? (
          <Link
            key={item}
            href={href}
            className={`${chip} transition-colors hover:bg-blue-100 hover:underline`}
          >
            {inside}
          </Link>
        ) : (
          <span key={item} className={chip}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}

/** A contact row's place while its value loads */
function ContactRowLoading({
  icon: Icon,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] p-3">
      <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-900/30">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-[var(--text-muted)]">{label}</p>
        <Skeleton className="mt-1 h-4 w-32" />
      </div>
    </div>
  );
}

function ContactRow({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  href: string;
}) {
  return (
    <a
      href={href}
      className="flex items-center gap-3 rounded-lg border border-[var(--border)] p-3 transition-colors hover:bg-[var(--bg-secondary)]"
    >
      <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-900/30">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xs text-[var(--text-muted)]">{label}</p>
        <p className="text-sm font-medium text-[var(--text)]">{value}</p>
      </div>
    </a>
  );
}
