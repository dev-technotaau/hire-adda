import type { Prisma } from '@prisma/client';
import {
  type BenefitItem,
  benefitNames,
  cleanBenefitItems,
  foldLegacyBenefits,
  jobCompanyBenefitItems,
  jobOwnBenefitItems,
} from './benefits-catalog';

/**
 * A job's offer kept in step (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md
 * section 5). `benefitItems` is the list. Around it:
 *
 * - `jobPerks` keeps the list's names, for API and webhook users who read it;
 * - `accommodationProvided` and `relocationAssistance`, which search and its
 *   filters read, follow the list's "Accommodation provided" and "Relocation
 *   assistance" items (the forms' two tick boxes became those items);
 * - an older caller that sends only perks, or only those two switches, has
 *   the list follow instead: perks folded in by their spelling, a switch
 *   turned on adding its item and turned off taking it away.
 *
 * Called on the data a create or an edit writes, after the typed values are
 * put in their lists' spelling. `current` is the job as it is (an edit that
 * sends no list); for a new job, nothing.
 */
const ACCOMMODATION = 'accommodation';
const RELOCATION = 'relocation_assistance';

export interface JobOfferNow {
  benefitItems: unknown;
  jobPerks: string[];
  accommodationProvided: boolean | null;
  relocationAssistance: boolean | null;
}

/** The fields a job's offer is read from, for an edit that needs it */
export const JOB_OFFER_SELECT = {
  benefitItems: true,
  jobPerks: true,
  accommodationProvided: true,
  relocationAssistance: true,
} satisfies Prisma.JobPostSelect;

/** Whether the data touches the job's offer at all */
export function touchesJobOffer(data: Record<string, unknown>): boolean {
  return (
    data.benefitItems !== undefined ||
    data.jobPerks !== undefined ||
    typeof data.accommodationProvided === 'boolean' ||
    typeof data.relocationAssistance === 'boolean'
  );
}

/** Whether an edit needs the job's current offer to keep it in step */
export function jobOfferNeedsCurrent(data: Record<string, unknown>): boolean {
  return touchesJobOffer(data) && data.benefitItems === undefined;
}

export function syncJobOffer(data: Record<string, any>, current?: JobOfferNow | null): void {
  if (!touchesJobOffer(data)) return;
  const sentList = data.benefitItems !== undefined;
  const accommodation =
    typeof data.accommodationProvided === 'boolean' ? data.accommodationProvided : undefined;
  const relocation =
    typeof data.relocationAssistance === 'boolean' ? data.relocationAssistance : undefined;

  let items: BenefitItem[];
  if (sentList) {
    items = cleanBenefitItems(data.benefitItems, { forJob: true });
  } else if (data.jobPerks !== undefined) {
    // An older caller's perks: the list they mean, keeping the two items the
    // job had (the forms kept those as tick boxes, not perks)
    items = foldLegacyBenefits(data.jobPerks, null, { forJob: true });
    const had = current ? jobOwnBenefitItems(current) : [];
    for (const key of [ACCOMMODATION, RELOCATION]) {
      const keep = had.find((i) => i.key === key);
      if (keep && !items.some((i) => i.key === key)) items.push(keep);
    }
  } else {
    // The job's list as it is (its old perks and switches, if it has none yet)
    items = current ? jobOwnBenefitItems(current) : [];
  }

  // A switch the caller turned on adds its item; turned off (with no list
  // sent, which decides by itself) takes it away
  const setItem = (key: string, on: boolean | undefined) => {
    if (on === undefined) return;
    const has = items.some((i) => i.key === key);
    if (on && !has) items.push({ key });
    if (!on && has && !sentList) items = items.filter((i) => i.key !== key);
  };
  setItem(ACCOMMODATION, accommodation);
  setItem(RELOCATION, relocation);
  items = cleanBenefitItems(items, { forJob: true });

  data.benefitItems = items as unknown as Prisma.InputJsonValue;
  data.jobPerks = benefitNames(items);
  data.accommodationProvided = items.some((i) => i.key === ACCOMMODATION);
  data.relocationAssistance = items.some((i) => i.key === RELOCATION);
}

/** The company fields a job page reads its company's offer from */
export const COMPANY_OFFER_SELECT = {
  benefitItems: true,
  benefits: true,
  structuredPerks: true,
} satisfies Prisma.CompanyProfileSelect;

/**
 * A job as its pages show it (28 Nov 2026): `companyBenefitItems`, the
 * company's items the job shows after its own ("Also at {Company}"; none on
 * a confidential or client job, never a work mode), and the company's raw
 * benefit fields taken off its `company`, so no job payload carries them.
 */
export function withCompanyOffer<T extends Record<string, any>>(
  job: T
): T & { companyBenefitItems: BenefitItem[] } {
  const company = job.company && typeof job.company === 'object' ? job.company : null;
  const companyBenefitItems = jobCompanyBenefitItems(job, company);
  if (!company) return { ...job, companyBenefitItems };
  const {
    benefitItems: _benefitItems,
    benefits: _benefits,
    structuredPerks: _structuredPerks,
    ...shown
  } = company;
  return { ...job, company: shown, companyBenefitItems };
}
