import { ROUTES } from '@/constants/routes';
import { BarList } from '@/components/super-admin/visits/viz';
import type { StaffDashboardData } from '@/types/staff-dashboard';
import { Panel, Quiet, UNREAD } from './pieces';
import { count, lastPeriod, namedSources, placesAsked } from './words';

type Open = (href: string) => string | undefined;
/** The panel's link, if the viewer's menu has the page */
const link = (open: Open, address: string, label: string) => {
  const href = open(address);
  return href ? { href, label } : undefined;
};

/** Where the visits came from: the sources Conversions has, by the names people know */
export function Sources({ data, open }: { data: StaffDashboardData; open: Open }) {
  if (data.sources === undefined) return null;
  return (
    <Panel
      title="Where visits come from"
      note={`The ${lastPeriod(data.days)}`}
      link={link(open, `${ROUTES.SUPER_ADMIN.CONVERSIONS}?tab=sources`, 'All sources')}
      className="h-full"
    >
      {data.sources === null ? (
        <Quiet>{UNREAD}</Quiet>
      ) : (
        <BarList
          rows={namedSources(data.sources).map(({ name, visits }) => ({
            key: name,
            label: name,
            value: visits,
            title: name === 'Direct' ? 'Typed, bookmarked or not known' : undefined,
          }))}
          format={count}
          empty={`No visits in the ${lastPeriod(data.days)}.`}
        />
      )}
    </Panel>
  );
}

/** Demand nobody meets yet: the roles and places to bring employers in for */
export function SearchesNothing({ data, open }: { data: StaffDashboardData; open: Open }) {
  if (data.searchesNothing === undefined) return null;
  return (
    <Panel
      title="Searches that found nothing"
      note={`What people typed in the ${lastPeriod(data.days)} that matched no open job`}
      link={link(open, ROUTES.SUPER_ADMIN.SEARCH_INSIGHTS, 'Search Insights')}
    >
      {data.searchesNothing === null ? (
        <Quiet>{UNREAD}</Quiet>
      ) : data.searchesNothing.length === 0 ? (
        <Quiet>None: every search found a job.</Quiet>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {data.searchesNothing.map((s) => (
            <li
              key={`${s.query}|${s.location ?? ''}`}
              className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0"
            >
              <span className="min-w-0 text-sm break-words text-[var(--text)]">
                {s.query}
                {s.location && (
                  <span className="text-[var(--text-muted)]"> in {placesAsked(s.location)}</span>
                )}
              </span>
              <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                {count(s.people)} {s.people === 1 ? 'person' : 'people'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** The jobs people opened most: visits, not the crawlers that open every page */
export function JobsOpened({ data }: { data: StaffDashboardData }) {
  if (data.jobsOpened === undefined) return null;
  return (
    <Panel title="Jobs opened most" note={`By visits in the ${lastPeriod(data.days)}`}>
      {data.jobsOpened === null ? (
        <Quiet>{UNREAD}</Quiet>
      ) : data.jobsOpened.length === 0 ? (
        <Quiet>No job was opened in the {lastPeriod(data.days)}.</Quiet>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {data.jobsOpened.map((job) => (
            <li
              key={job.path}
              className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0"
            >
              <a
                href={job.path}
                target="_blank"
                rel="noreferrer"
                className="group min-w-0 text-sm text-[var(--text)]"
              >
                <span className="line-clamp-1 font-medium group-hover:underline">
                  {job.title ?? 'A job no longer listed'}
                </span>
                {job.company && (
                  <span className="line-clamp-1 text-xs text-[var(--text-muted)]">
                    {job.company}
                  </span>
                )}
              </a>
              <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                {count(job.visits)} {job.visits === 1 ? 'visit' : 'visits'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
