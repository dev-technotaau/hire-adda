-- Visits someone made, and where they came from (24 Dec 2026)
--
-- 1. "PageView"."acted": the visitor moved the mouse, touched or pressed
--    something on the page. Robots don't, and most visits are robots', so the
--    reports at /super-admin/conversions leave out those nobody touched
--    (src/tracking/real-visits.ts). Empty for the views kept so far.
-- 2. Android's Gmail and Google apps under their sites. They name themselves
--    where a site would be, and Gmail's links counted as Google searches.
-- 3. Hire Adda opened from its icon is a direct visit, not a campaign's.
--
-- 2 and 3 touch some 140 rows, as new visits are now kept. The code live
-- during the rollout doesn't use the column. Running this again changes nothing.

-- 1.
ALTER TABLE "PageView" ADD COLUMN IF NOT EXISTS "acted" BOOLEAN;

-- 2.
UPDATE "PageView" SET "referrer" = 'mail.google.com',
  "channel" = CASE WHEN "channel" = 'Organic search' THEN 'Email' ELSE "channel" END
WHERE "referrer" = 'com.google.android.gm';
UPDATE "PageView" SET "referrer" = 'google.com'
WHERE "referrer" = 'com.google.android.googlequicksearchbox';
UPDATE "TrackingEvent" SET "referrer" = 'mail.google.com'
WHERE "referrer" = 'com.google.android.gm';
UPDATE "TrackingEvent" SET "referrer" = 'google.com'
WHERE "referrer" = 'com.google.android.googlequicksearchbox';

-- 3.
UPDATE "PageView" SET "channel" = 'Direct' WHERE "utmSource" = 'pwa' AND "channel" = 'Campaign';
