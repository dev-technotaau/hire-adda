/**
 * The resume builder (25 Nov 2026): the candidate's own resume in any of
 * the 15 templates, designed in a panel (colour, fonts, spacing, photo,
 * contact details, sections and entries), previewed live and saved as up
 * to five versions with Premium (one without).
 *
 *   GET    /candidates/me/resume/builder        everything the builder needs to open
 *   POST   /candidates/me/resume/preview        the resume in a design (live preview)
 *   POST   /candidates/me/resume/gallery        the resume in every template (the gallery)
 *   GET    /candidates/me/resume/designs        the saved versions
 *   POST   /candidates/me/resume/designs        a new version (Premium beyond one)
 *   PUT    /candidates/me/resume/designs/:id    a version's choices, name, or made the default
 *   DELETE /candidates/me/resume/designs/:id    a version deleted (the last one stays)
 *   GET    /candidates/me/resume/designs/:id/text  the resume as plain text (free)
 *   DELETE /candidates/me/resume/designs/:id/pdf   a version's PDF taken off
 *   GET    /candidates/me/resume/pdfs           each version's PDF, and what the profile resume is
 *   POST   /candidates/me/resume/generate       the PDF from a version, kept as that version's
 *
 * The preview and gallery show Premium choices to everyone: as HTML to a
 * candidate with Premium, and as a picture with a "Premium preview" mark
 * drawn in to one without (resume-raster.ts: HTML could be copied and
 * printed). The PDF needs Premium for them (402 with the choices named,
 * resume-generator.service).
 */
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/error';
import { RESUME_TEMPLATES } from '../config/resume-templates';
import {
  DATE_FORMATS,
  DEFAULT_SECTION_TITLES,
  FINE_TUNE,
  FREE_FONT_PAIRINGS,
  MAX_HEADLINE_LENGTH,
  MAX_SUMMARY_LENGTH,
  MAX_TITLE_LENGTH,
  MOVABLE_SECTIONS,
  normalizeDesign,
  ONE_PAGE_MAX,
  premiumFeaturesUsed,
  PREMIUM_FEATURE_LABELS,
  PREMIUM_SKILL_STYLES,
  RESUME_SECTION_IDS,
  withoutPremiumFeatures,
  type PremiumFeature,
  type ResumeDesignSettings,
} from '../services/resume-design';
import { FONT_FAMILIES, FONT_PAIRINGS } from '../services/resume-fonts';
import { ACCENT_PALETTE, FREE_COLOUR_COUNT } from '../services/resume-theme';
import { resumeOutline } from '../services/resume-view';
import { resumeCheckup } from '../services/resume-checkup';
import { resumePhotoDataUri } from '../services/resume-photo';
import { resumeGenerator } from '../services/resume-generator.service';
import { clientGone, type ResumeShot } from '../services/resume-raster';
import * as designs from '../services/resume-design.service';
import {
  afterVersionDeleted,
  generateForUser,
  loadInputs,
  photoFor,
  premiumRequired,
  removeVersionPdf,
  resumePdfs,
  showsPhoto,
  versionLocked,
  versionPdfStatus,
  withPdfStatus,
} from '../services/resume-builder.service';

const userIdOf = (req: Request): string => {
  if (!req.user) throw new AppError('Not authorized', 401);
  return req.user.id;
};

/** The design in a request body (`design`), read through normalizeDesign. */
function designFrom(body: unknown): ResumeDesignSettings {
  const design = (body as { design?: unknown } | undefined)?.design;
  if (!design || typeof design !== 'object') {
    throw new AppError('A design is required', 400, 'VALIDATION_ERROR');
  }
  return normalizeDesign(design);
}

/** The catalogue the panel offers (the same for everyone; `free` says what's free) */
function builderCatalogue() {
  return {
    templates: RESUME_TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      requiresPremium: t.requiresPremium,
      accentColor: t.accentColor,
      layout: t.layout,
      sidebar: t.sidebar ?? null,
      font: t.font,
      skillStyle: t.skillStyle,
      photo: t.photo,
      photoDefault: t.photoDefault,
      icons: t.icons,
      ats: t.ats,
      bestFor: t.bestFor,
      tags: t.tags,
      isNew: t.isNew === true,
    })),
    palette: ACCENT_PALETTE.map((c, i) => ({ ...c, free: i < FREE_COLOUR_COUNT })),
    fonts: FONT_PAIRINGS.map((p) => ({
      ...p,
      headingFamily: FONT_FAMILIES[p.heading].name,
      bodyFamily: FONT_FAMILIES[p.body].name,
      free: FREE_FONT_PAIRINGS.includes(p.id),
    })),
    sections: RESUME_SECTION_IDS.map((id) => ({
      id,
      defaultTitle: DEFAULT_SECTION_TITLES[id],
      movable: MOVABLE_SECTIONS.includes(id),
    })),
    dateFormats: DATE_FORMATS,
    premiumSkillStyles: PREMIUM_SKILL_STYLES,
    premiumFeatureLabels: PREMIUM_FEATURE_LABELS,
    fineTune: FINE_TUNE,
    onePageMax: ONE_PAGE_MAX,
    limits: {
      designs: designs.DESIGN_LIMIT,
      designName: designs.MAX_DESIGN_NAME,
      sectionTitle: MAX_TITLE_LENGTH,
      headline: MAX_HEADLINE_LENGTH,
      summary: MAX_SUMMARY_LENGTH,
    },
  };
}

/** GET /me/resume/builder: what the builder needs to open. */
export const getResumeBuilder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const { lastGeneratedTemplate } = await import('../services/resume-insights.service');
    const [inputs, premium, seed] = await Promise.all([
      loadInputs(userId),
      resumeGenerator.hasPremium(userId),
      lastGeneratedTemplate(userId).catch(() => null),
    ]);
    const list = await designs.listDesigns(userId, seed);
    // For the version the builder opens with (the default); each preview
    // brings the checkup for the design as it changes
    const opening = list.find((d) => d.isDefault) ?? list[0];
    const readiness = resumeCheckup(inputs, opening?.settings);
    res.status(200).json({
      status: 'success',
      data: {
        ...builderCatalogue(),
        premium,
        // Each version's PDF with whether it is up to date and the profile resume
        designs: await withPdfStatus(userId, inputs, list),
        readiness,
        hasPhoto: Boolean(inputs.photoLink),
        /** What the title line, summary and declaration use unless the design says otherwise */
        profile: {
          name: inputs.data.fullName,
          headline: inputs.data.headline ?? null,
          summary: inputs.data.summary ?? null,
          city: (inputs.data.location ?? '').split(',')[0]?.trim() || null,
          // What the optional contact details and the career break would show
          // (the panel offers each only when the profile has it)
          altEmail: inputs.data.altEmail ?? null,
          altPhone: inputs.data.altPhone ?? null,
          pronouns: inputs.data.pronouns ?? null,
          address: inputs.data.address ?? null,
          careerBreak: inputs.data.careerBreak ?? null,
        },
        links: (inputs.data.links ?? []).map((l) => l.kind),
        generated: inputs.profile.generatedResumeUrl
          ? {
              url: inputs.profile.generatedResumeUrl,
              at: inputs.profile.generatedResumeAt,
              isProfileResume: inputs.profile.resume === inputs.profile.generatedResumeUrl,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /me/resume/preview { design }: the resume (HTML, or a picture of a
 * Premium design for a candidate without Premium), and what the panel lists.
 */
export const previewResumeDesign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const design = designFrom(req.body);
    const [inputs, premium] = await Promise.all([
      loadInputs(userId),
      resumeGenerator.hasPremium(userId),
    ]);
    // The version being designed (`designId`): one kept from Premium is marked too
    const designId = (req.body as { designId?: unknown } | undefined)?.designId;
    const version =
      typeof designId === 'string'
        ? await designs.getDesign(userId, designId).catch(() => null)
        : null;
    const premiumFeatures: PremiumFeature[] = [
      ...((await versionLocked(userId, version, premium)) ? (['versions'] as const) : []),
      ...premiumFeaturesUsed(design),
    ];
    const locked = premiumFeatures.length > 0 && !premium;
    // A template tried in the builder, for the insights page (once per
    // candidate and template every ten minutes); the profile page's card
    // shows the saved design and isn't counted (`record: false`)
    if ((req.body as { record?: unknown } | undefined)?.record !== false) {
      const { recordPreviewOpened } = await import('../services/resume-insights.service');
      void recordPreviewOpened(userId, design.templateId, premium).catch(() => undefined);
    }
    const photo = await photoFor(design, inputs.photoLink);
    let html: string | null = null;
    let image: ResumeShot | null = null;
    let page;
    // One page: the step and what it changed. As HTML the builder measures
    // and searches the steps itself; as a picture the server searches when
    // the builder asks (`fitSearch`, after a change), in the picture queue
    let fit: { step: number; notes: string[]; fits?: boolean } | null = null;
    if (locked) {
      const picture = await resumeGenerator.lockedPicture(inputs.data, design, {
        photo,
        who: userId,
        signal: clientGone(res),
        fitSearch: (req.body as { fitSearch?: unknown } | undefined)?.fitSearch === true,
      });
      ({ image, page, fit } = picture);
    } else {
      ({ html, page, fit } = resumeGenerator.renderDesign(inputs.data, design, { photo }));
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({
      status: 'success',
      data: {
        html,
        image,
        page,
        fit,
        premium,
        premiumFeatures,
        locked,
        outline: resumeOutline(inputs.data, design),
        // What this resume has and what would make it stronger (resume-checkup.ts)
        checkup: resumeCheckup(inputs, design),
        // The version's PDF, and whether it still matches this design and profile
        pdf:
          typeof designId === 'string'
            ? await versionPdfStatus(userId, inputs, designId, design)
            : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /me/resume/gallery { design }: the candidate's resume in every
 * template with this design's other choices (each template's own colour and
 * fonts unless the candidate picked theirs), for the gallery. For a
 * candidate without Premium, a Premium template shows its sample as a
 * picture (sample: true): its HTML is the design itself, and drawing the
 * candidate's own resume in each would cost seconds of CPU per visit
 * (resume-raster.ts). Picking one shows their resume in it. A free
 * template shows with the design's free choices only (its HTML would show
 * the Premium ones unmarked).
 */
export const resumeGallery = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const design = designFrom(req.body);
    const [inputs, premium] = await Promise.all([
      loadInputs(userId),
      resumeGenerator.hasPremium(userId),
    ]);
    const photo = inputs.photoLink ? await resumePhotoDataUri(inputs.photoLink) : null;
    const previews: Record<
      string,
      { html?: string; image?: ResumeShot; locked: boolean; sample?: boolean }
    > = {};
    for (const template of RESUME_TEMPLATES) {
      const variant = normalizeDesign({ ...design, templateId: template.id });
      if (!premium && template.requiresPremium) {
        const { image } = await resumeGenerator.sample(template.id, { premium, size: 'card' });
        previews[template.id] = { image, locked: true, sample: true };
        continue;
      }
      const free = premium ? variant : withoutPremiumFeatures(variant, template.id);
      const shown = showsPhoto(free) ? photo : null;
      previews[template.id] = {
        html: resumeGenerator.renderDesign(inputs.data, free, { photo: shown }).html,
        locked: false,
      };
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ status: 'success', data: previews });
  } catch (error) {
    next(error);
  }
};

/** GET /me/resume/designs */
export const listResumeDesigns = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    // The first design keeps the template the candidate last generated with
    const { lastGeneratedTemplate } = await import('../services/resume-insights.service');
    const seed = await lastGeneratedTemplate(userId).catch(() => null);
    res.status(200).json({ status: 'success', data: await designs.listDesigns(userId, seed) });
  } catch (error) {
    next(error);
  }
};

/** POST /me/resume/designs { name?, settings?, copyOf? } */
export const createResumeDesign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const body = (req.body ?? {}) as { name?: unknown; settings?: unknown; copyOf?: unknown };
    const premium = await resumeGenerator.hasPremium(userId);
    const created = await designs.createDesign(
      userId,
      {
        name: body.name,
        settings: body.settings,
        copyOf: typeof body.copyOf === 'string' ? body.copyOf : null,
      },
      premium
    );
    res.status(201).json({ status: 'success', data: created });
  } catch (error) {
    next(error);
  }
};

/** PUT /me/resume/designs/:id { name?, settings?, isDefault? } */
export const updateResumeDesign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const body = (req.body ?? {}) as { name?: unknown; settings?: unknown; isDefault?: unknown };
    const updated = await designs.updateDesign(userId, String(req.params.id), body);
    res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    next(error);
  }
};

/** DELETE /me/resume/designs/:id: its PDF goes too, unless the profile or an application holds it */
export const deleteResumeDesign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const { defaultId, pdfUrl } = await designs.deleteDesign(userId, String(req.params.id));
    await afterVersionDeleted(userId, pdfUrl);
    res.status(200).json({ status: 'success', data: { defaultId } });
  } catch (error) {
    next(error);
  }
};

/** DELETE /me/resume/designs/:id/pdf: the version's PDF taken off (resume-builder.service) */
export const removeResumeDesignPdf = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const result = await removeVersionPdf(userId, String(req.params.id));
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /me/resume/pdfs: each version's PDF (with whether it is up to date),
 * and what the profile resume is: the profile page's list and its warning
 * when employers are getting an out-of-date PDF.
 */
export const listResumePdfs = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ status: 'success', data: await resumePdfs(userId) });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /me/resume/designs/:id/pdf: a version's own PDF, through the API: the
 * file is kept private (docs/r2-storage/PLAN.md). Shown in place, or saved
 * with ?download=1.
 */
export const resumeDesignPdf = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const design = await designs.getDesign(userIdOf(req), String(req.params.id));
    const { extractR2KeyFromUrl } = await import('../services/storage.service');
    const key = design.pdf ? extractR2KeyFromUrl(design.pdf.url) : null;
    if (!key) throw new AppError('This version has no PDF.', 404, 'RESUME_PDF_NOT_FOUND');
    const base =
      design.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'resume';
    const { sendStoredFile } = await import('../utils/send-document');
    await sendStoredFile(
      res,
      { key, fileName: `${base}.pdf`, mimeType: 'application/pdf' },
      req.query.download === '1' ? 'attachment' : 'inline'
    );
  } catch (error) {
    next(error);
  }
};

/** GET /me/resume/designs/:id/text: the resume as plain text (a .txt download). */
export const resumeDesignText = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const [design, inputs, premium] = await Promise.all([
      designs.getDesign(userId, String(req.params.id)),
      loadInputs(userId),
      resumeGenerator.hasPremium(userId),
    ]);
    if (await versionLocked(userId, design, premium)) throw premiumRequired(['versions']);
    // The text carries no design, but hidden entries and a title or summary
    // for one resume are Premium: without it, the text leaves them out
    const settings = premium ? design.settings : withoutPremiumFeatures(design.settings);
    const { resumePlainText } = await import('../services/resume-text');
    const text = resumePlainText(inputs.data, settings);
    const base =
      `${inputs.profile.user.firstName ?? 'resume'}-${inputs.profile.user.lastName ?? ''}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'resume';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}-resume.txt"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(text);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /me/resume/generate { designId?, design? }: the PDF from a saved
 * version (the default when none is named). A `design` sent along is saved
 * to that version first, so the PDF is exactly what the builder shows.
 */
export const generateResumeFromDesign = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = userIdOf(req);
    const body = (req.body ?? {}) as { designId?: unknown; design?: unknown };
    const designId = typeof body.designId === 'string' ? body.designId : null;
    const { lastGeneratedTemplate } = await import('../services/resume-insights.service');
    const seed = designId ? null : await lastGeneratedTemplate(userId).catch(() => null);
    let record = await designs.designOrDefault(userId, designId, seed);
    if (body.design && typeof body.design === 'object') {
      record = await designs.updateDesign(userId, record.id, { settings: body.design });
    }
    const result = await generateForUser(userId, record.settings, record.id, record);
    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    next(error);
  }
};
