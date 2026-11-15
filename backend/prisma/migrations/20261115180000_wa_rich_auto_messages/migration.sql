-- Four automatic messages that were text only can be any WhatsApp message (a
-- photo, a document, buttons, a list, a location...), as the welcome and away
-- messages already are: the opt-out confirmation, the retired-topic reply, a bot
-- flow's cancel message and a step's "answer not accepted" message. Their text
-- columns keep the plain-text form. Additive only.

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN "optOutConfirmationContent" JSONB,
ADD COLUMN "faqFallbackContent" JSONB;

-- AlterTable
ALTER TABLE "WaBotFlow" ADD COLUMN "cancelContent" JSONB;

-- AlterTable
ALTER TABLE "WaBotStep" ADD COLUMN "retryContent" JSONB;
