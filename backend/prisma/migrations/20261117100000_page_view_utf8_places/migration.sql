-- Visitor analytics: place names from Cloudflare's location headers were stored
-- as Latin-1 readings of their UTF-8 bytes ("Jhānsi" as "JhÄ\u0081nsi", from 16
-- Nov 2026). utils/header-text.ts reads new ones right; this re-reads the stored
-- ones. A value that is not such a reading (its characters read back as bytes are
-- not valid UTF-8, or it holds a character past Latin-1) is left as it is.
--
-- Data only, in "PageView": the code live before this deploy reads these columns
-- as plain text, so it works with either form. Audit entries ("AuditLog".city)
-- are sealed and locked (20261106210000_audit_log_lock) and stay as recorded.

CREATE FUNCTION pg_temp.utf8_reread(t text) RETURNS text AS $$
BEGIN
  RETURN convert_from(convert_to(t, 'LATIN1'), 'UTF8');
EXCEPTION WHEN others THEN
  RETURN t;
END
$$ LANGUAGE plpgsql;

UPDATE "PageView" SET "city" = pg_temp.utf8_reread("city")
WHERE "city" ~ '[\u0080-ÿ]';

UPDATE "PageView" SET "region" = pg_temp.utf8_reread("region")
WHERE "region" ~ '[\u0080-ÿ]';
