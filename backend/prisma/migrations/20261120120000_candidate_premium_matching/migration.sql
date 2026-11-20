-- Candidate Premium's matching (20 Nov 2026).
--
-- 1. CandidateProfile.matchPriorities: what matters most to a candidate, in
--    order (matching/priorities.ts: pay, remote, nearby, growth, skills,
--    fresh, easyApply). Their recommendations and search order lean on it
--    while they hold Premium; never the match score. Empty by default, so
--    every profile reads as before.
--
-- 2. Candidate Premium gains one feature per matching capability, each
--    checked by its own key (matching/engine.ts PREMIUM_MATCHING; priority
--    alerts in jobs/matching.worker.ts), listed first on its plan card,
--    checkout and plan page:
--      feature.candidate_match_coach         the match coach on every job
--      feature.candidate_priority_alerts     strong matches (70%+) sent at once
--      feature.candidate_one_step_jobs       jobs one profile step away
--      feature.candidate_skill_gaps          skill gaps for the target role
--      feature.candidate_smart_ranking       their priorities in every list
--      feature.candidate_search_filters      the job search's match filters
--      feature.candidate_applicant_standing  where they stand among applicants
--    "Matched first" (Premium leads equal fits on employers' lists) comes with
--    the existing feature.candidate_top_visibility, whose label says so now.
--    Entitlements read features live from PlanFeature, so every current
--    holder gets them at once; seed-plans.ts carries the same rows for fresh
--    databases. A no-op where the plan doesn't exist, and idempotent on
--    (planId, key).
--
-- 3. The plan's features that had no description get one (the plan page
--    shows it under each), and Top Visibility's seeded label names "matched
--    first" too; a super-admin's own wording is kept in both.
--
-- 4. The plan's one-line summary names the matching, but only while it is
--    still the seeded text.

-- AlterTable
ALTER TABLE "CandidateProfile" ADD COLUMN     "matchPriorities" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- 2. Plan features
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "description", "kind", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", f."key", f."label", f."description", 'BOOLEAN'::"PlanFeatureKind", true, f."displayOrder"
FROM "Plan" p
CROSS JOIN (
  VALUES
    (
      'feature.candidate_match_coach',
      'Match Coach on every job',
      'On every job: each requirement checked against your profile, what holds your match down, the steps that would raise it with the score each reaches, whether to apply, and a ready application note.',
      1
    ),
    (
      'feature.candidate_priority_alerts',
      'Instant alerts for strong matches',
      'Jobs that fit you 70% or more reach you right away, in the app, by push, email and WhatsApp, instead of in the once-a-day digest. Up to 3 a day; your quiet hours still apply.',
      2
    ),
    (
      'feature.candidate_one_step_jobs',
      'Jobs one step from a good match',
      'Jobs you fit a little that one true change to your profile would make a good match (60% or more), each with that change and the score it would reach.',
      3
    ),
    (
      'feature.candidate_skill_gaps',
      'Skill gaps for your target role',
      'The skills the open jobs for your target role ask for most that you don''t list, how often each is asked, and how many more jobs each would make a good match.',
      4
    ),
    (
      'feature.candidate_smart_ranking',
      'Your priorities in every list',
      'Say what matters most (pay, remote, close to you, a step up, using your skills, the newest jobs, easy apply) and your recommendations and search order follow it. Your match scores stay the same.',
      5
    ),
    (
      'feature.candidate_search_filters',
      'Search by match & jobs you qualify for',
      'Filter your job search by match (60%, 70% or 80% and up), by the jobs you qualify for, and by jobs one step away.',
      6
    ),
    (
      'feature.candidate_applicant_standing',
      'How you compare among applicants',
      'Where your match sits among a job''s applicants: top 10%, top 25%, top half or lower half. Never a count.',
      7
    )
) AS f ("key", "label", "description", "displayOrder")
WHERE p."code" = 'CAND_PREMIUM'
ON CONFLICT ("planId", "key") DO NOTHING;

-- 3a. Descriptions for the plan's features that have none
UPDATE "PlanFeature" f
SET "description" = d."description"
FROM "Plan" p,
(
  VALUES
    ('feature.candidate_ai_resume_premium', '4 premium resume templates (Modern, Executive, Minimal and Tech) beyond the free Classic one, each laid out from your profile.'),
    ('feature.resume_parse', '5 AI resume parses a month to fill your profile from your resume (1 a month on the free plan).'),
    ('feature.candidate_verified_badge', 'The Verified badge on your profile, applications and search results, once your ID is verified (a free, one-time check).'),
    ('feature.candidate_profile_boost', '7 days of Profile Boost, started when you choose: your profile rises in recruiter searches while it runs.'),
    ('feature.whatsapp_priority', 'Priority support over WhatsApp from the Hire Adda team.'),
    ('feature.candidate_top_visibility', 'Top of recruiter searches for your skills, and ahead of equal fits wherever employers see their matches: a job''s matched candidates, their recommendations and applicant lists.'),
    ('feature.recruiter_contact', 'The recruiter''s name, designation, email and phone in your application once you''re shortlisted, where the employer shares them.'),
    ('feature.direct_hr_contact', 'Call HR or WhatsApp HR directly on the walk-in, urgent and entry-level jobs that offer it.')
) AS d ("key", "description")
WHERE f."planId" = p."id"
  AND p."code" = 'CAND_PREMIUM'
  AND f."key" = d."key"
  AND f."description" IS NULL;

-- 3b. Top Visibility names "matched first" (only the seeded label)
UPDATE "PlanFeature" f
SET "label" = 'Top visibility & matched first'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'CAND_PREMIUM'
  AND f."key" = 'feature.candidate_top_visibility'
  AND f."label" = 'Top Visibility';

-- 4. Plan summary. "updatedAt" has no DB default (Prisma sets it), and the
-- super-admin plan editor's stale-save check reads it.
UPDATE "Plan"
SET "shortDescription" = 'Match Coach, Instant Strong-Match Alerts, AI Resume Premium, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'CAND_PREMIUM'
  AND "shortDescription" = 'AI Resume Premium, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR';
