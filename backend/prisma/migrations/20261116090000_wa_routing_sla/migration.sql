-- Routing and SLAs for WhatsApp chats: the agents who answer them (online or
-- away, a cap on open chats, languages and labels they handle, managers), rules
-- for who gets which chat, SLA targets with warnings and breaches, an alert for
-- low satisfaction ratings, and each chat's language, routing and SLA state.
-- Additive only.

-- CreateEnum
CREATE TYPE "WaAgentStatus" AS ENUM ('ONLINE', 'AWAY', 'OFFLINE');

-- AlterTable
ALTER TABLE "WaConversation" ADD COLUMN "language" TEXT,
ADD COLUMN "assignedAt" TIMESTAMP(3),
ADD COLUMN "autoAssigned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "slaWarnedAt" TIMESTAMP(3),
ADD COLUMN "slaBreachedAt" TIMESTAMP(3),
ADD COLUMN "slaElapsedSeconds" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN "autoAssignEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autoAssignTrigger" TEXT NOT NULL DEFAULT 'needs_human',
ADD COLUMN "autoAssignOnlineOnly" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "slaFirstResponseMinutes" INTEGER,
ADD COLUMN "slaNextResponseMinutes" INTEGER,
ADD COLUMN "slaWarnPercent" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN "slaBusinessHoursOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "slaReassignOnBreach" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "csatAlertMax" INTEGER;

-- CreateTable
CREATE TABLE "WaAgent" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "WaAgentStatus" NOT NULL DEFAULT 'OFFLINE',
    "statusAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "maxOpenChats" INTEGER NOT NULL DEFAULT 0,
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isManager" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastAssignedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaAssignmentRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "matchLabels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "matchLanguages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "matchChannelIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "strategy" TEXT NOT NULL DEFAULT 'round_robin',
    "agentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaAssignmentRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaAgent_key_key" ON "WaAgent"("key");

-- CreateIndex
CREATE INDEX "WaAgent_isActive_status_idx" ON "WaAgent"("isActive", "status");

-- CreateIndex
CREATE INDEX "WaAssignmentRule_isActive_priority_idx" ON "WaAssignmentRule"("isActive", "priority");
