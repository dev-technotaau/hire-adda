import logger from '../config/logger';
import { AppError } from '../exceptions';
import {
  RESUME_TEMPLATES,
  DEFAULT_RESUME_TEMPLATE_ID,
  getResumeTemplate,
  type ResumeTemplateConfig,
} from '../config/resume-templates';
import {
  defaultDesign,
  normalizeDesign,
  ONE_PAGE_MAX,
  premiumFeaturesUsed,
  PREMIUM_FEATURE_LABELS,
  type PremiumFeature,
  type ResumeDesignSettings,
} from './resume-design';
import { resumeRenderer, type RenderedResume } from './resume-render';
import type { Page } from 'puppeteer';
import { DEMO_RESUME, DEMO_PHOTO } from './resume-demo';
import type { ResumeData } from './resume-document';
import { fontPairing } from './resume-fonts';
import { stampPageNumbers } from './resume-page-numbers';
import {
  fittedShot,
  loadPerCore,
  resumeShots,
  SHEET_MAX_PAGES,
  SHEET_SCALE,
  THUMB_CROP,
  THUMB_SCALE,
  type ResumeShot,
} from './resume-raster';
import type { ResumePageGeometry } from './resume-styles';
import { countPdfJob, pdfQueueWaiting } from '../utils/pdf-metrics';
import { withTab } from '../utils/shared-browser';

// What a resume holds lives with the mapping from the profile (resume-document.ts)
export type { ResumeData, ResumeOptions } from './resume-document';

export interface GenerateResumeOptions {
  /**
   * Template id from `RESUME_TEMPLATES`. Falls back to the free default
   * (`classic`) when omitted. Used when no `design` is given.
   */
  templateId?: string;
  /** The design to print (resume-design.ts); the template's defaults when omitted */
  design?: ResumeDesignSettings;
  /**
   * A one-page design printed at another step than its own (the profile
   * changed since the builder fitted it): told the step that fits now
   */
  onFit?: (step: number) => void;
  /** The profile photo as a data: URI, for designs that show it */
  photo?: string | null;
  /**
   * Caller's user id — used to verify the candidate-Premium entitlement
   * when the design uses anything premium. Required for those.
   */
  userId?: string;
}

/** PDFs rendered at once on one server; more wait their turn (each is a Chromium page) */
const MAX_CONCURRENT_PDFS = 2;
/**
 * No PDF starts while the machine's 1-minute load per core is above this:
 * the candidate is asked to try again in a minute (resume pictures stop
 * well before, at 0.6: resume-raster.ts)
 */
const MAX_LOAD_PER_CORE = 0.9;
/** How long a PDF may wait for its turn before the candidate is asked to retry */
const QUEUE_TIMEOUT_MS = 30_000;
const RENDER_TIMEOUT_MS = 30_000;

/** The PDF can't start now (the server's load, or the wait for a turn ran out): counted */
function busy(): AppError {
  countPdfJob('resume_pdf', 'busy');
  return new AppError(
    'Lots of resumes are being made right now. Please try again in a minute.',
    503,
    'RESUME_BUSY'
  );
}

/** A small queue: at most `limit` jobs run at once (the waiting ones are counted). */
class Gate {
  private running = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  private counted() {
    pdfQueueWaiting.set({ queue: 'resume_pdf' }, this.waiting.length);
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = this.waiting.indexOf(go);
          if (i !== -1) this.waiting.splice(i, 1);
          this.counted();
          reject(busy());
        }, QUEUE_TIMEOUT_MS);
        const go = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiting.push(go);
        this.counted();
      });
    }
    this.running++;
    try {
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
      this.counted();
    }
  }
}

export class ResumeGeneratorService {
  private static instance: ResumeGeneratorService;
  private readonly gate = new Gate(MAX_CONCURRENT_PDFS);
  /** The demo previews: the same until the templates change (a deploy) */
  private previewCache = new Map<string, string>();
  private sampleCache = new Map<string, RenderedResume>();

  private constructor() {}

  public static getInstance(): ResumeGeneratorService {
    if (!ResumeGeneratorService.instance) {
      ResumeGeneratorService.instance = new ResumeGeneratorService();
    }
    return ResumeGeneratorService.instance;
  }

  /** All available templates (the builder's gallery and the profile page). */
  public listTemplates(): ResumeTemplateConfig[] {
    return RESUME_TEMPLATES;
  }

  /** Whether the candidate has Candidate Premium (the premium templates and controls) right now. */
  public async hasPremium(userId: string): Promise<boolean> {
    try {
      const { getActiveEntitlementsForUser } = await import('./entitlement.service');
      const snapshot = await getActiveEntitlementsForUser(userId);
      return Boolean(snapshot.features['feature.candidate_ai_resume_premium']);
    } catch {
      return false;
    }
  }

  /**
   * Refuses a design that uses Premium choices unless the candidate has
   * Premium, naming the choices (402, so the builder can offer the upgrade
   * or switching those choices back).
   */
  private async assertCanUse(design: ResumeDesignSettings, userId: string | undefined) {
    const used = premiumFeaturesUsed(design);
    if (!used.length) return;
    if (userId && (await this.hasPremium(userId))) return;
    const names = used.map((f) => PREMIUM_FEATURE_LABELS[f]);
    const template = getResumeTemplate(design.templateId);
    const message = used.includes('template')
      ? `Template "${template.name}" needs Candidate Premium`
      : `${names.join(', ')} ${names.length === 1 ? 'needs' : 'need'} Candidate Premium`;
    const error = new AppError(message, 402, 'PAYMENT_REQUIRED') as AppError & {
      details?: { premiumFeatures: PremiumFeature[] };
    };
    error.details = { premiumFeatures: used };
    throw error;
  }

  /**
   * The resume as HTML in a template's own design (the template's defaults):
   * what a template looks like for the made-up candidate, and what tests
   * check. The builder uses `renderDesign`.
   */
  public renderHtml(templateId: string | undefined, data: ResumeData): string {
    const design = defaultDesign(getResumeTemplate(templateId ?? DEFAULT_RESUME_TEMPLATE_ID).id);
    return resumeRenderer.render(data, demoInclude(design), { mode: 'preview' }).html;
  }

  /**
   * The resume in a design, for the builder's live preview: fonts from the
   * site. `locked` marks a Premium design shown to a candidate without
   * Premium (a mark across the sheet, and it never prints).
   */
  public renderDesign(
    data: ResumeData,
    design: ResumeDesignSettings,
    opts: { photo?: string | null; locked?: boolean } = {}
  ): RenderedResume {
    return resumeRenderer.render(data, design, {
      mode: 'preview',
      photo: opts.photo,
      locked: opts.locked,
    });
  }

  /**
   * A template with the made-up candidate (resume-demo.ts), for the preview a
   * candidate sees before they choose. Every template, free or premium: the
   * demo is nobody's data.
   */
  public previewHtml(templateId: string): string {
    const template = getResumeTemplate(templateId);
    const cached = this.previewCache.get(template.id);
    if (cached) return cached;
    const design = demoInclude(defaultDesign(template.id));
    const { html } = resumeRenderer.render(DEMO_RESUME, design, {
      mode: 'preview',
      photo: DEMO_PHOTO,
    });
    this.previewCache.set(template.id, html);
    return html;
  }

  /**
   * A template's sample as this candidate may see it: the HTML, or for a
   * Premium template and a candidate without Premium a picture of it (the
   * HTML is the template itself: resume-raster.ts). `size`: a gallery card
   * or the whole sample.
   */
  public async sample(
    templateId: string,
    opts: { premium: boolean; size: 'card' | 'full' }
  ): Promise<{ html?: string; image?: ResumeShot }> {
    const template = getResumeTemplate(templateId);
    if (!template.requiresPremium || opts.premium) return { html: this.previewHtml(template.id) };
    let sheet = this.sampleCache.get(template.id);
    if (!sheet) {
      sheet = resumeRenderer.render(DEMO_RESUME, demoInclude(defaultDesign(template.id)), {
        mode: 'pdf',
        photo: DEMO_PHOTO,
      });
      this.sampleCache.set(template.id, sheet);
    }
    const [image] = await resumeShots(
      [
        opts.size === 'card'
          ? { html: sheet.html, page: sheet.page, scale: THUMB_SCALE, crop: THUMB_CROP }
          : {
              html: sheet.html,
              page: sheet.page,
              scale: SHEET_SCALE,
              crop: firstPages(sheet.page),
            },
      ],
      { keep: true }
    );
    return { image };
  }

  /**
   * A Premium design shown to a candidate without Premium: a picture of
   * their resume in it with the "Premium preview" mark drawn in, never the
   * HTML (resume-raster.ts). Its first pages; the picture's sheetHeight
   * says how long the whole resume is.
   */
  public async lockedPicture(
    data: ResumeData,
    design: ResumeDesignSettings,
    opts: {
      photo?: string | null;
      who: string;
      signal?: AbortSignal;
      /** One page: find the step that fits (the builder asks after a change) */
      fitSearch?: boolean;
    }
  ): Promise<{
    image: ResumeShot;
    page: ResumePageGeometry;
    fit: { step: number; notes: string[]; fits: boolean } | null;
  }> {
    const at = (step: number) =>
      resumeRenderer.render(
        data,
        { ...design, fit: step },
        {
          mode: 'pdf',
          photo: opts.photo,
          locked: true,
        }
      );
    if (opts.fitSearch && design.detail === 'onepage') {
      const first = at(design.fit);
      const found = await fittedShot(
        {
          at,
          from: design.fit,
          max: ONE_PAGE_MAX,
          scale: SHEET_SCALE,
          crop: firstPages(first.page),
        },
        { who: opts.who, signal: opts.signal }
      );
      const done = found.step === design.fit ? first : at(found.step);
      return {
        image: found.shot,
        page: done.page,
        fit: done.fit ? { ...done.fit, fits: found.fits } : null,
      };
    }
    const { html, page, fit } = at(design.fit);
    const [image] = await resumeShots(
      [{ html, page, scale: SHEET_SCALE, crop: firstPages(page) }],
      { who: opts.who, signal: opts.signal }
    );
    return {
      image,
      page,
      fit: fit ? { ...fit, fits: image.sheetHeight <= (page.heightMm * 96) / 25.4 + 2 } : null,
    };
  }

  /**
   * Generates a PDF resume from the provided data in a design (or a
   * template's defaults). Free choices are available to every candidate;
   * Premium ones need an active `feature.candidate_ai_resume_premium`
   * entitlement, verified per call against the latest snapshot.
   *
   * The page loads nothing: the fonts and photo are inside the HTML, every
   * request the page tries is refused, and no script runs (the template's
   * own Content-Security-Policy). At most two PDFs render at once per server.
   */
  public async generateResume(
    data: ResumeData,
    options: GenerateResumeOptions = {}
  ): Promise<Buffer> {
    const design = options.design
      ? normalizeDesign(options.design)
      : defaultDesign(getResumeTemplate(options.templateId ?? DEFAULT_RESUME_TEMPLATE_ID).id);
    await this.assertCanUse(design, options.userId);

    const render = (step: number) =>
      resumeRenderer.render(
        data,
        { ...design, fit: step },
        {
          mode: 'pdf',
          photo: options.photo ?? null,
        }
      );
    const { html, page: geometry } = render(design.fit);
    // The foot of each page of a longer resume: on the main column's side
    const template = getResumeTemplate(design.templateId);
    const side = design.sidebar === 'auto' ? template.sidebar : design.sidebar;
    const footer = design.pageNumbers
      ? {
          name: data.fullName,
          page: geometry,
          align: (template.layout === 'sidebar' && side === 'right' ? 'left' : 'right') as
            | 'left'
            | 'right',
          font: (fontPairing(design.font ?? template.font) ?? fontPairing(template.font)!).body,
        }
      : null;

    if (loadPerCore() > MAX_LOAD_PER_CORE) throw busy();

    return this.gate.run(async () => {
      try {
        // A tab of the shared Chromium that loads nothing (utils/shared-browser.ts)
        return await withTab({ kind: 'resume_pdf' }, (tab) =>
          this.print(tab, { html, design, render, onFit: options.onFit, footer })
        );
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.error('Error generating resume PDF:', error);
        throw new Error('Failed to generate resume PDF');
      }
    });
  }

  /** The PDF, in a tab: printed, fitted to one page if promised, page numbers on */
  private async print(
    tab: Page,
    job: {
      html: string;
      design: ResumeDesignSettings;
      render: (step: number) => RenderedResume;
      onFit?: (step: number) => void;
      footer: Parameters<typeof stampPageNumbers>[2] | null;
    }
  ): Promise<Buffer> {
    const { design, render, footer } = job;
    tab.setDefaultTimeout(RENDER_TIMEOUT_MS);
    await tab.emulateMediaType('print');
    const printHtml = async (markup: string) => {
      await tab.setContent(markup, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS });
      // The embedded fonts decoded before printing (Chromium waits for them
      // anyway; this makes sure under load), never longer than 5 s
      await Promise.race([
        tab.evaluate(() => document.fonts.ready.then(() => undefined)),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]).catch(() => undefined);
      return Buffer.from(
        await tab.pdf({
          printBackground: true,
          // Each template sets its paper and margins (@page): A4 or US Letter,
          // and no margin where colour runs to the edge
          preferCSSPageSize: true,
          timeout: RENDER_TIMEOUT_MS,
        })
      );
    };
    let pdf: Buffer = await printHtml(job.html);
    // One page promised: when the profile changed since the builder fitted
    // it, the steps after the design's own until one fits (a few at most)
    if (design.detail === 'onepage' && (await pageCount(pdf)) > 1) {
      let lo = design.fit + 1;
      let hi = ONE_PAGE_MAX;
      let best: { pdf: Buffer; step: number } | null = null;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const candidate = await printHtml(render(mid).html);
        if ((await pageCount(candidate)) <= 1) {
          best = { pdf: candidate, step: mid };
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      if (best) {
        pdf = best.pdf;
        job.onFit?.(best.step);
      }
    }
    // Page numbers when it runs over one page (resume-page-numbers.ts)
    return footer ? await stampPageNumbers(pdf, tab, footer) : pdf;
  }
}

/** How many pages a PDF has. */
async function pageCount(pdf: Buffer): Promise<number> {
  const { PDFDocument } = await import('pdf-lib');
  return (await PDFDocument.load(pdf, { updateMetadata: false })).getPageCount();
}

/** The height of a resume's first pages in CSS pixels: how much of it a picture shows. */
function firstPages(page: ResumePageGeometry): number {
  return Math.round(((page.heightMm * 96) / 25.4) * SHEET_MAX_PAGES);
}

/** The demo shows every optional part (availability, personal details), as before. */
function demoInclude(design: ResumeDesignSettings): ResumeDesignSettings {
  return { ...design, include: { ...design.include, availability: true, personal: true } };
}

export const resumeGenerator = ResumeGeneratorService.getInstance();
