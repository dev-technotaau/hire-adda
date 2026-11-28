/**
 * Page numbers on a resume that runs over one page (26 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A longer resume gets a quiet line at the foot of each page: "Page 1 of 3"
 * on the first, "Priya Sharma · Page 2 of 3" on the rest, so loose pages
 * still say whose they are and that more follow. The candidate can turn it
 * off (design.pageNumbers); a one-page resume never has it.
 *
 * Chromium's own header and footer only print inside the page margins, and
 * the templates with colour to the paper's edge have none. So the footers
 * are a second, tiny PDF from the same browser tab (one sheet per page,
 * nothing on it but the line, in the template's own font), laid over the
 * resume's pages with pdf-lib. The line sits in the bottom margin, on the
 * main column's side (a sidebar keeps its colour clear), and its text comes
 * after the page's own in reading order.
 */
import { PDFDocument } from 'pdf-lib';
import type { Page } from 'puppeteer';
import { fontFaceCss, fontStack, type FontFamilyId } from './resume-fonts';
import type { ResumePageGeometry } from './resume-styles';

export interface PageFooterOptions {
  /** The candidate's name, on the pages after the first */
  name: string;
  page: ResumePageGeometry;
  /** The side the main column is on (a right sidebar puts it on the left) */
  align: 'left' | 'right';
  /** The template's body font */
  font: FontFamilyId;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The footers as HTML: one sheet per page of the resume, the line at its foot. */
export function pageFooterHtml(count: number, opts: PageFooterOptions): string {
  const { page } = opts;
  // In the middle of the bottom margin, never closer than 4 mm to the edge
  const bottom = Math.max(4, Math.round((page.marginBottomMm / 2 - 1.3) * 10) / 10);
  const name = escapeHtml(opts.name.trim());
  const sheets = Array.from({ length: count }, (_, i) => {
    const label =
      i === 0 || !name ? `Page ${i + 1} of ${count}` : `${name} · Page ${i + 1} of ${count}`;
    return `<div class="sheet"><p class="foot">${label}</p></div>`;
  }).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<style>
${fontFaceCss([opts.font], 'pdf')}
@page{size:${page.widthMm}mm ${page.heightMm}mm;margin:0}
*{margin:0;padding:0}
html,body{background:transparent}
.sheet{position:relative;height:${page.heightMm}mm;overflow:hidden;break-after:page}
.sheet:last-child{break-after:auto}
.foot{position:absolute;bottom:${bottom}mm;left:${page.marginXMm}mm;right:${page.marginXMm}mm;text-align:${opts.align};font-family:${fontStack(opts.font)};font-size:7.2pt;line-height:1;color:#6b7280;letter-spacing:0.01em;font-variant-ligatures:none;font-synthesis:none}
</style></head><body>${sheets}</body></html>`;
}

/**
 * The resume with a footer on every page, or the resume as it was when it
 * has one page (or the footers can't be made: they are never worth a
 * failed PDF). `tab` is the browser tab the resume was printed in.
 */
export async function stampPageNumbers(
  pdf: Buffer,
  tab: Page,
  opts: PageFooterOptions
): Promise<Buffer> {
  // Keep the resume's own title and producer
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const count = doc.getPageCount();
  if (count < 2) return pdf;
  try {
    await tab.setContent(pageFooterHtml(count, opts), { waitUntil: 'load' });
    await Promise.race([
      tab.evaluate(() => document.fonts.ready.then(() => undefined)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).catch(() => undefined);
    const footerPdf = await tab.pdf({ preferCSSPageSize: true, omitBackground: true });
    const footers = await PDFDocument.load(footerPdf);
    if (footers.getPageCount() < count) return pdf;
    const embedded = await doc.embedPdf(
      footers,
      Array.from({ length: count }, (_, i) => i)
    );
    doc.getPages().forEach((p, i) => {
      p.drawPage(embedded[i], { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() });
    });
    return Buffer.from(await doc.save());
  } catch {
    return pdf;
  }
}
