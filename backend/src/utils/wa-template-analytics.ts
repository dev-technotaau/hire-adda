/**
 * Reading Meta's `template_analytics` data points — shared by the general
 * template table (whatsapp-meta-analytics.service) and the Marketing Messages
 * card (whatsapp-marketing-messages.service), so the two can never count the
 * same template differently.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

/**
 * Clicks in one data point's `clicked` field.
 *
 * Meta reports one entry per button and click type: `url_button` and
 * `quick_reply_button` count every click, while `unique_url_button` counts the
 * people who clicked. Both readers used to add every entry together, so each
 * person who clicked a link was counted twice — once as a click and again as a
 * unique clicker. Only the plain counts are clicks.
 */
export function templateClickCount(clicked: unknown): number {
  if (Array.isArray(clicked)) {
    let total = 0;
    for (const entry of clicked as any[]) {
      const type = String(entry?.type ?? '').toLowerCase();
      if (type.startsWith('unique_')) continue;
      const n = Number(entry?.count ?? entry?.value ?? 0);
      if (Number.isFinite(n)) total += n;
    }
    return total;
  }
  const n = Number(clicked ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** One template's figures in the general template table. */
export interface TemplateAnalyticsRow {
  templateId: string;
  name: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  /** Of `sent`, how many went through the Marketing Messages API */
  marketingMessagesSent: number;
}

/**
 * Add a template's Marketing Messages API figures to its Cloud API ones.
 *
 * Meta answers per endpoint (`product_type`), and the two are separate sends of
 * the same template, so they add up. Asking for the Cloud API alone made a
 * marketing template routed through the Marketing Messages API look as if it
 * had hardly been sent. A template sent only one way appears once.
 */
export function mergeMarketingMessagesRows(
  cloud: TemplateAnalyticsRow[],
  marketing: TemplateAnalyticsRow[]
): TemplateAnalyticsRow[] {
  const byId = new Map(cloud.map((r) => [r.templateId, { ...r }]));
  for (const m of marketing) {
    const row = byId.get(m.templateId) ?? {
      templateId: m.templateId,
      name: m.name,
      sent: 0,
      delivered: 0,
      read: 0,
      clicked: 0,
      marketingMessagesSent: 0,
    };
    row.sent += m.sent;
    row.delivered += m.delivered;
    row.read += m.read;
    row.clicked += m.clicked;
    row.marketingMessagesSent += m.sent;
    byId.set(m.templateId, row);
  }
  return [...byId.values()].sort((a, b) => b.sent - a.sent);
}
