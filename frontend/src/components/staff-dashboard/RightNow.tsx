import type { LucideIcon } from 'lucide-react';
import { Database, HardDrive, Search, Workflow } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { StatusPill } from '@/components/super-admin/visits/viz';
import type { StaffDashboardData, SystemState, Working } from '@/types/staff-dashboard';
import { Panel, Quiet } from './pieces';
import { count } from './words';

export const SYSTEMS: Array<{ key: keyof SystemState; label: string; icon: LucideIcon }> = [
  { key: 'database', label: 'Database', icon: Database },
  { key: 'search', label: 'Search', icon: Search },
  { key: 'cache', label: 'Cache and queues', icon: HardDrive },
  { key: 'events', label: 'Background events', icon: Workflow },
];

export const WORKING: Record<
  Working,
  { word: string; tone: 'good' | 'warning' | 'critical' | 'neutral' }
> = {
  up: { word: 'Working', tone: 'good' },
  behind: { word: 'Behind', tone: 'warning' },
  down: { word: 'Not working', tone: 'critical' },
  off: { word: 'Switched off', tone: 'neutral' },
};

/** Who is on the site this minute, and whether what it runs on works */
export default function RightNow({
  data,
  isSuperAdmin,
}: {
  data: StaffDashboardData;
  isSuperAdmin: boolean;
}) {
  const { live, system } = data;
  const members = live && (live.candidates !== undefined || live.employers !== undefined);
  return (
    <Panel
      title="Right now"
      link={isSuperAdmin ? { href: ROUTES.SUPER_ADMIN.SYSTEM, label: 'System' } : undefined}
      className="h-full"
    >
      {(live?.visitors !== undefined || members) && (
        <dl className="mb-4 grid grid-cols-2 gap-3 border-b border-[var(--border)] pb-4">
          {live?.visitors !== undefined && (
            <div className="flex flex-col-reverse justify-end">
              <dt className="mt-1.5 text-xs text-[var(--text-muted)]">
                {live.visitors === 1 ? 'Visitor' : 'Visitors'} on the site
              </dt>
              <dd className="text-2xl leading-none font-bold text-[var(--text)] tabular-nums">
                {count(live.visitors)}
              </dd>
            </div>
          )}
          {members && (
            <div className="flex flex-col-reverse justify-end">
              <dt className="mt-1.5 text-xs text-[var(--text-muted)]">
                Signed in: {count(live.candidates ?? 0)}{' '}
                {live.candidates === 1 ? 'candidate' : 'candidates'}, {count(live.employers ?? 0)}{' '}
                {live.employers === 1 ? 'employer' : 'employers'}
              </dt>
              <dd className="text-2xl leading-none font-bold text-[var(--text)] tabular-nums">
                {count((live.candidates ?? 0) + (live.employers ?? 0))}
              </dd>
            </div>
          )}
        </dl>
      )}
      {system ? (
        <ul className="space-y-2.5">
          {SYSTEMS.map(({ key, label, icon: Icon }) => {
            const { word, tone } = WORKING[system[key]];
            return (
              <li key={key} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
                  <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  {label}
                </span>
                <StatusPill tone={tone}>{word}</StatusPill>
              </li>
            );
          })}
        </ul>
      ) : (
        <Quiet>Couldn’t check the systems right now.</Quiet>
      )}
    </Panel>
  );
}
