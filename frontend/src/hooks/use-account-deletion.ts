'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { showToast } from '@/components/ui/Toast';
import { QUERY_KEYS } from '@/constants/config';
import { accountService } from '@/services/account.service';
import { useAuthStore } from '@/store/auth.store';
import type { ApiError } from '@/types/api';

/** What deleting the account does, and where a request stands. */
export function useAccountDeletion(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.AUTH.DELETION,
    queryFn: () => accountService.getDeletion(),
    enabled,
    staleTime: 60_000,
  });
}

/** "Keep my account", from the dashboard's banner or from Settings: both follow at once. */
export function useKeepAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => accountService.keepAccount(),
    onSuccess: async () => {
      const { user, setUser } = useAuthStore.getState();
      if (user) setUser({ ...user, deletionRequestedAt: null });
      showToast.success('Your account stays.');
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.AUTH.DELETION });
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || 'Could not keep your account.');
    },
  });
}
