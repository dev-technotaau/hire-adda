-- WhatsApp groups (Meta's Groups API) and their messages

-- CreateTable
CREATE TABLE "WaGroup" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "metaGroupId" TEXT,
    "requestId" TEXT,
    "subject" TEXT NOT NULL,
    "description" TEXT,
    "joinApprovalMode" TEXT NOT NULL DEFAULT 'auto_approve',
    "inviteLink" TEXT,
    "participants" JSONB NOT NULL DEFAULT '[]',
    "participantCount" INTEGER NOT NULL DEFAULT 0,
    "pendingJoinRequests" INTEGER NOT NULL DEFAULT 0,
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'creating',
    "error" TEXT,
    "createdBy" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "refreshedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaGroupMessage" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "wamid" TEXT,
    "type" TEXT NOT NULL,
    "text" TEXT,
    "mediaId" TEXT,
    "mime" TEXT,
    "fileName" TEXT,
    "fromPhone" TEXT,
    "fromUserId" TEXT,
    "fromName" TEXT,
    "fromUsername" TEXT,
    "replyToWamid" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "sentBy" TEXT,
    "pinnedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaGroupMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaGroup_metaGroupId_key" ON "WaGroup"("metaGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "WaGroup_requestId_key" ON "WaGroup"("requestId");

-- CreateIndex
CREATE INDEX "WaGroup_status_lastMessageAt_idx" ON "WaGroup"("status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "WaGroup_channelId_idx" ON "WaGroup"("channelId");

-- CreateIndex
CREATE UNIQUE INDEX "WaGroupMessage_wamid_key" ON "WaGroupMessage"("wamid");

-- CreateIndex
CREATE INDEX "WaGroupMessage_groupId_createdAt_idx" ON "WaGroupMessage"("groupId", "createdAt");

-- AddForeignKey
ALTER TABLE "WaGroup" ADD CONSTRAINT "WaGroup_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "WaChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaGroupMessage" ADD CONSTRAINT "WaGroupMessage_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "WaGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
