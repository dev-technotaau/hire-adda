-- Job shares (10 Nov 2026): each job link someone shared, its ref code in the
-- address, and what followed (opens, sign-ins after one). Written by the share
-- buttons and the shared job pages; read at /super-admin/job-shares and as
-- counts beside views. Additive only: two new enums and two new tables.

-- CreateEnum
CREATE TYPE "JobShareStatus" AS ENUM ('SHARED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "JobShareEventKind" AS ENUM ('OPEN', 'SIGNED_UP', 'SIGNED_IN');

-- CreateTable
CREATE TABLE "JobShare" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sharerId" TEXT,
    "sharerRole" TEXT,
    "sharerAnonId" TEXT,
    "channel" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "status" "JobShareStatus" NOT NULL DEFAULT 'SHARED',
    "parentId" TEXT,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobShareEvent" (
    "id" TEXT NOT NULL,
    "shareId" TEXT NOT NULL,
    "kind" "JobShareEventKind" NOT NULL,
    "userId" TEXT,
    "anonId" TEXT,
    "visitorToken" TEXT,
    "self" BOOLEAN NOT NULL DEFAULT false,
    "device" TEXT,
    "referrerHost" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobShareEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobShare_code_key" ON "JobShare"("code");

-- CreateIndex
CREATE INDEX "JobShare_jobId_createdAt_idx" ON "JobShare"("jobId", "createdAt");

-- CreateIndex
CREATE INDEX "JobShare_sharerId_createdAt_idx" ON "JobShare"("sharerId", "createdAt");

-- CreateIndex
CREATE INDEX "JobShare_createdAt_idx" ON "JobShare"("createdAt");

-- CreateIndex
CREATE INDEX "JobShare_parentId_idx" ON "JobShare"("parentId");

-- CreateIndex
CREATE INDEX "JobShare_sharerAnonId_idx" ON "JobShare"("sharerAnonId");

-- CreateIndex
CREATE INDEX "JobShareEvent_shareId_kind_createdAt_idx" ON "JobShareEvent"("shareId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "JobShareEvent_kind_createdAt_idx" ON "JobShareEvent"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "JobShareEvent_userId_createdAt_idx" ON "JobShareEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "JobShareEvent_anonId_createdAt_idx" ON "JobShareEvent"("anonId", "createdAt");

-- CreateIndex
CREATE INDEX "JobShareEvent_visitorToken_idx" ON "JobShareEvent"("visitorToken");

-- AddForeignKey
ALTER TABLE "JobShare" ADD CONSTRAINT "JobShare_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobShare" ADD CONSTRAINT "JobShare_sharerId_fkey" FOREIGN KEY ("sharerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobShare" ADD CONSTRAINT "JobShare_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "JobShare"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobShareEvent" ADD CONSTRAINT "JobShareEvent_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "JobShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobShareEvent" ADD CONSTRAINT "JobShareEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
