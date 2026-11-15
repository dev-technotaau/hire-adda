-- Choice lists a WhatsApp Flow reads from our endpoint, kept up to date

-- CreateTable
CREATE TABLE "WaFlowChoiceList" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaFlowChoiceList_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaFlowChoiceList_key_key" ON "WaFlowChoiceList"("key");
