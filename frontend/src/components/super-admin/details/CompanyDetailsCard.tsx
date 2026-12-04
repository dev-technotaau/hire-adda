'use client';

import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { COMPANY_TYPE_LABELS, FUNDING_STAGE_LABELS } from '@/constants/enums';
import {
  ACCOUNT_TYPE_STAFF_LABELS,
  HIRING_TYPE_STAFF_LABELS,
} from '@/components/employer/EmployerTypeTags';
import type { CompanyProfile } from '@/types/employer';
import DetailsCard, {
  detailDate,
  detailLabel,
  detailLink,
  detailList,
  detailMoney,
  detailNumber,
  detailYesNo,
  type DetailGroup,
} from './DetailsCard';
import { benefitName, benefitSections, companyBenefitItems } from '@/lib/benefits-catalog';

const ORIGIN_LABELS: Record<string, string> = {
  NATIVE: 'Registered employer',
  EXTERNAL: 'Created by the external jobs engine',
};

const CLAIM_LABELS: Record<string, string> = {
  OWNED: 'Owned by its employer account',
  UNCLAIMED: 'Unclaimed',
  CLAIM_PENDING: 'Claim waiting for review',
};

const INTEGRITY_LABELS: Record<string, string> = {
  CLEAR: 'Clear',
  UNDER_REVIEW: 'Under review (jobs paused, page hidden)',
  RESTRICTED: 'Restricted',
};

const linkClass = 'text-primary hover:underline';

/**
 * Every field of a company profile on the super admin's user page
 * (9 Nov 2026), grouped, with the empty ones marked. The name, tagline,
 * description, mission and vision stay where they are edited, and the
 * sections with their own cards (culture, benefits, leadership, contact…)
 * stay in those.
 */
export default function CompanyDetailsCard({ profile }: { profile: CompanyProfile }) {
  const social = profile.socialLinks ?? {};
  // What the company offers (28 Nov 2026), by group: its catalogue list, else
  // its old chips and perks by category folded in (lib/benefits-catalog.ts)
  const offerRows = benefitSections(companyBenefitItems(profile)).map(({ group, items }) => ({
    label: group.label,
    value: items
      .map((item) => (item.note ? `${benefitName(item)} (${item.note})` : benefitName(item)))
      .join(', '),
    wide: true,
  }));
  const otherLocations = profile.locations?.length
    ? profile.locations
    : (profile.additionalLocations ?? []);

  const groups: DetailGroup[] = [
    {
      title: 'On Hire Adda',
      rows: [
        {
          label: 'Public company page',
          value: profile.slug ? (
            <a
              href={ROUTES.PUBLIC.COMPANY_PUBLIC(profile.slug)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              /companies/{profile.slug}
            </a>
          ) : null,
        },
        { label: 'Origin', value: detailLabel(ORIGIN_LABELS, profile.origin) },
        { label: 'Ownership', value: detailLabel(CLAIM_LABELS, profile.claimStatus) },
        { label: 'Primary domain', value: profile.primaryDomain },
        { label: 'Listed in company search', value: detailYesNo(profile.publicSearchable) },
        { label: 'Search engines may index it', value: detailYesNo(profile.seoIndexable) },
        {
          label: 'Merged into',
          value: profile.mergedIntoId ? (
            <a
              href={ROUTES.PUBLIC.COMPANY(profile.mergedIntoId)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              Another company ({profile.mergedIntoId.slice(0, 8)}…)
            </a>
          ) : null,
        },
        { label: 'Created', value: detailDate(profile.createdAt, true) },
        { label: 'Last updated', value: detailDate(profile.updatedAt, true) },
      ],
    },
    {
      title: 'Verification and integrity',
      rows: [
        { label: 'Verified badge', value: detailYesNo(profile.isVerified) },
        { label: 'Verification status', value: profile.verificationStatus },
        { label: 'Integrity', value: detailLabel(INTEGRITY_LABELS, profile.integrityStatus) },
        { label: 'Integrity reason', value: profile.integrityReason },
        { label: 'Integrity changed', value: detailDate(profile.integrityUpdatedAt, true) },
        {
          label: 'Changed by',
          value: profile.integrityUpdatedBy ? (
            <Link
              href={ROUTES.SUPER_ADMIN.USER_DETAIL(profile.integrityUpdatedBy)}
              className={linkClass}
            >
              Staff member ({profile.integrityUpdatedBy.slice(0, 8)}…)
            </Link>
          ) : null,
        },
      ],
    },
    {
      title: 'Business',
      rows: [
        // Staff wording: the employer's own ("Your own company") reads oddly here
        {
          label: 'Account type',
          value: detailLabel(ACCOUNT_TYPE_STAFF_LABELS, profile.accountType),
        },
        { label: 'Hiring for', value: detailLabel(HIRING_TYPE_STAFF_LABELS, profile.hiringType) },
        { label: 'Company type', value: detailLabel(COMPANY_TYPE_LABELS, profile.companyType) },
        { label: 'Industry', value: profile.industry },
        { label: 'Sub-industry', value: profile.subIndustry },
        { label: 'Company size', value: profile.companySize },
        { label: 'Employees', value: detailNumber(profile.employeeCount) },
        { label: 'Offices', value: detailNumber(profile.numberOfOffices) },
        { label: 'Founded', value: profile.foundedYear ? String(profile.foundedYear) : null },
        { label: 'Parent company', value: profile.parentCompany },
        { label: 'Stock ticker', value: profile.stockTicker },
      ],
    },
    {
      title: 'Revenue and funding',
      rows: [
        { label: 'Annual revenue', value: profile.annualRevenueRange },
        { label: 'Funding stage', value: detailLabel(FUNDING_STAGE_LABELS, profile.fundingStage) },
        { label: 'Total funding (as written)', value: profile.totalFundingRaised },
        {
          label: 'Total funding (amount)',
          value: detailMoney(profile.totalFundingRaisedAmount, profile.fundingCurrency),
        },
        { label: 'Investors', value: detailList(profile.investors), wide: true },
      ],
    },
    {
      title: 'Links',
      rows: [
        { label: 'Website', value: detailLink(profile.website) },
        { label: 'Careers page', value: detailLink(profile.careersPageUrl) },
        { label: 'Blog', value: detailLink(profile.blogUrl) },
        { label: 'Company video', value: detailLink(profile.companyVideoUrl) },
        { label: 'LinkedIn', value: detailLink(social.linkedin ?? profile.linkedinUrl) },
        { label: 'X (Twitter)', value: detailLink(social.twitter ?? profile.twitterUrl) },
        { label: 'Facebook', value: detailLink(social.facebook ?? profile.facebookUrl) },
        { label: 'Instagram', value: detailLink(social.instagram) },
        { label: 'YouTube', value: detailLink(social.youtube) },
        { label: 'Glassdoor', value: detailLink(social.glassdoor) },
      ],
    },
    {
      title: 'Address',
      rows: [
        { label: 'Address line 1', value: profile.addressLine1 },
        { label: 'Address line 2', value: profile.addressLine2 },
        { label: 'City', value: profile.city },
        { label: 'State', value: profile.state },
        { label: 'PIN code', value: profile.pincode },
        { label: 'Country', value: profile.country },
        { label: 'Headquarters', value: profile.headquarters },
        { label: 'Other locations', value: detailList(otherLocations) },
      ],
    },
    {
      title: 'Employer brand',
      rows: [
        { label: 'Why work for us', value: profile.whyWorkForUs, wide: true },
        { label: 'Diversity statement', value: profile.diversityStatement, wide: true },
        {
          label: 'Employee resource groups',
          value: detailList(profile.employeeResourceGroups),
          wide: true,
        },
        { label: 'CSR initiatives', value: profile.csrInitiatives, wide: true },
      ],
    },
    {
      title: 'What they offer',
      rows: offerRows.length ? offerRows : [{ label: 'Benefits & perks', value: null, wide: true }],
    },
  ];

  return (
    <DetailsCard
      title="Company details"
      icon={<ClipboardList className="h-5 w-5" />}
      description="Every field of the company profile. Empty fields say Not provided."
      groups={groups}
    />
  );
}
