import { z } from 'zod';
import { HiringEnquiryStatus } from '@prisma/client';
import { submissionContextSchema } from './ticket.schema';

/** Hiring enquiry request bodies (services/hiring-enquiry.service.ts). */

const text = (max: number) => z.string().trim().max(max);

export const createHiringEnquirySchema = z.object({
  body: z.object({
    contactName: text(100).min(2, 'Enter your name'),
    email: z.string().trim().email('Enter a valid work email').max(254),
    phone: text(32).min(7, 'Enter a valid phone number'),
    designation: text(100).optional(),
    companyName: text(150).min(2, 'Enter your company name'),
    companyWebsite: text(200).optional().or(z.literal('')),
    companySize: z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']).optional(),
    industry: text(100).optional(),
    hiringFor: text(500).min(3, 'Tell us which roles you are hiring for'),
    positions: z.number().int().min(1).max(100_000).optional(),
    locations: z.array(text(80).min(1)).max(10).optional(),
    timeline: z.enum(['IMMEDIATE', 'WITHIN_MONTH', 'WITHIN_QUARTER', 'EXPLORING']).optional(),
    workMode: z.enum(['ONSITE', 'HYBRID', 'REMOTE', 'MIXED']).optional(),
    experienceLevel: z
      .enum(['FRESHER', 'JUNIOR', 'MID', 'SENIOR', 'LEADERSHIP', 'MIXED'])
      .optional(),
    budgetRange: text(60).optional(),
    services: z
      .array(
        z.enum([
          'JOB_POSTING',
          'CV_DATABASE',
          'ASSISTED_HIRING',
          'BULK_HIRING',
          'CAMPUS_HIRING',
          'EMPLOYER_BRANDING',
          'VENDOR_CONNECT',
          'OTHER',
        ])
      )
      .max(8)
      .optional(),
    message: text(3000).optional(),
    preferredContact: z.enum(['EMAIL', 'PHONE', 'WHATSAPP']).optional(),
    callbackWindow: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'ANYTIME']).optional(),
    context: submissionContextSchema,
    /** Honeypot: people never see or fill it */
    website: z.string().max(200).optional(),
  }),
});

const idParams = z.object({ id: z.string().uuid() });

export const enquiryIdSchema = z.object({ params: idParams });

export const listHiringEnquiriesSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    status: z.union([z.nativeEnum(HiringEnquiryStatus), z.literal('OPEN')]).optional(),
    assignedToId: z.string().max(64).optional(),
    search: z.string().max(100).optional(),
    service: z.string().max(40).optional(),
    timeline: z.string().max(40).optional(),
    followUp: z.enum(['due']).optional(),
    sort: z.enum(['created', 'score', 'followUp', 'updated']).optional(),
  }),
});

export const enquiryStatusSchema = z.object({
  params: idParams,
  body: z.object({
    status: z.nativeEnum(HiringEnquiryStatus),
    lostReason: z.string().trim().max(300).optional(),
  }),
});

export const enquiryAssignSchema = z.object({
  params: idParams,
  body: z.object({ assignedToId: z.string().min(1).max(64).nullable() }),
});

export const enquiryFollowUpSchema = z.object({
  params: idParams,
  body: z.object({
    followUpAt: z.string().datetime({ offset: true }).nullable(),
    note: z.string().trim().max(300).optional(),
  }),
});

export const enquiryNoteSchema = z.object({
  params: idParams,
  body: z.object({
    kind: z.enum(['NOTE', 'CALL']),
    body: z.string().trim().min(1).max(5000),
  }),
});

export const enquiryEmailSchema = z.object({
  params: idParams,
  body: z.object({
    subject: z.string().trim().min(3).max(200),
    body: z.string().min(1).max(20_000),
  }),
});

export const enquiryDetailsSchema = z.object({
  params: idParams,
  body: z
    .object({
      companyName: text(150).optional(),
      companyWebsite: text(200).nullable().optional(),
      companySize: z
        .enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'])
        .nullable()
        .optional(),
      industry: text(100).nullable().optional(),
      hiringFor: text(500).optional(),
      positions: z.number().int().min(1).max(100_000).nullable().optional(),
      timeline: z
        .enum(['IMMEDIATE', 'WITHIN_MONTH', 'WITHIN_QUARTER', 'EXPLORING'])
        .nullable()
        .optional(),
      budgetRange: text(60).nullable().optional(),
      designation: text(100).nullable().optional(),
      estimatedValue: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    })
    .refine((b) => Object.values(b).some((v) => v !== undefined), 'Nothing to change'),
});

export const enquiryLinkSchema = z.object({
  params: idParams,
  body: z.object({ userId: z.string().min(1).max(64).nullable() }),
});
