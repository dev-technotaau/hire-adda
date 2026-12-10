/**
 * Public-stats controller — feeds the homepage discovery widgets.
 *
 *   GET /public/company-categories/stats
 *   GET /public/companies/featured
 *   GET /public/role-counts?roles=role1,role2,...
 *   GET /public/jobs/industries, GET /public/companies/industries
 */
import type { Request, Response, NextFunction } from 'express';
import {
  listCompanyCategoryStats,
  listFeaturedCompanies,
  countJobsForRoles,
  getSitemapLastmods,
  listCompanyIndustries,
  listJobIndustries,
} from '../services/public-stats.service';

export const companyCategoryStats = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const items = await listCompanyCategoryStats();
    res.status(200).json({ status: 'success', data: { items } });
  } catch (err) {
    next(err);
  }
};

/** What the /jobs and /candidate/jobs Industry filters offer. */
export const jobIndustries = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.status(200).json({ status: 'success', data: { items: await listJobIndustries() } });
  } catch (err) {
    next(err);
  }
};

/** What the /companies Industry filter offers. */
export const companyIndustries = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.status(200).json({ status: 'success', data: { items: await listCompanyIndustries() } });
  } catch (err) {
    next(err);
  }
};

export const featuredCompanies = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const limit = Math.min(Number(req.query.limit) || 15, 50);
    const items = await listFeaturedCompanies(limit);
    res.status(200).json({ status: 'success', data: { items } });
  } catch (err) {
    next(err);
  }
};

export const roleCounts = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rolesQ = req.query.roles;
    let roles: string[] = [];
    if (typeof rolesQ === 'string') {
      roles = rolesQ
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (Array.isArray(rolesQ)) {
      roles = rolesQ.map((s) => String(s).trim()).filter(Boolean);
    }
    const items = await countJobsForRoles(roles);
    res.status(200).json({ status: 'success', data: { items } });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /public/sitemap-lastmod
 *
 * Newest `updatedAt` per sitemap dataset, so `/sitemap-index.xml` can stamp each
 * child with a real change time instead of the render time. Since 10 Dec 2026
 * that's each list's date: a file's own date is when its content last changed
 * (frontend lib/sitemap-file-dates.ts), and this is what a file has until then
 * and starts at. Anonymous-safe: it returns timestamps only, no content.
 */
export const sitemapLastmods = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getSitemapLastmods();
    res.status(200).json({ status: 'success', data });
  } catch (error) {
    next(error);
  }
};
