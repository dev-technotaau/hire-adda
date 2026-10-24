-- External jobs (third-party ingestion): the data model of external-jobs-free-routes-scope.md
-- (§3.2, all phases) and the master external-jobs-integration-scope.md §7.2.
-- Additive only, so CD's migrate job can run it before the new image rolls out:
-- new enums, tables and nullable or defaulted columns; JobStatus gains PAUSED;
-- CompanyProfile.userId becomes nullable (unclaimed companies have no owner).
-- Seeds the routes R1-R6 with their sources (all DRAFT), the job-board
-- deny-list and a starting set of mapping rules.

-- CreateEnum
CREATE TYPE "JobOrigin" AS ENUM ('NATIVE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "JobSeoMode" AS ENUM ('INDEX_MARKUP', 'INDEX_NO_MARKUP', 'CANONICAL_SOURCE', 'NOINDEX');

-- CreateEnum
CREATE TYPE "JobSourceKind" AS ENUM ('WORKABLE_FEED', 'LEVER', 'ASHBY', 'ASHBY_PARTNER_FEED', 'SMARTRECRUITERS', 'GREENHOUSE', 'WORKDAY_SITEMAP', 'ICIMS_FEED', 'PERSONIO', 'BREEZY', 'BAMBOOHR', 'TEAMTAILOR', 'RECRUITEE', 'JAZZHR', 'ORACLE_RECRUITING', 'XML_FEED', 'JSONLD', 'JSON_API', 'RSS_ATOM', 'FILE_IMPORT', 'PUSH_API', 'ADZUNA', 'JOOBLE', 'EDITORIAL');

-- CreateEnum
CREATE TYPE "JobSourceMedium" AS ENUM ('JSON_API', 'XML_FEED', 'RSS_ATOM', 'SITEMAP_JSONLD', 'PUSH_API', 'FILE_IMPORT', 'MANUAL');

-- CreateEnum
CREATE TYPE "JobSourceCategory" AS ENUM ('ATS_PUBLIC', 'ATS_PARTNER', 'EMPLOYER_FEED', 'STAFFING_FEED', 'CAREERS_SITE', 'AGGREGATOR', 'GOVERNMENT');

-- CreateEnum
CREATE TYPE "JobSourceStatus" AS ENUM ('DRAFT', 'TESTING', 'ACTIVE', 'PAUSED', 'HIDDEN', 'PURGING', 'REMOVED');

-- CreateEnum
CREATE TYPE "JobSourceLegalBasis" AS ENUM ('PUBLISHER_AGREEMENT', 'PARTNER_PROGRAMME', 'EMPLOYER_CONSENT', 'PUBLIC_CAREERS_API', 'OFFICIAL_NOTICE');

-- CreateEnum
CREATE TYPE "JobPublishMode" AS ENUM ('AUTO_PUBLISH', 'REVIEW_FIRST', 'MANUAL');

-- CreateEnum
CREATE TYPE "JobRouteStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "JobBoardStatus" AS ENUM ('CANDIDATE', 'NOTICE_PERIOD', 'ACTIVE', 'PAUSED', 'OPTED_OUT', 'REJECTED', 'DEAD');

-- CreateEnum
CREATE TYPE "ExternalJobState" AS ENUM ('STAGED', 'QUARANTINED', 'HELD', 'REJECTED', 'ACTIVE', 'HIDDEN_TEMP', 'DUPLICATE', 'SUPPRESSED', 'CLOSED', 'PURGED');

-- CreateEnum
CREATE TYPE "IngestOperation" AS ENUM ('DISCOVER', 'FETCH_NEW', 'REFRESH', 'CHECK_EXPIRY', 'REMOVE');

-- CreateEnum
CREATE TYPE "IngestOperationMode" AS ENUM ('AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "IngestScheduleType" AS ENUM ('INTERVAL', 'CRON');

-- CreateEnum
CREATE TYPE "IngestMissedRunPolicy" AS ENUM ('COLLAPSE', 'SKIP');

-- CreateEnum
CREATE TYPE "IngestRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'PARTIAL', 'SUSPECT', 'FAILED', 'CANCELLED', 'ABORTED');

-- CreateEnum
CREATE TYPE "IngestTrigger" AS ENUM ('SCHEDULE', 'MANUAL', 'ONE_TIME', 'RERUN', 'RESUME', 'EVENT', 'PUSH', 'DRY_RUN', 'BACKFILL');

-- CreateEnum
CREATE TYPE "JobScheduledRunStatus" AS ENUM ('PENDING', 'DISPATCHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExternalJobChangeType" AS ENUM ('NEW', 'UPDATED', 'REMOVED', 'REAPPEARED', 'EDITED');

-- CreateEnum
CREATE TYPE "ExternalJobAction" AS ENUM ('NONE', 'PUBLISHED', 'APPLIED', 'PENDING', 'STAGED', 'HELD', 'REJECTED', 'QUARANTINED', 'DUPLICATE', 'SUPPRESSED', 'CLOSED', 'REOPENED', 'REVERTED', 'PURGED');

-- CreateEnum
CREATE TYPE "LivenessStatus" AS ENUM ('UNKNOWN', 'LIVE', 'GONE', 'ERROR');

-- CreateEnum
CREATE TYPE "CompanyOrigin" AS ENUM ('NATIVE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "CompanyClaimStatus" AS ENUM ('OWNED', 'UNCLAIMED', 'CLAIM_PENDING');

-- CreateEnum
CREATE TYPE "IngestBlocklistType" AS ENUM ('COMPANY_NAME', 'COMPANY_DOMAIN', 'APPLY_HOST', 'KEYWORD', 'EXTERNAL_ID', 'BOARD', 'EMPLOYER_OPT_OUT');

-- CreateEnum
CREATE TYPE "ExternalApplyStatus" AS ENUM ('CLICKED', 'APPLIED', 'NOT_APPLIED');

-- CreateEnum
CREATE TYPE "JobReportReason" AS ENUM ('CLOSED', 'BROKEN_LINK', 'SCAM', 'FEE_REQUESTED', 'DUPLICATE', 'WRONG_DETAILS', 'RIGHTS_HOLDER', 'OTHER');

-- CreateEnum
CREATE TYPE "JobReportStatus" AS ENUM ('OPEN', 'ACTIONED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DuplicateMatchType" AS ENUM ('ATS_IDENTITY', 'APPLY_URL', 'FINGERPRINT', 'SIMHASH', 'NATIVE', 'MANUAL');

-- CreateEnum
CREATE TYPE "DuplicateClusterStatus" AS ENUM ('AUTO_RESOLVED', 'NEEDS_REVIEW', 'REVIEWED', 'DISSOLVED');

-- CreateEnum
CREATE TYPE "EmployerNoticeStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'BOUNCED', 'FAILED', 'OPTED_OUT', 'CONSENTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "EmployerNoticeEventType" AS ENUM ('CREATED', 'SENT', 'DELIVERED', 'BOUNCED', 'FAILED', 'RESENT', 'CONTACT_CHANGED', 'OPT_OUT', 'CONSENT', 'MANUAL_OPT_OUT', 'MANUAL_OPT_IN', 'PERIOD_EXTENDED', 'PERIOD_SHORTENED', 'WENT_LIVE', 'NOTE');

-- CreateEnum
CREATE TYPE "OptOutRequestStatus" AS ENUM ('PENDING_CONFIRMATION', 'OPEN', 'ACTIONED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "IngestChangeStatus" AS ENUM ('APPLIED', 'REVERTED', 'LOCKED');

-- CreateEnum
CREATE TYPE "IngestBulkJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CompanyMatchStatus" AS ENUM ('OPEN', 'MERGED', 'DISMISSED');

-- AlterEnum
ALTER TYPE "JobStatus" ADD VALUE 'PAUSED';

-- AlterTable
ALTER TABLE "CompanyProfile" ADD COLUMN     "claimStatus" "CompanyClaimStatus" NOT NULL DEFAULT 'OWNED',
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "origin" "CompanyOrigin" NOT NULL DEFAULT 'NATIVE',
ADD COLUMN     "primaryDomain" TEXT,
ADD COLUMN     "seoIndexable" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN     "experienceKnown" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "jobTypeKnown" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "origin" "JobOrigin" NOT NULL DEFAULT 'NATIVE',
ADD COLUMN     "seoMode" "JobSeoMode" NOT NULL DEFAULT 'INDEX_MARKUP',
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourcePostedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "JobRoute" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "legalBasis" "JobSourceLegalBasis" NOT NULL,
    "category" "JobSourceCategory",
    "publishMode" "JobPublishMode" NOT NULL DEFAULT 'REVIEW_FIRST',
    "status" "JobRouteStatus" NOT NULL DEFAULT 'ACTIVE',
    "defaults" JSONB NOT NULL DEFAULT '{}',
    "seeded" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "pausedBy" TEXT,
    "pauseReason" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobSource" (
    "id" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "kind" "JobSourceKind" NOT NULL,
    "medium" "JobSourceMedium" NOT NULL,
    "category" "JobSourceCategory" NOT NULL,
    "status" "JobSourceStatus" NOT NULL DEFAULT 'DRAFT',
    "publishMode" "JobPublishMode",
    "legalBasis" "JobSourceLegalBasis" NOT NULL,
    "licenceRef" TEXT,
    "licenceNotes" TEXT,
    "licenceStartsAt" TIMESTAMP(3),
    "licenceEndsAt" TIMESTAMP(3),
    "config" JSONB NOT NULL DEFAULT '{}',
    "credentialsEnc" TEXT,
    "credentialsUpdatedAt" TIMESTAMP(3),
    "policy" JSONB NOT NULL DEFAULT '{}',
    "pushKeyHash" TEXT,
    "pushKeyPrefix" TEXT,
    "pushKeyCreatedAt" TIMESTAMP(3),
    "pushIpAllowList" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pushRateLimitPerMin" INTEGER,
    "lastRunAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastError" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "circuitOpenUntil" TIMESTAMP(3),
    "blockedSince" TIMESTAMP(3),
    "activeJobCount" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "pausedBy" TEXT,
    "pauseReason" TEXT,
    "pausedUntil" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "dryRunPassedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobSourceBoard" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "boardKey" TEXT NOT NULL,
    "companyId" TEXT,
    "displayName" TEXT,
    "status" "JobBoardStatus" NOT NULL DEFAULT 'CANDIDATE',
    "legalBasis" "JobSourceLegalBasis",
    "discoveredVia" TEXT,
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "careersUrl" TEXT,
    "primaryDomain" TEXT,
    "postsForOthers" BOOLEAN NOT NULL DEFAULT false,
    "reviewNote" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedBy" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "noticeContact" TEXT,
    "noticeSentAt" TIMESTAMP(3),
    "noticePeriodEndsAt" TIMESTAMP(3),
    "consentAt" TIMESTAMP(3),
    "consentBy" TEXT,
    "connectedBy" TEXT,
    "credentialsEnc" TEXT,
    "optedOutAt" TIMESTAMP(3),
    "optOutReason" TEXT,
    "cadenceMinutes" INTEGER,
    "nextRunAt" TIMESTAMP(3),
    "pausedUntil" TIMESTAMP(3),
    "etag" TEXT,
    "lastModified" TEXT,
    "lastFetchAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastJobCount" INTEGER,
    "lastIndiaCount" INTEGER,
    "lastFreshIndiaCount" INTEGER,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "circuitOpenUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobSourceBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobSourceOperation" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "operation" "IngestOperation" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "mode" "IngestOperationMode" NOT NULL DEFAULT 'AUTO',
    "scheduleType" "IngestScheduleType" NOT NULL DEFAULT 'INTERVAL',
    "intervalMinutes" INTEGER,
    "cronExpression" TEXT,
    "windowStart" TEXT,
    "windowEnd" TEXT,
    "pausedUntil" TIMESTAMP(3),
    "ratePerMinute" INTEGER,
    "boardConcurrency" INTEGER,
    "maxItemsPerRun" INTEGER,
    "maxItemsPerDay" INTEGER,
    "missedRunPolicy" "IngestMissedRunPolicy" NOT NULL DEFAULT 'COLLAPSE',
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastRunId" TEXT,
    "lastStatus" "IngestRunStatus",
    "itemsToday" INTEGER NOT NULL DEFAULT 0,
    "itemsDay" DATE,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobSourceOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobScheduledRun" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "boardId" TEXT,
    "operation" "IngestOperation" NOT NULL,
    "runAt" TIMESTAMP(3) NOT NULL,
    "trigger" "IngestTrigger" NOT NULL DEFAULT 'ONE_TIME',
    "rerunOfId" TEXT,
    "status" "JobScheduledRunStatus" NOT NULL DEFAULT 'PENDING',
    "runId" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobScheduledRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalJobLink" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "boardId" TEXT,
    "externalId" TEXT NOT NULL,
    "jobPostId" TEXT,
    "companyId" TEXT,
    "state" "ExternalJobState" NOT NULL DEFAULT 'STAGED',
    "changeType" "ExternalJobChangeType" NOT NULL DEFAULT 'NEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "locationText" TEXT,
    "city" TEXT,
    "region" TEXT,
    "functionalArea" TEXT,
    "isRemote" BOOLEAN NOT NULL DEFAULT false,
    "sourceUrl" TEXT NOT NULL,
    "applyUrl" TEXT NOT NULL,
    "applyHost" TEXT NOT NULL,
    "canonicalApplyUrl" TEXT,
    "atsIdentity" TEXT,
    "contentHash" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "simhash" BIGINT,
    "simhashBands" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "clusterId" TEXT,
    "duplicateOfId" TEXT,
    "qualityScore" INTEGER NOT NULL DEFAULT 0,
    "scamScore" INTEGER NOT NULL DEFAULT 0,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "decisions" JSONB,
    "rejectCode" TEXT,
    "rawPayload" JSONB,
    "normalised" JSONB,
    "pendingPatch" JSONB,
    "pendingRunId" TEXT,
    "overrides" JSONB,
    "lockedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rawDroppedAt" TIMESTAMP(3),
    "sourcePostedAt" TIMESTAMP(3),
    "sourceExpiresAt" TIMESTAMP(3),
    "ttlExpiresAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenRunId" TEXT,
    "lastChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "missingRuns" INTEGER NOT NULL DEFAULT 0,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "lastReopenedAt" TIMESTAMP(3),
    "livenessStatus" "LivenessStatus" NOT NULL DEFAULT 'UNKNOWN',
    "lastLivenessAt" TIMESTAMP(3),
    "livenessGoneAt" TIMESTAMP(3),
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "pinWeight" DOUBLE PRECISION,
    "pinExpiresAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "publishedBy" TEXT,
    "heldBy" TEXT,
    "heldAt" TIMESTAMP(3),
    "rejectedBy" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "hiddenReason" TEXT,
    "hiddenBy" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalJobLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalJobLinkVersion" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "runId" TEXT,
    "changeType" "ExternalJobChangeType" NOT NULL,
    "diff" JSONB,
    "contentHash" TEXT,
    "action" "ExternalJobAction" NOT NULL DEFAULT 'NONE',
    "actorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalJobLinkVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobFieldPolicy" (
    "id" TEXT NOT NULL,
    "routeId" TEXT,
    "sourceId" TEXT,
    "fields" JSONB NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobFieldPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobDuplicateCluster" (
    "id" TEXT NOT NULL,
    "canonicalLinkId" TEXT,
    "canonicalJobPostId" TEXT,
    "matchType" "DuplicateMatchType" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "status" "DuplicateClusterStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "memberCount" INTEGER NOT NULL DEFAULT 0,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobDuplicateCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobDuplicateDecision" (
    "id" TEXT NOT NULL,
    "keyA" TEXT NOT NULL,
    "keyB" TEXT NOT NULL,
    "decidedBy" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobDuplicateDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployerNotice" (
    "id" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "companyId" TEXT,
    "recipient" TEXT NOT NULL,
    "recipientSource" TEXT NOT NULL,
    "templateId" TEXT,
    "templateVersion" INTEGER,
    "status" "EmployerNoticeStatus" NOT NULL DEFAULT 'PENDING',
    "noticePeriodEndsAt" TIMESTAMP(3),
    "sendLogId" TEXT,
    "messageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    "optedOutAt" TIMESTAMP(3),
    "consentedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployerNoticeEvent" (
    "id" TEXT NOT NULL,
    "noticeId" TEXT,
    "boardId" TEXT NOT NULL,
    "type" "EmployerNoticeEventType" NOT NULL,
    "channel" TEXT NOT NULL,
    "actorId" TEXT,
    "reason" TEXT,
    "evidence" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployerNoticeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployerOptOutRequest" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OPT_OUT',
    "requesterName" TEXT,
    "requesterEmail" TEXT NOT NULL,
    "companyName" TEXT,
    "domain" TEXT,
    "boardId" TEXT,
    "companyId" TEXT,
    "message" TEXT,
    "status" "OptOutRequestStatus" NOT NULL DEFAULT 'OPEN',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "resolution" TEXT,
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployerOptOutRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestChangeEvent" (
    "id" TEXT NOT NULL,
    "jobPostId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "runId" TEXT,
    "kinds" TEXT[],
    "changes" JSONB NOT NULL,
    "notable" BOOLEAN NOT NULL DEFAULT false,
    "status" "IngestChangeStatus" NOT NULL DEFAULT 'APPLIED',
    "actedBy" TEXT,
    "actedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "digestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestChangeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobIngestRun" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "boardId" TEXT,
    "operation" "IngestOperation" NOT NULL DEFAULT 'FETCH_NEW',
    "trigger" "IngestTrigger" NOT NULL,
    "status" "IngestRunStatus" NOT NULL DEFAULT 'QUEUED',
    "complete" BOOLEAN NOT NULL DEFAULT false,
    "dryRun" BOOLEAN NOT NULL DEFAULT false,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "scheduledRunId" TEXT,
    "rerunOfId" TEXT,
    "itemLimit" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "parsed" INTEGER NOT NULL DEFAULT 0,
    "inScope" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "published" INTEGER NOT NULL DEFAULT 0,
    "held" INTEGER NOT NULL DEFAULT 0,
    "closed" INTEGER NOT NULL DEFAULT 0,
    "reopened" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "quarantined" INTEGER NOT NULL DEFAULT 0,
    "staged" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "boardsDiscovered" INTEGER NOT NULL DEFAULT 0,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "httpSummary" JSONB,
    "rejectCounts" JSONB,
    "preview" JSONB,
    "suspectReason" TEXT,
    "suspectDecision" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "triggeredBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobIngestRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobIngestIssue" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "externalId" TEXT,
    "stage" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "excerpt" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobIngestIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobMappingRule" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "field" TEXT NOT NULL,
    "matchType" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "target" JSONB NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "seeded" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobMappingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestBlocklist" (
    "id" TEXT NOT NULL,
    "type" "IngestBlocklistType" NOT NULL,
    "value" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '*',
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IngestBlocklist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyAlias" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL DEFAULT 100,
    "mappedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobOutboundClick" (
    "id" TEXT NOT NULL,
    "jobPostId" TEXT NOT NULL,
    "sourceId" TEXT,
    "userId" TEXT,
    "anonId" TEXT,
    "surface" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "destinationHost" TEXT,
    "ipHash" TEXT,
    "uaClass" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobOutboundClick_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobPostId" TEXT NOT NULL,
    "status" "ExternalApplyStatus" NOT NULL DEFAULT 'CLICKED',
    "firstClickAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "markedAt" TIMESTAMP(3),

    CONSTRAINT "ExternalApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobReport" (
    "id" TEXT NOT NULL,
    "jobPostId" TEXT NOT NULL,
    "userId" TEXT,
    "reporterEmail" TEXT,
    "verifiedReporter" BOOLEAN NOT NULL DEFAULT false,
    "ipHash" TEXT,
    "reason" "JobReportReason" NOT NULL,
    "note" TEXT,
    "status" "JobReportStatus" NOT NULL DEFAULT 'OPEN',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "resolution" TEXT,
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobSourceDailyStat" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "activeJobs" INTEGER NOT NULL DEFAULT 0,
    "newJobs" INTEGER NOT NULL DEFAULT 0,
    "updatedJobs" INTEGER NOT NULL DEFAULT 0,
    "closedJobs" INTEGER NOT NULL DEFAULT 0,
    "purgedJobs" INTEGER NOT NULL DEFAULT 0,
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "published" INTEGER NOT NULL DEFAULT 0,
    "held" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "quarantined" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "failedRuns" INTEGER NOT NULL DEFAULT 0,
    "suspectRuns" INTEGER NOT NULL DEFAULT 0,
    "detailViews" INTEGER NOT NULL DEFAULT 0,
    "outboundClicks" INTEGER NOT NULL DEFAULT 0,
    "uniqueClickers" INTEGER NOT NULL DEFAULT 0,
    "saves" INTEGER NOT NULL DEFAULT 0,
    "reports" INTEGER NOT NULL DEFAULT 0,
    "deadLinkSamples" INTEGER NOT NULL DEFAULT 0,
    "deadLinkHits" INTEGER NOT NULL DEFAULT 0,
    "listLagP50Sec" INTEGER,
    "listLagP95Sec" INTEGER,
    "removeLagP95Sec" INTEGER,
    "estRevenueInr" DECIMAL(12,2),
    "costInr" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobSourceDailyStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyRegistrationMatch" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "unclaimedCompanyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "matchedBy" TEXT NOT NULL,
    "matchedValue" TEXT NOT NULL,
    "status" "CompanyMatchStatus" NOT NULL DEFAULT 'OPEN',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyRegistrationMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestBulkJob" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "selection" JSONB NOT NULL,
    "params" JSONB,
    "status" "IngestBulkJobStatus" NOT NULL DEFAULT 'QUEUED',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "succeeded" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "resultKey" TEXT,
    "error" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "IngestBulkJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestDiscoverySeed" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "domain" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'INDIA',
    "origin" TEXT NOT NULL DEFAULT 'admin',
    "submittedBy" TEXT,
    "lastFingerprintAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "atsRefs" JSONB,
    "jobBoards" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "careersUrl" TEXT,
    "probedKinds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastProbeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IngestDiscoverySeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GovNoticeWatch" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "copyrightTerms" TEXT NOT NULL DEFAULT 'ACKNOWLEDGEMENT',
    "permissionRef" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckedAt" TIMESTAMP(3),
    "lastChangedAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastLinks" JSONB,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GovNoticeWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GovNoticeFlag" (
    "id" TEXT NOT NULL,
    "watchId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "enteredBy" TEXT,
    "enteredAt" TIMESTAMP(3),
    "externalId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovNoticeFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobRoute_key_key" ON "JobRoute"("key");

-- CreateIndex
CREATE INDEX "JobRoute_status_sortOrder_idx" ON "JobRoute"("status", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "JobSource_key_key" ON "JobSource"("key");

-- CreateIndex
CREATE UNIQUE INDEX "JobSource_pushKeyHash_key" ON "JobSource"("pushKeyHash");

-- CreateIndex
CREATE INDEX "JobSource_routeId_status_idx" ON "JobSource"("routeId", "status");

-- CreateIndex
CREATE INDEX "JobSource_status_idx" ON "JobSource"("status");

-- CreateIndex
CREATE INDEX "JobSource_kind_idx" ON "JobSource"("kind");

-- CreateIndex
CREATE INDEX "JobSourceBoard_sourceId_status_nextRunAt_idx" ON "JobSourceBoard"("sourceId", "status", "nextRunAt");

-- CreateIndex
CREATE INDEX "JobSourceBoard_status_noticePeriodEndsAt_idx" ON "JobSourceBoard"("status", "noticePeriodEndsAt");

-- CreateIndex
CREATE INDEX "JobSourceBoard_companyId_idx" ON "JobSourceBoard"("companyId");

-- CreateIndex
CREATE INDEX "JobSourceBoard_primaryDomain_idx" ON "JobSourceBoard"("primaryDomain");

-- CreateIndex
CREATE UNIQUE INDEX "JobSourceBoard_sourceId_boardKey_key" ON "JobSourceBoard"("sourceId", "boardKey");

-- CreateIndex
CREATE INDEX "JobSourceOperation_enabled_mode_nextRunAt_idx" ON "JobSourceOperation"("enabled", "mode", "nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobSourceOperation_sourceId_operation_key" ON "JobSourceOperation"("sourceId", "operation");

-- CreateIndex
CREATE INDEX "JobScheduledRun_status_runAt_idx" ON "JobScheduledRun"("status", "runAt");

-- CreateIndex
CREATE INDEX "JobScheduledRun_sourceId_status_idx" ON "JobScheduledRun"("sourceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalJobLink_jobPostId_key" ON "ExternalJobLink"("jobPostId");

-- CreateIndex
CREATE INDEX "ExternalJobLink_sourceId_state_idx" ON "ExternalJobLink"("sourceId", "state");

-- CreateIndex
CREATE INDEX "ExternalJobLink_boardId_state_idx" ON "ExternalJobLink"("boardId", "state");

-- CreateIndex
CREATE INDEX "ExternalJobLink_state_lastSeenAt_idx" ON "ExternalJobLink"("state", "lastSeenAt");

-- CreateIndex
CREATE INDEX "ExternalJobLink_companyId_idx" ON "ExternalJobLink"("companyId");

-- CreateIndex
CREATE INDEX "ExternalJobLink_fingerprint_idx" ON "ExternalJobLink"("fingerprint");

-- CreateIndex
CREATE INDEX "ExternalJobLink_atsIdentity_idx" ON "ExternalJobLink"("atsIdentity");

-- CreateIndex
CREATE INDEX "ExternalJobLink_canonicalApplyUrl_idx" ON "ExternalJobLink"("canonicalApplyUrl");

-- CreateIndex
CREATE INDEX "ExternalJobLink_simhashBands_idx" ON "ExternalJobLink" USING GIN ("simhashBands");

-- CreateIndex
CREATE INDEX "ExternalJobLink_clusterId_idx" ON "ExternalJobLink"("clusterId");

-- CreateIndex
CREATE INDEX "ExternalJobLink_state_sourceExpiresAt_idx" ON "ExternalJobLink"("state", "sourceExpiresAt");

-- CreateIndex
CREATE INDEX "ExternalJobLink_state_ttlExpiresAt_idx" ON "ExternalJobLink"("state", "ttlExpiresAt");

-- CreateIndex
CREATE INDEX "ExternalJobLink_applyHost_idx" ON "ExternalJobLink"("applyHost");

-- CreateIndex
CREATE INDEX "ExternalJobLink_pendingRunId_idx" ON "ExternalJobLink"("pendingRunId");

-- CreateIndex
CREATE INDEX "ExternalJobLink_city_idx" ON "ExternalJobLink"("city");

-- CreateIndex
CREATE INDEX "ExternalJobLink_createdAt_idx" ON "ExternalJobLink"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalJobLink_sourceId_externalId_key" ON "ExternalJobLink"("sourceId", "externalId");

-- CreateIndex
CREATE INDEX "ExternalJobLinkVersion_runId_idx" ON "ExternalJobLinkVersion"("runId");

-- CreateIndex
CREATE INDEX "ExternalJobLinkVersion_createdAt_idx" ON "ExternalJobLinkVersion"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalJobLinkVersion_linkId_version_key" ON "ExternalJobLinkVersion"("linkId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "JobFieldPolicy_routeId_key" ON "JobFieldPolicy"("routeId");

-- CreateIndex
CREATE UNIQUE INDEX "JobFieldPolicy_sourceId_key" ON "JobFieldPolicy"("sourceId");

-- CreateIndex
CREATE INDEX "JobDuplicateCluster_status_updatedAt_idx" ON "JobDuplicateCluster"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "JobDuplicateCluster_canonicalJobPostId_idx" ON "JobDuplicateCluster"("canonicalJobPostId");

-- CreateIndex
CREATE INDEX "JobDuplicateCluster_canonicalLinkId_idx" ON "JobDuplicateCluster"("canonicalLinkId");

-- CreateIndex
CREATE INDEX "JobDuplicateDecision_keyB_idx" ON "JobDuplicateDecision"("keyB");

-- CreateIndex
CREATE UNIQUE INDEX "JobDuplicateDecision_keyA_keyB_key" ON "JobDuplicateDecision"("keyA", "keyB");

-- CreateIndex
CREATE INDEX "EmployerNotice_boardId_createdAt_idx" ON "EmployerNotice"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "EmployerNotice_status_createdAt_idx" ON "EmployerNotice"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EmployerNotice_messageId_idx" ON "EmployerNotice"("messageId");

-- CreateIndex
CREATE INDEX "EmployerNoticeEvent_boardId_createdAt_idx" ON "EmployerNoticeEvent"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "EmployerNoticeEvent_noticeId_idx" ON "EmployerNoticeEvent"("noticeId");

-- CreateIndex
CREATE INDEX "EmployerOptOutRequest_status_dueAt_idx" ON "EmployerOptOutRequest"("status", "dueAt");

-- CreateIndex
CREATE INDEX "EmployerOptOutRequest_domain_idx" ON "EmployerOptOutRequest"("domain");

-- CreateIndex
CREATE INDEX "IngestChangeEvent_createdAt_idx" ON "IngestChangeEvent"("createdAt");

-- CreateIndex
CREATE INDEX "IngestChangeEvent_sourceId_createdAt_idx" ON "IngestChangeEvent"("sourceId", "createdAt");

-- CreateIndex
CREATE INDEX "IngestChangeEvent_jobPostId_createdAt_idx" ON "IngestChangeEvent"("jobPostId", "createdAt");

-- CreateIndex
CREATE INDEX "IngestChangeEvent_notable_notifiedAt_idx" ON "IngestChangeEvent"("notable", "notifiedAt");

-- CreateIndex
CREATE INDEX "IngestChangeEvent_digestedAt_idx" ON "IngestChangeEvent"("digestedAt");

-- CreateIndex
CREATE INDEX "JobIngestRun_sourceId_startedAt_idx" ON "JobIngestRun"("sourceId", "startedAt");

-- CreateIndex
CREATE INDEX "JobIngestRun_status_startedAt_idx" ON "JobIngestRun"("status", "startedAt");

-- CreateIndex
CREATE INDEX "JobIngestRun_boardId_startedAt_idx" ON "JobIngestRun"("boardId", "startedAt");

-- CreateIndex
CREATE INDEX "JobIngestRun_startedAt_idx" ON "JobIngestRun"("startedAt");

-- CreateIndex
CREATE INDEX "JobIngestIssue_runId_idx" ON "JobIngestIssue"("runId");

-- CreateIndex
CREATE INDEX "JobIngestIssue_sourceId_createdAt_idx" ON "JobIngestIssue"("sourceId", "createdAt");

-- CreateIndex
CREATE INDEX "JobIngestIssue_code_createdAt_idx" ON "JobIngestIssue"("code", "createdAt");

-- CreateIndex
CREATE INDEX "JobMappingRule_field_enabled_priority_idx" ON "JobMappingRule"("field", "enabled", "priority");

-- CreateIndex
CREATE INDEX "JobMappingRule_sourceId_idx" ON "JobMappingRule"("sourceId");

-- CreateIndex
CREATE INDEX "IngestBlocklist_type_scope_idx" ON "IngestBlocklist"("type", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "IngestBlocklist_type_value_scope_key" ON "IngestBlocklist"("type", "value", "scope");

-- CreateIndex
CREATE INDEX "CompanyAlias_companyId_idx" ON "CompanyAlias"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyAlias_kind_value_key" ON "CompanyAlias"("kind", "value");

-- CreateIndex
CREATE INDEX "JobOutboundClick_jobPostId_createdAt_idx" ON "JobOutboundClick"("jobPostId", "createdAt");

-- CreateIndex
CREATE INDEX "JobOutboundClick_sourceId_createdAt_idx" ON "JobOutboundClick"("sourceId", "createdAt");

-- CreateIndex
CREATE INDEX "JobOutboundClick_userId_createdAt_idx" ON "JobOutboundClick"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "JobOutboundClick_createdAt_idx" ON "JobOutboundClick"("createdAt");

-- CreateIndex
CREATE INDEX "ExternalApplication_userId_status_idx" ON "ExternalApplication"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalApplication_userId_jobPostId_key" ON "ExternalApplication"("userId", "jobPostId");

-- CreateIndex
CREATE INDEX "JobReport_status_dueAt_idx" ON "JobReport"("status", "dueAt");

-- CreateIndex
CREATE INDEX "JobReport_jobPostId_status_idx" ON "JobReport"("jobPostId", "status");

-- CreateIndex
CREATE INDEX "JobReport_userId_createdAt_idx" ON "JobReport"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "JobReport_ipHash_createdAt_idx" ON "JobReport"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "JobSourceDailyStat_day_idx" ON "JobSourceDailyStat"("day");

-- CreateIndex
CREATE UNIQUE INDEX "JobSourceDailyStat_sourceId_day_key" ON "JobSourceDailyStat"("sourceId", "day");

-- CreateIndex
CREATE INDEX "CompanyRegistrationMatch_status_createdAt_idx" ON "CompanyRegistrationMatch"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyRegistrationMatch_userId_unclaimedCompanyId_key" ON "CompanyRegistrationMatch"("userId", "unclaimedCompanyId");

-- CreateIndex
CREATE INDEX "IngestBulkJob_createdBy_createdAt_idx" ON "IngestBulkJob"("createdBy", "createdAt");

-- CreateIndex
CREATE INDEX "IngestBulkJob_status_idx" ON "IngestBulkJob"("status");

-- CreateIndex
CREATE UNIQUE INDEX "IngestDiscoverySeed_domain_key" ON "IngestDiscoverySeed"("domain");

-- CreateIndex
CREATE INDEX "IngestDiscoverySeed_lastFingerprintAt_idx" ON "IngestDiscoverySeed"("lastFingerprintAt");

-- CreateIndex
CREATE INDEX "IngestDiscoverySeed_origin_idx" ON "IngestDiscoverySeed"("origin");

-- CreateIndex
CREATE INDEX "GovNoticeWatch_enabled_lastCheckedAt_idx" ON "GovNoticeWatch"("enabled", "lastCheckedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GovNoticeWatch_sourceId_url_key" ON "GovNoticeWatch"("sourceId", "url");

-- CreateIndex
CREATE INDEX "GovNoticeFlag_status_dueAt_idx" ON "GovNoticeFlag"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "GovNoticeFlag_watchId_url_key" ON "GovNoticeFlag"("watchId", "url");

-- CreateIndex
CREATE INDEX "CompanyProfile_origin_claimStatus_idx" ON "CompanyProfile"("origin", "claimStatus");

-- CreateIndex
CREATE INDEX "CompanyProfile_primaryDomain_idx" ON "CompanyProfile"("primaryDomain");

-- CreateIndex
CREATE INDEX "CompanyProfile_mergedIntoId_idx" ON "CompanyProfile"("mergedIntoId");

-- CreateIndex
CREATE INDEX "JobPost_origin_status_idx" ON "JobPost"("origin", "status");

-- CreateIndex
CREATE INDEX "JobPost_sourceId_status_idx" ON "JobPost"("sourceId", "status");

-- CreateIndex
CREATE INDEX "JobPost_status_sourcePostedAt_idx" ON "JobPost"("status", "sourcePostedAt");

-- AddForeignKey
ALTER TABLE "CompanyProfile" ADD CONSTRAINT "CompanyProfile_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPost" ADD CONSTRAINT "JobPost_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobSource" ADD CONSTRAINT "JobSource_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "JobRoute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobSourceBoard" ADD CONSTRAINT "JobSourceBoard_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobSourceBoard" ADD CONSTRAINT "JobSourceBoard_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobSourceOperation" ADD CONSTRAINT "JobSourceOperation_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobScheduledRun" ADD CONSTRAINT "JobScheduledRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLink" ADD CONSTRAINT "ExternalJobLink_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLink" ADD CONSTRAINT "ExternalJobLink_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "JobSourceBoard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLink" ADD CONSTRAINT "ExternalJobLink_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLink" ADD CONSTRAINT "ExternalJobLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLink" ADD CONSTRAINT "ExternalJobLink_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "JobDuplicateCluster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalJobLinkVersion" ADD CONSTRAINT "ExternalJobLinkVersion_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ExternalJobLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFieldPolicy" ADD CONSTRAINT "JobFieldPolicy_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "JobRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFieldPolicy" ADD CONSTRAINT "JobFieldPolicy_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployerNotice" ADD CONSTRAINT "EmployerNotice_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "JobSourceBoard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployerNotice" ADD CONSTRAINT "EmployerNotice_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployerNotice" ADD CONSTRAINT "EmployerNotice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployerNoticeEvent" ADD CONSTRAINT "EmployerNoticeEvent_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "EmployerNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployerNoticeEvent" ADD CONSTRAINT "EmployerNoticeEvent_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "JobSourceBoard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestChangeEvent" ADD CONSTRAINT "IngestChangeEvent_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestChangeEvent" ADD CONSTRAINT "IngestChangeEvent_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ExternalJobLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobIngestRun" ADD CONSTRAINT "JobIngestRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobIngestRun" ADD CONSTRAINT "JobIngestRun_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "JobSourceBoard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobIngestIssue" ADD CONSTRAINT "JobIngestIssue_runId_fkey" FOREIGN KEY ("runId") REFERENCES "JobIngestRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobMappingRule" ADD CONSTRAINT "JobMappingRule_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyAlias" ADD CONSTRAINT "CompanyAlias_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOutboundClick" ADD CONSTRAINT "JobOutboundClick_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalApplication" ADD CONSTRAINT "ExternalApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalApplication" ADD CONSTRAINT "ExternalApplication_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobReport" ADD CONSTRAINT "JobReport_jobPostId_fkey" FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobReport" ADD CONSTRAINT "JobReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobSourceDailyStat" ADD CONSTRAINT "JobSourceDailyStat_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyRegistrationMatch" ADD CONSTRAINT "CompanyRegistrationMatch_unclaimedCompanyId_fkey" FOREIGN KEY ("unclaimedCompanyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GovNoticeWatch" ADD CONSTRAINT "GovNoticeWatch_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GovNoticeFlag" ADD CONSTRAINT "GovNoticeFlag_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "GovNoticeWatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Search sync: a company's claim status is on its jobs' documents ──────
-- Same function as 20261012180000_search_sync_queue, with "claimStatus" added
-- to the columns whose change re-notes the company's open jobs
-- (JOB_COMPANY_SELECT in backend/src/services/search.service.ts).
CREATE OR REPLACE FUNCTION search_sync_company() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Its jobs are deleted with it (cascade) and note themselves.
    PERFORM search_sync_note('employer', ARRAY[OLD."id"]);
    RETURN NULL;
  END IF;
  PERFORM search_sync_note('employer', ARRAY[NEW."id"]);
  IF TG_OP = 'UPDATE' AND
     (OLD."companyName", OLD."logo", OLD."industry", OLD."companyType", OLD."companySize",
      OLD."isVerified", OLD."claimStatus")
     IS DISTINCT FROM
     (NEW."companyName", NEW."logo", NEW."industry", NEW."companyType", NEW."companySize",
      NEW."isVerified", NEW."claimStatus")
  THEN
    PERFORM search_sync_note('job', ARRAY(
      SELECT j."id" FROM "JobPost" j WHERE j."companyId" = NEW."id" AND j."status" = 'OPEN'
    ));
  END IF;
  RETURN NULL;
END
$$;

-- ─── Seed: routes R1–R6 ───────────────────────────────────────────────────
-- external-jobs-free-routes-scope.md §0.2, §4–§9. R1 and R3 publish
-- automatically once a source's dry run passes; the others, and every route
-- the super-admin adds, start REVIEW_FIRST (D28). Route defaults are merged
-- over the category defaults in backend/src/ingest/policy. R1 and R6 boards
-- go live when approved, with no notice period: employers are listed until
-- they opt out (D29).
INSERT INTO "JobRoute" ("id", "key", "name", "description", "legalBasis", "category", "publishMode", "defaults", "seeded", "sortOrder", "createdBy", "updatedAt") VALUES
  (gen_random_uuid()::text, 'R1', 'Employer ATS boards',
   'Public careers APIs that ATS vendors run for their customers'' own careers pages (Workable, Lever, Ashby). No licence: an approved board is listed at once and its employer is sent a notice to opt out or consent with one click; jobs are indexed when they pass the quality gate, and apply on the employer''s site.',
   'PUBLIC_CAREERS_API', 'ATS_PUBLIC', 'AUTO_PUBLISH',
   '{"expiry":{"maxAgeDays":45,"missingRunsToClose":2},"boards":{"autoApproveDiscovered":false,"noticePeriodDays":0,"minIndiaJobs":1}}',
   true, 1, 'system', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'R2', 'ATS partner programmes and employer consent',
   'Sanctioned access through ATS partner programmes (Ashby partner feeds, Lever and Workable job-board programmes, iCIMS, SmartRecruiters, Greenhouse) and employers who consent to their feeds.',
   'PARTNER_PROGRAMME', 'ATS_PARTNER', 'REVIEW_FIRST', '{}', true, 2, 'system', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'R3', 'Inbound feeds and the push API',
   'Employers, staffing firms and partners send their own jobs: pull feeds (Indeed-style XML, schema.org JSON) and the push API. The sender licenses the jobs through the feed terms.',
   'EMPLOYER_CONSENT', 'EMPLOYER_FEED', 'AUTO_PUBLISH', '{}', true, 3, 'system', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'R4', 'Licensed aggregator and backfill feeds',
   'Publisher agreements (Jobg8, Talent.com, Careerjet, WhatJobs, Adzuna, Jooble) that name each item''s original source and warrant that none comes from a job board. Tracking click URLs are never fetched.',
   'PUBLISHER_AGREEMENT', 'AGGREGATOR', 'REVIEW_FIRST', '{}', true, 4, 'system', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'R5', 'Government recruitment notices',
   'Facts only (post, vacancies, eligibility, fee, dates, official link) from allow-listed official sites, entered by editors. Expire at 23:59 IST on the official last date.',
   'OFFICIAL_NOTICE', 'GOVERNMENT', 'REVIEW_FIRST', '{}', true, 5, 'system', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'R6', 'Careers sites beyond the core',
   'Personio, Breezy, BambooHR and Teamtailor feeds under the R1 conditions; the JSON-LD careers-site reader (allow-listed domains, consent first, no HTML scraping); Oracle Recruiting, Recruitee and JazzHR by consent.',
   'PUBLIC_CAREERS_API', 'CAREERS_SITE', 'REVIEW_FIRST',
   '{"expiry":{"maxAgeDays":45,"missingRunsToClose":2},"boards":{"autoApproveDiscovered":false,"noticePeriodDays":0,"minIndiaJobs":1}}',
   true, 6, 'system', CURRENT_TIMESTAMP);

-- ─── Seed: sources ────────────────────────────────────────────────────────
-- Every seeded source starts as a DRAFT: it runs only after its connection
-- test and a dry run pass and the super-admin activates it. Per-sender
-- sources (R3 feeds and push partners, per-employer SuccessFactors and Zoho
-- feeds) are added in the console.
INSERT INTO "JobSource" ("id", "routeId", "key", "displayName", "kind", "medium", "category", "legalBasis", "licenceRef", "licenceNotes", "config", "createdBy", "updatedAt")
SELECT gen_random_uuid()::text, r."id", s.key, s.name, s.kind::"JobSourceKind", s.medium::"JobSourceMedium",
       s.category::"JobSourceCategory", s.basis::"JobSourceLegalBasis", s.ref, s.notes, s.config::jsonb, 'system', CURRENT_TIMESTAMP
FROM (VALUES
  ('R1', 'workable', 'Workable', 'WORKABLE_FEED', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   'https://help.workable.com/hc/en-us/articles/4420464031767',
   'Public careers API for the employer''s own careers page; no licence. Each account''s widget JSON is read hourly; the global XML once a day off-peak, to discover India accounts only. Apply URLs are never altered.',
   '{"discoveryFeedUrl":"https://www.workable.com/boards/workable.xml"}'),
  ('R1', 'lever', 'Lever', 'LEVER', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   'https://github.com/lever/postings-api',
   'Public postings API for the employer''s own careers page; no licence. Lever''s job-board partner list is the licensed upgrade (R2: per-board consent).',
   '{}'),
  ('R1', 'ashby', 'Ashby', 'ASHBY', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   'https://developers.ashbyhq.com/docs/public-job-posting-api',
   'Public job posting API for the employer''s own careers page; no licence. Dedicated partner job feeds are the licensed upgrade (R2).',
   '{}'),
  ('R1', 'greenhouse', 'Greenhouse', 'GREENHOUSE', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   'https://docs.greenhouse.io/job-board.html',
   'Phase 2. Greenhouse is asked first: activate only after its answer, or under its integration-partner programme (then PARTNER_PROGRAMME).',
   '{}'),
  ('R1', 'workday', 'Workday careers sites', 'WORKDAY_SITEMAP', 'SITEMAP_JSONLD', 'CAREERS_SITE', 'EMPLOYER_CONSENT',
   'https://www.workday.com/en-us/legal/site-terms.html',
   'Phase 3, D7. A tenant is added only with the employer''s consent and counsel''s clearance. Reads the robots-allowed sitemap and each job page''s JobPosting JSON-LD; never the CXS API. The sitemap lists only the newest 100 jobs.',
   '{}'),
  ('R2', 'ashby-partner', 'Ashby partner feed', 'ASHBY_PARTNER_FEED', 'JSON_API', 'ATS_PARTNER', 'PARTNER_PROGRAMME',
   'https://developers.ashbyhq.com/docs/dedicated-partner-job-feeds',
   'Hourly feed of jobs from Ashby customers who opt in to Hire Adda. Needs Ashby''s partner approval.',
   '{}'),
  ('R2', 'smartrecruiters', 'SmartRecruiters', 'SMARTRECRUITERS', 'JSON_API', 'ATS_PARTNER', 'PARTNER_PROGRAMME',
   'https://developers.smartrecruiters.com/docs/posting-api',
   'robots.txt on api.smartrecruiters.com admits only LinkedInBot, so this runs only under SmartRecruiters'' partner programme or for an employer who consents (21 Oct 2026 census).',
   '{}'),
  ('R2', 'icims', 'iCIMS job board feed', 'ICIMS_FEED', 'XML_FEED', 'ATS_PARTNER', 'PARTNER_PROGRAMME',
   'https://developer-community.icims.com/platform/services/standard-xml-feed-job-boards',
   'Phase 3. Standard XML Feed for Job Boards with OAuth2; customers opt out per board.',
   '{}'),
  ('R4', 'jobg8', 'Jobg8', 'XML_FEED', 'XML_FEED', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://www.jobg8.com/ReceivingJobs.aspx',
   'Phase 2. Switched on only under a signed publisher agreement that names each item''s original source and warrants that none comes from a job board.',
   '{}'),
  ('R4', 'talent-com', 'Talent.com', 'XML_FEED', 'XML_FEED', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://employers.talent.com/publishers',
   'Phase 2. Publisher XML feed under a signed agreement (original source per item; no-competitor warranty). CPC: clicks are logged per partner.',
   '{}'),
  ('R4', 'careerjet', 'Careerjet', 'XML_FEED', 'XML_FEED', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://www.careerjet.com/partners/publishers',
   'Phase 2. The XML publisher feed only, never the live API, which needs each visitor''s IP (D11).',
   '{}'),
  ('R4', 'whatjobs', 'WhatJobs', 'XML_FEED', 'XML_FEED', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://www.whatjobs.com/affiliates',
   'Phase 2. FeedAPI under a signed agreement (original source per item; no-competitor warranty).',
   '{}'),
  ('R4', 'adzuna', 'Adzuna', 'ADZUNA', 'JSON_API', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://developer.adzuna.com/docs/terms_of_service',
   'Phase 2, if licensed. Snippets only; a "Jobs by Adzuna" label of at least 116x23 px on every advert; predicted salaries are never used.',
   '{}'),
  ('R4', 'jooble', 'Jooble', 'JOOBLE', 'JSON_API', 'AGGREGATOR', 'PUBLISHER_AGREEMENT',
   'https://jooble.org/api/about',
   'Phase 2, with Jooble''s written permission. Snippets only.',
   '{}'),
  ('R5', 'government-notices', 'Government notices', 'EDITORIAL', 'MANUAL', 'GOVERNMENT', 'OFFICIAL_NOTICE',
   'https://employmentnews.gov.in/NewEmp/AllJobs.aspx?k=All',
   'Phase 3. Facts only, entered by editors from allow-listed official sites; no notice text or PDF is reproduced. No JobPosting markup when an application fee is charged.',
   '{"officialDomains":["upsc.gov.in","ssc.gov.in","ssc.nic.in","ibps.in","rbi.org.in","sbi.co.in","nta.ac.in","employmentnews.gov.in","ncs.gov.in","indianrailways.gov.in","joinindianarmy.nic.in","joinindiannavy.gov.in","drdo.gov.in","isro.gov.in"]}'),
  ('R6', 'personio', 'Personio', 'PERSONIO', 'XML_FEED', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   NULL, 'Phase 2 (D20), under the R1 conditions: {company}.jobs.personio.de/xml.', '{}'),
  ('R6', 'breezy', 'Breezy HR', 'BREEZY', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   NULL, 'Phase 2 (D20), under the R1 conditions: {company}.breezy.hr/json.', '{}'),
  ('R6', 'bamboohr', 'BambooHR', 'BAMBOOHR', 'JSON_API', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   NULL, 'Phase 2 (D20), under the R1 conditions: {company}.bamboohr.com/careers/list. Re-check the endpoint: the platform answered 503 during the census.', '{}'),
  ('R6', 'teamtailor', 'Teamtailor', 'TEAMTAILOR', 'RSS_ATOM', 'ATS_PUBLIC', 'PUBLIC_CAREERS_API',
   NULL, 'Phase 2 (D20), under the R1 conditions: {company}.teamtailor.com/jobs.rss.', '{}'),
  ('R6', 'careers-jsonld', 'Careers sites (JSON-LD)', 'JSONLD', 'SITEMAP_JSONLD', 'CAREERS_SITE', 'EMPLOYER_CONSENT',
   NULL, 'Phase 3 (D21). Allow-listed domains only, consent first; reads the sitemap and JobPosting JSON-LD, never HTML.', '{}'),
  ('R6', 'oracle-recruiting', 'Oracle Recruiting Cloud', 'ORACLE_RECRUITING', 'JSON_API', 'CAREERS_SITE', 'EMPLOYER_CONSENT',
   NULL, 'D22: consent only. An Oracle-hosted employer is listed only after it authorises Hire Adda.', '{}'),
  ('R6', 'recruitee', 'Recruitee', 'RECRUITEE', 'JSON_API', 'CAREERS_SITE', 'EMPLOYER_CONSENT',
   'https://docs.recruitee.com/reference/authentication-1', 'D23: through "Connect your ATS" with the employer''s own token.', '{}'),
  ('R6', 'jazzhr', 'JazzHR', 'JAZZHR', 'JSON_API', 'CAREERS_SITE', 'EMPLOYER_CONSENT',
   NULL, 'D23: through "Connect your ATS" with the employer''s own key.', '{}')
) AS s(route, key, name, kind, medium, category, basis, ref, notes, config)
JOIN "JobRoute" r ON r."key" = s.route;

-- ─── Seed: job-board deny-list (rule L2) ──────────────────────────────────
-- Their hosts are refused as apply destinations, and as the declared original
-- source of aggregator items. "indeed.*" matches every TLD.
INSERT INTO "IngestBlocklist" ("id", "type", "value", "scope", "reason", "createdBy")
SELECT gen_random_uuid()::text, 'APPLY_HOST', host, '*', 'Job board (rule L2): its listings are never republished', 'system'
FROM unnest(ARRAY[
  'naukri.com', 'linkedin.com', 'indeed.*', 'apna.co', 'foundit.in', 'monsterindia.com', 'shine.com',
  'timesjobs.com', 'glassdoor.*', 'internshala.com', 'workindia.in', 'hirist.tech', 'hirist.com',
  'iimjobs.com', 'jobhai.com', 'quikr.com', 'instahyre.com', 'cutshort.io', 'freshersworld.com',
  'olx.in', 'jobsora.com', 'simplyhired.*', 'ziprecruiter.*', 'monster.*'
]) AS host;

-- ─── Seed: mapping rules ──────────────────────────────────────────────────
-- A global starting set: functional areas from source categories and
-- departments, job types, work modes, seniority values and city aliases.
-- Lower priority runs first; the first matching rule per field wins.
INSERT INTO "JobMappingRule" ("id", "field", "matchType", "pattern", "target", "priority", "description", "seeded", "createdBy", "updatedAt")
SELECT gen_random_uuid()::text, m.field, m.match_type, m.pattern, m.target::jsonb, m.priority, m.description, true, 'system', CURRENT_TIMESTAMP
FROM (VALUES
  ('functionalArea', 'REGEX', '\b(hardware|embedded|vlsi|semiconductor|firmware|asic|fpga|pcb)\b', '{"functionalArea":"IT_HARDWARE"}', 10, 'Hardware and embedded'),
  ('functionalArea', 'REGEX', '\b(mechanical|civil|electrical|chemical|instrumentation|automotive|aerospace) engineer\b', '{"functionalArea":"ENGINEERING"}', 15, 'Core engineering disciplines'),
  ('functionalArea', 'REGEX', '\b(software|developer|devops|sre|site reliability|data science|data scientist|data engineer|data engineering|data analyst|data analytics|analytics|machine learning|ml|ai|backend|back-end|frontend|front-end|full ?stack|mobile|android|ios|qa|quality assurance|test automation|security|infrastructure|cloud|it|information technology|technology|engineering|product management|product manager|ux|ui)\b', '{"functionalArea":"IT_SOFTWARE"}', 20, 'Software, data and product'),
  ('functionalArea', 'REGEX', '\b(sales|business development|account executive|account manager|inside sales|pre-?sales|partnerships)\b', '{"functionalArea":"SALES"}', 30, 'Sales'),
  ('functionalArea', 'REGEX', '\b(marketing|growth|brand|seo|content|communications|social media|demand generation)\b', '{"functionalArea":"MARKETING"}', 31, 'Marketing'),
  ('functionalArea', 'REGEX', '\b(hr|human resources|people|talent acquisition|recruiting|recruitment|recruiter)\b', '{"functionalArea":"HR"}', 32, 'People and HR'),
  ('functionalArea', 'REGEX', '\b(finance|accounting|accounts|tax|audit|treasury|fp&a|payroll|controller)\b', '{"functionalArea":"FINANCE"}', 33, 'Finance and accounts'),
  ('functionalArea', 'REGEX', '\b(customer support|customer success|customer service|customer experience|bpo|call centre|call center|voice process|non-voice)\b', '{"functionalArea":"ITES_BPO"}', 34, 'Customer support and BPO'),
  ('functionalArea', 'REGEX', '\b(manufacturing|production|plant|assembly|machine operator|maintenance technician)\b', '{"functionalArea":"PRODUCTION"}', 35, 'Manufacturing and production'),
  ('functionalArea', 'REGEX', '\b(pharma|pharmaceutical|clinical|regulatory affairs|drug safety|pharmacovigilance)\b', '{"functionalArea":"PHARMA"}', 36, 'Pharma and clinical'),
  ('functionalArea', 'REGEX', '\b(bank|banking|lending|credit|loan|underwriting|collections)\b', '{"functionalArea":"BANKING"}', 37, 'Banking and lending'),
  ('functionalArea', 'REGEX', '\b(legal|compliance|counsel|lawyer|paralegal|company secretary)\b', '{"functionalArea":"LEGAL"}', 38, 'Legal and compliance'),
  ('functionalArea', 'REGEX', '\b(media|editorial|journalism|journalist|video|film|broadcast|creative)\b', '{"functionalArea":"MEDIA"}', 39, 'Media and creative'),
  ('functionalArea', 'REGEX', '\b(hospitality|hotel|restaurant|chef|food and beverage|f&b|travel)\b', '{"functionalArea":"HOSPITALITY"}', 40, 'Hospitality and travel'),
  ('functionalArea', 'REGEX', '\b(retail|store manager|merchandising|merchandiser|e-?commerce operations)\b', '{"functionalArea":"RETAIL"}', 41, 'Retail'),
  ('functionalArea', 'REGEX', '\b(logistics|supply chain|warehouse|procurement|purchasing|fleet|delivery|last mile)\b', '{"functionalArea":"LOGISTICS"}', 42, 'Logistics and supply chain'),
  ('functionalArea', 'REGEX', '\b(education|teacher|teaching|tutor|faculty|curriculum|academic)\b', '{"functionalArea":"EDUCATION"}', 43, 'Education'),
  ('functionalArea', 'REGEX', '\b(healthcare|medical|nurse|nursing|doctor|physician|hospital|clinic)\b', '{"functionalArea":"HEALTHCARE"}', 44, 'Healthcare'),
  ('functionalArea', 'REGEX', '\b(real estate|property|facilities)\b', '{"functionalArea":"REAL_ESTATE"}', 45, 'Real estate and facilities'),
  ('jobType', 'REGEX', '^(full[ -]?time|fulltime|permanent|fte|regular|full time employee)$', '{"jobType":"FULL_TIME"}', 10, 'Full-time'),
  ('jobType', 'REGEX', '^(part[ -]?time|parttime)$', '{"jobType":"PART_TIME"}', 11, 'Part-time'),
  ('jobType', 'REGEX', '^(contract|contractor|contractual|temporary|temp|fixed[ -]term|contract to hire|c2h|seasonal)$', '{"jobType":"CONTRACT"}', 12, 'Contract and temporary'),
  ('jobType', 'REGEX', '^(intern|internship|trainee|apprentice|apprenticeship|working student)$', '{"jobType":"INTERNSHIP"}', 13, 'Internship'),
  ('jobType', 'REGEX', '^(freelance|freelancer|gig|consultant)$', '{"jobType":"FREELANCE"}', 14, 'Freelance'),
  ('workMode', 'REGEX', '\b(remote|work from home|wfh|anywhere|distributed)\b', '{"workMode":"REMOTE"}', 10, 'Remote'),
  ('workMode', 'REGEX', '\b(hybrid|flexible)\b', '{"workMode":"HYBRID"}', 11, 'Hybrid'),
  ('workMode', 'REGEX', '\b(on-?site|in-?office|office based|work from office|wfo)\b', '{"workMode":"ON_SITE"}', 12, 'On-site'),
  ('experienceLevel', 'REGEX', '^(internship|intern|fresher|freshers|new grad|graduate|campus|student)$', '{"experienceLevel":"FRESHER"}', 10, 'Freshers and interns'),
  ('experienceLevel', 'REGEX', '^(entry[ -]level|entry|junior|associate)$', '{"experienceLevel":"ENTRY"}', 11, 'Entry level'),
  ('experienceLevel', 'REGEX', '^(mid[ -]level|mid|intermediate|experienced)$', '{"experienceLevel":"MID"}', 12, 'Mid level'),
  ('experienceLevel', 'REGEX', '^(mid-senior level|senior|senior level|sr)$', '{"experienceLevel":"SENIOR"}', 13, 'Senior'),
  ('experienceLevel', 'REGEX', '^(lead|principal|staff|manager)$', '{"experienceLevel":"LEAD"}', 14, 'Lead and manager'),
  ('experienceLevel', 'REGEX', '^(director|executive|vp|vice president|head|c-level|cxo)$', '{"experienceLevel":"EXECUTIVE"}', 15, 'Director and above'),
  ('location', 'EXACT', 'blr', '{"city":"Bengaluru","state":"Karnataka"}', 10, 'Bengaluru'),
  ('location', 'EXACT', 'blore', '{"city":"Bengaluru","state":"Karnataka"}', 10, 'Bengaluru'),
  ('location', 'EXACT', 'bangalore urban', '{"city":"Bengaluru","state":"Karnataka"}', 10, 'Bengaluru'),
  ('location', 'EXACT', 'bengaluru urban', '{"city":"Bengaluru","state":"Karnataka"}', 10, 'Bengaluru'),
  ('location', 'EXACT', 'hyd', '{"city":"Hyderabad","state":"Telangana"}', 10, 'Hyderabad'),
  ('location', 'EXACT', 'secunderabad', '{"city":"Hyderabad","state":"Telangana"}', 10, 'Hyderabad'),
  ('location', 'EXACT', 'gurgaon', '{"city":"Gurugram","state":"Haryana"}', 10, 'Gurugram'),
  ('location', 'EXACT', 'bombay', '{"city":"Mumbai","state":"Maharashtra"}', 10, 'Mumbai'),
  ('location', 'EXACT', 'madras', '{"city":"Chennai","state":"Tamil Nadu"}', 10, 'Chennai'),
  ('location', 'EXACT', 'calcutta', '{"city":"Kolkata","state":"West Bengal"}', 10, 'Kolkata'),
  ('location', 'EXACT', 'trivandrum', '{"city":"Thiruvananthapuram","state":"Kerala"}', 10, 'Thiruvananthapuram'),
  ('location', 'EXACT', 'cochin', '{"city":"Kochi","state":"Kerala"}', 10, 'Kochi'),
  ('location', 'EXACT', 'vizag', '{"city":"Visakhapatnam","state":"Andhra Pradesh"}', 10, 'Visakhapatnam'),
  ('location', 'EXACT', 'baroda', '{"city":"Vadodara","state":"Gujarat"}', 10, 'Vadodara'),
  ('location', 'EXACT', 'mysore', '{"city":"Mysuru","state":"Karnataka"}', 10, 'Mysuru'),
  ('location', 'EXACT', 'mangalore', '{"city":"Mangaluru","state":"Karnataka"}', 10, 'Mangaluru'),
  ('location', 'EXACT', 'pondicherry', '{"city":"Puducherry","state":"Puducherry"}', 10, 'Puducherry'),
  ('location', 'EXACT', 'new delhi', '{"city":"Delhi","state":"Delhi"}', 10, 'Delhi'),
  ('location', 'EXACT', 'ncr', '{"city":"Delhi NCR","state":"Delhi"}', 10, 'Delhi NCR'),
  ('location', 'EXACT', 'delhi ncr', '{"city":"Delhi NCR","state":"Delhi"}', 10, 'Delhi NCR'),
  ('location', 'EXACT', 'navi-mumbai', '{"city":"Navi Mumbai","state":"Maharashtra"}', 10, 'Navi Mumbai')
) AS m(field, match_type, pattern, target, priority, description);
