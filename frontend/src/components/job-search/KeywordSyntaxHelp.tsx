'use client';

/**
 * Help popover explaining the keyword-bar operator syntax. Triggered
 * by a `?` icon next to the keyword bar. Mirrors the Google-style
 * search-operator UX users already know, and the backend reads exactly
 * these (backend/src/lib/search-query.ts):
 *
 *   "remote work"  → these words together, in this order
 *   +react         → must include "react"
 *   -php, NOT php  → must NOT include "php"
 *   java AND spring → must include both
 *   react OR vue   → match either
 *   skill:react    → in one field only (each search lists its own)
 */

import { useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { useClickOutside } from '@/hooks/use-click-outside';

type SyntaxSurface = 'jobs' | 'candidates' | 'companies';

const COMMON: Array<{ syntax: string; description: string }> = [
  { syntax: '"full stack"', description: 'these words together, in this order' },
  { syntax: '+react', description: 'must include "react"' },
  { syntax: '-php or NOT php', description: 'must not include "php"' },
  { syntax: 'java AND spring', description: 'must include both' },
  { syntax: 'react OR vue', description: 'either one' },
];

const FIELDS: Record<SyntaxSurface, Array<{ syntax: string; description: string }>> = {
  jobs: [
    { syntax: 'title:developer', description: 'only in the job title' },
    { syntax: 'skill:python', description: 'only in the skills asked for' },
    { syntax: 'company:infosys', description: 'only in the company name' },
    { syntax: 'location:pune', description: "only in the job's location" },
  ],
  candidates: [
    { syntax: 'skill:react', description: 'only in their skills' },
    { syntax: 'title:"team lead"', description: 'in their headline or current role' },
    { syntax: 'company:tcs', description: 'their current company or work history' },
    { syntax: '-company:wipro', description: 'leave out people from there' },
    { syntax: 'education:iit', description: 'in their education' },
  ],
  companies: [
    { syntax: 'industry:fintech', description: 'only in the industry' },
    { syntax: 'city:pune', description: 'where they are based' },
    { syntax: 'tech:react', description: 'in their tech stack' },
  ],
};

interface Props {
  /**
   * Hide the help icon entirely (returns null). Used by callers that
   * render this popover absolutely-positioned on top of the SearchBar
   * input — when the user has typed text, SearchBar shows its own
   * clear (×) button in the same slot, and both icons overlap.
   * Toggling `hidden` based on the keyword field's empty state makes
   * the help icon yield to the clear button without changing layout.
   */
  hidden?: boolean;
  /** Which search the field examples are for */
  surface?: SyntaxSurface;
}

export default function KeywordSyntaxHelp({ hidden = false, surface = 'jobs' }: Props = {}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useClickOutside(menuRef, () => setOpen(false), open);

  if (hidden) return null;

  const examples = [...COMMON, ...FIELDS[surface]];

  return (
    <div ref={menuRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Search syntax help"
        aria-expanded={open}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
      >
        <HelpCircle className="h-4 w-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Search syntax help"
          // The icon sits at the right end of a full-width field on a phone:
          // the cap keeps the panel's left edge on the screen
          className="animate-scale-in absolute top-full right-0 z-50 mt-2 w-80 max-w-[calc(100vw-4rem)] rounded-xl border border-[var(--border)] bg-white p-4 shadow-lg"
        >
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[var(--text)]">Search syntax</h4>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ul className="space-y-2">
            {examples.map((ex) => (
              <li key={ex.syntax} className="flex items-start gap-2">
                <code className="shrink-0 rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 font-mono text-xs text-[var(--text)]">
                  {ex.syntax}
                </code>
                <span className="text-xs text-[var(--text-muted)]">{ex.description}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-[var(--text-muted)]">
            Typos are forgiven and short forms work (sr, mgr, js, wfh). When nothing matches, the
            closest spelling is searched and the results say so.
          </p>
          {surface !== 'companies' && (
            <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
              You can also use the AND/OR toggle inside each filter group for multi-select fields.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
