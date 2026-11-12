-- Why staff took a live job down (admin Jobs pages, 11 Nov 2026): the
-- employer is told and sees it on their job page. Never public. Additive.
ALTER TABLE "JobPost" ADD COLUMN "closedNote" TEXT;
