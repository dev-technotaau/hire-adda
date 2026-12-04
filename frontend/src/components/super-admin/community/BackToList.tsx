'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useListHref } from '@/hooks/use-url-state';
import type { PostStatus } from '@/types/community-admin';

/** The list each post is in */
export const LISTS: Record<PostStatus, { name: string; href: string }> = {
  DRAFT: { name: 'Drafts', href: ROUTES.SUPER_ADMIN.COMMUNITY.DRAFTS },
  SCHEDULED: { name: 'Scheduled', href: ROUTES.SUPER_ADMIN.COMMUNITY.SCHEDULED },
  PUBLISHED: { name: 'Feed', href: ROUTES.SUPER_ADMIN.COMMUNITY.FEED },
  ARCHIVED: { name: 'Archive', href: ROUTES.SUPER_ADMIN.COMMUNITY.ARCHIVE },
  TRASHED: { name: 'Trash', href: ROUTES.SUPER_ADMIN.COMMUNITY.TRASH },
};

/** Back to a post's list, as it was left. Someone who only writes posts can open just Drafts. */
export default function BackToList({ status }: { status: PostStatus }) {
  const { can } = usePermissions();
  const { name, href } = LISTS[status];
  const back = useListHref(href);
  const canOpen =
    can(PERM.COMMUNITY_POSTS_VIEW) || (status === 'DRAFT' && can(PERM.COMMUNITY_POSTS_CREATE));
  if (!canOpen) return null;
  return (
    <Link
      href={back}
      className="text-primary focus-visible:ring-primary/50 inline-flex min-h-9 items-center gap-1 rounded-sm text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
    >
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" /> Back to {name}
    </Link>
  );
}
