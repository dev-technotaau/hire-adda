import crypto from 'crypto';
import { z } from 'zod';
import { getDomain } from 'tldts';
import type { Prisma } from '@prisma/client';
import { JobSourceCategory } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { escapeHtml } from '../pipeline/text';
import { processInbound } from '../items';
import type { InboundJob } from '../items';

/**
 * Government recruitment notices (free-routes §8, task 3.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Facts only: post, vacancies, eligibility, fee, key dates and the link to
 * the official notice. No notice text or PDF is reproduced. An editor fills
 * this form (from a change-watcher flag or a notice they found); a second
 * person publishes it from the warehouse. The job expires at 23:59 IST on the
 * official last date; a corrigendum updates the same job and keeps its URL.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const govNoticeSchema = z.object({
  sourceId: z.string().uuid(),
  /** The change-watcher flag this notice was entered from */
  flagId: z.string().uuid().optional(),
  /** Set to update an earlier notice (a corrigendum): its external id */
  externalId: z.string().trim().max(200).optional(),
  organisation: z.string().trim().min(2).max(200),
  post: z.string().trim().min(2).max(300),
  advertNo: z.string().trim().max(100).optional(),
  vacancies: z.number().int().min(1).max(1_000_000).optional(),
  eligibility: z.string().trim().min(3).max(2000),
  ageLimit: z.string().trim().max(300).optional(),
  payScale: z.string().trim().max(300).optional(),
  fee: z.object({ charged: z.boolean(), details: z.string().trim().max(500).optional() }),
  /** Cities or states; "All India" when the posting isn't tied to a place */
  locations: z.array(z.string().trim().min(2).max(100)).max(50).default([]),
  startDate: isoDate.optional(),
  lastDate: isoDate,
  examDate: z.string().trim().max(100).optional(),
  /** The official notice (on an allow-listed domain) */
  noticeUrl: z.string().url().max(2000),
  /** The official apply page, when it differs from the notice */
  applyUrl: z.string().url().max(2000).optional(),
  corrigendumNote: z.string().trim().max(500).optional(),
});
export type GovNoticeInput = z.infer<typeof govNoticeSchema>;

function istLongDate(iso: string): string {
  return new Date(`${iso}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/** The facts, as the job's description (built here, never copied from the notice). */
export function factsHtml(n: GovNoticeInput): string {
  const rows: Array<[string, string]> = [
    ['Organisation', n.organisation],
    ['Post', n.post],
  ];
  if (n.advertNo) rows.push(['Advertisement no.', n.advertNo]);
  if (n.vacancies) rows.push(['Vacancies', n.vacancies.toLocaleString('en-IN')]);
  rows.push(['Eligibility', n.eligibility]);
  if (n.ageLimit) rows.push(['Age limit', n.ageLimit]);
  if (n.payScale) rows.push(['Pay', n.payScale]);
  rows.push([
    'Application fee',
    n.fee.charged ? (n.fee.details ?? 'Charged; see the official notice') : 'None',
  ]);
  if (n.startDate) rows.push(['Applications open', istLongDate(n.startDate)]);
  rows.push(['Last date', `${istLongDate(n.lastDate)}, 11:59 pm`]);
  if (n.examDate) rows.push(['Exam', n.examDate]);
  if (n.locations.length) rows.push(['Location', n.locations.join(', ')]);
  const list = rows
    .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`)
    .join('');
  const corrigendum = n.corrigendumNote
    ? `<p><strong>Corrigendum:</strong> ${escapeHtml(n.corrigendumNote)}</p>`
    : '';
  return `<p>Recruitment notice from ${escapeHtml(n.organisation)}. Read the official notice before applying.</p><ul>${list}</ul>${corrigendum}<p>Official notice: <a href="${escapeHtml(n.noticeUrl)}" rel="nofollow">${escapeHtml(n.noticeUrl)}</a></p>`;
}

function noticeExternalId(n: GovNoticeInput): string {
  if (n.externalId) return n.externalId;
  const basis = `${getDomain(n.noticeUrl) ?? ''}|${n.advertNo ?? ''}|${n.post.toLowerCase()}|${n.noticeUrl}`;
  return `gov-${crypto.createHash('sha1').update(basis).digest('hex').slice(0, 20)}`;
}

/** The form as a job for the pipeline. */
export function toGovJob(n: GovNoticeInput): InboundJob {
  const apply = n.applyUrl ?? n.noticeUrl;
  return {
    externalId: noticeExternalId(n),
    raw: n,
    fields: {
      title: n.post,
      companyName: n.organisation,
      companyWebsite: `https://${getDomain(n.noticeUrl) ?? new URL(n.noticeUrl).hostname}`,
      description: factsHtml(n),
      descriptionIsHtml: true,
      locations: n.locations.length
        ? n.locations.map((l) => ({ text: l, country: 'IN' }))
        : [{ text: 'India', country: 'IN' }],
      employmentType: 'Full-time',
      category: 'Government',
      educationText: n.eligibility,
      salaryText: n.payScale ?? null,
      postedAt: n.startDate ? `${n.startDate}T00:00:00+05:30` : null,
      // 23:59 IST on the official last date (§3.12, §8).
      expiresAt: `${n.lastDate}T23:59:00+05:30`,
      applyUrl: apply,
      sourceUrl: n.noticeUrl,
      openings: n.vacancies ?? null,
      referenceCode: n.advertNo ?? null,
      applicationFeeCharged: n.fee.charged,
    },
  };
}

/** Enter (or correct) a notice; it waits in the warehouse for a second person. */
export async function enterGovNotice(input: GovNoticeInput, actorId: string) {
  const source = await prisma.jobSource.findUnique({ where: { id: input.sourceId } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.category !== JobSourceCategory.GOVERNMENT) {
    throw new AppError('Choose the government notices source', 400);
  }
  const domains = ((source.config as { officialDomains?: string[] }).officialDomains ?? []).map(
    (d) => d.toLowerCase()
  );
  const onAllowList = (url: string) => {
    const host = new URL(url).hostname.toLowerCase();
    return domains.some((d) => host === d || host.endsWith(`.${d}`));
  };
  if (!onAllowList(input.noticeUrl) || (input.applyUrl && !onAllowList(input.applyUrl))) {
    throw new AppError(
      'The notice and apply links must be on an allow-listed official domain',
      400,
      'OFFICIAL_DOMAIN_REQUIRED'
    );
  }
  if (new Date(`${input.lastDate}T23:59:00+05:30`).getTime() < Date.now()) {
    throw new AppError('The last date has passed', 400, 'NOTICE_EXPIRED');
  }
  const job = toGovJob(input);
  const result = await processInbound({
    sourceId: source.id,
    mode: 'upsert',
    jobs: [job],
    trigger: 'MANUAL',
    actorId,
  });
  // The second check: whoever entered it can't publish it (§8).
  const link = await prisma.externalJobLink.findUnique({
    where: { sourceId_externalId: { sourceId: source.id, externalId: job.externalId } },
    select: { id: true, decisions: true, state: true },
  });
  if (link) {
    await prisma.externalJobLink.update({
      where: { id: link.id },
      data: {
        decisions: {
          ...((link.decisions as object | null) ?? {}),
          enteredBy: actorId,
          enteredAt: new Date().toISOString(),
          ...(input.corrigendumNote ? { corrigendum: input.corrigendumNote } : {}),
        } as Prisma.InputJsonValue,
      },
    });
  }
  if (input.flagId) {
    await prisma.govNoticeFlag.updateMany({
      where: { id: input.flagId },
      data: {
        status: 'ENTERED',
        enteredBy: actorId,
        enteredAt: new Date(),
        externalId: job.externalId,
      },
    });
  }
  return {
    ...result,
    externalId: job.externalId,
    linkId: link?.id ?? null,
    state: link?.state ?? null,
  };
}

/** An entered notice's form, to correct it (a corrigendum keeps its URL). */
export async function govNoticeForm(linkId: string) {
  const link = await prisma.externalJobLink.findUnique({
    where: { id: linkId },
    select: {
      id: true,
      externalId: true,
      sourceId: true,
      rawPayload: true,
      state: true,
      source: { select: { category: true } },
    },
  });
  if (!link || link.source.category !== JobSourceCategory.GOVERNMENT) {
    throw new AppError('Notice not found', 404);
  }
  const raw = govNoticeSchema.partial().safeParse(link.rawPayload);
  return {
    linkId: link.id,
    externalId: link.externalId,
    sourceId: link.sourceId,
    state: link.state,
    form: raw.success ? raw.data : null,
  };
}

export { secondCheckBlocks } from './second-check';
