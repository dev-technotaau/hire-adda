'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, LogOut, Monitor } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import { QUERY_KEYS } from '@/constants/config';
import { formatDate } from '@/lib/utils';
import type { ApiError } from '@/types/api';

interface UserSessionsCardProps {
  userId: string;
  /** May end this user's sessions; otherwise the list is read-only. */
  canRevoke: boolean;
}

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown Device';
  if (userAgent.includes('Edg')) return 'Edge';
  if (userAgent.includes('Chrome')) return 'Chrome';
  if (userAgent.includes('Firefox')) return 'Firefox';
  if (userAgent.includes('Safari')) return 'Safari';
  return userAgent.slice(0, 40);
}

/**
 * A user's active sessions, for an admin allowed to see them: end one, or all
 * of them. The admin isn't asked for the user's password or a code (that
 * check proves the account owner); the sessions permission covers this.
 */
export default function UserSessionsCard({ userId, canRevoke }: UserSessionsCardProps) {
  const queryClient = useQueryClient();
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId),
    queryFn: () => adminService.getUserSessions(userId),
  });
  const sessions = data?.data ?? [];

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SUPER_ADMIN.USER_SESSIONS(userId) });

  const revokeAll = useMutation({
    mutationFn: () => adminService.revokeUserSessions(userId),
    onSuccess: () => {
      setConfirmAll(false);
      showToast.success('All sessions revoked');
      void refresh();
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || 'Failed to revoke sessions');
    },
  });

  const revokeOne = async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await adminService.revokeUserSession(userId, sessionId);
      showToast.success('Session revoked');
      void refresh();
    } catch (err) {
      showToast.error((err as ApiError).message || 'Failed to revoke session');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <>
      <Card
        header={
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[var(--text)]">Active Sessions</h2>
            {canRevoke && sessions.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<LogOut className="h-4 w-4" />}
                onClick={() => setConfirmAll(true)}
                isLoading={revokeAll.isPending}
                tooltip="Sign this user out on every device"
              >
                Revoke All
              </Button>
            )}
          </div>
        }
      >
        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} variant="rect" height={48} />
            ))}
          </div>
        ) : sessions.length > 0 ? (
          <div className="space-y-3">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-tertiary)]">
                    <Monitor className="h-4 w-4 text-[var(--text-muted)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text)]">
                      {deviceLabel(session.userAgent)}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-muted)]">
                      <Globe className="h-3 w-3" />
                      <span>{session.ipAddress || 'Unknown IP'}</span>
                      <span className="text-[var(--border)]">|</span>
                      <span>Created {formatDate(session.createdAt)}</span>
                      {session.lastSeenAt && (
                        <>
                          <span className="text-[var(--border)]">|</span>
                          <span>Last seen {formatDate(session.lastSeenAt)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                {canRevoke && (
                  <Button
                    variant="ghost"
                    size="sm"
                    isLoading={revokingId === session.id}
                    onClick={() => void revokeOne(session.id)}
                    className="shrink-0 text-[var(--error)] hover:bg-[var(--error-light)] hover:text-[var(--error)]"
                    tooltip="Sign this device out"
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-sm text-[var(--text-muted)]">No active sessions.</p>
        )}
      </Card>

      <ConfirmDialog
        isOpen={confirmAll}
        onClose={() => setConfirmAll(false)}
        onConfirm={() => revokeAll.mutate()}
        title="Revoke All Sessions"
        message="This signs the user out on every device immediately."
        confirmLabel="Revoke All"
        isLoading={revokeAll.isPending}
      />
    </>
  );
}
