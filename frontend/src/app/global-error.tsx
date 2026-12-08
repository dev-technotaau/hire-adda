'use client';

import type { CSSProperties } from 'react';
import type { ErrorScreenProps } from '@/components/common/SectionError';
import AgentMetaTags from '@/components/seo/AgentMetaTags';
import { useErrorScreen } from '@/hooks/use-error-screen';

/**
 * The last error screen, in place of the whole page: Next shows it when an
 * error reaches the top, outside every page's own screen (app/error.tsx).
 * Until 3 Dec 2026 it was Next's bare "Application error: a client-side
 * exception has occurred", with no way on. Now it says what happened, with
 * Reload page, and Try again for an error. A page that didn't finish loading
 * reloads by itself (hooks/use-error-screen.ts). The styles are inline: the
 * site's stylesheet may be part of what failed.
 */

/** The logo's colours: HIRE in orange (white text on it), ADDA in blue */
const ORANGE = '#f5880a';
const BLUE = '#1e5caf';

const styles = {
  body: {
    margin: 0,
    minHeight: '100dvh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px 16px',
    boxSizing: 'border-box',
    background: '#f8fafc',
    color: '#0f172a',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    boxSizing: 'border-box',
    padding: '32px 24px',
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: 16,
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06)',
    textAlign: 'center',
  },
  wordmark: { margin: '0 0 24px', fontSize: 15, fontWeight: 800, letterSpacing: '0.08em' },
  title: { margin: '0 0 8px', fontSize: 20, lineHeight: 1.3, fontWeight: 700 },
  text: { margin: '0 0 24px', fontSize: 15, lineHeight: 1.6, color: '#475569' },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
  primary: {
    minHeight: 44,
    padding: '0 20px',
    border: 'none',
    borderRadius: 10,
    background: ORANGE,
    color: '#ffffff',
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
  },
  secondary: {
    minHeight: 44,
    padding: '0 20px',
    border: '1px solid #cbd5e1',
    borderRadius: 10,
    background: '#ffffff',
    color: '#0f172a',
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
  },
  home: {
    display: 'inline-block',
    marginTop: 20,
    fontSize: 14,
    fontWeight: 600,
    color: BLUE,
    textDecoration: 'none',
  },
  digest: { margin: '16px 0 0', fontSize: 12, color: '#94a3b8' },
} satisfies Record<string, CSSProperties>;

export default function GlobalError({ error, reset, retry }: ErrorScreenProps) {
  const failedToLoad = useErrorScreen(error, 'global');

  return (
    <html lang="en">
      <body style={styles.body}>
        {/* The agent: tags every page has (the layout this replaces had them);
            React moves them into the head */}
        <AgentMetaTags />
        <main style={styles.card}>
          <p style={styles.wordmark}>
            <span style={{ color: ORANGE }}>HIRE</span> <span style={{ color: BLUE }}>ADDA</span>
          </p>
          <h1 style={styles.title}>
            {failedToLoad ? 'This page didn’t finish loading' : 'Something went wrong'}
          </h1>
          <p style={styles.text}>
            {failedToLoad
              ? 'Part of it didn’t arrive, most likely because the connection dropped for a moment. Reload to get the whole page.'
              : 'This page ran into a problem. Try again, or reload the page.'}
          </p>
          <div style={styles.actions}>
            <button type="button" style={styles.primary} onClick={() => window.location.reload()}>
              Reload page
            </button>
            {!failedToLoad && (
              // Next's retry asks the server for the page again, then shows it
              <button type="button" style={styles.secondary} onClick={retry ?? reset}>
                Try again
              </button>
            )}
          </div>
          {/* A full load on purpose: what's in this tab may be what broke */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={styles.home}>
            Go to the home page
          </a>
          {error.digest && <p style={styles.digest}>Error ID: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
