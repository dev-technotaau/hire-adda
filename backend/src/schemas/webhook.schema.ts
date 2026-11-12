import { z } from 'zod';
import { ALL_EVENT_KEYS } from '../services/webhooks/catalog';

/**
 * Webhook request shapes. The events are the catalogue's
 * (services/webhooks/catalog.ts); which of them a company may choose is
 * checked by the service (staff endpoints may choose every one). The URL's
 * rules (HTTPS, port 443, a public host) are checked by the service too,
 * with a reason the form shows.
 */
const WEBHOOK_EVENTS = ALL_EVENT_KEYS as readonly string[];

const eventKey = z.string().refine((e) => WEBHOOK_EVENTS.includes(e), {
  message: 'Unknown event',
});

export const createWebhookSchema = z.object({
  body: z.object({
    url: z
      .string()
      .trim()
      .url('Must be a valid URL')
      .startsWith('https', 'Webhook URL must use HTTPS')
      .max(2048),
    events: z.array(eventKey).min(1, 'At least one event is required').max(50),
    description: z.string().trim().max(255).optional(),
  }),
});

export const updateWebhookSchema = z.object({
  params: z.object({
    id: z.string().min(1),
  }),
  body: z.object({
    url: z.string().trim().url().startsWith('https').max(2048).optional(),
    events: z.array(eventKey).min(1).max(50).optional(),
    description: z.string().trim().max(255).nullable().optional(),
    isActive: z.boolean().optional(),
    /** Make the URL send as the person saving (they must see all its events) */
    takeOver: z.boolean().optional(),
  }),
});

export const webhookIdSchema = z.object({
  params: z.object({
    id: z.string().min(1),
  }),
});

export const webhookDeliveryParamsSchema = z.object({
  params: z.object({
    id: z.string().min(1),
    deliveryId: z.string().min(1),
  }),
});

export { WEBHOOK_EVENTS };
