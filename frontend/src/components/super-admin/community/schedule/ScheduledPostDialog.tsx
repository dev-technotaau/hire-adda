'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarClock, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { communityAdmin } from '@/services/community-admin.service';
import { COMMUNITY_KEYS } from '../keys';
import StaffPostCard from '../lists/StaffPostCard';
import type { PostActions } from '../lists/use-post-actions';

/** A post opened from the calendar, with everything its card on the list can do. */
export default function ScheduledPostDialog({
  id,
  number,
  actions,
  onClose,
}: {
  id: string;
  number: number;
  /** Starting one closes this window: the action has its own */
  actions: PostActions;
  onClose: () => void;
}) {
  const { can } = usePermissions();
  const {
    data: post,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: COMMUNITY_KEYS.post(id),
    queryFn: () => communityAdmin.post(id),
    staleTime: 0,
    retry: 1,
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={postNumber(number)}
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {post?.status === 'SCHEDULED' && can(PERM.COMMUNITY_POSTS_PUBLISH) && (
            <Button
              leftIcon={<CalendarClock className="h-4 w-4" />}
              onClick={() =>
                actions.start('reschedule', { status: post.status, ids: [id], rows: [post] })
              }
            >
              Change time
            </Button>
          )}
        </div>
      }
    >
      {isLoading ? (
        <div role="status" aria-label="Opening the post">
          <Skeleton variant="rect" height={240} />
        </div>
      ) : !post ? (
        <div role="alert" className="space-y-3 text-sm text-[var(--text-secondary)]">
          <p>{errorMessage(error, 'This post couldn’t be opened.')}</p>
          <Button
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      ) : (
        <StaffPostCard row={post} actions={actions} selected={false} />
      )}
    </Modal>
  );
}
