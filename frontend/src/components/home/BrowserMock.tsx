import { Search } from 'lucide-react';

/**
 * BrowserMock — a pure-CSS/SVG "product in action" device window for the
 * How-It-Works section (in place of a screenshot asset). Renders a stylized
 * browser chrome + a job-search UI (search bar, filter chips, job cards) using
 * only tokens and shapes, so it's crisp at any size, themes with the design
 * system, and ships zero image weight. Presentational — no client features.
 */
const CARD_TILES = [
  'from-blue-500 to-indigo-600',
  'from-violet-500 to-purple-600',
  'from-emerald-500 to-teal-600',
];

export default function BrowserMock() {
  return (
    <div className="relative mx-auto w-full max-w-lg">
      {/* Soft glow behind the window */}
      <div aria-hidden="true" className="bg-primary/10 absolute -inset-5 rounded-[2rem] blur-2xl" />

      <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-2xl">
        {/* Browser chrome */}
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-3">
          <span className="h-3 w-3 rounded-full bg-red-400" />
          <span className="h-3 w-3 rounded-full bg-yellow-400" />
          <span className="h-3 w-3 rounded-full bg-green-400" />
          <div className="ml-3 flex-1 rounded-md bg-white px-3 py-1 text-[11px] text-[var(--text-muted)] ring-1 ring-[var(--border)]">
            hireadda.in/jobs
          </div>
        </div>

        {/* Search UI */}
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2">
            <Search className="text-primary h-4 w-4 flex-none" aria-hidden="true" />
            <div className="h-2.5 w-28 rounded bg-[var(--bg-tertiary)]" />
            <div className="bg-primary ml-auto rounded-md px-3 py-1 text-[11px] font-semibold text-white">
              Search
            </div>
          </div>

          <div className="flex gap-2">
            {['Remote', 'Full-time', '0–2 yrs'].map((chip) => (
              <span
                key={chip}
                className="bg-primary-light text-primary rounded-full px-2.5 py-1 text-[10px] font-medium"
              >
                {chip}
              </span>
            ))}
          </div>

          {CARD_TILES.map((tile, n) => (
            <div
              key={n}
              className="flex items-center gap-3 rounded-xl border border-[var(--border)] p-3"
            >
              <div className={`h-10 w-10 flex-none rounded-lg bg-gradient-to-br ${tile}`} />
              <div className="flex-1 space-y-1.5">
                <div className="h-2.5 w-24 rounded bg-[var(--text-secondary)]" />
                <div className="h-2 w-16 rounded bg-[var(--text-muted)]" />
                <div className="flex gap-1.5 pt-0.5">
                  <span className="h-1.5 w-8 rounded bg-[var(--bg-tertiary)]" />
                  <span className="h-1.5 w-10 rounded bg-[var(--bg-tertiary)]" />
                </div>
              </div>
              <div className="bg-primary/10 text-primary flex-none rounded-md px-2.5 py-1 text-[10px] font-semibold">
                Apply
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
