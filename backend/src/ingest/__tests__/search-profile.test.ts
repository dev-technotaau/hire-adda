/**
 * What a job's search document says about where it appears and how it ranks
 * (ingest/search-profile.ts; free-routes §3.8, task 1.9): native jobs at full
 * weight everywhere; external jobs at their source's weight (Settings →
 * default external weight for categories that set none, D5), on the surfaces
 * their licence allows, and in alerts only when they were fresh when first
 * listed (master §8 row 19).
 */
import { JobOrigin, JobSeoMode, JobSourceCategory, JobSourceLegalBasis } from '@prisma/client';
import { categoryDefaults, resolveSourcePolicy } from '../policy/source-policy';
import { freshWhenListed, searchProfileFor } from '../search-profile';

const day = 86_400_000;
const seen = new Date('2026-10-20T10:00:00Z');

const source = (
  over: Partial<NonNullable<Parameters<typeof searchProfileFor>[0]['source']>> = {}
) => ({
  key: 'lever',
  displayName: 'Lever',
  category: JobSourceCategory.ATS_PUBLIC,
  legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API,
  policy: {},
  route: { defaults: {} },
  ...over,
});

const external = (over: Partial<Parameters<typeof searchProfileFor>[0]> = {}) => ({
  origin: JobOrigin.EXTERNAL,
  externalApplyUrl: 'https://jobs.lever.co/acme/123',
  company: { companyName: 'Acme' },
  source: source(),
  externalLink: { pinned: false, pinWeight: null, firstSeenAt: seen, board: null },
  sourcePostedAt: new Date(seen.getTime() - day),
  ...over,
});

describe('searchProfileFor', () => {
  it('gives native jobs full weight on every surface', () => {
    const p = searchProfileFor({ origin: JobOrigin.NATIVE });
    expect(p.rankWeight).toBe(1);
    expect(p.alertEligible).toBe(true);
    expect(p.surfaces).toContain('rssFeeds');
    expect(p.attribution).toBeNull();
  });

  it('weights a public careers API job at the default external weight', () => {
    expect(searchProfileFor(external()).rankWeight).toBe(0.6);
    expect(searchProfileFor(external(), { defaultWeight: 0.45 }).rankWeight).toBe(0.45);
  });

  it('keeps a category weight over the default', () => {
    const partner = external({
      source: source({
        category: JobSourceCategory.ATS_PARTNER,
        legalBasis: JobSourceLegalBasis.PARTNER_PROGRAMME,
      }),
    });
    expect(searchProfileFor(partner, { defaultWeight: 0.45 }).rankWeight).toBe(0.9);
  });

  it("lets a pin's weight replace the source's", () => {
    const pinned = external({
      externalLink: { pinned: true, pinWeight: 0.95, firstSeenAt: seen, board: null },
    });
    expect(searchProfileFor(pinned).rankWeight).toBe(0.95);
  });

  it('lists public careers API jobs in feeds, like native ones (until the employer opts out)', () => {
    expect(searchProfileFor(external()).surfaces).toContain('rssFeeds');
  });

  it('keeps aggregator jobs out of feeds unless the publisher agreement allows them', () => {
    const aggregator = external({
      source: source({
        category: JobSourceCategory.AGGREGATOR,
        legalBasis: JobSourceLegalBasis.PUBLISHER_AGREEMENT,
      }),
    });
    expect(searchProfileFor(aggregator).surfaces).not.toContain('rssFeeds');
  });

  it('fills the attribution templates', () => {
    const a = searchProfileFor(external()).attribution;
    expect(a?.cardLabel).toBe('Company site');
    expect(a?.ctaLabel).toBe("Apply on Acme's site");
    expect(a?.destinationHost).toBe('jobs.lever.co');
    expect(a?.minLogoPx).toBeNull();
  });

  it('alerts only on jobs that were fresh when first listed', () => {
    expect(searchProfileFor(external()).alertEligible).toBe(true);
    const backfilled = external({ sourcePostedAt: new Date(seen.getTime() - 10 * day) });
    expect(searchProfileFor(backfilled).alertEligible).toBe(false);
  });
});

describe('freshWhenListed', () => {
  it('accepts a job posted up to three days before it was first seen', () => {
    expect(
      freshWhenListed({
        sourcePostedAt: new Date(seen.getTime() - 3 * day),
        externalLink: { pinned: false, pinWeight: null, firstSeenAt: seen },
      })
    ).toBe(true);
    expect(
      freshWhenListed({
        sourcePostedAt: new Date(seen.getTime() - 3 * day - 60_000),
        externalLink: { pinned: false, pinWeight: null, firstSeenAt: seen },
      })
    ).toBe(false);
  });

  it('counts a job without a posting date as fresh', () => {
    expect(
      freshWhenListed({
        sourcePostedAt: null,
        externalLink: { pinned: false, pinWeight: null, firstSeenAt: seen },
      })
    ).toBe(true);
  });
});

describe('source policy', () => {
  it('uses the default weight only where the category sets none', () => {
    expect(categoryDefaults(JobSourceCategory.ATS_PUBLIC).ranking.weight).toBe(0.6);
    expect(
      categoryDefaults(JobSourceCategory.CAREERS_SITE, { defaultWeight: 0.3 }).ranking.weight
    ).toBe(0.3);
    expect(
      categoryDefaults(JobSourceCategory.AGGREGATOR, { defaultWeight: 0.3 }).ranking.weight
    ).toBe(0.4);
  });

  it('indexes a public careers API job without markup while it shows a snippet', () => {
    const policy = resolveSourcePolicy({
      category: JobSourceCategory.ATS_PUBLIC,
      licence: { legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API, publicApiFullText: false },
    });
    expect(policy.permissions.displayFullText).toBe(false);
    expect(policy.permissions.allowIndexing).toBe(true);
    expect(policy.permissions.allowJobPostingMarkup).toBe(false);
    expect(policy.seo.mode).toBe(JobSeoMode.INDEX_NO_MARKUP);
    expect(policy.fanout.indexNow).toBe(true);
    // Never passed on to third parties without the employer's consent.
    expect(policy.fanout.cloudTalent).toBe(false);
    expect(policy.fanout.kafkaPublic).toBe(false);
  });

  it('adds JobPosting markup once full text may be shown', () => {
    const counsel = resolveSourcePolicy({
      category: JobSourceCategory.ATS_PUBLIC,
      licence: { legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API, publicApiFullText: true },
    });
    expect(counsel.seo.mode).toBe(JobSeoMode.INDEX_MARKUP);
    const consented = resolveSourcePolicy({
      category: JobSourceCategory.ATS_PUBLIC,
      licence: {
        legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API,
        boardLegalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
        publicApiFullText: false,
      },
    });
    expect(consented.permissions.displayFullText).toBe(true);
    expect(consented.seo.mode).toBe(JobSeoMode.INDEX_MARKUP);
  });

  it('lists an approved board at once unless a notice period is set', () => {
    expect(categoryDefaults(JobSourceCategory.ATS_PUBLIC).boards.noticePeriodDays).toBe(0);
    const waiting = resolveSourcePolicy({
      category: JobSourceCategory.ATS_PUBLIC,
      sourcePolicy: { boards: { noticePeriodDays: 7 } },
      licence: { legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API, publicApiFullText: false },
    });
    expect(waiting.boards.noticePeriodDays).toBe(7);
  });

  it('keeps aggregators out of search engines by default', () => {
    const policy = resolveSourcePolicy({
      category: JobSourceCategory.AGGREGATOR,
      licence: { legalBasis: JobSourceLegalBasis.PUBLISHER_AGREEMENT, publicApiFullText: false },
    });
    expect(policy.seo.mode).toBe(JobSeoMode.NOINDEX);
    expect(policy.fanout.indexNow).toBe(false);
  });

  it('pings IndexNow for licensed, indexable sources by default', () => {
    const policy = resolveSourcePolicy({
      category: JobSourceCategory.EMPLOYER_FEED,
      licence: { legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT, publicApiFullText: false },
    });
    expect(policy.fanout.indexNow).toBe(true);
  });
});
