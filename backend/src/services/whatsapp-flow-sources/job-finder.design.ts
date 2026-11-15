import {
  clip,
  clipLines,
  filled,
  formatExperience,
  formatPay,
  JOB_TYPE_LABEL,
  WORK_MODE_LABEL,
} from './format';
import type { FlowOption, FlowScreenReply } from './types';

/**
 * Job finder: the form's design and its screen builders. Pure, so the tests can
 * check every reply against the design (flow-json-check.ts).
 *
 * SEARCH  what and where (a few words, a kind of work, a city)
 * RESULTS the best live matches, one picked
 * JOB     that job, and "send me the link" (completes; the link is then sent
 *         as a WhatsApp message, see job-finder.ts)
 */

export const ANY = 'any';
/** Matches shown: RadioButtonsGroup takes 20, and ten reads well on a phone. */
export const JOB_RESULTS_SHOWN = 10;

/**
 * Kinds of work: the job form's functional areas, labelled as the site labels
 * them (frontend constants/enums.ts FUNCTIONAL_AREA_LABELS).
 */
export const WORK_AREAS: FlowOption[] = [
  { id: ANY, title: 'Any kind of work' },
  { id: 'IT_SOFTWARE', title: 'IT / Software' },
  { id: 'IT_HARDWARE', title: 'IT / Hardware' },
  { id: 'SALES', title: 'Sales' },
  { id: 'MARKETING', title: 'Marketing' },
  { id: 'HR', title: 'Human Resources' },
  { id: 'FINANCE', title: 'Finance / Accounting' },
  { id: 'ITES_BPO', title: 'ITES / BPO' },
  { id: 'ENGINEERING', title: 'Engineering' },
  { id: 'PRODUCTION', title: 'Production / Manufacturing' },
  { id: 'PHARMA', title: 'Pharma / Biotech' },
  { id: 'BANKING', title: 'Banking / Insurance' },
  { id: 'LEGAL', title: 'Legal' },
  { id: 'MEDIA', title: 'Media / Entertainment' },
  { id: 'HOSPITALITY', title: 'Hospitality / Travel' },
  { id: 'RETAIL', title: 'Retail' },
  { id: 'LOGISTICS', title: 'Logistics / Supply Chain' },
  { id: 'EDUCATION', title: 'Education / Training' },
  { id: 'HEALTHCARE', title: 'Healthcare' },
  { id: 'REAL_ESTATE', title: 'Real Estate' },
  { id: 'OTHER', title: 'Other' },
];

const ANYWHERE: FlowOption = { id: ANY, title: 'Anywhere in India' };

const OPTION_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
    },
  },
};

export function jobFinderDesign(): Record<string, unknown> {
  return {
    version: '7.0',
    data_api_version: '3.0',
    routing_model: { SEARCH: ['RESULTS'], RESULTS: ['JOB'], JOB: [] },
    screens: [
      {
        id: 'SEARCH',
        title: 'Find a job',
        data: {
          areas: { ...OPTION_SCHEMA, __example__: [{ id: ANY, title: 'Any kind of work' }] },
          cities: { ...OPTION_SCHEMA, __example__: [ANYWHERE] },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'TextBody',
              text: "Tell us what you're looking for and we'll show you live openings on Hire Adda.",
            },
            {
              type: 'TextInput',
              name: 'keyword',
              label: 'Job or skill',
              'input-type': 'text',
              required: false,
              'max-chars': 60,
              'helper-text': 'For example: driver, accountant, nurse',
            },
            {
              type: 'Dropdown',
              name: 'area',
              label: 'Kind of work',
              'data-source': '${data.areas}',
              required: false,
            },
            {
              type: 'Dropdown',
              name: 'city',
              label: 'City',
              'data-source': '${data.cities}',
              required: false,
            },
            {
              type: 'Footer',
              label: 'Search jobs',
              'on-click-action': {
                name: 'data_exchange',
                payload: { keyword: '${form.keyword}', area: '${form.area}', city: '${form.city}' },
              },
            },
          ],
        },
      },
      {
        id: 'RESULTS',
        title: 'Jobs for you',
        data: {
          summary: { type: 'string', __example__: '10 open jobs match. Pick one to see more.' },
          jobs: {
            ...OPTION_SCHEMA,
            __example__: [
              {
                id: 'job-1',
                title: 'Delivery driver',
                description: 'Acme Logistics · Ludhiana · ₹18,000–22,000 a month',
              },
            ],
          },
          // The search, carried along: a job that closes between the two screens
          // is answered with the same list again, which needs the query.
          keyword: { type: 'string', __example__: 'driver' },
          area: { type: 'string', __example__: ANY },
          city: { type: 'string', __example__: ANY },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextBody', text: '${data.summary}' },
            {
              type: 'RadioButtonsGroup',
              name: 'job',
              label: 'Pick a job to see more',
              'data-source': '${data.jobs}',
              required: true,
            },
            {
              type: 'Footer',
              label: 'See this job',
              'on-click-action': {
                name: 'data_exchange',
                payload: {
                  job_id: '${form.job}',
                  keyword: '${data.keyword}',
                  area: '${data.area}',
                  city: '${data.city}',
                },
              },
            },
          ],
        },
      },
      {
        id: 'JOB',
        title: 'Job details',
        terminal: true,
        data: {
          job_id: { type: 'string', __example__: 'job-1' },
          heading: { type: 'string', __example__: 'Delivery driver' },
          company: { type: 'string', __example__: 'Acme Logistics' },
          details: {
            type: 'string',
            __example__: 'Ludhiana · Full-time\n₹18,000–22,000 a month\n1–3 years',
          },
          about: {
            type: 'string',
            __example__: 'Deliver parcels across the city on a fixed route.',
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextHeading', text: '${data.heading}' },
            { type: 'TextSubheading', text: '${data.company}' },
            { type: 'TextBody', text: '${data.details}' },
            { type: 'TextCaption', text: '${data.about}' },
            {
              type: 'Footer',
              label: 'Send me the link',
              'on-click-action': { name: 'complete', payload: { job_id: '${data.job_id}' } },
            },
          ],
        },
      },
    ],
  };
}

/** A job as the search returns it, or as the public sanitiser leaves it. */
export interface FinderJob {
  id: string;
  title?: string | null;
  slug?: string | null;
  companyName?: string | null;
  company?: { companyName?: string | null } | null;
  location?: string | null;
  type?: string | null;
  workMode?: string | null;
  salaryMin?: number | string | null;
  salaryMax?: number | string | null;
  salaryType?: string | null;
  currency?: string | null;
  salaryNotDisclosed?: boolean | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
}

/** The employer as the job may name it: masked to "Confidential Company" upstream. */
export function companyOf(job: FinderJob): string | null {
  return job.companyName || job.company?.companyName || null;
}

export interface FinderQuery {
  keyword: string;
  area: string;
  city: string;
}

/** SEARCH, with the cities that have openings (biggest first) and, after a miss, why. */
export function searchScreen(cities: FlowOption[], errorMessage?: string): FlowScreenReply {
  return {
    screen: 'SEARCH',
    data: {
      areas: WORK_AREAS,
      cities: [ANYWHERE, ...cities.filter((c) => c.id !== ANY)].slice(0, 200),
      ...(errorMessage ? { error_message: errorMessage } : {}),
    },
  };
}

function resultLine(job: FinderJob): string {
  return [
    companyOf(job),
    job.location,
    formatPay(job),
    formatExperience(job.experienceMin, job.experienceMax),
  ]
    .filter((part): part is string => !!part && !!part.trim())
    .join(' · ');
}

/** RESULTS: the first JOB_RESULTS_SHOWN matches of `total`. */
export function resultsScreen(
  jobs: FinderJob[],
  total: number,
  query: FinderQuery,
  errorMessage?: string
): FlowScreenReply {
  const options: FlowOption[] = jobs.slice(0, JOB_RESULTS_SHOWN).map((job) => {
    const line = clip(resultLine(job), 300);
    return {
      id: job.id,
      title: filled(clip(job.title, 30), 'Job opening'),
      ...(line ? { description: line } : {}),
    };
  });
  const shown = options.length;
  const summary =
    total > shown
      ? `The ${shown} best matches of ${total.toLocaleString('en-IN')} open jobs. Pick one to see more.`
      : shown === 1
        ? 'One open job matches. Pick it to see more.'
        : `${shown} open jobs match. Pick one to see more.`;
  return {
    screen: 'RESULTS',
    data: {
      summary,
      jobs: options,
      keyword: query.keyword,
      area: query.area,
      city: query.city,
      ...(errorMessage ? { error_message: errorMessage } : {}),
    },
  };
}

/** JOB: one job's essentials; the full page is a link away. */
export function jobScreen(job: FinderJob, aboutText: string): FlowScreenReply {
  const typeLine = [
    job.location,
    JOB_TYPE_LABEL[job.type ?? ''],
    WORK_MODE_LABEL[job.workMode ?? ''],
  ]
    .filter((p): p is string => !!p && !!p.trim())
    .join(' · ');
  const details = [typeLine, formatPay(job), formatExperience(job.experienceMin, job.experienceMax)]
    .filter((p): p is string => !!p && !!p.trim())
    .join('\n');
  return {
    screen: 'JOB',
    data: {
      job_id: job.id,
      heading: filled(clip(job.title, 80), 'Job opening'),
      company: filled(clip(companyOf(job), 80), 'Employer on Hire Adda'),
      details: filled(clipLines(details, 1000), 'Full details are on the job page.'),
      about: filled(
        clip(aboutText, 400),
        "Press below and we'll send you the link to the full job."
      ),
    },
  };
}
