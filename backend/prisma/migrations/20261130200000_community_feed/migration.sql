-- Community feed (30 Nov 2026; docs/community-feed/PLAN.md): the public feed
-- at /community that staff post to from the panel. New tables and types only,
-- none linked to companies, candidates, jobs or accounts; nothing existing
-- changes, so the version running during the deploy isn't affected. Every
-- statement can be run again.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$ BEGIN
  CREATE TYPE "CommunityPostType" AS ENUM ('SOCIAL', 'REQUIREMENT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityPostStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'TRASHED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityScheduleProblem" AS ENUM ('FAILED', 'MISSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityMediaKind" AS ENUM ('IMAGE', 'GIF', 'VIDEO', 'AUDIO', 'FILE', 'PICTURE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityMediaStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityPollResults" AS ENUM ('ALWAYS', 'AFTER_VOTE', 'AFTER_END');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityReactionValue" AS ENUM ('USEFUL', 'NOT_USEFUL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityNotUsefulReason" AS ENUM ('EXPIRED', 'WRONG_DETAILS', 'NO_REPLY', 'LOOKS_FAKE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityPayPeriod" AS ENUM ('YEAR', 'MONTH', 'DAY', 'HOUR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityPublisherKind" AS ENUM ('PERSON', 'COMPANY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityReportReason" AS ENUM ('ASKS_FOR_MONEY', 'LOOKS_FAKE', 'WRONG_DETAILS', 'ALREADY_FILLED', 'OFFENSIVE', 'REMOVE_DETAILS', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityContactKind" AS ENUM ('PHONE', 'EMAIL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityImportStatus" AS ENUM ('ADDING', 'READING', 'REVIEW', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED', 'UNDONE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "CommunityImportItemStatus" AS ENUM ('READY', 'NEEDS_FIX', 'DUPLICATE', 'BLOCKED', 'SKIPPED', 'CREATED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "CommunityPost" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "slug" TEXT,
    "type" "CommunityPostType" NOT NULL,
    "status" "CommunityPostStatus" NOT NULL DEFAULT 'DRAFT',
    "content" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "pending" JSONB,
    "pendingAt" TIMESTAMP(3),
    "pendingById" TEXT,
    "headline" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "publisherName" TEXT,
    "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "places" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hasMedia" BOOLEAN NOT NULL DEFAULT false,
    "hasCall" BOOLEAN NOT NULL DEFAULT false,
    "hasWhatsapp" BOOLEAN NOT NULL DEFAULT false,
    "hasEmail" BOOLEAN NOT NULL DEFAULT false,
    "hasApplyLink" BOOLEAN NOT NULL DEFAULT false,
    "searchText" TEXT NOT NULL DEFAULT '',
    "staffSearchText" TEXT NOT NULL DEFAULT '',
    "source" TEXT,
    "mediaIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "feedAt" TIMESTAMP(3),
    "repostedAt" TIMESTAMP(3),
    "editedAt" TIMESTAMP(3),
    "pinnedAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "archiveDueAt" TIMESTAMP(3),
    "scheduledAt" TIMESTAMP(3),
    "scheduledById" TEXT,
    "scheduleProblem" "CommunityScheduleProblem",
    "scheduleNote" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedFrom" "CommunityPostStatus",
    "trashedAt" TIMESTAMP(3),
    "trashedFrom" "CommunityPostStatus",
    "hiddenByReportsAt" TIMESTAMP(3),
    "contactConsentById" TEXT,
    "contactConsentAt" TIMESTAMP(3),
    "overrideReason" TEXT,
    "overriddenById" TEXT,
    "overriddenAt" TIMESTAMP(3),
    "shareImages" JSONB,
    "importId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "visitorCount" INTEGER NOT NULL DEFAULT 0,
    "usefulCount" INTEGER NOT NULL DEFAULT 0,
    "notUsefulCount" INTEGER NOT NULL DEFAULT 0,
    "shareCount" INTEGER NOT NULL DEFAULT 0,
    "shareOpenCount" INTEGER NOT NULL DEFAULT 0,
    "contactCount" INTEGER NOT NULL DEFAULT 0,
    "callCount" INTEGER NOT NULL DEFAULT 0,
    "whatsappCount" INTEGER NOT NULL DEFAULT 0,
    "emailCount" INTEGER NOT NULL DEFAULT 0,
    "applyCount" INTEGER NOT NULL DEFAULT 0,
    "linkCount" INTEGER NOT NULL DEFAULT 0,
    "pollVoterCount" INTEGER NOT NULL DEFAULT 0,
    "reportCount" INTEGER NOT NULL DEFAULT 0,
    "trendScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityPost_pkey" PRIMARY KEY ("id")
);

-- Post numbers start at 1001 (shown as CF-1001); nothing once there are posts
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "CommunityPost") THEN
    PERFORM setval(pg_get_serial_sequence('"CommunityPost"', 'number'), 1001, false);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "CommunityRequirement" (
    "postId" TEXT NOT NULL,
    "companyName" TEXT,
    "companyHidden" BOOLEAN NOT NULL DEFAULT false,
    "industry" TEXT,
    "agencyName" TEXT,
    "walkIn" BOOLEAN NOT NULL DEFAULT false,
    "walkInFrom" DATE,
    "walkInTo" DATE,
    "applyBy" DATE,

    CONSTRAINT "CommunityRequirement_pkey" PRIMARY KEY ("postId")
);

CREATE TABLE IF NOT EXISTS "CommunityRequirementRole" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "openings" INTEGER,
    "department" TEXT,
    "jobType" "JobType",
    "workMode" "WorkMode",
    "shift" "ShiftType",
    "places" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "experienceMin" DOUBLE PRECISION,
    "experienceMax" DOUBLE PRECISION,
    "freshers" BOOLEAN NOT NULL DEFAULT false,
    "education" "EducationLevel",
    "payMin" INTEGER,
    "payMax" INTEGER,
    "payCurrency" TEXT NOT NULL DEFAULT 'INR',
    "payPeriod" "CommunityPayPeriod",
    "payYearMin" INTEGER,
    "payYearMax" INTEGER,

    CONSTRAINT "CommunityRequirementRole_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPostContact" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT,
    "title" TEXT,
    "phone" TEXT,
    "whatsapp" TEXT,
    "email" TEXT,
    "bestTime" TEXT,

    CONSTRAINT "CommunityPostContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityMedia" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "kind" "CommunityMediaKind" NOT NULL,
    "status" "CommunityMediaStatus" NOT NULL DEFAULT 'READY',
    "fileName" TEXT,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storedBytes" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "pages" INTEGER,
    "files" JSONB NOT NULL,
    "blur" TEXT,
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "detachedAt" TIMESTAMP(3),
    "deleteAfter" TIMESTAMP(3),

    CONSTRAINT "CommunityMedia_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPoll" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "multiple" BOOLEAN NOT NULL DEFAULT false,
    "results" "CommunityPollResults" NOT NULL DEFAULT 'AFTER_VOTE',
    "closesAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "voterCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CommunityPoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "voteCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CommunityPollOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPollVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "options" TEXT[],
    "ipKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityPollVote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityReaction" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "value" "CommunityReactionValue" NOT NULL,
    "reason" "CommunityNotUsefulReason",
    "ipKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityReaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityShare" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "byStaff" BOOLEAN NOT NULL DEFAULT false,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "CommunityShare_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPostDaily" (
    "postId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "visitors" INTEGER NOT NULL DEFAULT 0,
    "useful" INTEGER NOT NULL DEFAULT 0,
    "notUseful" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "shareOpens" INTEGER NOT NULL DEFAULT 0,
    "contacts" INTEGER NOT NULL DEFAULT 0,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "whatsapps" INTEGER NOT NULL DEFAULT 0,
    "emails" INTEGER NOT NULL DEFAULT 0,
    "applies" INTEGER NOT NULL DEFAULT 0,
    "links" INTEGER NOT NULL DEFAULT 0,
    "votes" INTEGER NOT NULL DEFAULT 0,
    "reports" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CommunityPostDaily_pkey" PRIMARY KEY ("postId","day")
);

CREATE TABLE IF NOT EXISTS "CommunityReport" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "postNumber" INTEGER NOT NULL,
    "postHeadline" TEXT NOT NULL,
    "reason" "CommunityReportReason" NOT NULL,
    "details" TEXT,
    "email" TEXT,
    "visitorKey" TEXT NOT NULL,
    "ipKey" TEXT,
    "status" "CommunityReportStatus" NOT NULL DEFAULT 'OPEN',
    "outcome" TEXT,
    "note" TEXT,
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPostVersion" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "action" TEXT NOT NULL,
    "changed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mediaIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityPostVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityPublisher" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "line" TEXT,
    "kind" "CommunityPublisherKind" NOT NULL DEFAULT 'PERSON',
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityPublisher_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityBlockedContact" (
    "id" TEXT NOT NULL,
    "kind" "CommunityContactKind" NOT NULL,
    "hash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "reportId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityBlockedContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityImport" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "CommunityImportStatus" NOT NULL DEFAULT 'ADDING',
    "options" JSONB,
    "result" JSONB,
    "error" TEXT,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "clearedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityImport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityImportSource" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB,
    "setup" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityImportSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityImportItem" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "rawText" TEXT,
    "content" JSONB NOT NULL,
    "issues" JSONB NOT NULL,
    "status" "CommunityImportItemStatus" NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT true,
    "duplicateOf" JSONB,
    "mediaIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "postId" TEXT,
    "error" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommunityImportItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CommunityFeedback" (
    "id" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "filtered" BOOLEAN NOT NULL DEFAULT false,
    "device" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityFeedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPost_number_key" ON "CommunityPost"("number");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPost_slug_key" ON "CommunityPost"("slug");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_feedAt_id_idx" ON "CommunityPost"("status", "feedAt" DESC, "id");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_updatedAt_idx" ON "CommunityPost"("status", "updatedAt" DESC);

CREATE INDEX IF NOT EXISTS "CommunityPost_status_scheduledAt_idx" ON "CommunityPost"("status", "scheduledAt");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_endsAt_idx" ON "CommunityPost"("status", "endsAt");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_archiveDueAt_idx" ON "CommunityPost"("status", "archiveDueAt");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_trashedAt_idx" ON "CommunityPost"("status", "trashedAt");

CREATE INDEX IF NOT EXISTS "CommunityPost_status_trendScore_idx" ON "CommunityPost"("status", "trendScore" DESC);

CREATE INDEX IF NOT EXISTS "CommunityPost_pinnedAt_idx" ON "CommunityPost"("pinnedAt");

CREATE INDEX IF NOT EXISTS "CommunityPost_createdById_idx" ON "CommunityPost"("createdById");

CREATE INDEX IF NOT EXISTS "CommunityPost_importId_idx" ON "CommunityPost"("importId");

CREATE INDEX IF NOT EXISTS "CommunityPost_labels_idx" ON "CommunityPost" USING GIN ("labels");

CREATE INDEX IF NOT EXISTS "CommunityPost_hashtags_idx" ON "CommunityPost" USING GIN ("hashtags");

CREATE INDEX IF NOT EXISTS "CommunityPost_places_idx" ON "CommunityPost" USING GIN ("places");

CREATE INDEX IF NOT EXISTS "CommunityPost_mediaIds_idx" ON "CommunityPost" USING GIN ("mediaIds");

CREATE INDEX IF NOT EXISTS "community_post_search_trgm" ON "CommunityPost" USING GIN ("searchText" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "community_post_staff_search_trgm" ON "CommunityPost" USING GIN ("staffSearchText" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "CommunityRequirement_industry_idx" ON "CommunityRequirement"("industry");

CREATE INDEX IF NOT EXISTS "CommunityRequirement_walkIn_walkInTo_idx" ON "CommunityRequirement"("walkIn", "walkInTo");

CREATE INDEX IF NOT EXISTS "CommunityRequirementRole_titleKey_idx" ON "CommunityRequirementRole"("titleKey");

CREATE INDEX IF NOT EXISTS "CommunityRequirementRole_jobType_idx" ON "CommunityRequirementRole"("jobType");

CREATE INDEX IF NOT EXISTS "CommunityRequirementRole_workMode_idx" ON "CommunityRequirementRole"("workMode");

CREATE INDEX IF NOT EXISTS "CommunityRequirementRole_payYearMax_idx" ON "CommunityRequirementRole"("payYearMax");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityRequirementRole_postId_position_key" ON "CommunityRequirementRole"("postId", "position");

CREATE INDEX IF NOT EXISTS "CommunityPostContact_phone_idx" ON "CommunityPostContact"("phone");

CREATE INDEX IF NOT EXISTS "CommunityPostContact_whatsapp_idx" ON "CommunityPostContact"("whatsapp");

CREATE INDEX IF NOT EXISTS "CommunityPostContact_email_idx" ON "CommunityPostContact"("email");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPostContact_postId_position_key" ON "CommunityPostContact"("postId", "position");

CREATE INDEX IF NOT EXISTS "CommunityMedia_postId_idx" ON "CommunityMedia"("postId");

CREATE INDEX IF NOT EXISTS "CommunityMedia_createdAt_idx" ON "CommunityMedia"("createdAt");

CREATE INDEX IF NOT EXISTS "CommunityMedia_detachedAt_idx" ON "CommunityMedia"("detachedAt");

CREATE INDEX IF NOT EXISTS "CommunityMedia_deleteAfter_idx" ON "CommunityMedia"("deleteAfter");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPoll_postId_key" ON "CommunityPoll"("postId");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPollOption_pollId_key_key" ON "CommunityPollOption"("pollId", "key");

CREATE INDEX IF NOT EXISTS "CommunityPollVote_ipKey_idx" ON "CommunityPollVote"("ipKey");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPollVote_pollId_visitorKey_key" ON "CommunityPollVote"("pollId", "visitorKey");

CREATE INDEX IF NOT EXISTS "CommunityReaction_postId_value_reason_idx" ON "CommunityReaction"("postId", "value", "reason");

CREATE INDEX IF NOT EXISTS "CommunityReaction_ipKey_idx" ON "CommunityReaction"("ipKey");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityReaction_postId_visitorKey_key" ON "CommunityReaction"("postId", "visitorKey");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityShare_code_key" ON "CommunityShare"("code");

CREATE INDEX IF NOT EXISTS "CommunityShare_postId_channel_idx" ON "CommunityShare"("postId", "channel");

CREATE INDEX IF NOT EXISTS "CommunityPostDaily_day_idx" ON "CommunityPostDaily"("day");

CREATE INDEX IF NOT EXISTS "CommunityReport_status_createdAt_idx" ON "CommunityReport"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "CommunityReport_postId_status_idx" ON "CommunityReport"("postId", "status");

CREATE INDEX IF NOT EXISTS "CommunityPostVersion_mediaIds_idx" ON "CommunityPostVersion" USING GIN ("mediaIds");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPostVersion_postId_number_key" ON "CommunityPostVersion"("postId", "number");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityPublisher_nameKey_key" ON "CommunityPublisher"("nameKey");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityBlockedContact_hash_key" ON "CommunityBlockedContact"("hash");

CREATE INDEX IF NOT EXISTS "CommunityImport_status_createdAt_idx" ON "CommunityImport"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "CommunityImport_createdById_createdAt_idx" ON "CommunityImport"("createdById", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityImportSource_importId_position_key" ON "CommunityImportSource"("importId", "position");

CREATE INDEX IF NOT EXISTS "CommunityImportItem_importId_status_idx" ON "CommunityImportItem"("importId", "status");

CREATE INDEX IF NOT EXISTS "CommunityImportItem_postId_idx" ON "CommunityImportItem"("postId");

CREATE INDEX IF NOT EXISTS "CommunityImportItem_mediaIds_idx" ON "CommunityImportItem" USING GIN ("mediaIds");

CREATE UNIQUE INDEX IF NOT EXISTS "CommunityImportItem_importId_position_key" ON "CommunityImportItem"("importId", "position");

CREATE INDEX IF NOT EXISTS "CommunityFeedback_createdAt_idx" ON "CommunityFeedback"("createdAt");

DO $$ BEGIN
  ALTER TABLE "CommunityRequirement" ADD CONSTRAINT "CommunityRequirement_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityRequirementRole" ADD CONSTRAINT "CommunityRequirementRole_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPostContact" ADD CONSTRAINT "CommunityPostContact_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityMedia" ADD CONSTRAINT "CommunityMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPoll" ADD CONSTRAINT "CommunityPoll_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPollOption" ADD CONSTRAINT "CommunityPollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CommunityPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPollVote" ADD CONSTRAINT "CommunityPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CommunityPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityReaction" ADD CONSTRAINT "CommunityReaction_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityShare" ADD CONSTRAINT "CommunityShare_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPostDaily" ADD CONSTRAINT "CommunityPostDaily_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityReport" ADD CONSTRAINT "CommunityReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityPostVersion" ADD CONSTRAINT "CommunityPostVersion_postId_fkey" FOREIGN KEY ("postId") REFERENCES "CommunityPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityImportSource" ADD CONSTRAINT "CommunityImportSource_importId_fkey" FOREIGN KEY ("importId") REFERENCES "CommunityImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "CommunityImportItem" ADD CONSTRAINT "CommunityImportItem_importId_fkey" FOREIGN KEY ("importId") REFERENCES "CommunityImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
