import { StatusPill } from '@/components/super-admin/visits/viz';
import { SYSTEMS, WORKING } from '@/components/staff-dashboard/RightNow';
import { agoInSentence, count } from '@/components/staff-dashboard/words';
import type { SystemReport, SystemState, Working } from '@/types/staff-dashboard';

/** What stops when it does */
const WHAT_FOR: Record<keyof SystemState, string> = {
  database: 'Everything the site keeps. Without it nothing works.',
  search: 'Job and candidate search. Without it searches answer from the database, more simply.',
  cache: 'Sign-ins, limits and every background job wait on it.',
  events: 'Welcome messages, search updates and notices that follow something happening.',
};

function detail(key: keyof SystemState, state: Working, report: SystemReport): string | null {
  if (key !== 'events') return null;
  const { totalLag } = report.events;
  if (state === 'off') return null;
  if (totalLag === null) return 'Couldn’t reach the event server.';
  return totalLag === 0 ? 'Nothing waiting' : `${count(totalLag)} waiting to be handled`;
}

/** Each system, whether it works, and what goes when it doesn't */
export default function Status({ report }: { report: SystemReport }) {
  return (
    <section aria-label="Systems">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {SYSTEMS.map(({ key, label, icon: Icon }) => {
          const state = report.checks[key];
          const more = detail(key, state, report);
          return (
            <li key={key} className="rounded-xl border border-[var(--border)] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  {label}
                </span>
                <StatusPill tone={WORKING[state].tone}>{WORKING[state].word}</StatusPill>
              </div>
              <p className="mt-2 text-xs text-[var(--text-muted)]">{WHAT_FOR[key]}</p>
              {more && <p className="mt-1 text-xs text-[var(--text-secondary)]">{more}</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-[var(--text-muted)]">
        Answered by a server started {agoInSentence(report.server.startedAt)}, using{' '}
        {count(report.server.memoryMb)} MB (Node {report.server.node.replace(/^v/, '')}).
      </p>
    </section>
  );
}
