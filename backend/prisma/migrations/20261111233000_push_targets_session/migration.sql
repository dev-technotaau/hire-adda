-- A browser's push subscription (and a device's FCM token) belongs to the
-- sign-in it was made under: ending that session deletes it
-- (session.service endSessions), so a signed-out browser stops receiving the
-- account's notifications (11 Nov 2026). Null for rows made before. Additive.
ALTER TABLE "PushSubscription" ADD COLUMN "sessionId" TEXT;
ALTER TABLE "DeviceToken" ADD COLUMN "sessionId" TEXT;

CREATE INDEX "PushSubscription_sessionId_idx" ON "PushSubscription"("sessionId");
CREATE INDEX "DeviceToken_sessionId_idx" ON "DeviceToken"("sessionId");

ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeviceToken" ADD CONSTRAINT "DeviceToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
