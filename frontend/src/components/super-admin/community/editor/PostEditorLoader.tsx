'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import { ROUTES } from '@/constants/routes';
import { errorMessage } from '@/lib/api';
import { blankContent } from '@/lib/community/post-content';
import type { CommunityPostType } from '@/lib/community/types';
import { communityAdmin } from '@/services/community-admin.service';
import type { ApiError } from '@/types/api';
import { useNavParent } from '@/components/layout/nav-parent';
import { LISTS } from '../BackToList';
import { COMMUNITY_KEYS } from '../keys';
import PostEditor from './PostEditor';
import { startFrom } from './use-post-editor';

/**
 * Opens a post in the editor (docs/community-feed/PLAN.md 6.2): one that's
 * saved, or a new one under the id in its address. After a reload, that id
 * finds the saved draft, or this browser's copy if it never reached the
 * server.
 */
export default function PostEditorLoader({
  id,
  startAs,
}: {
  id: string;
  /** For Create Post: what a post with nothing saved yet starts as */
  startAs?: CommunityPostType;
}) {
  const router = useRouter();

  const editor = useQuery({
    queryKey: COMMUNITY_KEYS.editor,
    queryFn: communityAdmin.editor,
    staleTime: 60_000,
  });
  const post = useQuery({
    // Read afresh each time it's opened, then left alone while it's edited
    queryKey: [...COMMUNITY_KEYS.post(id), 'to-edit'],
    queryFn: () =>
      communityAdmin.post(id).catch((err: ApiError) => {
        if (startAs && err.code === 'COMMUNITY_POST_NOT_FOUND') return null;
        throw err;
      }),
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // It has been posted or scheduled since: that's edited on its own page
  const moved = startAs !== undefined && Boolean(post.data && post.data.status !== 'DRAFT');
  useEffect(() => {
    if (moved) router.replace(ROUTES.SUPER_ADMIN.COMMUNITY.EDIT(id));
  }, [moved, id, router]);

  // Its edit page is under the list it's in in the sidebar (Create Post's
  // own address has an item)
  useNavParent(startAs === undefined && post.data ? LISTS[post.data.status].href : null);

  const error = editor.error ?? post.error;
  if (error && (!editor.data || post.data === undefined)) {
    const gone = (error as unknown as ApiError).code === 'COMMUNITY_POST_NOT_FOUND';
    return (
      <Card className="mx-auto w-full max-w-lg">
        <div className="space-y-4" role="alert">
          <h1 className="text-lg font-semibold text-[var(--text)]">
            {gone ? 'This post was deleted' : 'This couldn’t be opened'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {errorMessage(error, 'Check your connection, then try again.')}
          </p>
          <div className="flex flex-wrap gap-2">
            {!gone && (
              <Button
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={() => {
                  void editor.refetch();
                  void post.refetch();
                }}
              >
                Try again
              </Button>
            )}
            <Link
              href={ROUTES.SUPER_ADMIN.COMMUNITY.DRAFTS}
              className={buttonVariants({ variant: 'outline' })}
            >
              Go to Drafts
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  if (!editor.data || post.data === undefined || moved) {
    return (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_25rem]" role="status">
        <span className="sr-only">Opening the post</span>
        <div className="space-y-4">
          <Skeleton variant="rect" height={48} />
          <Skeleton variant="rect" height={96} />
          <Skeleton variant="rect" height={280} />
        </div>
        <div className="hidden xl:block">
          <Skeleton variant="rect" height={440} />
        </div>
      </div>
    );
  }

  const { setup, publishers } = editor.data;
  return (
    <PostEditor
      start={
        post.data
          ? startFrom(post.data)
          : {
              id,
              content: blankContent(startAs ?? 'SOCIAL'),
              media: {},
              state: null,
              savedBy: null,
            }
      }
      setup={setup}
      publishers={publishers}
      canEdit={post.data ? post.data.canEdit : true}
      pollLocked={Boolean(post.data?.poll && post.data.poll.voters > 0)}
    />
  );
}
