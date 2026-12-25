import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse } from '@/types/api';
import type {
  DeadLetterPage,
  EventKind,
  FailedJob,
  LatestActivity,
  PeriodDays,
  RecentEvent,
  StaffDashboardData,
  SystemReport,
} from '@/types/staff-dashboard';

/** The dashboard super admins and admins land on, each part by permission. */
export const staffDashboardService = {
  async get(days: PeriodDays): Promise<StaffDashboardData> {
    const res = await api.get<ApiResponse<StaffDashboardData>>(API.ADMIN.DASHBOARD, {
      params: { days },
    });
    return res.data.data;
  },

  /** What people did last, by name: each look is an audit entry, so it isn't polled. */
  async latest(): Promise<LatestActivity> {
    const res = await api.get<ApiResponse<LatestActivity>>(API.ADMIN.DASHBOARD_LATEST);
    return res.data.data;
  },
};

/** A replay's time, with its zone, and the kinds of event (none: all) */
export interface ReplayChoice {
  startTime: string;
  endTime: string;
  eventTypes: string[];
}

/** The System page: super admins only. */
export const systemService = {
  async report(): Promise<SystemReport> {
    const res = await api.get<ApiResponse<SystemReport>>(API.ADMIN.SYSTEM);
    return res.data.data;
  },

  /** A queue's latest failures, and why. */
  async queueFailures(queue: string): Promise<FailedJob[]> {
    const res = await api.get<ApiResponse<FailedJob[]>>(API.ADMIN.SYSTEM_QUEUE_FAILED(queue));
    return res.data.data;
  },
  async retryJob(queue: string, jobId: string): Promise<void> {
    await api.post(API.ADMIN.SYSTEM_QUEUE_RETRY(queue, jobId));
  },

  async recentEvents(limit = 15): Promise<RecentEvent[]> {
    const res = await api.get<ApiResponse<RecentEvent[]>>(API.ADMIN.KAFKA_EVENTS, {
      params: { limit },
    });
    return res.data.data;
  },

  /** Events that couldn't be handled: those waiting, or those replayed. */
  async deadLetters(page: number, limit: number, replayed: boolean): Promise<DeadLetterPage> {
    const res = await api.get<ApiResponse<DeadLetterPage>>(API.ADMIN.KAFKA_DLQ, {
      params: { page, limit, replayed: String(replayed) },
    });
    return res.data.data;
  },
  async replayDeadLetter(id: string): Promise<void> {
    await api.post(API.ADMIN.KAFKA_DLQ_REPLAY(id));
  },
  async dismissDeadLetter(id: string): Promise<void> {
    await api.delete(API.ADMIN.KAFKA_DLQ_ITEM(id));
  },

  /** The kinds of event kept for a replay, and since when. */
  async keptEvents(): Promise<{ since: string | null; kinds: EventKind[] }> {
    const res = await api.get<ApiResponse<{ since: string | null; kinds: EventKind[] }>>(
      API.ADMIN.KAFKA_REPLAY,
    );
    return res.data.data;
  },
  /** How many events a replay would publish. */
  async replayPreview(
    choice: ReplayChoice,
  ): Promise<{ total: number; limit: number; kinds: EventKind[] }> {
    const res = await api.get<ApiResponse<{ total: number; limit: number; kinds: EventKind[] }>>(
      API.ADMIN.KAFKA_REPLAY_PREVIEW,
      {
        params: {
          startTime: choice.startTime,
          endTime: choice.endTime,
          ...(choice.eventTypes.length ? { eventTypes: choice.eventTypes.join(',') } : {}),
        },
      },
    );
    return res.data.data;
  },
  async replay(choice: ReplayChoice): Promise<{ replayed: number; errors: number; left: number }> {
    const res = await api.post<ApiResponse<{ replayed: number; errors: number; left: number }>>(
      API.ADMIN.KAFKA_REPLAY,
      {
        startTime: choice.startTime,
        endTime: choice.endTime,
        ...(choice.eventTypes.length ? { eventTypes: choice.eventTypes } : {}),
      },
    );
    return res.data.data;
  },
};
