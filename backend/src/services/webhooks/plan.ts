import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { getActiveEntitlementsForUser } from '../entitlement.service';

/**
 * Who gets webhooks and API keys (11 Nov 2026): a company whose active plan
 * includes the Webhooks & API feature (`feature.webhooks_api`).
 *
 * It is on the paid job posting and CV database plans: Standard, Premium,
 * CV Lite, CV Pro and CV Enterprise, whose offers copy it (seed-plans.ts,
 * migration 20261111210000_webhooks_api_plan_feature). The free job post,
 * Assisted Hiring, Vendor Connect and Candidate Premium don't include it.
 * Being a plan feature, plan cards and order pages list it like any other,
 * and staff can add it to or take it off a plan in Plans. Staff grants count:
 * staff gave the plan. (Before this, any paid employer plan unlocked it and
 * nothing said so.)
 *
 * A company whose plan ends keeps its URLs and keys, but nothing is sent and
 * the keys stop working until a plan includes them again.
 */

/** The plan feature that gives a company webhooks and API keys. */
export const INTEGRATIONS_FEATURE = 'feature.webhooks_api';

/** Whether the company owner's active plans include webhooks and API keys. */
export async function ownerHasIntegrations(ownerUserId: string): Promise<boolean> {
  try {
    const snapshot = await getActiveEntitlementsForUser(ownerUserId);
    return snapshot.features[INTEGRATIONS_FEATURE] === true;
  } catch (err) {
    // Fail closed: nothing is sent while the plan can't be read
    logger.warn('Plan check for integrations failed', {
      ownerUserId,
      err: err instanceof Error ? err.message : err,
    });
    return false;
  }
}

const COMPANY_CACHE_MS = 60_000;
const companyCache = new Map<string, { at: number; included: boolean }>();

/** Whether the company's plan includes webhooks and API keys (cached a minute per process). */
export async function companyHasIntegrations(companyId: string): Promise<boolean> {
  const hit = companyCache.get(companyId);
  if (hit && Date.now() - hit.at < COMPANY_CACHE_MS) return hit.included;
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { userId: true },
  });
  const included = company?.userId ? await ownerHasIntegrations(company.userId) : false;
  companyCache.set(companyId, { at: Date.now(), included });
  if (companyCache.size > 5000) companyCache.clear();
  return included;
}

/** The refusal when a company's plan doesn't include webhooks or API keys. */
export const PLAN_REQUIRED_MESSAGE =
  "Your company's plan doesn't include webhooks and API keys. They come with the paid job posting and CV database plans: choose one to use them.";
