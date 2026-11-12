-- Settings → Privacy made real (11 Nov 2026): who may see a candidate's
-- profile (every employer with CV access, or only those they applied to) and
-- whether employers may find it in their searches. Before, the settings page
-- sent both and the API dropped them. Every existing profile keeps what it
-- had in effect: visible to employers and searchable.

-- CreateEnum
CREATE TYPE "CandidateProfileVisibility" AS ENUM ('EMPLOYERS', 'PRIVATE');

-- AlterTable
ALTER TABLE "CandidateProfile" ADD COLUMN     "profileVisibility" "CandidateProfileVisibility" NOT NULL DEFAULT 'EMPLOYERS',
ADD COLUMN     "resumeSearchable" BOOLEAN NOT NULL DEFAULT true;
