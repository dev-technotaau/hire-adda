-- The free assistant hands chats to a person: when the customer asks for one,
-- or (with FAQ answers on) when no FAQ answers their question. Off until chosen.
ALTER TABLE "WaSettings"
ADD COLUMN "assistHandoff" TEXT NOT NULL DEFAULT 'off',
ADD COLUMN "assistHandoffReply" TEXT;
