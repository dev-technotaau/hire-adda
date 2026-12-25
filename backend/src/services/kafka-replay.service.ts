import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../exceptions';
import { sendEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';

/**
 * Events not kept for replay (23 Nov 2026). A search is analytics: replaying
 * one changes nothing, and at ~320k a day (job lists our own pages loaded) it
 * was 97% of this table and 43% of the database, in every nightly backup.
 */
const NOT_KEPT: ReadonlySet<string> = new Set<string>([KafkaTopics.SEARCH_PERFORMED]);

const KNOWN: ReadonlySet<string> = new Set<string>(Object.values(KafkaTopics));

/** The most events one replay publishes */
export const REPLAY_LIMIT = 1000;

export interface EventKind {
  /** Its name, e.g. user.registered */
  eventType: string;
  count: number;
}

const during = (from: Date, to: Date, eventTypes?: string[]) => ({
  publishedAt: { gte: from, lte: to },
  ...(eventTypes?.length ? { eventType: { in: eventTypes } } : {}),
});

/** Replaying publishes for real: with no event server it has to say so, not count it as done */
const notPublished = () =>
  new AppError(
    'The event server didn’t take it. Nothing was replayed; try again when it is back.',
    503,
    'EVENTS_UNAVAILABLE'
  );

class KafkaReplayService {
  /**
   * Store a published event for potential replay (fire-and-forget).
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async storeEvent(eventType: string, key: string, data: any): Promise<void> {
    if (NOT_KEPT.has(eventType)) return;
    try {
      await prisma.kafkaEvent.create({
        data: {
          eventType,
          key,
          data: JSON.stringify(data),
          publishedAt: new Date(),
        },
      });
    } catch (error) {
      logger.debug(`Failed to store Kafka event for replay: ${eventType}`, error);
    }
  }

  /** The events kept, by kind, and since when (jobs/kafka-event-retention.worker.ts drops older ones). */
  async keptEvents(): Promise<{ since: Date | null; kinds: EventKind[] }> {
    const [kinds, first] = await Promise.all([
      this.countByKind({}),
      prisma.kafkaEvent.aggregate({ _min: { publishedAt: true } }),
    ]);
    return { since: first._min.publishedAt, kinds };
  }

  /** What a replay of this time would publish again. */
  async replayPreview(
    from: Date,
    to: Date,
    eventTypes?: string[]
  ): Promise<{ total: number; limit: number; kinds: EventKind[] }> {
    const kinds = await this.countByKind(during(from, to, eventTypes));
    return { total: kinds.reduce((n, k) => n + k.count, 0), limit: REPLAY_LIMIT, kinds };
  }

  private async countByKind(where: ReturnType<typeof during> | object): Promise<EventKind[]> {
    const rows = await prisma.kafkaEvent.groupBy({
      by: ['eventType'],
      where,
      _count: { _all: true },
      orderBy: { _count: { eventType: 'desc' } },
    });
    return rows.map((r) => ({ eventType: r.eventType, count: r._count._all }));
  }

  /**
   * Replay events within a time range, optionally filtered by event types.
   * The oldest come first, at most REPLAY_LIMIT; `left` says how many weren't
   * reached.
   */
  async replayEvents(
    startTime: Date,
    endTime: Date,
    eventTypes?: string[]
  ): Promise<{ replayed: number; errors: number; left: number }> {
    const where = during(startTime, endTime, eventTypes);
    const [events, total] = await Promise.all([
      prisma.kafkaEvent.findMany({
        where,
        orderBy: { publishedAt: 'asc' },
        take: REPLAY_LIMIT, // Safety limit
      }),
      prisma.kafkaEvent.count({ where }),
    ]);

    let replayed = 0;
    let errors = 0;
    /** Of the errors, those the event server didn't take */
    let refused = 0;

    for (const event of events) {
      try {
        const data = JSON.parse(event.data);
        // Its webhooks went when it first happened (services/webhooks/emit.ts)
        const sent = await sendEvent(event.eventType as KafkaTopics, event.key, data, {
          skipWebhooks: true,
        });
        if (sent) replayed++;
        else {
          errors++;
          refused++;
        }
      } catch (error) {
        errors++;
        logger.error(`Failed to replay event ${event.id}:`, error);
      }
      // The event server is off: the rest would only fail one by one
      if (replayed === 0 && refused === 3) throw notPublished();
    }
    if (replayed === 0 && refused > 0) throw notPublished();

    logger.info(`Kafka event replay complete: ${replayed} replayed, ${errors} errors`);
    return { replayed, errors, left: Math.max(0, total - events.length) };
  }

  /**
   * Replay a specific DLQ message by its ID.
   */
  async replayDlqMessage(messageId: string): Promise<void> {
    const dlqMessage = await prisma.kafkaDlqMessage.findUnique({
      where: { id: messageId },
    });
    if (!dlqMessage) throw new AppError('This event is no longer in the list', 404, 'NOT_FOUND');
    if (dlqMessage.replayed) {
      throw new AppError('This event was already replayed', 409, 'ALREADY_REPLAYED');
    }

    let data: Record<string, unknown> | null = null;
    try {
      data = JSON.parse(dlqMessage.originalValue ?? 'null');
    } catch {
      // Not readable: said below
    }
    const eventType = data?.eventType;
    if (!data || typeof eventType !== 'string' || !KNOWN.has(eventType)) {
      throw new AppError(
        'This event can’t be replayed: what it was isn’t known any more. Dismiss it instead.',
        422,
        'NOT_REPLAYABLE'
      );
    }

    const key = [data.userId, data.jobId].find((v) => typeof v === 'string') as string | undefined;
    // Its webhooks went when it first happened (services/webhooks/emit.ts)
    const sent = await sendEvent(eventType as KafkaTopics, key ?? 'unknown', data, {
      skipWebhooks: true,
    });
    if (!sent) throw notPublished();

    // Mark as replayed
    await prisma.kafkaDlqMessage.update({
      where: { id: messageId },
      data: { replayed: true, replayedAt: new Date() },
    });

    logger.info(`DLQ message ${messageId} replayed successfully`);
  }

  /** Take an event that needs no replay off the list for good. */
  async dismissDlqMessage(messageId: string): Promise<void> {
    const { count } = await prisma.kafkaDlqMessage.deleteMany({ where: { id: messageId } });
    if (count === 0) throw new AppError('This event is no longer in the list', 404, 'NOT_FOUND');
    logger.info(`DLQ message ${messageId} dismissed`);
  }

  /**
   * Get DLQ messages with pagination. What happened is named from the event
   * itself; its contents (people's ids and emails) stay on the server.
   */
  async getDlqMessages(page = 1, limit = 20, replayedFilter?: boolean) {
    const skip = (page - 1) * limit;
    const where = replayedFilter === undefined ? {} : { replayed: replayedFilter };

    const [rows, total] = await prisma.$transaction([
      prisma.kafkaDlqMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.kafkaDlqMessage.count({ where }),
    ]);
    const items = rows.map(({ originalValue, stack: _stack, ...row }) => {
      let eventType: string | null = null;
      try {
        const kind: unknown = JSON.parse(originalValue ?? 'null')?.eventType;
        if (typeof kind === 'string') eventType = kind;
      } catch {
        // Not readable: shown without a name
      }
      return { ...row, eventType, replayable: eventType !== null && KNOWN.has(eventType) };
    });

    const totalPages = Math.ceil(total / limit) || 1;
    return { items, total, page, limit, totalPages, hasMore: page < totalPages };
  }
}

export const kafkaReplayService = new KafkaReplayService();
