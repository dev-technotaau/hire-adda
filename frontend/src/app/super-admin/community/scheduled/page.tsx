'use client';

/** Community: Scheduled, as a list or a calendar (docs/community-feed/PLAN.md 6.1, 6.6). */

import { Suspense } from 'react';
import { CalendarDays, LayoutList } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostList, {
  CreatePostLink,
  ListHeader,
  type ListPage,
} from '@/components/super-admin/community/lists/PostList';
import ScheduleCalendar from '@/components/super-admin/community/schedule/ScheduleCalendar';
import { PERM } from '@/constants/permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';

const PAGE: ListPage = {
  status: 'SCHEDULED',
  title: 'Scheduled',
  about:
    'Posts waiting for their time, in India time. Any that failed or missed theirs stay here until you publish them or give them a new one.',
  empty: {
    title: 'Nothing is scheduled',
    about: 'Schedule a post from Create Post or Drafts, and it waits here for its time.',
  },
};

const SHOWN = ['list', 'calendar'] as const;
type Shown = (typeof SHOWN)[number];

const CHOICES: Array<{ shown: Shown; label: string; icon: typeof LayoutList }> = [
  { shown: 'list', label: 'List', icon: LayoutList },
  { shown: 'calendar', label: 'Calendar', icon: CalendarDays },
];

function Scheduled() {
  const [shown, setShown] = useUrlParam<Shown>('show', 'list', SHOWN);
  const choose = (
    <div
      role="group"
      aria-label="List or calendar"
      className="inline-flex rounded-lg border border-[var(--border)] bg-white p-0.5"
    >
      {CHOICES.map(({ shown: choice, label, icon: Icon }) => (
        <button
          key={choice}
          type="button"
          aria-pressed={shown === choice}
          onClick={() => setShown(choice)}
          className={cn(
            'focus-visible:ring-primary/50 inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none sm:min-h-9',
            shown === choice
              ? 'bg-primary text-white'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
          )}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  );

  if (shown === 'list') return <PostList page={PAGE} aside={choose} />;
  return (
    <div className="space-y-5">
      <ListHeader title={PAGE.title} about={PAGE.about}>
        <CreatePostLink />
      </ListHeader>
      {choose}
      <ScheduleCalendar />
    </div>
  );
}

export default function ScheduledPage() {
  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_POSTS_VIEW}
    >
      <Suspense>
        <Scheduled />
      </Suspense>
    </DashboardLayout>
  );
}
