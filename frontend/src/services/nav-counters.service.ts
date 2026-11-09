import api from '@/lib/api';
import type { ApiResponse } from '@/types/api';
import type { NavCountersPayload } from '@/types/nav-counters';

/** The dashboard sidebar's counters for the signed-in user (backend nav-counters.service). */
export const navCountersService = {
  async get(): Promise<NavCountersPayload> {
    const res = await api.get<ApiResponse<NavCountersPayload>>('/nav/counters');
    return res.data.data;
  },
};
