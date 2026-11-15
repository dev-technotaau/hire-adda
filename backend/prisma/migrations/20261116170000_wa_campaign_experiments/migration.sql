-- Campaign experiments: a held-back control group (lift), and each person at their best hour

-- AlterEnum
ALTER TYPE "WaCampaignRecipientStatus" ADD VALUE 'HELD_OUT';

-- AlterTable
ALTER TABLE "WaCampaign" ADD COLUMN "holdoutPercent" INTEGER,
ADD COLUMN "sendTimeOptimization" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WaCampaignRecipient" ADD COLUMN "sendAt" TIMESTAMP(3);
