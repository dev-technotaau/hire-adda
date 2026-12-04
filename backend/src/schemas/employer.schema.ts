import { z } from 'zod';
import { digestPrefsShape } from './digest-prefs.schema';
import { CompanyType, AccountType, HiringType } from '@prisma/client';
import { CURRENCY_CODES } from '../constants';
import { POSTAL_CODE_PATTERN, isValidPincodeFor } from '../utils/country';
import { companyBenefitItemsSchema } from './benefits.schema';

export const updateCompanyProfileSchema = z.object({
  body: z
    .object({
      // Account Classification
      accountType: z.nativeEnum(AccountType, { error: 'Invalid account type' }).optional(),
      hiringType: z.nativeEnum(HiringType, { error: 'Invalid hiring type' }).optional(),
      // The onboarding wizard's last save (22 Nov 2026): its Finish, or
      // "Skip for now". Kept on the company as onboardingCompletedAt or
      // onboardingSkippedAt, so every browser knows; never a column itself.
      onboarding: z.enum(['completed', 'skipped']).optional(),
      // Identity
      companyName: z.string().min(1).max(200).optional(),
      companyType: z.nativeEnum(CompanyType, { error: 'Invalid company type' }).optional(),
      tagline: z.string().max(300).optional(),
      industry: z.string().optional(),
      subIndustry: z.string().max(200).optional(),
      specialties: z.array(z.string().max(200)).optional(),
      companySize: z.string().optional(),
      description: z.string().max(5000).optional(),
      whyWorkForUs: z.string().max(5000).optional(),
      website: z.string().url().optional().or(z.literal('')),
      careersPageUrl: z.string().url().or(z.literal('')).optional(),
      blogUrl: z.string().url().or(z.literal('')).optional(),
      companyVideoUrl: z.string().url().or(z.literal('')).optional(),
      foundedYear: z.number().int().min(1800).max(new Date().getFullYear()).optional(),
      parentCompany: z.string().max(200).optional(),
      stockTicker: z.string().max(20).optional(),

      // Company integrity: the companies (and protected names) the owner
      // confirmed are a different business, answering a 409
      // COMPANY_IDENTITY_CONFLICT (services/company-identity.service.ts)
      identityAcknowledged: z.array(z.string().max(80)).max(20).optional(),

      // Registration Numbers (India). The GSTIN's shape and check character
      // are checked by the service, which also normalises it.
      gstNumber: z.string().max(30).optional(),
      cinNumber: z
        .string()
        .regex(/^[A-Z]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/, 'Invalid CIN format')
        .optional()
        .or(z.literal('')),
      panNumber: z
        .string()
        .regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Invalid PAN format')
        .optional()
        .or(z.literal('')),
      llpinNumber: z
        .string()
        .regex(/^[A-Z]{3}-\d{4}$/, 'Invalid LLPIN format')
        .optional()
        .or(z.literal('')),
      tanNumber: z
        .string()
        .regex(/^[A-Z]{4}\d{5}[A-Z]$/, 'Invalid TAN format')
        .optional()
        .or(z.literal('')),

      // Funding
      fundingStage: z
        .enum([
          'BOOTSTRAPPED',
          'SEED',
          'SERIES_A',
          'SERIES_B',
          'SERIES_C',
          'SERIES_D_PLUS',
          'PRE_IPO',
          'PUBLIC',
          'ACQUIRED',
          'NOT_APPLICABLE',
        ])
        .optional(),
      totalFundingRaised: z.string().max(100).optional(),
      totalFundingRaisedAmount: z.coerce.number().nonnegative().optional(),
      fundingCurrency: z.enum(CURRENCY_CODES).optional().or(z.literal('')),
      investors: z.array(z.string().max(200)).optional(),

      // Details
      employeeCount: z.number().int().min(1).optional(),
      numberOfOffices: z.number().int().min(1).optional(),
      annualRevenueRange: z.string().optional(),
      techStack: z.array(z.string()).optional(),

      // Products & Services
      productsServices: z.array(z.string().max(200)).optional(),

      // Culture & Policies
      companyCulture: z.string().max(5000).optional(),
      missionStatement: z.string().max(2000).optional(),
      visionStatement: z.string().max(2000).optional(),
      diversityStatement: z.string().max(2000).optional(),
      coreValues: z.array(z.string().max(100)).optional(),
      employeeResourceGroups: z.array(z.string().max(200)).optional(),
      csrInitiatives: z.string().max(5000).optional(),
      interviewProcess: z.string().max(5000).optional(),
      // What the company offers, from the catalogue (28 Nov 2026,
      // benefits.schema.ts). The old chips and perks by category stay for
      // older callers; the page shows the list once there is one.
      benefitItems: companyBenefitItemsSchema.optional(),
      benefits: z.array(z.string()).optional(),
      structuredPerks: z
        .array(
          z.object({
            category: z.string().min(1),
            perks: z.array(z.string()),
          })
        )
        .optional(),
      workplacePolicies: z
        .array(
          z.object({
            title: z.string().min(1),
            description: z.string().optional(),
          })
        )
        .optional(),
      awardsRecognitions: z
        .array(
          z.object({
            title: z.string().min(1),
            year: z.number().int().optional(),
            issuingOrg: z.string().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),

      // People & Media
      leadershipTeam: z
        .array(
          z.object({
            name: z.string(),
            designation: z.string(),
            linkedinUrl: z.string().url().or(z.literal('')).optional(),
            imageUrl: z.string().url().or(z.literal('')).optional(),
            bio: z.string().max(1000).optional(),
          })
        )
        .optional(),
      employeeTestimonials: z
        .array(
          z.object({
            name: z.string(),
            designation: z.string().optional(),
            department: z.string().optional(),
            quote: z.string().max(2000),
            imageUrl: z.string().url().or(z.literal('')).optional(),
          })
        )
        .optional(),
      // A save may reorder, re-caption or drop the photos the company has;
      // a new one comes in through POST /employers/me/office-photos only
      // (company-office-photos.service officePhotosFromProfileSave)
      officePhotos: z
        .array(
          z.object({
            id: z.string().max(100).optional(),
            url: z.string().url(),
            caption: z.string().max(200).optional(),
            location: z.string().max(200).optional(),
            uploadedAt: z.string().max(40).optional(),
          })
        )
        .optional(),

      // Social & Contact
      socialLinks: z
        .object({
          linkedin: z.string().optional(),
          twitter: z.string().optional(),
          facebook: z.string().optional(),
          instagram: z.string().optional(),
          youtube: z.string().url().or(z.literal('')).optional(),
          glassdoor: z.string().url().or(z.literal('')).optional(),
        })
        .optional(),
      contactEmail: z.string().email().optional().or(z.literal('')),
      contactPhone: z.string().optional(),
      contactPersonName: z.string().max(200).optional(),
      contactPersonDesignation: z.string().max(200).optional(),
      // Where candidates may see the contact — see recruiter-contact.service.
      showHiringTeam: z.boolean().optional(),
      shareContactWithShortlisted: z.boolean().optional(),
      // Vendor Connect's employer marketplace (22 Nov 2026): off leaves it
      openToVendors: z.boolean().optional(),

      // Settings → Privacy, "Show company profile": the company's page, its
      // place in the directory and in company search (CompanyProfile
      // publicSearchable, written by employer.service, which keeps a review
      // hold's hiding in place). Not `publicSearchable` itself, so a form
      // that sends back the profile it loaded can't change it.
      showCompanyProfile: z.boolean().optional(),

      // Notification Preferences
      notificationPreferences: z
        .object({
          emailApplications: z.boolean().optional(),
          emailMessages: z.boolean().optional(),
          emailMarketing: z.boolean().optional(),
          smsAlerts: z.boolean().optional(),
          whatsappNotifications: z.boolean().optional(),
          inAppNotifications: z.boolean().optional(),
          fcmNotifications: z.boolean().optional(),
          webPushNotifications: z.boolean().optional(),
          weeklyDigest: z.boolean().optional(),
          // Per-category cadence + quiet hours for the recurring digests.
          ...digestPrefsShape,
        })
        .optional(),

      // Locations
      headquarters: z.string().optional(),
      locations: z.array(z.string()).optional(),

      // Address
      addressLine1: z.string().max(200).optional(),
      addressLine2: z.string().max(200).optional(),
      city: z.string().max(100).optional(),
      state: z.string().max(100).optional(),
      // 6 digits in India: checked with the country, below
      pincode: z
        .string()
        .regex(POSTAL_CODE_PATTERN, 'Enter a valid pincode or postal code')
        .optional()
        .or(z.literal('')),
      country: z.string().max(100).optional(),
    })
    // An Indian address (or one with no country) takes a 6-digit pincode;
    // another country's postal code is its own format
    .refine((data) => !data.pincode || isValidPincodeFor(data.pincode, data.country), {
      message: 'Pincode must be 6 digits',
      path: ['pincode'],
    }),
});

export type UpdateCompanyProfileInput = z.infer<typeof updateCompanyProfileSchema>['body'];

// ── Office photos (12 Nov 2026, services/company-office-photos.service.ts) ──

const officePhotoText = (label: string) =>
  z
    .string()
    .max(200, `The ${label} can be at most 200 characters`)
    .optional()
    .or(z.literal(''))
    .nullable();

const officePhotoId = z.string().trim().min(1).max(100);

/** POST …/office-photos: multipart, the file in `photo`, these as text fields */
export const addOfficePhotoSchema = z.object({
  body: z.object({
    caption: officePhotoText('caption'),
    location: officePhotoText('place'),
  }),
});

/** PATCH …/office-photos/:photoId: a caption or place to set (empty clears it) */
export const updateOfficePhotoSchema = z.object({
  params: z.object({ photoId: officePhotoId }),
  body: z
    .object({
      caption: officePhotoText('caption'),
      location: officePhotoText('place'),
    })
    .refine((b) => b.caption !== undefined || b.location !== undefined, {
      message: 'Send a caption or a place to change',
    }),
});

/** PATCH …/office-photos/order: every photo's id, in the order to show them */
export const reorderOfficePhotosSchema = z.object({
  body: z.object({ ids: z.array(officePhotoId).min(1).max(50) }),
});

/** DELETE …/office-photos/:photoId */
export const officePhotoParamsSchema = z.object({
  params: z.object({ photoId: officePhotoId }),
});
