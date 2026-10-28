-- Employers on Workday, Oracle Recruiting Cloud and Recruitee are listed by
-- default, like the public careers APIs (owner decision D30, 28 Oct 2026):
-- an approved board goes live at once, its employer gets the notice, and
-- consent (the notice's "Agree", "Connect your ATS" or a super-admin's
-- record) still shows the full descriptions with JobPosting markup. JazzHR
-- stays consent-first: its API needs the employer's own key. A source whose
-- legal basis a super-admin has already changed is left as it is.
-- Data only: old pods keep asking for each board's consent until they go.

UPDATE "JobSource"
SET "legalBasis" = 'PUBLIC_CAREERS_API',
    "updatedBy" = 'system',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" IN ('workday', 'oracle-recruiting', 'recruitee')
  AND "legalBasis" = 'EMPLOYER_CONSENT';
