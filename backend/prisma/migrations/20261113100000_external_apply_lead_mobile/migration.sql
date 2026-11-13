-- External apply leads keep a mobile number (13 Nov 2026): optional on the
-- guest form; for a candidate, their account's, else their profile's, else
-- their alternate number. Additive: a new nullable column, nothing else.
ALTER TABLE "ExternalApplyLead" ADD COLUMN "mobileNumber" TEXT;
