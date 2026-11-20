-- The employer plans' matching (20 Nov 2026).
--
-- 1. JobPost.matchPriorities: what matters most to the employer for one job,
--    in order (matching/hiring-priorities.ts: joinSoon, nearby, withinBudget,
--    experienced, verified, recentlyActive, mustHaves). Its applicants by
--    best match, matched candidates and the CV search ranked for it lean on
--    it while its plan has hiring priorities; never the match score. Empty by
--    default, so every job reads as before.
--
-- 2. The employer plans gain one feature per matching capability, each
--    checked by its own key (matching/engine.ts EMPLOYER_MATCHING; instant
--    alerts in jobs/employer-match-alerts.ts; saved-search alerts in
--    jobs/recurring-digests.worker.ts):
--      feature.applicant_breakdown   Standard, Premium, CV Pro, CV Enterprise
--      feature.job_coach             Standard, Premium
--      feature.hiring_priorities     Standard, Premium, CV Pro, CV Enterprise
--      feature.close_fits            Premium, CV Pro, CV Enterprise
--      feature.strong_match_alerts   Premium
--      feature.job_benchmark         Premium
--      feature.fit_search_alerts     CV Pro, CV Enterprise
--      feature.cv_fit_ranking        CV Lite, Pro, Enterprise (what CV
--                                    database access already does, listed)
--    A job posted on Standard or Premium keeps its plan's features for its
--    whole life (its isFeatured / isPremium flags). Entitlements read
--    features live from PlanFeature, so every current holder gets them at
--    once; seed-plans.ts carries the same rows for fresh databases. A no-op
--    where a plan doesn't exist, and idempotent on (planId, key).
--
-- 3. Top Listing Boost (Standard) and Top Search Visibility (Premium) name
--    "matched first" (a paid job leads a candidate's equally good matches),
--    and get a description where they have none; a super-admin's own wording
--    is kept.
--
-- 4. The plans' one-line summaries name the matching, but only while they
--    are still the seeded text.
--
-- 5. JobApplication.appliedMatchScore: the match when they applied, kept as
--    it was. matchScore is now scored again when the job's requirements are
--    edited (matching/engine.ts rescoreApplications), so the applicant
--    breakdown's "72% now, 64% when they applied" reads this one. Filled from
--    matchScore for the applications scored so far (until this release,
--    matchScore was only ever written once). Nullable: nothing reads it as
--    required.

-- Re-runnable: the first run in production (20 Nov 2026, 13:24 UTC) added
-- these two columns and filled appliedMatchScore, then failed on the plan
-- feature insert (it read displayOrder from the wrong list). Every statement
-- below is safe to run again.

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "matchPriorities" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "JobApplication" ADD COLUMN IF NOT EXISTS "appliedMatchScore" DOUBLE PRECISION;

-- 5. The apply-time score of the applications scored so far
UPDATE "JobApplication"
SET "appliedMatchScore" = "matchScore"
WHERE "matchScore" IS NOT NULL
  AND "appliedMatchScore" IS NULL;

-- 2. Plan features
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "description", "kind", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", f."key", f."label", f."description", 'BOOLEAN'::"PlanFeatureKind", true, pf."displayOrder"
FROM "Plan" p
JOIN (
  VALUES
    ('EMP_STANDARD', 'feature.applicant_breakdown', 31),
    ('EMP_STANDARD', 'feature.job_coach', 32),
    ('EMP_STANDARD', 'feature.hiring_priorities', 33),
    ('EMP_PREMIUM', 'feature.applicant_breakdown', 21),
    ('EMP_PREMIUM', 'feature.job_coach', 22),
    ('EMP_PREMIUM', 'feature.close_fits', 23),
    ('EMP_PREMIUM', 'feature.strong_match_alerts', 24),
    ('EMP_PREMIUM', 'feature.job_benchmark', 25),
    ('EMP_PREMIUM', 'feature.hiring_priorities', 26),
    ('CVDB_LITE', 'feature.cv_fit_ranking', 7),
    ('CVDB_PRO', 'feature.cv_fit_ranking', 7),
    ('CVDB_PRO', 'feature.applicant_breakdown', 31),
    ('CVDB_PRO', 'feature.close_fits', 32),
    ('CVDB_PRO', 'feature.hiring_priorities', 33),
    ('CVDB_PRO', 'feature.fit_search_alerts', 34),
    ('CVDB_ENTERPRISE', 'feature.cv_fit_ranking', 7),
    ('CVDB_ENTERPRISE', 'feature.applicant_breakdown', 21),
    ('CVDB_ENTERPRISE', 'feature.close_fits', 22),
    ('CVDB_ENTERPRISE', 'feature.hiring_priorities', 23),
    ('CVDB_ENTERPRISE', 'feature.fit_search_alerts', 24)
) AS pf ("code", "key", "displayOrder") ON pf."code" = p."code"
JOIN (
  VALUES
    (
      'feature.applicant_breakdown',
      'Applicant breakdown & verdict',
      'Every applicant, and every profile you open, checked against your job: each requirement met, close or missing, what holds their match down, a verdict (shortlist, worth a look, a stretch, not a fit) and the one change to the job that would lift them most.'
    ),
    (
      'feature.job_coach',
      'Job coach: what limits your job',
      'On every job and while you write one: how many people fit it strongly or well, what rules out most of those who fit on role and skills, and the changes that would reach more of them, each with how many more good matches it brings.'
    ),
    (
      'feature.hiring_priorities',
      'Hiring priorities in every list',
      'Say what matters most for a job (joining soon, close by, within budget, more experience, a verified identity, recently active, every must-have skill) and its applicants, matched candidates, close fits and CV search order follow it. Match scores stay the same.'
    ),
    (
      'feature.close_fits',
      'Close fits: one change from a good match',
      'People your job fits a little whom one change to it (a wider experience range, a skill made nice to have, another city) would make a good match, each with that change and the score they''d reach.'
    ),
    (
      'feature.strong_match_alerts',
      'Instant alerts for strong matches',
      'Strong matches (80%+) reach you at once instead of in the daily digest: new people who fit a live job (counts only) and strong applicants. Up to 5 a day; your quiet hours still apply.'
    ),
    (
      'feature.job_benchmark',
      'How your job compares',
      'How your job compares with similar jobs at other companies on pay, experience and skills asked, applicant quality and interest, as bands. Never counts or names.'
    ),
    (
      'feature.fit_search_alerts',
      'Saved-search alerts with strong fits',
      'Your saved searches'' alerts also say how many of the new people fit one of your jobs strongly. CV Pro reads 5 saved searches, Enterprise 10.'
    ),
    (
      'feature.cv_fit_ranking',
      'Rank results by fit to your jobs',
      'Order any search by how well each person fits one of your jobs, keep only those above a match you choose, and see the top reasons on every result.'
    )
) AS f ("key", "label", "description") ON f."key" = pf."key"
ON CONFLICT ("planId", "key") DO NOTHING;

-- 3a. The boosts name "matched first" (only the seeded labels)
UPDATE "PlanFeature" f
SET "label" = 'Top Listing Boost & matched first'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'EMP_STANDARD'
  AND f."key" = 'feature.top_listing_boost'
  AND f."label" = 'Top Listing Boost';

UPDATE "PlanFeature" f
SET "label" = 'Top Search Visibility & matched first'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'EMP_PREMIUM'
  AND f."key" = 'feature.top_search_visibility'
  AND f."label" = 'Top Search Visibility';

-- 3b. Their descriptions, where they have none
UPDATE "PlanFeature" f
SET "description" = 'Your job is placed higher in job listings, and among a candidate''s equally good matches it comes first in their recommendations and alerts.'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'EMP_STANDARD'
  AND f."key" = 'feature.top_listing_boost'
  AND f."description" IS NULL;

UPDATE "PlanFeature" f
SET "description" = 'Your jobs rank at the top of job search, and among a candidate''s equally good matches they come first in their recommendations and alerts.'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'EMP_PREMIUM'
  AND f."key" = 'feature.top_search_visibility'
  AND f."description" IS NULL;

-- 4. Plan summaries. "updatedAt" has no DB default (Prisma sets it), and the
-- super-admin plan editor's stale-save check reads it.
UPDATE "Plan"
SET "shortDescription" = 'Applicant breakdown, job coach, top listing boost + 10 CV unlocks',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'EMP_STANDARD'
  AND "shortDescription" = 'Top listing boost + 10 CV unlocks';

UPDATE "Plan"
SET "shortDescription" = '3 job posts, job coach, close fits, instant strong-match alerts, 20 CV unlocks',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'EMP_PREMIUM'
  AND "shortDescription" = '3 job posts, unlimited applications, 20 CV unlocks, urgent badge';

UPDATE "Plan"
SET "shortDescription" = '200 CV unlocks + 500 search results, ranked by fit to your jobs',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'CVDB_LITE'
  AND "shortDescription" = '200 CV unlocks + 500 search results';

UPDATE "Plan"
SET "shortDescription" = '500 CV unlocks, advanced & match filters, close fits, contact details',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'CVDB_PRO'
  AND "shortDescription" = '500 CV unlocks + advanced filters + contact details';
