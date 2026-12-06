import IntentLink from '@/components/common/IntentLink';
import type { LinkGroup } from '@/lib/site-lists';

/**
 * Groups of links under a heading each, as chips (5 Dec 2026): a landing
 * page's related searches, a company landing's neighbours, the "Browse"
 * blocks on /jobs, /companies and the homepage. A server component, outside
 * any <Suspense>, so the links are in the page's HTML for every crawler.
 * Nothing at all without a link. Each loads its page ahead only once someone
 * is about to use it (IntentLink), not as the list scrolls into view.
 */
export default function LinkGroupsNav({
  label,
  groups,
}: {
  /** The nav's accessible name ("Related job searches", "Browse jobs") */
  label: string;
  groups: LinkGroup[];
}) {
  const shown = groups.filter((group) => group.links.length > 0);
  if (shown.length === 0) return null;
  return (
    <nav aria-label={label} className="border-t border-[var(--border)] bg-white">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {shown.map((group) => (
          <div key={group.heading}>
            <h2 className="text-lg font-semibold text-[var(--text)]">{group.heading}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {group.links.map((link) => (
                <li key={link.href}>
                  <IntentLink
                    href={link.href}
                    className="inline-flex rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:text-[var(--primary)]"
                  >
                    {link.label}
                  </IntentLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
