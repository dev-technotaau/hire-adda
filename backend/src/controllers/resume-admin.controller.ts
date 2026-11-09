/**
 * Staff views of the resume tools (9 Nov 2026): the Resume insights page
 * (services/resume-insights.service.ts) and a candidate's resume files
 * (services/candidate-resume-files.service.ts). Thin handlers: the
 * permission, MFA, validation and audit entry of each route are on its
 * router.
 */
import type { NextFunction, Request, Response } from 'express';
import {
  candidateFilterSchema,
  eventFilterSchema,
  exportQuerySchema,
  exportResumeInsights,
  insightsRangeSchema,
  listResumeCandidates,
  listResumeEvents,
  listResumeParses,
  parseFilterSchema,
  rangeOf,
  resumeInsightsSummary,
} from '../services/resume-insights.service';
import {
  listCandidateResumes,
  readApplicationResume,
  readCandidateResume,
} from '../services/candidate-resume-files.service';

type H = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>): H =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (e) {
      next(e);
    }
  };

const ok = (res: Response, data: unknown) => res.status(200).json({ success: true, data });

// ── Resume insights ─────────────────────────────────────────────────────

export const summary = wrap(async (req, res) => {
  ok(res, await resumeInsightsSummary(rangeOf(insightsRangeSchema.parse(req.query))));
});

export const events = wrap(async (req, res) => {
  ok(res, await listResumeEvents(eventFilterSchema.parse(req.query)));
});

export const candidates = wrap(async (req, res) => {
  ok(res, await listResumeCandidates(candidateFilterSchema.parse(req.query)));
});

export const parses = wrap(async (req, res) => {
  ok(res, await listResumeParses(parseFilterSchema.parse(req.query)));
});

export const exportActivity = wrap(async (req, res) => {
  const q = exportQuerySchema.parse(req.query);
  const { file, rows } = await exportResumeInsights(q);
  // What the file held, in its audit entry (RESUME_INSIGHTS_EXPORTED)
  res.locals.auditDetails = { kind: q.kind, format: q.format, rows };
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="resume-${q.kind}-${new Date().toISOString().slice(0, 10)}.${file.ext}"`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.send(file.buffer);
});

// ── A candidate's resume files ──────────────────────────────────────────

export const candidateResumes = wrap(async (req, res) => {
  ok(res, await listCandidateResumes(String(req.params.id)));
});

/** Sends a resume file inline (to view) or as a download. */
function sendResume(
  res: Response,
  file: { buffer: Buffer; mimeType: string; filename: string },
  inline: boolean
) {
  // The plain name for old browsers (printable ASCII), the real one beside it
  const ascii = file.filename.replace(/[^\x20-\x7e]+/g, '_').replace(/"/g, "'");
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(file.buffer);
}

export const candidateResumeFile = wrap(async (req, res) => {
  const file = await readCandidateResume(String(req.params.id), String(req.params.fileId), {
    asPdf: req.query.as === 'pdf',
  });
  sendResume(res, file, req.query.inline === 'true');
});

// ── The resume sent with an application ─────────────────────────────────

export const applicationResumeFile = wrap(async (req, res) => {
  const file = await readApplicationResume(String(req.params.id), {
    asPdf: req.query.as === 'pdf',
  });
  sendResume(res, file, req.query.inline === 'true');
});
