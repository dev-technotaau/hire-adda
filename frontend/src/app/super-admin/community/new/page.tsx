'use client';

/**
 * Create Post (docs/community-feed/PLAN.md 6.2). The new post's id is in the
 * address from the start, so a reload opens the same draft.
 */

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import PostEditorLoader from '@/components/super-admin/community/editor/PostEditorLoader';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function NewPost() {
  const router = useRouter();
  const params = useSearchParams();
  const draft = params.get('draft') ?? '';
  const type = params.get('type') === 'requirement' ? 'REQUIREMENT' : 'SOCIAL';
  const ready = ID.test(draft);

  useEffect(() => {
    if (ready) return;
    const next = new URLSearchParams({ draft: crypto.randomUUID() });
    if (type === 'REQUIREMENT') next.set('type', 'requirement');
    router.replace(`${ROUTES.SUPER_ADMIN.COMMUNITY.NEW}?${next}`);
  }, [ready, router, type]);

  // A different draft is a different post: nothing carries over
  return ready ? <PostEditorLoader key={draft} id={draft} startAs={type} /> : null;
}

export default function CreatePostPage() {
  return (
    <DashboardLayout
      fitScreen
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.COMMUNITY_POSTS_CREATE}
    >
      <Suspense>
        <NewPost />
      </Suspense>
    </DashboardLayout>
  );
}
