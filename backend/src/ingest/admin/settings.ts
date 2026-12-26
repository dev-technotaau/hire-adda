import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ExternalJobState } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { ExternalCloseReason, closeRecord } from '../persist/lifecycle';
import { rolloutBucket } from '../persist/caps';
import type { notifyPrefsSchema } from '../policy/global-settings';
import {
  getGlobalSettings,
  getNotifyPrefs,
  globalSettingsSchema,
  setNotifyPrefs,
  updateGlobalSettings,
  type GlobalSettings,
} from '../policy/global-settings';
import { loadSource, policiesFor } from '../runner/context';
import { resyncSourceJobs } from '../search-resync';

/**
 * Settings (free-routes §3.10; master §9.1): global caps, ranking, the SEO
 * ramp, quiet hours, defaults for new routes and sources, the counsel gate,
 * and each super-admin's notification choices. Lowering a cap or the go-live
 * share takes the excess off the site at once (back to the warehouse, so it
 * returns when there is room again).
 */

const shape = globalSettingsSchema.shape;

export const settingsPatchSchema = z
  .object({
    publicApiFullText: shape.publicApiFullText,
    globalMaxActive: shape.globalMaxActive,
    publishSharePct: shape.publishSharePct,
    ranking: shape.ranking.partial(),
    guestExternalApplyRequiresLogin: shape.guestExternalApplyRequiresLogin,
    cityCaps: shape.cityCaps,
    categoryCaps: shape.categoryCaps,
    seo: shape.seo.partial(),
    livenessBudgetPerDay: shape.livenessBudgetPerDay,
    newWebsitesPerDay: shape.newWebsitesPerDay,
    missingPagesPerDay: shape.missingPagesPerDay,
    noticesPerDay: shape.noticesPerDay,
    discoveryWebsitesPerDay: shape.discoveryWebsitesPerDay,
    discoveryNameProbesPerDay: shape.discoveryNameProbesPerDay,
    quietHours: shape.quietHours.partial(),
    unclaimedReviews: shape.unclaimedReviews,
    dailyDigestHourIst: shape.dailyDigestHourIst,
    newRouteDefaults: shape.newRouteDefaults.partial(),
    newSourceDefaults: shape.newSourceDefaults.partial(),
  })
  .partial()
  .strict();

export async function getSettings(actorId: string) {
  const [settings, notify, live] = await Promise.all([
    getGlobalSettings({ fresh: true }),
    getNotifyPrefs(actorId),
    prisma.externalJobLink.count({ where: { state: ExternalJobState.ACTIVE } }),
  ]);
  return { settings, notify, live };
}

export async function updateSettings(patch: z.infer<typeof settingsPatchSchema>, actorId: string) {
  const before = await getGlobalSettings({ fresh: true });
  const after = await updateGlobalSettings(patch as Partial<GlobalSettings>, actorId);
  const trimmed = await trimAfterChange(before, after, actorId);
  // Search documents carry each external job's weight: rewrite them.
  if (after.ranking.defaultExternalWeight !== before.ranking.defaultExternalWeight) {
    await resyncSourceJobs();
  }
  return { settings: after, trimmed };
}

export const counselSchema = z.object({
  cleared: z.boolean(),
  counselRef: z.string().trim().min(3).max(500),
});

/**
 * The counsel gate (D13): no external job is published until counsel's
 * written opinion is recorded here, with its reference.
 */
export async function setCounsel(input: z.infer<typeof counselSchema>, actorId: string) {
  const settings = await updateGlobalSettings(
    {
      counselCleared: input.cleared,
      counselRef: input.counselRef,
      counselClearedAt: input.cleared ? new Date().toISOString() : null,
      counselClearedBy: input.cleared ? actorId : null,
    },
    actorId
  );
  logger.warn(
    `Counsel gate ${input.cleared ? 'CLEARED' : 'CLOSED'} by ${actorId} (${input.counselRef})`
  );
  return settings;
}

export async function setMyNotifyPrefs(actorId: string, prefs: z.infer<typeof notifyPrefsSchema>) {
  return setNotifyPrefs(actorId, prefs);
}

/** Take a record off the site and back to STAGED, waiting for room (re-evaluated hourly). */
async function unpublishToStaged(
  linkIds: string[],
  stagedReason: string,
  actorId: string
): Promise<number> {
  let n = 0;
  for (const id of linkIds) {
    const link = await prisma.externalJobLink.findUnique({ where: { id } });
    if (!link || link.state !== ExternalJobState.ACTIVE) continue;
    await closeRecord({
      link,
      reason: ExternalCloseReason.CAP_REDUCED,
      state: ExternalJobState.STAGED,
      actorId,
      note: stagedReason,
      feed: true,
    });
    await prisma.externalJobLink.update({
      where: { id },
      data: {
        decisions: {
          ...((link.decisions as object | null) ?? {}),
          stagedReason,
        } as Prisma.InputJsonValue,
      },
    });
    n++;
  }
  return n;
}

/** The weakest live records first: unpinned, lowest quality, oldest. */
async function weakest(where: Prisma.ExternalJobLinkWhereInput, take: number): Promise<string[]> {
  const rows = await prisma.externalJobLink.findMany({
    where: { ...where, state: ExternalJobState.ACTIVE, pinned: false },
    orderBy: [
      { qualityScore: 'asc' },
      { sourcePostedAt: { sort: 'asc', nulls: 'first' } },
      { firstSeenAt: 'asc' },
    ],
    select: { id: true },
    take,
  });
  return rows.map((r) => r.id);
}

/** A lowered (or new) city or category cap: the weakest live records over it leave the site. */
async function trimToCaps(
  field: 'city' | 'functionalArea',
  before: Record<string, number>,
  after: Record<string, number>,
  actorId: string
): Promise<number> {
  let n = 0;
  for (const [value, cap] of Object.entries(after)) {
    if (before[value] !== undefined && before[value] <= cap) continue;
    const where: Prisma.ExternalJobLinkWhereInput =
      field === 'city'
        ? { city: { equals: value, mode: 'insensitive' } }
        : { functionalArea: value };
    const live = await prisma.externalJobLink.count({
      where: { ...where, state: ExternalJobState.ACTIVE },
    });
    if (live > cap) {
      n += await unpublishToStaged(
        await weakest(where, live - cap),
        field === 'city' ? 'CAP_CITY' : 'CAP_CATEGORY',
        actorId
      );
    }
  }
  return n;
}

async function trimAfterChange(
  before: GlobalSettings,
  after: GlobalSettings,
  actorId: string
): Promise<{ global: number; rollout: number; city: number; category: number }> {
  const out = { global: 0, rollout: 0, city: 0, category: 0 };
  if (after.publishSharePct < before.publishSharePct) {
    // A go-live rollback: records outside the new share leave the site.
    let cursor: string | undefined;
    const outside: string[] = [];
    for (;;) {
      const batch = await prisma.externalJobLink.findMany({
        where: { state: ExternalJobState.ACTIVE, pinned: false },
        select: { id: true, sourceId: true, externalId: true },
        orderBy: { id: 'asc' },
        take: 2000,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (batch.length === 0) break;
      cursor = batch[batch.length - 1].id;
      for (const r of batch) {
        if (rolloutBucket(r.sourceId, r.externalId) >= after.publishSharePct) outside.push(r.id);
      }
      if (batch.length < 2000) break;
    }
    out.rollout = await unpublishToStaged(outside, 'ROLLOUT', actorId);
  }
  if (after.globalMaxActive < before.globalMaxActive) {
    const live = await prisma.externalJobLink.count({ where: { state: ExternalJobState.ACTIVE } });
    if (live > after.globalMaxActive) {
      out.global = await unpublishToStaged(
        await weakest({}, live - after.globalMaxActive),
        'CAP_GLOBAL',
        actorId
      );
    }
  }
  out.city = await trimToCaps('city', before.cityCaps, after.cityCaps, actorId);
  out.category = await trimToCaps(
    'functionalArea',
    before.categoryCaps,
    after.categoryCaps,
    actorId
  );
  const total = out.global + out.rollout + out.city + out.category;
  if (total) logger.warn(`Settings change took ${total} external job(s) off the site`, out);
  return out;
}

/** After a source's policy changed: trim it to its (possibly lower) live cap. */
export async function trimSourceToCap(sourceId: string, actorId: string): Promise<number> {
  const source = await loadSource(sourceId);
  if (!source) return 0;
  const { policy } = await policiesFor(source, null);
  const live = await prisma.externalJobLink.count({
    where: { sourceId, state: ExternalJobState.ACTIVE },
  });
  if (live <= policy.caps.maxActive) return 0;
  return unpublishToStaged(
    await weakest({ sourceId }, live - policy.caps.maxActive),
    'CAP_SOURCE',
    actorId
  );
}
