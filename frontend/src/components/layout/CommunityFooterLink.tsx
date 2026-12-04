'use client';

import Link from 'next/link';
import { useCommunityOn } from '@/components/community/CommunitySwitch';
import Tooltip from '@/components/ui/Tooltip';
import { ROUTES } from '@/constants/routes';

/** The footer's link to the community feed, only while it's on (docs/community-feed/PLAN.md D14, D17) */
export default function CommunityFooterLink() {
  if (!useCommunityOn()) return null;
  return (
    <li>
      <Tooltip content="Go to Community Feed">
        <Link
          href={ROUTES.PUBLIC.COMMUNITY}
          className="hover:text-primary text-sm text-[var(--text-secondary)] transition-colors"
        >
          Community Feed
        </Link>
      </Tooltip>
    </li>
  );
}
