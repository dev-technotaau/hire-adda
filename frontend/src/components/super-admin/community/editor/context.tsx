'use client';

import { createContext, use, useEffect, useId, useRef, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '@/lib/utils';
import { parentPath } from '@/lib/community/post-content';
import type {
  EditorSetup,
  MediaView,
  PostContent,
  PostIssue,
  RequirementContent,
  RoleContent,
  SavedPublisher,
} from '@/types/community-admin';
import type { Uploads } from './use-uploads';

/** What every field of the post editor works with. */
export interface EditorContextValue {
  content: PostContent;
  change: (make: Partial<PostContent> | ((content: PostContent) => PostContent)) => void;
  media: Record<string, MediaView>;
  addMedia: (view: MediaView) => void;
  uploads: Uploads;
  setup: EditorSetup;
  publishers: SavedPublisher[];
  /** Someone else is editing it, or it changed since it was opened */
  readOnly: boolean;
  /** People have voted: its question and options can't change */
  pollLocked: boolean;
  /** Fields that smart fill filled in, for staff to check */
  filled: ReadonlySet<string>;
  /** Shown beside their fields once staff have tried to post */
  issues: PostIssue[];
}

const EditorContext = createContext<EditorContextValue | null>(null);

export const EditorProvider = EditorContext.Provider;

export function useEditorContext(): EditorContextValue {
  const value = use(EditorContext);
  if (!value) throw new Error('Post editor fields need an EditorProvider');
  return value;
}

/** A requirement's own part, and how to change it. */
export function useRequirement() {
  const { content, change } = useEditorContext();
  const requirement = content.requirement as RequirementContent;
  const changeRequirement = (
    make: Partial<RequirementContent> | ((r: RequirementContent) => RequirementContent),
  ) =>
    change((c) =>
      c.requirement
        ? {
            ...c,
            requirement:
              typeof make === 'function' ? make(c.requirement) : { ...c.requirement, ...make },
          }
        : c,
    );
  const changeRole = (index: number, make: Partial<RoleContent>) =>
    changeRequirement((r) => ({
      ...r,
      roles: r.roles.map((role, i) => (i === index ? { ...role, ...make } : role)),
    }));
  return { requirement, changeRequirement, changeRole };
}

/**
 * A field, or a group of them: where an issue's "go to it" lands, with the
 * issue's message. `path` is the part of the post it's for, as the checks
 * name it. Once smart fill has filled it in, it's marked to check until
 * it's changed.
 */
export function Field({
  path,
  children,
  className,
  quiet = false,
}: {
  path: string;
  children: ReactNode;
  className?: string;
  /** The control shows its own message */
  quiet?: boolean;
}) {
  const { issues, filled } = useEditorContext();
  const id = useId();
  const issue = issues.find((i) => i.field === path);
  const check = filled.has(path);
  return (
    <div
      data-post-field={path}
      role="group"
      aria-describedby={issue && !quiet ? id : undefined}
      className={cn(
        'min-w-0 scroll-mt-32',
        // The box is drawn inside the field's own space (4 Dec 2026). It used to
        // reach 6px past it on every side (-m-1.5), so two marked fields 12px
        // apart (Responsibilities, Requirements) overlapped, and a marked one
        // touched the row below or the field beside it
        check && 'rounded-lg bg-amber-50 p-2 ring-1 ring-amber-300',
        className,
      )}
    >
      {check && (
        <p className="mb-1 text-xs font-semibold text-amber-800">Filled in for you: check this</p>
      )}
      {children}
      {issue && !quiet && (
        <p id={id} role="alert" className="text-error mt-1 text-sm">
          {issue.message}
        </p>
      )}
    </div>
  );
}

/** The message for a field that shows its own. */
export function useIssue(path: string): string | undefined {
  return useEditorContext().issues.find((i) => i.field === path)?.message;
}

const REVEAL = 'community:reveal-field';

/**
 * Open a closed part of the form when someone is taken to a field inside it.
 * `part` is its path ("requirement.roles.0").
 */
export function useReveal(part: string, open: () => void): void {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const reveal = (e: Event) => {
      const path = (e as CustomEvent<string>).detail;
      // Straight away, so the field is on the page to go to
      if (path === part || path.startsWith(`${part}.`)) flushSync(() => latest.current());
    };
    window.addEventListener(REVEAL, reveal);
    return () => window.removeEventListener(REVEAL, reveal);
  }, [part]);
}

const FOCUSABLE =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"], button:not([disabled]), select:not([disabled])';

/**
 * Take staff to a field: open the part it's in, scroll to it and put the
 * cursor in it. One that isn't on the page goes to what it's part of.
 */
export function goToField(path: string): boolean {
  window.dispatchEvent(new CustomEvent(REVEAL, { detail: path }));
  for (let at: string | null = path; at; at = parentPath(at)) {
    const field = document.querySelector<HTMLElement>(`[data-post-field="${CSS.escape(at)}"]`);
    if (!field) continue;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    field.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    field.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    return true;
  }
  return false;
}

/** A titled part of the form */
export function Section({
  title,
  about,
  action,
  children,
  className,
}: {
  title: string;
  about?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'min-w-0 rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm sm:p-5',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold text-[var(--text)]">
            {title}
          </h2>
          {about && <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{about}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
