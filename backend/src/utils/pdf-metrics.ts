/**
 * Prometheus metrics for the server's Chromium work (26 Nov 2026): resume
 * PDFs and pictures, invoices, Word files shown as PDFs, and community
 * posts' share pictures (utils/shared-browser.ts). They drive the hire-adda.pdf alerts
 * (infra/k8s/monitoring/alerting-rules/app-alerts.yaml): failures, "busy"
 * refusals, a Chromium that crashed or stopped answering, tabs left open.
 *
 * Metrics auto-register to prom-client's global registry, so they appear at
 * `GET /metrics` (src/routes/metrics.routes.ts) without any wiring there.
 */
import client from 'prom-client';

/** What a Chromium job draws */
export type PdfKind =
  | 'resume_pdf'
  | 'resume_picture'
  | 'invoice'
  | 'word_to_pdf'
  | 'share_picture'
  /** "Download my data", as a document (services/account-export) */
  | 'account_data';

/**
 * How a job ended:
 * - ok;
 * - failed: Chromium or the page broke;
 * - timeout: the page didn't finish in time;
 * - busy: refused before it started (the server's limit, its load, or the
 *   wait for a tab ran out); the candidate is asked to try again.
 */
export type PdfOutcome = 'ok' | 'failed' | 'timeout' | 'busy';

/** `pdf_jobs_total` — every job, by kind and outcome */
export const pdfJobsTotal = new client.Counter({
  name: 'pdf_jobs_total',
  help: 'Chromium jobs (resume PDFs and pictures, invoices, Word files as PDF, share pictures) by kind and outcome',
  labelNames: ['kind', 'outcome'] as const,
});

/** `pdf_job_seconds` — how long a tab took, from opening to closing */
export const pdfJobSeconds = new client.Histogram({
  name: 'pdf_job_seconds',
  help: 'Seconds a Chromium tab took to draw a PDF or picture, by kind',
  labelNames: ['kind'] as const,
  buckets: [0.25, 0.5, 1, 2, 4, 8, 15, 30, 60, 120],
});

/** `pdf_queue_waiting` — jobs waiting for their turn, by queue */
export const pdfQueueWaiting = new client.Gauge({
  name: 'pdf_queue_waiting',
  help: 'Jobs waiting for a Chromium tab, by queue (resume_pdf, resume_picture)',
  labelNames: ['queue'] as const,
});

/** `chromium_restarts_total` — the shared Chromium started again, and why */
export const chromiumRestartsTotal = new client.Counter({
  name: 'chromium_restarts_total',
  help: 'Restarts of the shared Chromium, by reason (crashed, hung, recycled)',
  labelNames: ['reason'] as const,
});

/** `chromium_tabs_open` — tabs open now (a number that stays up is a leak) */
export const chromiumTabsOpen = new client.Gauge({
  name: 'chromium_tabs_open',
  help: 'Tabs open in the shared Chromium',
});

export function countPdfJob(kind: PdfKind, outcome: PdfOutcome): void {
  pdfJobsTotal.inc({ kind, outcome });
}
