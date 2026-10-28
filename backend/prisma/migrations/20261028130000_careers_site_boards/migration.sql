-- Employers' own careers sites become boards, listed by default (owner
-- decision D31, 28 Oct 2026): discovery finds a site whose job pages carry
-- the schema.org JobPosting markup, a super-admin approves it, the employer
-- gets the notice, and consent (or an opt-out) works as on any board.
-- "Careers sites (JSON-LD)" reads one board per site ("sites" mode) under
-- the public careers API terms; approval stands in for D21's per-site terms
-- review, and robots.txt is still checked on every request.
-- Additive: old pods ignore the new column, and the source stays a draft
-- that nothing runs until the new code is out.

-- Where a careers-site board's job pages are: its sitemaps and job-page pattern
ALTER TABLE "JobSourceBoard" ADD COLUMN "config" JSONB;

-- The seeded source reads boards, unless a super-admin already set it up for one
-- site. Its name is what job pages say a listing came from ("Listed from …").
UPDATE "JobSource"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"mode": "sites"}'::jsonb,
    "displayName" = CASE
      WHEN "displayName" = 'Careers sites (JSON-LD)' THEN 'Company careers sites'
      ELSE "displayName"
    END,
    "licenceNotes" = 'D31: one board per employer careers site, listed by default under the public careers API terms (notice, opt-out, consent). Reads the sitemap and JobPosting JSON-LD, never HTML.',
    "updatedBy" = 'system',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'careers-jsonld'
  AND "kind" = 'JSONLD'
  AND ("config" -> 'allowedDomains' IS NULL OR "config" -> 'allowedDomains' = '[]'::jsonb);

UPDATE "JobSource"
SET "legalBasis" = 'PUBLIC_CAREERS_API'
WHERE "key" = 'careers-jsonld'
  AND "config" ->> 'mode' = 'sites'
  AND "legalBasis" = 'EMPLOYER_CONSENT';
