/**
 * Public sanitisation pipeline.
 *
 * Every response from the public API namespace (`/api/v1/public/*`)
 * goes through these helpers to strip:
 *   - Direct contact fields (email, phone) on jobs.
 *   - Walk-in contact (person name + phone).
 *   - Internal moderation flags + audit fields.
 *   - Exact salary numbers when the job has `salaryDisclosed: false`.
 *
 * The shape is deliberately not the same as the auth-only endpoints —
 * we don't accept `?fields=` selectors here because the wrong field on
 * the wrong endpoint is a privacy bug. Sanitisation is hard-coded.
 */

interface SanitiseOptions {
  /**
   * Cap how many results a guest sees on the listing surface. Plans
   * the soft-wall after N=30 results.
   */
  guestResultCap?: number;
  /**
   * Whether the request was made by an authenticated user. Some fields
   * (like exact salary on opted-in jobs) become visible post-auth.
   */
  authenticated?: boolean;
}

/**
 * Sanitise a single job document for public consumption.
 * Always returns a new object; never mutates the input.
 */
export function sanitiseJobForPublic(job: any, opts: SanitiseOptions = {}): any {
  if (!job) return job;
  const {
    referenceCode: _referenceCode, // internal
    closedReason: _closedReason, // internal
    closedNote: _closedNote, // why staff took it down: the employer's only
    lastExpirationWarning: _lastExpirationWarning, // internal
    ...safe
  } = stripJobContacts(job);

  // Salary masking: when `salaryDisclosed === false`, replace exact
  // numbers with "Not disclosed". We still keep currency for sorting.
  if (job.salaryDisclosed === false) {
    safe.salaryMin = null;
    safe.salaryMax = null;
    safe.salaryNotDisclosed = true;
  }

  // Internal-only fields a curious caller might enumerate.
  delete safe.internalNotes;
  delete safe.moderationStatus;
  delete safe.moderationFlags;
  delete safe.applicationCount; // exposed via separate counter API if needed.

  // Authenticated users get the same sanitisation — privacy is privacy.
  // We expose only what's appropriate for any logged-in candidate.
  void opts;

  return maskConfidentialCompany(withoutExternalApplyUrl(safe));
}

/**
 * An external job is applied to through /go/job/{id}, which logs the click
 * and checks the job is still open; its raw apply link (often a paid
 * aggregator click) never leaves the server.
 */
function withoutExternalApplyUrl(job: any): any {
  if (job?.origin !== 'EXTERNAL' || !('externalApplyUrl' in job)) return job;
  const { externalApplyUrl: _externalApplyUrl, ...rest } = job;
  return rest;
}

/**
 * Remove every job-level contact field: the recruiter's email, phone, name and
 * designation, the walk-in coordinator, and the contact half of the legacy
 * `walkInDetails` JSON. Only the posting employer and admins see these. The
 * raw Call-HR switch goes too (payloads carry the derived `directHrContact`),
 * and so do the company's contact fields and switches when a query selected
 * them to derive the hiring team or recruiter contact.
 */
export function stripJobContacts(job: any): any {
  if (!job) return job;
  const {
    contactEmail: _contactEmail,
    contactPhone: _contactPhone,
    contactPerson: _contactPerson,
    contactPersonDesignation: _contactPersonDesignation,
    allowDirectHrContact: _allowDirectHrContact,
    walkInContactPerson: _walkInContactPerson,
    walkInContactPhone: _walkInContactPhone,
    walkInContactEmail: _walkInContactEmail,
    // The job's billing (services/job-credit.ts): internal, never public
    jobCreditAt: _jobCreditAt,
    paidUntil: _paidUntil,
    applicationCap: _applicationCap,
    ...safe
  } = job;
  if (safe.walkInDetails && typeof safe.walkInDetails === 'object') {
    const {
      contactPerson: _person,
      contactPhone: _phone,
      ...walkInDetails
    } = safe.walkInDetails as Record<string, unknown>;
    safe.walkInDetails = walkInDetails;
  }
  if (safe.company && typeof safe.company === 'object') {
    const {
      contactEmail: _companyEmail,
      contactPhone: _companyPhone,
      contactPersonName: _companyPerson,
      contactPersonDesignation: _companyDesignation,
      showHiringTeam: _showHiringTeam,
      shareContactWithShortlisted: _shareContact,
      openToVendors: _openToVendors,
      ...company
    } = safe.company as Record<string, unknown>;
    safe.company = company;
  }
  return safe;
}

/**
 * The contact channels an employer publishes for applicants, which a logged-in
 * candidate may see: the apply-by-email address on EMAIL-apply jobs and the
 * walk-in coordinator on walk-in jobs. Spread over a stripped job.
 */
export function candidateContactChannels(job: any): Record<string, unknown> {
  const channels: Record<string, unknown> = {};
  if (!job) return channels;
  if (job.applyMethod === 'EMAIL') channels.contactEmail = job.contactEmail;
  if (job.isWalkIn || job.applyMethod === 'WALK_IN') {
    channels.walkInContactPerson = job.walkInContactPerson;
    channels.walkInContactPhone = job.walkInContactPhone;
    if (job.walkInDetails) channels.walkInDetails = job.walkInDetails;
  }
  return channels;
}

/**
 * A job in a logged-in candidate's own lists (saved, applied, recommended):
 * contacts stripped except the published channels, and the employer masked on
 * confidential postings. Other fields are left as they are.
 */
export function sanitiseJobForCandidate(job: any): any {
  if (!job) return job;
  return maskUndisclosedSalary(
    maskConfidentialCompany(
      withoutExternalApplyUrl({ ...stripJobContacts(job), ...candidateContactChannels(job) })
    )
  );
}

/**
 * A job's pay as a candidate may see it (12 Nov 2026): when the employer
 * chose not to disclose it (`salaryDisclosed: false`), the numbers go and
 * `salaryNotDisclosed` says so, as `sanitiseJobForPublic` does for guests.
 * For what a signed-in candidate's own endpoints return: job search,
 * recommendations, saved and applied jobs, followed companies' jobs (the
 * search kept the numbers: it filters on them). Other jobs pass unchanged.
 */
export function maskUndisclosedSalary<T>(job: T): T {
  const row = job as unknown as Record<string, unknown> | null | undefined;
  if (!row || row.salaryDisclosed !== false) return job;
  return { ...row, salaryMin: null, salaryMax: null, salaryNotDisclosed: true } as unknown as T;
}

/** What a confidential posting shows in place of its employer. */
export const CONFIDENTIAL_COMPANY_NAME = 'Confidential Company';
const CONFIDENTIAL_COMPANY = {
  companyName: CONFIDENTIAL_COMPANY_NAME,
  logo: null,
  isVerified: false,
};

declare const candidateSafe: unique symbol;

/**
 * A company name a candidate may be shown for a job: `companyNameForCandidate`
 * is the only way to make one. The notices to candidates
 * (notification.service.ts) take this instead of a string, so a job's own
 * `company.companyName`, which a confidential posting must never reveal,
 * doesn't compile there.
 */
export type CandidateCompanyName = string & { readonly [candidateSafe]: true };

/**
 * The company to name to a candidate about a job (22 Dec 2026): "Confidential
 * Company" for a confidential posting, else the job's company, else
 * `fallback`. For everything sent to candidates about one job: match alerts,
 * digests, and application, closing and shortlisting notices. The lists and
 * pages go through `sanitiseJobForCandidate`; the notices didn't, and sent
 * the real name. `isConfidential` is required, so a query that forgot to
 * select it doesn't compile either.
 */
export function companyNameForCandidate(
  job: {
    isConfidential: boolean | null;
    company?: { companyName?: string | null } | null;
  },
  fallback = 'the company'
): CandidateCompanyName {
  const name = job.isConfidential
    ? CONFIDENTIAL_COMPANY_NAME
    : job.company?.companyName?.trim() || fallback;
  return name as CandidateCompanyName;
}

/**
 * A confidential posting hides its employer, so drop everything that names or
 * links to the company: the company record and id, who posted it, the
 * flattened search-index fields, the client company, and any search highlight
 * on the company name. Non-confidential jobs are returned unchanged.
 */
export function maskConfidentialCompany(job: any): any {
  if (!job?.isConfidential) return job;
  const {
    companyId: _companyId,
    createdById: _createdById,
    companyName: _companyName,
    companyLogo: _companyLogo,
    companyIndustry: _companyIndustry,
    companyIsVerified: _companyIsVerified,
    companyType: _companyType,
    companySize: _companySize,
    clientCompanyName: _clientCompanyName,
    ...masked
  } = job;
  masked.company = { ...CONFIDENTIAL_COMPANY };
  if (masked._highlight) {
    // The marked names would say who it is
    const {
      companyName: _highlighted,
      clientCompanyName: _highlightedClient,
      ...highlight
    } = masked._highlight;
    masked._highlight = highlight;
  }
  return masked;
}

/**
 * Whether a company's cover is the pattern the jobs engine drew for it, from
 * its logo's colours or its name (ingest/companies/branding.ts: `externalBranding.
 * cover.kind` 'generated'), and still the cover: one the employer uploaded
 * since has another address. A drawn cover is decoration: no alt text, and
 * not a picture to list for image search (4 Dec 2026).
 */
export function isDrawnCover(coverImage: unknown, externalBranding: unknown): boolean {
  if (typeof coverImage !== 'string' || !coverImage) return false;
  const cover =
    externalBranding && typeof externalBranding === 'object'
      ? (externalBranding as { cover?: { kind?: unknown; publicId?: unknown } | null }).cover
      : null;
  if (cover?.kind !== 'generated') return false;
  return typeof cover.publicId === 'string' && cover.publicId
    ? coverImage.includes(cover.publicId)
    : true;
}

/**
 * Sanitise a single company document for public consumption.
 * Strips employer-internal fields that aren't suitable for the public
 * directory. The auth-gated `/employer/profile` endpoint returns
 * everything; this trimmed view is what guests see on /companies/{slug}.
 * `coverDrawn` says when the cover is a drawn pattern (isDrawnCover).
 */
export function sanitiseCompanyForPublic(company: any): any {
  if (!company) return company;
  const {
    contactEmail: _contactEmail,
    contactPhone: _contactPhone,
    contactPersonName: _contactPersonName,
    contactPersonDesignation: _contactPersonDesignation,
    gstNumber: _gst,
    cinNumber: _cin,
    panNumber: _pan,
    llpinNumber: _llpin,
    tanNumber: _tan,
    notificationPreferences: _notif,
    defaultBillingAddressId: _addr,
    // The employer's Vendor Connect marketplace setting (22 Nov 2026)
    openToVendors: _openToVendors,
    // Company integrity: a hold, its reason and who set it are between the
    // company and the reviewers
    integrityStatus: _integrity,
    integrityReason: _integrityReason,
    integrityUpdatedAt: _integrityAt,
    integrityUpdatedBy: _integrityBy,
    integrityPrevPublic: _integrityPrev,
    // Where the external jobs engine got the logo, its record ids, and the
    // super-admin who removed or replaced an image (ingest/companies/branding.ts)
    externalBranding: _branding,
    // The street address and its exact map point (12 Nov 2026): the page
    // shows the city, state and headquarters, never these, and the older
    // GET /employers/:id/public leaves them out on purpose
    addressLine1: _addressLine1,
    addressLine2: _addressLine2,
    pincode: _pincode,
    latitude: _latitude,
    longitude: _longitude,
    ...safe
  } = company;
  return 'coverImage' in company
    ? { ...safe, coverDrawn: isDrawnCover(company.coverImage, company.externalBranding) }
    : safe;
}

/**
 * Whether a search goes past the guest cap freely (owner decision, 5 Dec
 * 2026): a signed-in visitor's, a server render's, and anyone's browsing, so
 * a list, a city or role page and a company's jobs page through to the end
 * for every visitor and search engine alike. Only a guest's search by words
 * (`query`) keeps the sign-in wall: those pages are never indexed, so what a
 * guest sees there needn't match what a crawler sees. The wall stopped every
 * guest list at 30 results before, which left page 3 on unreachable.
 *
 * The agent search's one page too (owner decision, 11 Dec 2026): an AI agent
 * can't sign in, so the wall only cut its answers short, and every job it is
 * given is one a signed-out visitor can open (public-jobs.service agentSearch).
 */
export function guestCapExempt(input: {
  authenticated?: boolean;
  serverRender?: boolean;
  agentSearch?: boolean;
  query?: string;
}): boolean {
  return Boolean(
    input.authenticated || input.serverRender || input.agentSearch || !input.query?.trim()
  );
}

/**
 * Apply the guest result cap on a paginated response. When the user is
 * unauthenticated and the requested page or total exceeds the cap, we
 * trim the items + signal the soft-wall via `loginRequired: true`.
 * `totalMatching` keeps what a signed-in visitor would find, for the prompt's "N more":
 * `total` stops at the cap because that is all a guest can page through.
 * Callers pass `authenticated: guestCapExempt(input)`.
 */
export function applyGuestResultCap<T>(
  items: T[],
  pagination: { page: number; limit: number; total: number },
  opts: SanitiseOptions = {}
): {
  items: T[];
  pagination: typeof pagination & {
    cap?: number;
    loginRequired?: boolean;
    totalMatching?: number;
  };
} {
  if (opts.authenticated || !opts.guestResultCap) {
    return { items, pagination };
  }
  const cap = opts.guestResultCap;
  const cappedTotal = Math.min(pagination.total, cap);
  const itemsAtCap = items.slice(0, Math.max(0, cap - (pagination.page - 1) * pagination.limit));
  return {
    items: itemsAtCap,
    pagination: {
      ...pagination,
      total: cappedTotal,
      cap,
      loginRequired: pagination.total > cap,
      totalMatching: pagination.total,
    },
  };
}
