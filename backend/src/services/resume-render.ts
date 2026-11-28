/**
 * A resume as HTML: a template, the candidate's content and a design
 * (25 Nov 2026). What the PDF prints and what the builder's live preview
 * shows are this same HTML; only the fonts' source differs (the files
 * embedded for the PDF, the site's copies for the preview).
 *
 * Kept free of the database and the environment, so the templates can be
 * rendered anywhere (tests, scripts) exactly as production renders them.
 */
import fs from 'fs';
import path from 'path';
import handlebars from 'handlebars';
import { getResumeTemplate } from '../config/resume-templates';
import type { ResumeData } from './resume-document';
import type { ResumeDesignSettings } from './resume-design';
import { fontPairing } from './resume-fonts';
import {
  pageGeometry,
  renderedDesign,
  resumeBaseCss,
  type ResumePageGeometry,
} from './resume-styles';
import { resumeTheme } from './resume-theme';
import { buildResumeView, type RenderContext } from './resume-view';

const TEMPLATE_DIR = path.join(__dirname, '../templates/resume');

export interface RenderedResume {
  html: string;
  page: ResumePageGeometry;
  /** A one-page fit's step and what it changed (null unless the design is one page) */
  fit: { step: number; notes: string[] } | null;
}

class ResumeRenderer {
  // Its own Handlebars, so nothing registered elsewhere leaks into a resume
  private readonly hbs = handlebars.create();
  private readonly compiled = new Map<string, HandlebarsTemplateDelegate>();
  private ready = false;

  private setup(): void {
    if (this.ready) return;
    const h = this.hbs;
    h.registerHelper('eq', (a: unknown, b: unknown) => a === b);
    // The first value that is set (the last argument is Handlebars' options)
    h.registerHelper('or', (...args: unknown[]) => args.slice(0, -1).find(Boolean) ?? false);
    h.registerHelper('and', (...args: unknown[]) => args.slice(0, -1).every(Boolean));
    h.registerHelper('not', (v: unknown) => !v);
    const dir = path.join(TEMPLATE_DIR, 'partials');
    for (const file of fs.readdirSync(dir)) {
      if (file.endsWith('.hbs')) {
        h.registerPartial(file.slice(0, -4), fs.readFileSync(path.join(dir, file), 'utf8'));
      }
    }
    this.ready = true;
  }

  private template(file: string): HandlebarsTemplateDelegate {
    this.setup();
    const cached = this.compiled.get(file);
    if (cached) return cached;
    const source = fs.readFileSync(path.join(TEMPLATE_DIR, `${file}.hbs`), 'utf8');
    const compiled = this.hbs.compile(source, { strict: false });
    this.compiled.set(file, compiled);
    return compiled;
  }

  render(data: ResumeData, saved: ResumeDesignSettings, ctx: RenderContext): RenderedResume {
    const template = getResumeTemplate(saved.templateId);
    // A one-page fit's tighter spacing (never saved)
    const design = renderedDesign(template, saved);
    const view = buildResumeView(data, design, ctx);
    const theme = resumeTheme(design.accent ?? template.accentColor);
    const pairing = fontPairing(design.font ?? template.font) ?? fontPairing(template.font)!;
    const locked = ctx.locked === true;
    const css = resumeBaseCss({ template, design, theme, pairing, mode: ctx.mode, locked });
    const bodyClass = [
      'rs',
      `t-${template.id}`,
      `rs-dates-${template.dates}`,
      `rs-skills-${view.design.skillStyle}`,
      view.design.sidebar ? `rs-side-${view.design.sidebar}` : '',
      view.design.hasPhoto ? 'rs-has-photo' : 'rs-no-photo',
      view.design.icons ? 'rs-icons' : 'rs-no-icons',
      `rs-density-${design.density}`,
      locked ? 'rs-is-locked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const csp = [
      "default-src 'none'",
      "style-src 'unsafe-inline'",
      'img-src data:',
      `font-src ${ctx.mode === 'pdf' ? 'data:' : "'self'"}`,
    ].join('; ');
    const html = this.template(template.file)({ ...view, rs: { css, csp, bodyClass } });
    return { html, page: pageGeometry(template, design), fit: view.fit };
  }
}

export const resumeRenderer = new ResumeRenderer();
