import type { ServerSort } from '@/components/ui/data-table';
import { LIST_SORTS, type ListSort, type PostStatus } from '@/types/community-admin';

/** How a list can be sorted (docs/community-feed/PLAN.md 6.5), for the Sort menu. */

type Direction = 'asc' | 'desc';

/** The list's own date, the usual order first (the API's `listOrder`) */
const BY_DATE: Record<PostStatus, Record<Direction, string>> = {
  DRAFT: { desc: 'Last saved first', asc: 'Last saved last' },
  SCHEDULED: { asc: 'Next to go out', desc: 'Last to go out' },
  PUBLISHED: { desc: 'Newest first', asc: 'Oldest first' },
  ARCHIVED: { desc: 'Archived most recently', asc: 'Archived longest ago' },
  TRASHED: { desc: 'Deleted most recently', asc: 'Deleted longest ago' },
};

/** Each one's usual direction comes first; the table's headings also offer the other. */
const OTHERS: Array<{
  sort: Exclude<ListSort, 'date'>;
  usual: Direction;
  desc: string;
  asc: string;
  /** Only where posts have been live */
  live?: true;
}> = [
  { sort: 'created', usual: 'desc', desc: 'Written most recently', asc: 'Written longest ago' },
  { sort: 'number', usual: 'desc', desc: 'Highest post number', asc: 'Lowest post number' },
  { sort: 'ends', usual: 'asc', desc: 'Ending last', asc: 'Ending soonest' },
  { sort: 'views', usual: 'desc', desc: 'Most views', asc: 'Fewest views', live: true },
  { sort: 'visitors', usual: 'desc', desc: 'Most visitors', asc: 'Fewest visitors', live: true },
  { sort: 'useful', usual: 'desc', desc: 'Most Useful', asc: 'Fewest Useful', live: true },
  {
    sort: 'notUseful',
    usual: 'desc',
    desc: 'Most Not useful',
    asc: 'Fewest Not useful',
    live: true,
  },
  { sort: 'shares', usual: 'desc', desc: 'Most shares', asc: 'Fewest shares', live: true },
  {
    sort: 'shareOpens',
    usual: 'desc',
    desc: 'Most shared links opened',
    asc: 'Fewest shared links opened',
    live: true,
  },
  {
    sort: 'contacts',
    usual: 'desc',
    desc: 'Most contact taps',
    asc: 'Fewest contact taps',
    live: true,
  },
  { sort: 'calls', usual: 'desc', desc: 'Most calls', asc: 'Fewest calls', live: true },
  {
    sort: 'whatsapps',
    usual: 'desc',
    desc: 'Most WhatsApp taps',
    asc: 'Fewest WhatsApp taps',
    live: true,
  },
  { sort: 'emails', usual: 'desc', desc: 'Most emails', asc: 'Fewest emails', live: true },
  {
    sort: 'applies',
    usual: 'desc',
    desc: 'Most apply clicks',
    asc: 'Fewest apply clicks',
    live: true,
  },
  { sort: 'links', usual: 'desc', desc: 'Most link clicks', asc: 'Fewest link clicks', live: true },
  { sort: 'votes', usual: 'desc', desc: 'Most poll voters', asc: 'Fewest poll voters', live: true },
  { sort: 'reports', usual: 'desc', desc: 'Most reports', asc: 'Fewest reports', live: true },
];

/** A list's usual order: the next scheduled post first; everywhere else, the newest */
const usualDate = (status: PostStatus): Direction => (status === 'SCHEDULED' ? 'asc' : 'desc');

export const hasBeenLive = (status: PostStatus): boolean =>
  status !== 'DRAFT' && status !== 'SCHEDULED';

/** A sort as the Sort menu's value. The usual order is none. */
export function sortValue(sort: ServerSort | null, status: PostStatus): string {
  if (!sort || !(LIST_SORTS as readonly string[]).includes(sort.sortBy)) return '';
  if (sort.sortBy === 'date' && sort.sortOrder === usualDate(status)) return '';
  return `${sort.sortBy}:${sort.sortOrder}`;
}

export function readSort(value: string): ServerSort | null {
  const [sortBy, sortOrder] = value.split(':');
  return sortBy && (sortOrder === 'asc' || sortOrder === 'desc') ? { sortBy, sortOrder } : null;
}

/** The Sort menu: every sort, its usual way round, and the one in use if it's the other way. */
export function sortOptions(
  status: PostStatus,
  current: string,
): Array<{ value: string; label: string }> {
  const usual = usualDate(status);
  const other: Direction = usual === 'asc' ? 'desc' : 'asc';
  const options = [
    { value: '', label: BY_DATE[status][usual] },
    { value: `date:${other}`, label: BY_DATE[status][other] },
  ];
  for (const { sort, usual: way, live, ...names } of OTHERS) {
    if (live && !hasBeenLive(status)) continue;
    const back: Direction = way === 'asc' ? 'desc' : 'asc';
    options.push({ value: `${sort}:${way}`, label: names[way] });
    if (current === `${sort}:${back}`) options.push({ value: current, label: names[back] });
  }
  return options;
}
