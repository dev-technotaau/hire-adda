-- Send-later TEMPLATE messages carry every value a template needs (header,
-- links, coupon, offer expiry, tap target, catalogue, carousel cards), and the
-- carousel card files a row owns. Additive only.
-- AlterTable
ALTER TABLE "WaScheduledMessage" ADD COLUMN     "fileKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "templateParams" JSONB;

