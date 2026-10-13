import type { Request, Response } from 'express';
import logger from '../config/logger';

// Anyone can post a report, so cap what each one puts in the logs.
const MAX_REPORTS = 20;
const MAX_FIELD_LENGTH = 500;
const clip = (value: unknown): unknown =>
  typeof value === 'string' ? value.slice(0, MAX_FIELD_LENGTH) : value;

/**
 * Handle CSP violation reports from browsers.
 *
 * Supports two formats:
 * 1. Legacy report-uri (application/csp-report): { "csp-report": { ... } }
 * 2. Reporting API v1 (application/reports+json): [{ type, body: { ... } }]
 */
export const handleCspReport = (req: Request, res: Response): void => {
  const body = req.body;

  // Reporting API v1 format — array of report objects
  if (Array.isArray(body)) {
    for (const entry of body.slice(0, MAX_REPORTS)) {
      if (entry.type === 'csp-violation' && entry.body) {
        const r = entry.body;
        logger.warn('CSP Violation Report (v1)', {
          documentUri: clip(r.documentURL),
          violatedDirective: clip(r.effectiveDirective),
          blockedUri: clip(r.blockedURL),
          sourceFile: clip(r.sourceFile),
          lineNumber: clip(r.lineNumber),
          columnNumber: clip(r.columnNumber),
          disposition: clip(r.disposition),
        });
      }
    }
  } else {
    // Legacy report-uri format — { "csp-report": { ... } } or flat object
    const report = body?.['csp-report'] || body;

    if (report) {
      logger.warn('CSP Violation Report', {
        documentUri: clip(report['document-uri']),
        violatedDirective: clip(report['violated-directive']),
        blockedUri: clip(report['blocked-uri']),
        sourceFile: clip(report['source-file']),
        lineNumber: clip(report['line-number']),
        columnNumber: clip(report['column-number']),
      });
    }
  }

  // Allow cross-origin CSP reports (frontend → backend are different origins in dev)
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.status(204).send();
};
