-- ─── Search sync: a deactivated or suspended candidate leaves the index ────
-- The candidates index holds live accounts only (9 Nov 2026,
-- backend/src/services/search.service.ts INDEXED_CANDIDATE): an employer's
-- CV search must not show a deactivated or suspended account. Whether an
-- account is live is on the user row, so the User trigger now also notes the
-- candidate profile when "isActive" or "isSuspended" changes; the sync then
-- removes the document (or writes it back when the account is live again).
--
-- Same trigger as 20261012180000_search_sync_queue, with those two columns
-- added to what it watches. The function it runs is unchanged.

DROP TRIGGER IF EXISTS "User_search_sync_update" ON "User";

CREATE TRIGGER "User_search_sync_update"
AFTER UPDATE ON "User"
FOR EACH ROW
WHEN ((OLD."firstName", OLD."lastName", OLD."email", OLD."isEmailVerified",
       OLD."isMobileVerified", OLD."isWhatsappVerified", OLD."mobileNumber",
       OLD."whatsappNumber", OLD."isActive", OLD."isSuspended")
      IS DISTINCT FROM
      (NEW."firstName", NEW."lastName", NEW."email", NEW."isEmailVerified",
       NEW."isMobileVerified", NEW."isWhatsappVerified", NEW."mobileNumber",
       NEW."whatsappNumber", NEW."isActive", NEW."isSuspended"))
EXECUTE FUNCTION search_sync_user();
