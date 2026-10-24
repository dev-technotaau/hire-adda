import crypto from 'crypto';
import { ExternalJobState, JobOrigin, JobStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { SourcePolicy } from '../policy/source-policy';
import type { GlobalSettings } from '../policy/global-settings';

/**
 * Admission gates: may a record that passed moderation go live now?
 * ═══════════════════════════════════════════════════════════════════════
 *
 * In order: the counsel gate (D13), "hide all", the staged go-live share
 * (task 1.15), then the caps (master §9.4): global, per source (live and new
 * today), per board or company, per city and per category. Pinned records
 * pass the caps. A record that can't go live stays STAGED with the reason
 * and is re-evaluated every hour as slots free up.
 */

export type GateReason =
  | 'COUNSEL_GATE'
  | 'GLOBAL_HIDE'
  | 'ROLLOUT'
  | 'CAP_GLOBAL'
  | 'CAP_SOURCE'
  | 'CAP_SOURCE_DAILY'
  | 'CAP_BOARD'
  | 'CAP_CITY'
  | 'CAP_CATEGORY';

/** A stable 0–99 bucket for a record, for the staged go-live share. */
export function rolloutBucket(sourceId: string, externalId: string): number {
  const hex = crypto.createHash('sha1').update(`${sourceId}:${externalId}`).digest('hex');
  return parseInt(hex.slice(0, 8), 16) % 100;
}

function startOfIstDay(now = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60_000);
}

/** Live counts for one run, kept current as the run publishes. */
export class CapTracker {
  private constructor(
    private settings: GlobalSettings,
    private policy: SourcePolicy,
    private globalActive: number,
    private sourceActive: number,
    private sourceNewToday: number,
    private perBoard: Map<string, number>,
    private perCity: Map<string, number>,
    private perCategory: Map<string, number>
  ) {}

  static async load(args: {
    settings: GlobalSettings;
    policy: SourcePolicy;
    sourceId: string;
  }): Promise<CapTracker> {
    const { settings, policy, sourceId } = args;
    const [globalActive, sourceActive, sourceNewToday] = await Promise.all([
      prisma.jobPost.count({ where: { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN } }),
      prisma.externalJobLink.count({ where: { sourceId, state: ExternalJobState.ACTIVE } }),
      prisma.externalJobLink.count({
        where: { sourceId, publishedAt: { gte: startOfIstDay() } },
      }),
    ]);
    const cityCaps = { ...settings.cityCaps, ...(policy.caps.perCity ?? {}) };
    const categoryCaps = { ...settings.categoryCaps, ...(policy.caps.perCategory ?? {}) };
    const perCity = new Map<string, number>();
    const perCategory = new Map<string, number>();
    if (Object.keys(cityCaps).length) {
      const rows = await prisma.jobPost.groupBy({
        by: ['location'],
        where: { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN },
        _count: { _all: true },
      });
      for (const r of rows) {
        const city = r.location.split(',')[0].trim();
        perCity.set(city, (perCity.get(city) ?? 0) + r._count._all);
      }
    }
    if (Object.keys(categoryCaps).length) {
      const rows = await prisma.jobPost.groupBy({
        by: ['functionalArea'],
        where: { origin: JobOrigin.EXTERNAL, status: JobStatus.OPEN },
        _count: { _all: true },
      });
      for (const r of rows) if (r.functionalArea) perCategory.set(r.functionalArea, r._count._all);
    }
    return new CapTracker(
      settings,
      policy,
      globalActive,
      sourceActive,
      sourceNewToday,
      new Map(),
      perCity,
      perCategory
    );
  }

  private async boardCount(
    key: string,
    where: { boardId?: string; companyId?: string }
  ): Promise<number> {
    const cached = this.perBoard.get(key);
    if (cached !== undefined) return cached;
    const count = await prisma.externalJobLink.count({
      where: { ...where, state: ExternalJobState.ACTIVE },
    });
    this.perBoard.set(key, count);
    return count;
  }

  /**
   * Why a record can't go live now, or null when it can. `pinned` records
   * pass the caps (not the counsel gate, hide-all or the rollout share).
   */
  async gate(record: {
    sourceId: string;
    externalId: string;
    boardId: string | null;
    companyId: string | null;
    city: string | null;
    functionalArea: string | null;
    pinned: boolean;
  }): Promise<GateReason | null> {
    const s = this.settings;
    if (!s.counselCleared) return 'COUNSEL_GATE';
    if (s.hideAll.active) return 'GLOBAL_HIDE';
    if (rolloutBucket(record.sourceId, record.externalId) >= s.publishSharePct) return 'ROLLOUT';
    if (record.pinned) return null;
    if (this.globalActive >= s.globalMaxActive) return 'CAP_GLOBAL';
    if (this.sourceActive >= this.policy.caps.maxActive) return 'CAP_SOURCE';
    if (this.sourceNewToday >= this.policy.caps.maxNewPerDay) return 'CAP_SOURCE_DAILY';
    const boardKey = record.boardId
      ? `b:${record.boardId}`
      : record.companyId
        ? `c:${record.companyId}`
        : null;
    if (boardKey) {
      const count = await this.boardCount(
        boardKey,
        record.boardId ? { boardId: record.boardId } : { companyId: record.companyId ?? undefined }
      );
      if (count >= this.policy.caps.perBoardMaxActive) return 'CAP_BOARD';
    }
    const cityCap = record.city
      ? (this.policy.caps.perCity?.[record.city] ?? s.cityCaps[record.city])
      : undefined;
    if (cityCap !== undefined && record.city && (this.perCity.get(record.city) ?? 0) >= cityCap) {
      return 'CAP_CITY';
    }
    const categoryCap = record.functionalArea
      ? (this.policy.caps.perCategory?.[record.functionalArea] ??
        s.categoryCaps[record.functionalArea])
      : undefined;
    if (
      categoryCap !== undefined &&
      record.functionalArea &&
      (this.perCategory.get(record.functionalArea) ?? 0) >= categoryCap
    ) {
      return 'CAP_CATEGORY';
    }
    return null;
  }

  /** Count a record that just went live. */
  admitted(record: {
    boardId: string | null;
    companyId: string | null;
    city: string | null;
    functionalArea: string | null;
  }): void {
    this.globalActive++;
    this.sourceActive++;
    this.sourceNewToday++;
    const boardKey = record.boardId
      ? `b:${record.boardId}`
      : record.companyId
        ? `c:${record.companyId}`
        : null;
    if (boardKey && this.perBoard.has(boardKey)) {
      this.perBoard.set(boardKey, this.perBoard.get(boardKey)! + 1);
    }
    if (record.city) this.perCity.set(record.city, (this.perCity.get(record.city) ?? 0) + 1);
    if (record.functionalArea) {
      this.perCategory.set(
        record.functionalArea,
        (this.perCategory.get(record.functionalArea) ?? 0) + 1
      );
    }
  }

  /** Count a record that left (closed, duplicate) during the run. */
  released(): void {
    this.globalActive = Math.max(0, this.globalActive - 1);
    this.sourceActive = Math.max(0, this.sourceActive - 1);
  }
}
