// Trigger CI/CD rebuild: refresh GHCR credentials after VPS reboot
import app from './app';
import logger from './config/logger';
import { env } from './config/env';
import { initTelemetry } from './config/telemetry';
import { initializeServices, shutdownServices } from './config/service-init';
import { initializeWorkers, closeAllWorkers } from './jobs';
import { closeAllImap } from './services/email-imap-pool';
import { closeAllWatchers } from './services/email-idle.service';

// Initialize OpenTelemetry (must be before other imports that need tracing)
initTelemetry();

// Read through env.ts so the value is the validated one (and its default applies)
const PORT: number = parseInt(env.PORT, 10);

/**
 * Hard deadline for a graceful shutdown before we force-exit. Inside the pod's
 * 30 s terminationGracePeriodSeconds, and long enough for a campaign batch to
 * finish its in-flight send.
 */
const SHUTDOWN_TIMEOUT_MS = parseInt(env.SHUTDOWN_TIMEOUT_MS, 10);

// Main startup function
const startServer = async () => {
  // Initialize all services and display status dashboard
  await initializeServices();

  // Leader election: only one instance runs BullMQ workers
  await initializeWorkers();

  // Start HTTP server
  const server = app.listen(PORT, () => {
    logger.info(`🚀 Server is running on http://localhost:${PORT}`);
    logger.info(`📚 API Docs available at http://localhost:${PORT}/api-docs`);
  });
  // Idle connections stay open longer than the proxies in front keep reusing
  // them: Envoy, the front door, for 55 s, and our nginx for 60 s (its
  // upstream keepalive). With Node's default 5 s the server can close a
  // connection a proxy is sending a request down, a "connection reset" that is
  // retried for a GET but answered 502 for a POST (the frontend's /api/track,
  // 6 Dec 2026, then behind ingress-nginx). The headers timeout stays above it.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Initialize Socket.io
  const { initSocket } = await import('./socket');
  initSocket(server);

  /**
   * Graceful shutdown.
   *
   * The order here is load-bearing. `server.close()` waits for every open
   * connection to end, and Socket.IO holds upgraded connections open for good —
   * so with one tab open its callback never fired, the workers were never
   * closed, and the timer hard-killed the process instead: every restart killed
   * the campaign worker mid-batch and the inbound worker mid-event. (Found and
   * fixed in the WhatsApp Cloud Module.)
   *
   * So: stop taking new work first, drain the workers regardless of HTTP state,
   * then close the sockets, the listener and the rest.
   */
  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return; // a second SIGTERM must not race the first
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down gracefully`);

    const forceExit = setTimeout(() => {
      logger.error('Could not close connections in time, forcefully shutting down');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref(); // don't let the timer itself hold the loop open

    try {
      // 1. Stop accepting new HTTP connections (existing ones keep serving).
      server.close(() => logger.info('HTTP server closed'));

      // 2. Drain BullMQ. This is the part that actually matters: a worker closed
      //    cleanly finishes its active job and returns the rest to the queue.
      await closeAllWorkers();

      // 3. Now cut the realtime connections that would otherwise pin the server.
      try {
        const { closeSocket } = await import('./socket');
        await closeSocket();
      } catch (e) {
        logger.warn(`Socket.IO close skipped: ${e instanceof Error ? e.message : String(e)}`);
      }

      // 4. Close any remaining keep-alive HTTP sockets.
      server.closeAllConnections?.();

      await closeAllImap();
      await closeAllWatchers();
      await shutdownServices();
      // The shared Chromium (PDFs and pictures): its processes go with the pod
      // anyway, but closed it leaves no half-written temp files
      const { closeSharedBrowser } = await import('./utils/shared-browser');
      await closeSharedBrowser().catch(() => undefined);
      // Requests staff made to other sites (Test connection, a link's preview)
      const { closeRequestLog } = await import('./ingest/http/request-log');
      await closeRequestLog();

      clearTimeout(forceExit);
      logger.info('All connections closed. Exiting.');
      process.exit(0);
    } catch (err) {
      logger.error('Error during graceful shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
};

// Catch unhandled promise rejections
process.on('unhandledRejection', (reason: unknown) => {
  logger.error('Unhandled Rejection:', reason);
  // Let the process continue — Sentry will capture it
});

// Catch uncaught exceptions — these are fatal
process.on('uncaughtException', (error: Error) => {
  logger.error('Uncaught Exception — shutting down:', error);
  process.exit(1);
});

// Start the server
startServer().catch((error) => {
  logger.error('Failed to start server:', error);
  process.exit(1);
});
