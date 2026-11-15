-- Bot flow menus: "menu" now goes back to a flow's main menu (menuKeywords,
-- menuStepKey) instead of being an exit word, and a menu of 4 to 10 options is
-- sent as a list with its own open button (listButtonText). Additive, plus one
-- data step for the flows that already exist.
-- AlterTable
ALTER TABLE "WaBotFlow" ADD COLUMN     "menuKeywords" TEXT[] DEFAULT ARRAY['menu', 'main menu']::TEXT[],
ADD COLUMN     "menuStepKey" TEXT,
ALTER COLUMN "escapeKeywords" SET DEFAULT ARRAY['cancel', 'stop', 'exit']::TEXT[];

-- AlterTable
ALTER TABLE "WaBotStep" ADD COLUMN     "listButtonText" TEXT;

-- Existing flows: the menu words leave the exit words, where the engine (which
-- reads menu words first) would only ever have shadowed them.
UPDATE "WaBotFlow"
   SET "escapeKeywords" = ARRAY(
         SELECT t.k
           FROM unnest("escapeKeywords") WITH ORDINALITY AS t(k, i)
          WHERE lower(btrim(t.k)) NOT IN ('menu', 'main menu')
          ORDER BY t.i
       )
 WHERE EXISTS (
         SELECT 1 FROM unnest("escapeKeywords") AS u(k)
          WHERE lower(btrim(u.k)) IN ('menu', 'main menu')
       );
