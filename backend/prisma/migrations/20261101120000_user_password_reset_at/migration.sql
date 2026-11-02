-- When "forgot password" last set a new password: MFA recovery waits 24 hours after it
-- (mfa.service.ts). Nullable: nothing to backfill, and the code live during the rollout
-- doesn't read it.
ALTER TABLE "User" ADD COLUMN "passwordResetAt" TIMESTAMP(3);
