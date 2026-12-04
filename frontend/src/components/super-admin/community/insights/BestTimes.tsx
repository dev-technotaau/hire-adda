'use client';

import { useMemo, useState } from 'react';
import Select from '@/components/ui/Select';
import { average, DAY_PARTS, slotsOf } from '@/lib/community/insights';
import type { PostingTime } from '@/types/community-insights';
import { Empty, fmtNum, HeatGrid, Panel } from '../../visits/viz';

/**
 * The best days and times to post (docs/community-feed/PLAN.md 6.9), from
 * how posts published at each time did in their first 3 days.
 */

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const MEASURES = [
  { value: 'views', label: 'Average views' },
  { value: 'contacts', label: 'Average contact taps' },
] as const;
type Measure = (typeof MEASURES)[number]['value'];

export default function BestTimes({ times }: { times: PostingTime[] }) {
  const [measure, setMeasure] = useState<Measure>('views');
  const slots = useMemo(() => slotsOf(times), [times]);
  const posts = times.reduce((n, time) => n + time.posts, 0);
  const what = measure === 'views' ? 'views' : 'contact taps';
  // Only the parts of the day when something was posted
  const dayParts = DAY_PARTS.filter(({ key }) =>
    WEEKDAYS.some((_, i) => slots.has(`${i + 1}:${key}`)),
  );

  return (
    <Panel
      title="Best days and times"
      note={`When posts were published on these days (India time), and how each did on average in its first 3 days. It’s from ${fmtNum(posts)} ${
        posts === 1 ? 'post' : 'posts'
      }, so look for a pattern, not one square.`}
      actions={
        <Select
          className="w-full sm:w-56"
          label="Show"
          clearable={false}
          options={[...MEASURES]}
          value={measure}
          onChange={(value) => setMeasure(value as Measure)}
        />
      }
    >
      {posts === 0 ? (
        <Empty>No posts were published on these days.</Empty>
      ) : (
        <HeatGrid
          rows={WEEKDAYS.map((label, i) => ({ key: String(i + 1), label }))}
          cols={dayParts}
          value={(day, part) => average(slots.get(`${day}:${part}`), measure)}
          rowHeader="Day"
          colHeader="Time"
          rowLabelWidth={88}
          minCell={88}
          compactCols
          cellLabel={(day, part, value) => {
            const slot = slots.get(`${day}:${part}`);
            const when = `${WEEKDAYS[Number(day) - 1]}, ${DAY_PARTS[Number(part)].label}`;
            return slot
              ? `${when}: ${fmtNum(value)} ${what} a post, from ${fmtNum(slot.posts)} ${
                  slot.posts === 1 ? 'post' : 'posts'
                }`
              : `${when}: no posts`;
          }}
        />
      )}
    </Panel>
  );
}
