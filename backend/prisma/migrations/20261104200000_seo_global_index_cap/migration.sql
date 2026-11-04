-- Owner decision, 4 Nov 2026: up to 1,000,000 new indexable job pages a day
-- across all sources. The setting is stored (Settings → SEO, SystemConfig
-- "ingest.global"), so the new code default alone wouldn't reach production.
-- The per-source cap (50,000) and the indexing quality minimum (0) are code
-- defaults (ingest/policy/source-policy.ts) that no route or source overrides.
-- Data only, and only ever raises the value: safe to run again.
UPDATE "SystemConfig"
SET "value" = jsonb_set("value"::jsonb, '{seo,maxNewIndexablePerDayGlobal}', '1000000'::jsonb, true),
    "updatedAt" = NOW()
WHERE "key" = 'ingest.global'
  AND jsonb_typeof("value"::jsonb -> 'seo') = 'object'
  AND COALESCE(("value"::jsonb -> 'seo' ->> 'maxNewIndexablePerDayGlobal')::numeric, 0) < 1000000;
