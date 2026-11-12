-- Ticket messages signed with the sender's email instead of their name.
--
-- The auth middleware never loaded the account's name, so every reply sent
-- from the site (requester or staff), and the first message of a ticket staff
-- opened for someone, fell back to the sender's email; staff actions in
-- system notes read "... by <email>" too. Fixed 11 Nov 2026 in
-- middleware/auth.ts. Data only: what's already saved gets the account's
-- name, where the account has one.

-- Who sent a reply or note
UPDATE "TicketMessage" AS m
SET "senderName" = n."name"
FROM (
  SELECT
    u."id",
    u."email",
    btrim(concat_ws(' ', nullif(btrim(u."firstName"), ''), nullif(btrim(u."lastName"), ''))) AS "name"
  FROM "User" AS u
) AS n
WHERE m."senderId" = n."id"
  AND m."senderType" IN ('USER', 'ADMIN')
  AND lower(m."senderName") = lower(n."email")
  AND n."name" <> '';

-- Staff actions in system notes ("Status changed from Open to Pending by
-- <email>"). Notes are stored as escaped HTML (plainTextToHtml), so the name
-- is escaped the same way (utils/rich-text escapeHtml).
UPDATE "TicketMessage" AS m
SET "body" = replace(m."body", ' by ' || n."email", ' by ' || n."escaped")
FROM (
  SELECT
    u."email",
    replace(replace(replace(replace(replace(
      btrim(concat_ws(' ', nullif(btrim(u."firstName"), ''), nullif(btrim(u."lastName"), ''))),
      '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;') AS "escaped"
  FROM "User" AS u
  WHERE u."role" IN ('ADMIN', 'SUPER_ADMIN')
) AS n
WHERE m."senderType" = 'SYSTEM'
  AND n."escaped" <> ''
  AND strpos(m."body", ' by ' || n."email") > 0;
