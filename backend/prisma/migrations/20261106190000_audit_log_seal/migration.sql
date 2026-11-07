-- Audit log seals (backend/src/services/audit-seal.ts), 6 Nov 2026.
-- Additive only: three nullable columns. No existing column or row changes;
-- entries written before this are sealed later by the backend, once the
-- AUDIT_SEAL_KEY secret is set.

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN "actorId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "seal" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "sealedAt" TIMESTAMP(3);
