/**
 * Which visits someone made. Most are automated: of the 13,209 visits in the 30
 * days to 23 Dec 2026, 11,422 opened a page and did nothing at all, nine in ten
 * of them from abroad. (Of the 1,661 computers abroad that stayed over 5
 * seconds, 13 clicked; in India 4 in 5 do.) Counted with the rest they made
 * every rate and every place on the map wrong, so the reports leave them out
 * unless they are asked for every visit.
 *
 * A visit is left out when nobody touched it: no click, no key, no movement of
 * the mouse, nothing done by hand on record; and it was over in 5 seconds or on
 * a computer, where nobody reads a page without moving the mouse. A phone's
 * visitor may read the first screen without touching it, so those stay.
 * `acted` says whether anyone moved, pressed or touched anything; page views
 * from before 24 Dec 2026 don't have it and go by their clicks.
 */
import { Prisma } from '@prisma/client';
import { CONVERSIONS } from './catalog';
import { DAY_MS, spanOf, type ConversionsScope, type Period } from './scope';

const AT_ONCE_MS = 5_000;

/**
 * What only a person does. The message with a page's clicks can be lost as the
 * page closes; these prove the visit all the same. Opening the checkout page
 * proves nothing: robots open its address.
 */
const BY_HAND = [
  ...CONVERSIONS.map((c) => c.name).filter((name) => name !== 'begin_checkout'),
  'consent_update',
  'form_submit',
  'form_success',
  'cta_click',
  'outbound_click',
  'job_apply_click',
  'job_save',
  'company_follow',
  'contact_click',
  'share_click',
  'social_auth_start',
];

/**
 * The ids of the visits nobody made (a visit can begin the day before the
 * period or end the day after). `among`: only of these visits, a query of ids,
 * for a report about a few pages.
 */
export function idleVisits(from: Date, to: Date, among?: Prisma.Sql): Prisma.Sql {
  const around = (column: Prisma.Sql, visit: Prisma.Sql) =>
    Prisma.sql`${column} >= ${new Date(from.getTime() - DAY_MS)} AND ${column} < ${new Date(to.getTime() + DAY_MS)}${
      among ? Prisma.sql` AND ${visit} IN (${among})` : Prisma.empty
    }`;
  return Prisma.sql`SELECT p."sessionId" FROM "PageView" p
        WHERE ${around(Prisma.sql`p."createdAt"`, Prisma.sql`p."sessionId"`)}
        GROUP BY 1
        HAVING SUM(p."clicks") = 0 AND NOT COALESCE(BOOL_OR(p."acted"), FALSE)
           AND (SUM(p."activeMs") < ${AT_ONCE_MS}::int OR MAX(p."device") = 'desktop')
        EXCEPT
        SELECT h."sessionId" FROM "TrackingEvent" h
        WHERE ${around(Prisma.sql`h."createdAt"`, Prisma.sql`h."sessionId"`)} AND h."sessionId" IS NOT NULL
          AND (h."name" IN (${Prisma.join(BY_HAND)})
            OR (h."name" = 'form_start' AND h."props"->>'how' IS NOT NULL))`;
}

/**
 * The visits a scope counts, as a condition on a column of visit ids. A row
 * with no visit id (a conversion the API recorded without cookies) always
 * counts.
 *
 * NOT IN on purpose: Postgres hashes the ids whatever it expects of the HAVING
 * above. As an anti-join it guessed a handful and could loop over thousands.
 */
export function realVisit(
  scope: Pick<ConversionsScope, 'from' | 'to' | 'prevFrom' | 'prevTo' | 'visits'>,
  visit: Prisma.Sql,
  period: Period = 'now'
): Prisma.Sql {
  if (scope.visits === 'all') return Prisma.sql`TRUE`;
  return Prisma.sql`(${visit} IS NULL OR ${visit} NOT IN (${idleVisits(...spanOf(scope, period))}))`;
}
