-- AI agent traffic (11 Dec 2026): what AI agents ask of the website's agent
-- features (search, pages as Markdown, MCP, discovery files), for the
-- super-admin AI agents dashboard. Additive, and safe to run twice.

-- CreateTable
CREATE TABLE IF NOT EXISTS "AgentEvent" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "door" VARCHAR(32),
    "method" VARCHAR(48),
    "outcome" VARCHAR(32) NOT NULL,
    "reason" VARCHAR(48),
    "status" SMALLINT,
    "agent" VARCHAR(48) NOT NULL,
    "agentKind" VARCHAR(24) NOT NULL,
    "userAgent" VARCHAR(300),
    "path" VARCHAR(300),
    "question" VARCHAR(300),
    "format" VARCHAR(12),
    "types" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "limit" SMALLINT,
    "results" SMALLINT,
    "resultKinds" JSONB,
    "tool" VARCHAR(64),
    "client" VARCHAR(80),
    "clientVersion" VARCHAR(40),
    "protocol" VARCHAR(24),
    "rpcCode" INTEGER,
    "htmlBytes" INTEGER,
    "markdownBytes" INTEGER,
    "tokens" INTEGER,
    "cache" VARCHAR(16),
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEvent_at_idx" ON "AgentEvent"("at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEvent_channel_at_idx" ON "AgentEvent"("channel", "at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentEvent_agent_at_idx" ON "AgentEvent"("agent", "at");
