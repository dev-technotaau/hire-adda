import { sanitizeHtml } from './html-sanitizer';

/**
 * Email HTML a super-admin writes or pastes: templates, footer snippets, the
 * settings footer, thread replies and webmail.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Page rich text (`utils/rich-text` sanitizeRichHtml) is a short allow-list
 * of structure and emphasis. Email needs layout HTML on top: tables, images,
 * inline styles, `<style>` blocks, and a template may be a whole document
 * (services/email-merge `isFullDoc`). So this keeps DOMPurify's HTML profile
 * and removes what runs or submits: scripts, frames, embeds, forms, SVG and
 * MathML, event handlers, `javascript:` links and `http-equiv`.
 * `{{merge_tags}}` stay, in text and in `href`/`src`.
 */
const EMAIL_HTML = {
  ADD_TAGS: ['style', 'meta'],
  ADD_ATTR: ['target', 'charset', 'content'],
  FORBID_TAGS: [
    'script',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'applet',
    'form',
    'input',
    'button',
    'select',
    'option',
    'textarea',
    'base',
    'link',
    'svg',
    'math',
    'template',
    'noscript',
  ],
  FORBID_ATTR: ['http-equiv', 'formaction', 'srcdoc', 'action'],
  ALLOW_DATA_ATTR: false,
};

const FULL_DOCUMENT = /<html[\s>]|<!doctype/i;
const DOCTYPE = /^\s*<!doctype/i;

/** Email HTML with what could run removed; a whole document stays whole. */
export function sanitizeEmailHtml(html: string | null | undefined): string {
  if (!html) return '';
  const whole = FULL_DOCUMENT.test(html);
  const clean = sanitizeHtml(html, { ...EMAIL_HTML, WHOLE_DOCUMENT: whole });
  // DOMPurify drops the doctype, which email clients use for standards mode
  return whole && DOCTYPE.test(html) ? `<!DOCTYPE html>\n${clean}` : clean;
}
