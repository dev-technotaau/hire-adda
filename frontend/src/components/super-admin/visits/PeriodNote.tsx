import { Info } from 'lucide-react';
import type { PeriodReport } from '@/types/visits';
import { fmtCount, fmtNum } from './viz';

/** From this day a visit's touches are known; until then only its clicks were */
const TOUCHES_SINCE = '2026-12-23T18:30:00Z';
const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Under the tabs: which visits the reports count, the way to the others, and
 * why there is no change to show when the period before isn't on record.
 */
export default function PeriodNote({
  period,
  from,
  visits,
  onVisits,
}: {
  period: PeriodReport;
  from?: string;
  visits: 'real' | 'all';
  onVisits: (visits: 'real' | 'all') => void;
}) {
  const { leftOut, since, comparable } = period;
  if (!leftOut && (comparable || !since)) return null;
  const early = from && since && from < since;
  return (
    <div className="flex gap-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        {leftOut > 0 && (
          <p>
            {visits === 'real'
              ? `${fmtCount(period.visits - leftOut, 'visit')} counted. ${fmtNum(leftOut)} more ${leftOut === 1 ? 'is' : 'are'} left out as automated: nobody clicked, typed or moved the mouse.`
              : `Every visit counted, ${fmtNum(leftOut)} automated ones too: in those nobody clicked, typed or moved the mouse.`}
            {(!from || from < TOUCHES_SINCE) &&
              ' Until 24 Dec 2026 only clicks could tell, so a few readers are among them.'}{' '}
            <button
              type="button"
              onClick={() => onVisits(visits === 'real' ? 'all' : 'real')}
              className="font-medium text-[var(--primary)] hover:underline"
            >
              {visits === 'real' ? 'Count them too' : 'Leave them out'}
            </button>
          </p>
        )}
        {since && !comparable && (
          <p>
            {early
              ? `The records begin on ${dayOf(since)}: this counts from then, and there is no period before to compare with.`
              : `Nothing is compared with the period before: the records only begin on ${dayOf(since)}.`}
          </p>
        )}
      </div>
    </div>
  );
}
