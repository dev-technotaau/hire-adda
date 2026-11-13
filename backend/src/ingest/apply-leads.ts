import { Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { e164PhoneOptional } from '../schemas/phone.schema';
import { toE164 } from '../utils/phone';
import { hashIp } from './privacy';

/**
 * Who applies to external jobs through us (9 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * "Apply" on an external job sends people on to the employer's site
 * (outbound.ts). Before the redirect, we keep who it was:
 * - a guest fills a small form first (name, email, and if they like a mobile
 *   number and location) in a modal on the job (frontend ExternalApplyLink);
 *   the details reach /go/job/{id} in a short-lived cookie, never in the URL,
 *   and the frontend route passes them on in the `x-apply-lead` header;
 * - a signed-in candidate is never asked: their name, email, mobile number and
 *   location come from their account and profile.
 * One row a person and job (by email); going through again adds a click. It
 * is written when the redirect happens, as the click is, and never stops it.
 * Staff see the list in External Jobs → Applicants.
 */

export const applyLeadSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(200),
  location: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  /**
   * Optional (13 Nov 2026), from the sitewide phone field: checked and stored
   * as E.164 by the schema a sign-up's mobile number uses (schemas/phone.schema.ts).
   * Left out, empty or null: none.
   */
  mobile: z.preprocess((v) => (v === null || v === '' ? undefined : v), e164PhoneOptional),
});

export type ApplyLeadDetails = Omit<z.infer<typeof applyLeadSchema>, 'mobile'> & {
  /** E.164, when the guest gave one */
  mobile?: string;
};

/** The header the frontend's /go/job route sends a guest's details in: base64url JSON. */
export const APPLY_LEAD_HEADER = 'x-apply-lead';

/** A guest's details from the header, or null when there are none or they don't validate. */
export function parseApplyLeadHeader(value: string | undefined): ApplyLeadDetails | null {
  if (!value || value.length > 2_000) return null;
  try {
    const json = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    const parsed = applyLeadSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A candidate's location as their profile gives it: where they are now, else city and state. */
function profileLocation(
  profile: { currentLocation: string | null; city: string | null; state: string | null } | null
): string | null {
  if (!profile) return null;
  const now = profile.currentLocation?.trim();
  if (now) return now.slice(0, 120);
  const place = [profile.city, profile.state]
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(', ');
  return place ? place.slice(0, 120) : null;
}

/**
 * A candidate's mobile number (13 Nov 2026): their account's first, else the
 * phone on their profile, else the alternate number on their profile; none
 * when none is saved. E.164 when it reads as a number, else as saved.
 */
function candidateMobile(
  accountMobile: string | null | undefined,
  profile: { phone?: string | null; alternatePhone?: string | null } | null
): string | null {
  for (const raw of [accountMobile, profile?.phone, profile?.alternatePhone]) {
    const value = raw?.trim();
    if (value) return toE164(value) ?? value.slice(0, 32);
  }
  return null;
}

/**
 * Keep who went through to apply: a signed-in candidate from their account,
 * else a guest from the apply form. Anyone else signed in (an employer, staff)
 * and a guest who gave nothing are not kept. Never throws.
 */
export async function recordApplyLead(args: {
  jobPostId: string;
  userId: string | null;
  guest: ApplyLeadDetails | null;
  surface: string;
  ip: string | null;
}): Promise<void> {
  try {
    let lead:
      | (Omit<ApplyLeadDetails, 'mobile'> & {
          kind: 'GUEST' | 'CANDIDATE';
          userId: string | null;
          mobileNumber: string | null;
        })
      | null = null;
    if (args.userId) {
      const user = await prisma.user.findUnique({
        where: { id: args.userId },
        select: {
          role: true,
          firstName: true,
          lastName: true,
          email: true,
          mobileNumber: true,
          candidateProfile: {
            select: {
              currentLocation: true,
              city: true,
              state: true,
              phone: true,
              alternatePhone: true,
            },
          },
        },
      });
      if (!user || user.role !== Role.CANDIDATE) return;
      const name =
        [user.firstName, user.lastName]
          .map((p) => p?.trim())
          .filter(Boolean)
          .join(' ') || user.email.split('@')[0];
      lead = {
        kind: 'CANDIDATE',
        userId: args.userId,
        name: name.slice(0, 100),
        email: user.email.trim().toLowerCase(),
        location: profileLocation(user.candidateProfile),
        mobileNumber: candidateMobile(user.mobileNumber, user.candidateProfile),
      };
    } else if (args.guest) {
      lead = {
        kind: 'GUEST',
        userId: null,
        name: args.guest.name,
        email: args.guest.email,
        location: args.guest.location,
        mobileNumber: args.guest.mobile ?? null,
      };
    }
    if (!lead) return;

    const now = new Date();
    await prisma.externalApplyLead.upsert({
      where: { jobPostId_email: { jobPostId: args.jobPostId, email: lead.email } },
      create: {
        jobPostId: args.jobPostId,
        userId: lead.userId,
        kind: lead.kind,
        name: lead.name,
        email: lead.email,
        location: lead.location,
        mobileNumber: lead.mobileNumber,
        surface: args.surface,
        ipHash: hashIp(args.ip),
        firstAt: now,
        lastAt: now,
      },
      update: {
        // The latest details win; a guest who later signs up is the candidate
        name: lead.name,
        ...(lead.location ? { location: lead.location } : {}),
        // A number given again replaces the old one; none given keeps it
        ...(lead.mobileNumber ? { mobileNumber: lead.mobileNumber } : {}),
        ...(lead.userId ? { userId: lead.userId, kind: lead.kind } : {}),
        surface: args.surface,
        ipHash: hashIp(args.ip),
        clicks: { increment: 1 },
        lastAt: now,
      },
    });
  } catch (err) {
    // Kept on a best-effort basis: the candidate still goes through
    logger.warn('Apply lead not recorded', { err: err instanceof Error ? err.message : err });
  }
}
