-- The Vendor Connect plan's name as the brand is written, "Hire Adda" (28 Nov 2026, the owner):
-- the plan cards, plan page, checkout and invoices from now on read "Hire Adda Vendor Connect".
-- Only while it still has the seeded wording, so a name a super admin chose is left alone;
-- re-runnable (a second run matches nothing). The slug (vendor-connect) is unchanged.
UPDATE "Plan"
SET "name" = 'Hire Adda Vendor Connect', "updatedAt" = now()
WHERE "code" = 'VENDOR_CONNECT' AND "name" = 'HireAdda Vendor Connect';
