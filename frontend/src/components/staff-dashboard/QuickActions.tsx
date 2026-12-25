import Link from 'next/link';
import { Download, Mail, Megaphone, PlusCircle, type LucideIcon } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';

interface Action {
  label: string;
  href: string;
  /** What making it needs: seeing the list isn't enough */
  permission: string;
  icon: LucideIcon | 'whatsapp';
}

export const ACTIONS: Action[] = [
  {
    label: 'Post a job',
    href: ROUTES.SUPER_ADMIN.JOB_NEW,
    permission: PERM.JOBS_AUTHOR_CREATE,
    icon: PlusCircle,
  },
  {
    label: 'Community post',
    href: ROUTES.SUPER_ADMIN.COMMUNITY.NEW,
    permission: PERM.COMMUNITY_POSTS_CREATE,
    icon: Megaphone,
  },
  {
    label: 'Email campaign',
    href: ROUTES.SUPER_ADMIN.EMAIL_CAMPAIGN_NEW,
    permission: 'email.campaigns.create',
    icon: Mail,
  },
  {
    label: 'WhatsApp campaign',
    href: ROUTES.SUPER_ADMIN.WHATSAPP_CAMPAIGN_NEW,
    permission: 'whatsapp.campaigns.create',
    icon: 'whatsapp',
  },
  {
    label: 'Export a report',
    href: ROUTES.ADMIN.REPORTS,
    permission: PERM.REPORTS_VIEW,
    icon: Download,
  },
];

/** What staff come to make; every other page is in the menu beside it */
export default function QuickActions({ can }: { can: (permission: string) => boolean }) {
  const mine = ACTIONS.filter((a) => can(a.permission));
  if (mine.length === 0) return null;
  return (
    <nav aria-label="Quick actions">
      <ul className="flex flex-wrap gap-2">
        {mine.map(({ label, href, icon: Icon }) => (
          <li key={label}>
            <Link
              href={href}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--bg-secondary)]"
            >
              {Icon === 'whatsapp' ? (
                <BrandIcon name="whatsapp" className="h-4 w-4" />
              ) : (
                <Icon className="text-primary h-4 w-4" aria-hidden="true" />
              )}
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
