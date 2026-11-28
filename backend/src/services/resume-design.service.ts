/**
 * A candidate's saved resume designs (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * ResumeDesign rows: a template and the builder's choices for it
 * (resume-design.ts). Every candidate has one, the default, made the first
 * time they open the builder (from the template they last generated with,
 * so nobody loses their choice). Candidate Premium keeps up to five, for
 * resumes aimed at different roles; without it a candidate keeps their
 * designs but can't add another.
 *
 * Settings are always stored as `normalizeDesign` returns them, and read
 * back through it, so a row saved by an older version still reads.
 */
import type { Prisma, ResumeDesign } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../exceptions';
import { getResumeTemplate } from '../config/resume-templates';
import { defaultDesign, normalizeDesign, type ResumeDesignSettings } from './resume-design';

/** How many designs a candidate keeps */
export const DESIGN_LIMIT = { free: 1, premium: 5 } as const;
export const MAX_DESIGN_NAME = 60;
const DEFAULT_NAME = 'My resume';

/**
 * A version's own PDF (26 Nov 2026). `upToDate` and `isProfileResume` are
 * filled in where the profile is at hand (resume-builder.service
 * withPdfStatus): null and false here.
 */
export interface ResumeDesignPdf {
  url: string;
  at: string | null;
  /** The profile or the design changed since it was made (false); null: not known */
  upToDate: boolean | null;
  /** It is the profile resume: employers and applications get it */
  isProfileResume: boolean;
}

export interface ResumeDesignRecord {
  id: string;
  name: string;
  templateId: string;
  settings: ResumeDesignSettings;
  isDefault: boolean;
  lastGeneratedAt: string | null;
  pdf: ResumeDesignPdf | null;
  createdAt: string;
  updatedAt: string;
}

export function toDesignRecord(row: ResumeDesign): ResumeDesignRecord {
  const settings = normalizeDesign(row.settings);
  const at = row.lastGeneratedAt ? row.lastGeneratedAt.toISOString() : null;
  return {
    id: row.id,
    name: row.name,
    templateId: settings.templateId,
    settings,
    isDefault: row.isDefault,
    lastGeneratedAt: at,
    pdf: row.generatedUrl
      ? { url: row.generatedUrl, at, upToDate: null, isProfileResume: false }
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

/** A design's name: one line, trimmed and capped; the fallback when empty. */
export function designName(v: unknown, fallback = DEFAULT_NAME): string {
  if (typeof v !== 'string') return fallback;
  const t = v.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, MAX_DESIGN_NAME) : fallback;
}

const asJson = (s: ResumeDesignSettings) => s as unknown as Prisma.InputJsonValue;

/**
 * The candidate's designs, newest first after the default. Makes the
 * default on first use: in `seedTemplateId` when given (the template they
 * last generated with), else the free default.
 */
export async function listDesigns(
  userId: string,
  seedTemplateId?: string | null
): Promise<ResumeDesignRecord[]> {
  const rows = await prisma.resumeDesign.findMany({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
  });
  if (rows.length) return rows.map(toDesignRecord);

  // One default, however many first requests arrive at once
  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resume-design:${userId}`}))`;
    const existing = await tx.resumeDesign.findMany({ where: { userId } });
    if (existing.length) return existing;
    const settings = defaultDesign(getResumeTemplate(seedTemplateId).id);
    const row = await tx.resumeDesign.create({
      data: {
        userId,
        name: DEFAULT_NAME,
        templateId: settings.templateId,
        settings: asJson(settings),
        isDefault: true,
      },
    });
    return [row];
  });
  return created.map(toDesignRecord);
}

export async function getDesign(userId: string, id: string): Promise<ResumeDesignRecord> {
  const row = await prisma.resumeDesign.findFirst({ where: { id, userId } });
  if (!row) throw new AppError('Resume design not found', 404, 'NOT_FOUND');
  return toDesignRecord(row);
}

/** The design to use: the one named, else the default (made if need be). */
export async function designOrDefault(
  userId: string,
  id?: string | null,
  seedTemplateId?: string | null
): Promise<ResumeDesignRecord> {
  if (id) return getDesign(userId, id);
  const designs = await listDesigns(userId, seedTemplateId);
  return designs.find((d) => d.isDefault) ?? designs[0];
}

/**
 * A new design: a copy of `copyOf` (one of theirs), else the settings given,
 * else the defaults. Free candidates keep one; Premium up to five.
 */
export async function createDesign(
  userId: string,
  input: { name?: unknown; settings?: unknown; copyOf?: string | null },
  premium: boolean
): Promise<ResumeDesignRecord> {
  const limit = premium ? DESIGN_LIMIT.premium : DESIGN_LIMIT.free;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resume-design:${userId}`}))`;
    const count = await tx.resumeDesign.count({ where: { userId } });
    if (count >= limit) {
      throw premium
        ? new AppError(
            `You can keep up to ${DESIGN_LIMIT.premium} resume versions. Delete one to add another.`,
            409,
            'RESUME_DESIGN_LIMIT'
          )
        : new AppError(
            'More than one resume version comes with Candidate Premium',
            402,
            'PAYMENT_REQUIRED'
          );
    }
    let settings: ResumeDesignSettings;
    let name: string;
    if (input.copyOf) {
      const source = await tx.resumeDesign.findFirst({ where: { id: input.copyOf, userId } });
      if (!source) throw new AppError('Resume design not found', 404, 'NOT_FOUND');
      settings = normalizeDesign(source.settings);
      name = designName(input.name, designName(`${source.name} (copy)`));
    } else {
      settings = input.settings ? normalizeDesign(input.settings) : defaultDesign();
      name = designName(input.name, `Resume ${count + 1}`);
    }
    const row = await tx.resumeDesign.create({
      data: {
        userId,
        name,
        templateId: settings.templateId,
        settings: asJson(settings),
        isDefault: count === 0,
      },
    });
    return toDesignRecord(row);
  });
}

/** A design's new name, settings, or being made the default. */
export async function updateDesign(
  userId: string,
  id: string,
  input: { name?: unknown; settings?: unknown; isDefault?: unknown }
): Promise<ResumeDesignRecord> {
  const existing = await prisma.resumeDesign.findFirst({ where: { id, userId } });
  if (!existing) throw new AppError('Resume design not found', 404, 'NOT_FOUND');

  const data: Prisma.ResumeDesignUpdateInput = {};
  if (input.name !== undefined) data.name = designName(input.name, existing.name);
  if (input.settings !== undefined) {
    const settings = normalizeDesign(input.settings);
    data.settings = asJson(settings);
    data.templateId = settings.templateId;
  }
  const makeDefault = input.isDefault === true && !existing.isDefault;

  const row = await prisma.$transaction(async (tx) => {
    if (makeDefault) {
      await tx.resumeDesign.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
      data.isDefault = true;
    }
    return tx.resumeDesign.update({ where: { id }, data });
  });
  return toDesignRecord(row);
}

/**
 * Deletes a design; the last one stays (there is always a default). Says
 * which PDF it had (`pdfUrl`): the caller lets the file go
 * (resume-builder.service afterVersionDeleted).
 */
export async function deleteDesign(
  userId: string,
  id: string
): Promise<{ defaultId: string; pdfUrl: string | null }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resume-design:${userId}`}))`;
    const rows = await tx.resumeDesign.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
    const target = rows.find((r) => r.id === id);
    if (!target) throw new AppError('Resume design not found', 404, 'NOT_FOUND');
    if (rows.length === 1) {
      throw new AppError(
        'This is your only resume design; change it instead of deleting it',
        409,
        'RESUME_DESIGN_LAST'
      );
    }
    await tx.resumeDesign.delete({ where: { id } });
    let defaultRow = rows.find((r) => r.isDefault && r.id !== id);
    if (!defaultRow) {
      defaultRow = rows.find((r) => r.id !== id)!;
      await tx.resumeDesign.update({ where: { id: defaultRow.id }, data: { isDefault: true } });
    }
    return { defaultId: defaultRow.id, pdfUrl: target.generatedUrl };
  });
}
