-- Automations: when something happens to a contact, run steps

-- CreateTable
CREATE TABLE "WaAutomation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "trigger" TEXT NOT NULL,
    "triggerConfig" JSONB,
    "conditions" JSONB,
    "actions" JSONB NOT NULL,
    "oncePerContact" BOOLEAN NOT NULL DEFAULT false,
    "cooldownMinutes" INTEGER,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "lastRunAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaAutomation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaAutomationRun" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "conversationId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "step" INTEGER NOT NULL DEFAULT 0,
    "resumeAt" TIMESTAMP(3),
    "facts" JSONB,
    "log" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaAutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaAutomation_isActive_trigger_idx" ON "WaAutomation"("isActive", "trigger");

-- CreateIndex
CREATE INDEX "WaAutomationRun_status_resumeAt_idx" ON "WaAutomationRun"("status", "resumeAt");

-- CreateIndex
CREATE INDEX "WaAutomationRun_automationId_contactId_createdAt_idx" ON "WaAutomationRun"("automationId", "contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaAutomationRun_contactId_createdAt_idx" ON "WaAutomationRun"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaAutomationRun_createdAt_idx" ON "WaAutomationRun"("createdAt");

-- AddForeignKey
ALTER TABLE "WaAutomationRun" ADD CONSTRAINT "WaAutomationRun_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "WaAutomation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaAutomationRun" ADD CONSTRAINT "WaAutomationRun_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
