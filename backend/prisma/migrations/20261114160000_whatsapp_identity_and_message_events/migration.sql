-- WhatsApp: everything Meta can send, end to end.
--
-- Contacts keep their phone number and gain Meta's two newer identifiers beside
-- it: the business-scoped user ID (BSUID, on every webhook since April 2026 and a
-- send target since July 2026) and the WhatsApp username. The phone becomes
-- optional only because Meta withholds it for some customers who adopted a
-- username; whenever Meta shares it, it is stored as before.
ALTER TABLE "WaContact" ALTER COLUMN "phone" DROP NOT NULL;
ALTER TABLE "WaContact" ADD COLUMN "waUserId" TEXT,
ADD COLUMN "waParentUserId" TEXT,
ADD COLUMN "waUsername" TEXT;
CREATE UNIQUE INDEX "WaContact_waUserId_key" ON "WaContact"("waUserId");
CREATE INDEX "WaContact_waUsername_idx" ON "WaContact"("waUsername");

-- Messages edited or deleted by their author on WhatsApp, and messages that came
-- from the WhatsApp Business app (coexistence) or its imported chat history.
ALTER TABLE "WaMessage" ADD COLUMN "editedAt" TIMESTAMP(3),
ADD COLUMN "editHistory" JSONB,
ADD COLUMN "revokedAt" TIMESTAMP(3),
ADD COLUMN "origin" TEXT;

-- The number's own WhatsApp username and Meta's status for it.
ALTER TABLE "WaChannel" ADD COLUMN "username" TEXT,
ADD COLUMN "usernameStatus" TEXT,
ADD COLUMN "usernameCheckedAt" TIMESTAMP(3);
