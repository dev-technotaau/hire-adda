import { JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { jobService } from '../job.service';
import { landingFeed } from '../landing-catalogue.service';
import { sanitiseJobForPublic } from '../public-sanitiser';
import { jobUrl } from '../indexnow.service';
import { sendSessionMessage } from '../whatsapp-send.service';
import { EXTERNAL_JOB_INCLUDE } from '../../ingest/job-page';
import { searchProfileFor } from '../../ingest/search-profile';
import { htmlToPlainText } from '../../utils/rich-text';
import { clip, formatPay, placeName } from './format';
import {
  ANY,
  JOB_RESULTS_SHOWN,
  WORK_AREAS,
  companyOf,
  jobFinderDesign,
  jobScreen,
  resultsScreen,
  searchScreen,
  type FinderJob,
  type FinderQuery,
} from './job-finder.design';
import { field, type FlowDataSource, type FlowOption, type FlowSourceContext } from './types';

/**
 * Job finder: live openings inside WhatsApp.
 *
 * The search is the site's own (jobService.searchJobs), so a job shows here only
 * if the job pages would show it, with pay the employer kept private and
 * confidential employers masked as they are there. External (aggregated) jobs
 * appear only where their source allows the `alerts` surface: the same rule the
 * WhatsApp job alerts follow, because this is the same kind of channel.
 */

/** Cities offered: the landing catalogue's, most openings first. */
const CITIES_SHOWN = 60;
const CITY_CACHE_MS = 10 * 60 * 1000;
let cityCache: { at: number; options: FlowOption[] } | null = null;

async function cities(): Promise<FlowOption[]> {
  if (cityCache && Date.now() - cityCache.at < CITY_CACHE_MS) return cityCache.options;
  try {
    const { landings } = await landingFeed({ kinds: ['city'], offset: 0, limit: CITIES_SHOWN });
    const seen = new Set<string>();
    const options = landings
      .map((l) => l.city)
      // Not a place a location filter can find
      .filter((w): w is string => !!w && !/home|remote|anywhere/.test(w))
      .filter((w) => (seen.has(w) ? false : (seen.add(w), true)))
      .map((w) => ({ id: w, title: clip(placeName(w), 30) }));
    cityCache = { at: Date.now(), options };
    return options;
  } catch (err) {
    // A form with only "Anywhere" still works; a dead form does not
    logger.warn(`Job finder: city list unavailable: ${(err as Error).message}`);
    return cityCache?.options ?? [];
  }
}

const AREA_IDS = new Set(WORK_AREAS.map((a) => a.id));

function queryOf(data: Record<string, unknown>): FinderQuery {
  const keyword = field(data, 'keyword').slice(0, 60);
  const area = field(data, 'area');
  const city = field(data, 'city').toLowerCase();
  return {
    keyword,
    area: AREA_IDS.has(area) ? area : ANY,
    // A city word from our own list (letters, digits, hyphens); anything else is "anywhere"
    city: /^[a-z0-9-]{2,60}$/.test(city) ? city : ANY,
  };
}

async function search(query: FinderQuery): Promise<{ jobs: FinderJob[]; total: number }> {
  const result = await jobService.searchJobs({
    keyword: query.keyword || undefined,
    functionalArea: query.area !== ANY ? (query.area as never) : undefined,
    location: query.city !== ANY ? placeName(query.city) : undefined,
    // External jobs only where their source allows messaging channels
    surface: 'alerts',
    sortBy: query.keyword ? 'relevance' : 'date',
    page: 1,
    limit: JOB_RESULTS_SHOWN,
  } as never);
  const jobs = ((result as { jobs?: FinderJob[] }).jobs ?? []).filter((j) => j && j.id);
  const total = (result as { pagination?: { total?: number } }).pagination?.total ?? jobs.length;
  return { jobs, total };
}

/**
 * One job as the public job page would show it, or null when it isn't open, was
 * hidden from public search, or (external) its source doesn't allow alerts.
 * Read directly rather than through jobService.getJob, which counts a page view.
 */
async function openJob(
  jobId: string
): Promise<(FinderJob & { description?: string | null }) | null> {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(jobId)) return null;
  const job = await prisma.jobPost.findFirst({
    where: { id: jobId, status: JobStatus.OPEN },
    include: { company: { select: { companyName: true } }, ...EXTERNAL_JOB_INCLUDE },
  });
  if (!job || job.publicSearchable === false) return null;
  if (job.origin === JobOrigin.EXTERNAL && !searchProfileFor(job).surfaces.includes('alerts')) {
    return null;
  }
  const safe = sanitiseJobForPublic(job) as FinderJob & { description?: string | null };
  return {
    ...safe,
    salaryMin: safe.salaryMin != null ? Number(safe.salaryMin) : null,
    salaryMax: safe.salaryMax != null ? Number(safe.salaryMax) : null,
  };
}

export const jobFinder: FlowDataSource = {
  key: 'job_finder',
  label: 'Job finder',
  description:
    'Candidates search live jobs by what, kind of work and city, see the details, and get the link to apply.',
  defaultName: 'Find a job',
  categories: ['OTHER'],
  flowJson: jobFinderDesign,
  answerFields: { job_id: { label: 'Job', lookup: 'job' } },

  async init() {
    return searchScreen(await cities());
  },

  async exchange(ctx: FlowSourceContext, screen, data) {
    if (screen === 'SEARCH') {
      const query = queryOf(data);
      const { jobs, total } = await search(query);
      if (jobs.length === 0) {
        return searchScreen(
          await cities(),
          'No open jobs match that. Try other words, another city or any kind of work.'
        );
      }
      return resultsScreen(jobs, total, query);
    }
    if (screen === 'RESULTS') {
      const job = await openJob(field(data, 'job_id'));
      if (job) {
        const about = htmlToPlainText(job.description ?? '');
        return jobScreen(job, about);
      }
      // Closed between the two screens: the same list again, with a note
      const query = queryOf(data);
      const { jobs, total } = await search(query);
      if (jobs.length === 0) {
        return searchScreen(
          await cities(),
          'That job has just closed, and nothing else matches now.'
        );
      }
      return resultsScreen(jobs, total, query, 'That job has just closed. Pick another one.');
    }
    logger.warn(`Job finder: data exchange from unknown screen "${screen}" (flow ${ctx.flow.id})`);
    return searchScreen(await cities());
  },

  /** "Send me the link": the job page, as a message the customer keeps. */
  async complete(ctx, answers) {
    const jobId = typeof answers.job_id === 'string' ? answers.job_id : '';
    const job = jobId ? await openJob(jobId) : null;
    const url = job ? jobUrl(job.slug) : null;
    let text: string;
    if (job && url) {
      const company = companyOf(job);
      const facts = [job.location, formatPay(job)].filter(Boolean).join(' · ');
      text =
        `*${clip(job.title, 120)}*${company ? ` at ${clip(company, 80)}` : ''}\n` +
        (facts ? `${facts}\n` : '') +
        `\nSee the full job and apply here:\n${url}`;
    } else {
      text =
        'Sorry, that job closed before we could send it. ' +
        'Open the form above again to search for more openings.';
    }
    await sendSessionMessage(ctx.conversationId, null, { type: 'text', text });
  },
};
