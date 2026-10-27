/**
 * The Super Admin email template viewer (Email Templates) shows the
 * hand-written TEMPLATE_REGISTRY in controllers/email-preview.controller.ts,
 * so a template added to templates/email without an entry there never shows
 * up. This fails instead: every exported template must be registered, and
 * every entry's sample must render a subject, plain text, and HTML in the
 * shared layout (_layout.ts).
 *
 * Template files are found on disk, so a new file is covered without
 * touching this test. They import only types and the layout: no mocks.
 */
import fs from 'fs';
import path from 'path';
import { TEMPLATE_REGISTRY } from '../../../controllers/email-preview.controller';

const TEMPLATES_DIR = path.resolve(__dirname, '..');
const CONTROLLERS_DIR = path.resolve(__dirname, '../../../controllers');

/** Exports in templates/email that aren't emails: helpers other code shares. */
const NOT_TEMPLATES = new Set(['job.jobAlertHeadline', 'assisted-hiring.callTime']);

/** Rendered by emailLayout() and nothing else. */
const LAYOUT_MARKERS = ['<!-- Logo Header -->', '<!-- Content Card -->', '<!-- Footer -->'];

const templateFiles = fs
  .readdirSync(TEMPLATES_DIR)
  .filter((f) => f.endsWith('.ts') && !f.startsWith('_') && !f.endsWith('.d.ts'));

type Rendered = { subject?: unknown; html?: unknown; text?: unknown } | null;

describe('email template viewer registry', () => {
  it('finds the template files', () => {
    expect(templateFiles.length).toBeGreaterThan(10);
  });

  it('lists every template exported from templates/email', async () => {
    const registered = new Set(
      Object.values(TEMPLATE_REGISTRY).map((c) => `${path.basename(c.module)}.${c.export}`)
    );
    const missing: string[] = [];
    for (const file of templateFiles) {
      const name = file.replace(/\.ts$/, '');
      const mod = (await import(path.join(TEMPLATES_DIR, name))) as Record<string, unknown>;
      for (const [exported, value] of Object.entries(mod)) {
        if (typeof value !== 'function') continue;
        const key = `${name}.${exported}`;
        if (!NOT_TEMPLATES.has(key) && !registered.has(key)) missing.push(key);
      }
    }
    expect(missing).toEqual([]);
  });

  it('points every entry at a file in templates/email', () => {
    for (const config of Object.values(TEMPLATE_REGISTRY)) {
      expect(path.dirname(path.resolve(CONTROLLERS_DIR, config.module))).toBe(TEMPLATES_DIR);
    }
  });

  it.each(Object.entries(TEMPLATE_REGISTRY))(
    '%s renders its sample in the shared layout',
    async (_key, config) => {
      const mod = (await import(path.resolve(CONTROLLERS_DIR, config.module))) as Record<
        string,
        unknown
      >;
      const render = mod[config.export];
      expect(typeof render).toBe('function');

      const out = (render as (...args: unknown[]) => Rendered)(...config.sampleArgs());
      expect(out).not.toBeNull();
      expect(typeof out?.subject).toBe('string');
      expect(String(out?.subject).trim()).not.toBe('');
      expect(typeof out?.text).toBe('string');
      expect(String(out?.text).trim()).not.toBe('');
      expect(typeof out?.html).toBe('string');
      for (const marker of LAYOUT_MARKERS) expect(out?.html).toContain(marker);
    }
  );
});
