/**
 * The Analytics pages of candidates, employers and staff (24 Dec 2026): one
 * tab at a time, and the downloads. One engine (src/analytics) answers all
 * three; each route decides who is asking.
 */
import type { NextFunction, Request, Response } from 'express';
import { CANDIDATE_REPORT, candidateContext } from '../analytics/candidate';
import { candidateDashboardFigures } from '../analytics/candidate/dashboard';
import { EMPLOYER_REPORT, employerReportContext } from '../analytics/employer';
import { employerDashboardFigures, hiringMetrics } from '../analytics/employer/dashboard';
import { fileNameOf, toCsv, toXlsx } from '../analytics/export';
import {
  analyticsExportSchema,
  analyticsQuerySchema,
  periodOf,
  type AnalyticsExportQuery,
} from '../analytics/period';
import { runAll, runTab, type Report } from '../analytics/run';
import { STAFF_REPORT, staffContext } from '../analytics/staff';
import { AppError } from '../middleware/error';

const nothingToSee = () =>
  new AppError('You can’t see any of these reports.', 403, 'PERMISSION_DENIED');

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

interface Audience<C> {
  report: Report<C>;
  title: string;
  contextOf: (req: Request) => Promise<C>;
}

const tab =
  <C>({ report, contextOf }: Audience<C>): Handler =>
  async (req, res, next) => {
    try {
      const q = analyticsQuerySchema.parse(req.query);
      const answer = await runTab(report, await contextOf(req), periodOf(q), q.tab);
      if (!answer) throw nothingToSee();
      res.set('Cache-Control', 'private, no-store');
      res.status(200).json({ status: 'success', data: answer });
    } catch (error) {
      next(error);
    }
  };

const MIME = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const download =
  <C>({ report, title, contextOf }: Audience<C>): Handler =>
  async (req, res, next) => {
    try {
      const q: AnalyticsExportQuery = analyticsExportSchema.parse(req.query);
      const p = periodOf(q);
      // CSV holds one table after another: the tab that is open. Excel has them all.
      const tabs = await runAll(
        report,
        await contextOf(req),
        p,
        q.format === 'csv' ? q.tab : undefined
      );
      if (!tabs.length) throw nothingToSee();
      const file = { title, period: p, tabs };
      const body = q.format === 'csv' ? toCsv(file) : await toXlsx(file);
      const what = q.format === 'csv' && tabs.length === 1 ? tabs[0].key : report.name;
      res.set('Cache-Control', 'private, no-store');
      res.set('Content-Type', MIME[q.format]);
      res.set('Content-Disposition', `attachment; filename="${fileNameOf(what, p, q.format)}"`);
      res.send(body);
    } catch (error) {
      next(error);
    }
  };

const CANDIDATE = {
  report: CANDIDATE_REPORT,
  title: 'My Hire Adda analytics',
  contextOf: (req: Request) => {
    if (!req.user) throw new AppError('Not authorized', 401);
    return candidateContext(req.user.id);
  },
};
const EMPLOYER = {
  report: EMPLOYER_REPORT,
  title: 'Hiring analytics',
  contextOf: async (req: Request) => {
    // Set by requireTeamPermission, which let the request through
    if (!req.employerContext) throw new AppError('Company profile not found', 404);
    return employerReportContext(req.employerContext);
  },
};
const STAFF = {
  report: STAFF_REPORT,
  title: 'Hire Adda platform analytics',
  contextOf: staffContext,
};

/** The dashboards' own charts, from the same counts */
const figures =
  (load: (req: Request) => Promise<unknown>): Handler =>
  async (req, res, next) => {
    try {
      res.status(200).json({ status: 'success', data: await load(req) });
    } catch (error) {
      next(error);
    }
  };
export const candidateDashboardAnalytics = figures((req) => {
  if (!req.user) throw new AppError('Not authorized', 401);
  return candidateDashboardFigures(req.user.id);
});
export const employerDashboardAnalytics = figures(async (req) =>
  employerDashboardFigures(await EMPLOYER.contextOf(req))
);
export const employerHiringMetrics = figures(async (req) =>
  hiringMetrics(await EMPLOYER.contextOf(req))
);

export const candidateAnalytics = tab(CANDIDATE);
export const candidateAnalyticsFile = download(CANDIDATE);
export const employerAnalytics = tab(EMPLOYER);
export const employerAnalyticsFile = download(EMPLOYER);
export const staffAnalytics = tab(STAFF);
export const staffAnalyticsFile = download(STAFF);
