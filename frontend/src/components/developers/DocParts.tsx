import type { ReactNode } from 'react';

/**
 * Building blocks of the public developer pages (/developers/webhooks,
 * /developers/api), 11 Nov 2026: code, field tables and sections in the
 * look of /employers/feeds.
 */

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    <div className="mt-3">
      {label && <p className="mb-1 text-xs font-medium text-[var(--text-muted)]">{label}</p>}
      <pre className="overflow-x-auto rounded-lg bg-[var(--bg-secondary)] p-4 text-xs leading-relaxed text-[var(--text)] sm:text-sm">
        {children}
      </pre>
    </div>
  );
}

export function FieldTable({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
          {rows.map(([field, meaning]) => (
            <tr key={field}>
              <td className="py-2 pr-4 align-top font-mono text-xs whitespace-nowrap text-[var(--text)]">
                {field}
              </td>
              <td className="py-2">{meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl font-semibold text-[var(--text)]">{title}</h2>
      <div className="mt-3 space-y-3 text-[var(--text-secondary)]">{children}</div>
    </section>
  );
}

export function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="pt-3 font-semibold text-[var(--text)]">{children}</h3>;
}

export function Contents({ items }: { items: Array<[string, string]> }) {
  return (
    <nav aria-label="On this page" className="rounded-xl border border-[var(--border)] p-5">
      <p className="text-sm font-semibold text-[var(--text)]">On this page</p>
      <ol className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
        {items.map(([id, label]) => (
          <li key={id}>
            <a href={`#${id}`} className="text-primary hover:underline">
              {label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
