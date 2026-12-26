/** The pictures shown before Hire Adda is installed: there, as large as they say, and by Chrome's rules */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import manifest from '@/app/manifest';
import { softwareApplicationSchema } from '@/lib/json-ld';
import { APP_SCREENSHOTS, SCREENSHOT_SIZES, type ScreenshotForm } from '../app-screenshots';

const PUBLIC = join(process.cwd(), 'public');
const FORMS: ScreenshotForm[] = ['wide', 'narrow'];
const ofForm = (form: ScreenshotForm) => APP_SCREENSHOTS.filter((s) => s.form === form);

it.each(APP_SCREENSHOTS.map((s) => [s.src, s] as const))('%s is as large as it says', (src, s) => {
  const file = join(PUBLIC, src);
  const png = readFileSync(file);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(SCREENSHOT_SIZES[s.form]);
  // Someone on a phone waits for them
  expect(statSync(file).size).toBeLessThan(300 * 1024);
});

it.each(FORMS)('keeps Chrome’s rules for %s pictures', (form) => {
  const [width, height] = SCREENSHOT_SIZES[form].split('x').map(Number);
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(320);
  expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
  expect(Math.max(width, height) / Math.min(width, height)).toBeLessThanOrEqual(2.3);
  // Past eight they are never shown
  expect(ofForm(form).length).toBeGreaterThanOrEqual(5);
  expect(ofForm(form).length).toBeLessThanOrEqual(8);
  const labels = ofForm(form).map((s) => s.label);
  expect(new Set(labels).size).toBe(labels.length);
});

it('uses every picture in the folder', () => {
  const files = readdirSync(join(PUBLIC, 'screenshots')).map((f) => `/screenshots/${f}`);
  expect(files.sort()).toEqual(APP_SCREENSHOTS.map((s) => s.src).sort());
});

it('is what the app’s manifest and the site’s structured data show', () => {
  const app = manifest();
  expect(app.screenshots).toEqual(
    APP_SCREENSHOTS.map(({ src, form, label }) => ({
      src,
      label,
      form_factor: form,
      sizes: SCREENSHOT_SIZES[form],
      type: 'image/png',
    })),
  );
  const known = new Map<string, string>(
    APP_SCREENSHOTS.map((s) => [s.src, SCREENSHOT_SIZES[s.form]]),
  );
  const { widgets } = app as unknown as {
    widgets: { screenshots: { src: string; sizes: string }[] }[];
  };
  for (const { src, sizes } of widgets.flatMap((w) => w.screenshots)) {
    expect(known.get(src)).toBe(sizes);
  }
  const seen = (softwareApplicationSchema() as { screenshot: string[] }).screenshot;
  expect(seen.map((url) => new URL(url).pathname)).toEqual(APP_SCREENSHOTS.map((s) => s.src));
});
