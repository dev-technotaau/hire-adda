/**
 * The CSS every resume template starts from (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The design as CSS custom properties (colours from one accent, the font
 * pairing, sizes, spacing, page margins), the @page rule and the rules
 * every template shares. A template's own <style> comes after this and
 * styles the shared partials (templates/resume/partials) its way.
 *
 * What keeps a resume's text in order for the software that reads it,
 * from tests of Chromium's PDFs with four kinds of text extractor:
 * - no floats and no positioned text (Chromium writes floats first and
 *   positioned text last); decoration is borders and empty pseudo-elements;
 * - ligatures off ("fi" extracted as one character otherwise), no font
 *   features (Inter's tabular digits are private-use characters that some
 *   readers drop), no faked bold or italic (font-synthesis: none);
 * - letter-spacing on capitals at 0.06em at most (wider extracts as
 *   "E X P E R I E N C E").
 *
 * Page margins: a template prints inside the @page margins; one with
 * colour to the paper's edge (`bleed`) sets them to 0 and pads its columns
 * with the same values, cloned onto every page.
 */
import type { ResumeTemplateConfig } from '../config/resume-templates';
import type { ResumeDesignSettings } from './resume-design';
import { fontFaceCss, fontSizeAdjust, fontStack, type FontPairing } from './resume-fonts';
import type { ResumeTheme } from './resume-theme';

/** The spacing presets: page margins (mm), line height and the gap scale */
const DENSITY = {
  compact: { mx: 13, my: 12, lh: 1.34, gap: 0.78 },
  balanced: { mx: 17, my: 15, lh: 1.44, gap: 1 },
  airy: { mx: 21, my: 18, lh: 1.54, gap: 1.25 },
} as const;

const TEXT_SCALE = { sm: 0.93, md: 1, lg: 1.07 } as const;

/** Paper sizes in mm */
export const PAGE_SIZES_MM = {
  A4: { w: 210, h: 297 },
  LETTER: { w: 215.9, h: 279.4 },
} as const;

export interface ResumePageGeometry {
  widthMm: number;
  heightMm: number;
  /** The margins text keeps from the paper's edges (inside the columns for bleed templates) */
  marginXMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  bleed: boolean;
}

/** The page's size and margins for a design. */
export function pageGeometry(
  template: ResumeTemplateConfig,
  design: ResumeDesignSettings
): ResumePageGeometry {
  const preset = DENSITY[design.density];
  const paper = PAGE_SIZES_MM[design.pageSize];
  const mx = design.fineTune.margin ?? Math.max(8, preset.mx + (template.marginAdjust ?? 0));
  const my =
    design.fineTune.margin !== null
      ? Math.max(8, Math.round(mx * 0.9))
      : Math.max(8, preset.my + Math.round((template.marginAdjust ?? 0) / 2));
  return {
    widthMm: paper.w,
    heightMm: paper.h,
    marginXMm: mx,
    marginTopMm: my,
    marginBottomMm: my,
    bleed: template.bleed === true,
  };
}

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * The design as it is drawn. A one-page fit (design.detail onepage) first
 * tightens the spacing, over the candidate's own: compact spacing (step 1),
 * small text (step 2), then margins, lines and gaps a little tighter than
 * compact (step 3 on). Nothing of this is saved or counted as Premium
 * fine-tuning; a tighter choice of the candidate's own is kept. Its content
 * steps are resume-view.ts onePageRules.
 */
export function renderedDesign(
  template: ResumeTemplateConfig,
  design: ResumeDesignSettings
): ResumeDesignSettings {
  if (design.detail !== 'onepage' || design.fit < 1) return design;
  let d: ResumeDesignSettings = { ...design, density: 'compact' };
  if (design.fit >= 2) d = { ...d, fontSize: 'sm' };
  if (design.fit >= 3) {
    const margin = Math.min(pageGeometry(template, d).marginXMm, 11);
    d = {
      ...d,
      fineTune: {
        margin,
        lineHeight: Math.min(d.fineTune.lineHeight ?? DENSITY.compact.lh, 1.27),
        sectionGap: Math.min(d.fineTune.sectionGap ?? 1, 0.8),
      },
    };
  }
  return d;
}

/**
 * How the shared partials look unless a template says otherwise: sensible
 * spacing, a date line, bullets, tags, meters and facts.
 */
const COMPONENT_DEFAULTS = `.rs-section{margin-top:var(--sp-section)}
.rs-h{font-family:var(--font-head);font-weight:600;color:var(--ink);margin-bottom:var(--sp-head)}
.rs-body>*+*{margin-top:var(--sp-entry)}
.rs-entry-head,.rs-group-head{display:flex;justify-content:space-between;align-items:baseline;gap:1em}
.rs-entry-title,.rs-group-org{font-family:var(--font-head);font-weight:600;font-size:calc(1.06rem * var(--hk))}
.rs-entry-dates,.rs-group-meta{white-space:nowrap;color:var(--muted);font-size:0.9rem}
.rs-entry-sub,.rs-item-sub{color:var(--muted);font-size:0.92rem}
.rs-entry-sub .rs-entry-dates{font-size:inherit}
.rs-entry-org{color:var(--text);font-weight:500}
.rs-entry-meta,.rs-item-meta{color:var(--faint);font-size:0.86rem}
.rs-entry-text,.rs-item-text{margin-top:0.2em}
.rs-bullets{margin-top:0.2em}
.rs-bullets li{padding-left:1.05em;margin-top:var(--sp-item)}
.rs-bullets li::before{content:"";display:inline-block;width:0.34em;height:0.34em;border-radius:50%;background:var(--accent);margin:0 0.71em 0 -1.05em;vertical-align:0.2em}
.rs-stack{margin-top:0.25em;font-size:0.9rem;color:var(--muted)}
.rs-stack-label{font-weight:600;color:var(--text)}
.rs-stack-label::after{content:":"}
.rs-entry-link,.rs-item-link{font-size:0.88rem;color:var(--ink)}
.rs-group-roles{margin-top:0.25em;padding-left:0.9em;border-left:1.5pt solid var(--tint)}
.rs-entry-role+.rs-entry-role{margin-top:calc(var(--sp-entry) * 0.8)}
.rs-entry-role .rs-entry-title{font-size:calc(1rem * var(--hk))}
.rs-items>.rs-item+.rs-item{margin-top:calc(var(--sp-entry) * 0.7)}
.rs-condensed+.rs-condensed{margin-top:calc(var(--sp-entry) * 0.6)}
.rs-item-title{font-weight:600}
.rs-skill-line+.rs-skill-line{margin-top:var(--sp-item)}
.rs-skill-label{font-weight:600}
.rs-skill-label::after{content:":"}
.rs-tags{line-height:2}
.rs-tags .rs-tag{display:inline-block;padding:0 0.6em;border-radius:3pt;background:var(--soft);color:var(--ink);font-size:0.86rem;line-height:1.7;margin-right:0.15em}
.rs-inline-list .rs-tag{display:inline}
.rs-tags-after{margin-top:0.5em}
.rs-tool>span+span::before{content:" · "}
.rs-tool-meta,.rs-tool-level{color:var(--muted)}
.rs-tool+.rs-tool{margin-top:var(--sp-item)}
.rs-meters{display:block}
.rs-meter-row{display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:0.6em;row-gap:0.18em}
.rs-meter-row+.rs-meter-row{margin-top:0.5em}
.rs-meter-level{color:var(--muted);font-size:0.84rem}
.rs-bar{grid-column:1 / -1;display:block;height:0.32em;border-radius:1em;background:var(--tint);overflow:hidden}
.rs-bar i{display:block;height:100%;background:var(--accent);border-radius:1em}
.rs-dots{display:inline-flex;gap:0.24em}
.rs-dots i{display:block;width:0.52em;height:0.52em;border-radius:50%;background:var(--tint)}
.rs-dots i.on{background:var(--accent)}
.rs-meter-row .rs-dots{grid-row:1;grid-column:2}
.rs-skills-dots .rs-meter-level{grid-row:2;grid-column:1}
.rs-lang+.rs-lang{margin-top:var(--sp-item)}
.rs-lang-level::before,.rs-lang-abilities::before{content:" · "}
.rs-lang-level,.rs-lang-abilities{color:var(--muted)}
.rs-lang .rs-bar,.rs-lang .rs-dots{display:none}
.rs-fact+.rs-fact{margin-top:var(--sp-item)}
.rs-fact dt{display:inline;font-weight:600}
.rs-fact dd{display:inline}
.rs-contact{display:flex;flex-wrap:wrap;gap:0.2em 1.1em}
.rs-contact-item{display:inline-flex;align-items:center;gap:0.38em}
.rs-contact .rs-icon{color:var(--accent)}
.rs-declaration{color:var(--muted)}`;

/** "Premium preview", repeated across the sheet of a locked design */
const LOCK_MARK = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="230"><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" transform="rotate(-24 180 115)" font-family="Arial, sans-serif" font-size="25" font-weight="700" fill="rgba(30,92,175,0.16)">PREMIUM PREVIEW</text></svg>'
)}")`;

export function resumeBaseCss(opts: {
  template: ResumeTemplateConfig;
  design: ResumeDesignSettings;
  theme: ResumeTheme;
  pairing: FontPairing;
  mode: 'preview' | 'pdf';
  locked: boolean;
}): string {
  const { template, design, theme, pairing, mode, locked } = opts;
  const preset = DENSITY[design.density];
  const page = pageGeometry(template, design);
  const bodyAdjust = fontSizeAdjust(pairing.body);
  const headAdjust = fontSizeAdjust(pairing.heading);
  const fs = round(10 * TEXT_SCALE[design.fontSize] * bodyAdjust, 2);
  const lh = design.fineTune.lineHeight ?? preset.lh;
  const gap = round(preset.gap * (design.fineTune.sectionGap ?? 1), 3);
  const families = new Set([pairing.heading, pairing.body, 'ibm-plex-mono' as const]);

  const pageRule = page.bleed
    ? `@page{size:${page.widthMm}mm ${page.heightMm}mm;margin:0}`
    : `@page{size:${page.widthMm}mm ${page.heightMm}mm;margin:${page.marginTopMm}mm ${page.marginXMm}mm ${page.marginBottomMm}mm}`;

  return `${fontFaceCss(families, mode)}
${pageRule}
:root{
--accent:${theme.accent};--ink:${theme.ink};--on-accent:${theme.onAccent};--on-accent-muted:${theme.onAccentMuted};
--soft:${theme.soft};--tint:${theme.tint};--deep:${theme.deep};--dark:${theme.dark};
--text:#1a1d23;--muted:#4b5563;--faint:#667085;--rule:#d5dae2;--rule-soft:#e7eaef;
--font-head:${fontStack(pairing.heading)};--font-body:${fontStack(pairing.body)};--font-mono:${fontStack('ibm-plex-mono')};
--fs:${fs}pt;--hk:${round(headAdjust / bodyAdjust)};--lh:${lh};--gap:${gap};
--sp-section:calc(1.45em * var(--gap));--sp-head:calc(0.55em * var(--gap));--sp-entry:calc(0.85em * var(--gap));--sp-item:calc(0.22em * var(--gap));
--mx:${page.marginXMm}mm;--mt:${page.marginTopMm}mm;--mb:${page.marginBottomMm}mm;
--page-w:${page.widthMm}mm;--page-h:${page.heightMm}mm;
}
*{margin:0;padding:0;box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:var(--fs)}
body{font-family:var(--font-body);color:var(--text);line-height:var(--lh);font-variant-ligatures:none;font-synthesis:none;font-kerning:normal;-webkit-font-smoothing:antialiased;orphans:2;widows:2;overflow-wrap:break-word}
h1,h2,h3,h4,p,ul,ol,dl,dt,dd{font:inherit}
ul,ol{list-style:none}
a{color:inherit;text-decoration:none;overflow-wrap:anywhere}
img{display:block;max-width:100%}
strong,b{font-weight:600}
.rs-icon{display:inline-block;width:1.05em;height:1.05em;flex:none;vertical-align:-0.16em}
.rs-name,.rs-headline{text-wrap:balance}
.rs-summary,.rs-entry-text,.rs-item-text,.rs-bullets li,.rs-declaration{white-space:pre-line;text-wrap:pretty}
.rs-h{break-after:avoid;page-break-after:avoid;break-inside:avoid;page-break-inside:avoid}
.rs-entry-head,.rs-entry-sub,.rs-group-head{break-after:avoid;page-break-after:avoid}
/* An entry's last line may end a page: "avoid" only keeps a heading line with what follows
   inside its own entry (a chain of one-line entries would otherwise move as one block) */
.rs-entry-head:last-child,.rs-entry-sub:last-child{break-after:auto;page-break-after:auto}
.rs-bullets li,.rs-item,.rs-fact,.rs-meter-row,.rs-lang,.rs-sign{break-inside:avoid;page-break-inside:avoid}
.rs-photo{object-fit:cover;background:var(--soft)}
.rs-photo-circle{border-radius:50%}.rs-photo-rounded{border-radius:16%}.rs-photo-square{border-radius:0}
.rs-dates-right .rs-entry-sub .rs-entry-dates{display:none}
.rs-dates-line .rs-entry-head .rs-entry-dates{display:none}
.rs-entry-sub>span+span::before,.rs-item-sub>span+span::before,.rs-group-meta>span+span::before{content:" · "}
.rs-fact dt::after{content:": "}
.rs-tags .rs-comma{display:none}
.rs-sign{display:flex;justify-content:space-between;align-items:flex-end;gap:2em;margin-top:1.2em}
.rs-sign-left span{display:block}
.rs-sign-name{font-weight:600}
${COMPONENT_DEFAULTS}
@media screen{
html{background:#e8ebf0}
.rs-page{width:var(--page-w);min-height:var(--page-h);margin:0 auto;padding:${page.bleed ? '0' : 'var(--mt) var(--mx) var(--mb)'};background:#fff}
}
${
  locked
    ? `.rs-locked{position:fixed;inset:0;z-index:2147483000;pointer-events:none;background-image:${LOCK_MARK};background-repeat:repeat}
@media print{body.rs-is-locked>*{display:none!important}body.rs-is-locked::after{content:"This Premium design is a preview. Upgrade to Candidate Premium to download it.";display:block;padding:30mm;font:14pt Arial,sans-serif;color:#333}}`
    : ''
}`;
}
