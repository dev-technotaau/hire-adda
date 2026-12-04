import type { CompanyProfile, FundingStage, UpdateCompanyRequest } from '@/types/employer';
import { formatCompactCurrency } from '@/lib/currency';
import { companyBenefitItems } from '@/lib/benefits-catalog';
import {
  gstinEmbedsPan,
  isValidCin,
  isValidGstin,
  isValidLlpin,
  isValidTan,
  panTypeProblem,
} from '@/lib/legal-ids';

/**
 * The company profile editor's form, its Legal checks and what saving it
 * sends. Shared by the employer's own company profile page and the staff
 * editor (super-admin/users/[id]/company-profile), so both edit every field
 * the same way.
 */

/** The form for a saved company profile: every field the profile page edits. */
export function companyProfileToForm(company: CompanyProfile): UpdateCompanyRequest {
  return {
    accountType: company.accountType || undefined,
    hiringType: company.hiringType || undefined,
    companyName: company.companyName || '',
    companyType: company.companyType || undefined,
    tagline: company.tagline || '',
    industry: company.industry || '',
    subIndustry: company.subIndustry || '',
    specialties: company.specialties || [],
    companySize: company.companySize || '',
    employeeCount: company.employeeCount || undefined,
    numberOfOffices: company.numberOfOffices || undefined,
    description: company.description || '',
    whyWorkForUs: company.whyWorkForUs || '',
    website: company.website || '',
    careersPageUrl: company.careersPageUrl || '',
    blogUrl: company.blogUrl || '',
    companyVideoUrl: company.companyVideoUrl || '',
    foundedYear: company.foundedYear || undefined,
    parentCompany: company.parentCompany || '',
    stockTicker: company.stockTicker || '',
    gstNumber: company.gstNumber || '',
    cinNumber: company.cinNumber || '',
    panNumber: company.panNumber || '',
    llpinNumber: company.llpinNumber || '',
    tanNumber: company.tanNumber || '',
    annualRevenueRange: company.annualRevenueRange || '',
    fundingStage: (company.fundingStage || undefined) as FundingStage | undefined,
    totalFundingRaised: company.totalFundingRaised || '',
    totalFundingRaisedAmount:
      company.totalFundingRaisedAmount != null
        ? Number(company.totalFundingRaisedAmount)
        : undefined,
    fundingCurrency: company.fundingCurrency || 'INR',
    investors: company.investors || [],
    productsServices: company.productsServices || [],
    techStack: company.techStack || [],
    companyCulture: company.companyCulture || '',
    missionStatement: company.missionStatement || '',
    visionStatement: company.visionStatement || '',
    coreValues: company.coreValues || [],
    diversityStatement: company.diversityStatement || '',
    employeeResourceGroups: company.employeeResourceGroups || [],
    csrInitiatives: company.csrInitiatives || '',
    benefits: company.benefits || [],
    structuredPerks:
      (company.structuredPerks as Array<{ category: string; perks: string[] }>) || [],
    // What the company offers (28 Nov 2026): its list, else what it typed
    // before the catalogue (chips, perks by category), folded in by spelling
    benefitItems: companyBenefitItems(company),
    // Backend stores as Array<{ title, description }> — convert to Record for UI
    workplacePolicies: Array.isArray(company.workplacePolicies)
      ? Object.fromEntries(
          (company.workplacePolicies as Array<{ title: string; description?: string }>).map((p) => [
            p.title,
            p.description || '',
          ]),
        )
      : company.workplacePolicies || {},
    interviewProcess: company.interviewProcess || '',
    // Backend uses 'issuingOrg' — convert to 'issuer' for UI
    awardsRecognitions: (company.awardsRecognitions || []).map((a: Record<string, unknown>) => ({
      title: (a.title as string) || '',
      year: a.year as number | undefined,
      issuer: (a.issuingOrg as string) || (a.issuer as string) || '',
    })),
    leadershipTeam: company.leadershipTeam || [],
    employeeTestimonials: company.employeeTestimonials || [],
    socialLinks: company.socialLinks || {
      linkedin: '',
      twitter: '',
      facebook: '',
      instagram: '',
      youtube: '',
      glassdoor: '',
    },
    contactEmail: company.contactEmail || '',
    contactPhone: company.contactPhone || '',
    contactPersonName: company.contactPersonName || '',
    contactPersonDesignation: company.contactPersonDesignation || '',
    showHiringTeam: company.showHiringTeam ?? true,
    shareContactWithShortlisted: company.shareContactWithShortlisted ?? true,
    // Vendor Connect's employer marketplace (22 Nov 2026); on unless turned off
    openToVendors: company.openToVendors ?? true,
    addressLine1: company.addressLine1 || '',
    addressLine2: company.addressLine2 || '',
    city: company.city || '',
    state: company.state || '',
    pincode: company.pincode || '',
    country: company.country || 'India',
    headquarters: company.headquarters || '',
    locations: company.locations || [],
  };
}

/**
 * The first Legal-section problem a save is refused for (PAN, GSTIN, CIN,
 * LLPIN, TAN, and whose PAN it is), or null.
 */
export function companyLegalProblem(form: UpdateCompanyRequest): string | null {
  // PAN is mandatory for every employer (both account types) — same
  // rule the onboarding wizard enforces. Gating the save also walks
  // legacy employers (onboarded before PAN was required) to the Legal
  // section the next time they edit their profile.
  const pan = (form.panNumber || '').trim();
  if (!pan || !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    return pan ? 'Enter a valid PAN (10 characters, e.g. AAAAA1234A)' : 'PAN number is required';
  }

  // GST/CIN are optional, but if provided they must be valid - and a
  // GSTIN must embed the PAN (chars 3-12 are the PAN by spec).
  // Company-only: the fields are hidden for individuals, so legacy
  // junk on an individual row must not block a save they cannot fix.
  if (form.accountType !== 'INDIVIDUAL') {
    const gst = (form.gstNumber || '').trim();
    if (gst && !isValidGstin(gst)) {
      return 'Enter a valid 15-character GSTIN (e.g. 22AAAAA0000A1Z5)';
    }
    if (gst && !gstinEmbedsPan(gst, pan)) {
      return 'GSTIN does not match your PAN - characters 3-12 of a GSTIN are the PAN';
    }
    const cin = (form.cinNumber || '').trim();
    if (cin && !isValidCin(cin)) {
      return 'Enter a valid 21-character CIN (e.g. U12345MH2020PTC123456)';
    }
    const llpin = (form.llpinNumber || '').trim();
    if (llpin && !isValidLlpin(llpin)) {
      return 'Enter a valid LLPIN (e.g. AAB-1234)';
    }
  }

  // Who holds the PAN fits the account: an individual's is personal, a
  // company with a CIN has a company PAN, an LLP a firm's. The API checks
  // it too (when one of these changes).
  const individual = form.accountType === 'INDIVIDUAL';
  const panType = panTypeProblem({
    pan,
    accountType: form.accountType,
    cin: individual ? '' : form.cinNumber || '',
    llpin: individual ? '' : form.llpinNumber || '',
  });
  if (panType) {
    return panType;
  }

  // TAN applies to both account types (any TDS deductor).
  const tan = (form.tanNumber || '').trim();
  if (tan && !isValidTan(tan)) {
    return 'Enter a valid 10-character TAN (e.g. DELM12345B)';
  }
  return null;
}

/** What a save sends for the form: the shapes the API stores (the form keeps the UI's). */
export function companyProfilePayload(form: UpdateCompanyRequest): UpdateCompanyRequest {
  // Transform fields to match backend schema before sending
  const { workplacePolicies, awardsRecognitions, structuredPerks, ...rest } = form;

  const payload = {
    ...rest,
    // Structured funding entered? Refresh the legacy display string so
    // every read site (company page, preview, super-admin) stays
    // correct without knowing about the structured columns.
    ...(rest.totalFundingRaisedAmount != null
      ? {
          totalFundingRaised: formatCompactCurrency(
            rest.totalFundingRaisedAmount,
            rest.fundingCurrency || 'INR',
          ),
        }
      : {}),
    // Filter out empty categories
    structuredPerks: structuredPerks?.length
      ? structuredPerks.filter((p) => p.category.trim())
      : undefined,
    // Backend expects Array<{ title, description }> not Record<string, string>
    workplacePolicies: workplacePolicies
      ? Object.entries(workplacePolicies as Record<string, string>)
          .filter(([, desc]) => desc.trim())
          .map(([title, description]) => ({ title, description }))
      : undefined,
    // Backend uses 'issuingOrg', frontend uses 'issuer'
    awardsRecognitions: awardsRecognitions?.length
      ? awardsRecognitions
          .filter((a) => a.title.trim())
          .map(({ issuer, ...award }) => ({
            ...award,
            issuingOrg: issuer || undefined,
          }))
      : undefined,
  };
  return payload as UpdateCompanyRequest;
}
