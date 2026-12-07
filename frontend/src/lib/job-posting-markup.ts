/**
 * The JobPosting markup a public job page carries (lib/json-ld.ts
 * jobPostingSchema), from what the job API returns.
 *
 * Every native job with an employer it can name, and a job from another
 * source only when its SEO mode is INDEX_MARKUP (its page shows the whole
 * posting: the employer consented, or an official notice without a fee) and
 * it isn't soft-hidden. Never Hire Adda standing in for an employer we can't
 * name. A job whose page shows only an excerpt carries none: Google wants the
 * whole posting in the markup, as the page shows it.
 *
 * @see https://developers.google.com/search/docs/appearance/structured-data/job-posting
 */
import {
  credentialCategoryFor,
  employmentTypeFor,
  type JobLocation,
  type JobPostingInput,
} from '@/lib/json-ld';
import { formattableCurrency } from '@/lib/currency';
import { jobPostedAt } from '@/lib/utils';
import type { PublicJobDetailResult } from '@/services/public-jobs.service';
import { alsoAtCompany, benefitName, jobOwnBenefitItems } from '@/lib/benefits-catalog';

type PublicJob = PublicJobDetailResult['job'];

const UNIT_OF: Record<string, 'YEAR' | 'MONTH' | 'HOUR'> = {
  ANNUAL: 'YEAR',
  MONTHLY: 'MONTH',
  HOURLY: 'HOUR',
};

/** Words that name no town: never an address's locality. */
const NO_TOWN = /^(india|pan[\s-]?india|anywhere|multiple|various|remote)\b/i;

/** A positive amount, or undefined (the API sends Decimal salaries as strings). */
function amount(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * One address per city the job names. A remote job with no city has none (it
 * says TELECOMMUTE instead), and "India" or "Remote" is never a town.
 */
function jobLocations(job: PublicJob, remote: boolean): JobLocation[] {
  // An API from before `places`: the job's own words, as the page always had them.
  if (!job.places) {
    return [
      {
        addressLocality: job.location,
        addressRegion: job.region ?? undefined,
        addressCountry: 'IN',
      },
    ];
  }
  const cities = job.places.filter((p) => p.city);
  if (cities.length > 0) {
    return cities.map((p) => ({
      addressLocality: p.city as string,
      ...(p.state ? { addressRegion: p.state } : {}),
      addressCountry: 'IN',
    }));
  }
  if (remote) return [];
  const state = job.places.find((p) => p.state)?.state;
  const own = job.location?.trim();
  return [
    {
      ...(own && !NO_TOWN.test(own) ? { addressLocality: own } : {}),
      ...(state ? { addressRegion: state } : {}),
      addressCountry: 'IN',
    },
  ];
}

/**
 * Months of experience the job asks for. 0 only when the job says so (a range,
 * or a fresher's job): it's also what a form left blank stores.
 */
function experienceOf(job: PublicJob): JobPostingInput['experienceRequirements'] {
  if (job.experienceKnown === false || job.external?.experienceKnown === false) return undefined;
  const min = Number(job.experienceMin ?? 0);
  if (min > 0) return { monthsOfExperience: min * 12 };
  const stated =
    (job.experienceMax !== null && job.experienceMax !== undefined) ||
    job.experienceLevel === 'FRESHER';
  return stated ? { monthsOfExperience: 0 } : undefined;
}

/** A disclosed salary: a range, or the one figure given. */
function salaryOf(job: PublicJob): JobPostingInput['baseSalary'] {
  if (job.salaryDisclosed === false || job.salaryNotDisclosed) return undefined;
  const min = amount(job.salaryMin);
  const max = amount(job.salaryMax);
  if (min === undefined && max === undefined) return undefined;
  // A currency that isn't a real code would make the markup invalid: no salary then
  const currency = job.currency ? formattableCurrency(job.currency) : 'INR';
  if (!currency) return undefined;
  return {
    currency,
    min,
    max,
    unitText: UNIT_OF[job.salaryType ?? ''] ?? 'YEAR',
  };
}

/** The job page's JobPosting input, or null when the page carries no JobPosting. */
export function jobPostingInputFor(job: PublicJob, url: string): JobPostingInput | null {
  const external = job.external ?? null;
  const employer = job.company?.companyName;
  if (!employer) return null;
  if (external && (external.seoMode !== 'INDEX_MARKUP' || external.softHidden)) return null;

  const remote = job.workMode === 'REMOTE' || Boolean(job.isRemote);
  const locations = jobLocations(job, remote);
  const credential = credentialCategoryFor(job.educationRequired);
  const skills = (job.skillsRequired ?? []).filter((s) => typeof s === 'string' && s.trim());
  const openings = Number(job.numberOfOpenings ?? 0);
  // What it offers (28 Nov 2026): a job posted here; an imported one carries
  // none of our markup's extras (docs/benefits-and-job-fields/PLAN.md section 5)
  const own = external ? [] : jobOwnBenefitItems(job);
  const offered = external
    ? []
    : [...own, ...alsoAtCompany(job, own, job.companyBenefitItems ?? [])];
  return {
    url,
    title: job.title,
    description: job.description ?? '',
    // When it was posted (at its source for an external job): Google for Jobs
    // ranks and labels by this.
    datePosted: jobPostedAt(job),
    // The real deadline; for a job from another source, else the longest its
    // source lets it stay listed (always set).
    validThrough: job.applicationDeadline ?? job.expiresAt ?? external?.validThrough ?? undefined,
    employmentType:
      external && external.jobTypeKnown === false
        ? undefined
        : (employmentTypeFor(job.type) ?? 'FULL_TIME'),
    hiringOrganization: {
      name: employer,
      // Not a hidden company's page (its owner hid it, or it's under review)
      url:
        job.company?.slug && job.company.publicSearchable !== false
          ? `/companies/${job.company.slug}`
          : undefined,
      logo: job.company?.logo ?? undefined,
      sameAs: job.company?.website ? [job.company.website] : undefined,
    },
    ...(locations.length > 0 ? { jobLocation: locations } : {}),
    ...(remote
      ? {
          jobLocationType: 'TELECOMMUTE' as const,
          applicantLocationRequirements: [{ name: 'India' }],
        }
      : {}),
    baseSalary: salaryOf(job),
    experienceRequirements: experienceOf(job),
    ...(credential ? { educationRequirements: { credentialCategory: credential } } : {}),
    // Applied to here (in-platform), or on the employer's site or by mail.
    directApply: external ? false : (job.applyMethod ?? 'IN_PLATFORM') === 'IN_PLATFORM',
    // The posting's id: at its source for a job from another source, ours for one posted here.
    ...(external
      ? external.identifier
        ? { identifier: { name: employer, value: external.identifier } }
        : {}
      : { identifier: { name: employer, value: job.id } }),
    ...(skills.length > 0 ? { skills } : {}),
    ...(job.industry || job.company?.industry
      ? { industry: (job.industry || job.company?.industry) as string }
      : {}),
    // A source's job says 1 when it says nothing: only more than one is real there.
    ...(openings > (external ? 1 : 0) ? { totalJobOpenings: openings } : {}),
    ...(offered.length > 0 ? { jobBenefits: offered.map(benefitName).join(', ') } : {}),
  };
}
