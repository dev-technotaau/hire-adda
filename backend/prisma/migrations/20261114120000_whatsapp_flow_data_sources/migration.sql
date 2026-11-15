-- Dynamic WhatsApp Flows: a flow can be one of Hire Adda's built-in forms
-- (services/whatsapp-flow-sources), whose screens the data-exchange endpoint
-- answers live. Null for every existing flow: they stay as they were.
ALTER TABLE "WaFlow" ADD COLUMN "dataSource" TEXT;
