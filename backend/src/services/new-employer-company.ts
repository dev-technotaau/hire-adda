import prisma from '../config/prisma';
import logger from '../config/logger';
import type { IdentityVerdict } from './company-identity.service';

/**
 * A new employer's own company, made the same way whether the employer signs
 * up or staff create the account (super admin Create user, 16 Nov 2026):
 *
 *   1. checkNewCompany: the name and the email's domain against every company
 *      on Hire Adda. A verified company's is refused; one that needs
 *      confirming, or that resembles others, answers the 409 the forms show
 *      (IdentityConflictDialog) until confirmed.
 *   2. createNewEmployerCompany: the company profile with that name, held for
 *      review when the check says so, cases for what it resembles, and the
 *      unclaimed pages with its name flagged for the super admin.
 *   3. grantStarterPlan: the free employer plan every new employer starts on.
 *
 * The rest of the company (account type, PAN, details) is the employer's own
 * onboarding at first sign-in, either way.
 */

export interface NewCompanyCheck {
  companyName: string;
  email: string;
  /** 'NEW': they have seen the companies it resembles and are making their own */
  companyIntent?: 'NEW' | 'JOIN' | null;
  /** The keys of a CONFIRM verdict they acknowledged */
  identityAcknowledged?: string[] | null;
}

/** The identity check, or the 409 that says why the company can't be made (yet). */
export async function checkNewCompany(input: NewCompanyCheck): Promise<IdentityVerdict> {
  const { evaluateIdentity, acknowledged, identityConflictError } =
    await import('./company-identity.service');
  const identity = await evaluateIdentity(
    { companyName: input.companyName, email: input.email },
    { checkEmailDomain: true }
  );
  if (identity.decision === 'BLOCK') throw identityConflictError(identity);
  if (identity.decision === 'CONFIRM' && !acknowledged(identity, input.identityAcknowledged)) {
    throw identityConflictError(identity);
  }
  // Anything else that matched (an unclaimed page, a registered company):
  // they must have seen it and chosen to make their own.
  if (input.companyIntent !== 'NEW' && identity.matches.length > 0) {
    throw identityConflictError(identity, { choose: true });
  }
  return identity;
}

/** The new employer's company and its follow-ups; null when it couldn't be made (logged). */
export async function createNewEmployerCompany(args: {
  userId: string;
  companyName: string;
  identity: IdentityVerdict | null;
  /** Unclaimed pages they said are theirs (sign-up only) */
  linkUnclaimedIds?: string[] | null;
  /** Who made it: sign-up, or staff */
  source: 'REGISTRATION' | 'ADMIN';
}): Promise<{ id: string; companyName: string } | null> {
  const { userId, companyName, identity } = args;
  const hold = identity?.holdOnProceed ?? false;
  const { holdReasonFor } = await import('./company-integrity.service');
  const company = await prisma.companyProfile
    .create({
      data: {
        userId,
        companyName,
        // Held: out of search and the directory until it is checked
        ...(hold && identity
          ? {
              integrityStatus: 'UNDER_REVIEW' as const,
              integrityReason: holdReasonFor(identity),
              integrityUpdatedAt: new Date(),
              publicSearchable: false,
              integrityPrevPublic: true,
            }
          : {}),
      },
      select: { id: true, companyName: true },
    })
    .catch((err) => {
      logger.error('Failed to create a new employer company profile', err);
      return null;
    });
  if (!company) return null;

  void (async () => {
    try {
      if (identity && identity.decision !== 'ALLOW') {
        const { openCasesFromVerdict } = await import('./company-integrity.service');
        // Verified owners hear once this email is confirmed
        await openCasesFromVerdict({
          subjectCompanyId: company.id,
          subjectName: companyName,
          verdict: identity,
          source: args.source,
          confirmed: identity.decision === 'CONFIRM',
          linkedCompanyIds: args.linkUnclaimedIds ?? null,
          alertNow: false,
        });
      }
      // Unclaimed pages with the same name or domain go to the super admin
      const { flagRegistrationMatch } = await import('../ingest/companies/registration-match');
      await flagRegistrationMatch({ userId, companyId: company.id, companyName, website: null });
      if (args.linkUnclaimedIds?.length) {
        await prisma.companyRegistrationMatch.updateMany({
          where: { userId, unclaimedCompanyId: { in: args.linkUnclaimedIds }, status: 'OPEN' },
          data: { employerConfirmedAt: new Date() },
        });
      }
    } catch (err) {
      logger.warn('New employer company follow-ups failed', {
        userId,
        err: err instanceof Error ? err.message : err,
      });
    }
  })();
  return company;
}

/**
 * The EMP_FREE plan, so a new employer sees the dashboard with a working quota
 * on day one instead of a paywall (payment.md: EMP_FREE is a plan, just zero
 * priced). Best effort: never holds up the account.
 */
export function grantStarterPlan(userId: string, notes: string): void {
  void (async () => {
    try {
      const freePlan = await prisma.plan.findUnique({ where: { code: 'EMP_FREE' } });
      if (!freePlan) {
        logger.warn('EMP_FREE plan not found in catalog — auto-grant skipped', { userId });
        return;
      }
      const { manuallyGrantEntitlement } = await import('./entitlement.service');
      await manuallyGrantEntitlement({
        userId,
        planId: freePlan.id,
        validityDays: freePlan.validityDays ?? 7,
        source: 'BONUS',
        notes,
        // An automatic grant, as at sign-up
        createdBy: null,
      });
      logger.info(`Auto-granted EMP_FREE to new employer ${userId}`);
    } catch (err) {
      logger.error('Auto-grant EMP_FREE failed (non-fatal)', err);
    }
  })();
}
