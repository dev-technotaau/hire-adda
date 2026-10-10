import type { AxiosRequestConfig } from 'axios';
import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse } from '@/types/api';
import type { ReauthMethod, ReauthProof, Session } from '@/types/auth';

/**
 * For the confirmation calls: a 429 there is a lockout to show at once, not a
 * blip for the API client to wait out and retry (it would wait the limiter's
 * Retry-After, up to 15 minutes, with the dialog spinning).
 */
const NO_RATE_LIMIT_RETRY = { _rateLimitRetry: true } as AxiosRequestConfig;

export const sessionService = {
  async listSessions(): Promise<ApiResponse<Session[]>> {
    const res = await api.get(API.SESSIONS.LIST);
    const data = res.data as ApiResponse<Session[]>;
    // Map backend field names to UI-friendly aliases
    const currentSessionId =
      typeof document !== 'undefined'
        ? document.cookie.match(/ha_session_id=([^;]+)/)?.[1] || null
        : null;
    if (data.data) {
      data.data = data.data.map((session) => ({
        ...session,
        deviceInfo: session.userAgent || session.deviceInfo || null,
        lastActive: session.lastSeenAt || session.lastActive || session.createdAt,
        isCurrent: session.id === currentSessionId,
      }));
    }
    return data;
  },

  async revokeSession(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SESSIONS.REVOKE(id));
    return res.data;
  },

  /** Ends every other session; needs the password or a verification code. */
  async revokeAllSessions(proof: ReauthProof): Promise<ApiResponse<null>> {
    const res = await api.delete(API.SESSIONS.REVOKE_ALL, { ...NO_RATE_LIMIT_RETRY, data: proof });
    return res.data;
  },

  /** How the user can confirm it's them before revoking their other sessions. */
  async getReauthMethods(): Promise<ApiResponse<{ methods: ReauthMethod[] }>> {
    const res = await api.get(API.SESSIONS.REAUTH);
    return res.data;
  },

  /** Email a confirmation code (accounts with no password and no two-factor). */
  async sendReauthEmailCode(): Promise<ApiResponse<null>> {
    const res = await api.post(API.SESSIONS.REAUTH_EMAIL_CODE, undefined, NO_RATE_LIMIT_RETRY);
    return res.data;
  },
};
