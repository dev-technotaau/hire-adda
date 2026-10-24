import { z } from 'zod';
import type { InboundJob } from './items';
import type { RawJobFields } from './types';

/**
 * The job a partner pushes (free-routes §6.2) or a super-admin types in
 * (MANUAL), documented at /employers/feeds. Field names follow schema.org
 * JobPosting where one exists, so a partner can send what its ATS exports.
 */

const dateLike = z.union([z.string().max(40), z.number()]);

export const inboundLocationSchema = z.object({
  text: z.string().trim().max(300).optional(),
  city: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(),
  country: z.string().trim().max(60).optional(),
  postalCode: z.string().trim().max(20).optional(),
});

export const inboundJobSchema = z
  .object({
    /** The partner's own id for the job: the same id updates it */
    id: z.string().trim().min(1).max(200),
    title: z.string().trim().min(2).max(300),
    company: z.object({
      name: z.string().trim().min(1).max(200),
      website: z.string().url().max(500).optional(),
      logoUrl: z.string().url().max(1000).optional(),
      industry: z.string().trim().max(100).optional(),
      size: z.string().trim().max(50).optional(),
    }),
    /** HTML or plain text (descriptionIsHtml) */
    description: z.string().min(1).max(100_000),
    descriptionIsHtml: z.boolean().default(true),
    requirements: z.string().max(50_000).optional(),
    benefits: z.string().max(20_000).optional(),
    locations: z.array(inboundLocationSchema).max(50).default([]),
    remote: z.boolean().optional(),
    workplaceType: z.string().trim().max(40).optional(),
    employmentType: z.string().trim().max(60).optional(),
    department: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(),
    industry: z.string().trim().max(100).optional(),
    experience: z.string().trim().max(100).optional(),
    experienceLevel: z.string().trim().max(60).optional(),
    education: z.string().trim().max(200).optional(),
    salary: z
      .object({
        min: z.number().nonnegative().max(1e9).optional(),
        max: z.number().nonnegative().max(1e9).optional(),
        currency: z.string().trim().length(3).optional(),
        period: z.string().trim().max(20).optional(),
        text: z.string().trim().max(200).optional(),
      })
      .optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
    postedAt: dateLike.optional(),
    updatedAt: dateLike.optional(),
    /** A real deadline (last date to apply) */
    expiresAt: dateLike.optional(),
    applyUrl: z.string().url().max(2000),
    url: z.string().url().max(2000).optional(),
    openings: z.number().int().min(1).max(100_000).optional(),
    referenceCode: z.string().trim().max(100).optional(),
    walkIn: z
      .object({
        venue: z.string().trim().max(500),
        startDate: z.string().max(40).optional(),
        endDate: z.string().max(40).optional(),
        time: z.string().trim().max(100).optional(),
      })
      .optional(),
    /** The job is closed: same as listing its id in `close` */
    closed: z.boolean().optional(),
  })
  .strict();
export type InboundJobInput = z.infer<typeof inboundJobSchema>;

/** A pushed or typed job as the pipeline's raw fields. */
export function toInboundJob(job: InboundJobInput): InboundJob {
  const fields: RawJobFields = {
    title: job.title,
    companyName: job.company.name,
    companyWebsite: job.company.website ?? null,
    companyLogoUrl: job.company.logoUrl ?? null,
    companyIndustry: job.company.industry ?? null,
    companySize: job.company.size ?? null,
    description: job.description,
    descriptionIsHtml: job.descriptionIsHtml,
    requirements: job.requirements ?? null,
    benefits: job.benefits ?? null,
    locations: job.locations,
    remote: job.remote ?? null,
    workplaceType: job.workplaceType ?? null,
    employmentType: job.employmentType ?? null,
    department: job.department ?? null,
    category: job.category ?? null,
    industry: job.industry ?? null,
    experienceText: job.experience ?? null,
    experienceLevel: job.experienceLevel ?? null,
    educationText: job.education ?? null,
    salaryText: job.salary?.text ?? null,
    salaryMin: job.salary?.min ?? null,
    salaryMax: job.salary?.max ?? null,
    salaryCurrency: job.salary?.currency ?? null,
    salaryPeriod: job.salary?.period ?? null,
    skills: job.skills ?? [],
    postedAt: job.postedAt ?? null,
    updatedAt: job.updatedAt ?? null,
    expiresAt: job.expiresAt ?? null,
    applyUrl: job.applyUrl,
    sourceUrl: job.url ?? job.applyUrl,
    openings: job.openings ?? null,
    referenceCode: job.referenceCode ?? null,
    isWalkIn: Boolean(job.walkIn),
    walkInVenue: job.walkIn?.venue ?? null,
    walkInStartDate: job.walkIn?.startDate ?? null,
    walkInEndDate: job.walkIn?.endDate ?? null,
    walkInTime: job.walkIn?.time ?? null,
    closed: job.closed ?? false,
  };
  return { externalId: job.id, fields, raw: job };
}

export const pushBatchSchema = z
  .object({
    /** upsert: add or update these; full-sync: these are every open job (the rest close) */
    mode: z.enum(['upsert', 'full-sync']).default('upsert'),
    jobs: z.array(inboundJobSchema).max(500).default([]),
    /** Ids of jobs that closed */
    close: z.array(z.string().trim().min(1).max(200)).max(5000).default([]),
    /**
     * A full sync that would close more than half of the source's live jobs is
     * refused unless this is set (the mass-drop guard, master §6.4).
     */
    confirmMassClose: z.boolean().default(false),
  })
  .strict()
  .refine((b) => b.jobs.length > 0 || b.close.length > 0 || b.mode === 'full-sync', {
    message: 'Send jobs, close ids, or both',
  });
