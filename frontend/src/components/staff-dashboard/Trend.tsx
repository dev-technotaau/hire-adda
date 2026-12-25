'use client';

import { useState } from 'react';
import Tabs from '@/components/ui/Tabs';
import { StackedColumns, VIZ, fmtDay } from '@/components/super-admin/visits/viz';
import type { Count, StaffDashboardData } from '@/types/staff-dashboard';
import { WRITTEN } from './Figures';
import { Panel, Quiet } from './pieces';
import { count, money } from './words';

interface Measure {
  key: string;
  label: string;
  /** What the columns count */
  note: string;
  parts: Array<{ key: string; name: string; value: Count | null | undefined }>;
  /** Paise */
  isMoney?: boolean;
}

/** The last 30 days, one measure at a time: visits in hundreds and sign-ups in ones share no scale */
export default function Trend({ data }: { data: StaffDashboardData }) {
  const { figures, chartDays } = data;
  const measures: Measure[] = [
    {
      key: 'visits',
      label: 'Visits',
      note: 'Visits people made each day; automated ones are left out',
      parts: [{ key: 'visits', name: 'Visits', value: figures.visits }],
    },
    {
      key: 'signups',
      label: 'Sign-ups',
      note: 'Accounts made each day',
      parts: [
        { key: 'candidates', name: 'Candidates', value: figures.candidates },
        { key: 'employers', name: 'Employers', value: figures.employers },
      ],
    },
    {
      key: 'applying',
      label: 'Applying',
      note: 'People who applied each day',
      parts: [
        { key: 'site', name: 'On employers’ sites', value: figures.employerSiteApplies },
        { key: 'here', name: 'On Hire Adda', value: figures.applications },
      ],
    },
    {
      key: 'people',
      label: 'Active members',
      note: 'Candidates and employers who were signed in and here each day',
      parts: [{ key: 'people', name: 'Members', value: figures.activePeople }],
    },
    {
      key: 'written',
      label: 'Wrote to us',
      note: 'Tickets, messages, hiring enquiries and quote requests each day',
      parts: WRITTEN.map((w) => ({
        key: w.key,
        name: w.many.charAt(0).toUpperCase() + w.many.slice(1),
        value: figures[w.key],
      })),
    },
    {
      key: 'money',
      label: 'Money',
      note: 'Payments taken each day, tax included',
      parts: [{ key: 'money', name: 'Received', value: figures.revenue }],
      isMoney: true,
    },
  ]
    // The viewer's own; one that couldn't be counted is left out of the drawing
    .map((m) => ({ ...m, parts: m.parts.filter((p) => p.value !== undefined) }))
    .filter((m) => m.parts.length > 0);

  const [chosen, setChosen] = useState('visits');
  const measure = measures.find((m) => m.key === chosen) ?? measures[0];
  if (!measure) return null;

  const drawn = measure.parts.filter((p): p is typeof p & { value: Count } => p.value != null);
  const scale = measure.isMoney ? 100 : 1;
  const rows = chartDays.map((day, i) => ({
    label: fmtDay(day),
    ...Object.fromEntries(drawn.map((p) => [p.key, (p.value.daily[i] ?? 0) / scale])),
  }));
  const total = drawn.reduce((n, p) => n + p.value.daily.reduce((s, v) => s + v, 0), 0);

  return (
    <Panel title="Day by day, the last 30 days" note={measure.note} className="h-full">
      {measures.length > 1 && (
        <Tabs
          variant="pills"
          ariaLabel="What to show day by day"
          tabs={measures.map(({ key, label }) => ({ key, label }))}
          activeTab={measure.key}
          onChange={setChosen}
          className="mb-4"
        />
      )}
      {drawn.length === 0 ? (
        <Quiet>Couldn’t be counted right now.</Quiet>
      ) : total === 0 ? (
        <Quiet>None in the last 30 days.</Quiet>
      ) : (
        <StackedColumns
          data={rows}
          series={drawn.map((p, i) => ({ key: p.key, name: p.name, colour: VIZ.series[i] }))}
          format={measure.isMoney ? (rupees) => money(rupees * 100) : count}
        />
      )}
    </Panel>
  );
}
