-- The send API: key scopes and limits, and the sends it made

-- AlterTable
ALTER TABLE "WaApiKey" ADD COLUMN "scopes" TEXT[] DEFAULT ARRAY['conversions']::TEXT[],
ADD COLUMN "sendPerMinute" INTEGER;

-- CreateTable
CREATE TABLE "WaApiSend" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "messageId" TEXT,
    "conversationId" TEXT,
    "contactId" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaApiSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaApiSend_keyId_idempotencyKey_key" ON "WaApiSend"("keyId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "WaApiSend_keyId_createdAt_idx" ON "WaApiSend"("keyId", "createdAt");

-- CreateIndex
CREATE INDEX "WaApiSend_createdAt_idx" ON "WaApiSend"("createdAt");

-- AddForeignKey
ALTER TABLE "WaApiSend" ADD CONSTRAINT "WaApiSend_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "WaApiKey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
