import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import type { ApiError } from '@/types/api';
import { useMaintenanceStore } from '@/store/maintenance.store';
import { broadcastLogout } from '@/lib/auth-channel';
import { forceLogout, setAuthNotice } from '@/lib/force-logout';
import { loginPathFor } from '@/lib/login-path';
import { useAuthStore } from '@/store/auth.store';

/** Raw error body shape returned by the backend — supports both legacy and new formats */
interface RawErrorBody {
  status?: string;
  message?: string;
  error?: {
    message?: string;
    code?: string;
    requestId?: string;
    details?: unknown;
    estimatedReturnTime?: string;
  };
  errors?: Record<string, string[]> | unknown;
}

/**
 * Axios instance for all API calls.
 * Routes through the BFF proxy (/api/proxy) which attaches httpOnly cookie tokens.
 * Cookies are sent automatically via withCredentials.
 */
const api = axios.create({
  baseURL: '/api/proxy',
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// CSRF token management (stored in memory only — never localStorage)
let csrfToken: string | null = null;
let csrfFetchPromise: Promise<string | null> | null = null;
const MUTATION_METHODS = ['post', 'put', 'patch', 'delete'];

async function fetchCsrfToken(): Promise<string | null> {
  try {
    // Fetch CSRF token via BFF route (proxies to backend's /api/csrf-token)
    const { data } = await axios.get('/api/csrf-token', {
      withCredentials: true,
    });
    csrfToken = data.csrfToken;
    return csrfToken;
  } catch {
    return null;
  }
}

async function ensureCsrfToken(): Promise<string | null> {
  if (csrfToken) return csrfToken;
  if (!csrfFetchPromise) {
    csrfFetchPromise = fetchCsrfToken().finally(() => {
      csrfFetchPromise = null;
    });
  }
  return csrfFetchPromise;
}

// Request interceptor: attach CSRF token on mutations (no more Bearer token — BFF handles it)
api.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    if (config.method && MUTATION_METHODS.includes(config.method.toLowerCase())) {
      const csrf = await ensureCsrfToken();
      if (csrf && config.headers) {
        config.headers['x-csrf-token'] = csrf;
      }
    }

    return config;
  },
  (error) => Promise.reject(error),
);

// Response interceptor: handle error codes
// NOTE: 401 refresh is now handled server-side by the BFF proxy.
// If we still get a 401, the refresh also failed → session is dead.
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError>) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _rateLimitRetry?: boolean;
      _csrfRetry?: boolean;
      _authRetry?: boolean;
    };

    // A request for a file (responseType 'blob') gets its error body as a Blob:
    // read it, so the server's message and code reach the page (and the checks
    // below) as any other error's do. A file that isn't there said only "An
    // unexpected error occurred" (19 Nov 2026).
    const body: unknown = error.response?.data;
    if (typeof Blob !== 'undefined' && body instanceof Blob && /json/i.test(body.type)) {
      try {
        (error.response as { data: unknown }).data = JSON.parse(await body.text());
      } catch {
        // Not JSON after all: left as it came
      }
    }

    // Handle 403 CSRF token mismatch — re-fetch token and retry once
    if (error.response?.status === 403 && !originalRequest._csrfRetry) {
      const errorData = error.response.data as RawErrorBody;
      const isCsrfError =
        errorData?.error?.code === 'EBADCSRFTOKEN' ||
        errorData?.message?.toLowerCase().includes('csrf');
      if (isCsrfError) {
        originalRequest._csrfRetry = true;
        csrfToken = null;
        const newToken = await fetchCsrfToken();
        if (newToken && originalRequest.headers) {
          originalRequest.headers['x-csrf-token'] = newToken;
        }
        return api(originalRequest);
      }
    }

    // Suspended or deactivated while signed in: sign out properly, with the reason.
    if (error.response?.status === 403) {
      const code = (error.response.data as RawErrorBody)?.error?.code;
      if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_DEACTIVATED') {
        void forceLogout(
          code === 'ACCOUNT_SUSPENDED' ? 'account_suspended' : 'account_deactivated',
        );
      }
    }

    // Handle 429 Too Many Requests — wait and retry once
    if (error.response?.status === 429 && !originalRequest._rateLimitRetry) {
      originalRequest._rateLimitRetry = true;
      const retryAfter = Number(error.response.headers['retry-after']) || 5;
      await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000));
      return api(originalRequest);
    }

    // Handle 503 Service Unavailable — maintenance mode
    if (error.response?.status === 503) {
      const errorData = error.response.data as RawErrorBody;
      if (errorData?.error?.code === 'MAINTENANCE_MODE') {
        useMaintenanceStore
          .getState()
          .setMaintenanceMode(
            true,
            errorData?.error?.message,
            errorData?.error?.estimatedReturnTime,
          );
      }
      return Promise.reject(transformError(error));
    }

    // 401 after BFF already tried refresh — retry once before giving up.
    // During rolling restarts, the first 401 may be transient (pod switchover).
    if (error.response?.status === 401) {
      if (!originalRequest._authRetry) {
        originalRequest._authRetry = true;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return api(originalRequest);
      }
      // Second 401 → session is truly dead
      axios.post('/api/auth/logout', {}, { withCredentials: true }).catch(() => {});
      broadcastLogout();
      redirectToLogin();
    }

    return Promise.reject(transformError(error));
  },
);

export function transformError(error: AxiosError<ApiError>): ApiError {
  if (error.response?.data) {
    const data = error.response.data as RawErrorBody;
    const message = data.error?.message || data.message || 'An unexpected error occurred';
    const code = data.error?.code;
    const requestId = data.error?.requestId;

    return {
      status: (data.status as ApiError['status']) || 'error',
      message,
      statusCode: error.response.status,
      errors: data.errors || data.error?.details,
      // Also surfaced under its own key. `errors` is the field-validation
      // channel and callers destructure it as such; the admin concurrency
      // layer needs the structured conflict payload (holder / expected
      // version) without having to guess which of the two it landed in.
      ...(data.error?.details !== undefined && { details: data.error.details }),
      ...(code && { code }),
      ...(requestId && { requestId }),
    };
  }

  if (error.code === 'ECONNABORTED') {
    return { status: 'error', message: 'Request timed out. Please try again.', statusCode: 408 };
  }

  if (!error.response) {
    return {
      status: 'error',
      message: 'Network error. Please check your connection.',
      statusCode: 0,
    };
  }

  return {
    status: 'error',
    message: 'An unexpected error occurred',
    statusCode: error.response?.status || 500,
  };
}

const protectedPrefixes = ['/candidate', '/employer', '/admin', '/super-admin', '/notifications'];

let redirectPending = false;

// Reset redirect guard when page is restored from bfcache (browser back button)
if (typeof window !== 'undefined') {
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) redirectPending = false;
  });
}

function redirectToLogin() {
  if (typeof window === 'undefined' || redirectPending) return;

  const path = window.location.pathname;
  // Whole path segments: `/employer` is the dashboard, `/employers/*` is public.
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  const isProtected = protectedPrefixes.some(under);

  if (isProtected && !path.startsWith('/auth/') && !path.startsWith('/portal/')) {
    redirectPending = true;
    setAuthNotice('expired');
    // The sign-in for the page they were on: a candidate's or an employer's own, the
    // staff portal, else the chooser (5 Dec 2026; it was the chooser for all but staff)
    // Back to the whole address: its tab and filters with it
    const loginUrl = loginPathFor(path);
    const back = `${path}${window.location.search}`;
    window.location.href = `${loginUrl}?redirect=${encodeURIComponent(back)}`;
  } else if (!isProtected) {
    // A public page stays as it is, for a visitor: the other tabs hear of the
    // sign-out (broadcastLogout), this one doesn't, and its buttons went on
    // as if signed in (23 Dec 2026)
    useAuthStore.getState().logout();
  }
}

/**
 * The message worth SHOWING for a failed request.
 *
 * The validation middleware answers every bad field with the same top-level
 * "Validation failed" and puts the specific reason — "String must contain at
 * most 4096 character(s)" — in `errors`, which nothing rendered, so every
 * validation failure looked identical. Only unpacked for VALIDATION_ERROR:
 * other codes carry a message written for a person already, and their details
 * (the admin concurrency conflict, for one) would read as gibberish in a toast.
 * (From the WhatsApp Cloud Module.)
 */
export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  const e = err as ApiError | null;
  if (e?.code === 'VALIDATION_ERROR' && Array.isArray(e.errors)) {
    const first = e.errors[0] as { field?: string; message?: string } | undefined;
    if (first?.message) {
      return first.field ? `${first.field}: ${first.message}` : first.message;
    }
  }
  return e?.message || fallback;
}

export default api;
