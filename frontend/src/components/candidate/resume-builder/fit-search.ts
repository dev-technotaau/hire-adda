import type { ResumePageGeometry } from '@/types/resume-builder';

const MM = 96 / 25.4;

/** A sheet fits one page when it is no taller than the paper (the server's own test) */
export const fitsOnePage = (height: number, page: ResumePageGeometry) =>
  height <= page.heightMm * MM + 2;

/**
 * The height of a resume sheet (its `.rs-page`, in CSS pixels), laid out in
 * a frame off screen: how the one-page search measures a step without
 * showing it. The frame is sandboxed like the live preview's (no scripts)
 * and removed once measured.
 */
export function measureSheet(html: string, page: ResumePageGeometry): Promise<number> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('title', 'Measuring the resume');
    frame.tabIndex = -1;
    Object.assign(frame.style, {
      position: 'fixed',
      left: '-10000px',
      top: '0',
      width: `${Math.round(page.widthMm * MM)}px`,
      height: `${Math.round(page.heightMm * MM)}px`,
      border: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
    });
    let finished = false;
    const read = () => {
      const doc = frame.contentDocument;
      const sheet = doc?.querySelector('.rs-page');
      return sheet
        ? Math.ceil(sheet.getBoundingClientRect().height)
        : (doc?.body?.scrollHeight ?? Number.POSITIVE_INFINITY);
    };
    const done = () => {
      if (finished) return;
      finished = true;
      const h = read();
      frame.remove();
      resolve(h);
    };
    frame.onload = () => {
      const fonts = frame.contentDocument?.fonts;
      if (fonts) fonts.ready.then(done, done);
      else done();
    };
    // Never wait forever (fonts that don't come): measure what there is
    setTimeout(done, 8000);
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/**
 * The smallest step of the one-page ladder that fits, by binary search
 * starting at `from` (usually the design's own step, often still right).
 * `fitsAt` measures one step. `fits` false: even the last step runs over.
 */
export async function searchFit(
  fitsAt: (step: number) => Promise<boolean>,
  from: number,
  max: number,
  /** The step already measured (the live preview), when known */
  known?: { step: number; fits: boolean },
): Promise<{ step: number; fits: boolean }> {
  const tried = new Map<number, boolean>();
  if (known) tried.set(known.step, known.fits);
  const test = async (step: number) => {
    const seen = tried.get(step);
    if (seen !== undefined) return seen;
    const ok = await fitsAt(step);
    tried.set(step, ok);
    return ok;
  };
  const start = Math.min(max, Math.max(0, from));
  let lo = 0;
  let hi = max;
  let found = false;
  if (await test(start)) {
    hi = start;
    found = true;
  } else {
    lo = start + 1;
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (await test(mid)) {
      hi = mid;
      found = true;
    } else {
      lo = mid + 1;
    }
  }
  if (lo > max) return { step: max, fits: false };
  if (found) return { step: lo, fits: true };
  return (await test(lo)) ? { step: lo, fits: true } : { step: max, fits: false };
}
