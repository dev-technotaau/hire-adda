-- Where the external jobs engine got an unclaimed company's logo, and how it
-- made its cover (ingest/companies/branding.ts). Nullable: nothing to backfill.
ALTER TABLE "CompanyProfile" ADD COLUMN "externalBranding" JSONB;
