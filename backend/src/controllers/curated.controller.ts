/**
 * Controller for /api/v1/public/curated/* — exposes curated listings
 * for the header mega-menu, footer mega-section, and SEO landings.
 */
import type { Request, Response, NextFunction } from 'express';
import { CuratedType } from '@prisma/client';
import * as curatedService from '../services/curated.service';
import { BadRequestError, NotFoundError } from '../exceptions';
import { countPublicJobsMatching } from '../services/public-jobs.service';
import { companyFacts, companyIdsForPreset } from '../services/curated-companies';
import { isCompanyListing } from '../services/curated-filters';

const VALID_TYPES = new Set(Object.values(CuratedType));

export const listByType = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const type = String(req.params.type || '').toUpperCase() as CuratedType;
    if (!VALID_TYPES.has(type)) throw new BadRequestError('Invalid curated type');
    const featured = req.query.featured === 'true';
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const items = await curatedService.listByType(type, { isFeatured: featured, limit });
    res.status(200).json({ status: 'success', data: { items } });
  } catch (err) {
    next(err);
  }
};

export const getBySlug = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = String(req.params.slug || '');
    const row = await curatedService.getBySlug(slug);
    if (!row) throw new NotFoundError('Curated listing not found');
    res.status(200).json({ status: 'success', data: row });
  } catch (err) {
    next(err);
  }
};

/** Pages counted per request, and how many at once. */
const COUNTS_MAX = 30;
const COUNTS_PARALLEL = 8;

/**
 * GET /public/curated/counts?slugs=it-jobs,sales-jobs — how many results each
 * page shows, from its own saved filter, so a card's number can't disagree
 * with the page it links to. External jobs count where their source allows
 * landing counts. A page's number is null when it couldn't be read. The two
 * totals let a caller tell a page that lists almost everything from one that filters.
 */
export const counts = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slugs = [
      ...new Set(
        String(req.query.slugs ?? '')
          .split(',')
          .map((slug) => slug.trim())
          .filter(Boolean)
      ),
    ];
    if (
      slugs.length === 0 ||
      slugs.length > COUNTS_MAX ||
      slugs.some((slug) => !/^[a-z0-9-]{1,120}$/.test(slug))
    ) {
      throw new BadRequestError(`Send slugs=a,b — at most ${COUNTS_MAX}`);
    }
    const out: Record<string, number | null> = {};
    let next_ = 0;
    const worker = async () => {
      while (next_ < slugs.length) {
        const slug = slugs[next_++];
        try {
          const row = await curatedService.getBySlug(slug);
          if (!row?.isPublic) out[slug] = 0;
          else if (isCompanyListing(row.type)) {
            out[slug] = (await companyIdsForPreset(row.filterPreset)).length;
          } else {
            out[slug] = await countPublicJobsMatching({ curated: slug, surface: 'landingCounts' });
          }
        } catch {
          out[slug] = null;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(COUNTS_PARALLEL, slugs.length) }, worker));
    const [allJobs, allCompanies] = await Promise.all([
      countPublicJobsMatching({ surface: 'landingCounts' }).catch(() => null),
      companyFacts()
        .then((rows) => rows.length)
        .catch(() => null),
    ]);
    res.status(200).json({ status: 'success', data: { counts: out, allJobs, allCompanies } });
  } catch (err) {
    next(err);
  }
};

export const listAllForMenu = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    // Bulk fetch for the header mega-menu — 6 types × ~12 entries each.
    const items = await curatedService.listAllByTypes([
      CuratedType.JOB_CATEGORY,
      CuratedType.JOB_DEMAND,
      CuratedType.JOB_LOCATION,
      CuratedType.JOB_QUALIFICATION,
      CuratedType.COMPANY_CATEGORY,
      CuratedType.COMPANY_COLLECTION,
    ]);
    // Group by type for easy frontend consumption.
    const grouped: Record<string, typeof items> = {};
    for (const it of items) {
      grouped[it.type] = grouped[it.type] || [];
      grouped[it.type].push(it);
    }
    res.status(200).json({ status: 'success', data: grouped });
  } catch (err) {
    next(err);
  }
};

export const listForFooter = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    // "Popular Jobs" is the demand pages, then the categories (FooterMegaSection);
    // the categories were left out until 5 Dec 2026, so it showed only the first
    const items = await curatedService.listAllByTypes([
      CuratedType.JOB_LOCATION,
      CuratedType.JOB_DEMAND,
      CuratedType.JOB_CATEGORY,
      CuratedType.JOB_DEPARTMENT,
    ]);
    const grouped: Record<string, typeof items> = {};
    for (const it of items) {
      grouped[it.type] = grouped[it.type] || [];
      grouped[it.type].push(it);
    }
    res.status(200).json({ status: 'success', data: grouped });
  } catch (err) {
    next(err);
  }
};
