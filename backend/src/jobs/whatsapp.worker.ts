import type { Job } from 'bullmq';
import { UnrecoverableError } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import logger from '../config/logger';
import { WHATSAPP_QUEUE_NAME } from './whatsapp.queue';
import { sendWhatsAppMessage, WhatsappApiError } from '../services/whatsapp.service';
import { sendNoticeWithRouting } from '../services/whatsapp-marketing-messages.service';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';
import { oneLineParam } from '../utils/whatsapp-template-params';
import { noticeTag } from '../utils/whatsapp-notice-tag';
import {
  waMarketingFallbackTotal,
  waMarketingSendsTotal,
  waNoticeSendsTotal,
} from '../utils/whatsapp-metrics';

interface WhatsAppJobData {
  to: string;
  templateName: string;
  languageCode?: string;
  components?: any[];
  params?: string[];
  /**
   * Whose code or notice it is (6 Dec 2026): it rides in the send's tag, so a
   * delivery failure Meta reports later names the account
   * (utils/whatsapp-notice-tag)
   */
  userId?: string;
}

/**
 * Convert a flat params array to Meta WhatsApp components format. Each value is
 * collapsed to one line: Meta rejects a parameter carrying a newline, a tab or
 * four spaces in a row (#132018), and a job title or an address can carry any
 * of them. (From the WhatsApp Cloud Module.)
 */
function paramsToComponents(params: string[]): any[] {
  return [
    {
      type: 'body',
      parameters: params.map((text) => ({ type: 'text', text: oneLineParam(text) })),
    },
  ];
}

/**
 * Send one code or notice through the endpoint that will take it. A refusal from
 * Meta is an answer here, not a failure yet: its code can mean "use the other
 * endpoint" (sendNoticeWithRouting). One that stands is thrown, as it always was.
 */
async function sendNotice(
  data: WhatsAppJobData,
  components: any[] | undefined,
  tag: string | null
): Promise<boolean> {
  const languageCode = data.languageCode || 'en';
  const { result, endpoint, fellBack } = await sendNoticeWithRouting(
    {
      templateName: data.templateName,
      languageCode,
      senderPhoneId: env.META_WHATSAPP_PHONE_ID || null,
    },
    async (marketing) => {
      try {
        const sent = await sendWhatsAppMessage(
          data.to,
          data.templateName,
          languageCode,
          components,
          tag,
          marketing
        );
        return { ok: true as const, sent };
      } catch (error) {
        if (!(error instanceof WhatsappApiError)) throw error;
        return { ok: false as const, error };
      }
    }
  );
  // WhatsApp is switched off or not set up: nothing went to either endpoint
  if (result.ok && !result.sent) return false;
  // Beside the campaigns', so one alert watches the marketing endpoint for both
  const outcome = result.ok ? 'ok' : 'error';
  if (endpoint === 'marketing_messages') waMarketingSendsTotal.inc({ endpoint, result: outcome });
  if (fellBack) waMarketingFallbackTotal.inc({ result: outcome });
  if (!result.ok) throw result.error;
  return true;
}

export function createWhatsappWorker(): Worker<WhatsAppJobData> {
  const worker = new Worker<WhatsAppJobData>(
    WHATSAPP_QUEUE_NAME,
    async (job: Job<WhatsAppJobData>) => {
      const traceCtx = (job.data as Record<string, any>)?._traceContext || {};
      return withExtractedContext(
        traceCtx,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => {
          const TIMEOUT_MS = 30_000;
          const timeoutId = setTimeout(() => {
            /* safety net */
          }, TIMEOUT_MS);
          // Meta's delivery callbacks for this send come back with this tag, so
          // they're counted per template and a failure names the account
          const tag = noticeTag(job.data.templateName, job.data.userId);
          const template = tag ? job.data.templateName : 'other';
          try {
            logger.info(`Processing WhatsApp job ${job.id} to ${job.data.to}`);

            const components =
              job.data.components ??
              (job.data.params ? paramsToComponents(job.data.params) : undefined);

            const sent = await Promise.race([
              sendNotice(job.data, components, tag),
              new Promise<never>((_resolve, reject) =>
                setTimeout(() => reject(new Error('WhatsApp worker timeout after 30s')), TIMEOUT_MS)
              ),
            ]);
            waNoticeSendsTotal.inc({ template, result: sent ? 'sent' : 'skipped' });
            if (!sent) {
              logger.warn(`WhatsApp not sent to ${job.data.to} - service may be unconfigured`);
            }
            return { sent };
          } catch (error) {
            waNoticeSendsTotal.inc({ template, result: 'failed' });
            logger.error(`Failed to send WhatsApp to ${job.data.to}:`, error);
            // Don't retry non-recoverable errors (4xx except 429 rate limit)
            if (error instanceof Error) {
              const statusMatch = error.message.match(/WhatsApp API (\d+)/);
              if (statusMatch) {
                const status = parseInt(statusMatch[1]);
                if (status >= 400 && status < 500 && status !== 429) {
                  throw new UnrecoverableError(error.message);
                }
              }
            }
            throw error;
          } finally {
            clearTimeout(timeoutId);
          }
        }
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_WHATSAPP_CONCURRENCY, 10),
      lockDuration: 60000,
      limiter: {
        max: 20,
        duration: 1000,
      },
    }
  );

  worker.on('completed', (job) => {
    logger.info(`WhatsApp job ${job.id} completed`);
  });

  worker.on('failed', (job, err) => {
    logger.error(`WhatsApp job ${job?.id} failed: ${err.message}`);
  });

  return worker;
}
