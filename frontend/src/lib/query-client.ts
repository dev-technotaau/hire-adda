'use client';

import {
  QueryClient,
  type DefaultError,
  type DefaultedQueryObserverOptions,
  type MutationOptions,
  type QueryClientConfig,
  type QueryKey,
  type QueryObserverOptions,
} from '@tanstack/react-query';

const config: QueryClientConfig = {
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      /**
       * Never retry a client error, and 429 above all.
       *
       * `retry: 1` retried everything, including rate-limit rejections — and
       * lib/api.ts ALREADY retries a 429 once itself, after honouring
       * Retry-After. Stacked, one logical query hit the server up to four
       * times exactly when it was over budget, so a brief burst became a
       * sustained one and the whole console 429'd for the rest of the window.
       *
       * A 4xx is the server's considered answer; repeating the same request
       * cannot change it. Retries stay for 5xx and transport failures, which
       * are the ones a second attempt can actually fix.
       */
      retry: (failureCount: number, error: unknown) => {
        const status = (error as { statusCode?: number } | null)?.statusCode;
        if (typeof status === 'number' && status >= 400 && status < 500) return false;
        return failureCount < 1;
      },
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: 0,
    },
  },
};

/**
 * The server's query client: a new one for every render, dropped with it.
 *
 * TanStack Query forgets an unused query `gcTime` after its last use, with a
 * timer, and on the server too whenever a query names its own gcTime (hooks
 * keep theirs 5, 30 or 60 minutes, for the browser). Each timer kept its
 * render's whole client alive until it fired, and with it the render itself:
 * on Node 24 a timer holds the async context it was made in, so React's work,
 * the page's data and the response stayed in memory too. Crawlers' renders
 * piled up 6,700+ such timers and 1.5–1.9 GB in each pod, and both pods ran
 * out of memory together every 40–50 minutes (6 Dec 2026).
 *
 * A server render never reuses a query, so here none keeps a timer at all:
 * gcTime is always Infinity (TanStack's own server default, which a hook's
 * gcTime used to override). Every query and mutation gets its options from
 * these two methods, whatever made it.
 */
class ServerQueryClient extends QueryClient {
  override defaultQueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options:
      | QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const defaulted = super.defaultQueryOptions(options);
    return defaulted.gcTime === Infinity ? defaulted : { ...defaulted, gcTime: Infinity };
  }

  // The base method's own signature (TanStack types it with `any`)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override defaultMutationOptions<T extends MutationOptions<any, any, any, any>>(options?: T): T {
    const defaulted = super.defaultMutationOptions(options);
    return defaulted.gcTime === Infinity ? defaulted : { ...defaulted, gcTime: Infinity };
  }
}

let browserQueryClient: QueryClient | undefined;

export function getQueryClient(): QueryClient {
  if (typeof window === 'undefined') {
    // Server: always a new query client, one that never starts a timer
    return new ServerQueryClient(config);
  }
  // Browser: reuse client across renders
  if (!browserQueryClient) {
    browserQueryClient = new QueryClient(config);
  }
  return browserQueryClient;
}
