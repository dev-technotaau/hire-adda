-- Why a website check of a seed failed: the network or TLS error of a website that
-- could not be read, or the message of a check that failed in our own code
-- (status 'error'; it used to be recorded as 'unreachable', hiding bugs).
-- AlterTable
ALTER TABLE "IngestDiscoverySeed" ADD COLUMN     "lastError" TEXT;
