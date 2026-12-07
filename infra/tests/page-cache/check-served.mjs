#!/usr/bin/env node
/**
 * Checks what the page cache actually serves (docs/ingress-replacement/PLAN.md,
 * Phase 2), after it is switched on for a group: every answer has its own
 * nonce, the CSP header, the x-nonce header and every nonce attribute in the
 * page agree, and the cache's placeholder never reaches a visitor. A mismatch
 * would leave the page's scripts blocked by its own CSP while it still answers
 * 200, which no request metric notices.
 *
 * Usage:
 *   node infra/tests/page-cache/check-served.mjs [--base https://hireadda.in] [--times 8] [/ /jobs ...]
 * Exits 1 on any problem. Read-only: GET requests only.
 */

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const BASE = opt('base', 'https://hireadda.in').replace(/\/$/, '');
const TIMES = Number(opt('times', '8'));
const pages = argv.filter((a, i) => a.startsWith('/') && !argv[i - 1]?.startsWith('--'));
if (!pages.length) pages.push('/', '/jobs');

// frontend/src/lib/page-cache/nonce.ts PLACEHOLDER_NONCE
const PLACEHOLDER = Buffer.from('ha-page-cache-0000-nonce-placeholder').toString('base64');

let problems = 0;
for (const path of pages) {
  const seen = new Set();
  const labels = {};
  for (let i = 0; i < TIMES; i++) {
    const res = await fetch(BASE + path, {
      redirect: 'manual',
      headers: { 'User-Agent': 'hireadda-page-cache-check/1', Accept: 'text/html' },
    });
    const html = await res.text();
    const label = res.headers.get('x-page-cache') ?? 'none';
    labels[label] = (labels[label] ?? 0) + 1;
    const csp = /'nonce-([A-Za-z0-9+/=]+)'/.exec(
      res.headers.get('content-security-policy') ?? '',
    )?.[1];
    const issues = [];
    if (res.status !== 200) issues.push(`status ${res.status}`);
    if (!csp) issues.push('no nonce in the CSP header');
    if (csp && res.headers.get('x-nonce') && res.headers.get('x-nonce') !== csp)
      issues.push('x-nonce differs from the CSP nonce');
    const attrs = [...html.matchAll(/\snonce="([^"]*)"/g)].map((m) => m[1]);
    const wrong = attrs.filter((n) => n !== csp).length;
    if (!attrs.length) issues.push('no nonce attributes in the page');
    if (wrong)
      issues.push(`${wrong} of ${attrs.length} nonce attributes differ from the CSP nonce`);
    if (html.includes(PLACEHOLDER)) issues.push('the placeholder nonce reached the visitor');
    if (csp && seen.has(csp)) issues.push('a nonce was served twice');
    if (csp) seen.add(csp);
    if (issues.length) {
      problems += issues.length;
      console.log(`FAIL  ${path} #${i + 1} (${label}): ${issues.join('; ')}`);
    }
  }
  console.log(
    `${path}: ${TIMES} answers, x-page-cache ${JSON.stringify(labels)}, ${seen.size} distinct nonces`,
  );
}
console.log(
  problems
    ? `\n${problems} problems`
    : '\nevery answer had its own nonce, matching its CSP, and no placeholder',
);
process.exit(problems ? 1 : 0);
