import type { Request, Response } from 'express';
import { Router } from 'express';
import logger from '../config/logger';
import { clusterOnly } from '../middleware/cluster-only';

const router = Router();

// Only Alertmanager calls this, from inside the cluster
// (backend.hire-adda.svc.cluster.local:5000). api-ingress also answers the
// public /api/v1/internal/* with a 404.
router.use(clusterOnly());

interface AlertManagerAlert {
  status: 'firing' | 'resolved';
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt: string;
  generatorURL: string;
  fingerprint: string;
}

interface AlertManagerPayload {
  version: string;
  groupKey: string;
  status: 'firing' | 'resolved';
  receiver: string;
  alerts: AlertManagerAlert[];
  commonLabels: Record<string, string>;
  commonAnnotations: Record<string, string>;
  externalURL: string;
  /** How many alerts max_alerts left out of this message */
  truncatedAlerts?: number;
}

// POST /api/v1/internal/alertmanager — receives AlertManager webhook payloads
// No other auth: clusterOnly() above admits only in-cluster callers
router.post('/', (req: Request, res: Response) => {
  const payload = req.body as AlertManagerPayload;

  for (const alert of payload.alerts) {
    const severity = alert.labels.severity || 'unknown';
    const alertname = alert.labels.alertname || 'unnamed';
    const summary = alert.annotations.summary || alert.annotations.description || '';

    if (alert.status === 'firing') {
      logger.warn(`[AlertManager] FIRING ${severity}/${alertname}: ${summary}`, {
        alertname,
        severity,
        status: alert.status,
        labels: alert.labels,
        startsAt: alert.startsAt,
      });
    } else {
      logger.info(`[AlertManager] RESOLVED ${alertname}: ${summary}`, {
        alertname,
        severity,
        status: alert.status,
        labels: alert.labels,
        endsAt: alert.endsAt,
      });
    }
  }

  if (payload.truncatedAlerts) {
    logger.warn(
      `[AlertManager] ${payload.truncatedAlerts} more alerts in this group were left out of the message`,
      { groupKey: payload.groupKey, truncatedAlerts: payload.truncatedAlerts }
    );
  }

  // Acknowledge receipt — AlertManager expects 2xx
  res.status(200).json({ status: 'ok', received: payload.alerts.length });
});

export default router;
