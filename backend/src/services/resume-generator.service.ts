import puppeteer from 'puppeteer';
import handlebars from 'handlebars';
import fs from 'fs';
import path from 'path';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import {
  RESUME_TEMPLATES,
  DEFAULT_RESUME_TEMPLATE_ID,
  getResumeTemplate,
  type ResumeTemplateConfig,
} from '../config/resume-templates';
import { presentResumeData } from './resume-view';
import { DEMO_RESUME } from './resume-demo';
import type { ResumeData } from './resume-document';

// What a resume holds lives with the mapping from the profile (resume-document.ts)
export type { ResumeData, ResumeOptions } from './resume-document';

export interface ResumeReadinessItem {
  field: string;
  message: string;
  section: string;
}

export interface ResumeReadiness {
  canGenerate: boolean;
  errors: ResumeReadinessItem[];
  warnings: ResumeReadinessItem[];
  suggestions: ResumeReadinessItem[];
}

export interface GenerateResumeOptions {
  /**
   * Template id from `RESUME_TEMPLATES`. Falls back to the free default
   * (`classic`) when omitted.
   */
  templateId?: string;
  /**
   * Caller's user id — used to verify the candidate-Premium entitlement
   * when a paid template is requested. Required for paid templates,
   * optional for the free default.
   */
  userId?: string;
}

export class ResumeGeneratorService {
  private static instance: ResumeGeneratorService;
  private readonly templateDir = path.join(__dirname, '../templates/resume');
  // Its own Handlebars, so nothing registered elsewhere leaks into a resume
  private readonly hbs = handlebars.create();
  private compiledCache = new Map<string, HandlebarsTemplateDelegate>();
  /** The demo previews: the same until the templates change (a deploy) */
  private previewCache = new Map<string, string>();

  private constructor() {}

  public static getInstance(): ResumeGeneratorService {
    if (!ResumeGeneratorService.instance) {
      ResumeGeneratorService.instance = new ResumeGeneratorService();
    }
    return ResumeGeneratorService.instance;
  }

  /** All available templates (used by the picker UI on the candidate profile). */
  public listTemplates(): ResumeTemplateConfig[] {
    return RESUME_TEMPLATES;
  }

  private async assertCanUseTemplate(
    template: ResumeTemplateConfig,
    userId: string | undefined
  ): Promise<void> {
    if (!template.requiresPremium) return;
    if (!userId) {
      throw new AppError(
        `Template "${template.name}" requires the Candidate Premium plan`,
        402,
        'PAYMENT_REQUIRED'
      );
    }
    // Lazy import to avoid circular dependency (entitlement.service ↔ this).
    const { getActiveEntitlementsForUser } = await import('./entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    if (!snapshot.features['feature.candidate_ai_resume_premium']) {
      throw new AppError(
        `Template "${template.name}" requires the Candidate Premium plan (₹199/mo).`,
        402,
        'PAYMENT_REQUIRED'
      );
    }
  }

  /** Whether the candidate has Candidate Premium (the premium templates) right now. */
  public async hasPremium(userId: string): Promise<boolean> {
    try {
      const { getActiveEntitlementsForUser } = await import('./entitlement.service');
      const snapshot = await getActiveEntitlementsForUser(userId);
      return Boolean(snapshot.features['feature.candidate_ai_resume_premium']);
    } catch {
      return false;
    }
  }

  private getCompiledTemplate(template: ResumeTemplateConfig): HandlebarsTemplateDelegate {
    const cached = this.compiledCache.get(template.id);
    if (cached) return cached;
    const filePath = path.join(this.templateDir, `${template.file}.hbs`);
    const html = fs.readFileSync(filePath, 'utf8');
    const compiled = this.hbs.compile(html);
    this.compiledCache.set(template.id, compiled);
    return compiled;
  }

  /**
   * Validates profile data readiness for resume generation.
   * Returns categorized errors, warnings, and suggestions.
   */
  public validateResumeReadiness(profile: {
    user: { firstName?: string | null; lastName?: string | null; email: string };
    phone?: string | null;
    /** The account's mobile number: a resume can use it when the profile has no phone */
    mobileNumber?: string | null;
    currentLocation?: string | null;
    bio?: string | null;
    headline?: string | null;
    linkedinProfile?: string | null;
    portfolioUrl?: string | null;
    skills: string[];
    experience?: unknown;
    education?: unknown;
    certifications?: unknown;
    projects?: unknown;
    awards?: unknown;
    languageProficiency?: unknown;
  }): ResumeReadiness {
    const errors: ResumeReadinessItem[] = [];
    const warnings: ResumeReadinessItem[] = [];
    const suggestions: ResumeReadinessItem[] = [];

    // --- Errors (must fix) ---
    if (!profile.user.firstName && !profile.user.lastName) {
      errors.push({ field: 'fullName', message: 'Add your full name', section: 'personal' });
    }
    if (!profile.user.email) {
      errors.push({ field: 'email', message: 'Add your email address', section: 'personal' });
    }
    if (!profile.phone && !profile.mobileNumber) {
      errors.push({ field: 'phone', message: 'Add your phone number', section: 'personal' });
    }

    const hasExperience = Array.isArray(profile.experience) && profile.experience.length > 0;
    const hasEducation = Array.isArray(profile.education) && profile.education.length > 0;
    const hasSkills = profile.skills && profile.skills.length > 0;

    if (!hasEducation) {
      errors.push({ field: 'education', message: 'Add education details', section: 'education' });
    }
    if (!hasSkills) {
      errors.push({ field: 'skills', message: 'Add your skills', section: 'skills' });
    }

    // --- Warnings (strongly recommended) ---
    if (!profile.currentLocation) {
      warnings.push({
        field: 'location',
        message: 'Add your current location',
        section: 'personal',
      });
    }
    if (!profile.bio) {
      warnings.push({
        field: 'summary',
        message: 'Write a professional summary',
        section: 'personal',
      });
    }
    if (!hasExperience) {
      warnings.push({ field: 'experience', message: 'Add work experience', section: 'experience' });
    }

    // --- Suggestions (nice to have) ---
    if (!profile.headline) {
      suggestions.push({
        field: 'headline',
        message: 'Add a professional headline',
        section: 'personal',
      });
    }
    if (!profile.linkedinProfile) {
      suggestions.push({
        field: 'linkedin',
        message: 'Add your LinkedIn profile',
        section: 'social',
      });
    }
    if (!profile.portfolioUrl) {
      suggestions.push({
        field: 'portfolio',
        message: 'Add your portfolio URL',
        section: 'social',
      });
    }
    if (!profile.certifications || (profile.certifications as unknown[]).length === 0) {
      suggestions.push({
        field: 'certifications',
        message: 'Add certifications',
        section: 'certifications',
      });
    }
    if (!profile.projects || (profile.projects as unknown[]).length === 0) {
      suggestions.push({ field: 'projects', message: 'Add projects', section: 'projects' });
    }
    if (!profile.awards || (profile.awards as unknown[]).length === 0) {
      suggestions.push({
        field: 'awards',
        message: 'Add awards or achievements',
        section: 'awards',
      });
    }
    if (!profile.languageProficiency || (profile.languageProficiency as unknown[]).length === 0) {
      suggestions.push({
        field: 'languages',
        message: 'Add language proficiency',
        section: 'languages',
      });
    }

    return {
      canGenerate: errors.length === 0,
      errors,
      warnings,
      suggestions,
    };
  }

  /**
   * Generates a PDF resume from the provided data using the requested template.
   *
   * Free template (`classic`) is available to every candidate. Paid templates
   * require an active `feature.candidate_ai_resume_premium` entitlement —
   * verified per-call against the latest snapshot.
   */
  /**
   * The resume as HTML, in a template: what the PDF prints, and what a
   * preview shows. Dates, levels and links are worked out first
   * (resume-view.ts), so every template shows the same information.
   */
  public renderHtml(templateId: string | undefined, data: ResumeData): string {
    const template = getResumeTemplate(templateId ?? DEFAULT_RESUME_TEMPLATE_ID);
    return this.getCompiledTemplate(template)(presentResumeData(data));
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
    const html = this.renderHtml(template.id, DEMO_RESUME);
    this.previewCache.set(template.id, html);
    return html;
  }

  /**
   * Generates a PDF resume from the provided data using the requested template.
   *
   * Free template (`classic`) is available to every candidate. Paid templates
   * require an active `feature.candidate_ai_resume_premium` entitlement —
   * verified per-call against the latest snapshot.
   */
  public async generateResume(
    data: ResumeData,
    options: GenerateResumeOptions = {}
  ): Promise<Buffer> {
    const template = getResumeTemplate(options.templateId ?? DEFAULT_RESUME_TEMPLATE_ID);
    await this.assertCanUseTemplate(template, options.userId);

    let browser;
    try {
      const htmlContent = this.renderHtml(template.id, data);

      browser = await puppeteer.launch({
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
        headless: true,
      });

      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: 'networkidle0' });
      // Print styles (the @page size and margins each template sets)
      await page.emulateMediaType('print');

      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        // Each template sets its own page margins (@page), so a two-column
        // design can run its sidebar to the edge
        preferCSSPageSize: true,
      });

      return Buffer.from(pdfBuffer);
    } catch (error) {
      // Re-throw plan-gate errors so the controller maps them to 402.
      if (error instanceof AppError) throw error;
      logger.error('Error generating resume PDF:', error);
      throw new Error('Failed to generate resume PDF');
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
}

export const resumeGenerator = ResumeGeneratorService.getInstance();
