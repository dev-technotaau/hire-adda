/**
 * The resume builder's server side (25 Nov 2026): a candidate's profile as
 * resume data, their photo when a design shows it, and making the PDF from
 * a design (saved to the profile and counted for the insights page). Used
 * by the builder's routes (controllers/resume-builder.controller.ts). The
 * older GET /me/resume/generate (a PDF in a template's defaults) was removed
 * on 26 Nov 2026: a GET that changed the resume could be set off by a link
 * from another site (the sign-in cookies go with a top-level GET).
 */
import crypto from 'crypto';
import { ResumeBuilderAction, ResumeBuilderOutcome } from '@prisma/client';
import prisma from '../config/prisma';
import { AppError } from '../middleware/error';
import { candidateService } from './candidate.service';
import { getResumeTemplate } from '../config/resume-templates';
import {
  normalizeDesign,
  premiumFeaturesUsed,
  PREMIUM_FEATURE_LABELS,
  type PremiumFeature,
  type ResumeDesignSettings,
} from './resume-design';
import { ACCENT_PALETTE } from './resume-theme';
import { resumeDataFromProfile, resumeSections, type ResumeData } from './resume-document';
import { profilePhotoLink, resumePhotoDataUri } from './resume-photo';
import { resumeGenerator } from './resume-generator.service';
import type { ResumeDesignPdf, ResumeDesignRecord } from './resume-design.service';
import { notReadyMessage, resumeCheckup } from './resume-checkup';
import { buildResumeView } from './resume-view';
import { refreshProfileCompletenessLater } from './profile-completeness';
import {
  deleteResumeFileUnlessSent,
  newestVersionPdf,
  previousPdfOf,
  regeneratedProfileData,
} from './resume-file-retention';

export type Profile = Awaited<ReturnType<typeof candidateService.getProfile>>;

/** The account's mobile number: a resume can use it when the profile has no phone. */
async function accountMobile(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mobileNumber: true },
  });
  return user?.mobileNumber ?? null;
}

export interface ResumeInputs {
  profile: Profile;
  mobileNumber: string | null;
  /** Everything the profile holds; a design decides what of it shows */
  data: ResumeData;
  photoLink: string | null;
}

export async function loadInputs(userId: string): Promise<ResumeInputs> {
  const [profile, mobileNumber] = await Promise.all([
    candidateService.getProfile(userId),
    accountMobile(userId),
  ]);
  return {
    profile,
    mobileNumber,
    data: resumeDataFromProfile(
      { ...profile, mobileNumber },
      { preferences: true, personal: true }
    ),
    photoLink: profilePhotoLink(profile),
  };
}

/** Whether a design shows the photo (the template has a place for it and it's on). */
export function showsPhoto(design: ResumeDesignSettings): boolean {
  const template = getResumeTemplate(design.templateId);
  return template.photo && (design.photo.show ?? template.photoDefault);
}

export async function photoFor(design: ResumeDesignSettings, link: string | null) {
  return showsPhoto(design) && link ? resumePhotoDataUri(link) : null;
}

/** What the insights page counts about a design (no free text) */
export function designSummary(design: ResumeDesignSettings) {
  const template = getResumeTemplate(design.templateId);
  return {
    accent: design.accent ?? template.accentColor,
    customAccent: Boolean(design.accent && !ACCENT_PALETTE.some((c) => c.hex === design.accent)),
    font: design.font ?? template.font,
    fontSize: design.fontSize,
    density: design.density,
    detail: design.detail,
    onePageStep: design.detail === 'onepage' ? design.fit : null,
    pageNumbers: design.pageNumbers,
    fineTuned:
      design.fineTune.margin !== null ||
      design.fineTune.lineHeight !== null ||
      design.fineTune.sectionGap !== null,
    pageSize: design.pageSize,
    dateFormat: design.dateFormat,
    photo: showsPhoto(design),
    skillStyle: design.skillStyle === 'auto' ? template.skillStyle : design.skillStyle,
    hiddenSections: design.sections.hidden.length,
    renamedSections: Object.keys(design.sections.titles).length,
    reordered: design.sections.order.length > 0,
    hiddenItems: design.hiddenItems.length,
    customHeadline: Boolean(design.headline),
    customSummary: Boolean(design.summary),
    premiumFeatures: premiumFeaturesUsed(design),
  };
}

/**
 * Whether a saved version is locked for this candidate: they have no
 * Premium, kept more than one version (made with Premium), and this isn't
 * their default. Their default stays usable; making another one the default
 * moves that.
 */
export async function versionLocked(
  userId: string,
  design: { id: string; isDefault: boolean } | null,
  premium: boolean
): Promise<boolean> {
  if (premium || !design || design.isDefault) return false;
  const count = await prisma.resumeDesign.count({ where: { userId } });
  return count > 1;
}

/** The 402 for a design's Premium choices (and a locked version), as the builder reads it. */
export function premiumRequired(features: PremiumFeature[]): AppError {
  const names = features.map((f) => PREMIUM_FEATURE_LABELS[f]);
  const error = new AppError(
    `${names.join(', ')} ${names.length === 1 ? 'needs' : 'need'} Candidate Premium`,
    402,
    'PAYMENT_REQUIRED'
  ) as AppError & { details?: { premiumFeatures: PremiumFeature[] } };
  error.details = { premiumFeatures: features };
  return error;
}

/**
 * Makes the PDF in a design and keeps it as that version's PDF (26 Nov
 * 2026: each version keeps its own) and as the candidate's latest generated
 * resume. The profile resume moves to it only when it was this version's
 * earlier PDF. Counted for the resume insights page, refused attempts and
 * failures included.
 */
export async function generateForUser(
  userId: string,
  design: ResumeDesignSettings,
  designId: string | null,
  version: { id: string; isDefault: boolean } | null = null
): Promise<{
  url: string;
  generatedAt: string;
  template: string;
  designId: string | null;
  /** A one-page design printed at a later step than its own (the profile grew) */
  fit?: number;
  /** It is the profile resume now (it was this version's PDF that employers got) */
  isProfileResume: boolean;
}> {
  const started = Date.now();
  const options = {
    personal: design.include.personal,
    preferences: design.include.availability,
    declaration: design.include.declaration,
    design: designSummary(design),
  };
  let premium = false;
  try {
    const [inputs, hasPremium] = await Promise.all([
      loadInputs(userId),
      resumeGenerator.hasPremium(userId),
    ]);
    premium = hasPremium;
    // A version kept from Premium, not the default: Premium again (or make it the default)
    if (await versionLocked(userId, version, premium)) {
      throw premiumRequired(['versions', ...premiumFeaturesUsed(design)]);
    }
    // What the resume can't be made without (resume-checkup.ts), named
    const checkup = resumeCheckup(inputs, design);
    if (!checkup.canGenerate) {
      const error = new AppError(notReadyMessage(checkup), 400, 'RESUME_NOT_READY') as AppError & {
        details?: { missing: string[] };
      };
      error.details = { missing: checkup.errors.map((e) => e.field) };
      throw error;
    }
    const photo = await photoFor(design, inputs.photoLink);
    let fit: number | undefined;
    const pdf = await resumeGenerator.generateResume(inputs.data, {
      design,
      photo,
      userId,
      onFit: (step) => (fit = step),
    });
    // The version keeps the step its PDF needed, so the builder shows the same
    const printed = fit !== undefined ? normalizeDesign({ ...design, fit }) : design;
    if (fit !== undefined && designId) {
      const { updateDesign } = await import('./resume-design.service');
      await updateDesign(userId, designId, { settings: printed }).catch(() => undefined);
    }

    // Save to R2 first: should the upload fail, the old resume is still there
    const { uploadFileToR2 } = await import('../services/storage.service');
    const filename = `resume-${inputs.profile.user.firstName || 'candidate'}-${Date.now()}.pdf`;
    const { url } = await uploadFileToR2(pdf, filename, 'generated-resumes', 'application/pdf');

    // This version's earlier PDF is replaced; the profile resume follows it
    // only when it was that one (regeneratedProfileData)
    const previous = await previousPdfOf(userId, designId, inputs.profile.generatedResumeUrl);
    const profileData = regeneratedProfileData(inputs.profile, url, new Date(), previous);
    const now = profileData.generatedResumeAt;
    await prisma.$transaction([
      prisma.candidateProfile.update({ where: { userId }, data: profileData }),
      ...(designId
        ? [
            prisma.resumeDesign.update({
              where: { id: designId },
              data: {
                generatedUrl: url,
                generatedHash: resumeFingerprint(inputs, printed),
                lastGeneratedAt: now,
              },
            }),
          ]
        : []),
    ]);
    // The earlier file goes, unless something still holds it (an application,
    // the profile, another version)
    void deleteResumeFileUnlessSent(inputs.profile.id, previous);
    // A resume is an essential of the profile's score
    refreshProfileCompletenessLater(userId);
    const isProfileResume = (profileData.resume ?? inputs.profile.resume) === url;

    const { recordResumeEvent } = await import('../services/resume-insights.service');
    // The sections as printed (a design can leave some off)
    const shown = resumeSections(inputs.data).filter(
      (s) =>
        !design.sections.hidden.includes(s as never) &&
        !(s === 'availability' && !design.include.availability) &&
        !(s === 'personal' && !design.include.personal)
    );
    await recordResumeEvent({
      userId,
      action: ResumeBuilderAction.GENERATE,
      templateId: design.templateId,
      premium,
      durationMs: Date.now() - started,
      bytes: pdf.length,
      sections: shown,
      options,
    });
    return {
      url,
      generatedAt: now.toISOString(),
      template: design.templateId,
      designId,
      fit,
      isProfileResume,
    };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    const refused = code === 'PAYMENT_REQUIRED' || code === 'RESUME_NOT_READY';
    const { recordResumeEvent } = await import('../services/resume-insights.service');
    await recordResumeEvent({
      userId,
      action: ResumeBuilderAction.GENERATE,
      templateId: design.templateId,
      outcome: refused ? ResumeBuilderOutcome.BLOCKED : ResumeBuilderOutcome.FAILED,
      premium,
      durationMs: Date.now() - started,
      options,
      errorCode: typeof code === 'string' ? code : 'GENERATION_FAILED',
    });
    throw error;
  }
}

// ── Each version's PDF (26 Nov 2026) ───────────────────────────────────

/** The declaration's date, fixed: a new day isn't a change to the resume */
const FINGERPRINT_DAY = new Date(0);

/**
 * What a PDF of a version prints, as a fingerprint: the resume laid out in
 * the design (resume-view's model, with the photo's link when it shows) and
 * the design itself. A version whose fingerprint now differs from its PDF's
 * has an out-of-date PDF: the profile or the design changed since it was made.
 */
export function resumeFingerprint(inputs: ResumeInputs, design: ResumeDesignSettings): string {
  const view = buildResumeView(inputs.data, design, {
    mode: 'pdf',
    photo: showsPhoto(design) ? inputs.photoLink : null,
    now: FINGERPRINT_DAY,
  });
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ v: 1, design, view }))
    .digest('hex');
}

/** A version's PDF, with whether it is up to date and the profile resume */
export function pdfStatus(
  inputs: ResumeInputs,
  version: { settings: ResumeDesignSettings; pdf: { url: string; at: string | null } | null },
  hash: string | null | undefined
): ResumeDesignPdf | null {
  if (!version.pdf) return null;
  return {
    url: version.pdf.url,
    at: version.pdf.at,
    upToDate: hash ? resumeFingerprint(inputs, version.settings) === hash : null,
    isProfileResume: Boolean(inputs.profile.resume) && inputs.profile.resume === version.pdf.url,
  };
}

/** The versions with their PDFs' status filled in (the builder's list) */
export async function withPdfStatus(
  userId: string,
  inputs: ResumeInputs,
  records: ResumeDesignRecord[]
): Promise<ResumeDesignRecord[]> {
  if (!records.some((r) => r.pdf)) return records;
  const rows = await prisma.resumeDesign.findMany({
    where: { userId, generatedUrl: { not: null } },
    select: { id: true, generatedHash: true },
  });
  const hashes = new Map(rows.map((r) => [r.id, r.generatedHash]));
  return records.map((r) => ({ ...r, pdf: pdfStatus(inputs, r, hashes.get(r.id)) }));
}

/** A version's PDF, its status filled in (the preview's, for the version on screen) */
export async function versionPdfStatus(
  userId: string,
  inputs: ResumeInputs,
  designId: string,
  design: ResumeDesignSettings
): Promise<ResumeDesignPdf | null> {
  const row = await prisma.resumeDesign.findFirst({
    where: { id: designId, userId },
    select: { generatedUrl: true, generatedHash: true, lastGeneratedAt: true },
  });
  if (!row?.generatedUrl) return null;
  const at = row.lastGeneratedAt ? row.lastGeneratedAt.toISOString() : null;
  return pdfStatus(
    inputs,
    { settings: design, pdf: { url: row.generatedUrl, at } },
    row.generatedHash
  );
}

export interface ResumePdfEntry {
  /** The version it was made from (null: made before versions kept their PDFs) */
  designId: string | null;
  name: string;
  isDefault: boolean;
  templateId: string | null;
  url: string;
  at: string | null;
  upToDate: boolean | null;
  isProfileResume: boolean;
}

export type ProfileResumeSource =
  | { kind: 'uploaded' }
  | {
      kind: 'generated';
      designId: string | null;
      name: string;
      upToDate: boolean | null;
      at: string | null;
    };

/**
 * The profile page's list (GET /me/resume/pdfs): each version's PDF, and
 * what the profile resume is (an upload, or which version's PDF and whether
 * that one is up to date: employers get it).
 */
export async function resumePdfs(
  userId: string
): Promise<{ pdfs: ResumePdfEntry[]; profileResume: ProfileResumeSource | null }> {
  const [inputs, rows] = await Promise.all([
    loadInputs(userId),
    prisma.resumeDesign.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { lastGeneratedAt: { sort: 'desc', nulls: 'last' } }],
    }),
  ]);
  const resume = inputs.profile.resume ?? null;
  const pdfs: ResumePdfEntry[] = [];
  for (const row of rows) {
    if (!row.generatedUrl) continue;
    const settings = normalizeDesign(row.settings);
    const at = row.lastGeneratedAt ? row.lastGeneratedAt.toISOString() : null;
    const status = pdfStatus(
      inputs,
      { settings, pdf: { url: row.generatedUrl, at } },
      row.generatedHash
    );
    if (!status) continue;
    pdfs.push({
      designId: row.id,
      name: row.name,
      isDefault: row.isDefault,
      templateId: settings.templateId,
      ...status,
    });
  }
  // The generated resume no version holds (made before versions kept their
  // PDFs, or its version was deleted while it was the profile resume)
  const latest = inputs.profile.generatedResumeUrl;
  if (latest && !pdfs.some((p) => p.url === latest)) {
    pdfs.push({
      designId: null,
      name: 'Earlier generated resume',
      isDefault: false,
      templateId: null,
      url: latest,
      at: inputs.profile.generatedResumeAt ? inputs.profile.generatedResumeAt.toISOString() : null,
      upToDate: null,
      isProfileResume: resume === latest,
    });
  }
  const used = pdfs.find((p) => p.isProfileResume);
  let profileResume: ProfileResumeSource | null = null;
  if (resume) {
    profileResume = used
      ? {
          kind: 'generated',
          designId: used.designId,
          name: used.name,
          upToDate: used.upToDate,
          at: used.at,
        }
      : { kind: 'uploaded' };
  }
  return { pdfs, profileResume };
}

/**
 * A version's PDF taken off (DELETE /me/resume/designs/:id/pdf). When it was
 * the profile resume it comes off the profile too; "the generated resume"
 * moves to the newest other version's PDF. The file goes unless an
 * application was sent with it.
 */
export async function removeVersionPdf(
  userId: string,
  designId: string
): Promise<{ removed: boolean }> {
  const version = await prisma.resumeDesign.findFirst({
    where: { id: designId, userId },
    select: { generatedUrl: true },
  });
  if (!version) throw new AppError('Resume design not found', 404, 'NOT_FOUND');
  const url = version.generatedUrl;
  if (!url) return { removed: false };
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: { id: true, resume: true, generatedResumeUrl: true },
  });
  const next = profile?.generatedResumeUrl === url ? await newestVersionPdf(userId, url) : null;
  const profileData = profile
    ? {
        ...(profile.resume === url
          ? {
              resume: null,
              resumeOriginalName: null,
              resumeSize: null,
              resumeMimeType: null,
              resumeUploadedAt: null,
            }
          : {}),
        ...(profile.generatedResumeUrl === url
          ? { generatedResumeUrl: next?.url ?? null, generatedResumeAt: next?.at ?? null }
          : {}),
      }
    : null;
  await prisma.$transaction([
    prisma.resumeDesign.update({
      where: { id: designId },
      data: { generatedUrl: null, generatedHash: null },
    }),
    ...(profileData && Object.keys(profileData).length
      ? [prisma.candidateProfile.update({ where: { userId }, data: profileData })]
      : []),
  ]);
  if (profile) void deleteResumeFileUnlessSent(profile.id, url);
  refreshProfileCompletenessLater(userId);
  return { removed: true };
}

/**
 * After a version is deleted, its PDF (`pdfUrl`): "the generated resume"
 * moves to the newest other version's PDF unless it is the profile resume
 * (that one stays, still marked as generated), and the file goes unless
 * something still holds it.
 */
export async function afterVersionDeleted(userId: string, pdfUrl: string | null): Promise<void> {
  if (!pdfUrl) return;
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: { id: true, resume: true, generatedResumeUrl: true },
  });
  if (!profile) return;
  if (profile.generatedResumeUrl === pdfUrl && profile.resume !== pdfUrl) {
    const next = await newestVersionPdf(userId, pdfUrl);
    await prisma.candidateProfile.update({
      where: { userId },
      data: { generatedResumeUrl: next?.url ?? null, generatedResumeAt: next?.at ?? null },
    });
    refreshProfileCompletenessLater(userId);
  }
  void deleteResumeFileUnlessSent(profile.id, pdfUrl);
}
